import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {createAutonomy} from '../lib/autonomy.js';
import {createBinding} from '../lib/session-binding.js';
import {createSolitude} from '../lib/solitude.js';
import {requestReflection,reflectionInput} from '../lib/reflection-request.js';

const minute=60000;
function setup(t,options={}) {
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'dfy-m6-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const binding=createBinding({bindingFile:path.join(dir,'binding.json')});
  binding.change('chat',0);
  let now=new Date(2026,4,1,10).getTime();
  const clock=()=>now;
  const start=()=>createAutonomy({binding,stateDir:dir,clock});
  const a=start();
  const route={provider:'fixture',model:'example',secret:'omit'};
  const session={id:'chat',requestHeader:()=>({config:route})};
  const agent={id:'chat',status:'idle',session,inbox:{hasPending:false}};
  const host={agents:{get:id=>id==='chat'?agent:null},sessions:{get:()=>null,prepare(){ }},llm:{stream(){ }}};
  const choose=mode=>a.executor({mode,revision:a.status().revision,bindingRevision:binding.read().revision,confirm:true});
  let calls=0;
  const worker=createSolitude({clock,binding,autonomy:a,host,
    request:async()=>{calls++;return {action:'rest'};},...options});
  return {host,a,agent,session,route,binding,worker,choose,start,advance:m=>now+=m*minute,calls:()=>calls};
}

function unloaded(t,options={}) {
  const header={id:'chat'},route={provider:'fixture',model:'last',privateKey:'omit'};
  const archivedSessionIds=[];
  const directory={
    workspaceRegistry:{archivedSessionIds},
    sessionPersistence:{stat:async id=>{assert.equal(id,'chat');return {header};}},
    sessionController:{projections:async({sessionId},signal)=>{
      assert.equal(sessionId,'chat');
      assert.equal(signal.aborted,false);
      return {kind:'sequenced',values:{modelSelection:{lastUsed:route,next:{model:'pending'}}}};
    }}
  };
  const f=setup(t,{stored:()=>directory,...options});
  f.host.agents.get=()=>undefined;
  f.choose('run');
  f.advance(31);
  return {...f,header,route,directory,archivedSessionIds};
}

test('unloaded chat uses only lastUsed and never opens a chat or duplicates a claim',async t=>{
  const logs=[],requests=[];
  const f=unloaded(t,{trace:(event,data)=>logs.push({event,...data}),request:async(_,route)=>{
    requests.push(route);return {action:'rest'};
  }});
  await Promise.all([f.worker.tick(),f.worker.tick()]);
  assert.deepEqual(requests,[{provider:'fixture',model:'last'}]);
  assert.equal(f.start().status().last,'rest');
  assert.equal(f.a.status().attempts,1);
  assert.equal(f.worker.info().routeSource,'stored');
  assert.equal(logs.at(-1).reason,'saved');
  assert.equal(logs.at(-1).idleMinutes,31);
  assert.doesNotMatch(JSON.stringify(logs),/fixture|privateKey|pending|grant|chat/);
});

test('observe checks stored model without claiming, and logs only scheduled checks',async t=>{
  const logs=[];
  const f=unloaded(t,{trace:(_,data)=>logs.push(data)});
  f.choose('observe');
  await f.worker.tick();await f.worker.tick();
  assert.equal(f.worker.info().reason,'observed');
  assert.equal(logs.length,1);
  assert.equal(f.a.status().attempts,0);
  assert.equal(f.calls(),0);
});

for(const cause of ['archive','deleted','subagent','reflect','wrong-id','missing-model','migration','disabled','unavailable']){
  test('stored route rejects '+cause+' before spending',async t=>{
    const f=unloaded(t);
    if(cause==='archive') f.archivedSessionIds.push('chat');
    if(cause==='deleted') f.directory.sessionPersistence.stat=async()=>null;
    if(cause==='subagent') f.header.origin={kind:'subagent'};
    if(cause==='reflect') f.header.agentPreset='dfy-reflect';
    if(cause==='wrong-id') f.header.id='other';
    if(cause==='missing-model') f.route.model='';
    if(cause==='migration') f.directory.sessionPersistence.stat=async()=>({header:f.header,formatStatus:'migration-required'});
    if(cause==='disabled') f.choose('bridge');
    if(cause==='unavailable') f.directory.sessionController.projections=async()=>{throw Error('offline');};
    await f.worker.tick();
    assert.equal(f.a.status().attempts,0);
    assert.equal(f.calls(),0);
  });
}

