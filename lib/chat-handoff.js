import fs from 'node:fs';
import path from 'node:path';
import {dayOf,extractEvents} from './chatlog.js';
import {renderChatDay,incompleteArchive} from './daily-archive.js';
import {digest,validDay} from './chat-days.js';
import {analyzeChatEvents,nativeInput} from './chat-sources.js';

// Only a final reply from a single, completed direct turn already in progress
// before capture can lack a receipt. Never move the cutoff to the first row.
function crossingReply(log,started,bound,origin,pureDsh){
  const edge=log.findIndex(e=>e.time>=started);
  if(edge<=0) return;
  let start=edge-1;
  while(start>=0 && log[start].type!=='turn/start'){
    if(log[start].type==='turn/end') return;
    start--;
  }
  if(start<0 || log[start].time<bound.boundAt) return;
  let end=edge;
  while(end<log.length && log[end].type!=='turn/end'){
    if(log[end].type==='turn/start') return;
    end++;
  }
  if(end===log.length) return;
  const result=analyzeChatEvents(log.slice(start,end+1),bound.boundAt,(request,seq)=>{
    const e=log[seq];
    if(e.time>=started || !nativeInput(request,e.data)) return;
    const known=origin(request,seq);
    if(known==='dsh-direct' || (known===null && pureDsh() && !/^qqb-/i.test(bound.chatSessionId))) return 'dsh-direct';
  });
  const rows=result?.candidates;
  if(rows?.length===2 && rows[0].who==='me' && rows[1].who==='her' && rows[1].ts>=started)
    return rows[1].seq;
}

function scan(root,through){
  const files=new Map();
  function entries(dir){
    try{
      const stat=fs.lstatSync(dir);
      if(!stat.isDirectory() || stat.isSymbolicLink())throw Error('unsafe directory');
      return fs.readdirSync(dir,{withFileTypes:true});
    }catch(e){if(e.code==='ENOENT')return [];throw e;}
  }
  function visit(dir,raw,month){
    for(const ent of entries(dir)){
      const name=ent.name, target=path.join(dir,name);
      if(!month && /^\d{4}-\d\d$/.test(name)){visit(target,raw,name);continue;}
      const match=/^(\d{4}-\d\d-\d\d)(\.s|\.full)?\.md$/.exec(name);
      const period=!raw && !month && /^(?:month-\d{4}-(?:0[1-9]|1[0-2])|week-\d{4}-W(?:0[1-9]|[1-4]\d|5[0-3]))\.s\.md$/.test(name);
      if(!period && (!match || !!match[2]===raw))continue;
      const day=period?name:match[1];
      const kind=period?'digest':raw?'raw':match[2]==='.s'?'summary':'full';
      if(!period && (!validDay(day) || day>through || (month && !day.startsWith(month))))
        throw Error('invalid archive date');
      const stat=fs.lstatSync(target);
      if(!stat.isFile() || stat.isSymbolicLink() || stat.nlink!==1)throw Error('unsafe file');
      const body=fs.readFileSync(target,'utf8');
      const key=day+kind;
      if(!body.trim() || (files.has(key) && files.get(key).body!==body))throw Error('conflicting copies');
      if(raw && day<through && incompleteArchive(body,''))throw Error('unfinished history');
      files.set(key,{day,kind,body});
    }
  }
  entries(root);
  const archive=path.join(root,'archive');
  entries(archive);
  visit(path.join(archive,'chat-logs'),true);
  visit(path.join(root,'context'),false);
  return [...files.values()];
}

function windowItem(day,kind,body){
  if(!body)return null;
  const header=body.match(/^<!-- dfy-window: v1 day=(\d{4}-\d\d-\d\d) kind=(full|summary) by=(\w+) -->\r?\n?/);
  if(header && (header[1]!==day || header[2]!==kind))throw Error('window mismatch');
  const text=body.slice(header?.[0].length??0).replace(/^\s+/,'');
  return {day,kind,by:header?.[3]??'unknown',text,chars:text.length};
}

