// Disposable A5 rehearsal. No production entry point, config or network access.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {createHash} from 'node:crypto';
import {retention} from './a5-retention.mjs';
import {correction} from './a5-evidence.mjs';

const hash=value=>createHash('sha256').update(value).digest('hex');

// The marker and the queue's AUTOINCREMENT counter share the same write lock.
// Delivery and ACKs remain at-least-once.
export function openCutover({dir,binding,legacy,journal,now=Date.now,authority,limits}){
  const root=fs.realpathSync(dir);
  if(path.dirname(root)!==fs.realpathSync(os.tmpdir()) || !/^dfy-a5-cut-\w+$/.test(path.basename(root)))
    throw Error('Expected temporary A5 directory');
  const file=path.join(root,'pending.sqlite');
  const stat=fs.lstatSync(file);
  if(!stat.isFile() || stat.nlink!==1)throw Error('Unsafe rehearsal queue');
  const b=binding.read();
  const peer=hash('private:123');
  const scope=hash(JSON.stringify([peer,b.chatSessionId,b.grant,b.revision]));
  function check(){
    const current=binding.read();
    if(!b.grant || !b.chatSessionId || current.grant!==b.grant ||
       current.chatSessionId!==b.chatSessionId || current.revision!==b.revision)
      throw Error('Retired cutover');
  }
  check();
  const db=new DatabaseSync(file);
  if(!db.prepare("SELECT 1 FROM sqlite_master WHERE name='capture_order'").get()){
    db.close();
    throw Error('Expected ordered queue');
  }
  db.exec(`PRAGMA synchronous=FULL; PRAGMA secure_delete=ON;
    CREATE TABLE IF NOT EXISTS lifecycle(sealed INTEGER,retired INTEGER);
    CREATE TABLE IF NOT EXISTS awaiting(id TEXT PRIMARY KEY);
    CREATE TABLE IF NOT EXISTS settled(id TEXT PRIMARY KEY);
    CREATE TABLE IF NOT EXISTS evidence(ticket TEXT PRIMARY KEY,digest TEXT);
    CREATE TABLE IF NOT EXISTS credentials(ticket TEXT PRIMARY KEY,issued INTEGER,accepted INTEGER,signature TEXT);
    CREATE TABLE IF NOT EXISTS issuer(fingerprint TEXT PRIMARY KEY);
    CREATE TABLE IF NOT EXISTS cuts(phase INTEGER PRIMARY KEY,scope TEXT,throughSeq INTEGER);
    CREATE TABLE IF NOT EXISTS owners(id TEXT PRIMARY KEY,phase INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS receipts(platform TEXT PRIMARY KEY,id TEXT NOT NULL);`);
  const head=db.prepare('SELECT * FROM cuts ORDER BY phase DESC LIMIT 1');
  const high=db.prepare("SELECT seq FROM sqlite_sequence WHERE name='pending'");
  const add=db.prepare('INSERT INTO cuts VALUES(?,?,?)');
  const find=db.prepare('SELECT phase FROM owners WHERE id=?');
  const claim=db.prepare('INSERT INTO owners VALUES(?,?)');
  const ack=db.prepare('INSERT OR IGNORE INTO receipts VALUES(?,?)');
  const owner=db.prepare('SELECT id FROM receipts WHERE platform=?');
  const phaseAt=db.prepare('SELECT max(phase) AS phase FROM cuts WHERE throughSeq<?');
  const lifecycle=db.prepare('SELECT * FROM lifecycle');
  function transaction(fn){
    check();
    db.exec('BEGIN IMMEDIATE');
    try{
      if(lifecycle.get()?.retired)throw Error('Retired cutover');
      const current=head.get();
      const last=high.get()?.seq??0;
      if(current && (current.scope!==scope || current.throughSeq>last))throw Error('Invalid cutover state');
      const result=fn(current,last);
      check();
      db.exec('COMMIT');
      return result;
    }catch(e){
      // SQLite can roll back the transaction itself on a storage error.
      try{db.exec('ROLLBACK');}catch{}
      throw e;
    }
  }
  let maintenance;
  try{
    if(lifecycle.get()?.retired)throw Error('Retired cutover');
    maintenance=retention({db,root,transaction,now,hash,limits,scope:hash(JSON.stringify([b.grant,b.revision,b.chatSessionId]))});
    transaction((current,last)=>{
      const fingerprint=authority?hash(authority.export({type:'spki',format:'der'})):'disabled';
      const pinned=db.prepare('SELECT fingerprint FROM issuer').get();
      if(!pinned)db.prepare('INSERT INTO issuer VALUES(?)').run(fingerprint);
      else if(pinned.fingerprint!==fingerprint)throw Error('Changed receipt authority');
      if(!current){
        if(last!==0)throw Error('Missing cutover history');
        add.run(0,scope,0);
      }
    });
    maintenance.expire();
  }
  catch(error){db.close();throw error;}
  function advance(phase){
    return transaction((current,last)=>{
      if(phase===current.phase)return current.throughSeq;
      if(phase!==current.phase+1 || phase>2)throw Error('Stale cutover phase');
      add.run(phase,scope,last);
      return last;
    });
  }
  const rejected=['conflict','missing','invalid'];
  const confirmed=['inserted','duplicate','updated','deleted'];
  const issue=db.prepare('SELECT * FROM vault.issues WHERE ticket=?');
  const reserve=(e,id)=>{
    if(!e.platform)return true;
    const platform=hash(JSON.stringify([scope,e.direction,e.platform]));
    ack.run(platform,id);
    return owner.get(platform).id===id;
  };
  function isolate({ticket,id,phase,event},reason){
    const body=JSON.stringify(event);
    if(event.ts<=now()-86400000){
      db.prepare("INSERT OR IGNORE INTO vault.issues VALUES(?,?,?,?,NULL,?,'expired')")
        .run(ticket,id,phase,reason,event.ts);
      return reason==='platform'?'conflict':reason;
    }
    if(!maintenance.room(body))return 'capacity';
    db.prepare("INSERT OR IGNORE INTO vault.issues VALUES(?,?,?,?,?,?,'open')")
      .run(ticket,id,phase,reason,body,Math.min(now(),event.ts));
    return reason==='platform'?'conflict':reason;
  }
  function record({id,event},result){
    if(event.direction!=='out')return;
    if(event.status==='unknown' && result!=='deleted'){
      db.prepare('INSERT OR IGNORE INTO awaiting SELECT ? WHERE NOT EXISTS (SELECT 1 FROM settled WHERE id=?)').run(id,id);
      db.prepare('INSERT OR IGNORE INTO first_seen SELECT id,? FROM awaiting WHERE id=?').run(now(),id);
    }else{
      db.prepare('INSERT OR IGNORE INTO settled VALUES(?)').run(id);
      db.prepare('DELETE FROM awaiting WHERE id=?').run(id);
      db.prepare('DELETE FROM first_seen WHERE id=?').run(id);
      db.prepare('DELETE FROM decisions WHERE ticket=?').run(id);
    }
  }
  function validate(out,size){
    if(!Array.isArray(out) || out.length!==size)throw Error('Incomplete archive confirmation');
    for(const r of out)if(!confirmed.includes(r) && !rejected.includes(r))throw Error('Unresolved archive event');
  }
  async function submit(memory,batch,positions){
    if(memory.grant!==b.grant || memory.sessionId!==b.chatSessionId || memory.revision!==b.revision ||
      batch.peer!==peer || positions?.length!==batch.events.length)throw Error('Wrong cutover scope');
    maintenance.expire();
    const results=Array(batch.events.length);
    const routes=transaction((_,last)=>batch.events.map((e,i)=>{
      if(lifecycle.get())throw Error('Sealed cutover');
      const seq=positions[i];
      if(!Number.isSafeInteger(seq) || seq<1 || seq>last)throw Error('Invalid capture sequence');
      const id=hash(JSON.stringify([scope,e.direction,e.id]));
      let phase=find.get(id)?.phase;
      if(phase===undefined){
        phase=phaseAt.get(seq).phase;
        claim.run(id,phase);
      }
      const ticket=hash(JSON.stringify([id,e]));
      const route={id,phase,ticket,event:e};
      const prior=issue.get(ticket);
      if(prior || !reserve(e,id)){
        results[i]=prior?(rejected.includes(prior.reason)?prior.reason:'conflict'):isolate(route,'platform');
        return null;
      }
      return {...route,target:phase===1?journal:legacy};
    }));
    // Restore original indices even if one batch spans both switches.
    for(const target of new Set(routes.map(r=>r?.target))){
      if(!target)continue;
      check();
      const indices=routes.flatMap((r,i)=>r?.target===target?[i]:[]);
      const out=await deliver(target,indices.map(i=>batch.events[i]));
      check();
      transaction(()=>indices.forEach((index,i)=>{
        const result=out[i];
        if(confirmed.includes(result))record(routes[index],result);
        results[index]=rejected.includes(result)?isolate(routes[index],result):result;
      }));
    }
    return {batch:batch.batch,results};
  }
  async function deliver(target,events){
    check();
    try{
      const out=await target({grant:b.grant,events});
      validate(out,events.length);
      return out;
    }catch(error){
      if(target!==legacy || error.message!=='A5 stage capacity')throw error;
      if(events.length===1)return ['capacity'];
      const mid=Math.floor(events.length/2);
      return [...await deliver(target,events.slice(0,mid)),...await deliver(target,events.slice(mid))];
    }
  }
  const busy=new Set();
  async function recover(ticket,proof){
    if(busy.has(ticket))throw Error('Recovery in progress');
    busy.add(ticket);
    try{
      maintenance.expire();
      const row=transaction(()=>issue.get(ticket));
      if(!row?.body)throw Error('Inactive ticket');
      const event=JSON.parse(row.body);
      if(row.reason==='platform' && row.state==='open'){
        if(event.direction!=='out' || event.status!=='sent')throw Error('Invalid evidence');
        event.platform=correction(authority,ticket,proof,row.created,now());
      }else if(proof)throw Error('Cannot replace evidence');
      transaction(()=>{
        if(lifecycle.get())throw Error('Sealed cutover');
        const current=issue.get(ticket);
        const body=JSON.stringify(event);
        if(row.state==='open' && hash(JSON.stringify([row.id,JSON.parse(row.body)]))!==ticket)
          throw Error('Damaged evidence');
        if(row.state==='retry' && db.prepare('SELECT digest FROM evidence WHERE ticket=?').get(ticket)?.digest!==hash(body))
          throw Error('Damaged evidence');
        if(row.reason==='platform'){
          if(row.state==='open'){
            db.prepare('INSERT INTO credentials VALUES(?,?,?,?)').run(ticket,proof.issued,now(),proof.signature);
          }else{
            const credential=db.prepare('SELECT * FROM credentials WHERE ticket=?').get(ticket);
            if(!credential)throw Error('Missing evidence');
            correction(authority,ticket,{...credential,platform:event.platform},row.created,credential.accepted);
          }
        }
        if(!maintenance.room(body,row.body))throw Error('Recovery capacity');
        if(current?.body!==row.body || current.state!==row.state || row.created<=now()-86400000 ||
          find.get(row.id)?.phase!==row.phase || !reserve(event,row.id))throw Error('Stale or conflicting receipt');
        db.prepare('INSERT OR IGNORE INTO evidence VALUES(?,?)').run(ticket,hash(body));
        db.prepare("UPDATE vault.issues SET body=?,state='retry' WHERE ticket=?").run(body,ticket);
      });
      const target=row.phase===1?journal:legacy;
      const out=await target({grant:b.grant,events:[event]});
      validate(out,1);
      return transaction(()=>{
        if(confirmed.includes(out[0])){
          record({id:row.id,event},out[0]);
          db.prepare("UPDATE vault.issues SET body=NULL,state='resolved' WHERE ticket=?").run(ticket);
          db.prepare('DELETE FROM credentials WHERE ticket=?').run(ticket);
        }
        return out[0];
      });
    }finally{busy.delete(ticket);}
  }
  const {room,...operations}=maintenance;
  function acceptGap(ticket,kind){
    if(busy.size)throw Error('Recovery in progress');
    operations.acceptGap(ticket,kind);
  }
  return {advance,submit,recover,...operations,acceptGap,close:()=>db.close()};
}