for(const change of ['rebind','pause','attach','incoming','dispose']){
  test('no new attempt on '+change+' during stored model lookup',async t=>{
    const f=unloaded(t);
    const stop=f.worker.start();
    const pending=f.worker.tick();
    if(change==='rebind') f.binding.change('chat',1);
    if(change==='pause') f.a.pause({paused:true,revision:f.a.status().revision});
    if(change==='attach') f.worker.attached(f.agent);
    if(change==='incoming') f.worker.qqActivity({grant:f.binding.read().grant,at:f.advance(0),activity:'incoming',busy:true});
    if(change==='dispose') stop();
    await pending;
    stop();
    assert.equal(f.a.status().attempts,0);
    assert.equal(f.calls(),0);
  });
}

for(const change of ['model','archive','attach','delete']){
  test('discard stored result after '+change,async t=>{
    const f=unloaded(t,{request:async()=>{
      if(change==='model') f.route.model='another';
      if(change==='archive') f.archivedSessionIds.push('chat');
      if(change==='attach') f.worker.attached(f.agent);
      if(change==='delete') f.directory.sessionPersistence.stat=async()=>undefined;
      return {action:'propose',title:'late',purpose:'late',nextStep:'late'};
    }});
    await f.worker.tick();
    assert.equal(f.a.status().attempts,1);
    assert.equal(f.a.status().open,0);
    assert.equal(f.worker.info().reason,'interrupted');
  });
}

test('diagnostics distinguish busy sources without changing the idle policy',async t=>{
  const logs=[];
  const f=setup(t,{trace:(_,d)=>logs.push(d)});
  f.choose('observe');
  await f.worker.tick();
  f.advance(16);f.agent.status='running';await f.worker.tick();
  f.advance(16);f.agent.status='idle';f.agent.inbox.hasPending=true;await f.worker.tick();
  f.worker.qqActivity({grant:f.binding.read().grant,at:f.advance(16),activity:'heartbeat',busy:true});
  await f.worker.tick();
  assert.deepEqual(logs.map(x=>x.reason),['idle-short','agent-busy','inbox-pending','qq-busy']);
  assert.equal(f.worker.info().nextCheckAt,f.advance(15));
});

test('optional QQ activity expires, ignores foreign grants and interrupts even out of order',async t=>{
  const f=setup(t,{config:{idleMinutes:1,checkMinutes:1},request:()=>new Promise(()=>{})});
  f.choose('run');
  const grant=f.binding.read().grant;
  const at=f.advance(30);
  f.worker.qqActivity({grant,at,busy:true,activity:'heartbeat'});
  f.advance(1);
  await f.worker.tick();
  assert.equal(f.worker.info().reason,'busy');
  const now=f.advance(1);
  f.worker.qqActivity({grant:'revoked',at:now,busy:true,activity:'incoming'});
  const work=f.worker.tick();
  assert.equal(f.worker.info().reason,'running');
  f.worker.qqActivity({grant,at:now,busy:false,activity:'heartbeat'});
  f.worker.qqActivity({grant,at:now-1,busy:true,activity:'incoming'});
  await work;
  assert.equal(f.worker.info().reason,'interrupted');
  assert.equal(f.a.status().attempts,1);
});

