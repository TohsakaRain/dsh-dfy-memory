import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import http from 'node:http';
import {pathToFileURL} from 'node:url';
import {resolvePaths,createMemoryFacade} from '../index.js';
import {handleApi} from '../lib/webapi.mjs';
import {createBinding} from '../lib/session-binding.js';
import {archiveLogDir} from '../lib/daily-archive.js';

for(const k of Object.keys(process.env)) if(/^DFY_/i.test(k)) delete process.env[k];
const key='private:123', paired={skip:!process.env.TEST_QQ_BRIDGE};
async function fixture(t,withBridge=false) {
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'dfy-link-'));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  let h,id='fixture';
  const clock=()=>new Date(2026,1,1,12).getTime();
  if(withBridge) {
    const {bridgeHarness}=await import(pathToFileURL(path.join(process.env.TEST_QQ_BRIDGE,'scripts/audit-bridge-harness.mjs')));
    h=await bridgeHarness({config:{plugins:{'memory-link':{enabled:true}}},globals:{Date:class extends Date {static now(){return clock();}}}});
    t.after(()=>h.close());
    h.setMode('reserved2');
    id=await h.ensureSession(key);
    h.getSocialV2State(key);
    h.setBridgePlugins({services:()=>undefined,injectLines:()=>[],dispatch:async()=>[]});
  }
  const config={dataRoot:root,bindingFile:path.join(h?.temp??root,'state/dfy-private/binding.json')};
  const binding=createBinding(config),paths=resolvePaths(config);
  binding.change(id,0);
  const memory={sessionId:id,revision:1,grant:binding.read().grant};
  const f=createMemoryFacade(paths,{binding,clock});
  const events=[],hub={binding,solitude:()=>({qqActivity:e=>events.push(e)})};
  const server=http.createServer((req,res)=>handleApi(req,res,new URL(req.url,'http://127.0.0.1'),f,paths,hub));
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  t.after(()=>server.close());
  const base='http://127.0.0.1:'+server.address().port;
  const post=(data,extra)=>fetch(base+'/api/dfy-memory/qq',{method:'POST',headers:{
    'content-type':'application/json','x-dfy-session':id,'x-dfy-revision':'1','x-dfy-grant':memory.grant,...extra},
    body:JSON.stringify({version:1,...data})});
  if(h) {
    h.api.resolveBase=()=>base;
    h.api.doFetch=fetch;
  }
  const promise=()=>f.promises.add({text:'虚构的到期提醒',dueInMinutes:0.1}).item;
  return {h,f,hub,post,memory,promise,binding,events,paths};
}

test('QQ endpoint requires live binding, returns only dates and opaque references, rejects stale deliveries',async t=>{
  const {f,hub,post,promise,binding,events,paths}=await fixture(t);
  const sync={action:'sync',activity:'heartbeat',busy:false,at:Date.now(),summaries:true};
  assert.equal((await post(sync,{'x-dfy-grant':'wrong'})).status,403);
  assert.equal((await post({...sync,at:1})).status,400);
  assert.equal((await post({...sync,version:2})).status,400);
  assert.equal(events.length,0);
  const dir=archiveLogDir(paths.dataRoot);
  fs.mkdirSync(dir,{recursive:true});
  for(const day of ['2025-02-01','2025-02-02']) fs.writeFileSync(path.join(dir,day+'.md'),'虚构原文');
  f.window.summarize('2025-02-01','虚构摘要');
  const item=promise();
  const data=await (await post(sync)).json();
  assert.deepEqual(data.days,['2025-02-02']);
  assert.equal(data.manualMoodCount,0);
  assert.doesNotMatch(JSON.stringify(data),/虚构|grant|sessionId/);
  const prior=await (await post({...sync,notified:{[item.id]:Date.now()}})).json();
  assert.equal(prior.due,null);
  assert.ok(f.promises.due());
  const ref=data.due.ref;
  assert.match(ref,/^[a-f0-9]{32}$/);
  hub.readOnly=true;
  assert.equal((await post({action:'accepted',ref})).status,403);
  hub.readOnly=false;
  f.promises.drop(item.id);
  assert.equal((await post({action:'reminder',ref})).status,409);
  binding.change('another',1);
  assert.equal((await post(sync)).status,403);
});

