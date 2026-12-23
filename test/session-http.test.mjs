import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
// 离线测试绝不继承实例的数据目录或管理凭据。
for (const key of Object.keys(process.env)) if (/^DFY_/i.test(key)) delete process.env[key];
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import {pathToFileURL} from 'node:url';
import {apply,createMemoryFacade,resolvePaths} from '../index.js';
import {createBinding} from '../lib/session-binding.js';
import {handleApi} from '../lib/webapi.mjs';
import {exportDaily,retainArchivedPrefix} from '../lib/daily-archive.js';

function temp(t) {
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'dfy-bridge-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  return dir;
}
test('archive preserves earlier session after replacement and repeated rolls',t=>{
  const dataRoot=temp(t), now=Date.now();
  const first={ts:now-3000,text:'first\nline',session:'one',who:'me'};
  const second={ts:now,text:'second',session:'two',who:'her'};
  const at=new Date(2026,0,1,12).getTime();
  first.ts=at-2000;second.ts=at;
  exportDaily({dataRoot,events:[first],now:at});
  for(let i=0;i<2;i++){
    const events=retainArchivedPrefix(dataRoot,[second],at);
    assert.deepEqual(events.map(e=>e.text),[first.text,second.text]);
    exportDaily({dataRoot,events,now:at});
  }
});
test('bridge loader limits the grant to injection and maintenance', {skip:!process.env.TEST_QQ_BRIDGE},async t=>{
  const dir=temp(t);
  const {loadBridgePlugins}=await import(pathToFileURL(path.join(process.env.TEST_QQ_BRIDGE,'bridge-plugins/_host/loader.mjs')));
  for(const id of ['memory-injection','memory-maintenance','unrelated']){
    fs.mkdirSync(path.join(dir,id));
    fs.writeFileSync(path.join(dir,id,'plugin.mjs'),`export default {
      id:'${id}',hooks:['inject','tick'],apply(api){
        const visible=p=>api.id+'-'+Boolean(p.memory?.grant);
        api.on('inject',visible);
        api.on('tick',visible);
      }
    }`);
  }
  const plugins=await loadBridgePlugins({dir});
  const payload={memory:{grant:'fixture'}};
  const expected=['memory-injection-true','memory-maintenance-true','unrelated-false'];
  assert.deepEqual(plugins.injectLines(payload).sort(),expected);
  assert.deepEqual((await plugins.dispatch('tick',payload)).map(x=>x.value).sort(),expected);
  assert.equal(payload.memory.grant,'fixture');
});
test('R5c gates both spontaneous paths without disturbing alarms or promises', {skip:!process.env.TEST_QQ_BRIDGE},async t=>{
  const {bridgeHarness}=await import(pathToFileURL(path.join(process.env.TEST_QQ_BRIDGE,'scripts/audit-bridge-harness.mjs')));
  const hour=3600000, noon=new Date(2026,3,1,12).getTime();
  let now=noon;
  class Clock extends Date { static now(){return now;} }
  async function setup(mode='topics'){
    const h=await bridgeHarness({globals:{Date:Clock}});
    t.after(()=>h.close());
    h.setMode('reserved2');
    const key='private:123', id=await h.ensureSession(key);
    createBinding({bindingFile:path.join(h.temp,'state/dfy-private/binding.json')}).change(id,0);
    const st=h.getSocialV2State(key),policy={mode};
    const services={'memory.contact':async()=>policy};
    h.api.resolveBase=()=>'http://127.0.0.1:1234';
    h.setBridgePlugins({services:n=>services[n],injectLines:()=>[],dispatch:async()=>[]});
    return {h,key,st,policy,services,wake:(r='proactiveCheck')=>h.sendWakePromptV2(key,r)};
  }
  const {h,key,st,policy,wake}=await setup();
  st.lastIncomingAt=noon-5*hour;
  st.pendingThoughts=[{text:'expired',expiresAt:noon}];
  await wake();
  st.pendingThoughts.push({text:'valid'});
  st.wakeConfig.infinite=false;
  st.wakeConfig.sleepUntil=new Date(noon+hour).toISOString();
  await wake('plugin:proactive');
  assert.ok(st.wakeConfig.sleepUntil);
  st.wakeConfig.sleepUntil=null;
  policy.rest='strain';
  await wake();
  policy.rest=null;
  now=noon+10*hour;
  await wake();
  now=noon;
  st.unread.push({seq:1});
  await wake();
  st.unread=[];
  st.lastIncomingAt=noon-hour/2+1;
  await wake();
  assert.equal(st.wakeTimes.length,0);
  assert.equal(h.calls.prompts.length,0);
  st.lastIncomingAt--;
  await wake('plugin:proactive');
  assert.match(h.calls.prompts[0].content[0].text,/待说的念头/);
  assert.equal(st.lastProactiveSentAt,0);
  h.recordSentMessagesV2(key,['fixture']);
  assert.equal(st.lastProactiveSentAt,noon);
  const b=await setup('natural');
  b.st.lastIncomingAt=noon-4*hour;
  b.st.lastProactiveSentAt=noon-hour;
  b.st.lastProactiveRevision=1;
  await b.wake();
  assert.equal(b.h.calls.prompts.length,0);
  b.st.lastProactiveSentAt=noon-5*hour;
  await b.wake();
  assert.match(b.h.calls.prompts[0].content[0].text,/真想问候/);
  const c=await setup();
  c.services['memory.contact']=async()=>{throw Error('offline');};
  await c.wake();
  assert.equal(c.h.calls.prompts.length,0);
  await c.wake('plugin:promise:fixture');
  assert.equal(c.h.calls.prompts.length,1);
  const d=await setup();
  d.policy.shareReady=true;
  d.services['memory.prepare']=async({memory})=>{
    memory.offerShare('a'.repeat(36));
    d.st.lastIncomingAt=noon;
  };
  await d.wake();
  assert.equal(d.h.calls.prompts.length,0);
  assert.equal(d.st.wakeTimes.length,0);
  const e=await setup();
  e.policy.shareReady=true;
  await e.wake();
  assert.equal(e.h.calls.prompts.length,0);
  assert.equal(e.st.wakeTimes.length,0);
});

