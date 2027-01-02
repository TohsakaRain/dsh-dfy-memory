// 使用安装的 DSH 组件和临时数据。只组装 agent，不连接模型、QQ 或用户 profile。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import http from 'node:http';
import {randomUUID} from 'node:crypto';
import {createRequire} from 'node:module';
import {pathToFileURL} from 'node:url';

for (const key of Object.keys(process.env)) if (/^DFY_/i.test(key)) delete process.env[key];
const modules=process.env.TEST_DSH_MODULES||path.join(os.homedir(),'.dsh','extracted-asar','dsh','node_modules');
const requireDSH=createRequire(path.resolve(modules,'package.json'));
const {Context}=requireDSH('@deepseek-ai/cordis');
const {AgentRegistry,agentEvents}=requireDSH('@deepseek-ai/dsh-agent');
const {SystemPrompt}=requireDSH('@deepseek-ai/dsh-system-prompt');
const {ToolRuntime}=requireDSH('@deepseek-ai/dsh-tools');
const {createScope}=requireDSH('@deepseek-ai/dsh-scope');
const memory=await import('../index.js');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'dfy-scope-'));
const server=http.createServer();
const ctx=new Context();
const active=new Map();
const personal=process.argv.includes('--personal');
const bridge=personal ? null : process.env.TEST_QQ_BRIDGE;
let plugin;
try {
  const cfg={dataRoot:path.join(dir,'data'),bridgeConfig:path.join(dir,'config.json'),
    bindingFile:path.join(dir,'binding.json'),emotionMode:'multi',selfInject:{enabled:true}};
  process.env.DFY_BINDING_FILE=cfg.bindingFile;
  process.env.DFY_SETTINGS_TOKEN=randomUUID();
  if (personal) {cfg.bridgeConfig=false;cfg.selfInject.enabled=false;}
  else fs.writeFileSync(cfg.bridgeConfig,JSON.stringify({memory:{dir:path.join(cfg.dataRoot,'memory')},
    security:{toolAllow:{memorySource:'new',safePrefixes:['dfy_']}}}));
  const presets=path.join(dir,'plugins','qq-agent-presets');
  if (bridge) {
    fs.mkdirSync(presets,{recursive:true});
    for (const file of ['qq-self-key.mjs','qq-tool-restrict.mjs','reflect-tool-restrict.mjs'])
      fs.copyFileSync(path.join(bridge,'plugins','qq-agent-presets',file),path.join(presets,file));
  }
  ctx.provide('webServer',{register({handler}){
    server.on('request',handler);
    return ()=>server.off('request',handler);
  }});
  if(SystemPrompt.inject?.includes('sessionProjections')){
    await ctx.plugin(requireDSH('@deepseek-ai/dsh-session-data').SessionDataService);
    await ctx.plugin(requireDSH('@deepseek-ai/dsh-session-projection').SessionProjectionRegistry);
  }
  await ctx.plugin(SystemPrompt);
  if(!ctx.get('sessionProjections'))
    await ctx.plugin(requireDSH('@deepseek-ai/dsh-session-projection').SessionProjectionRegistry);
  await ctx.plugin(requireDSH('@deepseek-ai/dsh-token-meter').TokenMeter);
  await ctx.plugin(ToolRuntime);
  if(SystemPrompt.inject?.includes('sessionProjections')){
    await ctx.plugin(requireDSH('@deepseek-ai/dsh-tool-registry-native'),{});
  }
  await ctx.plugin(AgentRegistry);
  // A real unpublished DSH session with a synthetic stream. No provider is registered.
  const legacyStore=requireDSH('@deepseek-ai/dsh-session').SessionStore;
  const store=legacyStore?null:requireDSH('@deepseek-ai/dsh-session-store');
  await ctx.plugin(legacyStore??store.SessionStore);
  // Newer stores require SessionData and keep unannounced store entries
  // read-only. Construct a writable, detached fixture for this scope test.
  function unpublished(id,options){
    if(legacyStore)return ctx.sessions.prepare(id,options);
    const {ArraySessionData}=requireDSH('@deepseek-ai/dsh-session-data');
    const header={id,version:4,createdAt:Date.now(),isSeeded:false,delegationDepth:0,...options.meta};
    return store.Session.fromData(new ArraySessionData({header,events:[],inheritedEventCount:0},ctx.sessionData),{mode:'create'});
  }
  const {requestReflection}=await import('../lib/reflection-request.js');
  let prepared;
  const sessions={prepare:ctx.sessions.prepare.bind(ctx.sessions),
    get(id){prepared=id;return ctx.sessions.get(id);}};
  const llm={imageRequestPricing:()=>undefined,async *stream(input){
    assert.equal(input.messages.length,1);
    assert.deepEqual(input.tools,[]);
    assert.equal(ctx.sessions.get(prepared),undefined);
    yield {type:'text-delta',index:0,text:'{"action":"rest"}'};
    yield {type:'finish',reason:{kind:'stop'}};
  }};
  // Match the Web host's module resolution without replacing session construction.
  const entry=process.argv[1];
  try {
    process.argv[1]=path.resolve(modules,'@deepseek-ai/dsh/lib/bin.js');
    const decision=await requestReflection({sessions,llm,get:key=>ctx.get(key)},{provider:'fixture',model:'fixture'},
      {candidates:[],maxBody:1200},new AbortController().signal);
    assert.deepEqual(decision,{action:'rest'});
    assert.match(prepared,/^reflect-/);
  } finally {process.argv[1]=entry;}
  assert.equal(ctx.sessions.get(prepared),undefined);
  assert.equal(ctx.agents.get(prepared),undefined);
  // Feed real DSH message envelopes and the paired serializer to the passive-wait tracker.
  if (!personal) {
    const {trackWait}=await import('../lib/solitude-wait.js');
    const {createAssistantMessage,createToolResultMessage}=requireDSH('@deepseek-ai/dsh-llm');
    const serialize=bridge?(await import(pathToFileURL(path.join(bridge,'src','qq-model-view.js')))).serializeModelData:JSON.stringify;
    const tracker=trackWait(), chat=unpublished(randomUUID(),{meta:{}});
    const key='private:123',callId='fixture-call',name='mcp__snowluma__qq_wait_for_messages';
    const args=JSON.stringify({key,purpose:'messages'});
    const message=createAssistantMessage({source:{provider:'fixture',model:'fixture'},
      content:[{type:'tool-call',name,id:callId,arguments:args}]});
    chat.append('turn/start',{turn:1});
    tracker.event(chat,chat.append('assistant/message',{turn:1,step:1,message},{surfaceOp:'append'}),0);
    const call=chat.append('tool/call',{turn:1,step:1,name,callId,arguments:args});
    tracker.event(chat,call,0);
    assert.equal(tracker.waiting(chat),true);
    const text=serialize({ok:true,key,purpose:'messages',arrived:false,timeout:true,waitedMs:300000,
      newMessages:[],unreadCount:0});
    const result=createToolResultMessage({callId,isError:false,content:[{type:'text',text}]});
    tracker.event(chat,chat.append('tool/result',{turn:1,step:1,message:result},
      {surfaceOp:'append',sourceEventSeqs:[call.seq]}),300000);
    assert.equal(tracker.event(chat,chat.append('turn/end',{turn:1,reason:{kind:'completed'}}),301000),300000);
  }
  ctx.provide('llm',llm);
  let unexpectedCalls=0;
  if(bridge){
    // 只用同名空工具验证预设过滤和调用拦截。没有外部服务、文件或执行能力。
    const guard=await import(pathToFileURL(path.join(presets,'qq-tool-restrict.mjs')));
    const {createToolRegistrar}=await import('../lib/toolkit.mjs');
    const register=createToolRegistrar(ctx);
    for(const name of new Set([...guard.RESTRICTED_TOOL_NAMES,...guard.HEAVY_TOOL_NAMES,'mcp__snowluma__qq_send_message'])){
      register({name,description:'offline fixture',parameters:{},execute:()=>{unexpectedCalls++;return 'fixture';}});
    }
  }
  plugin=ctx.plugin(memory,cfg);
  await plugin;
  assert.equal(server.listenerCount('request'),1);
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  let revision=0;
  async function bind(chatSessionId){
    const r=await fetch('http://127.0.0.1:'+server.address().port+'/api/dfy-memory/binding',{
      method:'POST',headers:{'content-type':'application/json','x-dfy-settings':process.env.DFY_SETTINGS_TOKEN},
      body:JSON.stringify({chatSessionId,revision})});
    assert.equal(r.status,200);
    revision++;
  }
  async function start(id,preset=personal?'default':'qq-chat-v2'){
    const meta={agentPreset:preset,cwd:dir};
    const a={id,session:unpublished(id,{meta})};
    const scope=createScope(ctx,a);
    a.ctx=scope.ctx;
    const detach=ctx.agents.enter(a);
    active.set(a,async()=>{detach();await scope.dispose();active.delete(a);});
    if (bridge) {
      if(preset==='dfy-reflect'){
        const patch=path.join(bridge,'plugins','qq-agent-presets','presets','dfy-reflect.patch.yml');
        const config=requireDSH('yaml').parse(fs.readFileSync(patch,'utf8'))[0].insert[0].config;
        assert.equal(config.id,preset);
        const [persona,guard]=config.plugins;
        assert.equal(persona.name,'@deepseek-ai/dsh-persona');
        assert.equal(guard.name,'qq-agent-presets/reflect-tool-restrict.mjs');
        await a.ctx.plugin(requireDSH(persona.name),persona.config);
        await a.ctx.plugin(await import(pathToFileURL(path.join(presets,'reflect-tool-restrict.mjs'))));
      }else{
        await a.ctx.plugin(await import(pathToFileURL(path.join(presets,'qq-tool-restrict.mjs'))));
      }
    }
    await ctx.agents.announce(a,'startup');
    return a;
  }
  const call=async(agent,name,args)=>ctx.tools.schemas ? ctx.tools.execute({callId:randomUUID(),agent,name,arguments:args,
    signal:new AbortController().signal}) : (await ctx.tools.execute({agent,signal:new AbortController().signal,
    calls:[{id:randomUUID(),name,arguments:JSON.stringify(args)}]})).results[0].result;
  const schemas=scope=>ctx.tools.schemas ? ctx.tools.schemas(scope) : ctx.tools.getAll(scope);
  const verify=async(a,n)=>{
    const assembly=await ctx.systemPrompt.assemble({scope:a});
    assert.equal(assembly.tools.filter(t=>t.name?.startsWith('dfy_')).length,n);
    const memory=assembly.sections.filter(s=>s.name==='dfy:memory');
    assert.equal(memory.length,n>0?1:0);
    if(process.argv.includes('--m0')&&n)console.log('Assembly',assembly.sections.map(s=>[s.name,s.order]));
    assert.equal(schemas().filter(t=>t.name.startsWith('dfy_')).length,0);
  };
  const office=await start('office');
  await bind('session-'+ 'a'.repeat(32));
  const a=await start('session-'+ 'a'.repeat(32));
  const reflect=await start('reflect','dfy-reflect');
  await verify(a,53);
  await verify(office,0);
  await verify(reflect,0);
  if (personal) {
    const config=await fetch('http://127.0.0.1:'+server.address().port+'/api/dfy-memory/config',
      {headers:{'x-dfy-settings':process.env.DFY_SETTINGS_TOKEN}});
    assert.equal((await config.json()).bridgeConfigFound,false);
    const {exercisePersonalTools}=await import('./verify-personal.mjs');
    const id=await exercisePersonalTools({call,a,office,reflect,dir,ctx});
    const {createBinding}=await import('../lib/session-binding.js');
    const role=memory.createMemoryFacade(memory.resolvePaths(cfg),{binding:createBinding(cfg)}).role;
    const version=role.panel({action:'read'}).version;
    const created=role.panel({action:'create',name:'fixture',version,
      sections:[{title:'fixed',editable:false,text:'protected'},{title:'self',editable:true,text:'original'}]});
    assert.ok(created.ok,created.error);
    for(const agent of [office,reflect])assert.ok((await call(agent,'dfy_role_read',{})).isError);
    const active=(await call(a,'dfy_role_read',{})).value;
    const section=active.card.sections[1].id;
    const written=(await call(a,'dfy_role_write',{version:active.version,section,text:'fixture '.repeat(10)})).value;
    assert.ok(written.ok,written.error);
    const compare={version:written.version,revision:1};
    assert.equal((await call(a,'dfy_role_diff',compare)).value.changes.length,1);
    assert.equal((await call(a,'dfy_role_write',{...compare,section})).value.card.sections[1].text,'original');
    const roleStep=async(agent,turn)=>{
      const messages=[{role:'user',source:{kind:'user',rpcId:randomUUID()},content:[{type:'text',text:'fixture'}]}];
      return (await agentEvents(agent.ctx,agent).waterfall('agent/pre-step',
        {turn,step:1,messages,signal:new AbortController().signal},async()=>({kind:'enter',messages}))).messages;
    };
    assert.equal((await roleStep(a,1)).length,1);
    assert.ok(role.panel({action:'injection',enabled:true,version:role.panel({action:'read'}).version}).ok);
    assert.match((await roleStep(a,2))[0].content[0].text,/protected/);
    const excerpt='selected fixture '.repeat(5).trim();
    const draft=(await call(a,'dfy_personal_save',{category:'cards',title:'draft',text:'hidden\n'+excerpt})).value.item;
    const currentRole=(await call(a,'dfy_role_read',{})).value;
    const publication={version:currentRole.version,section,publish:{
      cardId:currentRole.card.id,id:draft.id,version:draft.version,excerpt,images:[]}};
    const preview=(await call(a,'dfy_role_diff',publication)).value;
    assert.equal(preview.after,excerpt);
    const published=(await call(a,'dfy_role_write',{...publication,proof:preview.proof})).value;
    assert.equal(published.card.sections[1].published.source.version,1);
    const visible=(await roleStep(a,3))[0].content[0].text;
    assert.ok(visible.includes(excerpt)&&!visible.includes('hidden'));
    assert.ok(role.panel({action:'restoreCard',version:published.version,revision:1}).ok);
    for(const other of [office,reflect])assert.equal((await roleStep(other,2)).length,1);
    await bind('replacement');
    assert.equal((await roleStep(a,3)).length,1);
    assert.equal((await call(a,'dfy_role_read',{})).isError,true);
    await verify(a,0);
    assert.equal((await call(a,'dfy_personal_read',{id})).isError,true);
    const next=await start('replacement');
    await verify(next,53);
    assert.match((await roleStep(next,1))[0].content[0].text,/original/);
    await plugin.dispose();
    await verify(next,0);
    plugin=ctx.plugin(memory,{...cfg,readOnlyTools:true});
    await plugin;
    await verify(next,19);
    const read=await call(next,'dfy_personal_read',{id});
    assert.equal(read.value.text,'fixture-private-1');
    assert.equal((await call(next,'dfy_personal_list',{id})).value.total,3);
    for (const name of ['dfy_personal_manage','dfy_personal_save']) assert.equal((await call(next,name,{})).isError,true);
    await bind(null);
    await verify(next,0);
    assert.equal(fs.existsSync(path.join(dir,'config.json')),false);
    assert.equal(fs.existsSync(path.join(dir,'plugins')),false);
    console.log('P1 standalone DSH tools OK: four categories, versions, rebind, reload, read-only and revocation');
  } else {
  if(bridge){
    assert.equal(ctx.tools.get('pwsh',a),undefined);
    assert.ok(ctx.tools.get('mcp__snowluma__qq_send_message',a));
    if(typeof ctx.tools.setRoot==='function'){
      // Desktop CUA contributes a tool in the agent's own scope after the preset loads.
      const {createToolRegistrar}=await import('../lib/toolkit.mjs');
      await reflect.ctx.plugin({inject:['tools'],apply(local){
        createToolRegistrar(local)({name:'cua_run_code',description:'offline mock',parameters:{},
          execute:()=>{unexpectedCalls++;return 'fixture';}});
      }});
      assert.equal((await call(reflect,'cua_run_code',{})).isError,true);
      assert.equal(unexpectedCalls,0);
    }
    const assembly=await ctx.systemPrompt.assemble({scope:reflect});
    assert.equal(assembly.tools.length,0);
    assert.match(JSON.stringify(assembly.sections),/这是你自己的时间/);
    assert.equal((await call(reflect,'mcp__snowluma__qq_send_message',{})).isError,true);
    assert.equal(unexpectedCalls,0);
  }
  const executor=async(body,code)=>{
    const response=await fetch('http://127.0.0.1:'+server.address().port+'/api/dfy-memory/autonomy/executor',{
      method:'POST',headers:{'x-dfy-settings':process.env.DFY_SETTINGS_TOKEN,'content-type':'application/json'},
      body:JSON.stringify(body)});
    assert.equal(response.status,code);
    return response.json();
  };
  const authorize={mode:'run',confirm:true,revision:0,bindingRevision:revision};
  await executor({...authorize,confirm:false},409);
  await executor({...authorize,bindingRevision:revision-1},409);
  const enabled=await executor(authorize,200);
  await executor({mode:'bridge',revision:enabled.revision},200);
  const spark={action:'spark',title:'窗边的光斑'};
  assert.equal((await call(office,'dfy_intention',spark)).isError,true);
  assert.equal((await call(reflect,'dfy_intention',spark)).isError,true);
  const result=await call(a,'dfy_intention',spark);
  assert.equal(result.isError,false);
  assert.equal(JSON.parse(result.value.message).created,true);
  const save=agent=>call(agent,'dfy_memory_save',{text:'虚构灯塔测试',tier:'core'});
  assert.equal((await save(office)).isError,true);
  assert.equal((await save(reflect)).isError,true);
  assert.equal((await save(a)).isError,false);
  assert.equal((await call(a,'dfy_task_list',{})).isError,false);
  const mood=await call(a,'dfy_mood',{score:8,feelings:[{type:'curiosity',weight:0.8}],cause:'灯塔的光'});
  assert.equal(mood.isError,false,JSON.stringify(mood));
  assert.match(mood.value.message,/好奇/);
  assert.ok(fs.existsSync(path.join(cfg.dataRoot,'memory','memory.json')));
  // Use the same scoped waterfall as AgentLoop, without connecting a model.
  const setDelivery=async delivery=>{
    const r=await fetch('http://127.0.0.1:'+server.address().port+'/api/dfy-memory/self-inject',{
      method:'POST',headers:{'content-type':'application/json','x-dfy-settings':process.env.DFY_SETTINGS_TOKEN},
      body:JSON.stringify({delivery})});
    assert.equal((await r.json()).settings.delivery,delivery);
  };
  const proposal=(agent,turn,step=1)=>{
    const messages=[{role:'user',content:[{type:'text',text:'fixture'}]}];
    return agentEvents(agent.ctx,agent).waterfall('agent/pre-step',{turn,step,messages,
      signal:new AbortController().signal},async()=>({kind:'enter',messages}));
  };
  const bridgePlan=async()=>{
    const {grant,revision,chatSessionId}=JSON.parse(fs.readFileSync(cfg.bindingFile,'utf8'));
    const r=await fetch('http://127.0.0.1:'+server.address().port+'/api/dfy-memory/prompt-block?parts=all&plan=1',{
      headers:{'x-dfy-session':chatSessionId,'x-dfy-revision':String(revision),'x-dfy-grant':grant}});
    assert.equal(r.status,200);
    return r.json();
  };
  await setDelivery('turn');
  const suppressed=await bridgePlan();
  assert.equal(suppressed.full+suppressed.small+suppressed.priority+suppressed.selfContext,'');
  assert.ok(suppressed.snapshot);
  assert.ok(!(await ctx.systemPrompt.assemble({scope:a})).sections.some(s=>s.name==='dfy:memory' && s.text));
  assert.equal((await proposal(office,1)).messages.length,1);
  assert.equal((await proposal(reflect,1)).messages.length,1);
  const first=(await proposal(a,3)).messages[0];
  assert.equal(first.source?.kind,'dfy-memory');
  assert.match(first.content[0].text,/虚构灯塔测试/);
  assert.equal((await proposal(a,3,2)).messages.length,1);
  const event=a.session.append('user/message',{id:randomUUID(),role:'user',...first},{surfaceOp:'append'});
  ctx.emit('session/event',a.session,event);
  assert.doesNotMatch((await proposal(a,4)).messages[0].content[0].text,/虚构灯塔测试/);
  await setDelivery('snapshot');
  assert.match((await bridgePlan()).full,/虚构灯塔测试/);
  {
    const route={provider:'fixture',model:'offline'};
    a.session.append('request/header',{header:{config:route}});
    const tokens=ctx.get('tokenMeter').measure(a.session).totalTokens;
    assert.ok(tokens>0);
    a.session.append('request/context',{...route,contextWindow:Math.floor(tokens/0.56)});
    const warning=(await proposal(a,5)).messages[0];
    assert.equal(warning.source?.form,'context-warning');
    a.session.append('user/message',warning,{surfaceOp:'append'});
    assert.equal((await proposal(a,6)).messages.length,1);
    // Replace just the prefix, retaining the original warning in the tail.
    const prefix=a.session.surface.nodes[0];
    a.session.append('user/message',{id:randomUUID(),role:'user',
      source:{kind:'compact-checkpoint',compactionId:randomUUID()},
      content:[{type:'text',text:'fixture summary'}]},
      {surfaceOp:{op:'replace',startSeq:prefix,endSeq:prefix},sourceEventSeqs:[prefix]});
    const after=ctx.get('tokenMeter').measure(a.session).totalTokens;
    a.session.append('request/context',{...route,contextWindow:after*2});
    assert.equal((await proposal(a,7)).messages.length,1);
    a.session.append('request/context',{...route,contextWindow:Math.floor(after/0.56)});
    assert.equal((await proposal(a,8)).messages[0].source?.form,'context-warning');
    console.log('DSH token meter and scoped context warning OK');
  }
  await verify(a,53);
  await setDelivery('turn');
  await bind('chat-B');
  assert.equal((await proposal(a,5)).messages.length,1);
  const cold=await bridgePlan();
  assert.match(cold.full,/虚构灯塔测试/);
  await verify(a,0);
  assert.equal((await save(a)).isError,true);
  const b=await start('chat-B');
  const claimed=[{role:'user',content:[{type:'text',text:'card\n\n'+cold.full+'\n\nhello'}]}];
  const entered=await agentEvents(b.ctx,b).waterfall('agent/pre-step',
    {turn:1,step:1,messages:claimed,signal:new AbortController().signal},async()=>({kind:'enter',messages:claimed}));
  assert.equal(entered.messages.length,1);
  assert.equal((await bridgePlan()).full,'');
  await setDelivery('snapshot');
  await verify(b,53);
  await verify(office,0);
  await bind(null);
  await verify(b,0);
  await bind('chat-C');
  const c=await start('chat-C');
  await verify(c,53);
  // Reload the plugin without recreating the bound agent or announcing it again.
  const diary=agent=>call(agent,'dfy_diary_write',{text:'虚构日记：窗台上的蓝色纸船。',date:'2026-01-02'});
  await plugin.dispose();
  await verify(c,0);
  assert.equal((await diary(c)).isError,true);
  plugin=ctx.plugin(memory,cfg);
  await plugin;
  await verify(c,53);
  await verify(office,0);
  await verify(reflect,0);
  assert.equal((await diary(office)).isError,true);
  assert.equal((await diary(reflect)).isError,true);
  const written=await diary(c);
  assert.equal(written.isError,false);
  assert.match(written.value.message,/写好了/);
  await setDelivery('turn');
  assert.equal((await proposal(c,8)).messages[0].source?.kind,'dfy-memory');
  await setDelivery('snapshot');
  await plugin.dispose();
  plugin=ctx.plugin(memory,{...cfg,readOnlyTools:true});
  await plugin;
  await verify(c,19);
  assert.equal((await diary(c)).isError,true);
  await verify(office,0);
  await verify(reflect,0);
  await active.get(c)();
  assert.equal(schemas(c).filter(t=>t.name.startsWith('dfy_')).length,0);
  console.log('DSH scope OK: 53 chat, 0 office, 0 reflect, 0 global. Rebind, unbind and dispose OK. Bridge guard:',!!bridge);
  }
} finally {
  for (const close of [...active.values()]) await close();
  plugin?.dispose();
  server.close();
  fs.rmSync(dir,{recursive:true,force:true});
}
