import {failureKinds} from './reflection-failure.js';
import { randomUUID, createHash } from 'node:crypto';
import { createStore, check } from './autonomy-store.js';
import { validId } from './session-binding.js';
import {reviewOffer,saveReview,reviewHint} from './self-review.js';

const HOUR=3600000;
const open=i=>i.status==='open'||i.status==='deferred';
const normalized=s=>s.toLowerCase().replace(/\s+/g,'');
const digest=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const keys={
  review:['body','selfSummary'],
  propose:['interest','title','purpose','nextStep'], progress:['id','kind','body','nextStep','visibility','shareAfterHours','selfSummary','trait'],
  finish:['id','kind','body','visibility','shareAfterHours','selfSummary','trait'], defer:['id','hours'], drop:['id'], rest:[],
};
export function validateDecision(input,maxBody=1200) {
  return validateFields(input,maxBody,false);
}
function validateFields(input,maxBody,short) {
  const action=input?.action;
  check(typeof action==='string' && Object.hasOwn(keys,action) && !Array.isArray(input));
  check(Object.keys(input).every(k=>k==='action'||keys[action].includes(k)));
  const decision={action};
  for(const field of keys[action]){
    let value=input[field];
    if(field==='trait'){
      if(value===undefined) continue;
      check(value && typeof value==='object' && !Array.isArray(value) && Object.hasOwn(traitLabels,value.kind));
      const {kind,text,action}=value;
      check(Object.keys(value).length===2);
      if(action!==undefined){
        check(['confirm','withdraw'].includes(action));
        decision.trait={kind,action};
      }else{
        check(typeof text==='string' && text.trim().length>=4 && text.length<=32 &&
          !/[\x00-\x1f\x7f\u2028\u2029【】<>]/u.test(text) && text.trim().startsWith('我'));
        decision.trait={kind,text:text.trim()};
      }
      continue;
    }
    if(field==='shareAfterHours'){
      if(value===undefined) continue;
      check(decision.visibility==='recallable' && [0,4,12,24,72].includes(value));
      decision[field]=value;
      continue;
    }
    if(short && (field==='purpose'||field==='nextStep') && value===undefined){
      decision[field]='';
      continue;
    }
    if((field==='interest'||field==='selfSummary') && value===undefined) continue;
    if(field==='visibility' && value===undefined) value='private';
    if(field==='hours') check([4,12,24,72].includes(value));
    else {
      check(typeof value==='string' && !/[\0-\x09\x0b-\x1f\x7f]/.test(value));
      value=value.trim();
      const max={interest:40,title:60,purpose:160,nextStep:120,body:maxBody,selfSummary:48}[field]??180;
      check(value && value.length<=max && (field==='body'||!value.includes('\n')));
      if(field==='id') check(validId(value));
      if(field==='visibility') check(['private','recallable'].includes(value));
      if(field==='selfSummary'){
        if(action==='review') check(value.startsWith('我') && value.length>=4 && value.length<=32);
        check(!/[\u2028\u2029【】]/u.test(value));
        const body=normalized(decision.body),summary=normalized(value);
        if(body.includes(summary)||summary.includes(body)) continue;
      }
      if(field==='kind') check(['fragment','reflection','questions'].includes(value));
    }
    decision[field]=value;
  }
  return decision;
}