for(const mode of ['off','topics','ordinary']) test(mode==='ordinary'?'R5d ordinary private wake receives only the self summary':'R5b owner proactive wake carries a one-time ticket, no entry or title, contact '+mode, {skip:!process.env.TEST_QQ_BRIDGE},async t=>{
  const load=rel=>import(pathToFileURL(path.join(process.env.TEST_QQ_BRIDGE,rel)));
  const {bridgeHarness}=await load('scripts/audit-bridge-harness.mjs');
  const h=await bridgeHarness({globals:{Date:class extends Date { static now(){return new Date(2026,3,1,12).getTime();} }}});
  t.after(()=>h.close());
  h.setMode('reserved2');
  const key='private:123', id=await h.ensureSession(key);
  const cfg={dataRoot:path.join(h.temp,'test-memory'),bindingFile:path.join(h.temp,'state/dfy-private/binding.json')};
  const binding=createBinding(cfg);
  binding.change(id,0);
  const paths=resolvePaths(cfg);
  let day=1;
  const clock=()=>new Date(2026,1,day,12).getTime();
  const f=createMemoryFacade(paths,{binding,clock});
  f.autonomy.sharing({revision:0,enabled:true});
  if(mode==='ordinary'){
    f.autonomy.growth({revision:f.autonomy.status().revision,enabled:true});
    const {intentionId}=f.autonomy.chat({action:'spark',title:'虚构的隐秘标题'});
    for(day of [1,4,8]){
      const {attemptId,revision}=f.autonomy.claim({personaId:'default',requestId:'trait-'+day});
      f.autonomy.commit({personaId:'default',attemptId,revision,decision:{
        action:'progress',id:intentionId,kind:'fragment',body:'私人段落'+day,nextStep:'续写',
        trait:day===1?{kind:'habit',text:'我常在动笔前画图'}:{kind:'habit',action:'confirm'}}});
    }
    day++;
  }
  const idea=f.autonomy.chat({action:'spark',title:'虚构的隐秘标题'});
  const {attemptId,revision}=f.autonomy.claim({personaId:'default',requestId:'share-test'});
  f.autonomy.commit({personaId:'default',attemptId,revision,decision:{
    action:'finish',id:idea.intentionId,kind:'fragment',body:'虚构卡片正文',selfSummary:'试着写了短篇开头',
    ...(mode==='ordinary'?{}:{visibility:'recallable',shareAfterHours:0})}});
  const server=http.createServer((req,res)=>handleApi(req,res,new URL(req.url,'http://127.0.0.1'),f,paths,{binding}));
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  t.after(()=>server.close());
  h.api.resolveBase=()=>'http://127.0.0.1:'+server.address().port;
  const {default:plugin}=await load('bridge-plugins/memory-injection/plugin.mjs');
  const services={},hooks={};
  plugin.apply({config:{...plugin.config,parts:'all'},log(){},provide:(k,v)=>services[k]=v,on:(k,v)=>hooks[k]=v});
  h.setBridgePlugins({services:n=>services[n],injectLines:args=>[hooks.inject(args)].filter(Boolean)});
  const memory={sessionId:id,revision:1,grant:binding.read().grant};
  const normal=await services['memory.prepare']({memory,dshBase:h.api.resolveBase()});
  if(mode!=='ordinary') f.autonomy.contact({mode,revision:f.autonomy.status().revision});
  assert.equal(typeof normal,'function');
  assert.doesNotMatch(hooks.inject({memory,wakeNumber:2})||'',/虚构卡片正文|虚构的隐秘标题|ticket/);
  await h.sendWakePromptV2(key,mode==='ordinary'?'private':'proactiveCheck');
  const text=h.calls.prompts[0].content[0].text;
  assert.equal(text.includes('【主动联系】'),mode==='topics');
  assert.equal(text.split('试着写了短篇开头').length,2);
  assert.doesNotMatch(text,/虚构卡片正文|虚构的隐秘标题/);
  const ticket=text.match(/ticket="([a-f0-9-]{36})"/)?.[1];
  if(mode==='ordinary'){
    assert.match(text,/习惯·我常在动笔前画图/);
    assert.doesNotMatch(text,/私人段落/);
    assert.equal(ticket,undefined);
    assert.equal(f.autonomy.chat({action:'recall',query:'卡片'}),null);
    return;
  }
  assert.ok(ticket);
  const opened=f.autonomy.chat({action:'consider',ticket});
  assert.equal(opened.excerpt,'虚构卡片正文');
  assert.equal(f.autonomy.chat({action:'dismiss',entryId:opened.entryId}).state,'dismiss');
  assert.equal(f.autonomy.shareTicket(),null);
});

