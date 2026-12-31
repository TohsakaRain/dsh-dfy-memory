import path from 'node:path';
import {dayOf,extractEvents} from './chatlog.js';

// Offline comparison only. No default host path, writer, scheduler or model.
// The report can be logged. Input and checkpoint belong to the authorized caller.
export function compareArchiveDay({options,bound,channel,scope,digest,active,audit,end}){
  const {root,date,now=Date.now(),previous}=options;
  if(!path.isAbsolute(root) || !/^\d{4}-\d\d-\d\d$/.test(date) ||
    dayOf(new Date(date+'T12:00:00'))!==date || !Number.isSafeInteger(now))
    throw Error('Invalid archive comparison');
  if(previous && (previous.scope!==scope || previous.date!==date || previous.version!==1))
    throw Error('Checkpoint scope mismatch');
  const matches=new Map();
  const key=({seq,key})=>JSON.stringify([seq,key]);
  const current=audit(date,(event,id)=>{
    const k=key(event);
    matches.set(k,matches.has(k) && matches.get(k)!==id?null:id);
  });
  if(!current || !active())return null;
  const input=[],report={};
  const index=new Map();
  for(const source of ['dsh','qq'])report[source]={legacy:0,duplicates:0,matched:0,changedText:0,
    legacyOnly:0,currentOnly:0,accepted:0,unknown:0,failed:0,blocked:false};
  for(const row of current.rows){
    const stats=report[row.source];
    if(row.status==='failed' || row.status==='unknown'){stats[row.status]++;continue;}
    if(!['received','sent','appended','completed'].includes(row.status))throw Error('Invalid archive status');
    stats.accepted++;
    if(row.source==='dsh')matches.set(key({seq:row.seq,key:row.id}),row.id);
    index.set(row.id,row);
    input.push(row);
  }
  for(const source of ['dsh','qq']){
    if(!active())return null;
    const stats=report[source],nativeChat=source==='dsh';
    let legacy;
    const comparison={date,duplicates:0,end};
    try{
      legacy=extractEvents({root,chatSessionId:bound.chatSessionId,boundAt:bound.boundAt,
        nativeChat,strict:true,comparison});
    }catch(error){
      if(!nativeChat || error.message!=='QQ source requires QQ mode')throw error;
      stats.blocked=true;
      stats.currentOnly=null;
      continue;
    }
    stats.duplicates=comparison.duplicates;
    const used=new Set();
    for(const event of legacy){
      if(dayOf(event.ts)!==date)continue;
      stats.legacy++;
      const identity=nativeChat?{seq:event.seq,key:digest([channel,event.key])}:event;
      const row=event.stable && Number.isSafeInteger(event.seq) && index.get(matches.get(key(identity)));
      if(!row || row.source!==source || row.who!==event.who){stats.legacyOnly++;continue;}
      if(used.has(row.id)){stats.duplicates++;continue;}
      used.add(row.id);
      stats.matched++;
      if(row.text!==event.text)stats.changedText++;
    }
    stats.currentOnly=stats.accepted-stats.matched;
  }
  // Only changes to eligible inputs invalidate a completed summary. Delivery
  // retries, diagnostics and recording times do not constitute new content.
  const fingerprint=digest(input.map(r=>[r.source,r.id,r.ts,r.direction,r.status,r.text,r.refs]));
  const closed=date<dayOf(now);
  const checkpoint=closed?{version:1,scope,date,fingerprint}:null;
  const summary=!closed?'open':previous?.fingerprint===fingerprint?'unchanged':
    !input.length?(previous?'review-deletion':'empty'):previous?'pending-update':'initial';
  return active()?{report,input,checkpoint,summary}:null;
}