test('linked activities are owner-only and omit message, sender and account details',paired,async t=>{
  const {h,events}=await fixture(t,true);
  const bodies=[],requests=[];
  h.api.doFetch=(url,init)=>{
    bodies.push(JSON.parse(init.body));
    const response=fetch(url,init);
    requests.push(response);
    return response;
  };
  const add=target=>h.appendSocialV2Message(target,'虚构用户','虚构内容','虚构内容',false,true,target===key?'2':'1');
  add('group:456');
  h.recordSentMessagesV2('group:456',['虚构回复']);
  assert.equal(bodies.length,0);
  add(key);
  h.recordSentMessagesV2(key,['虚构回复']);
  h.recordSentMessagesV2(key,[]);
  await Promise.all(requests);
  assert.deepEqual(bodies.map(x=>x.activity),['incoming','sent','failed']);
  assert.equal(events.length,3);
  for(const body of bodies) assert.deepEqual(Object.keys(body).sort(),['action','activity','at','busy','version']);
});

test('linked wake uses contact policy and share offer without old prompt service',paired,async t=>{
  const {h,f}=await fixture(t,true);
  const a=f.autonomy;
  a.sharing({revision:0,enabled:true});
  const {intentionId}=a.chat({action:'spark',title:'虚构私密标题'});
  const {attemptId,revision}=a.claim({personaId:'default',requestId:'share-test'});
  a.commit({personaId:'default',attemptId,revision,decision:{action:'finish',id:intentionId,kind:'fragment',
    body:'虚构私密正文',visibility:'recallable',shareAfterHours:0}});
  a.contact({mode:'topics',revision:a.status().revision});
  const routes=[];
  h.api.doFetch=(url,init)=>{routes.push(JSON.parse(init.body).action);return fetch(url,init);};
  await h.sendWakePromptV2(key,'proactiveCheck');
  assert.deepEqual(routes,['contact','offer']);
  const text=h.calls.prompts[0].content[0].text;
  assert.match(text,/ticket="[a-f0-9-]{36}"/);
  assert.match(text,/主动联系/);
  assert.doesNotMatch(text,/虚构私密/);
});

test('linked tick retries lost acknowledgement without repeating the prompt',paired,async t=>{
  const {h,f,promise,memory}=await fixture(t,true);
  promise();
  let offline=true,accepted=0;
  h.api.doFetch=(url,init)=>{
    if(JSON.parse(init.body).action==='accepted') {
      accepted++;
      if(offline) throw Error('offline');
    }
    return fetch(url,init);
  };
  await h.runPluginTicksOnce();
  for(let i=0;i<100 && !accepted;i++) await new Promise(r=>setTimeout(r,10));
  assert.equal(accepted,1);
  assert.equal(h.calls.prompts.length,1);
  const text=h.calls.prompts[0].content[0].text;
  assert.match(text,/虚构的到期提醒/);
  assert.doesNotMatch(text,/promise:[a-f0-9]{32}/);
  assert.equal((await h.memoryLink.sync(memory,false)).due,null);
  assert.ok(f.promises.due());
  offline=false;
  assert.equal((await h.memoryLink.sync(memory,false)).due,null);
  assert.equal(f.promises.due(),null);
  assert.equal(h.calls.prompts.length,1);
});

test('linked reminder is discarded on revocation and never acknowledged on rejection',paired,async t=>{
  const {h,f,promise,memory,binding}=await fixture(t,true);
  promise();
  const state=await h.memoryLink.sync(memory,false);
  const reason='plugin:'+h.memoryLink.wake(memory,state).value.wake.reason;
  let rejected=0;
  h.api.sessions.prompt=async()=>{rejected++;throw Error('offline');};
  await h.sendWakePromptV2(key,reason).catch(()=>{});
  assert.equal(rejected,1);
  assert.ok(f.promises.due());
  binding.change('replacement',1);
  assert.equal(await h.memoryLink.sync(memory,false),null);
  await assert.rejects(h.memoryLink.reminder(memory,reason));
  assert.ok(f.promises.due());
});

test('missing endpoint leaves regular QQ available and skips linked proactive checks',paired,async t=>{
  const {h,memory}=await fixture(t,true);
  h.api.doFetch=async()=>new Response('',{status:404});
  assert.equal(await h.memoryLink.sync(memory,false),null);
  await h.sendWakePromptV2(key,'proactiveCheck');
  assert.equal(h.calls.prompts.length,0);
  await h.sendWakePromptV2(key,'private');
  assert.equal(h.calls.prompts.length,1);
});
