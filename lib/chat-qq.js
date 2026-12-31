import {dayOf} from './chatlog.js';

// One durable row per platform input or outbound attempt. A receipt can
// precede the unknown event. No global cursor can skip an out-of-order item.
export function qqStore(db,scope,bound,digest){
  db.exec(`CREATE TABLE IF NOT EXISTS qq(
    scope TEXT, id TEXT, platform TEXT, direction TEXT, day TEXT, ts INTEGER,
    precision TEXT, text TEXT, refs TEXT, status TEXT, recorded INTEGER,
    PRIMARY KEY(scope,id), UNIQUE(scope,direction,platform));
    CREATE INDEX IF NOT EXISTS qq_day ON qq(scope,day,ts);
    CREATE TABLE IF NOT EXISTS qq_deleted(scope TEXT,day TEXT,untilMs INTEGER,
      PRIMARY KEY(scope,day));`);
  const find=db.prepare('SELECT * FROM qq WHERE scope=? AND id=?');
  const platformUsed=db.prepare('SELECT id FROM qq WHERE scope=? AND direction=? AND platform=?');
  const cutoff=db.prepare('SELECT untilMs FROM qq_deleted WHERE scope=? AND day=?');
  const removed=db.prepare('SELECT 1 FROM removed WHERE id=?');
  const insert=db.prepare('INSERT INTO qq VALUES(?,?,?,?,?,?,?,?,?,?,?)');
  const finish=db.prepare('UPDATE qq SET status=?,platform=? WHERE scope=? AND id=?');
  const token=value=>typeof value==='string' && /^[a-zA-Z0-9_-]{1,128}$/.test(value) && value!=='0';
  function save(event){
    if(!event || !token(event.id))return 'missing';
    const {direction,ts,precision,text,status,refs,platform}=event;
    const incoming=direction==='in';
    if(!Number.isSafeInteger(ts) || ts<bound.boundAt || ts>Date.now()+60000 ||
      !(precision==='local-ms' || (incoming && precision==='platform-s' && ts%1000===0)) ||
      typeof text!=='string' || text.includes('\0') || !Array.isArray(refs) || (!text && !refs.length) ||
      refs.some(r=>typeof r!=='string'|| !/^[a-z_]{1,32}:[a-f0-9]{64}$/.test(r)) ||
      (incoming ? status!=='received' || platform!==event.id :
        direction!=='out' || !['unknown','failed','sent'].includes(status)) ||
      (incoming || status==='sent' ? !token(platform) : platform!=null))return 'invalid';
    const day=dayOf(ts), id=digest(['qq',scope,direction,event.id]);
    const pid=platform?digest(['platform',scope,direction,platform]):null;
    if(removed.get(id) || (pid && removed.get(pid)) || ts<=cutoff.get(scope,day)?.untilMs)return 'deleted';
    const prior=find.get(scope,id), attachments=JSON.stringify(refs);
    if(pid && (platformUsed.get(scope,direction,pid)?.id??id)!==id)return 'conflict';
    if(prior){
      if(prior.text!==text || prior.refs!==attachments ||
        (!(incoming && precision==='local-ms' && prior.precision===precision) &&
          (prior.ts!==ts || prior.precision!==precision)))return 'conflict';
      if(status==='unknown' || (status===prior.status && pid===prior.platform))return 'duplicate';
      if(prior.status!=='unknown')return 'conflict';
      finish.run(status,pid,scope,id);
      return 'updated';
    }
    insert.run(scope,id,pid,direction,day,ts,precision,text,attachments,status,Date.now());
    return 'inserted';
  }
  return {
    save,
    day(date){
      return db.prepare(`SELECT 'qq' AS source, id, platform, direction, ts, precision, text, refs, status, recorded,
        CASE direction WHEN 'in' THEN 'me' ELSE 'her' END AS who FROM qq
        WHERE scope=? AND day=? ORDER BY ts,rowid`).all(scope,date).map(r=>({...r,refs:JSON.parse(r.refs)}));
    },
    remove(date){
      db.prepare('INSERT OR REPLACE INTO qq_deleted VALUES(?,?,?)').run(scope,date,Date.now());
      for(const field of ['id','platform']){
        db.prepare(`INSERT OR IGNORE INTO removed SELECT ${field} FROM qq
          WHERE scope=? AND day=? AND ${field} IS NOT NULL`).run(scope,date);
      }
      return db.prepare('DELETE FROM qq WHERE scope=? AND day=?').run(scope,date).changes;
    }
  };
}
