// M10 日归档数据层：schema 元数据、范围初始化、日版本与证据快照。
// 仅服务插件内部；不扫描用户目录，不触碰旧 Markdown 副本，也不创建 Agent。
import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';
import fs from 'node:fs';
import {dayOf} from './chatlog.js';
import {createSearchStore,discardSearchDay} from './chat-search.js';

export const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');

export function validDay(day){
  return typeof day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(day) &&
    dayOf(new Date(day + 'T12:00:00')) === day;
}

const dayNumber = day => Number(day.replaceAll('-', ''));

export function scopeOf(bound){
  return digest([bound.grant, bound.revision, bound.chatSessionId]);
}

export function hasOtherChatSource(db,scope){
  return getMeta(db,'qqConfigured:'+scope)===1 || getMeta(db,'qqAt:'+scope)!==null ||
    getMeta(db,'qqGap:'+scope)===1 || getMeta(db,'hadQQ:'+scope)===1 ||
    !!db.prepare("SELECT 1 FROM requests WHERE scope=? AND origin IN ('qq-wake','background','conflict') LIMIT 1").get(scope) ||
    !!db.prepare('SELECT 1 FROM qq WHERE scope=? LIMIT 1').get(scope);
}

export function getMeta(db, key){
  return db.prepare('SELECT value FROM chat_meta WHERE key=?').get(key)?.value ?? null;
}

export function setMeta(db, key, value){
  db.prepare('INSERT INTO chat_meta(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value')
    .run(key, value);
}

// 早期 M10 库把持久复核放在 issue 列。迁移时保留复核要求，清掉旧临时状态；
// 之后 issue 只表示可重算的运行异常，review 只由有效人工重写解除。
export function ensureDayReviewState(db){
  const columns=db.prepare('PRAGMA table_info(chat_days)').all();
  if(!columns.some(column=>column.name==='review'))
    db.exec('ALTER TABLE chat_days ADD COLUMN review INTEGER NOT NULL DEFAULT 0');
  if(db.prepare("SELECT 1 FROM chat_days WHERE issue='review' LIMIT 1").get())
    db.prepare("UPDATE chat_days SET review=1, issue=NULL WHERE issue='review'").run();
}

// 必须在调用方的可写事务里运行；未知更高版本返回 false，调用方回滚。
export function ensureArchiveTables(db){
  db.exec('CREATE TABLE IF NOT EXISTS chat_meta(key TEXT PRIMARY KEY, value INTEGER NOT NULL)');
  const version = db.prepare("SELECT value FROM chat_meta WHERE key='archive_schema'").get()?.value;
  if(version !== undefined && version > 1) return false;
  if(version === undefined) db.prepare("INSERT INTO chat_meta(key,value) VALUES('archive_schema',1)").run();
  db.exec(`CREATE TABLE IF NOT EXISTS chat_days(
      scope TEXT NOT NULL, day TEXT NOT NULL, rev INTEGER NOT NULL DEFAULT 1,
      dirty INTEGER NOT NULL DEFAULT 1, fingerprint TEXT, rawHash TEXT, fullHash TEXT,
      summaryHash TEXT, summaryInput TEXT, lastOkAt INTEGER, issue TEXT,
      review INTEGER NOT NULL DEFAULT 0,
      deleted INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY(scope,day));
    CREATE INDEX IF NOT EXISTS chat_days_dirty ON chat_days(scope,dirty,day);
    CREATE TABLE IF NOT EXISTS chat_settings(
      scope TEXT PRIMARY KEY, version INTEGER NOT NULL DEFAULT 0, mode TEXT NOT NULL DEFAULT 'A',
      graceDays INTEGER NOT NULL DEFAULT 2, eligibleFrom TEXT);
    CREATE TABLE IF NOT EXISTS chat_jobs(
      scope TEXT NOT NULL, day TEXT NOT NULL, input TEXT NOT NULL, version INTEGER NOT NULL,
      attempts INTEGER NOT NULL DEFAULT 0, retryAt INTEGER NOT NULL DEFAULT 0,
      leaseUntil INTEGER NOT NULL DEFAULT 0, owner TEXT, outcome TEXT,
      PRIMARY KEY(scope,day,input,version));
    CREATE INDEX IF NOT EXISTS chat_jobs_retry ON chat_jobs(scope,retryAt);
    CREATE TABLE IF NOT EXISTS chat_writes(
      scope TEXT NOT NULL, day TEXT NOT NULL, kind TEXT NOT NULL, rev INTEGER NOT NULL,
      input TEXT NOT NULL, oldHash TEXT, newHash TEXT, byType TEXT NOT NULL, version INTEGER,
      PRIMARY KEY(scope,day,kind));`);
  ensureDayReviewState(db);
  const jobPk=db.prepare('PRAGMA table_info(chat_jobs)').all()
    .filter(column=>column.pk>0).sort((a,b)=>a.pk-b.pk).map(column=>column.name).join(',');
  if(jobPk !== 'scope,day,input,version'){
    db.exec(`DROP INDEX IF EXISTS chat_jobs_retry;
      ALTER TABLE chat_jobs RENAME TO chat_jobs_pre_m10;
      CREATE TABLE chat_jobs(
        scope TEXT NOT NULL, day TEXT NOT NULL, input TEXT NOT NULL, version INTEGER NOT NULL,
        attempts INTEGER NOT NULL DEFAULT 0, retryAt INTEGER NOT NULL DEFAULT 0,
        leaseUntil INTEGER NOT NULL DEFAULT 0, owner TEXT, outcome TEXT,
        PRIMARY KEY(scope,day,input,version));
      INSERT OR IGNORE INTO chat_jobs(scope,day,input,version,attempts,retryAt,leaseUntil,owner,outcome)
        SELECT scope,day,input,version,attempts,retryAt,leaseUntil,owner,outcome FROM chat_jobs_pre_m10;
      DROP TABLE chat_jobs_pre_m10;
      CREATE INDEX chat_jobs_retry ON chat_jobs(scope,retryAt);`);
  }
  return true;
}

