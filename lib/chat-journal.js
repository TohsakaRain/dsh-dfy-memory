import {createRequire} from 'node:module';
import fs from 'node:fs';
import {analyzeChatEvents} from './chat-sources.js';
import {dayOf} from './chatlog.js';
import {qqStore} from './chat-qq.js';
import {reconcileChat} from './chat-reconcile.js';
import {compareArchiveDay} from './chat-comparison.js';
import {
  digest, ensureArchiveTables, getMeta, initScope, markDayChanged, markTurnDaysChanged, hasOtherChatSource,
  setMeta, validDay,
} from './chat-days.js';

const origins=new Set(['dsh-direct','qq-wake','background']);
const batchSize=1024;

function prepareFile(file){
  try {
    fs.closeSync(fs.openSync(file,'wx',0o600));
  } catch(error){
    if(error.code!=='EEXIST')throw error;
    const stat=fs.lstatSync(file);
    if(!stat.isFile() || stat.nlink!==1)throw Error('Unsafe journal file');
  }
}

// A2 isolated store. No automatic import into legacy Markdown or summary jobs.
export function openChatJournal({file,binding,agent,chatQQOwner,readOnly=false,evidenceOnly=false,initialSeq=0,chatHandoff,
  directFallback=false,pureDsh=()=>true,clock=Date.now}) {
  const bound=binding.read();
  const allow=evidenceOnly?null:binding.authorize(agent);
  const session=agent?.session;
  function active(){
    const current=binding.read();
    return !readOnly && !!bound.grant && !!bound.chatSessionId && current.grant===bound.grant &&
      current.revision===bound.revision && current.chatSessionId===bound.chatSessionId &&
      (evidenceOnly || (allow?.(agent) && agent.session===session && session?.id===bound.chatSessionId));
  }
  if(!active())return null;
  const scope=digest([bound.grant,bound.revision,bound.chatSessionId]);
  const channel=digest([bound.personaId,bound.chatSessionId]);
  // Lazy import so hosts without node:sqlite can still load the existing plugin.
  const {DatabaseSync}=createRequire(import.meta.url)('node:sqlite');
  prepareFile(file);
  const db=new DatabaseSync(file);
  let qq;
  try {
    db.exec(`PRAGMA synchronous=FULL; PRAGMA secure_delete=ON;`);
    db.exec('BEGIN IMMEDIATE');
    db.exec(`CREATE TABLE IF NOT EXISTS progress(scope TEXT PRIMARY KEY, pos INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS requests(scope TEXT, id TEXT, origin TEXT, firstSeq INTEGER,
        start INTEGER, turn INTEGER, PRIMARY KEY(scope,id));
      CREATE TABLE IF NOT EXISTS messages(id TEXT PRIMARY KEY, scope TEXT, turn INTEGER, seq INTEGER,
        day TEXT, ts INTEGER, who TEXT, text TEXT, recorded INTEGER);
      CREATE TABLE IF NOT EXISTS removed(id TEXT PRIMARY KEY);
      CREATE TABLE IF NOT EXISTS direct_refs(id TEXT PRIMARY KEY, refs TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS cutoffs(scope TEXT, day TEXT, untilSeq INTEGER NOT NULL,
        PRIMARY KEY(scope,day));
      CREATE INDEX IF NOT EXISTS by_day ON messages(scope,day,ts,seq);
      CREATE INDEX IF NOT EXISTS by_turn ON requests(scope,turn,origin);`);
    qq=qqStore(db,scope,bound,digest);
    if(!ensureArchiveTables(db)){db.exec('ROLLBACK');db.close();return null;}
    const fresh=initScope(db,scope,bound);
    // Historical turns predate origin registration. Replaying them as new
    // requests would leave every later day waiting for impossible evidence.
    if(fresh && chatHandoff?.revision===bound.revision){
      const now=clock();
      if(chatHandoff.day===dayOf(now))setMeta(db,'handoffStart:'+scope,now);
    }
    db.prepare('INSERT OR IGNORE INTO progress VALUES(?,?)').run(scope,initialSeq);
    db.exec('COMMIT');
  } catch(e){try{db.exec('ROLLBACK');}catch{} db.close();throw e;}
  const captureFrom=getMeta(db,'handoffStart:'+scope)??bound.boundAt;
  const getPos=db.prepare('SELECT pos FROM progress WHERE scope=?');
  const putRefs=db.prepare('INSERT INTO direct_refs VALUES(?,?)');
  const version=db.prepare('PRAGMA data_version');
  let pending;
  const setPos=db.prepare('UPDATE progress SET pos=? WHERE scope=?');
  const getRequest=db.prepare('SELECT * FROM requests WHERE scope=? AND id=?');
  const observe=db.prepare(`INSERT INTO requests(scope,id,firstSeq,start,turn) VALUES(?,?,?,?,?)
    ON CONFLICT(scope,id) DO UPDATE SET firstSeq=excluded.firstSeq,start=excluded.start,turn=excluded.turn
    WHERE requests.firstSeq IS NULL`);
  const mark=db.prepare(`INSERT INTO requests(scope,id,origin) VALUES(?,?,?)
    ON CONFLICT(scope,id) DO UPDATE SET origin=excluded.origin`);
  const put=db.prepare(`INSERT INTO messages SELECT ?,?,?,?,?,?,?,?,?
    WHERE NOT EXISTS (SELECT 1 FROM removed WHERE id=?)
      AND NOT EXISTS (SELECT 1 FROM cutoffs WHERE scope=? AND day=? AND untilSeq>?)
    ON CONFLICT(id) DO NOTHING`);
  function transaction(run){
    if(!active())return null;
    db.exec('BEGIN IMMEDIATE');
    const changed=new Map();
    const touch=(date,effect={})=>{
      if(!validDay(date))return;
      changed.set(date,{...changed.get(date),...effect});
    };
    try {
      const result=run(touch);
      if(!active()){db.exec('ROLLBACK');return null;}
      for(const [date,effect] of changed)markDayChanged(db,scope,date,effect);
      db.exec('COMMIT');
      return result;
    } catch(e){
      // Some SQLite failures already rolled the transaction back.
      try{db.exec('ROLLBACK');}catch{}
      throw e;
    }
  }
  function invalidateProgress(){
    setMeta(db,'caughtUp:'+scope,0);
    setMeta(db,'openTurnAt:'+scope,0);
    setMeta(db,'openNativeSeq:'+scope,-1);
  }
  const nativeAllowed=()=>directFallback===true && !evidenceOnly && chatQQOwner==null &&
    !/^qqb-/i.test(bound.chatSessionId) && pureDsh()===true && !hasOtherChatSource(db,scope);
  const claim=db.prepare("UPDATE requests SET origin='dsh-direct' WHERE scope=? AND id=? AND firstSeq=? AND origin IS NULL");
  const fallback={
    eligible(request,seq){
      const row=getRequest.get(scope,digest(request));
      return row?.origin===null && row.firstSeq===seq;
    },
    confirm:(request,seq)=>claim.run(scope,digest(request),seq).changes===1,
  };
  // Replay through the normal analyzer, including turn validation and deletion
  // fences. A checkpoint rewind is not permission to relabel every unknown.
  try{
    if(!evidenceOnly) transaction(()=>{
      if(getMeta(db,'openTurnAt:'+scope)>0) invalidateProgress();
      if(!nativeAllowed()) return;
      const {start}=db.prepare(`SELECT min(start) AS start FROM requests
        WHERE scope=? AND origin IS NULL AND firstSeq>=start AND start>=0`).get(scope);
      if(Number.isSafeInteger(start) && start<getPos.get(scope).pos){
        setPos.run(start,scope);
        invalidateProgress();
      }
    });
  }catch(error){db.close();throw error;}
  function register({sessionId,revision,grant,requestId,origin}){
    if(sessionId!==bound.chatSessionId || revision!==bound.revision || grant!==bound.grant ||
       !origins.has(origin) || typeof requestId!=='string' || !requestId.trim())return false;
    return transaction(touch=>{
      const id=digest(requestId), prior=getRequest.get(scope,id);
      if(prior?.origin===origin)return true;
      if(prior?.firstSeq!=null)pending=undefined;
      if(prior?.origin){
        mark.run(scope,id,'conflict');
        markTurnDaysChanged(db,scope,prior.turn,day=>touch(day,{issue:'conflict'}));
        return false;
      }
      mark.run(scope,id,origin);
      // Late evidence reopens the affected turn, never a retired binding.
      if(prior?.start!=null){
        if(prior.start<getPos.get(scope).pos)setPos.run(prior.start,scope);
        markTurnDaysChanged(db,scope,prior.turn,touch);
        invalidateProgress();
      }
      return true;
    })===true;
  }
  function lookup(request,seq,start,turn){
    const id=digest(request);
    const row=getRequest.get(scope,id);
    if(row?.firstSeq!=null && row.firstSeq!==seq)return;
    if(row?.firstSeq==null)observe.run(scope,id,seq,start,turn);
    return origins.has(row?.origin)?row.origin:undefined;
  }
  function flush(){
    // Only reuse the in-memory prefix after commit. On failure, restart or
    // late evidence the durable checkpoint still points at the turn start.
    const cached=pending;
    pending=undefined;
    let next;
    const checkpoint=getPos.get(scope)?.pos??0;
    if((session.seq!==checkpoint && getMeta(db,`caughtUp:${scope}`)===1) || getMeta(db,'openTurnAt:'+scope)>0){
      transaction(invalidateProgress);
    }
    const committed=transaction(touch=>{
      const checkpoint=getPos.get(scope).pos;
      const generation=version.get().data_version;
      const state=cached?.turn.start===checkpoint && cached.generation===generation ? cached : {};
      const from=state.offset??checkpoint;
      const end=session.seq;
      if(end<from)throw Error('Chat log truncated');
      const to=Math.min(end,from+batchSize);
      const events=session.snapshotEvents(from,to);
      if(events.length!==to-from || (events.length && events[0].seq!==from))throw Error('Chat sequence gap');
      const native=nativeAllowed()?fallback:null;
      const result=analyzeChatEvents(events,Math.max(bound.boundAt,captureFrom),lookup,state,native);
      if(!result)throw Error('Incomplete chat events');
      let inserted=0;
      for(const row of result.candidates){
        const id=digest([channel,row.key]), date=dayOf(row.ts);
        const added=put.run(id,scope,row.turn,row.seq,date,row.ts,row.who,row.text,Date.now(),
          id,scope,date,row.seq).changes;
        if(added && row.images.length)putRefs.run(id,JSON.stringify(row.images.map(i=>'image:'+digest([id,i]))));
        if(added)touch(date,{active:true});
        inserted+=added;
      }
      // Revisit open turns after restart. Replays cannot duplicate an earlier input.
      const pos=state.turn?.start??to;
      if(state.turn)next={...state,offset:to,generation};
      if(pos!==checkpoint)setPos.run(pos,scope);
      if(!state.turn && to===end){
        setMeta(db,`observedEnd:${scope}`,pos);
        setMeta(db,`caughtUp:${scope}`,1);
      }else{
        setMeta(db,`caughtUp:${scope}`,0);
        if(state.turn && to===end){
          setMeta(db,'openTurnAt:'+scope,state.turn.time);
          if(native && !state.turn.blocked && state.turn.provisional)
            setMeta(db,'openNativeSeq:'+scope,state.turn.provisional.row.seq);
        }
      }
      return {inserted,pos,counts:result.counts,more:to<end};
    });
    if(committed)pending=next;
    return committed;
  }
  function receive({grant,events}){
    if(grant!==bound.grant || !Array.isArray(events) || !events.length || events.length>64)return null;
    return transaction(touch=>events.map(event=>{
      const result=qq.save(event);
      if((result==='inserted'||result==='updated') && Number.isSafeInteger(event?.ts))
        touch(dayOf(event.ts),{active:true});
      if(result==='conflict' && Number.isSafeInteger(event?.ts))
        touch(dayOf(event.ts),{issue:'conflict'});
      return result;
    }));
  }
  function day(date){
    if(!active())return null;
    const direct=db.prepare(`SELECT 'dsh' AS source,m.id,seq,ts,who,text,recorded,'host-ms' AS precision,
      CASE who WHEN 'me' THEN 'in' ELSE 'out' END AS direction,
      CASE who WHEN 'me' THEN 'appended' ELSE 'completed' END AS status,
      (SELECT refs FROM direct_refs WHERE id=m.id) AS refs FROM messages m
      WHERE scope=? AND day=? AND NOT EXISTS (SELECT 1 FROM requests r
        WHERE r.scope=m.scope AND r.turn=m.turn AND r.origin='conflict')
      ORDER BY ts,seq`).all(scope,date).map(row=>({...row,refs:JSON.parse(row.refs??'[]')}));
    return [...direct,...qq.day(date)].sort((a,b)=>a.ts-b.ts);
  }
  function audit(date,compare){
    if(!active())return null;
    db.exec('BEGIN');
    try{
      const end=getPos.get(scope).pos;
      if(end>session.seq)throw Error('Chat log truncated');
      return reconcileChat({db,session,scope,bound,digest,date,rows:day(date),end,active,chatQQOwner,compare});
    }finally{db.exec('ROLLBACK');}
  }
  const reconcile=date=>audit(date);
  function preview(options){
    if(!active())return null;
    const end=session.seq,generation=version.get().data_version;
    if(getPos.get(scope).pos!==end)throw Error('Incomplete journal checkpoint');
    const result=compareArchiveDay({options,bound,channel,scope,digest,active,audit,end});
    if(!active())return null;
    if(session.seq!==end || generation!==version.get().data_version)throw Error('Comparison changed');
    return result;
  }
  // Internal maintenance only. Include events waiting for origin evidence, but
  // leave later messages on the same date eligible for capture.
  function removeDay(date){
    if(typeof date!=='string' || !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
      dayOf(new Date(date+'T12:00:00'))!==date)throw Error('Invalid journal day');
    return transaction(touch=>{
      const end=session.seq;
      if(!Number.isSafeInteger(end) || end<getPos.get(scope).pos || end<(pending?.offset??0))
        throw Error('Chat log truncated');
      db.prepare(`INSERT INTO cutoffs VALUES(?,?,?) ON CONFLICT(scope,day)
        DO UPDATE SET untilSeq=max(untilSeq,excluded.untilSeq)`).run(scope,date,end);
      db.prepare('INSERT OR IGNORE INTO removed SELECT id FROM messages WHERE scope=? AND day=?').run(scope,date);
      db.prepare('DELETE FROM direct_refs WHERE id IN (SELECT id FROM messages WHERE scope=? AND day=?)').run(scope,date);
      pending=undefined;
      // qq.remove also creates a replay fence on pure DSH days. Only actual
      // deleted QQ rows prove this binding has previously used the bridge.
      const qqCount=qq.remove(date);
      if(qqCount) setMeta(db,'hadQQ:'+scope,1);
      const removed=qqCount+db.prepare('DELETE FROM messages WHERE scope=? AND day=?').run(scope,date).changes;
      touch(date,{deleted:true});
      return removed;
    });
  }
  function invalidate(){
    return transaction(()=>{invalidateProgress();return true;})===true;
  }
  const close=()=>db.close();
  return evidenceOnly?{register,receive,invalidate,close}:{register,receive,flush,day,reconcile,preview,removeDay,invalidate,close};
}