const DAY=24*HOUR;
const traitLabels={preference:'偏好',opinion:'观点',habit:'习惯'};
// Evidence always references a successfully committed entry of this binding.
// Do not infer traits from old notes, the user's words or the number of wakes.
function traitsOf(s,revision,now){
  const entries=new Map(s.entries.map(e=>[e.id,e.createdAt]));
  return (s.traits??[]).filter(t=>t.bindingRevision===revision).map(t=>{
    const dates=t.evidence.map(id=>entries.get(id)).filter(at=>Number.isFinite(at)&&at<=now).sort((a,b)=>a-b);
    const days=new Set(dates.map(at=>new Date(at).toDateString())).size;
    const first=dates[0],last=dates.at(-1);
    return {kind:t.kind,label:traitLabels[t.kind],text:t.text,days,first,last,
      established:days>=3 && last-first>=7*DAY};
  }).sort((a,b)=>b.last-a.last);
}
function observe(s,revision,entry,trait){
  const rows=s.traits ??= [];
  const old=rows.find(t=>t.bindingRevision===revision && t.kind===trait.kind);
  if(trait.action==='withdraw'){
    if(old) rows.splice(rows.indexOf(old),1);
    return;
  }
  if(old){
    if(trait.action==='confirm'||normalized(trait.text)===normalized(old.text)) old.evidence.push(entry.id);
    return;
  }
  if(!trait.text) return;
  const text=normalized(trait.text);
  if(s.entries.some(e=>[e.title,e.body].some(v=>normalized(v).includes(text)||text.includes(normalized(v))))) return;
  rows.push({kind:trait.kind,text:trait.text,bindingRevision:revision,evidence:[entry.id]});
}
const stages={new:'初识',exploring:'探索中',deep:'深入中',cooling:'冷却中',dormant:'已搁置',revived:'重新燃起'};
// Derive the timeline from committed events. Viewing it never changes the store.
function interestTimeline(s,now){
  const events=new Map(),links=new Map();
  for(const x of s.interests) if(x.status==='active') events.set(x.id,[{at:x.createdAt}]);
  for(const i of s.intentions){
    const history=events.get(i.interestId);
    if(!history) continue;
    const at=Math.max(history[0].at,i.linkedAt??i.createdAt);
    links.set(i.id,{history,at});
    history.push({at});
  }
  for(const e of s.entries){
    const link=links.get(e.intentionId);
    if(link && e.createdAt>=link.at) link.history.push({at:e.createdAt,progress:true});
  }
  return s.interests.filter(x=>events.has(x.id)).map(x=>{
    const days=new Set();
    let last=x.createdAt,revivedAt=null,fragments=0;
    for(const {at,progress} of events.get(x.id).sort((a,b)=>a.at-b.at)){
      if(at>now) break;
      if(at-last>=14*DAY) revivedAt=at;
      if(progress){
        days.add(new Date(at).toDateString());
        fragments++;
      }
      last=at;
    }
    const idleDays=Math.max(0,Math.floor((now-last)/DAY));
    const stage=idleDays>=30?'dormant':idleDays>=14?'cooling':
      revivedAt!==null && now-revivedAt<7*DAY?'revived':
      days.size>=3?'deep':fragments?'exploring':'new';
    return {id:x.id,label:x.label,stage,stageLabel:stages[stage],activityDays:days.size,
      fragments,lastActivityAt:last,idleDays,revivedAt};
  }).sort((a,b)=>b.lastActivityAt-a.lastActivityAt||b.activityDays-a.activityDays);
}

export function selectCandidates(s,now,interests=interestTimeline(s,now)) {
  const timeline=new Map(interests.map(x=>[x.id,x]));
  const rank=i=>({revived:3,deep:2,cooling:-1,dormant:-2})[timeline.get(i.interestId)?.stage]??0;
  const items=s.intentions.filter(i=>open(i)&&i.notBefore<=now)
    .sort((a,b)=>Math.min(0,rank(b))-Math.min(0,rank(a))||a.updatedAt-b.updatedAt||a.id.localeCompare(b.id));
  const last=new Map(s.entries.map(e=>[e.intentionId,e]));
  const recent=id=>s.interests.find(x=>x.id===id)?.lastEngagedAt??0;
  const unfinished=items.find(i=>last.has(i.id)&&rank(i)>=0);
  // Reserve one of the three slots for a fresh chat idea, without forcing a decision.
  const fresh=items.filter(i=>i.source==='chat' && !last.has(i.id) && i.status==='open' && rank(i)>=0)
    .sort((a,b)=>b.createdAt-a.createdAt)[0];
  const oldest=items.find(i=>i!==unfinished && i!==fresh);
  const byInterest=items.sort((a,b)=>rank(b)-rank(a)||recent(b.interestId)-recent(a.interestId));
  const preferred=byInterest.find(i=>rank(i)>0 && i!==unfinished && i!==fresh);
  return [...new Set([unfinished,fresh,preferred,oldest,...byInterest].filter(Boolean))].slice(0,3)
    .map(({id,title,purpose,nextStep,source,interestId})=>({id,title,purpose,nextStep,source,
      ...(timeline.has(interestId)?{interestStage:timeline.get(interestId).stageLabel}:{}),
      interest:s.interests.find(x=>x.id===interestId)?.label,excerpt:last.get(id)?.body.slice(-300)||''}));
}