// 每个绑定范围首次出现时登记待核对日：只取该范围已有的 messages/qq 日期与删除水位，
// 不读取宿主目录中的其他历史。
export function initScope(db, scope, bound){
  if(getMeta(db, `initialized:${scope}`) === 1) return false;
  const days = db.prepare(`SELECT day FROM messages WHERE scope=?
      UNION SELECT day FROM qq WHERE scope=?
      UNION SELECT day FROM cutoffs WHERE scope=?
      UNION SELECT day FROM qq_deleted WHERE scope=?`).all(scope, scope, scope, scope);
  const insert = db.prepare(`INSERT INTO chat_days(scope,day) VALUES(?,?)
    ON CONFLICT(scope,day) DO NOTHING`);
  for(const {day} of days) if(validDay(day)) insert.run(scope, day);
  setMeta(db, `initialized:${scope}`, 1);
  if(getMeta(db, `startAt:${scope}`) === null) setMeta(db, `startAt:${scope}`, bound.boundAt);
  if(getMeta(db, `caughtUp:${scope}`) === null) setMeta(db, `caughtUp:${scope}`, 0);
  if(getMeta(db, `observedEnd:${scope}`) === null) setMeta(db, `observedEnd:${scope}`, 0);
  return true;
}

// 一个事务内同一日期只加一次版本。生效中的新行会清除 deleted 水位。
export function markDayChanged(db, scope, day, effect = {}){
  if(!validDay(day)) return;
  if(effect.deleted) discardSearchDay(db,scope,day);
  const prior = db.prepare('SELECT 1 FROM chat_days WHERE scope=? AND day=?').get(scope, day);
  if(effect.deleted && hasImports(db))
    db.prepare('DELETE FROM chat_imports WHERE scope=? AND day=?').run(scope,day);
  if(effect.deleted && db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='chat_handoff'").get()){
    db.prepare('DELETE FROM chat_history WHERE scope=? AND day=?').run(scope,day);
    db.prepare("UPDATE chat_handoff SET events=NULL,input='deleted' WHERE scope=? AND day=?").run(scope,day);
  }
  if(!prior){
    db.prepare(`INSERT INTO chat_days(scope,day,rev,dirty,deleted,issue) VALUES(?,?,1,1,?,?)`)
      .run(scope, day, effect.deleted ? 1 : 0, effect.issue ?? null);
    return;
  }
  const deleted = effect.deleted ? 1 : (effect.active ? 0 : null);
  const hasIssue = 'issue' in effect ? 1 : 0;
  db.prepare(`UPDATE chat_days SET rev=rev+1, dirty=1,
      deleted=CASE WHEN ? IS NULL THEN deleted ELSE ? END,
      issue=CASE WHEN ?=1 THEN ? ELSE issue END WHERE scope=? AND day=?`)
    .run(deleted, deleted, hasIssue, effect.issue ?? null, scope, day);
}

export function markTurnDaysChanged(db, scope, turn, touch){
  if(!Number.isSafeInteger(turn)) return;
  const rows = db.prepare('SELECT DISTINCT day FROM messages WHERE scope=? AND turn=?').all(scope, turn);
  for(const {day} of rows) touch(day);
}

export function markDayDeleted(db, scope, day){
  markDayChanged(db, scope, day, {deleted: true});
}

export function readChatSettings(db, scope){
  const row = db.prepare('SELECT * FROM chat_settings WHERE scope=?').get(scope);
  const fallback = {mode: 'A', graceDays: 2, version: 0, eligibleFrom: null, valid: true};
  if(!row) return fallback;
  const mode = ['A', 'B', 'C'].includes(row.mode) ? row.mode : null;
  const graceDays = Number.isSafeInteger(row.graceDays) && row.graceDays >= 1 && row.graceDays <= 30 ? row.graceDays : null;
  const version = Number.isSafeInteger(row.version) && row.version >= 0 ? row.version : null;
  const eligibleFrom = row.eligibleFrom === null || validDay(row.eligibleFrom) ? row.eligibleFrom : null;
  const valid = !!(mode && graceDays && version !== null && (row.eligibleFrom === null || validDay(row.eligibleFrom)));
  return {mode: mode ?? 'A', graceDays: graceDays ?? 2, version: version ?? 0, eligibleFrom, valid};
}

