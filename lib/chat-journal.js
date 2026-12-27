import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';
import {analyzeChatEvents} from './chat-sources.js';
import {dayOf} from './chatlog.js';

const digest=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const origins=new Set(['dsh-direct','qq-wake','background']);

// A2 isolated store. No automatic import into legacy Markdown or summary jobs.
export function openChatJournal({file,binding,agent,readOnly=false}) {
  const bound=binding.read();
  const allow=binding.authorize(agent);
  const session=agent?.session;
  function active(){
    return !readOnly && !!bound.grant && allow?.(agent) && agent.session===session &&
      session?.id===bound.chatSessionId && binding.read().grant===bound.grant;
  }
  if(!active())return null;
  const scope=digest([bound.grant,bound.revision,bound.chatSessionId]);
  const channel=digest([bound.personaId,bound.chatSessionId]);
  // Lazy import so hosts without node:sqlite can still load the existing plugin.
  const {DatabaseSync}=createRequire(import.meta.url)('node:sqlite');
  const db=new DatabaseSync(file);
  try {
    db.exec(`PRAGMA synchronous=FULL;
      CREATE TABLE IF NOT EXISTS progress(scope TEXT PRIMARY KEY, pos INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS requests(scope TEXT, id TEXT, origin TEXT, firstSeq INTEGER,
        start INTEGER, turn INTEGER, PRIMARY KEY(scope,id));
      CREATE TABLE IF NOT EXISTS messages(id TEXT PRIMARY KEY, scope TEXT, turn INTEGER, seq INTEGER,
        day TEXT, ts INTEGER, who TEXT, text TEXT, recorded INTEGER);
      CREATE INDEX IF NOT EXISTS by_day ON messages(scope,day,ts,seq);
      CREATE INDEX IF NOT EXISTS by_turn ON requests(scope,turn,origin);`);
    db.prepare('INSERT OR IGNORE INTO progress VALUES(?,0)').run(scope);
  } catch(e){db.close();throw e;}
  const getPos=db.prepare('SELECT pos FROM progress WHERE scope=?');
  const setPos=db.prepare('UPDATE progress SET pos=? WHERE scope=?');
  const getRequest=db.prepare('SELECT * FROM requests WHERE scope=? AND id=?');
  const observe=db.prepare(`INSERT INTO requests(scope,id,firstSeq,start,turn) VALUES(?,?,?,?,?)
    ON CONFLICT(scope,id) DO UPDATE SET firstSeq=excluded.firstSeq,start=excluded.start,turn=excluded.turn
    WHERE requests.firstSeq IS NULL`);
  const mark=db.prepare(`INSERT INTO requests(scope,id,origin) VALUES(?,?,?)
    ON CONFLICT(scope,id) DO UPDATE SET origin=excluded.origin`);
  const put=db.prepare('INSERT INTO messages VALUES(?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO NOTHING');
  function transaction(run){
    if(!active())return null;
    db.exec('BEGIN IMMEDIATE');
    try {
      const result=run();
      if(!active()){db.exec('ROLLBACK');return null;}
      db.exec('COMMIT');
      return result;
    } catch(e){
      // Some SQLite failures already rolled the transaction back.
      try{db.exec('ROLLBACK');}catch{}
      throw e;
    }
  }
  function register({sessionId,revision,grant,requestId,origin}){
    if(sessionId!==bound.chatSessionId || revision!==bound.revision || grant!==bound.grant ||
       !origins.has(origin) || typeof requestId!=='string' || !requestId.trim())return false;
    return transaction(()=>{
      const id=digest(requestId), prior=getRequest.get(scope,id);
      if(prior?.origin===origin)return true;
      if(prior?.origin){
        mark.run(scope,id,'conflict');
        return false;
      }
      mark.run(scope,id,origin);
      // Late evidence reopens the affected turn, never a retired binding.
      if(prior?.start!=null && prior.start<getPos.get(scope).pos)setPos.run(prior.start,scope);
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
    return transaction(()=>{
      const from=getPos.get(scope).pos;
      if(session.seq<from)throw Error('Chat log truncated');
      const events=session.snapshotEvents(from);
      if(events.length && events[0].seq!==from)throw Error('Chat sequence gap');
      const result=analyzeChatEvents(events,bound.boundAt,lookup);
      if(!result)throw Error('Incomplete chat events');
      let inserted=0;
      for(const row of result.candidates){
        inserted+=put.run(digest([channel,row.key]),scope,row.turn,row.seq,dayOf(row.ts),
          row.ts,row.who,row.text,Date.now()).changes;
      }
      // Revisit open turns after restart. Replays cannot duplicate an earlier input.
      const pos=result.counts.openTurn ? events.findLast(e=>e.type==='turn/start').seq :
        (events.at(-1)?.seq??from-1)+1;
      if(pos!==from)setPos.run(pos,scope);
      return {inserted,pos,counts:result.counts};
    });
  }
  function day(date){
    if(!active())return null;
    return db.prepare(`SELECT 'dsh' AS source,seq,ts,who,text,recorded FROM messages m
      WHERE scope=? AND day=? AND NOT EXISTS (SELECT 1 FROM requests r
        WHERE r.scope=m.scope AND r.turn=m.turn AND r.origin='conflict')
      ORDER BY ts,seq`).all(scope,date);
  }
  return {register,flush,day,close:()=>db.close()};
}