// Only choose among already eligible candidates. No titles or excerpts in the advice.
const suggestions={
  tired:'精力偏低，可以休息，想继续也只做一小步。',
  strain:'现在有些紧绷，可以先休息或把难题放一放。',
  explore:'好奇心正强，可以从第一项聊天灵感里挑一个小问题探索。',
  resume:'已有片段可以接着写，看看第一项的下一步是否还想做。',
  spark:'有尚未展开的聊天灵感，可以先给第一项留个开头。',
  revisit:'有到期的念头，可以重新考虑是否还想做。',
  free:'暂时没有到期的念头，可以休息，或提出自己想做的事。',
};

function advise(mood,candidates){
  const strong=types=>mood?.feelings?.some(f=>types.includes(f.type)&&f.weight>=0.5);
  if(mood?.energy<0.35) return 'tired';
  if(strong(['anxiety','anger','frustration','sadness'])) return 'strain';
  const fresh=candidates.findIndex(c=>c.source==='chat'&&!c.excerpt);
  if(fresh>=0 && strong(['curiosity','excitement'])){
    candidates.unshift(...candidates.splice(fresh,1));
    return 'explore';
  }
  if(candidates[0]?.excerpt) return 'resume';
  if(fresh===0) return 'spark';
  return candidates.length?'revisit':'free';
}

function applyDecision(s,d,now,makeId,source='self'){
  if(d.action==='rest') return {};
  if(d.action==='propose'){
    const same=s.intentions.find(i=>open(i)&&normalized(i.title)===normalized(d.title));
    if(same && (!d.interest || same.interestId))return {intentionId:same.id};
    if(!same)check(s.intentions.filter(open).length<5,'intent-limit');
    let interestId=null;
    if(d.interest){
      let x=s.interests.find(i=>normalized(i.label)===normalized(d.interest));
      if(!x){
        check(interestTimeline(s,now).filter(i=>i.stage!=='dormant').length<8,'interest-limit');
        x={id:makeId(),label:d.interest,source,evidence:d.title,createdAt:now,lastEngagedAt:null,status:'active'};
        s.interests.push(x);
      }
      interestId=x.id;
    }
    if(same){
      same.interestId=interestId;
      same.linkedAt=now;
      return {intentionId:same.id,linked:true};
    }
    const id=makeId();
    s.intentions.push({id,interestId,title:d.title,purpose:d.purpose,nextStep:d.nextStep,
      source,status:'open',notBefore:0,createdAt:now,updatedAt:now,memoryIds:[]});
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
      body:d.body,createdAt:now,visibility:d.visibility,...(d.selfSummary?{selfSummary:d.selfSummary}:{})});
    const x=s.interests.find(i=>i.id===item.interestId);
    if(x) x.lastEngagedAt=now;
    return {intentionId:item.id,entryId};
  }
  return {intentionId:item.id};
}

