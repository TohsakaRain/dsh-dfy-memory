import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {Readable} from 'node:stream';
import {createBinding} from '../lib/session-binding.js';
import {bindingOptions,createPluginSettings} from '../lib/plugin-settings.js';

for(const k of Object.keys(process.env))if(/^DFY_/i.test(k))delete process.env[k];
const {apply}=await import('../index.js');

function fixture(t){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'dfy-m3-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const dataRoot=path.join(dir,'data'),stateDir=path.join(dataRoot,'state');
  const profile=path.join(dir,'profile'),bridgeConfig=path.join(dir,'qq-bridge','config.json');
  const file=path.join(stateDir,'memory-settings.json');
  const legacy={ownerQQ:'legacy-owner',secret:'fixture-secret',memory:{injectEveryNWakes:9,
    fullSpec:{normal:'none'},dir:'fixture-directory'},lifecycle:{lifespanNormalDays:12}};
  function write(){
    fs.mkdirSync(path.dirname(bridgeConfig),{recursive:true});
    fs.writeFileSync(bridgeConfig,JSON.stringify(legacy));
  }
  function boot(config={}){
    let handler;
    const listeners=[];
    apply({get:name=>name==='profileContext'?{dir:profile}:undefined,
      on:(event,fn)=>{if(event==='agent/created')listeners.push(fn)},
      webServer:{register:spec=>{handler=spec.handler}}},
      {dataRoot,runtimeLog:{enabled:false},...config});
    const request=async(route,body,auth)=>{
      const req=Readable.from(body?[Buffer.from(JSON.stringify(body))]:[]);
      Object.assign(req,{method:body?'POST':'GET',url:'/api/dfy-memory/'+(auth?'':'panel/')+route,
        socket:{remoteAddress:'127.0.0.1'},headers:{'content-type':'application/json',...auth}});
      const res={setHeader(){},end(value){this.data=JSON.parse(value)}};
      await handler(req,res,{principal:{kind:'owner'}});
      return {status:res.statusCode,...res.data};
    };
    request.mount=async id=>{
      const tools=[],sections=[];
      const agent={id,session:{id},ctx:{tools:{register:t=>tools.push(t)},systemPrompt:{section:s=>sections.push(s)}}};
      for(const fn of listeners)await fn({agent});
      return {tools,sections,agent};
    };
    return request;
  }
  return {dataRoot,stateDir,bridgeConfig,file,write,boot,profile,legacy};
}

test('standalone ignores sibling bridge and keeps tuning and injection after restart',async t=>{
  const f=fixture(t);f.write();
  const config={bridgeConfig:false,selfInject:{presets:['fixture'],enabled:false}};
  let request=f.boot(config);
  assert.equal((await request('tuning')).source,'default');
  assert.equal((await request('config')).bridgeConfigFound,false);
  assert.equal((await request('tuning',{patch:{injectEveryNWakes:6}})).source,'plugin');
  assert.equal((await request('self-inject',{patch:{enabled:true}})).ok,true);
  request=f.boot(config);
  assert.equal((await request('tuning')).values.injectEveryNWakes,6);
  const {settings}=await request('self-inject');
  assert.equal(settings.enabled,true);
  assert.deepEqual(settings.presets,['fixture']);
});

test('import copies only validated tuning, never credentials, owner or paths',async t=>{
  const f=fixture(t);f.write();
  const req=f.boot();
  const original=fs.readFileSync(f.bridgeConfig,'utf8');
  assert.equal((await req('tuning')).source,'bridge');
  assert.equal(fs.existsSync(f.file),false);
  const imported=await req('tuning',{importLegacy:true});
  assert.equal(imported.source,'plugin');
  assert.equal(imported.values.normalDays,12);
  assert.equal(imported.values.fullSpecNormal,'none');
  assert.equal((await req('tuning',{importLegacy:true})).status,400);
  assert.equal(fs.readFileSync(f.bridgeConfig,'utf8'),original);
  assert.doesNotMatch(fs.readFileSync(f.file,'utf8'),/fixture-secret|legacy-owner|fixture-directory/);
  fs.unlinkSync(f.bridgeConfig);
  assert.equal((await f.boot()('tuning')).values.injectEveryNWakes,9);
});

