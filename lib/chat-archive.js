// M10 日归档：只读取已验证的日快照，按范围目录发布原文与滚动窗口。
// SQLite 是事实来源；仅在显式切换时读取按绑定冻结的旧档快照。
import fs from 'node:fs';
import path from 'node:path';
import {createHash, randomUUID} from 'node:crypto';
import {acquire} from './checkpoint.js';
import {dayOf} from './chatlog.js';
import {dayFilePath, listDayFiles, resolveDayFile} from './day-paths.js';
import {renderChatDay, incompleteArchive} from './daily-archive.js';
import {SUMMARY_BUDGETS, smartTrim, listWindow, readWindowFile, windowHint} from './window.js';
import {safeSlice} from './text-slice.js';
import {createHandoff} from './chat-handoff.js';
import {validDay} from './chat-days.js';

const DAY_MS = 24 * 60 * 60 * 1000;
const DRAFT_HEAD = '> 自动摘要草稿（可以用 dfy_context_summarize 重写）\n\n';

function sha256(value){ return createHash('sha256').update(value).digest('hex'); }
function fileHashOrNull(file){
  try {
    const stat = fs.lstatSync(file);
    if(!stat.isFile() || stat.isSymbolicLink() || stat.nlink !== 1) return 'unsafe';
    return sha256(fs.readFileSync(file));
  } catch (error) {
    if(error.code === 'ENOENT') return null;
    throw error;
  }
}
function header(kind, day, by){
  return `<!-- dfy-window: v1 day=${day} kind=${kind === 'full' ? 'full' : 'summary'} by=${by} -->\n`;
}
function formalBy(file, day, kind){
  try {
    const head = fs.readFileSync(file, 'utf8').slice(0, 200);
    const m = head.match(/^<!-- dfy-window: v1 day=(\d{4}-\d{2}-\d{2}) kind=(full|summary) by=(\w+) -->/);
    return m && m[1] === day && m[2] === kind && (m[3] === 'agent' || m[3] === 'background') ? m[3] : null;
  } catch { return null; }
}
function isFormal(file, day, kind){
  return !!formalBy(file, day, kind);
}
function valuesOf(tuning){
  const value = typeof tuning === 'function' ? tuning() : tuning;
  return value?.values ?? value ?? {};
}
function distance(today, day){
  return Math.round((Date.parse(today + 'T00:00:00') - Date.parse(day + 'T00:00:00')) / DAY_MS);
}
function dayNumber(day){ return Number(String(day).replaceAll('-', '')); }
function hasReview(row){
  return !!row && (row.review === 1 || row.issue === 'review');
}

