import {createHash} from 'node:crypto';
import fs from 'node:fs';
import {readBody} from './web-http.mjs';
import {listDayFiles} from './day-paths.js';
import {archiveLogDir} from './daily-archive.js';
import {dayOf} from './chatlog.js';

// A reminder references one revision of one commitment, in one binding.
// Bridge queues only this opaque reference. Re-read the text at dispatch.
function reference(binding,item) {
  return createHash('sha256').update(JSON.stringify([binding.grant,item.id,item.updatedAt,item.dueAt,item.text]))
    .digest('hex').slice(0,32);
}

function pendingDays(paths,facade,now) {
  if(facade.chatJournal===true){
    try { return facade.chatArchive?.promptPendingDays(60) ?? []; } catch { return []; }
  }
  const today=dayOf(now);
  const done=new Set();
  const head=Buffer.alloc(128);
  for(const {day,abs} of listDayFiles(facade.window.dir,'.s.md')) {
    let fd;
    try {
      fd=fs.openSync(abs,'r');
      const size=fs.readSync(fd,head,0,head.length,0);
      if(head.toString('utf8',0,size).startsWith(`<!-- dfy-window: v1 day=${day} kind=summary by=agent -->`)) done.add(day);
    } catch { /* A roll may have replaced the file. */ }
    finally {if(fd!==undefined) fs.closeSync(fd);}
  }
  return listDayFiles(archiveLogDir(paths.dataRoot),'.md')
    .map(x=>x.day).filter(day=>day<today && !done.has(day)).sort().slice(0,60);
}

export async function handleQQ({req,res,sendJson,hub,binding,current,facade,paths}) {
  const reply=(status,data)=>{sendJson(res,status,{ok:status===200,version:1,...data});return true;};
  if(req.method!=='POST' || req.headers['content-type']?.split(';')[0]!=='application/json')
    return reply(400,{code:'invalid-request'});
  const body=await readBody(req,2048).catch(()=>null);
  if(!body || body.version!==1) return reply(400,{code:'invalid-request'});
  if(binding.read().grant!==current.grant) return reply(409,{code:'stale'});
  const now=Date.now();
  try {
    switch(body.action) {
      case 'activity':
      case 'sync': {
        const {at,busy,activity}=body;
        if(!Number.isSafeInteger(at) || Math.abs(now-at)>120000 || typeof busy!=='boolean' ||
           !['incoming','sent','failed','heartbeat'].includes(activity)) return reply(400,{code:'invalid-request'});
        hub.solitude?.()?.qqActivity({grant:current.grant,at,busy,activity});
        if(body.action==='activity') return reply(200,{});
        // The legacy bridge recorded notifications locally. Respect the old
        // timestamp only for an unchanged item. Never import or mutate its ledger.
        const due=hub.readOnly?null:facade.promises.list({includeNotified:false}).find(x=>{
          if(!(x.dueAt>0 && x.dueAt<=now)) return false;
          const prior=body.notified?.[x.id];
          return !Number.isSafeInteger(prior) || prior<Math.max(x.dueAt,x.updatedAt||0);
        });
        const {manualMoodCount,asOf}=facade.emotion.snapshot(now);
        try {
          const archive = facade.chatArchive;
          if(archive){
            const field = body.archive;
            const valid = field && typeof field === 'object' && !Array.isArray(field) &&
              Object.keys(field).every(key => ['pending', 'gap'].includes(key)) &&
              Number.isSafeInteger(field.pending) && field.pending >= 0 && typeof field.gap === 'boolean';
            if(valid) archive.acceptQQSignal({at, pending:field.pending, gap:field.gap}, now);
            else archive.markQQConfigured?.();
          }
        } catch { /* 队列信号不可读不影响原有提醒 */ }
        return reply(200,{manualMoodCount,asOf,
          due:due?{ref:reference(current,due),dueAt:due.dueAt}:null,
          ...(body.summaries===true?{days:pendingDays(paths,facade,now)}:{})});
      }
      case 'contact': {
        const policy=facade.autonomy.contactPolicy();
        return reply(200,{contact:{...policy,...(hub.readOnly?{shareReady:false}:{})}});
      }
      case 'offer': {
        const shareTicket=hub.readOnly?null:facade.autonomy.shareTicket();
        return reply(200,{shareTicket});
      }
      case 'reminder':
      case 'accepted': {
        if(hub.readOnly) return reply(403,{code:'disabled'});
        const item=facade.promises.list({includeNotified:false}).find(x=>
          x.dueAt>0 && x.dueAt<=now && reference(current,x)===body.ref);
        if(!item) return reply(409,{code:'stale'});
        if(body.action==='reminder') return reply(200,{text:item.text.slice(0,200)});
        if(!facade.promises.markNotified(item.id)) return reply(409,{code:'stale'});
        return reply(200,{});
      }
      default: return reply(400,{code:'invalid-request'});
    }
  } catch {return reply(503,{code:'unavailable'});}
}