test('default and observe never spend, explicit execution shares budget across restart',async t=>{
  const f=setup(t);
  f.advance(30);
  await f.worker.tick();
  assert.equal(f.calls(),0);
  f.choose('observe');
  await f.worker.tick();
  assert.equal(f.worker.info().reason,'observed');
  assert.equal(f.a.status().attempts,0);
  assert.throws(()=>f.a.executor({mode:'run',revision:f.a.status().revision}));
  f.choose('run');
  f.advance(15);
  await Promise.all([f.worker.tick(),f.worker.tick()]);
  assert.equal(f.calls(),1);
  assert.equal(f.start().status().last,'rest');
  f.advance(15);
  await f.worker.tick();
  assert.equal(f.worker.info().reason,'cooldown');
  f.advance(240);
  await f.worker.tick();
  assert.equal(f.start().status().reason,'daily-limit');
  assert.equal(f.calls(),2);
});

test('pending input, idle threshold, quiet hours, missing route and read-only prevent claims',async t=>{
  const f=setup(t);
  f.choose('run');
  await f.worker.tick();
  assert.equal(f.worker.info().reason,'idle-short');
  f.advance(31);f.agent.inbox.hasPending=true;
  await f.worker.tick();
  assert.equal(f.worker.info().reason,'busy');
  f.agent.inbox.hasPending=false;
  f.advance(31);f.route.model='';
  await f.worker.tick();
  assert.equal(f.worker.info().reason,'not-ready');
  f.route.model='example';
  f.advance(720);await f.worker.tick();
  assert.equal(f.worker.info().reason,'quiet-hours');
  const r=setup(t,{readOnly:true});
  r.choose('run');r.advance(40);await r.worker.tick();
  assert.equal(r.a.status().attempts+f.a.status().attempts,0);
});

for(const cause of ['message','pause','switch','rebind','model','timeout','unload']) {
  test('discard a late proposal after '+cause,async t=>{
    t.mock.timers.enable({apis:['setTimeout','setInterval']});
    let resolve,signal;
    const f=setup(t,{request:(_,__,___,s)=>{signal=s;return new Promise(done=>resolve=done);}});
    const stop=f.worker.start();
    f.choose('run');f.advance(31);
    const pending=f.worker.tick();
    f.worker.activity({id:'office'},{type:'user/message'});
    assert.equal(signal.aborted,false);
    if(cause==='message') f.worker.activity(f.session,{type:'agent/inbox/spliced'});
    if(cause==='pause') f.a.pause({paused:true,revision:f.a.status().revision});
    if(cause==='switch') f.choose('bridge');
    if(cause==='model') f.route.model='new';
    if(cause==='rebind') {
      f.binding.change('chat',1);
      assert.equal(f.start().executor().authorized,false);
    }
    if(cause==='unload') stop();
    t.mock.timers.tick(cause==='timeout'?91000:2100);
    assert.equal(signal.aborted,true);
    resolve({action:'propose',title:'late',purpose:'late',nextStep:'late'});
    await pending;
    assert.equal(f.a.status().open,0);
    assert.equal(f.a.status().entries,0);
    if(cause==='timeout' || cause==='message') assert.equal(f.a.status().count,cause==='timeout'?0:1);
    assert.equal(f.worker.info().reason,cause==='timeout'?'timeout':'interrupted');
    stop();
  });
}

test('local worker carries R6 interests, R7 evidence and R8 paired reviews through the real store',async t=>{
  const offers=[];
  const f=setup(t,{request:async(host,route,offer)=>{
    offers.push(offer);
    if(offers.length===1) return {action:'propose',interest:'虚构交通',title:'夜班车站',purpose:'写站名',nextStep:'想三个站名'};
    if(offers.length===2) return {action:'progress',id:offer.candidates[0].id,kind:'fragment',
      body:'旧邮局、薄雾巷、末班桥。',nextStep:'补一段描述',trait:{kind:'habit',text:'我习惯用站名写故事'}};
    return {action:'review',body:'以前只在计划，现在已留下三个站名。'};
  }});
  for(const key of ['growth','reflection']) f.a[key]({enabled:true,revision:f.a.status().revision});
  f.choose('run');
  for(const minutes of [31,1441,1441]) {
    f.advance(minutes);
    await f.worker.tick();
    assert.equal(f.worker.info().reason,'saved');
  }
  assert.ok(offers[1].interests.includes('虚构交通'));
  assert.equal(offers[2].traits[0].kind,'habit');
  assert.equal(offers[2].review.before.action,'propose');
  assert.equal(offers[2].review.after.action,'progress');
  assert.equal(f.start().overview().reviews.length,1);
  assert.doesNotMatch(f.a.selfContext(),/薄雾巷|已留下三个站名/);
});