function refTypes(value){
  let refs;
  try { refs = JSON.parse(value ?? '[]'); } catch { refs = []; }
  if(!Array.isArray(refs)) return [];
  return refs.map(ref => {
    const type = String(ref).split(':')[0];
    return /^[a-z_]{1,32}$/.test(type) ? type : 'attachment';
  });
}

export function snapshotRows(db, scope, day){
  const direct = db.prepare(`SELECT 'dsh' AS source, m.id, m.seq, m.ts, m.who, m.text, 'host-ms' AS precision,
      CASE m.who WHEN 'me' THEN 'in' ELSE 'out' END AS direction,
      CASE m.who WHEN 'me' THEN 'appended' ELSE 'completed' END AS status,
      (SELECT refs FROM direct_refs r WHERE r.id=m.id) AS refs
    FROM messages m WHERE m.scope=? AND m.day=?
      AND NOT EXISTS (SELECT 1 FROM requests r
        WHERE r.scope=m.scope AND r.turn=m.turn AND r.origin='conflict')
    ORDER BY m.ts, m.seq`).all(scope, day).map(row => ({...row, refs: refTypes(row.refs)}));
  const qq = db.prepare(`SELECT 'qq' AS source, id, ts,
      CASE direction WHEN 'in' THEN 'me' ELSE 'her' END AS who, text, precision, direction, status, refs
    FROM qq WHERE scope=? AND day=? AND status IN ('received','sent')
    ORDER BY ts, rowid`).all(scope, day).map(row => ({
      source: row.source, id: row.id, ts: row.ts, who: row.who, text: row.text,
      precision: row.precision, direction: row.direction, status: row.status, refs: refTypes(row.refs),
    }));
  const out = [];
  let i = 0;
  let j = 0;
  // 同一毫秒直聊在前；各自保持既有 seq / rowid 顺序。
  while(i < direct.length || j < qq.length){
    if(j >= qq.length || (i < direct.length && direct[i].ts <= qq[j].ts)) out.push(direct[i++]);
    else out.push(qq[j++]);
  }
  return out;
}

export function fingerprintRows(rows){
  return digest(rows.map(row => ({
    source: row.source, id: row.id, direction: row.direction, ts: row.ts, precision: row.precision,
    event: row.source === 'dsh' ? row.seq : null, text: row.text, refs: row.refs, status: row.status,
    who: row.who,
  })));
}

const QQ_FRESH_MS = 120000;

// Explicit one-time authorization. Never infer ownership from a filename.
// Copies and checkpoint share a transaction. No filesystem work under the DB lock.
function hasImports(db){
  return !!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='chat_imports'").get();
}

// Imported days have no live events, maintenance jobs or handoff evidence.
function importStore(db,scope,active,write){
  function get(day){
    if(!active() || !hasImports(db)) return null;
    const row=db.prepare('SELECT body,hash,summary FROM chat_imports WHERE scope=? AND day=?').get(scope,day);
    if(!row) return null;
    if(digest(row.body)!==row.hash) return {error:'corrupt'};
    return {day,text:row.body,rows:[],rev:0,imported:true,fingerprint:row.hash,summary:row.summary};
  }
  function list(){
    if(!active() || !hasImports(db)) return [];
    return db.prepare('SELECT day,chars,hash AS fingerprint,summaryChars FROM chat_imports WHERE scope=? ORDER BY day').all(scope);
  }
  function save({day,text,format},commit){
    const hash=digest(text);
    function check(){
      if(db.prepare('SELECT 1 FROM chat_days WHERE scope=? AND day=?').get(scope,day) ||
        (db.prepare("SELECT 1 FROM sqlite_master WHERE name='chat_history'").get() &&
         db.prepare('SELECT 1 FROM chat_history WHERE scope=? AND day=?').get(scope,day))) return {error:'conflict'};
      const prior=get(day);
      const info={day,chars:text.length};
      if(prior) return prior.fingerprint===hash ? {...info,status:'duplicate'} : {error:'conflict'};
      if(!commit) return {...info,status:'preview'};
      db.exec(`CREATE TABLE IF NOT EXISTS chat_imports(
        scope TEXT NOT NULL,day TEXT NOT NULL,format TEXT NOT NULL,body TEXT NOT NULL,
        hash TEXT NOT NULL,chars INTEGER NOT NULL,summary TEXT,summaryChars INTEGER,
        PRIMARY KEY(scope,day))`);
      db.prepare('INSERT INTO chat_imports(scope,day,format,body,hash,chars) VALUES(?,?,?,?,?,?)')
        .run(scope,day,format,text,hash,text.length);
      return {...info,status:'imported'};
    }
    return commit ? write(check) : check();
  }
  function summarize(day,hash,text){
    return write(()=>db.prepare(`UPDATE chat_imports SET summary=?,summaryChars=?
      WHERE scope=? AND day=? AND hash=? AND summary IS NULL`).run(text,text.length,scope,day,hash).changes);
  }
  return {get,list,save,summarize};
}

