import fs from 'node:fs';
import path from 'node:path';

const day=86400000;

// Disposable only. SQLite's rollback journal commits the queue, compatibility
// store and recovery file together. Never attach a live or WAL database.
export function retention({db,root,transaction,now,hash,scope,limits}){
  const initialized=db.prepare("SELECT 1 FROM sqlite_master WHERE name='manifest'").get();
  for(const [schema,name] of [['stage','legacy'],['vault','recovery']]){
    const file=path.join(root,name+'.sqlite');
    if(schema==='vault' && !initialized)fs.closeSync(fs.openSync(file,'wx',0o600));
    const stat=fs.lstatSync(file);
    if(!stat.isFile() || stat.nlink!==1)throw Error('Unsafe rehearsal storage');
    db.prepare('ATTACH DATABASE ? AS '+schema).run(file);
  }
  for(const schema of ['main','stage','vault']){
    if(db.prepare('PRAGMA '+schema+'.journal_mode').get().journal_mode!=='delete')throw Error('Expected rollback journal');
    db.exec('PRAGMA '+schema+'.secure_delete=ON; PRAGMA '+schema+'.synchronous=FULL');
    const page=db.prepare('PRAGMA '+schema+'.page_size').get().page_size;
    const pages=(schema==='main'?64:192)*1024*1024/page;
    if(db.prepare('PRAGMA '+schema+'.max_page_count='+pages).get().max_page_count>pages)
      throw Error('Rehearsal database exceeds limit');
  }
  if(initialized){
    if(!db.prepare('SELECT 1 FROM vault.binding WHERE scope=?').get(scope))throw Error('Wrong recovery scope');
  }else{
    transaction(()=>{
      db.exec(`CREATE TABLE manifest(id TEXT PRIMARY KEY,digest TEXT);
        CREATE TABLE vault.binding(scope TEXT PRIMARY KEY);
        CREATE TABLE vault.saved(id TEXT PRIMARY KEY,body TEXT);
        CREATE TABLE vault.issues(ticket TEXT PRIMARY KEY,id TEXT,phase INTEGER,
          reason TEXT,body TEXT,created INTEGER,state TEXT);`);
      db.prepare('INSERT INTO vault.binding VALUES(?)').run(scope);
    });
  }
  const pending=db.prepare('SELECT 1 FROM pending LIMIT 1');
  const defaults={stage:64*1024*1024,issues:24*1024*1024,count:1024};
  const cost=alias=>`512+octet_length(${alias}.text)+octet_length(${alias}.refs)`;
  transaction(()=>{
    db.exec(`CREATE TABLE IF NOT EXISTS first_seen(id TEXT PRIMARY KEY,created INTEGER);
      CREATE TABLE IF NOT EXISTS decisions(ticket TEXT PRIMARY KEY,kind TEXT,reviewed INTEGER);
      CREATE TABLE IF NOT EXISTS stage.budget(used INTEGER,held INTEGER,stage INTEGER,issues INTEGER,count INTEGER);
      CREATE TRIGGER IF NOT EXISTS stage.admit AFTER INSERT ON qq BEGIN
        UPDATE budget SET used=used+${cost('NEW')};
        SELECT RAISE(ABORT,'A5 stage capacity') FROM budget WHERE used+held>stage;
      END;
      CREATE TRIGGER IF NOT EXISTS stage.release_bytes AFTER DELETE ON qq BEGIN
        UPDATE budget SET used=used-(${cost('OLD')});
      END;`);
    if(!db.prepare('SELECT 1 FROM stage.budget').get()){
      const used=db.prepare('SELECT coalesce(sum('+cost('qq')+'),0) n FROM stage.qq').get().n;
      const held=db.prepare(`SELECT coalesce(sum(512+octet_length(json_extract(body,'$.text'))+
        octet_length(json_extract(body,'$.refs'))),0) n FROM vault.saved`).get().n;
      db.prepare('INSERT INTO stage.budget VALUES(?,?,?,?,?)').run(used,held,defaults.stage,defaults.issues,defaults.count);
    }
    db.prepare('INSERT OR IGNORE INTO first_seen SELECT id,? FROM awaiting').run(now());
    if(limits)setLimits(limits);
  });
  function usage(){
    const budget=db.prepare('SELECT * FROM stage.budget').get();
    const active=db.prepare('SELECT count(*) n,coalesce(sum(octet_length(body)),0) bytes FROM vault.issues WHERE body IS NOT NULL').get();
    return {...budget,...active};
  }
  function setLimits(options){
    const u=usage();
    for(const [key,value] of Object.entries(options)){
      if(!Object.hasOwn(defaults,key) || !Number.isSafeInteger(value) || value<1 || value>defaults[key])
        throw Error('Invalid rehearsal limit');
      u[key]=value;
    }
    if(u.used+u.held>u.stage || u.bytes>u.issues || u.n>u.count)throw Error('Limit below current usage');
    db.prepare('UPDATE stage.budget SET stage=?,issues=?,count=?').run(u.stage,u.issues,u.count);
  }
  function room(body,prior=''){
    const u=usage();
    return (prior || u.n<u.count) && u.bytes+Buffer.byteLength(body)-Buffer.byteLength(prior)<=u.issues;
  }
  const saved=db.prepare('SELECT 1 FROM manifest LIMIT 1');
  function expire(){
    return transaction(()=>{
      const n=db.prepare("UPDATE vault.issues SET body=NULL,state='expired' WHERE body IS NOT NULL AND created<=?")
        .run(now()-day).changes;
      if(n)db.exec('DELETE FROM credentials WHERE ticket IN (SELECT ticket FROM vault.issues WHERE body IS NULL)');
      return n;
    });
  }
  function conflicts(){
    expire();
    return transaction(()=>db.prepare('SELECT ticket,phase,reason,created,state FROM vault.issues ORDER BY rowid').all());
  }
  function outstanding(){
    return db.prepare(`SELECT * FROM (
      SELECT ticket, state AS kind,created FROM vault.issues WHERE state!='resolved'
      UNION ALL SELECT id,'unknown',created FROM awaiting JOIN first_seen USING(id)
      UNION ALL SELECT ticket,'queue-expired',created FROM capture_expired
    ) WHERE ticket NOT IN (SELECT ticket FROM decisions)`).all();
  }
  function review(){
    expire();
    return transaction(outstanding);
  }
  function acceptGap(ticket,kind){
    expire();
    transaction(current=>{
      const item=outstanding().find(r=>r.ticket===ticket);
      if(current.phase!==2 || pending.get() || !item || item.kind!==kind ||
         !['unknown','expired','queue-expired'].includes(kind) || item.created>now()-day)throw Error('Gap not reviewable');
      db.prepare('INSERT INTO decisions VALUES(?,?,?)').run(ticket,kind,now());
    });
  }
  function compactLegacy(){
    return transaction(current=>{
      if(current.phase!==1 || pending.get())throw Error('Drain before compacting');
      const rows=db.prepare("SELECT rowid AS ordinal,* FROM stage.qq WHERE scope=? AND recorded<=? AND status IN ('received','sent','failed')")
        .all(scope,now()-day);
      // Preserve the rowid tie-breaker for records with identical timestamps.
      if(rows.length)db.exec(`
        CREATE TABLE IF NOT EXISTS stage.reserved(ordinal INTEGER PRIMARY KEY);
        INSERT OR IGNORE INTO stage.reserved SELECT max(rowid) FROM stage.qq;
        CREATE TRIGGER IF NOT EXISTS stage.reserve_order AFTER INSERT ON qq
          WHEN NEW.rowid<=(SELECT max(ordinal) FROM reserved)
          BEGIN UPDATE qq SET rowid=(SELECT max(ordinal)+1 FROM reserved) WHERE rowid=NEW.rowid; END;`);
      const save=db.prepare('INSERT INTO vault.saved VALUES(?,?)');
      const index=db.prepare('INSERT INTO manifest VALUES(?,?)');
      const mark=db.prepare('INSERT INTO stage.removed VALUES(?)');
      const remove=db.prepare('DELETE FROM stage.qq WHERE scope=? AND id=?');
      const read=db.prepare('SELECT body FROM vault.saved WHERE id=?');
      for(const row of rows){
        const body=JSON.stringify(row);
        save.run(row.id,body);
        if(read.get(row.id)?.body!==body)throw Error('Failed recovery copy');
        index.run(row.id,hash(body));
        mark.run(row.id);
        if(row.platform)mark.run(row.platform);
        db.prepare('UPDATE stage.budget SET held=held+?').run(512+Buffer.byteLength(row.text)+Buffer.byteLength(row.refs));
        remove.run(scope,row.id);
      }
      return rows.length;
    });
  }
  function restoreLegacy(){
    return transaction(current=>{
      if(current.phase!==2 || pending.get())throw Error('Drain after rollback');
      const rows=db.prepare('SELECT id,digest,body FROM manifest LEFT JOIN vault.saved USING(id)').all();
      const deleted=db.prepare('SELECT 1 FROM stage.qq_deleted WHERE scope=? AND day=? AND untilMs>=?');
      const unmark=db.prepare('DELETE FROM stage.removed WHERE id=?');
      db.exec('DROP TRIGGER IF EXISTS stage.reserve_order; DROP TABLE IF EXISTS stage.reserved');
      db.exec('UPDATE stage.budget SET held=0');
      const insert=db.prepare(`INSERT INTO stage.qq(rowid,scope,id,platform,direction,day,ts,precision,text,refs,status,recorded)
        VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`);
      let restored=0;
      for(const {id,digest,body} of rows){
        if(!body || hash(body)!==digest)throw Error('Damaged recovery copy');
        const r=JSON.parse(body);
        if(r.scope!==scope || id!==r.id)throw Error('Wrong recovery scope');
        if(deleted.get(scope,r.day,r.ts))continue;
        insert.run(r.ordinal,scope,id,r.platform,r.direction,r.day,r.ts,r.precision,r.text,r.refs,r.status,r.recorded);
        unmark.run(id);
        if(r.platform)unmark.run(r.platform);
        restored++;
      }
      db.exec('DELETE FROM manifest; DELETE FROM vault.saved');
      return restored;
    });
  }
  function seal(){
    return transaction(current=>{
      const prior=db.prepare('SELECT sealed FROM lifecycle').get();
      if(prior)return prior.sealed;
      if(current.phase!==2 || pending.get() || saved.get() || outstanding().length)throw Error('Outstanding cutover work');
      db.exec(`CREATE TRIGGER sealed_queue BEFORE INSERT ON pending BEGIN
        SELECT RAISE(ABORT,'Sealed queue'); END;`);
      const sealed=now();
      db.prepare('INSERT INTO lifecycle VALUES(?,0)').run(sealed);
      return sealed;
    });
  }
  const finalFile=path.join(root,'legacy-final.json');
  function resume(){
    transaction(()=>{
      if(fs.existsSync(finalFile))throw Error('Final archive already started');
      db.exec('DROP TRIGGER IF EXISTS sealed_queue; DELETE FROM lifecycle; DELETE FROM decisions');
    });
  }
  function retire(){
    return transaction(()=>{
      const sealed=db.prepare('SELECT sealed FROM lifecycle').get()?.sealed;
      if(sealed==null || now()<sealed+7*day || pending.get())throw Error('Retention window');
      // A crash after fsync can only replay the identical export. Never
      // overwrite a different file or purge the only copy of stage data.
      const rows=db.prepare('SELECT * FROM stage.qq WHERE scope=? ORDER BY rowid').all(scope);
      const gaps=db.prepare('SELECT * FROM decisions ORDER BY ticket').all();
      const body=JSON.stringify({version:2,scope,rows,gaps});
      try{fs.writeFileSync(finalFile,body,{flag:'wx',mode:0o600,flush:true});}
      catch(error){if(error.code!=='EEXIST')throw error;}
      const stat=fs.lstatSync(finalFile);
      if(!stat.isFile() || stat.nlink!==1 || fs.readFileSync(finalFile,'utf8')!==body)
        throw Error('Unverified final archive');
      db.prepare('DELETE FROM stage.qq WHERE scope=?').run(scope);
      db.exec(`DELETE FROM receipts; DELETE FROM owners; DELETE FROM settled; DELETE FROM awaiting;
        DELETE FROM first_seen; DELETE FROM decisions; DELETE FROM evidence; DELETE FROM credentials;
        DELETE FROM issuer; DELETE FROM capture_expired;
        DELETE FROM cuts; DELETE FROM vault.issues; DELETE FROM vault.binding; UPDATE lifecycle SET retired=1;`);
      return rows.length;
    });
  }
  // Boundaries, review decisions and stopping intake are never timer actions.
  function maintain({retireWhenDue=false}={}){
    const expired=expire();
    const {phase,queued,sealed}=transaction(current=>({
      phase:current.phase,queued:!!pending.get(),
      sealed:db.prepare('SELECT sealed FROM lifecycle').get()?.sealed
    }));
    if(queued)return {expired,action:'queued'};
    if(sealed!=null){
      if(retireWhenDue && now()>=sealed+7*day)return {expired,action:'retired',rows:retire()};
      return {expired,action:'sealed'};
    }
    if(phase===1)return {expired,action:'compact',rows:compactLegacy()};
    if(phase===2)return {expired,action:'restore',rows:restoreLegacy(),review:outstanding().length};
    return {expired,action:'collect'};
  }
  return {expire,conflicts,compactLegacy,restoreLegacy,seal,resume,retire,review,acceptGap,maintain,
    usage:()=>transaction(usage),resize:options=>transaction(()=>setLimits(options)),room};
}
