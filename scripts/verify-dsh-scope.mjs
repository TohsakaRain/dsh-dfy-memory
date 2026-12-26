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
const bridge=process.env.TEST_QQ_BRIDGE;
let plugin;
try {
  const cfg={dataRoot:path.join(dir,'data'),bridgeConfig:path.join(dir,'config.json'),
    bindingFile:path.join(dir,'binding.json'),emotionMode:'multi',selfInject:{enabled:true}};
  process.env.DFY_BINDING_FILE=cfg.bindingFile;
  process.env.DFY_SETTINGS_TOKEN=randomUUID();
  fs.writeFileSync(cfg.bridgeConfig,JSON.stringify({memory:{dir:path.join(cfg.dataRoot,'memory')},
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
  await ctx.plugin(ToolRuntime);
  if(SystemPrompt.inject?.includes('sessionProjections')){
    await ctx.plugin(requireDSH('@deepseek-ai/dsh-tool-registry-native'),{});
  }
  await ctx.plugin(AgentRegistry);
  // A real unpublished DSH session with a synthetic stream. No provider is registered.
  await ctx.plugin(requireDSH('@deepseek-ai/dsh-session').SessionStore);
  const {requestReflection}=await import('../lib/reflection-request.js');
  let prepared;
  const sessions={prepare(id,options){prepared=id;return ctx.sessions.prepare(id,options);},
    get:id=>ctx.sessions.get(id)};
  const llm={async *stream(input){
    assert.equal(input.messages.length,1);
    assert.deepEqual(input.tools,[]);
    assert.equal(ctx.sessions.get(prepared),undefined);
    yield {type:'text-delta',index:0,text:'{"action":"rest"}'};
    yield {type:'finish',reason:{kind:'stop'}};
  }};
  const decision=await requestReflection({sessions,llm},{provider:'fixture',model:'fixture'},
    {candidates:[],maxBody:1200},new AbortController().signal);
  assert.deepEqual(decision,{action:'rest'});
  assert.equal(ctx.sessions.get(prepared),undefined);
  assert.equal(ctx.agents.get(prepared),undefined);
  // Feed real DSH message envelopes and the paired serializer to the passive-wait tracker.
  {
    const {trackWait}=await import('../lib/solitude-wait.js');
    const {createAssistantMessage,createToolResultMessage}=requireDSH('@deepseek-ai/dsh-llm');
    const serialize=bridge?(await import(pathToFileURL(path.join(bridge,'src','qq-model-view.js')))).serializeModelData:JSON.stringify;
    const tracker=trackWait(), chat=ctx.sessions.prepare(randomUUID(),{meta:{}});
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
  async function start(id,preset='qq-chat-v2'){
    const a={id,session:{id,header:{agentPreset:preset,cwd:dir}}};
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
  await verify(a,49);
  await verify(office,0);
  await verify(reflect,0);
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
  ctx.emit('session/event',a.session,{type:'user/message',data:first});
  assert.doesNotMatch((await proposal(a,4)).messages[0].content[0].text,/虚构灯塔测试/);
  await setDelivery('snapshot');
  assert.match((await bridgePlan()).full,/虚构灯塔测试/);
  await verify(a,49);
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
  await verify(b,49);
  await verify(office,0);
  await bind(null);
  await verify(b,0);
  await bind('chat-C');
  const c=await start('chat-C');
  await verify(c,49);
  // Reload the plugin without recreating the bound agent or announcing it again.
  const diary=agent=>call(agent,'dfy_diary_write',{text:'虚构日记：窗台上的蓝色纸船。',date:'2026-01-02'});
  await plugin.dispose();
  await verify(c,0);
  assert.equal((await diary(c)).isError,true);
  plugin=ctx.plugin(memory,cfg);
  await plugin;
  await verify(c,49);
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
  await verify(c,17);
  assert.equal((await diary(c)).isError,true);
  await verify(office,0);
  await verify(reflect,0);
  await active.get(c)();
  assert.equal(schemas(c).filter(t=>t.name.startsWith('dfy_')).length,0);
  console.log('DSH scope OK: 49 chat, 0 office, 0 reflect, 0 global. Rebind, unbind and dispose OK. Bridge guard:',!!bridge);
} finally {
  for (const close of [...active.values()]) await close();
  plugin?.dispose();
  server.close();
  fs.rmSync(dir,{recursive:true,force:true});
}
