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
  if(process.env.TEST_QQ_BRIDGE){
    const {createRuntimeLog}=await import(pathToFileURL(path.join(process.env.TEST_QQ_BRIDGE,'bridge-plugins/_host/runtime-log.mjs')));
    const bridgeLogDir=path.join(dir,'state','logs');
    const trace=createRuntimeLog(bridgeLogDir,'bridge');
    const plugin=(await import(pathToFileURL(path.join(process.env.TEST_QQ_BRIDGE,'bridge-plugins/memory-injection/plugin.mjs')))).default;
    const handlers={};
    plugin.apply({trace,config:{...plugin.config,parts:'all'},on:(k,fn)=>handlers[k]=fn,log:()=>{}});
    await handlers.tick({memory,dshBase:base});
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
    await services['autonomy.check']({snapshot,run:async()=>({
      action:'propose',interest:'插画',title:'猫',purpose:'练习线条',nextStep:'画耳朵'})});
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
  assert.match(plan.priority,/自然收住/);
  assert.doesNotMatch(plan.priority,/灯塔/);
  const moodOnly=await (await fetch(base+'/api/dfy-memory/prompt-block?parts=mood&plan=1',{headers})).json();
  assert.doesNotMatch(moodOnly.full,/灯塔/);
  assert.equal(moodOnly.memoryVersion,'');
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