test('plugin observation blocks only Bridge solitude, does not spend, and can be rolled back',async t=>{
  const f=fixture(t);
  const config={bindingFile:path.join(f.profile,'shared.json'),bridgeConfig:false};
  const b=createBinding(config);
  b.change('fixture-chat',0);
  const auth={'x-dfy-session':'fixture-chat','x-dfy-revision':'1','x-dfy-grant':b.read().grant};
  const req=f.boot(config);
  const status=()=>req('autonomy/status',undefined,auth);
  const mode='observe';
  assert.equal((await req('autonomy/executor',{mode,revision:0},auth)).status,403);
  assert.equal((await req('autonomy/executor',{mode,revision:0})).status,200);
  assert.equal((await status()).eligible,false);
  assert.equal((await req('autonomy/status')).executor.mode,mode);
  assert.equal((await req('autonomy/status?contact=1',undefined,auth)).contact.mode,'off');
  for(const action of ['claim','commit','abort'])
    assert.equal((await req('autonomy/'+action,{},auth)).status,409);
  assert.equal((await status()).attempts,0);
  assert.equal((await req('autonomy/executor',{mode:'bridge',revision:1})).status,200);
  assert.equal((await status()).eligible,true);
});

test('shared binding still authorizes Bridge while live cadence comes from plugin',async t=>{
  const f=fixture(t);f.write();
  const config={bindingFile:path.join(f.profile,'shared.json'),personaId:'fixture'};
  const b=createBinding(config);
  b.change('fixture-chat',0);
  const auth={'x-dfy-session':'fixture-chat','x-dfy-revision':'1','x-dfy-grant':b.read().grant};
  const req=f.boot(config);
  const plan=()=>req('prompt-block?parts=all&plan=1',undefined,auth);
  assert.equal((await plan()).every,9);
  const saved=await req('tuning',{patch:{injectEveryNWakes:5}});
  assert.equal(saved.values.normalDays,12);
  assert.equal((await plan()).every,5);
  assert.equal(saved.values.maintenanceMode,'bridge');
  assert.equal((await req('tuning',{patch:{maintenanceMode:'plugin-qq'}})).ok,true);
  for (const route of ['maintain','window/roll']) {
    assert.equal((await req(route,{},auth)).status,409);
    assert.equal((await req(route,{},{...auth,'x-dfy-grant':'wrong'})).status,403);
  }
  assert.equal((await plan()).every,5);
  await req('tuning',{patch:{maintenanceMode:'bridge'}});
  assert.equal((await req('maintain',{},auth)).status,200);
  assert.equal(JSON.parse(fs.readFileSync(f.bridgeConfig)).memory.injectEveryNWakes,9);
  b.change(null,1);
  assert.equal((await plan()).status,403);
});

test('invalid settings and unsupported fields never overwrite files',t=>{
    const f=fixture(t);
    const s=createPluginSettings(f);
    assert.throws(()=>s.saveTuning({ownerQQ:'bad'}));
    assert.throws(()=>s.saveTuning({injectEveryNWakes:-1}));
    assert.equal(fs.existsSync(f.file),false);
    fs.mkdirSync(f.stateDir,{recursive:true});
    fs.writeFileSync(f.file,'{');
    assert.throws(()=>s.saveTuning({normalDays:7}));
    assert.equal(fs.readFileSync(f.file,'utf8'),'{');
});

test('profile binding is isolated, fail-closed and independent of data location',t=>{
  const f=fixture(t);
  const options=dir=>bindingOptions({get:()=>({dir})},{personaId:'writer'},f);
  const b=createBinding(options(f.profile));
  b.change('fiction',0);
  assert.equal(createBinding(options(f.profile)).read().chatSessionId,'fiction');
  assert.equal(createBinding(options(f.profile+'-other')).read().chatSessionId,null);
  assert.equal(createBinding(options(f.dataRoot)).read().error,'missing-config');
  assert.equal(createBinding(bindingOptions({}, {},f)).read().error,'missing-config');
  assert.equal(createBinding({...options(f.profile),personaId:'other'}).read().error,'invalid-binding');
  f.write();
  assert.equal(createPluginSettings({...f,ownerId:'local'}).owner(),'local');
  assert.equal(createPluginSettings(f).owner(),'legacy-owner');
});
test('profile-only tools and self injection stay restricted to the bound chat',async t=>{
  const f=fixture(t);
  const binding=createBinding(bindingOptions({get:()=>({dir:f.profile})},{},f));
  binding.change('fixture-chat',0);
  const req=f.boot({bridgeConfig:false,ownerId:'fixture-owner',selfInject:{enabled:true,parts:['time']}});
  const office=await req.mount('office');
  assert.equal(office.tools.length+office.sections.length,0);
  const {tools,agent,sections}=await req.mount('fixture-chat');
  assert.equal(tools.length,49);
  assert.equal(sections.length,1);
  assert.ok(sections[0].text().length>0);
  const affinity=tools.find(x=>x.name==='dfy_affinity');
  assert.match((await affinity.execute({},{agent})).message,/fixture-owner/);
  binding.change(null,1);
  assert.equal(sections[0].text(),'');
  assert.equal((await affinity.execute({},{agent})).ok,false);
});
