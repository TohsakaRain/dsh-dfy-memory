import { randomUUID, createHash } from 'node:crypto';
import { createStore, check } from './autonomy-store.js';
import { validId } from './session-binding.js';

const HOUR=3600000;
const open=i=>i.status==='open'||i.status==='deferred';
const normalized=s=>s.toLowerCase().replace(/\s+/g,'');
const digest=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const keys={
  propose:['interest','title','purpose','nextStep'], progress:['id','kind','body','nextStep','visibility'],
  finish:['id','kind','body','visibility'], defer:['id','hours'], drop:['id'], rest:[],
};
export function validateDecision(input,maxBody=1200) {
  const action=input?.action;
  check(typeof action==='string' && Object.hasOwn(keys,action) && !Array.isArray(input));
  check(Object.keys(input).every(k=>k==='action'||keys[action].includes(k)));
  const decision={action};
  for(const field of keys[action]){
    let value=input[field];
    if(field==='interest' && value===undefined) continue;
    if(field==='visibility' && value===undefined) value='private';
    if(field==='hours') check([4,12,24,72].includes(value));
    else {
      check(typeof value==='string' && !/[\0-\x09\x0b-\x1f\x7f]/.test(value));
      value=value.trim();
      const max={interest:40,title:60,purpose:160,nextStep:120,body:maxBody}[field]??180;
      check(value && value.length<=max && (field==='body'||!value.includes('\n')));
      if(field==='id') check(validId(value));
      if(field==='visibility') check(['private','recallable'].includes(value));
      if(field==='kind') check(['fragment','reflection','questions'].includes(value));
    }
    decision[field]=value;
  }
  return decision;
}

export function selectCandidates(s,now) {
  const items=s.intentions.filter(i=>open(i)&&i.notBefore<=now)
    .sort((a,b)=>a.updatedAt-b.updatedAt||a.id.localeCompare(b.id));
  const last=new Map(s.entries.map(e=>[e.intentionId,e]));
  const recent=id=>s.interests.find(x=>x.id===id)?.lastEngagedAt??0;
  const unfinished=items.find(i=>last.has(i.id));
  const oldest=items.find(i=>i!==unfinished);
  const byInterest=items.sort((a,b)=>recent(b.interestId)-recent(a.interestId));
  return [...new Set([unfinished,oldest,...byInterest].filter(Boolean))].slice(0,3)
    .map(({id,title,purpose,nextStep})=>({id,title,purpose,nextStep,excerpt:last.get(id)?.body.slice(-300)||''}));
}

function applyDecision(s,d,now,makeId){
  if(d.action==='rest') return {};
  if(d.action==='propose'){
    const same=s.intentions.find(i=>open(i)&&normalized(i.title)===normalized(d.title));
    if(same) return {intentionId:same.id};
    check(s.intentions.filter(open).length<5,'intent-limit');
    let interestId=null;
    if(d.interest){
      let x=s.interests.find(i=>normalized(i.label)===normalized(d.interest));
      if(!x){
        check(s.interests.filter(i=>i.status==='active').length<8,'interest-limit');
        x={id:makeId(),label:d.interest,source:'self',evidence:d.title,createdAt:now,lastEngagedAt:null,status:'active'};
        s.interests.push(x);
      }
      interestId=x.id;
    }
    const id=makeId();
    s.intentions.push({id,interestId,title:d.title,purpose:d.purpose,nextStep:d.nextStep,
      source:'self',status:'open',notBefore:0,createdAt:now,updatedAt:now,memoryIds:[]});
    return {intentionId:id};
  }
  const item=s.intentions.find(i=>i.id===d.id && open(i));
  check(item && s.active.allowedIds.includes(item.id),'not-candidate');
  item.updatedAt=now;
  if(d.action==='defer'){
    item.status='deferred';
    item.notBefore=now+d.hours*HOUR;
  }else if(d.action==='drop') item.status='dropped';
  else {
    check(!s.entries.some(e=>e.intentionId===item.id && e.body===d.body),'duplicate-content');
    item.status=d.action==='finish'?'done':'open';
    item.nextStep=d.nextStep||'';
    item.notBefore=0;
    const entryId=makeId();
    s.entries.push({id:entryId,attemptId:s.active.id,intentionId:item.id,kind:d.kind,title:item.title,
      body:d.body,createdAt:now,visibility:d.visibility});
    const x=s.interests.find(i=>i.id===item.interestId);
    if(x) x.lastEngagedAt=now;
    return {intentionId:item.id,entryId};
  }
  return {intentionId:item.id};
}