test('prompt permits only offered capabilities and excludes grants and request identifiers',()=>{
  const offer={attemptId:'private-attempt',grant:'private-access',candidates:[],maxBody:100};
  assert.doesNotMatch(reflectionInput(offer),/private-|progress|review|shareAfterHours|trait/);
  const text=reflectionInput({...offer,traits:[],review:{before:{},after:{}},selfSummaryMax:48,
    candidates:[{id:'example'}],sharing:true});
  for(const key of ['review','trait','selfSummary','shareAfterHours','progress','finish','defer','drop'])
    assert.ok(text.includes(key));
});

test('only completed text accepted, reasoning ignored and tool calls forbidden',async()=>{
  const sessions={get:()=>null,prepare:(id,{meta})=>{
    let message;
    return {id,header:meta,append:(name,m)=>{if(name==='user/message')message=m;},deriveMessages:()=>[message]};
  }};
  const run=chunks=>requestReflection({sessions,llm:{async *stream(options){
    assert.equal(options.provider,'fixture');
    assert.deepEqual(options.tools,[]);
    assert.equal(options.grant,undefined);
    yield* chunks;
  }}},{provider:'fixture',model:'example',grant:'private'},{candidates:[],maxBody:100},new AbortController().signal);
  const text={type:'text-delta',index:1,text:'{"action":"rest"}'};
  const finish={type:'finish',reason:{kind:'stop'}};
  assert.deepEqual(await run([{type:'reasoning-delta',text:'hidden'},text,
    {type:'block-end',index:1,block:{type:'text',text:text.text}},finish]),{action:'rest'});
  for(const chunks of [[text],[text,text,finish],[{type:'tool-call-delta'},text,finish],
    [text,{...finish,reason:{kind:'max-tokens'}}],[{...text,text:'{"action":"rest","extra":1}'},finish]])
    await assert.rejects(run(chunks));
});

function adapterFixture(t,code='SERVER') {
  const logs=[];
  const f=setup(t,{request:requestReflection,trace:(_,row)=>logs.push(row)});
  f.route.provider='workbuddy';
  f.route.model='deepseek-v4.1-flash';
  f.host.sessions={get:()=>null,prepare:(id,{meta})=>{
    let message;
    return {id,header:meta,append:(key,m)=>{if(key==='user/message')message=m;},deriveMessages:()=>[message]};
  }};
  f.host.llm.stream=async function*(opts){
    assert.equal(opts.provider,'workbuddy');
    assert.equal(opts.model,f.route.model);
    yield {type:'finish',reason:{kind:'error',failure:{code,message:'SECRET-RAW'}}};
  };
  f.choose('run');
  f.advance(31);
  return {...f,logs};
}

test('adapter failure has bounded persisted retry delays and a daily circuit breaker',async t=>{
  const f=adapterFixture(t);
  for(const [i,delay] of [5,15,0].entries()){
    await Promise.all([f.worker.tick(),f.worker.tick()]);
    const s=f.start().status(), h=f.a.overview().history;
    assert.equal(s.count,0);
    assert.equal(s.attempts,i+1);
    assert.equal(h[0].detail,'model-server');
    assert.equal(h[0].technical,true);
    assert.equal(f.logs.at(-1).reason,'model-server');
    assert.doesNotMatch(JSON.stringify([h,f.logs]),/SECRET|workbuddy|deepseek/);
    assert.equal(s.reason,delay?'retry-wait':'retry-limit');
    if(delay){
      assert.equal(s.nextEligibleAt-h[0].startedAt,delay*minute);
      assert.equal(f.worker.info().nextCheckAt,s.nextEligibleAt);
      f.advance(delay-1);
      await f.worker.tick();
      assert.equal(f.a.status().attempts,i+1);
      f.advance(1);
    }
  }
  f.advance(300);
  await f.worker.tick();
  assert.equal(f.a.status().attempts,3);
  f.advance(24*60-320);
  assert.equal(f.start().status().eligible,true);
});

