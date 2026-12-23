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
const {AgentRegistry}=requireDSH('@deepseek-ai/dsh-agent');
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
  const spark={action:'spark',title:'窗边的光斑'};
  assert.equal((await call(office,'dfy_intention',spark)).isError,true);
  assert.equal((await call(reflect,'dfy_intention',spark)).isError,true);
  const result=await call(a,'dfy_intention',spark);
  assert.equal(result.isError,false);
  assert.equal(JSON.parse(result.value.message).created,true);
  const save=agent=>call(agent,'dfy_memory_save',{text:'虚构灯塔测试'});
  assert.equal((await save(office)).isError,true);
  assert.equal((await save(reflect)).isError,true);
  assert.equal((await save(a)).isError,false);
  assert.equal((await call(a,'dfy_task_list',{})).isError,false);
  const mood=await call(a,'dfy_mood',{score:8,feelings:[{type:'curiosity',weight:0.8}],cause:'灯塔的光'});
  assert.equal(mood.isError,false,JSON.stringify(mood));
  assert.match(mood.value.message,/好奇/);
  assert.ok(fs.existsSync(path.join(cfg.dataRoot,'memory','memory.json')));
  await bind('chat-B');
  await verify(a,0);
  assert.equal((await save(a)).isError,true);
  const b=await start('chat-B');
  await verify(b,49);
  await verify(office,0);
  await bind(null);
  await verify(b,0);
  await bind('chat-C');
  const c=await start('chat-C');
  await verify(c,49);
  await active.get(c)();
  assert.equal(schemas(c).filter(t=>t.name.startsWith('dfy_')).length,0);
  console.log('DSH scope OK: 49 chat, 0 office, 0 reflect, 0 global. Rebind, unbind and dispose OK. Bridge guard:',!!bridge);
} finally {
  for (const close of [...active.values()]) await close();
  plugin?.dispose();
  server.close();
  fs.rmSync(dir,{recursive:true,force:true});
}