export function createAutonomy({stateDir,binding,clock=Date.now,makeId=randomUUID,config={},snapshot}){
  const {dailyLimit=2,minGapMinutes=240,leaseSeconds=120}=config;
  const personaId=binding.read().personaId;
  const {read,write}=createStore(stateDir,personaId);
  function identify(body){
    const b=binding.read();
    check(b.chatSessionId && body?.personaId===personaId,'unbound',403);
    return b;
  }
  function live(a,b,now){
    return a && b.chatSessionId && a.bindingRevision===b.revision && a.chatSessionId===b.chatSessionId
      && a.expiresAt>now && a.startedAt<=now;
  }
  function eligibility(s,b,now){
    const today=new Date(now);
    today.setHours(0,0,0,0);
    const count=s.attempts.filter(a=>a.startedAt>=today.getTime()).length;
    const midnight=today.setDate(today.getDate()+1);
    const gap=s.lastAttemptAt===null?0:s.lastAttemptAt+minGapMinutes*60000;
    const active=live(s.active,b,now);
    const nextEligibleAt=Math.max(gap,count>=dailyLimit?midnight:0,active?s.active.expiresAt:0);
    const reason=!b.chatSessionId?'unbound':s.paused?'paused':
      ![dailyLimit,minGapMinutes,leaseSeconds].every(Number.isSafeInteger)||dailyLimit<=0||minGapMinutes<0||leaseSeconds<=0?'disabled':
      s.entries.length>=500?'capacity':active?'busy':count>=dailyLimit?'daily-limit':gap>now?'cooldown':'ready';
    return {eligible:reason==='ready',reason,count,nextEligibleAt:Math.max(now,nextEligibleAt)};
  }
  function status(){
    const s=read();
    return {...eligibility(s,binding.read(),clock()),revision:s.revision,paused:s.paused,entries:s.entries.length,
      open:s.intentions.filter(open).length,attempts:s.attempts.length,last:s.attempts.at(-1)?.outcome??null};
  }
  function end(s,now,outcome,extra={}){
    const a=s.attempts.find(x=>x.id===s.active.id);
    Object.assign(a,{outcome,finishedAt:now,...extra});
    s.active=null;
    return a;
  }
  function offer(s){
    const a=s.active;
    return {eligible:true,attemptId:a.id,expiresAt:a.expiresAt,revision:a.baseRevision,
      interests:s.interests.filter(i=>i.status==='active').slice(-5).map(i=>i.label),
      candidates:selectCandidates(s,a.startedAt),maxBody:a.maxBody,feelings:a.feelings};
  }
  function claim(body){
    const b=identify(body),s=read(),now=clock();
    check(validId(body.requestId));
    const previous=s.attempts.find(a=>a.requestId===body.requestId);
    if(previous){
      if(previous.id===s.active?.id && live(s.active,b,now)) return offer(s);
      return {eligible:false,reason:'replayed',outcome:previous.outcome==='running'?'expired':previous.outcome};
    }
    const allowed=eligibility(s,b,now);
    if(!allowed.eligible) return allowed;
    if(s.active) end(s,now,'expired');
    s.attempts=s.attempts.filter((a,i,all)=>i>=all.length-100 || a.startedAt>=now-168*HOUR);
    const id=makeId();
    const mood=snapshot?.(now);
    s.active={id,requestId:body.requestId,startedAt:now,expiresAt:now+leaseSeconds*1000,personaId,
      feelings:mood?.hint||'',allowedIds:selectCandidates(s,now).map(i=>i.id),baseRevision:s.revision+1,maxBody:mood?.maxBody??1200,
      bindingRevision:b.revision,chatSessionId:b.chatSessionId};
    s.lastAttemptAt=now;
    s.attempts.push({id,requestId:body.requestId,startedAt:now,outcome:'running',bindingRevision:b.revision});
    write(s);
    return offer(s);
  }
  function commit(body){
    const b=identify(body),s=read(),now=clock();
    const attempt=s.attempts.find(a=>a.id===body.attemptId);
    check(attempt?.bindingRevision===b.revision,'stale',409);
    const d=validateDecision(body.decision,attempt.maxBody??s.active?.maxBody);
    const hash=digest(d);
    if(attempt.resultDigest){
      check(hash===attempt.resultDigest,'conflict',409);
      return attempt.receipt;
    }
    check(live(s.active,b,now) && s.active.id===attempt.id && !s.paused
      && body.revision===s.active.baseRevision && body.revision===s.revision,'stale',409);
    const receipt={outcome:d.action,...applyDecision(s,d,now,makeId),revision:s.revision+1};
    end(s,now,d.action,{receipt,resultDigest:hash,maxBody:s.active.maxBody});
    write(s);
    return receipt;
  }
  function abort(body){
    const b=identify(body),s=read();
    const a=s.attempts.find(x=>x.id===body.attemptId);
    check(a?.bindingRevision===b.revision,'stale',409);
    if(a.outcome==='running'){
      check(['timeout','bad_output','interrupted','unavailable','stale'].includes(body.reasonCode));
      end(s,clock(),'aborted',{reasonCode:body.reasonCode});
      write(s);
    }
    return {outcome:a.outcome};
  }
  function pause({paused,revision}){
    const s=read();
    check(typeof paused==='boolean' && revision===s.revision,'conflict',409);
    if(paused && s.active) end(s,clock(),'cancelled');
    s.paused=paused;
    write(s);
    return status();
  }
  function chat({action,query,...fields}){
    const s=read();
    if(action==='list') return s.intentions.filter(open).map(({title,status})=>({title,status}));
    if(action==='recall'){
      check(typeof query==='string' && query.trim().length>=2 && query.length<=80);
      const q=normalized(query);
      const entry=s.entries.slice().reverse().find(e=>e.visibility==='recallable'
        && normalized(e.title+' '+e.body).includes(q));
      return entry?{title:entry.title,kind:entry.kind,excerpt:entry.body.slice(0,100)}:null;
    }
    check(action==='propose');
    const prior=s.intentions.length;
    const count=s.interests.length;
    const result=applyDecision(s,validateDecision({action,...fields}),clock(),makeId);
    if(s.intentions.length>prior){
      s.intentions.at(-1).source='chat';
      if(s.interests.length>count) s.interests.at(-1).source='chat';
      write(s);
    }
    return result;
  }
  function overview(){
    const s=read();
    return {
      interests:s.interests.map(i=>i.label),intentions:s.intentions.filter(open),
      recent:s.entries.slice(-20).reverse().map(({id,title,createdAt,kind})=>({id,title,createdAt,kind})),
      history:s.attempts.slice(-5).reverse().map(({startedAt,outcome,reasonCode})=>({startedAt,outcome,reasonCode})),
    };
  }
  return {claim,commit,abort,pause,status,overview,chat,entry:id=>read().entries.find(e=>e.id===id)??null};
}