// The old extractor owns the entire local calendar day. Journal rows are
// witnesses, never concatenated. Preserve repeated identical messages by position.
function reconcile({state,snap,bound,store,sessionRoot,end,origin,pureDsh}){
  const {day,mode,started}=state;
  const direct=mode==='plugin-dsh';
  const comparison={date:day,duplicates:0,end};
  let crossing;
  if(direct) comparison.inspectBoundary=log=>{crossing=crossingReply(log,started,bound,origin,pureDsh);};
  const all=extractEvents({...bound,root:sessionRoot,strict:true,nativeChat:direct,comparison});
  if(direct && comparison.duplicates)throw Error('duplicate identity');
  const events=all.filter(e=>dayOf(e.ts)===day);
  const old=store.file(day,'raw');
  if(old){
    const count=Number(old.match(/^- 共 (\d+) 条/m)?.[1]);
    if(!count || count>events.length || old.replace(/\r\n/g,'\n').replace(/<!-- dfy-archive: partial -->\n$/,'')!==
        renderChatDay(day,events.slice(0,count)))throw Error('prefix mismatch');
  }
  const full=windowItem(day,'full',store.file(day,'full'));
  if(full && (!events.length || incompleteArchive(renderChatDay(day,events),full.text)))
    throw Error('incomplete full window');
  const summary=windowItem(day,'summary',store.file(day,'summary'));
  if(summary && summary.by!=='auto' && (!['agent','background'].includes(summary.by) ||
     !old || !events.length || old.replace(/\r\n/g,'\n')!==renderChatDay(day,events)))
    throw Error('unverified summary');
  const source=direct?'dsh':'qq';
  const rows=snap.rows.filter(r=>r.source===source);
  const channel=digest([bound.personaId,bound.chatSessionId]);
  const scope=digest([bound.grant,bound.revision,bound.chatSessionId]);
  let pos=0;
  for(const event of events){
    if(!event.stable)throw Error('missing identity');
    const row=rows[pos];
    const id=direct?digest([channel,event.key]):event.who==='me'?digest(['qq',scope,'in',event.key.slice(2)]):null;
    if(row && (!id || id===row.id) && row.who===event.who && row.text.trim()===event.text &&
        (direct ? row.ts===event.ts : Math.abs(row.ts-event.ts)<60000))pos++;
    else if(event.ts>=started && !(direct && event.who==='her' && crossing===event.seq))
      throw Error('missing receipt');
  }
  if(pos!==rows.length)throw Error('unmatched receipt');
  const extra=snap.rows.filter(r=>r.source!==source);
  if(extra.length && summary && summary.by!=='auto')throw Error('summary coverage');
  return events.map(({who,text,ts})=>({who,text,ts,source})).concat(extra).sort((a,b)=>a.ts-b.ts);
}

export function createHandoff({days,root,binding,plan,sessionRoot,pureDsh=()=>false}){
  const store=days.handoff;
  let state=store?.state();
  const started=days.meta?.('handoffStart:'+days.scope);
  if(!state && !plan && started==null)return null;
  let issue=null;
  const index=()=>state?store.index().filter(f=>f.kind!=='digest' && f.day<state.day):[];
  function advance(now,mode){
    try{
      if(!state){
        const bound=binding.read();
        if(!plan || !validDay(plan.day) || plan.day!==dayOf(started??now) || plan.revision!==bound.revision ||
            dayOf(bound.boundAt)>plan.day)throw Error('invalid authorization');
        const files=scan(root,plan.day);
        for(const f of files)if(f.kind==='full' || f.kind==='summary')windowItem(f.day,f.kind,f.body);
        store.stage(plan.day,started??now,mode,files);
      }
      state=store.state();
      if(!state)throw Error('inactive');
      if(!state.input && dayOf(now)<=state.day){issue='incomplete';return false;}
      const snap=days.snapshot(state.day);
      if(snap?.issue==='deleted'){issue=null;return true;}
      if(state.input){
        issue=snap?.fingerprint===state.input?null:'conflict';
        return !issue;
      }
      issue='incomplete';
      if(!snap?.complete)return false;
      if(mode!==state.mode)throw Error('source changed');
      if(mode==='plugin-qq' && days.meta('qqAt:'+days.scope)===null)return false;
      // A still-running legacy writer could otherwise leave a newer summary
      // outside the checkpoint. Do not silently accept any such change.
      const backup=store.index();
      const current=scan(root,state.day);
      const hashes=new Map(backup.map(f=>[f.day+f.kind,f.hash]));
      if(current.length!==backup.length || current.some(f=>hashes.get(f.day+f.kind)!==digest(f.body)))
        throw Error('legacy changed');
      const events=reconcile({state,snap,bound:binding.read(),store,sessionRoot,
        end:days.meta('observedEnd:'+days.scope),origin:days.directOrigin,pureDsh});
      store.seal(snap,events);
      state=store.state();
      issue=null;
      return true;
    }catch{issue='conflict';return false;}
  }
  function snapshot(day){
    const snap=days.snapshot(day);
    if(!snap || day!==state?.day || snap.issue==='deleted')return snap;
    if(!state.input || state.input!==snap.fingerprint)return {...snap,complete:false,liveOnly:false,issue:state.input?'conflict':snap.issue||'incomplete'};
    const rows=store.events();
    return {...snap,rows,fingerprint:digest([state.input,rows])};
  }
  return {advance,snapshot,index,
    get issue(){return issue??(!state?.input?'incomplete':null);},
    get day(){return state?.day;},
    status(){
      const day=state?.day??(validDay(plan?.day)?plan.day:null);
      const phase=issue==='conflict'?'blocked':!state?'preparing':state.input?'verified':'waiting';
      return {day,phase};
    },
    legacy:day=>!!state && day<state.day,
    digest:name=>state?store.file(name,'digest'):null,
    raw:day=>store.file(day,'raw'),
    window:(day,kind)=>windowItem(day,kind,store.file(day,kind)),
  };
}