function historyStores(db,scope,active,readOnly){
  const exists=()=>!!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='chat_handoff'").get();
  function state(){
    if(!active() || !exists()) return null;
    return db.prepare('SELECT day,started,mode,input FROM chat_handoff WHERE scope=?').get(scope) ?? null;
  }
  function write(fn){
    if(readOnly || !active()) throw Error('inactive');
    db.exec('BEGIN IMMEDIATE');
    try{
      const result=fn();
      if(!active()) throw Error('revoked');
      db.exec('COMMIT');
      return result;
    }catch(e){db.exec('ROLLBACK');throw e;}
  }
  function stage(day,started,mode,files){
    write(()=>{
      db.exec(`CREATE TABLE IF NOT EXISTS chat_handoff(
        scope TEXT PRIMARY KEY,day TEXT NOT NULL,started INTEGER NOT NULL,mode TEXT NOT NULL,input TEXT,events TEXT);
        CREATE TABLE IF NOT EXISTS chat_history(
        scope TEXT NOT NULL,day TEXT NOT NULL,kind TEXT NOT NULL,body TEXT NOT NULL,hash TEXT NOT NULL,chars INTEGER NOT NULL,
        PRIMARY KEY(scope,day,kind));`);
      if(db.prepare('SELECT 1 FROM chat_handoff LIMIT 1').get() ||
         (hasImports(db) && db.prepare('SELECT 1 FROM chat_imports WHERE scope=?').get(scope)) ||
         db.prepare('SELECT 1 FROM chat_days WHERE scope=? AND (rawHash IS NOT NULL OR summaryHash IS NOT NULL OR deleted=1)').get(scope))
        throw Error('existing archive');
      db.prepare('INSERT INTO chat_handoff(scope,day,started,mode) VALUES(?,?,?,?)').run(scope,day,started,mode);
      const insert=db.prepare('INSERT INTO chat_history VALUES(?,?,?,?,?,?)');
      for(const f of files) insert.run(scope,f.day,f.kind,f.body,digest(f.body),f.body.length);
      db.prepare('INSERT OR IGNORE INTO chat_days(scope,day) VALUES(?,?)').run(scope,day);
    });
  }
  function seal(snap,events){
    write(()=>{
      const result=db.prepare(`UPDATE chat_handoff SET input=?,events=? WHERE scope=? AND day=? AND input IS NULL
        AND EXISTS(SELECT 1 FROM chat_days WHERE scope=? AND day=? AND rev=? AND deleted=0)`)
        .run(snap.fingerprint,JSON.stringify(events),scope,snap.day,scope,snap.day,snap.rev);
      if(!result.changes) throw Error('stale');
    });
  }
  function file(day,kind){
    if(!active())return null;
    const row=db.prepare('SELECT body,hash FROM chat_history WHERE scope=? AND day=? AND kind=?').get(scope,day,kind);
    return row && digest(row.body)===row.hash ? row.body : null;
  }
  function index(){
    return active()?db.prepare('SELECT day,kind,hash,chars FROM chat_history WHERE scope=? ORDER BY day').all(scope):[];
  }
  function events(){
    if(!active())return [];
    return JSON.parse(db.prepare('SELECT events FROM chat_handoff WHERE scope=?').get(scope).events);
  }
  return {handoff:{state,stage,seal,file,index,events},imports:importStore(db,scope,active,write)};
}

