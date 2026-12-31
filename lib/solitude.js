import {randomUUID} from 'node:crypto';
import {trackWait} from './solitude-wait.js';
import {ReflectionFailure} from './reflection-failure.js';
import {requestReflection} from './reflection-request.js';
import {storedRoute,canUseStoredSession} from './solitude-route.js';

const minute=60000;
export function createSolitude({host,binding,autonomy,config={},readOnly=false,stored=()=>undefined,diary,
  clock=Date.now,request=requestReflection,trace=()=>{}}) {
  const {startHour=9,endHour=22,idleMinutes=30,checkMinutes=15}=config;
  const configured=[startHour,endHour,idleMinutes,checkMinutes].every(Number.isSafeInteger) &&
    startHour>=0 && endHour<=24 && startHour<endHour && idleMinutes>=1 && checkMinutes>=1;
  let waitDue=0, lastActivity=clock(), next=0, active, stopped=false, reason='not-ready', lastCheckAt;
  const waits=trackWait();
  let current=binding.read(), qq, checking, detail, routeSource, idle;
  function attached(agent) {
    if(agent?.id===current.chatSessionId && (checking || active?.routeSource==='stored')) {
      lastActivity=clock();
      interrupt();
    }
  }
  function qqActivity({grant,at,busy,activity}) {
    if(grant!==binding.read().grant) return;
    // A delayed message must interrupt even when a more recent heartbeat arrived first.
    if(qq?.grant!==grant || at>=qq.at) qq={grant,at,busy};
    else if(activity==='heartbeat') return;
    if(activity!=='heartbeat') waits.clear();
    if(busy || activity!=='heartbeat') {
      diary?.interrupt();
      lastActivity=clock();
      interrupt();
    }
  }
  function interrupt(code='interrupted') {
    checking?.abort(code);
    active?.controller.abort(code);
  }
  function activity(session,event) {
    if(!['turn/start','turn/end','agent/inbox/spliced','user/message','assistant/message','tool/call','tool/result'].includes(event?.type)) return;
    if(!session || session.id!==current.chatSessionId || (host.agents.get(session.id)?.session??host.sessions?.get?.(session.id))!==session) return;
    const now=clock();
    const elapsed=waits.event(session,event,now);
    lastActivity=now-(elapsed||0);
    waitDue=elapsed && configured?Math.max(now,lastActivity+idleMinutes*minute):0;
    if(waitDue) next=Math.min(next,waitDue);
    interrupt();
  }
  function snapshot(saved) {
    const now=clock(), b=binding.read(), hour=new Date(now).getHours();
    if(current.grant!==b.grant) {waits.clear();current=b;lastActivity=now;}
    if(!configured || stopped || readOnly) return {blocked:'disabled'};
    if(!b.chatSessionId) return {blocked:'unbound'};
    const qqBusy=qq?.grant===b.grant && qq.busy && now-qq.at<120000;
    if(hour<startHour || hour>=endHour) return {blocked:'quiet-hours'};
    const agent=host.agents.get(b.chatSessionId);
    if(agent && (agent.session?.id!==b.chatSessionId || !binding.authorize(agent)))
      return {blocked:'not-ready',detail:'session-unavailable'};
    if(agent?.status==='running' && agent.inbox?.hasPending===false && waits.waiting(agent.session))
      return {blocked:'busy',detail:'qq-wait'};
    if(qqBusy) return {blocked:'busy',detail:'qq-busy'};
    if(agent && (agent.status!=='idle' || agent.inbox?.hasPending!==false)) {
      if(agent.inbox?.hasPending!==false) waits.clear();
      lastActivity=now;
      return {blocked:'busy',detail:agent.inbox?.hasPending?'inbox-pending':'agent-busy'};
    }
    if(now-lastActivity<idleMinutes*minute) return {blocked:'idle-short'};
    if(!host.sessions?.get || !host.sessions?.prepare || !host.llm?.stream)
      return {blocked:'not-ready',detail:'host-unavailable'};
    const base={agent,grant:b.grant,personaId:b.personaId,routeSource:agent?'loaded':'stored'};
    if(!agent) {
      const directory=stored();
      if(!canUseStoredSession(directory,b.chatSessionId)) return {blocked:'not-ready',detail:'session-unavailable'};
      return {...base,directory,id:b.chatSessionId,...saved};
    }
    const route=agent.session.requestHeader?.()?.config;
    if(!route?.provider || !route.model) return {blocked:'not-ready',detail:'model-missing'};
    return {...base,provider:route.provider,model:route.model};
  }
  function sameRoute(now,job) {
    return !now.blocked && now.agent===job.agent && now.directory===job.directory &&
      now.provider===job.provider && now.model===job.model && now.grant===job.grant;
  }
  function valid(job) {
    const now=snapshot(job.saved), s=autonomy.executor();
    return !job.controller.signal.aborted && sameRoute(now,job) &&
      s.mode==='run' && s.authorized && !s.paused && s.revision===job.offer.revision &&
      clock()<job.offer.expiresAt;
  }
  async function lookup(start,controller) {
    const signal=AbortSignal.any([controller.signal,AbortSignal.timeout(5000)]);
    signal.throwIfAborted();
    const cancelled=new Promise((_,reject)=>signal.addEventListener('abort',()=>{
      reject(Error(controller.signal.aborted?'interrupted':'lookup-timeout'));
    },{once:true}));
    return Promise.race([storedRoute(start.directory,start.id,signal),cancelled]);
  }
  async function tick() {
    if(active || checking || stopped || diary?.running() || clock()<next) return;
    let timer,watch,attempt,job,mode,stage='route-check',prepareStep;
    try {
      const state=autonomy.executor();
      if(state.mode==='bridge') {reason='disabled';return;}
      mode=state.mode;
      detail=routeSource=undefined;
      lastCheckAt=clock();
      next=lastCheckAt+(configured?checkMinutes:15)*minute;
      if(waitDue>lastCheckAt) next=Math.min(next,waitDue);
      else waitDue=0;
      const start=snapshot();
      idle=Math.max(0,Math.floor((lastCheckAt-lastActivity)/minute));
      if(!state.authorized || state.paused || start.blocked) {
        reason=!state.authorized?'stale':state.paused?'paused':start.blocked;
        detail=reason===start.blocked?(readOnly?'read-only':start.detail):undefined;
        return;
      }
      routeSource=start.routeSource;
      const status=autonomy.status();
      if(!status.eligible) {
        reason=status.reason;
        if(reason==='retry-wait') next=Math.min(next,status.nextEligibleAt);
        return;
      }
      if(start.directory) {
        checking=new AbortController();
        const saved=await lookup(start,checking);
        if(!saved) {reason='not-ready';detail='session-unavailable';return;}
        Object.assign(start,saved,{saved});
        const latest=autonomy.executor();
        if(checking.signal.aborted || !sameRoute(snapshot(saved),start) || latest.mode!==mode ||
           !latest.authorized || latest.paused || latest.revision!==state.revision) {
          reason='interrupted';return;
        }
        checking=undefined;
      }
      if(mode==='observe') {reason='observed';return;}
      const offer=autonomy.claim({personaId:start.personaId,requestId:randomUUID()});
      if(!offer.eligible) {reason=offer.reason;return;}
      attempt={personaId:start.personaId,attemptId:offer.attemptId};
      job=active={...start,offer,controller:new AbortController()};
      const {signal}=job.controller;
      const cancelled=new Promise((_,reject)=>signal.addEventListener('abort',()=>reject(Error('interrupted')),{once:true}));
      timer=setTimeout(()=>interrupt('timeout'),Math.min(90000,Math.max(1,offer.expiresAt-clock())));
      watch=setInterval(()=>{
        try {if(!valid(job)) interrupt();} catch {interrupt();}
      },2000);
      if(!valid(job)) throw Error('interrupted');
      trace('autonomy',{mode:'run',source:'reflect',routeSource,result:'started'});
      const route={provider:start.provider,model:start.model};
      stage='model-dispatch';
      const decision=await Promise.race([request(host,route,offer,signal,config.roleCore),cancelled]);
      if(!valid(job)) throw Error('interrupted');
      stage='route-check';
      if(start.directory) {
        const route=await lookup(start,job.controller);
        if(!route || route.provider!==job.provider || route.model!==job.model || !valid(job)) throw Error('interrupted');
      }
      stage='save-failed';
      autonomy.commit({...attempt,revision:offer.revision,decision});
      reason='saved';
    } catch(e) {
      if(!mode) {
        next=clock()+minute;
        trace('autonomy',{source:'reflect',result:'error',reason:'unavailable'});
      }
      reason=job?.controller.signal.reason==='timeout' || e?.message==='lookup-timeout' || e?.name==='TimeoutError'?'timeout':
        job?.controller.signal.aborted || e?.message==='interrupted'?'interrupted':
        e?.message==='bad_output'||e?.status===400?'bad_output':'unavailable';
      if(attempt) {
        if(reason==='timeout') detail=stage==='route-check'?'route-check':'model-timeout';
        if(reason==='unavailable') detail=e instanceof ReflectionFailure?e.detail:stage;
        if(e instanceof ReflectionFailure && e.detail==='session-prepare' && e.prepareStep) prepareStep=e.prepareStep;
        try {
          autonomy.abort({...attempt,reasonCode:reason},detail);
          const budget=autonomy.status();
          if(budget.reason==='retry-wait') next=budget.nextEligibleAt;
        } catch { /* revoked or cancelled, retain the ordinary check interval */ }
      }
    } finally {
      clearTimeout(timer);clearInterval(watch);
      checking=active=undefined;
      if(mode) trace('autonomy',{mode,source:'reflect',reason:detail||reason,routeSource,idleMinutes:idle,
        ...(prepareStep?{prepareStep}:{}),
        result:['saved','observed'].includes(reason)?'ok':
          ['timeout','unavailable','bad_output'].includes(reason)?'error':'skipped'});
    }
  }
  function reset(){waitDue=0;waits.clear();interrupt();current=binding.read();lastActivity=clock();next=0;lastCheckAt=idle=detail=routeSource=undefined;reason='not-ready';}
  function start(){
    const timer=setInterval(tick,30000);
    timer.unref?.();
    return ()=>{stopped=true;waits.clear();clearInterval(timer);interrupt();};
  }
  function info() {
    return {reason:active?'running':reason,lastCheckAt,detail,routeSource,idleMinutes:idle,
      nextCheckAt:next||undefined,storedAvailable:!!stored()};
  }
  const busy=()=>!!(active || checking || (qq?.busy && qq.grant===binding.read().grant && clock()-qq.at<120000));
  return {start,tick,activity,attached,qqActivity,reset,info,busy};
}