// Project only facts about an activity. Never derive a summary from a private body.
function describeSelf(s,now,revision,computed={}){
  if(s.continuity===false) return '';
  const clip=(text,n)=>{
    const value=String(text??'').replace(/[\s\u0000-\u001f【】]+/gu,' ').trim();
    return value.length>n?value.slice(0,n-1).replace(/[\ud800-\udbff]$/,'')+'…':value;
  };
  const interests=(computed.interests??interestTimeline(s,now)).filter(i=>i.stage!=='dormant');
  const pending=s.intentions.filter(open).sort((a,b)=>b.updatedAt-a.updatedAt);
  const lines=[];
  if(interests.length) lines.push('兴趣 · '+interests.slice(0,2).map(i=>clip(i.label,10)+'（'+i.stageLabel+'）').join('、'));
  if(pending.length){
    const i=pending[0];
    const label=interests.find(x=>x.id===i.interestId)?.label;
    lines.push('未完成 '+pending.length+' 件'+(label?'，'+clip(label,10):'')+(i.status==='deferred'?'（暂缓）':'')+'。详情见 dfy_intention 的 list');
  }
  const attempts=new Map(s.attempts.map(a=>[a.id,a]));
  const kinds={fragment:'写了创作片段',reflection:'记下随想',questions:'整理了待求证的问题'};
  const recent=s.entries.filter(e=>e.createdAt<=now && e.createdAt>=now-14*24*HOUR &&
    attempts.get(e.attemptId)?.bindingRevision===revision && Object.hasOwn(kinds,e.kind)).slice(-2).reverse();
  for(const e of recent){
    const date=new Date(e.createdAt);
    const line=(date.getMonth()+1)+'月'+date.getDate()+'日'+kinds[e.kind]+
      (e.selfSummary?'，'+clip(e.selfSummary,48):'');
    lines.push(line);
  }
  const traits=s.growth===true?(computed.traits??traitsOf(s,revision,now)).filter(t=>t.established):[];
  if(traits.length){
    const hints=traits.map(t=>t.label+'·'+t.text);
    if(recent.length) lines.unshift(...lines.splice(lines.length-recent.length,1));
    lines.unshift(hints.join('；'));
  }
  const insight=reviewHint(s,revision,now);
  if(insight) lines.unshift(insight);
  if(!lines.length) return '';
  const header=traits.length?'【最近的自己】仅供自知，倾向可变，勿照读或臆造。':
    '【最近的自己】仅供自知，不代表愿意分享。念头不是经历，别照读或补写细节。';
  let out=header;
  for(const line of lines){
    if(out.length+line.length+1>200) continue;
    out+='\n'+line;
  }
  return out;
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
    const attempts=s.attempts.filter(a=>a.startedAt>=today.getTime());
    const failures=attempts.filter(a=>a.technical===true);
    const count=attempts.length-failures.length;
    const midnight=today.setDate(today.getDate()+1);
    const gap=s.lastAttemptAt===null?0:s.lastAttemptAt+minGapMinutes*60000;
    const active=live(s.active,b,now);
    const limited=s.executor==='run' && failures.length>=3;
    const retry=s.executor!=='run'?0:limited?midnight:(s.attempts.at(-1)?.retryAt??0);
    const nextEligibleAt=Math.max(retry,gap,count>=dailyLimit?midnight:0,active?s.active.expiresAt:0);
    const reason=!b.chatSessionId?'unbound':s.paused?'paused':
      ![dailyLimit,minGapMinutes,leaseSeconds].every(Number.isSafeInteger)||dailyLimit<=0||minGapMinutes<0||leaseSeconds<=0?'disabled':
      s.entries.length>=500?'capacity':active?'busy':count>=dailyLimit?'daily-limit':
      limited?'retry-limit':retry>now?'retry-wait':gap>now?'cooldown':'ready';
    return {eligible:reason==='ready',reason,count,nextEligibleAt:Math.max(now,nextEligibleAt),
      ...(['retry-limit','retry-wait'].includes(reason)?{retryWindowAt:retryWindow(nextEligibleAt)}:{})};
  }
  function retryWindow(at){
    const {startHour=9,endHour=22}=config;
    const date=new Date(at);
    if(date.getHours()>=endHour) date.setDate(date.getDate()+1);
    if(date.getHours()<startHour || date.getHours()>=endHour) date.setHours(startHour,0,0,0);
    return date.getTime();
  }
  // An opt-in to spend model quota cannot be transferred by a rebind.
  function executor({mode,revision,confirm,bindingRevision}={}) {
    const s=read(), b=binding.read();
    const current=s.executor??'bridge';
    check(['bridge','observe','run'].includes(current),'invalid-store',503);
    if (mode===undefined) return {mode:current,authorized:current!=='run' ||
      (!!b.grant && s.executorScope===digest(b.grant)),revision:s.revision,bindingRevision:b.revision,paused:s.paused};
    check(revision===s.revision,'conflict',409);
    check(['bridge','observe','run'].includes(mode));
    if(mode==='run') {
      check(confirm===true && b.chatSessionId && b.grant,'unbound',409);
      check(bindingRevision===b.revision,'stale',409);
    }
    if(s.active) end(s,clock(),'cancelled');
    s.executor=mode;
    if(mode==='run') s.executorScope=digest(b.grant);
    else delete s.executorScope;
    write(s);
    return {mode,revision:s.revision};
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
  function offer(s,timeline=interestTimeline(s,s.active.startedAt),candidates=selectCandidates(s,s.active.startedAt,timeline)){
    const a=s.active;
    const byId=new Map(candidates.map(c=>[c.id,c]));
    return {eligible:true,attemptId:a.id,expiresAt:a.expiresAt,revision:a.baseRevision,
      ...(s.continuity!==false?{selfSummaryMax:48}:{}),
      ...(a.review?{review:a.review}:{}),
      ...(s.growth===true && a.allowedIds.length?{traits:traitsOf(s,a.bindingRevision,a.startedAt)
        .map(({kind,text,established})=>({kind,text,established}))}:{}),
      interests:timeline.filter(i=>i.stage!=='dormant').slice(0,5).map(i=>i.label),
      candidates:a.allowedIds.map(id=>byId.get(id)).filter(Boolean),maxBody:a.maxBody,feelings:a.feelings,
      ...(s.sharing===true?{sharing:true}:{})};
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
    const timeline=interestTimeline(s,now);
    const candidates=selectCandidates(s,now,timeline);
    const advice=s.guidance===true?advise(mood,candidates):undefined;
    const needsRest=['tired','strain'].includes(advice??advise(mood,[]));
    // A finished direction has no open candidate. Occasionally make its label
    // available again without reopening a plan, resetting a timer or quoting a note.
    const dormant=timeline.filter(i=>i.stage==='dormant' && (i.idleDays-30)%7===0 &&
      !s.intentions.some(t=>t.interestId===i.id && open(t)));
    const lastReminder=new Map(s.attempts.filter(a=>a.revisitId).map(a=>[a.revisitId,a.startedAt]));
    const revisit=dormant.sort((a,b)=>(lastReminder.get(a.id)??0)-(lastReminder.get(b.id)??0))[0];
    const reminder=revisit && !needsRest &&
      !s.attempts.some(a=>a.startedAt>now-DAY && a.revisitId)
      ? '【曾经的兴趣】'+JSON.stringify(revisit.label)+' 已搁置。若又有兴趣，可沿用原兴趣名提出新念头，也可以略过。':'';
    const feelings=[mood?.hint,advice && '【独处建议】'+suggestions[advice]+' 由你决定。',reminder].filter(Boolean).join('\n');
    const review=needsRest?null:reviewOffer(s,b.revision,now);
    s.active={id,requestId:body.requestId,startedAt:now,expiresAt:now+leaseSeconds*1000,personaId,
      ...(review?{review}:{}),
      feelings,allowedIds:candidates.map(i=>i.id),baseRevision:s.revision+1,maxBody:mood?.maxBody??1200,
      bindingRevision:b.revision,chatSessionId:b.chatSessionId};
    s.lastAttemptAt=now;
    s.attempts.push({id,requestId:body.requestId,startedAt:now,outcome:'running',bindingRevision:b.revision,advice,
      ...(review?{reviewOffered:true}:{}),
      ...(reminder?{revisitId:revisit.id}:{})});
    write(s);
    return offer(s,timeline,candidates);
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
    if(d.shareAfterHours!==undefined) check(s.sharing===true);
    if(d.selfSummary!==undefined) check(s.continuity!==false);
    if(d.trait) check(s.growth===true);
    const result=d.action==='review'?saveReview(s,d,now,makeId()):applyDecision(s,d,now,makeId);
    const receipt={outcome:d.action,...result,revision:s.revision+1};
    if(d.trait) observe(s,b.revision,s.entries.at(-1),d.trait);
    if(d.shareAfterHours!==undefined){
      s.entries.at(-1).share={state:'waiting',due:now+d.shareAfterHours*HOUR,bindingRevision:b.revision};
    }
    end(s,now,d.action,{receipt,resultDigest:hash,maxBody:s.active.maxBody});
    write(s);
    return receipt;
  }
  function abort(body,detail){
    const b=identify(body),s=read();
    const a=s.attempts.find(x=>x.id===body.attemptId);
    check(a?.bindingRevision===b.revision,'stale',409);
    if(a.outcome==='running'){
      check(['timeout','bad_output','interrupted','unavailable','stale'].includes(body.reasonCode));
      const now=clock();
      // Only the internal worker can supply a second argument. Bridge aborts keep their old budget.
      const technical=s.executor==='run' && failureKinds.has(detail) &&
        ['timeout','unavailable'].includes(body.reasonCode);
      end(s,now,'aborted',{reasonCode:body.reasonCode});
      if(technical){
        a.technical=true;
        // Failed calls should not suppress the next dormant interest or review offer.
        delete a.revisitId;
        delete a.reviewOffered;
        a.detail=detail;
        s.lastAttemptAt=s.attempts.findLast(x=>!x.technical)?.startedAt??null;
        const today=new Date(now).setHours(0,0,0,0);
        const failures=s.attempts.filter(x=>x.technical && x.startedAt>=today).length;
        if(failures<3) a.retryAt=now+(failures<=1?5:15)*60000;
      }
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
  function forgetReview({id,revision}){
    const s=read(),b=binding.read();
    check(revision===s.revision,'conflict',409);
    check(!live(s.active,b,clock()),'busy',409);
    const index=s.reviews?.findIndex(r=>r.id===id && r.bindingRevision===b.revision)??-1;
    check(index>=0,'missing',404);
    s.reviews.splice(index,1);
    write(s);
    return status();
  }
  function forgetTrait({kind,revision}){
    const s=read(),b=binding.read();
    check(Object.hasOwn(traitLabels,kind));
    check(revision===s.revision,'conflict',409);
    check(!live(s.active,b,clock()),'busy',409);
    const index=s.traits?.findIndex(t=>t.kind===kind && t.bindingRevision===b.revision)??-1;
    check(index>=0,'missing',404);
    s.traits.splice(index,1);
    write(s);
    return status();
  }
  function toggle(key,{enabled,revision}){
    const s=read();
    check(typeof enabled==='boolean');
    check(revision===s.revision,'conflict',409);
    check(!live(s.active,binding.read(),clock()),'busy',409);
    if((s[key]??(key==='continuity'))!==enabled){
      s[key]=enabled;
      if(key==='sharing') ticket=null;
      write(s);
    }
    return status();
  }
  function contact({mode,revision}){
    const s=read();
    check(['off','natural','topics'].includes(mode));
    check(revision===s.revision,'conflict',409);
    check(!live(s.active,binding.read(),clock()),'busy',409);
    if((s.contactMode??'off')!==mode){
      s.contactMode=mode;
      write(s);
    }
    return status();
  }
  // Read only. Checking a motive must never consume a share ticket or reveal a title.
  function contactPolicy(){
    const s=read(),now=clock(),b=binding.read();
    if(!['natural','topics'].includes(s.contactMode)) return {mode:'off'};
    const mood=snapshot?.(now);
    const advice=advise(mood,[]);
    const rest=['tired','strain'].includes(advice)?advice:null;
    const waiting=ticket?.revision===b.revision && now<ticket.retryAt;
    return {mode:s.contactMode,rest,shareReady:!rest && !waiting && !!eligibleShare(s,b,now,mood)};
  }
  // A short-lived capability for one proactive wake in the owner's chat. No body in the wake.
  let ticket=null;
  function eligibleShare(s,b,now,mood){
    if(s.sharing!==true || s.paused || !b.chatSessionId || live(s.active,b,now)) return null;
    const hour=new Date(now).getHours();
    if(hour<9 || hour>=22 || now<(s.shareCooldown??0)) return null;
    const entry=s.entries.filter(e=>e.visibility==='recallable' && e.share?.state==='waiting'
      && e.share.bindingRevision===b.revision && e.share.due<=now)
      .sort((a,b)=>a.share.due-b.share.due)[0];
    if(!entry) return null;
    return ['tired','strain'].includes(advise(mood??snapshot?.(now),[]))?null:entry;
  }
  function shareTicket(){
    const now=clock(),b=binding.read();
    if(ticket?.revision===b.revision && now<ticket.retryAt) return null;
    const entry=eligibleShare(read(),b,now);
    if(!entry) return null;
    ticket={key:randomUUID(),id:entry.id,revision:b.revision,expires:now+10*60000,retryAt:now+4*HOUR};
    return ticket.key;
  }
  function shareAction(s,action,fields){
    const b=binding.read(),now=clock();
    check(s.sharing===true && b.chatSessionId && !s.paused && !live(s.active,b,now),'unavailable',409);
    if(action==='consider'){
      check(ticket && ticket.key===fields.ticket && ticket.revision===b.revision && now<ticket.expires,'stale',409);
      const e=eligibleShare(s,b,now);
      check(e && e.id===ticket.id,'stale',409);
      e.share.state='opened';
      e.share.openedAt=now;
      s.shareCooldown=now+4*HOUR;
      write(s);
      ticket=null;
      return {entryId:e.id,title:e.title,excerpt:e.body.slice(0,160),
        hint:'仅供自己参考。想聊就用自己的话说，QQ 发送成功后用 shared 标记，否则用 later 推迟或 dismiss 放下。'};
    }
    const e=s.entries.find(x=>x.id===fields.entryId && x.visibility==='recallable'
      && x.share?.bindingRevision===b.revision);
    check(e && e.share.state==='opened','stale',409);
    if(action==='later'){
      check([4,12,24,72].includes(fields.hours));
      e.share.due=now+fields.hours*HOUR;
    }
    e.share.state=action==='later'?'waiting':action;
    e.share.updatedAt=now;
    write(s);
    return {state:e.share.state};
  }
  function selfContext(){
    const b=binding.read();
    return b.chatSessionId?describeSelf(read(),clock(),b.revision):'';
  }
  function chat({action,query,...fields}){
    if(action==='self') return selfContext();
    const s=read();
    if(['consider','later','shared','dismiss'].includes(action)) return shareAction(s,action,fields);
    if(action==='list') return s.intentions.filter(open).map(({title,status})=>({title,status}));
    if(action==='recall'){
      check(typeof query==='string' && query.trim().length>=2 && query.length<=80);
      const q=normalized(query);
      const entry=s.entries.slice().reverse().find(e=>e.visibility==='recallable'
        && normalized(e.title+' '+e.body).includes(q));
      return entry?{title:entry.title,kind:entry.kind,excerpt:entry.body.slice(0,100)}:null;
    }
    check(action==='propose'||action==='spark');
    // A spark has no claimed progress. Keep optional details empty until the model decides.
    const d=validateFields({action:'propose',...fields},1200,action==='spark');
    const prior=s.intentions.length;
    const count=s.interests.length;
    const result=applyDecision(s,d,clock(),makeId,'chat');
    const created=s.intentions.length>prior;
    if(created || result.linked)write(s);
    return {...result,created,interestCreated:s.interests.length>count};
  }
  function overview(){
    const s=read();
    const now=clock();
    const timeline=interestTimeline(s,now);
    const candidates=selectCandidates(s,now,timeline);
    const mood=snapshot?.(now);
    const preview=advise(mood,candidates);
    const current=binding.read();
    const traits=current.chatSessionId?traitsOf(s,current.revision,now):[];
    const byInterest=new Map(s.interests.map(i=>[i.id,i]));
    const openItems=s.intentions.filter(open);
    const openCounts=new Map();
    for(const item of openItems) openCounts.set(item.interestId,(openCounts.get(item.interestId)??0)+1);
    return {
      continuity:s.continuity!==false,
      growth:s.growth===true,
      reflection:s.reflection===true,
      reviews:current.chatSessionId?(s.reviews??[]).filter(r=>r.bindingRevision===current.revision).reverse():[],
      traits,
      selfContext:current.chatSessionId?describeSelf(s,now,current.revision,{interests:timeline,traits}):'',
      contactMode:s.contactMode??'off',
      sharing:s.sharing===true,
      shares:s.entries.filter(e=>e.visibility==='recallable' && e.share?.bindingRevision===current.revision)
        .slice(-10).reverse().map(e=>({title:e.title,state:e.share.state,due:e.share.due})),
      guidance:s.guidance===true,
      preview:{text:suggestions[preview],energy:mood?.multi?mood.energy:null,
        title:['resume','explore','spark'].includes(preview)?candidates[0].title:null},
      interests:s.interests.map(i=>i.label),
      interestDetails:timeline.map(item=>{
        const {source,createdAt,lastEngagedAt}=byInterest.get(item.id);
        return {...item,source,createdAt,lastEngagedAt,openCount:openCounts.get(item.id)??0};
      }),
      intentions:openItems.map(i=>({...i,
        interest:byInterest.get(i.interestId)?.label,
        fragments:s.entries.filter(x=>x.intentionId===i.id).length})),
      recent:s.entries.slice(-20).reverse().map(({id,title,createdAt,kind})=>({id,title,createdAt,kind})),
      history:s.attempts.slice(-5).reverse().map(({startedAt,outcome,reasonCode,advice,technical,detail})=>({
        ...(technical && failureKinds.has(detail)?{technical:true,detail}:{}),
        startedAt,outcome,reasonCode,advice:suggestions[advice]})),
    };
  }
  return {claim,commit,abort,pause,continuity:body=>toggle('continuity',body),guidance:body=>toggle('guidance',body),sharing:body=>toggle('sharing',body),
    growth:body=>toggle('growth',body),forgetTrait,reflection:body=>toggle('reflection',body),forgetReview,
    executor,contact,contactPolicy,shareTicket,status,overview,selfContext,chat,entry:id=>read().entries.find(e=>e.id===id)??null};
}