test('R8 isolated review reaches ordinary chat only through an optional summary', {skip:!process.env.TEST_QQ_BRIDGE},async t=>{
  const dir=temp(t),cfg={dataRoot:path.join(dir,'data'),bindingFile:path.join(dir,'binding.json')};
  const binding=createBinding(cfg);
  binding.change('review-fixture',0);
  const paths=resolvePaths(cfg);
  let day=1;
  const clock=()=>new Date(2026,2,day,12).getTime();
  const f=createMemoryFacade(paths,{binding,clock}),s=f.autonomy;
  s.reflection({enabled:true,revision:0});
  const {intentionId:id}=s.chat({action:'spark',title:'秘密故事'});
  for(day of [1,3]){
    const {attemptId,revision}=s.claim({personaId:'default',requestId:'story-'+day});
    s.commit({personaId:'default',attemptId,revision,decision:{id,action:day===1?'progress':'finish',
      ...(day===1?{nextStep:'写结尾'}:{}),kind:'fragment',body:'秘密手记'+day}});
  }
  day++;
  const server=http.createServer((req,res)=>handleApi(req,res,new URL(req.url,'http://127.0.0.1'),f,paths,{binding}));
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  t.after(()=>server.close());
  const base='http://127.0.0.1:'+server.address().port;
  const memory={sessionId:'review-fixture',grant:binding.read().grant,revision:1};
  const plugin=async name=>(await import(pathToFileURL(path.join(process.env.TEST_QQ_BRIDGE,'bridge-plugins',name,'plugin.mjs')))).default;
  const services={},hooks={};
  for(const name of ['autonomy','memory-injection']){
    const p=await plugin(name);
    p.apply({config:{...p.config,enabled:true,mode:'run',roleName:'test',parts:'all'},log(){},
      provide:(k,v)=>services[k]=v,on:(k,v)=>hooks[k]=v});
  }
  const snapshot=()=>({base,memory,role:'test',core:'fixture',free:true,personaId:'default',
    time:clock(),idleMs:3600000,signature:'fixture',seq:0});
  let material;
  await services['autonomy.check']({snapshot,run:async input=>{
    material=input.review;
    return {action:'review',body:'私密反思内容',selfSummary:'我发现写完比反复修改更有用'};
  }});
  assert.equal(material.before.excerpt,'秘密手记1');
  assert.equal(material.after.excerpt,'秘密手记3');
  assert.equal(s.overview().reviews.length,1);
  await services['memory.prepare']({memory,dshBase:base});
  const text=hooks.inject({memory,wakeNumber:2});
  assert.match(text,/我发现写完/);
  assert.doesNotMatch(text,/秘密手记|私密反思内容|秘密故事/);
  s.reflection({enabled:false,revision:s.status().revision});
  await services['memory.prepare']({memory,dshBase:base});
  assert.doesNotMatch(hooks.inject({memory,wakeNumber:2})||'',/我发现写完/);
});