export function createChatArchive({days, paths, binding, tuning, clock = Date.now, dataRoot, capture = true, chatHandoff, sessionRoot,pureDsh}){
  const root = dataRoot || paths?.dataRoot;
  const handoff=createHandoff({days,root,binding,plan:chatHandoff,sessionRoot,pureDsh});
  const snapshot=handoff?.snapshot ?? (day=>days.snapshot(day));
  // Handoff transforms the fingerprint. Compare only after that transformation.
  // This is a read exception, never permission to seal or republish a day.
  function readableWhileLive(row,snap){
    return snap?.liveOnly && snap.issue==='incomplete' && row?.rev===snap.rev &&
      row.rawHash && !row.dirty && row.fingerprint===snap.fingerprint;
  }
  const legacy=day=>handoff?.legacy(day);
  const scopeRoot = path.join(root, 'chat-scopes', days.scope);
  const rawDir = path.join(scopeRoot, 'archive', 'chat-logs');
  const ctxDir = path.join(scopeRoot, 'context');
  const lockFile = path.join(scopeRoot, 'archive.lock');
  let paused = false;

  const active = () => !!days && days.active();
  const readOnly = days?.readOnly === true;
  function owner(){
    const v = valuesOf(tuning);
    return ['plugin-dsh', 'plugin-qq'].includes(v.maintenanceMode) && v.lifecycleEnabled !== false;
  }
  function rawPath(day){ return dayFilePath(rawDir, day, '.md'); }
  function windowPath(day, kind){
    return dayFilePath(ctxDir, day, kind === 'full' ? '.full.md' : '.s.md');
  }
  function targetOf(day, kind){
    return kind === 'raw' ? rawPath(day) : windowPath(day, kind);
  }
  function hashFieldOf(kind){
    return kind === 'raw' ? 'rawHash' : kind === 'full' ? 'fullHash' : 'summaryHash';
  }

  function importDay({day,text,format},commit=false){
    if(readOnly || paused || !active() || !days.imports) return {error:'unavailable'};
    if(handoff && handoff.status().phase!=='verified') return {error:'handoff-pending'};
    const start=days.startAt();
    const before=handoff?.day ?? (Number.isFinite(start) ? dayOf(start) : null);
    if(!validDay(day) || !before || day>=before || day>=dayOf(clock())) return {error:'invalid-day',before};
    if(!['txt','md'].includes(format) || typeof text!=='string' || !text.trim() ||
       text.includes('\0') || !text.isWellFormed() || incompleteArchive(text,'')) return {error:'invalid-text'};
    if(Buffer.byteLength(text)>1048576) return {error:'too-large'};
    const header=text.match(/^# (\d{4}-\d\d-\d\d)\r?\n\r?\n- 共 \d+ 条/);
    if(header && header[1]!==day) return {error:'date-mismatch'};
    const result=days.imports.save({day,text,format},commit);
    if(result.status==='imported') scheduleSearch();
    return result;
  }

  function canPreview(day){
    if(paused || !capture || !active() || !validDay(day) || day>dayOf(clock())) return false;
    // A handoff day requires reconciliation with the old log. Its journal
    // rows alone cannot establish coverage of the incoming conversation.
    if(handoff){
      const boundary=handoff.status().day;
      if(!boundary || day<=boundary) return false;
    }
    return true;
  }

  function readDay(day,{preview=false}={}){
    if(!active() || !validDay(day)) return {error: 'unavailable'};
    const row = days.getDay(day);
    if(!row){
      const imported=days.imports?.get(day);
      if(imported) return imported;
    }
    if(legacy(day)){
      const text=handoff.raw(day);
      return text ? {day,text,rows:[],fingerprint:sha256(text),rev:0,legacy:true} : {error:'missing'};
    }
    if(!row) return {error: 'missing'};
    if(row.deleted) return {error: 'deleted'};
    const snap=snapshot(day);
    if(!snap) return {error: 'unavailable'};
    if(preview && !row.rawHash && snap.previewable && snap.rev===row.rev && canPreview(day)){
      const text=renderChatDay(day,snap.rows,{sourceNote:sourceNoteFor(day,snap.rows),includeSwitch:false});
      return active()?{day,text,partial:true}:{error:'unavailable'};
    }
    if(!snap.complete && !readableWhileLive(row,snap)) return {error: snap.issue || 'incomplete'};
    if(!row.rawHash) return {error: 'incomplete'};
    if(row.fingerprint !== snap.fingerprint) return {error: 'stale'};
    const file = rawPath(day);
    let text;
    try { text = fs.readFileSync(file, 'utf8'); } catch { return {error: 'missing'}; }
    if(sha256(text) !== row.rawHash) return {error: 'corrupt'};
    return {day, text, rows: snap.rows, fingerprint: snap.fingerprint, rev: snap.rev};
  }

  function rawText(day){
    const result = readDay(day);
    return result?.error ? null : result.text;
  }

  function listDays(){
    if(!active()) return [];
    const out = (handoff?.index()??[]).filter(f=>f.kind==='raw')
      .map(({day,chars,hash})=>({day,chars,fingerprint:hash,rev:0}));
    for(const {day,chars,fingerprint} of days.imports?.list()??[])
      out.push({day,chars,fingerprint,rev:0});
    for(const row of days.listAllDays()){
      if(legacy(row.day) || !row.rawHash || row.deleted) continue;
      const checked = readDay(row.day);
      if(checked?.error) continue;
      out.push({day: row.day, rev: row.rev, fingerprint: row.fingerprint, chars: checked.text.length});
    }
    return out.sort((a,b)=>a.day.localeCompare(b.day));
  }

  function stats(){
    const all = listDays();
    return {days: all.length, first: all[0]?.day ?? null, last: all.at(-1)?.day ?? null, dir: rawDir};
  }

  function listWindowForModel(metadataOnly=false){
    if(!active()) return [];
    const out=[];
    for(const {day,summaryChars} of days.imports?.list()??[]){
      if(!summaryChars) continue;
      const item={day,kind:'summary',by:'agent',chars:summaryChars};
      if(!metadataOnly) Object.defineProperty(item,'text',{enumerable:true,get:()=>days.imports.get(day)?.summary});
      out.push(item);
    }
    for(const {day,kind} of handoff?.index()??[]){
      if(kind==='raw')continue;
      const item=metadataOnly?{day,kind}:handoff.window(day,kind);
      if(item)out.push(item);
    }
    for(const row of days.listAllDays()){
      if(legacy(row.day))continue;
      for(const kind of ['full','summary']){
        const item=readOwnedWindow(row.day,kind);
        if(item) out.push(item);
      }
    }
    return out.sort((a,b)=>(a.day < b.day ? -1 : (a.day > b.day ? 1 : (a.kind === b.kind ? 0 : (a.kind === 'full' ? -1 : 1)))));
  }

  function windowGet(day, only){
    if(!active()) return null;
    for(const kind of only ? [only] : ['full','summary']){
      if(kind !== 'full' && kind !== 'summary') continue;
      const item=readOwnedWindow(day,kind);
      if(item) return item;
    }
    return null;
  }

  function windowText(day, only){
    if(!active()) return '';
    const item = windowGet(day, only);
    return item?.text ?? '';
  }

  function sourceText(day, source){
    if(source === 'raw') return rawText(day);
    const win = windowText(day, 'summary');
    return win || null;
  }

  function searchCatalog(){
    if(!active()) return [];
    const docs=[];
    for(const {day,kind,hash} of handoff?.index()??[]){
      if(kind==='raw' || kind==='summary') docs.push({day,kind,version:'history:'+hash});
    }
    for(const {day,fingerprint,summaryChars} of days.imports?.list()??[]){
      docs.push({day,kind:'raw',version:'import:'+fingerprint});
      // Imported summaries are immutable and deleted together with the day.
      if(summaryChars) docs.push({day,kind:'summary',version:'import:'+fingerprint+':'+summaryChars});
    }
    for(const row of days.listAllDays()){
      if(legacy(row.day) || row.deleted) continue;
      if(row.rawHash) docs.push({day:row.day,kind:'raw',version:'live:'+row.rawHash});
      if(row.summaryHash && !hasReview(row) && row.summaryInput===row.fingerprint)
        docs.push({day:row.day,kind:'summary',version:'live:'+row.summaryHash});
    }
    return docs;
  }
  function scheduleSearch(){
    days.search?.schedule(searchCatalog,sourceText,()=>!paused);
  }
  function searchDays(kind,terms){
    if(!days.search || readOnly || paused || !active()) return null;
    const docs=searchCatalog();
    const matches=days.search.candidates(kind,terms,docs);
    if(!matches) return null;
    const all=docs.filter(d=>d.kind===kind).map(d=>d.day).sort().reverse();
    return {all,matches};
  }

  // Only a current, complete day whose managed file still matches the recorded
  // hash may contribute a window. Late rows and tombstones invalidate at once.
  function readOwnedWindow(day, kind){
    if(!active() || !validDay(day)) return null;
    const row=days.getDay(day);
    if(!row && kind==='summary'){
      const text=days.imports?.get(day)?.summary;
      if(text) return {day,kind,text,by:'agent',chars:text.length};
    }
    if(legacy(day))return handoff.window(day,kind);
    if(!row || row.deleted) return null;
    const field=hashFieldOf(kind);
    const expected=row[field];
    if(!expected) return null;
    if(kind === 'summary' && hasReview(row)) return null;
    const snap=snapshot(day);
    if(!snap || (!snap.complete && !readableWhileLive(row,snap)) || snap.issue === 'deleted' || snap.issue === 'conflict') return null;
    if(row.fingerprint !== snap.fingerprint) return null;
    if(kind === 'summary' && row.summaryInput !== snap.fingerprint) return null;
    const file=windowPath(day,kind);
    let stat, raw;
    try {
      stat=fs.lstatSync(file);
      if(!stat.isFile() || stat.isSymbolicLink() || stat.nlink !== 1) return null;
      raw=fs.readFileSync(file,'utf8');
    } catch { return null; }
    if(sha256(raw) !== expected) return null;
    const m=raw.match(/^<!-- dfy-window: v1 day=(\d{4}-\d{2}-\d{2}) kind=(full|summary) by=(\w+) -->\n?/);
    if(!m || m[1] !== day || m[2] !== kind) return null;
    const body=raw.slice(m[0].length).replace(/^\n+/,'');
    return {day,kind,by:m[3],file:path.relative(ctxDir,file),text:body,chars:body.length};
  }

  function pendingDaysAll(){
    if(!active()) return [];
    const today = dayOf(clock());
    const out = [];
    for(const row of days.listAllDays()){
      if(legacy(row.day) || row.day >= today || row.deleted || !row.rawHash) continue;
      if(readDay(row.day).error) continue;
      if(isFormal(windowPath(row.day, 'summary'), row.day, 'summary')) continue;
      out.push(row.day);
    }
    return out;
  }

  function pendingDays(limit = 60){
    const size = Math.max(1, Math.min(200, Math.floor(Number(limit) || 60)));
    return pendingDaysAll().slice(0, size);
  }

  function promptPendingDays(limit = 60){
    const base = pendingDays(limit);
    const settings = days.settings();
    if(settings.mode !== 'B') return base;
    return base.filter(day => {
      const row = days.getDay(day);
      if(!row) return true;
      const jobs = days.jobsForDay(day).filter(job => job.version === settings.version &&
        job.input === row.fingerprint);
      return !jobs.some(job => job.attempts > 0 && job.outcome !== 'exhausted');
    });
  }

  function material(day, {current=false}={}){
    if(!active() || !validDay(day) || legacy(day)) return {excerpts: []};
    const row=days.getDay(day);
    if(!row || row.deleted) return {excerpts: []};
    let sourceRows;
    if(current === true){
      // The current day is deliberately incomplete; diary still gets a bounded
      // snapshot of valid rows for this binding, never another binding's cache.
      const snap=snapshot(day);
      if(!snap || snap.issue === 'deleted' || snap.issue === 'conflict' || row.issue === 'conflict') return {excerpts: []};
      sourceRows=snap.rows;
    } else {
      const result=readDay(day);
      if(result?.error) return {excerpts: []};
      sourceRows=result.rows;
    }
    const rows = sourceRows.slice(-24).map(row => ({
      time: new Date(row.ts).toLocaleTimeString('zh-CN', {hour12: false}),
      speaker: row.who === 'her' ? '我' : '对方',
      text: safeSlice(String(row.text ?? ''), 0, 240).text,
    }));
    return {excerpts: rows};
  }

  function markConflict(day, rev){
    try {
      const current = days.getDay(day);
      if(current) days.setDay(day, {rev: rev ?? current.rev}, {issue: 'conflict', dirty: 1});
    } catch { /* 下一次 tick 仍会重试 */ }
  }

  function markRetry(day, rev){
    try {
      const current = days.getDay(day);
      if(current && current.issue !== 'conflict')
        days.setDay(day, {rev: rev ?? current.rev}, {issue: 'failed', dirty: 1});
    } catch { /* 下一次 tick 仍会重试 */ }
  }

  function retire(day, snap, kind){
    const field = hashFieldOf(kind);
    const row = days.getDay(day);
    if(!row || !row[field]) return true;
    const file = targetOf(day, kind);
    let current;
    try { current = fileHashOrNull(file); } catch { markConflict(day, snap.rev); return false; }
    if(current === null) {
      const updates = {[field]: null};
      if(kind === 'summary') updates.summaryInput = null;
      days.setDay(day, {rev: snap.rev}, updates);
      return true;
    }
    if(current !== row[field]) { markConflict(day, snap.rev); return false; }
    try { fs.rmSync(file); } catch { markConflict(day, snap.rev); return false; }
    const updates = {[field]: null};
    if(kind === 'summary') updates.summaryInput = null;
    days.setDay(day, {rev: snap.rev}, updates);
    return true;
  }

  function managedWrite(day, snap, kind, content){
    const field = hashFieldOf(kind);
    const row = days.getDay(day);
    if(!row) return {ok: false, reason: 'missing'};
    const oldHash = row[field] ?? null;
    const newHash = sha256(content);
    const added = days.addWrite({day, kind, rev: snap.rev, input: snap.fingerprint,
      oldHash, newHash, byType: kind === 'raw' ? 'auto' : 'auto'});
    if(added !== 'ok' && added !== 'exists') return {ok: false, reason: added || 'conflict'};
    const target = targetOf(day, kind);
    let renamed = false;
    try {
      const current = fileHashOrNull(target);
      if(current === 'unsafe') { days.dropWrite(day, kind); return {ok: false, reason: 'unsafe'}; }
      const updates = {[field]: newHash, ...(kind === 'summary' ? {summaryInput: snap.fingerprint} : {})};
      if(current === newHash){
        const done = days.finishWrite(day, kind,
          {rev: snap.rev, fingerprint: snap.fingerprint, input: snap.fingerprint, newHash}, updates);
        return done === 'ok' ? {ok: true, newHash} : {ok: false, reason: done || 'conflict'};
      }
      if(current !== oldHash){
        days.dropWrite(day, kind);
        return {ok: false, reason: 'conflict'};
      }
      fs.mkdirSync(path.dirname(target), {recursive: true, mode: 0o700});
      if(fs.lstatSync(path.dirname(target)).isSymbolicLink()) throw Error('unsafe');
      const tmp = target + '.' + randomUUID() + '.tmp';
      try {
        fs.writeFileSync(tmp, content, {encoding: 'utf8', flag: 'wx', mode: 0o600});
        const fd = fs.openSync(tmp, 'r+');
        try { fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
        if(!active() || days.getDay(day)?.rev !== snap.rev) {
          days.dropWrite(day, kind);
          return {ok: false, reason: 'conflict'};
        }
        fs.renameSync(tmp, target);
        renamed = true;
      } finally { fs.rmSync(tmp, {force: true}); }
      if(sha256(fs.readFileSync(target)) !== newHash) {
        days.dropWrite(day, kind);
        return {ok: false, reason: 'corrupt'};
      }
      const done = days.finishWrite(day, kind,
        {rev: snap.rev, fingerprint: snap.fingerprint, input: snap.fingerprint, newHash}, updates);
      if(done !== 'ok'){
        try { if(fileHashOrNull(target) === newHash) fs.rmSync(target); } catch {}
        days.dropWrite(day, kind);
        return {ok: false, reason: done || 'conflict'};
      }
      return {ok: true, newHash};
    } catch {
      if(!renamed) { try { days.dropWrite(day, kind); } catch {} }
      return {ok: false, reason: 'error'};
    }
  }

  function recoverWrites(){
    if(!active()) return;
    for(const intent of days.listWrites()){
      if(!active()) return;
      const row = days.getDay(intent.day);
      if(!row) { days.dropWrite(intent.day, intent.kind); continue; }
      if(row.rev !== intent.rev){
        days.dropWrite(intent.day, intent.kind);
        continue;
      }
      const target = targetOf(intent.day, intent.kind);
      let current;
      try { current = fileHashOrNull(target); } catch { current = 'unsafe'; }
      if(current === intent.newHash){
        const updates = {[hashFieldOf(intent.kind)]: intent.newHash,
          ...(intent.kind === 'summary' ? {summaryInput: intent.input} : {})};
        days.finishWrite(intent.day, intent.kind,
          {rev: intent.rev, fingerprint: intent.input, input: intent.input, newHash: intent.newHash}, updates);
        continue;
      }
      const oldOk = intent.oldHash === null ? current === null : current === intent.oldHash;
      days.dropWrite(intent.day, intent.kind);
      if(!oldOk && current !== 'unsafe') markConflict(intent.day, intent.rev);
    }
  }

  function sourceNoteFor(day, rows){
    if(day===handoff?.day)return '切换日：按授权旧会话归档，与插件采集记录核对。';
    const sources = new Set(rows.map(row => row.source));
    const note = [];
    if(sources.has('dsh') && sources.has('qq')) note.push('来源：DSH 直聊与 QQ 主人私聊的混合证据，仅含已确认收发的消息。');
    else if(sources.has('qq')) note.push('来源：QQ 主人私聊的已确认收发消息，不含未授权会话。');
    else note.push('来源：DSH 直聊采集，仅含已确认的直接对话。');
    const startAt = days.startAt?.();
    if(startAt) {
      const d = new Date(startAt);
      const p = n => String(n).padStart(2, '0');
      note.push(`起始时间：${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}（本范围副本从此开始，更早历史不并入）。`);
    }
    return note.join('\n');
  }

  function isolateStaleSummary(day, snap, row, {force = false, forceReview = false} = {}){
    const file = windowPath(day, 'summary');
    // An untracked file placed by a user was never this archive's summary.
    // Never move or overwrite it; it simply does not participate in reads.
    if(row.summaryHash === null && row.summaryInput === null) return 'none';
    let current;
    try { current = fileHashOrNull(file); } catch { current = 'unsafe'; }
    if(current === 'unsafe' || row.summaryHash === null || current !== row.summaryHash) {
      markConflict(day, snap.rev);
      return 'conflict';
    }
    const by = formalBy(file, day, 'summary');
    // A hash-matching mechanical auto draft is not a formal summary; leave it
    // to the normal window/retirement path instead of treating it as stale.
    if(!by) return 'none';
    const valid = !force && row.summaryInput === snap.fingerprint;
    if(valid) return 'none';
    const stamp = new Date(clock()).toISOString().replace(/[-:.TZ]/g, '');
    const dir = path.join(ctxDir, '_replaced');
    const target = path.join(dir, `${path.basename(file)}.${forceReview || by === 'agent' ? 'review' : 'stale'}-${stamp}`);
    try {
      fs.mkdirSync(dir, {recursive: true, mode: 0o700});
      fs.renameSync(file, target);
    } catch {
      markRetry(day, snap.rev);
      return 'failed';
    }
    const updates = {summaryHash: null, summaryInput: null, issue: null, dirty: 1};
    if(forceReview || by === 'agent') updates.review = 1;
    const updated = days.setDay(day, {rev: snap.rev}, updates);
    if(updated !== 'ok'){
      try { fs.renameSync(target, file); } catch {}
      markRetry(day, snap.rev);
      return 'failed';
    }
    return 'moved';
  }

  function publishDay(snap, now, today){
    const day = snap.day;
    const row = days.getDay(day);
    if(!row) return false;
    const raw = renderChatDay(day, snap.rows, {
      sourceNote: sourceNoteFor(day, snap.rows), includeSwitch: false,
    });
    let rawIntact = false;
    try {
      rawIntact = sha256(raw) === row.rawHash && row.fingerprint === snap.fingerprint &&
        fileHashOrNull(rawPath(day)) === row.rawHash;
    } catch { rawIntact = false; }
    if(!rawIntact){
      const rawWrite = managedWrite(day, snap, 'raw', raw);
      if(!rawWrite.ok) {
        if(rawWrite.reason === 'conflict' || rawWrite.reason === 'unsafe') markConflict(day, snap.rev);
        else if(rawWrite.reason !== 'error') {
          const current = days.getDay(day);
          if(current) days.setDay(day, {rev: snap.rev}, {dirty: 1, issue: 'failed'});
        }
        return false;
      }
    }
    const dist = distance(today, day);
    let reviewed = hasReview(row);
    let issue = !reviewed && row.issue === 'too-large' ? 'too-large' : null;
    if(dist >= 1){
      const stale=isolateStaleSummary(day, snap, row);
      if(stale === 'conflict' || stale === 'failed') return false;
      if(stale === 'moved'){
        reviewed = hasReview(days.getDay(day));
        issue = null;
      }
    }
    if(day===handoff?.day && !row.summaryHash && !reviewed){
      const prior=handoff.window(day,'summary');
      if(prior && prior.by!=='auto'){
        const imported=managedWrite(day,snap,'summary',header('summary',day,prior.by)+prior.text);
        if(!imported.ok){markConflict(day,snap.rev);return false;}
      }
    }
    const formalSummary = isFormal(windowPath(day, 'summary'), day, 'summary');
    let wroteSummary = false;
    if(dist === 0){
      if(!formalSummary && !retire(day, snap, 'summary')) return false;
      if(!retire(day, snap, 'full')) return false;
      retire(day, snap, 'summary');
      const current = days.getDay(day);
      if(current) days.setDay(day, {rev: snap.rev}, {summaryInput: formalSummary ? current.summaryInput : null});
    } else if(dist === 1){
      if(formalSummary){
        if(!retire(day, snap, 'full')) return false;
      } else {
        const fullContent = header('full', day, 'auto') + raw;
        const full = managedWrite(day, snap, 'full', fullContent);
        if(!full.ok) { if(full.reason === 'conflict' || full.reason === 'unsafe') markConflict(day, snap.rev); return false; }
        if(!retire(day, snap, 'summary')) return false;
      }
    } else if(dist >= 2 && dist <= 6){
      if(!retire(day, snap, 'full')) return false;
      if(!formalSummary){
        const budget = SUMMARY_BUDGETS[dist] ?? 80;
        const body = DRAFT_HEAD + smartTrim(raw, Math.max(120, budget - DRAFT_HEAD.length));
        const summary = managedWrite(day, snap, 'summary',
          header('summary', day, 'auto') + body);
        if(!summary.ok) { if(summary.reason === 'conflict' || summary.reason === 'unsafe') markConflict(day, snap.rev); return false; }
        wroteSummary = true;
      }
    } else {
      if(!retire(day, snap, 'full')) return false;
      if(!formalSummary && !retire(day, snap, 'summary')) return false;
      if(formalSummary) {
        // 保留角色/后台稿，不自动撤下。
      }
      const current = days.getDay(day);
      if(current && !formalSummary) days.setDay(day, {rev: snap.rev}, {summaryInput: null});
    }
    const updates = {
      dirty: 0, issue: reviewed ? null : issue, lastOkAt: now, fingerprint: snap.fingerprint,
      ...(wroteSummary ? {summaryInput: snap.fingerprint} : {}),
    };
    const done = days.setDay(day, {rev: snap.rev}, updates);
    return done === 'ok';
  }

  function tick(now = clock()){
    if(readOnly) return {ok: false, days: [], reason: 'read-only'};
    if(paused || !active()) return {ok: false, days: [], reason: 'paused'};
    if(!owner()) return {ok: false, days: [], reason: 'owner'};
    try {
      fs.mkdirSync(scopeRoot, {recursive: true, mode: 0o700});
      const stat = fs.lstatSync(scopeRoot);
      if(!stat.isDirectory() || stat.isSymbolicLink()) return {ok: false, days: [], reason: 'unsafe'};
    } catch { return {ok: false, days: [], reason: 'unavailable'}; }
    if(!acquire(lockFile)) return {ok: false, days: [], reason: 'busy', busy: true};
    const done = [];
    const today = dayOf(now);
    try {
      if(handoff && !handoff.advance(now,valuesOf(tuning).maintenanceMode))
        return {ok:false,days:[],reason:handoff.issue};
      recoverWrites();
      const candidates = new Set(days.listDirty(8));
      for(const row of days.listAllDays()){
        const dist = distance(today, row.day);
        if(dist >= 1 && dist <= 7 && row.rawHash) candidates.add(row.day);
      }
      for(const day of [...candidates].sort()){
        if(!active()) break;
        if(!validDay(day) || day >= today || legacy(day)) continue;
        const snap=snapshot(day);
        if(!snap) continue;
        try {
          if(snap.issue === 'deleted'){
            const formalSummary=isFormal(windowPath(day, 'summary'), day, 'summary');
            const latest=days.getDay(day);
            const untracked=latest?.summaryHash===null && latest?.summaryInput===null;
            if(!untracked){
              const stale=isolateStaleSummary(day, snap, latest, {force:true, forceReview:true});
              if(stale === 'conflict' || stale === 'failed') continue;
            }
            if(!retire(day, snap, 'raw') || !retire(day, snap, 'full')) continue;
            if(formalSummary){
              // Formal role/background results are never discarded by a day
              // deletion. Move them aside for review and keep the tombstone.
            } else if(!retire(day, snap, 'summary')) continue;
            const current = days.getDay(day);
            if(current && days.setDay(day, {rev: snap.rev}, {dirty: 0, issue: null, fingerprint: null}) === 'ok')
              done.push(day);
            continue;
          }
          if(snap.rows.length === 0){
            if(!snap.complete) { setIncomplete(day, snap); continue; }
            if(!retire(day, snap, 'raw') || !retire(day, snap, 'full') || !retire(day, snap, 'summary')) continue;
            const current = days.getDay(day);
            if(current && days.setDay(day, {rev: snap.rev}, {dirty: 0, issue: null,
              fingerprint: snap.fingerprint, lastOkAt: now, summaryInput: null}) === 'ok') done.push(day);
            continue;
          }
          if(snap.issue === 'conflict') { markConflict(day, snap.rev); continue; }
          if(!snap.complete){
            if(!readableWhileLive(days.getDay(day),snap)) setIncomplete(day, snap);
            continue;
          }
          if(publishDay(snap, now, today)) done.push(day);
        } catch { markConflict(day, snap.rev); }
      }
      scheduleSearch();
      return {ok: true, days: done};
    } finally {
      try { fs.rmSync(lockFile, {force: true}); } catch {}
    }
  }

  function setIncomplete(day, snap){
    const issue = snap.issue || 'incomplete';
    try {
      const current = days.getDay(day);
      if(current && current.issue !== issue) days.setDay(day, {rev: snap.rev}, {dirty: 1, issue});
    } catch { /* 下一轮重试 */ }
  }

  function summarize(day, text){
    if(readOnly) throw Error('read-only');
    if(!active()) throw Error('unavailable');
    if(!owner()) throw Error('inactive');
    const checked = readDay(day);
    if(checked?.error) throw Error(checked.error);
    const settings = days.settings();
    const result = commitSummary({day, text, by: 'agent', fingerprint: checked.fingerprint,
      version: settings.version});
    if(result.error) throw Error(result.error);
    return {day: result.day, chars: result.chars, text: String(text ?? '').trim(),
      truncated: result.truncated, note: result.note ?? ''};
  }

  function commitSummary(input = {}){
    if(readOnly) return {error: 'read-only'};
    const day = String(input.day ?? '');
    const by = input.by;
    if(by !== 'agent' && by !== 'background') return {error: 'invalid-source'};
    const checked = readDay(day);
    if(legacy(day) && !checked.imported)return {error:'legacy-read-only'};
    if(checked?.error) return {error: checked.error};
    if(input.fingerprint && input.fingerprint !== checked.fingerprint) return {error: 'stale'};
    const row = days.getDay(day);
    if(!row && !checked.imported) return {error: 'incomplete'};
    if(checked.imported && by!=='agent') return {error:'inactive'};
    const settings = days.settings();
    const version = input.version === undefined ? settings.version : input.version;
    if(!settings.valid || version !== settings.version) return {error: 'stale'};
    if(by === 'background'){
      if(hasReview(row)) return {error: 'review'};
      if(!['B', 'C'].includes(settings.mode)) return {error: 'inactive'};
      if(!days.verifyJob({day, input: checked.fingerprint, version, owner: input.owner, now: clock()}))
        return {error: 'busy'};
    }
    let body = String(input.text ?? '').trim();
    if(!body) return {error: 'invalid-text'};
    let truncated = false;
    if(body.length > 6000){
      if(by === 'background') return {error: 'invalid-text'};
      const cut = safeSlice(body, 0, 6000);
      body = cut.text;
      truncated = true;
    }
    if(checked.imported){
      if(paused || input.fingerprint!==checked.fingerprint) return {error:'stale'};
      if(!days.imports.summarize(day,checked.fingerprint,body)) return {error:'conflict'};
      scheduleSearch();
      return {day,chars:body.length,truncated};
    }
    const file = windowPath(day, 'summary');
    const existing = readWindowFile(ctxDir, day, 'summary');
    const formalExisting = isFormal(file, day, 'summary');
    const currentFileHash = fileHashOrNull(file);
    if(currentFileHash === 'unsafe') return {error: 'conflict'};
    if(existing){
      if(row.summaryHash === null || currentFileHash !== row.summaryHash) return {error: 'conflict'};
      if(formalExisting && day===handoff?.day && ['agent','background'].includes(handoff.window(day,'summary')?.by))return {error:'legacy-read-only'};
      if(formalExisting && existing.by === 'agent' && by === 'background') return {error: 'conflict'};
      if(existing.text.trim() === body && row.summaryInput === checked.fingerprint &&
          existing.by === by) {
        if(by === 'background') days.finishJob({day, input: checked.fingerprint, version,
          owner: input.owner, now: clock(), outcome: 'done'});
        days.setDay(day, {rev: row.rev}, {issue: null, dirty: 1, ...(by === 'agent' ? {review: 0} : {})});
        return {day, chars: body.length, truncated: false, unchanged: true};
      }
    }
    const content = header('summary', day, by) + body + '\n';
    const newHash = sha256(content);
    const oldHash = row.summaryHash ?? null;
    const added = days.addWrite({day, kind: 'summary', rev: row.rev, input: checked.fingerprint,
      oldHash, newHash, byType: by});
    if(added !== 'ok' && added !== 'exists') return {error: added === 'conflict' ? 'conflict' : 'stale'};
    let renamed = false;
    try {
      fs.mkdirSync(path.dirname(file), {recursive: true, mode: 0o700});
      const current = fileHashOrNull(file);
      if(current !== oldHash && current !== newHash) {
        days.dropWrite(day, 'summary');
        return {error: 'conflict'};
      }
      if(current !== newHash){
        const tmp = file + '.' + randomUUID() + '.tmp';
        try {
          fs.writeFileSync(tmp, content, {encoding: 'utf8', flag: 'wx', mode: 0o600});
          const fd = fs.openSync(tmp, 'r+');
          try { fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
          if(!active() || days.getDay(day)?.rev !== row.rev) throw Error('changed');
          fs.renameSync(tmp, file);
          renamed = true;
        } finally { fs.rmSync(tmp, {force: true}); }
        if(sha256(fs.readFileSync(file)) !== newHash) throw Error('corrupt');
      }
      const done = days.finishWrite(day, 'summary',
        {rev: row.rev, fingerprint: checked.fingerprint, input: checked.fingerprint, newHash},
        {summaryHash: newHash, summaryInput: checked.fingerprint});
      if(done !== 'ok'){
        if(renamed && fileHashOrNull(file) === newHash) { try { fs.rmSync(file); } catch {} }
        days.dropWrite(day, 'summary');
        return {error: done === 'conflict' ? 'stale' : 'conflict'};
      }
      days.setDay(day, {rev: row.rev}, {issue: null, dirty: 1, ...(by === 'agent' ? {review: 0} : {})});
      if(by === 'background') days.finishJob({day, input: checked.fingerprint, version,
        owner: input.owner, now: clock(), outcome: 'done'});
      scheduleSearch();
      return {day, chars: body.length, truncated, unchanged: false,
        ...(truncated ? {note: '超过 6000 字符，只存了前面一段'} : {})};
    } catch {
      if(!renamed) { try { days.dropWrite(day, 'summary'); } catch {} }
      return {error: 'conflict'};
    }
  }

  function summaryComplete(day){
    if(!active()) return false;
    const row = days.getDay(day);
    if(!row) return !!days.imports?.get(day)?.summary;
    if(!row || !row.summaryHash || row.summaryInput !== row.fingerprint || hasReview(row)) return false;
    const checked=readDay(day);
    if(checked?.error || row.summaryInput !== checked.fingerprint) return false;
    const item=readOwnedWindow(day,'summary');
    return !!item && (item.by === 'agent' || item.by === 'background');
  }

  function markIssue(day, issue){
    if(!active() || readOnly) return false;
    const row = days.getDay(day);
    if(!row) return false;
    return days.setDay(day, {rev: row.rev}, {issue, dirty: 1}) === 'ok';
  }

  function reviewRequired(day){
    if(!active() || !validDay(day)) return false;
    return hasReview(days.getDay(day));
  }

  function settings(){ return days.settings(); }

  function version(){
    const current = days.settings();
    return sha256(JSON.stringify([days.scope, scopeRoot, current.version]));
  }

  const ISSUE_RANK = ['unavailable', 'paused', 'gap', 'stale', 'backlog', 'conflict', 'incomplete',
    'too-large', 'failed', 'review'];
  function healthIssue(now, currentSettings){
    if(paused) return 'paused';
    if(!active()) return 'unavailable';
    let best = null;
    const consider = issue => {
      if(!issue) return;
      const rank = ISSUE_RANK.indexOf(issue);
      if(best === null || (rank >= 0 && (ISSUE_RANK.indexOf(best) < 0 || rank < ISSUE_RANK.indexOf(best)))) best = issue;
    };
    consider(handoff?.issue);
    const configured = days.meta(`qqConfigured:${days.scope}`) === 1 || days.meta(`qqAt:${days.scope}`) !== null;
    if(configured){
      const at = days.meta(`qqAt:${days.scope}`);
      const queued = days.meta(`qqPending:${days.scope}`);
      const gap = days.meta(`qqGap:${days.scope}`);
      if(gap === 1) consider('gap');
      if(at === null) consider('incomplete');
      else if(Math.abs(now - at) > 120000) consider('stale');
      if(at !== null && Math.abs(now - at) <= 120000){
        if(queued === null || queued < 0) consider('incomplete');
        else if(queued > 0) consider('backlog');
      }
    }
    for(const row of days.listAllDays()){
      if(legacy(row.day) || row.deleted || row.day >= dayOf(now)) continue;
      const snap=snapshot(row.day);
      if(!snap) continue;
      const issue = readableWhileLive(row,snap)?null:!snap.complete ? (snap.issue || 'incomplete') : snap.issue;
      consider(issue);
      if(snap.review) consider('review');
    }
    if(!best && currentSettings?.valid === false) best = 'unavailable';
    return best;
  }

  function health(now = clock()){
    const currentSettings = days.settings();
    const available = active();
    let pendingCount = null;
    let lastDay = null;
    try {
      if(available) {
        pendingCount = pendingDaysAll().length;
        lastDay = stats().last;
      }
    } catch { pendingCount = null; lastDay = null; }
    return {
      capture: paused ? 'paused' : (available && capture ? 'on' : available ? 'off' : 'unavailable'),
      maintenance: valuesOf(tuning).maintenanceMode ?? 'off',
      lastDay,
      pending: pendingCount,
      queue: available ? days.meta(`qqPending:${days.scope}`) : null,
      queueAt: available ? days.meta(`qqAt:${days.scope}`) : null,
      issue: healthIssue(now, currentSettings),
      ...(handoff && available ? {handoff:handoff.status()} : {}),
    };
  }

  function acceptQQSignal({at, pending, gap} = {}, now = clock()){
    if(readOnly || !active() || !Number.isSafeInteger(at) || Math.abs(now - at) > 120000 ||
        !Number.isSafeInteger(pending) || pending < 0 || typeof gap !== 'boolean') return false;
    const prior = days.meta(`qqAt:${days.scope}`);
    if(prior !== null && at < prior) return false;
    const priorGap = days.meta(`qqGap:${days.scope}`);
    return days.putMetas({
      [`qqConfigured:${days.scope}`]: 1,
      [`qqAt:${days.scope}`]: at,
      [`qqPending:${days.scope}`]: pending,
      [`qqGap:${days.scope}`]: gap || priorGap === 1 ? 1 : 0,
    });
  }

  function markQQConfigured(){
    if(!active() || readOnly) return false;
    return days.putMetas({[`qqConfigured:${days.scope}`]: 1});
  }

  function saveSettings(input = {}, {now = clock(), billable = true} = {}){
    if(readOnly) return {error: 'read-only'};
    if(!active()) return {error: 'unavailable'};
    if(input.version !== version()) return {error: 'stale'};
    const current = days.settings();
    const mode = input.mode;
    const graceDays = input.graceDays;
    if(!['A', 'B', 'C'].includes(mode) || !Number.isSafeInteger(graceDays) ||
        graceDays < 1 || graceDays > 30) return {error: 'invalid'};
    if((input.confirmCost === true) !== (mode !== 'A')) return {error: 'invalid'};
    if(!current.valid && mode !== 'A') return {error: 'inactive'};
    if(mode !== 'A' && !billable) return {error: 'inactive'};
    if(current.valid && current.mode === mode && current.graceDays === graceDays) return {ok: true};
    const eligibleFrom = mode === 'A' ? null
      : (current.mode !== mode || current.graceDays !== graceDays || !current.eligibleFrom
        ? dayOf(now) : current.eligibleFrom);
    const result = days.updateSettings(current.version, {mode, graceDays, eligibleFrom});
    return result === 'ok' ? {ok: true} : {error: result || 'unavailable'};
  }

  function pause(value = true){ paused = !!value; if(!paused) scheduleSearch(); }
  scheduleSearch();
  return {scope: days.scope, root: scopeRoot, rawDir, ctxDir,
    readToolDay:day=>readDay(day,{preview:true}),
    unpublishedDays:()=>days.unpublishedDays().filter(canPreview),
    searchDays, reindex:()=>paused?0:days.search.batch(searchCatalog,sourceText),
    tick, importDay, readDay, rawText, listDays, stats, pendingDays, pendingDaysAll, promptPendingDays, material, commitSummary, summarize,
    legacyDigest:name=>active()?handoff?.digest(name):null,
    summaryDays:()=>[...new Set(listWindowForModel(true).filter(w=>w.kind==='summary').map(w=>w.day))],
    listWindow: listWindowForModel, windowGet, windowText, sourceText, hint: () => {
      const list=listWindowForModel(true);
      if(!list.length) return '';
      const first=list[0].day,last=list.at(-1).day;
      const range=first===last?first:`${first.slice(5)}~${last.slice(5)}`;
      return `（手上还有 ${range} 的对话窗口，越远越粗略。要翻用 dfy_context_list）`;
    },
    settings, version, health, acceptQQSignal, markQQConfigured, saveSettings, updateSettings: days.updateSettings,
    summaryComplete, markIssue, reviewRequired, configVersion: () => days.settings().version, days,
    pause, paused: () => paused, active, pathFor: targetOf};
}