test('unknown adapter code is redacted, successful retry restores ordinary cooldown',async t=>{
  const f=adapterFixture(t,'SECRET-CODE');
  await f.worker.tick();
  assert.equal(f.worker.info().detail,'model-finish');
  assert.doesNotMatch(JSON.stringify([f.logs,f.a.overview()]),/SECRET/);
  f.host.llm.stream=async function*(){
    yield {type:'text-delta',index:0,text:'{"action":"rest"}'};
    yield {type:'finish',reason:{kind:'stop'}};
  };
  f.advance(5);
  await f.worker.tick();
  assert.equal(f.a.status().count,1);
  assert.equal(f.a.status().last,'rest');
  assert.equal(f.a.status().reason,'cooldown');
  f.advance(239);
  assert.equal(f.a.status().eligible,false);
  f.advance(1);
  assert.equal(f.a.status().eligible,true);
});

for(const blocker of ['pause','message','rebind','quiet']) test('retry checks '+blocker,async t=>{
  const f=adapterFixture(t);
  if(blocker==='quiet') f.advance(11*60+26);
  await f.worker.tick();
  if(blocker==='quiet') assert.equal(new Date(f.a.status().retryWindowAt).getHours(),9);
  if(blocker==='pause') f.a.pause({paused:true,revision:f.a.status().revision});
  if(blocker==='message') f.worker.activity(f.session,{type:'user/message'});
  if(blocker==='rebind') f.binding.change('new-chat',1);
  f.advance(5);
  await f.worker.tick();
  assert.equal(f.a.status().attempts,1);
  assert.equal(f.a.status().count,0);
});

test('bridge abort body cannot mark an attempt as free',t=>{
  const f=setup(t);
  const personaId=f.binding.read().personaId;
  const {attemptId}=f.a.claim({personaId,requestId:'fixture-request'});
  f.a.abort({personaId,attemptId,technical:true,detail:'model-server',reasonCode:'unavailable'});
  assert.equal(f.a.status().count,1);
  assert.equal(f.a.status().reason,'cooldown');
});

test('session setup, stream and bad decision are distinguished',async t=>{
  for(const [detail,count] of [['session-prepare',0],['model-stream',0],['bad_output',1]]){
    const f=adapterFixture(t);
    if(detail==='session-prepare') f.host.sessions.prepare=()=>{throw Error('SECRET')};
    else f.host.llm.stream=async function*(){
      if(detail==='model-stream') throw Error('SECRET');
      yield {type:'finish',reason:{kind:'stop'}};
    };
    await f.worker.tick();
    assert.equal(f.a.status().count,count);
    assert.equal(f.logs.at(-1).reason,detail);
  }
});

test('prepareStep accompanies only construction failures in the worker trace',async t=>{
  const logs=[];
  const f=setup(t,{request:requestReflection,trace:(_,row)=>logs.push(row)});
  f.host.sessions={get:()=>null,prepare:()=>{throw Error('SECRET-PREPARE')}};
  f.choose('run');
  f.advance(31);
  await f.worker.tick();
  assert.equal(logs.at(-1).reason,'session-prepare');
  assert.equal(logs.at(-1).prepareStep,'legacy');
  assert.equal(f.a.overview().history[0].detail,'session-prepare');
  assert.equal('prepareStep' in f.a.overview().history[0],false);
  assert.doesNotMatch(JSON.stringify(logs),/SECRET-PREPARE/);
  f.advance(5);
  f.host.sessions.prepare=(id,{meta})=>{
    let message;
    return {id,header:meta,append:(key,value)=>{if(key==='user/message')message=value;},
      deriveMessages:()=>[message]};
  };
  f.host.llm.stream=async function*(){throw Error('SECRET-MODEL')};
  await f.worker.tick();
  assert.equal(logs.at(-1).reason,'model-stream');
  assert.equal('prepareStep' in logs.at(-1),false);
});