test('protected admin binding, prompt authorization and live revocation',async t=>{
  const dir=temp(t);
  const config={dataRoot:path.join(dir,'data'),bindingFile:path.join(dir,'binding.json'),bridgeConfig:path.join(dir,'fake.json')};
  fs.writeFileSync(config.bridgeConfig,JSON.stringify({role:{},memory:{injectMode:'every-turn',dir:path.join(dir,'data','memory')}}));
  const b=createBinding(config);
  process.env.DFY_SETTINGS_TOKEN='test-token';
  const server=http.createServer();
  apply({webServer:{register:({handler})=>server.on('request',handler)}},config);
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  t.after(()=>server.close());
  const base='http://127.0.0.1:'+server.address().port;
  const call=(p,headers={},body)=>fetch(base+'/api/dfy-memory/'+p,{headers:{...headers,'content-type':'application/json'},method:body?'POST':'GET',body:body&&JSON.stringify(body)});
  const admin={'x-dfy-settings':'test-token'};
  assert.equal((await call('binding',{}, {chatSessionId:'office-X',revision:0})).status,403);
  assert.equal((await call('state')).status,403);
  const result=await call('binding',admin,{chatSessionId:'chat-A',revision:0});
  assert.equal(result.status,200);
  assert.equal((await result.json()).grant,undefined);
  const memory={sessionId:'chat-A',grant:b.read().grant,revision:1};
  const headers={'x-dfy-session':memory.sessionId,'x-dfy-grant':memory.grant,'x-dfy-revision':'1'};
  assert.equal((await call('prompt-block',{'x-dfy-session':'chat-A'})).status,403);
  assert.equal((await call('prompt-block',headers)).status,200);
  const plan=await (await call('prompt-block?parts=all&plan=1',headers)).json();
  assert.equal(plan.ok,true,JSON.stringify(plan));
  assert.ok(plan.small.length);
  assert.equal(plan.mode,'every-turn');
  assert.equal(plan.snapshot.manualMoodCount,0);
  assert.equal((await call('binding',headers)).status,403);
  assert.equal((await call('maintain',{},{})).status,403);
  const prefs={enabled:true,revision:0};
  assert.equal((await call('autonomy/guidance',headers,prefs)).status,403);
  assert.equal((await call('autonomy/guidance',admin,prefs)).status,200);
  assert.equal((await call('autonomy/guidance',admin,prefs)).status,409);
  const settings=await (await call('autonomy/status',admin)).json();
  assert.equal(settings.guidance,true);
  assert.match(settings.preview.text,/休息/);
  assert.equal((await (await call('autonomy/status',headers)).json()).preview,undefined);
  const sharePrefs={enabled:true,revision:settings.revision};
  assert.equal((await call('autonomy/sharing',headers,sharePrefs)).status,403);
  assert.equal((await call('autonomy/sharing',admin,sharePrefs)).status,200);
  assert.equal((await (await call('autonomy/status',headers)).json()).shares,undefined);
  const prefsC={mode:'natural',revision:(await (await call('autonomy/status',admin)).json()).revision};
  assert.equal((await call('autonomy/contact',headers,prefsC)).status,403);
  assert.equal((await call('autonomy/continuity',headers,{enabled:false,revision:prefsC.revision})).status,403);
  assert.equal((await call('autonomy/contact',admin,prefsC)).status,200);
  const prefsG={enabled:true,revision:(await (await call('autonomy/status',admin)).json()).revision};
  assert.equal((await call('autonomy/growth',headers,prefsG)).status,403);
  assert.equal((await call('autonomy/reflection',headers,prefsG)).status,403);
  assert.equal((await call('autonomy/forgetReview',headers,{id:'fixture',revision:prefsG.revision})).status,403);
  assert.equal((await (await call('autonomy/status',headers)).json()).reviews,undefined);
  assert.equal((await call('autonomy/forgetTrait',headers,{kind:'habit',revision:prefsG.revision})).status,403);
  assert.equal((await call('autonomy/growth',admin,prefsG)).status,200);
  assert.equal((await (await call('autonomy/status',headers)).json()).traits,undefined);
  const policy=await (await call('autonomy/status?contact=1',headers)).json();
  assert.equal(policy.contact.mode,'natural');
  assert.deepEqual(Object.keys(policy.contact).sort(),['mode','rest','shareReady']);
  if(process.env.TEST_QQ_BRIDGE){
    const {createRuntimeLog}=await import(pathToFileURL(path.join(process.env.TEST_QQ_BRIDGE,'bridge-plugins/_host/runtime-log.mjs')));
    const bridgeLogDir=path.join(dir,'state','logs');
    const trace=createRuntimeLog(bridgeLogDir,'bridge');
    const plugin=(await import(pathToFileURL(path.join(process.env.TEST_QQ_BRIDGE,'bridge-plugins/memory-injection/plugin.mjs')))).default;
    const handlers={},hooks={};
    const wakeTrace='c41b2a56-260d-441f-8498-1b0152af802a';
    plugin.apply({trace,provide:(k,v)=>hooks[k]=v,config:{...plugin.config,parts:'all'},on:(k,fn)=>handlers[k]=fn,log:()=>{}});
    await hooks['memory.prepare']({memory:{...memory,traceId:wakeTrace},dshBase:base});
    assert.ok(handlers.inject({memory})?.length);
    assert.equal(handlers.inject({}),null);
    assert.equal(handlers.inject({memory:{...memory,grant:'other'}}),null);
    handlers['session:lifecycle']();
    assert.equal(handlers.inject({memory}),null);
    const autonomy=(await import(pathToFileURL(path.join(process.env.TEST_QQ_BRIDGE,'bridge-plugins/autonomy/plugin.mjs')))).default;
    const services={};
    autonomy.apply({trace,config:{...autonomy.config,enabled:true,mode:'run',roleName:'test'},
      provide:(k,fn)=>services[k]=fn,log:()=>{}});
    const snapshot=()=>({base,memory,role:'test',core:'fixture',free:true,personaId:'default',
      time:new Date(2026,0,1,10).getTime(),idleMs:3600000,signature:'test',seq:0});
    await services['autonomy.check']({snapshot,run:async input=>{
      assert.match(input.feelings,/【独处建议】/);
      assert.equal(input.sharing,true);
      assert.equal(input.selfSummaryMax,48);
      assert.equal(input.traits,undefined);
      return {action:'propose',interest:'插画',title:'猫',purpose:'练习线条',nextStep:'画耳朵'};
    }});
    const status=await (await call('autonomy/status',headers)).json();
    assert.equal(status.reason,'cooldown');
    assert.match(fs.readFileSync(path.join(config.dataRoot,'state','autonomy.json'),'utf8'),/画耳朵/);
    const logs=file=>{
      const raw=fs.readFileSync(file,'utf8');
      for(const secret of ['chat-A',memory.grant,'test-token','画耳朵','练习线条']) assert.ok(!raw.includes(secret));
      return raw.trim().split('\n').map(line=>JSON.parse(line));
    };
    const m=logs(path.join(config.dataRoot,'state','logs','memory.jsonl'));
    const bRows=logs(path.join(bridgeLogDir,'bridge.jsonl'));
    assert.ok(bRows.some(e=>e.event==='injection' && e.traceId===wakeTrace && e.variant==='small'));
    assert.ok(m.some(e=>e.route==='prompt-block' && e.traceId===wakeTrace));
    const requests=bRows.filter(e=>e.event==='http');
    assert.deepEqual(requests.map(e=>e.route),['prompt-block','autonomy/status','autonomy/claim','autonomy/commit']);
    for(const row of requests) assert.ok(m.some(e=>e.traceId===row.traceId && e.route===row.route && e.status===200));
    assert.ok(m.some(e=>e.action==='propose' && e.traceId===requests[1].traceId));
    assert.ok(m.some(e=>e.status===403 && e.result==='denied'));
    assert.equal((await call('logs',headers)).status,403);
    const view=await (await call('logs',admin)).json();
    assert.deepEqual([view.memory,view.bridge],['ok','ok']);
    assert.deepEqual([...new Set(view.rows.filter(r=>r.traceId===requests[0].traceId).map(r=>r.component))].sort(),['bridge','memory']);
  }
  b.change(null,1);
  assert.equal((await call('prompt-block',headers)).status,403);
});