export function openChatDays({file, binding, clock = Date.now, readOnly = false}){
  const bound = binding.read();
  if(!bound.grant || !bound.chatSessionId) return null;
  const scope = scopeOf(bound);
  const active = () => {
    const current = binding.read();
    return current.grant === bound.grant && current.revision === bound.revision &&
      current.chatSessionId === bound.chatSessionId;
  };
  let stat;
  try { stat = fs.lstatSync(file); } catch { return null; }
  if(!stat.isFile() || stat.isSymbolicLink() || stat.nlink !== 1) return null;
  const {DatabaseSync} = createRequire(import.meta.url)('node:sqlite');
  let db;
  try { db = readOnly ? new DatabaseSync(file,{readOnly:true}) : new DatabaseSync(file); } catch { return null; }
  try {
    const tables = db.prepare(`SELECT name FROM sqlite_master WHERE type='table'
      AND name IN ('chat_meta','chat_days','chat_settings','chat_jobs','chat_writes','progress','requests','messages','qq')`).all();
    if(tables.length < 9) { db.close(); return null; }
    if(getMeta(db, 'archive_schema') !== 1) { db.close(); return null; }
    const needsReviewMigration=!db.prepare('PRAGMA table_info(chat_days)').all()
      .some(column=>column.name==='review') ||
      !!db.prepare("SELECT 1 FROM chat_days WHERE issue='review' LIMIT 1").get();
    if(needsReviewMigration && !readOnly){
      db.exec('BEGIN IMMEDIATE');
      try { ensureDayReviewState(db); db.exec('COMMIT'); }
      catch(error){ try { db.exec('ROLLBACK'); } catch {} throw error; }
    }
  } catch { try { db.close(); } catch {} return null; }

  function metaNumber(key){ return getMeta(db, key); }

  function listDirty(limit = 8){
    if(!active()) return [];
    const size = Math.max(1, Math.min(64, Math.floor(Number(limit) || 8)));
    const days = db.prepare('SELECT day FROM chat_days WHERE scope=? AND dirty=1 ORDER BY day').all(scope).map(r => r.day);
    if(!days.length) return [];
    if(readOnly) return days.slice(0, size);
    const cursor = metaNumber(`dirtyCursor:${scope}`);
    let start = cursor === null ? 0 : days.findIndex(day => dayNumber(day) > cursor);
    if(start < 0) start = 0;
    const out = [];
    for(let i = 0; i < Math.min(size, days.length); i++) out.push(days[(start + i) % days.length]);
    try {
      db.exec('BEGIN IMMEDIATE');
      if(!active()) { db.exec('ROLLBACK'); return []; }
      setMeta(db, `dirtyCursor:${scope}`, dayNumber(out[out.length - 1]));
      db.exec('COMMIT');
    } catch (error) {
      try { db.exec('ROLLBACK'); } catch {}
      throw error;
    }
    return out;
  }

  function snapshot(day){
    if(!active() || !validDay(day)) return null;
    let row;
    let rows;
    let fingerprint;
    let complete = false;
    let issue = null;
    db.exec('BEGIN');
    try {
      if(!active()) return null;
      row = db.prepare('SELECT * FROM chat_days WHERE scope=? AND day=?').get(scope, day);
      if(!row) return null;
      rows = row.deleted ? [] : snapshotRows(db, scope, day);
      fingerprint = fingerprintRows(rows);
      const today = dayOf(clock());
      const caught = metaNumber(`caughtUp:${scope}`);
      const openAt=caught===0?metaNumber('openTurnAt:'+scope):null;
      const live=openAt>0 && dayOf(openAt)<=today;
      const liveLater=live && dayOf(openAt)>day;
      // The in-flight mobile candidate is still absent from snapshotRows and
      // caughtUp=0 still prevents publication. All other unknowns block reads.
      const seq=live?metaNumber('openNativeSeq:'+scope):null;
      const candidate=seq>=0 && seq!=null && !hasOtherChatSource(db,scope)?seq:-1;
      const pendingNull = db.prepare(`SELECT 1 FROM requests WHERE scope=? AND origin IS NULL
        AND firstSeq IS NOT ? LIMIT 1`).get(scope,candidate);
      const pendingConflict = db.prepare(`SELECT 1 FROM requests WHERE scope=? AND origin='conflict' LIMIT 1`).get(scope);
      const unknownSend = db.prepare(`SELECT 1 FROM qq WHERE scope=? AND day=? AND status='unknown' LIMIT 1`).get(scope, day);
      const progress = db.prepare('SELECT pos FROM progress WHERE scope=?').get(scope)?.pos ?? 0;
      const hasDirect = !!db.prepare('SELECT 1 FROM messages WHERE scope=? LIMIT 1').get(scope) ||
        !!db.prepare('SELECT 1 FROM requests WHERE scope=? LIMIT 1').get(scope) || progress > 0;
      const qqRows = !!db.prepare('SELECT 1 FROM qq WHERE scope=? LIMIT 1').get(scope);
      const qqReceived = !!db.prepare(`SELECT 1 FROM qq WHERE scope=? AND status='received' LIMIT 1`).get(scope);
      const qqConfigured = qqRows || metaNumber(`qqConfigured:${scope}`) === 1 || metaNumber(`qqAt:${scope}`) !== null;
      const observed = metaNumber(`observedEnd:${scope}`);
      const qqAt = metaNumber(`qqAt:${scope}`);
      const qqPending = metaNumber(`qqPending:${scope}`);
      const qqGap = metaNumber(`qqGap:${scope}`);
      if(!active()) return null;

      if(row.deleted) issue = 'deleted';
      else if(pendingConflict || row.issue==='conflict') issue = 'conflict';
      else if(qqGap===1) issue='gap';
      else if(pendingNull) issue = 'incomplete';
      else if(qqConfigured){
        const now = clock();
        if(qqAt === null) issue = 'incomplete';
        else if(now - qqAt > QQ_FRESH_MS || qqAt > now + 5000) issue = 'stale';
        else if(qqPending === null || qqPending < 0) issue = 'incomplete';
        else if(qqPending > 0) issue = 'backlog';
      }
      if(!issue && unknownSend) issue = 'incomplete';
      const settled=(caught===1 && observed===progress) || (!hasDirect && qqReceived);
      // A tool preview can only expose confirmed rows before first publication.
      // Never substitute SQLite for a missing, changed or rejected archive.
      const previewable=!issue && day<=today && (settled || live) && !!rows.length &&
        !row.rawHash && !row.fingerprint && (!row.issue || row.issue==='incomplete');
      const liveOnly=!issue && liveLater && !row.issue && !row.dirty && !!row.rawHash;
      if(!issue && (day>=today || !settled)) issue='incomplete';
      const evidenceComplete = issue === null;
      const review = row.review === 1 || row.issue === 'review';
      if(!issue && row.issue && row.issue !== 'review') issue = row.issue;
      complete = evidenceComplete;
      return {day, rev: row.rev, rows, fingerprint, complete, issue, review,liveOnly,previewable};
    } finally {
      try { db.exec('COMMIT'); } catch { try { db.exec('ROLLBACK'); } catch {} }
    }
  }

  function settings(){
    if(!active()) return {mode: 'A', graceDays: 2, version: 0, eligibleFrom: null, valid: false};
    return readChatSettings(db, scope);
  }

  function meta(key){ return active() ? metaNumber(key) : null; }

  function putMetas(values){
    if(!active() || readOnly) return false;
    db.exec('BEGIN IMMEDIATE');
    try {
      if(!active()) { db.exec('ROLLBACK'); return false; }
      for(const [key, value] of Object.entries(values)){
        if(typeof key !== 'string' || key.length > 200 || !Number.isSafeInteger(value)) {
          db.exec('ROLLBACK');
          return false;
        }
        setMeta(db, key, value);
      }
      db.exec('COMMIT');
      return true;
    } catch (error) {
      try { db.exec('ROLLBACK'); } catch {}
      throw error;
    }
  }

  function updateSettings(expectedVersion, changes){
    if(!active() || readOnly) return null;
    db.exec('BEGIN IMMEDIATE');
    try {
      if(!active()) { db.exec('ROLLBACK'); return null; }
      const row = db.prepare('SELECT * FROM chat_settings WHERE scope=?').get(scope);
      const current = row ? row.version : 0;
      if(current !== expectedVersion) { db.exec('ROLLBACK'); return 'conflict'; }
      const mode = changes.mode;
      const graceDays = changes.graceDays;
      const eligibleFrom = changes.eligibleFrom ?? null;
      if(!['A', 'B', 'C'].includes(mode) || !Number.isSafeInteger(graceDays) ||
          graceDays < 1 || graceDays > 30) {
        db.exec('ROLLBACK');
        return 'invalid';
      }
      if(row){
        db.prepare(`UPDATE chat_settings SET version=version+1, mode=?, graceDays=?, eligibleFrom=?
          WHERE scope=?`).run(mode, graceDays, eligibleFrom, scope);
      } else {
        db.prepare(`INSERT INTO chat_settings(scope,version,mode,graceDays,eligibleFrom)
          VALUES(?,1,?,?,?)`).run(scope, mode, graceDays, eligibleFrom);
      }
      db.exec('COMMIT');
      return 'ok';
    } catch (error) {
      try { db.exec('ROLLBACK'); } catch {}
      throw error;
    }
  }

  function getJob(day, input, version){
    if(!active()) return null;
    return db.prepare('SELECT * FROM chat_jobs WHERE scope=? AND day=? AND input=? AND version=?')
      .get(scope, day, input, version) ?? null;
  }

  function jobsForDay(day){
    if(!active()) return [];
    return db.prepare('SELECT * FROM chat_jobs WHERE scope=? AND day=?').all(scope, day);
  }

  function claimJob({day, input, version, owner, now, leaseMs = 120000}){
    if(!active() || readOnly || !validDay(day) || typeof input !== 'string' || typeof owner !== 'string' || !owner) return null;
    db.exec('BEGIN IMMEDIATE');
    try {
      if(!active()) { db.exec('ROLLBACK'); return null; }
      const row = db.prepare('SELECT * FROM chat_days WHERE scope=? AND day=?').get(scope, day);
      if(!row) { db.exec('ROLLBACK'); return {error: 'missing'}; }
      if(row.fingerprint !== input) { db.exec('ROLLBACK'); return {error: 'stale'}; }
      const settings = readChatSettings(db, scope);
      if(!settings.valid || settings.version !== version) { db.exec('ROLLBACK'); return {error: 'stale'}; }
      const job = db.prepare('SELECT * FROM chat_jobs WHERE scope=? AND day=? AND input=? AND version=?')
        .get(scope, day, input, version);
      if(job){
        if(job.leaseUntil > now && job.owner && job.owner !== owner) {
          db.exec('ROLLBACK');
          return {error: 'busy'};
        }
        if(job.outcome === 'done') { db.exec('ROLLBACK'); return {error: 'done'}; }
        if(job.attempts >= 3 || job.outcome === 'exhausted') {
          db.exec('ROLLBACK');
          return {error: 'exhausted'};
        }
        if(job.retryAt > now) { db.exec('ROLLBACK'); return {error: 'cooling', retryAt: job.retryAt}; }
        const attempts = job.attempts + 1;
        db.prepare(`UPDATE chat_jobs SET attempts=?, leaseUntil=?, owner=?, retryAt=0, outcome=NULL
          WHERE scope=? AND day=? AND input=? AND version=?`)
          .run(attempts, now + leaseMs, owner, scope, day, input, version);
        db.exec('COMMIT');
        return {ok: true, attempts};
      }
      db.prepare(`INSERT INTO chat_jobs(scope,day,input,version,attempts,retryAt,leaseUntil,owner,outcome)
        VALUES(?,?,?,?,?,?,?,?,?)`).run(scope, day, input, version, 1, 0, now + leaseMs, owner, null);
      db.exec('COMMIT');
      return {ok: true, attempts: 1};
    } catch (error) {
      try { db.exec('ROLLBACK'); } catch {}
      throw error;
    }
  }

  function verifyJob({day, input, version, owner, now}){
    if(!active()) return false;
    const job = getJob(day, input, version);
    return !!job && job.owner === owner && job.leaseUntil > now && job.attempts <= 3 &&
      job.outcome !== 'done' && job.outcome !== 'exhausted';
  }

  function finishJob({day, input, version, owner, now, outcome = 'done'}){
    if(!active() || readOnly) return null;
    db.exec('BEGIN IMMEDIATE');
    try {
      if(!active()) { db.exec('ROLLBACK'); return null; }
      const job = db.prepare('SELECT * FROM chat_jobs WHERE scope=? AND day=? AND input=? AND version=?')
        .get(scope, day, input, version);
      if(!job) { db.exec('ROLLBACK'); return 'missing'; }
      if(job.owner !== owner) { db.exec('ROLLBACK'); return 'conflict'; }
      if(outcome === 'done'){
        db.prepare(`UPDATE chat_jobs SET outcome='done', leaseUntil=0, retryAt=0, owner=NULL
          WHERE scope=? AND day=? AND input=? AND version=?`).run(scope, day, input, version);
      } else {
        const exhausted = job.attempts >= 3;
        const retryAt = exhausted ? 0 : now + (job.attempts === 1 ? 300000 : 600000);
        db.prepare(`UPDATE chat_jobs SET outcome=?, leaseUntil=0, retryAt=?, owner=NULL
          WHERE scope=? AND day=? AND input=? AND version=?`)
          .run(exhausted ? 'exhausted' : 'failed', retryAt, scope, day, input, version);
      }
      db.exec('COMMIT');
      return 'ok';
    } catch (error) {
      try { db.exec('ROLLBACK'); } catch {}
      throw error;
    }
  }

  function dropJob(day, input, version){
    if(!active() || readOnly) return false;
    db.exec('BEGIN IMMEDIATE');
    try {
      if(!active()) { db.exec('ROLLBACK'); return false; }
      db.prepare('DELETE FROM chat_jobs WHERE scope=? AND day=? AND input=? AND version=?')
        .run(scope, day, input, version);
      db.exec('COMMIT');
      return true;
    } catch (error) {
      try { db.exec('ROLLBACK'); } catch {}
      throw error;
    }
  }

  function startAt(){ return metaNumber(`startAt:${scope}`); }

  function getDay(day){
    if(!validDay(day) || !active()) return null;
    return db.prepare('SELECT * FROM chat_days WHERE scope=? AND day=?').get(scope, day) ?? null;
  }

  function listAllDays(){
    if(!active()) return [];
    return db.prepare('SELECT * FROM chat_days WHERE scope=? ORDER BY day').all(scope);
  }

  function unpublishedDays(){
    if(!active()) return [];
    return db.prepare(`SELECT day FROM chat_days WHERE scope=? AND deleted=0
      AND rawHash IS NULL AND fingerprint IS NULL ORDER BY day DESC`).all(scope).map(r=>r.day);
  }

  function listPending(limit = 60){
    if(!active()) return [];
    const size = Math.max(1, Math.min(200, Math.floor(Number(limit) || 60)));
    return db.prepare('SELECT day FROM chat_days WHERE scope=? AND dirty=1 ORDER BY day')
      .all(scope).map(r => r.day).slice(0, size);
  }

  const DAY_FIELDS = new Set(['rev', 'dirty', 'fingerprint', 'rawHash', 'fullHash', 'summaryHash',
    'summaryInput', 'lastOkAt', 'issue', 'review', 'deleted']);

  // 受守卫写：清单字段只在绑定仍有效且 rev/fingerprint 与读取时一致时更新。
  function setDay(day, expected = {}, fields = {}){
    if(!validDay(day) || !active() || readOnly) return null;
    const updates = [];
    const values = [];
    for(const [key, value] of Object.entries(fields)){
      if(!DAY_FIELDS.has(key)) continue;
      if(key === 'issue' && !(value === null || (typeof value === 'string' && value.length <= 32))) continue;
      if(key === 'review' && value !== 0 && value !== 1) continue;
      updates.push(`${key}=?`);
      values.push(value);
    }
    if(!updates.length) return 'ok';
    db.exec('BEGIN IMMEDIATE');
    try {
      if(!active()) { db.exec('ROLLBACK'); return null; }
      const row = db.prepare('SELECT * FROM chat_days WHERE scope=? AND day=?').get(scope, day);
      if(!row) { db.exec('ROLLBACK'); return 'missing'; }
      if(expected.rev !== undefined && row.rev !== expected.rev) { db.exec('ROLLBACK'); return 'conflict'; }
      if(expected.fingerprint !== undefined && row.fingerprint !== expected.fingerprint) {
        db.exec('ROLLBACK');
        return 'conflict';
      }
      if(!active()) { db.exec('ROLLBACK'); return null; }
      db.prepare(`UPDATE chat_days SET ${updates.join(',')} WHERE scope=? AND day=?`)
        .run(...values, scope, day);
      db.exec('COMMIT');
      return 'ok';
    } catch (error) {
      try { db.exec('ROLLBACK'); } catch {}
      throw error;
    }
  }

  // 侧写意图：先登记预期旧/新哈希，再操作文件；只有源版本与输入仍一致才能补记。
  function addWrite({day, kind, rev, input, oldHash = null, newHash, byType, version = null}){
    if(!validDay(day) || !['raw', 'full', 'summary'].includes(kind) || !active() || readOnly) return null;
    if(typeof input !== 'string' || typeof newHash !== 'string') return null;
    db.exec('BEGIN IMMEDIATE');
    try {
      if(!active()) { db.exec('ROLLBACK'); return null; }
      const row = db.prepare('SELECT * FROM chat_days WHERE scope=? AND day=?').get(scope, day);
      if(!row) { db.exec('ROLLBACK'); return 'missing'; }
      if(row.rev !== rev) {
        db.exec('ROLLBACK');
        return 'conflict';
      }
      const prior = db.prepare('SELECT * FROM chat_writes WHERE scope=? AND day=? AND kind=?').get(scope, day, kind);
      if(prior){
        db.exec('ROLLBACK');
        return prior.newHash === newHash && prior.input === input && prior.rev === rev &&
          prior.oldHash === oldHash && prior.byType === byType ? 'exists' : 'conflict';
      }
      db.prepare(`INSERT INTO chat_writes(scope,day,kind,rev,input,oldHash,newHash,byType,version)
        VALUES(?,?,?,?,?,?,?,?,?)`).run(scope, day, kind, rev, input, oldHash, newHash, byType, version);
      db.exec('COMMIT');
      return 'ok';
    } catch (error) {
      try { db.exec('ROLLBACK'); } catch {}
      throw error;
    }
  }

  function listWrites(day){
    if(!active()) return [];
    if(day !== undefined) return db.prepare('SELECT * FROM chat_writes WHERE scope=? AND day=?').all(scope, day);
    return db.prepare('SELECT * FROM chat_writes WHERE scope=?').all(scope);
  }

  function finishWrite(day, kind, expected, updates = {}){
    if(!validDay(day) || !active() || readOnly) return null;
    db.exec('BEGIN IMMEDIATE');
    try {
      if(!active()) { db.exec('ROLLBACK'); return null; }
      const row = db.prepare('SELECT * FROM chat_days WHERE scope=? AND day=?').get(scope, day);
      if(!row) { db.exec('ROLLBACK'); return 'missing'; }
      if(row.rev !== expected.rev) {
        db.exec('ROLLBACK');
        return 'conflict';
      }
      const intent = db.prepare('SELECT * FROM chat_writes WHERE scope=? AND day=? AND kind=?').get(scope, day, kind);
      if(!intent) { db.exec('ROLLBACK'); return 'missing'; }
      if(intent.newHash !== expected.newHash || intent.input !== expected.input) {
        db.exec('ROLLBACK');
        return 'conflict';
      }
      const sets = [];
      const values = [];
      for(const key of ['rawHash', 'fullHash', 'summaryHash', 'summaryInput']){
        if(key in updates){ sets.push(`${key}=?`); values.push(updates[key]); }
      }
      if(sets.length){
        db.prepare(`UPDATE chat_days SET ${sets.join(',')} WHERE scope=? AND day=?`)
          .run(...values, scope, day);
      }
      db.prepare('DELETE FROM chat_writes WHERE scope=? AND day=? AND kind=?').run(scope, day, kind);
      db.exec('COMMIT');
      return 'ok';
    } catch (error) {
      try { db.exec('ROLLBACK'); } catch {}
      throw error;
    }
  }

  function dropWrite(day, kind){
    if(!active() || readOnly) return null;
    db.exec('BEGIN IMMEDIATE');
    try {
      if(!active()) { db.exec('ROLLBACK'); return null; }
      db.prepare('DELETE FROM chat_writes WHERE scope=? AND day=? AND kind=?').run(scope, day, kind);
      db.exec('COMMIT');
      return 'ok';
    } catch (error) {
      try { db.exec('ROLLBACK'); } catch {}
      throw error;
    }
  }

  const search=createSearchStore(db,scope,active,readOnly);
  function close(){ search.close();try { db.close(); } catch {} }

  function directOrigin(request,seq){
    if(!active()) return 'blocked';
    const row=db.prepare('SELECT origin,firstSeq FROM requests WHERE scope=? AND id=?').get(scope,digest(request));
    if(row?.firstSeq!=null && row.firstSeq!==seq) return 'blocked';
    if(row) return row.origin??'unknown';
    return hasOtherChatSource(db,scope)?'blocked':null;
  }
  return {scope, search, directOrigin, ...historyStores(db,scope,active,readOnly), listDirty, snapshot, settings, close, active, startAt, getDay, listAllDays,unpublishedDays,
    listPending, setDay, addWrite, listWrites, finishWrite, dropWrite, meta, putMetas, updateSettings,
    getJob, jobsForDay, claimJob, verifyJob, finishJob, dropJob, readOnly:readOnly===true};
}