function waitTurn(t,config={}) {
  const f=setup(t,{config});
  f.choose('run');
  f.agent.status='running';
  let step=0;
  const activity=(type,data={})=>f.worker.activity(f.session,{type,data:{turn:1,step,...data}});
  activity('turn/start');
  const call=(name='wait_for_messages',args={},parallel=false)=>{
    const id='call-'+(++step);
    const block={type:'tool-call',name:'mcp__snowluma__qq_'+name,id};
    activity('assistant/message',{message:{content:parallel?[block,block]:[block]}});
    activity('tool/call',{name:block.name,callId:id,arguments:JSON.stringify({key:'private:123',...args})});
  };
  const result=(override={},fields={})=>activity('tool/result',{message:{toolCallId:'call-'+step,isError:false,
    content:[{type:'text',text:JSON.stringify({ok:true,key:'private:123',unreadCount:0,arrived:false,
      timeout:true,purpose:'messages',newMessages:[],waitedMs:5*minute,...override})}],...fields}});
  const finish=(kind='completed')=>{activity('turn/end',{reason:{kind}});f.agent.status='idle';};
  const notify=(name,busy)=>f.worker.qqActivity({grant:f.binding.read().grant,activity:name,busy,at:f.advance(0)});
  return {...f,activity,call,result,finish,notify};
}

test('passive waits count only after a completed turn and a clean QQ close',async t=>{
  const f=waitTurn(t);
  f.call();
  f.advance(5);
  f.notify('heartbeat',true);
  await f.worker.tick();
  assert.equal(f.worker.info().detail,'qq-wait');
  assert.equal(f.a.status().attempts,0);
  f.result();
  f.call('mark_read');
  f.result({markedCount:0});
  f.finish();
  f.notify('heartbeat',false);
  f.advance(24);
  await f.worker.tick();
  assert.equal(f.calls(),0);
  f.advance(1);
  await f.worker.tick();
  assert.equal(f.worker.info().idleMinutes,30);
  assert.equal(f.calls(),1);
});

test('multiple waits use measured time, never run during a turn or override QQ busy',async t=>{
  const f=waitTurn(t,{idleMinutes:6,checkMinutes:1});
  for(let i=0;i<2;i++){
    f.call();
    f.advance(3);
    await f.worker.tick();
    f.result();
  }
  assert.equal(f.calls(),0);
  f.notify('heartbeat',true);
  f.finish();
  await f.worker.tick();
  assert.equal(f.worker.info().detail,'qq-busy');
  assert.equal(f.worker.info().idleMinutes,6);
  f.notify('heartbeat',false);
  f.advance(1);
  await f.worker.tick();
  assert.equal(f.calls(),1);
});

for(const cause of ['reply','group','new-message','unread','error','mismatch','parallel','other-tool',
  'inbox','incoming','cancelled','user','marked','malformed','reset']){
  test('no wait credit for '+cause,async t=>{
    const f=waitTurn(t);
    f.call('wait_for_messages',cause==='reply'?{purpose:'reply'}:cause==='group'?{key:'group:123'}:{},cause==='parallel');
    f.advance(5);
    if(cause==='incoming') f.notify('incoming',true);
    if(cause==='inbox') f.activity('agent/inbox/spliced');
    if(cause==='user') f.activity('user/message');
    if(cause==='reset') f.worker.reset();
    f.result(cause==='new-message'?{arrived:true}:cause==='unread'?{unreadCount:1}:{},
      cause==='error'?{isError:true}:cause==='mismatch'?{toolCallId:'other'}:cause==='malformed'?{content:[]}:{} );
    if(cause==='other-tool') f.call('send_message');
    if(cause==='marked'){f.call('set_wake_config');f.result({markedCount:1});}
    f.finish(cause==='cancelled'?'aborted':'completed');
    f.advance(25);
    await f.worker.tick();
    assert.equal(f.worker.info().idleMinutes,25);
    assert.equal(f.calls(),0);
  });
}