test('legacy session ID, cadence plan, multi mood, and revocation of a full block',async t=>{
  const dir=temp(t);
  const config={dataRoot:path.join(dir,'data'),bindingFile:path.join(dir,'binding.json'),
    bridgeConfig:path.join(dir,'config.json'),emotionMode:'multi'};
  fs.writeFileSync(config.bridgeConfig,JSON.stringify({ownerQQ:'admin',memory:{
    injectMode:'cadence',injectEveryNWakes:4,dir:path.join(config.dataRoot,'memory')}}));
  const b=createBinding(config);
  const id='session-a4ec7e1e-89db-456a-864a-b19f88dcfef3';
  b.change(id,0);
  const f=createMemoryFacade(resolvePaths(config),config);
  f.memory.add({text:'虚构样本里有一座灯塔',tier:'core'});
  f.emotion.setMood({score:8,feelings:[{type:'satisfaction',weight:0.8}]});
  f.emotion.setAffinity({who:'admin',score:9});
  const server=http.createServer();
  apply({webServer:{register:({handler})=>server.on('request',handler)}},config);
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  t.after(()=>server.close());
  const base='http://127.0.0.1:'+server.address().port;
  const headers={'x-dfy-session':id,'x-dfy-grant':b.read().grant,'x-dfy-revision':'1'};
  const fetchPlan=()=>fetch(base+'/api/dfy-memory/prompt-block?parts=all&plan=1',{headers});
  const plan=await (await fetchPlan()).json();
  assert.deepEqual([plan.mode,plan.every,plan.phase],['cadence',4,2]);
  assert.equal(plan.snapshot.feelings[0].type,'satisfaction');
  assert.match(plan.full,/dfy_intention/);
  assert.doesNotMatch(plan.priority,/dfy_intention/);
  f.autonomy.chat({action:'spark',title:'不应自动注入的私人灵感'});
  const life=await (await fetchPlan()).json();
  assert.doesNotMatch(JSON.stringify(life),/不应自动注入/);
  assert.match(life.selfContext,/未完成 1 件/);
  assert.equal(plan.stateMetrics.affinity,9);
  assert.equal(plan.stateMetrics.feelings[0].type,'satisfaction');
  assert.equal(plan.selection.full.core,1);
  assert.match(plan.selection.full.refs[0],/^cb-[a-f0-9]{12}$/);
  assert.doesNotMatch(JSON.stringify(plan.selection),/灯塔/);
  assert.match(plan.priority,/自然收住/);
  assert.doesNotMatch(plan.priority,/灯塔/);
  const moodOnly=await (await fetch(base+'/api/dfy-memory/prompt-block?parts=mood&plan=1',{headers})).json();
  assert.doesNotMatch(moodOnly.full,/灯塔/);
  assert.equal(moodOnly.memoryVersion,'');
  assert.equal(moodOnly.selfContext,'');
  assert.equal((await (await fetchPlan()).json()).memoryVersion,plan.memoryVersion);
  f.memory.add({text:'另一座山上的风车',tier:'important'});
  const changed=await (await fetchPlan()).json();
  assert.notEqual(changed.memoryVersion,plan.memoryVersion);
  assert.match(changed.full,/风车/);
  for(const block of [plan.small,plan.full]){
    assert.match(block,/灯塔/);
    assert.match(block,/自然收住/);
    assert.match(block,/共同经历/);
  }
  b.change('chat-B',1);
  assert.equal((await fetchPlan()).status,403);
});
