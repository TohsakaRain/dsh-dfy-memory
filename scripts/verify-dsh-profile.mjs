// DSH web profile integration. No real profile config, model key, chat history or QQ.
import {spawn,execFileSync} from 'node:child_process';
import {once} from 'node:events';
import {randomUUID} from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';

const root=fileURLToPath(new URL('../',import.meta.url));
const bridge=path.resolve(process.env.TEST_QQ_BRIDGE||path.join(root,'..','qq-bridge'));
const modules=path.resolve(process.env.TEST_DSH_MODULES||path.join(os.homedir(),'.dsh','extracted-asar','dsh','node_modules'));
const cli=path.join(modules,'@deepseek-ai','dsh','lib','bin.js');
const standalone=process.argv.includes('--standalone');
const personal=process.argv.includes('--personal');
if(personal) assert.ok(standalone && process.argv.includes('--ui'),'P1 requires --standalone --ui');
const a1=process.argv.includes('--a1');
const p3=process.argv.includes('--p3');
if(p3)assert.ok(!standalone&&process.argv.includes('--ui'),'P3 requires --ui');
const outage=process.argv.includes('--outage');
const backlog=process.argv.includes('--backlog');
const qq=process.argv.includes('--qq');
const solitude=process.argv.includes('--solitude');
const modelSwitch=process.argv.includes('--model-switch');
if(modelSwitch)assert.ok(qq && !p3,'Requires --ui --a1 --qq without --p3');
if(solitude)assert.ok(a1 && !standalone && process.argv.includes('--ui'),'Requires --ui --a1');
if(outage||backlog||qq)assert.ok(a1 && !standalone && process.argv.includes('--ui'),'Requires --ui --a1 with Bridge fixtures');
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'dfy-profile-'));
const home=path.join(tmp,'.dsh');
const profile=path.join(home,'profiles','dfy-test');
const env=Object.fromEntries(Object.entries(process.env).filter(([k])=>/^(SystemRoot|WINDIR|ComSpec|Path|PATHEXT|TEMP|TMP|OS|PROCESSOR_ARCHITECTURE|NUMBER_OF_PROCESSORS)$/i.test(k)));
Object.assign(env,{HOME:tmp,USERPROFILE:tmp,APPDATA:tmp,LOCALAPPDATA:tmp,DSH_HOME:home,
  DFY_BINDING_FILE:path.join(tmp,'binding.json'),DFY_PERSONA_ID:'default'});
if(standalone){delete env.DFY_BINDING_FILE;delete env.DFY_PERSONA_ID}
if(personal) env.NODE_OPTIONS='--import='+new URL('./personal-standalone-guard.mjs',import.meta.url).href;
const settingsToken=randomUUID();
const opts={cwd:tmp,env,windowsHide:true};
const command=[cli,'--profile','dfy-test'];
const runtime=process.env.TEST_DSH_ELECTRON||process.execPath;
if(process.env.TEST_DSH_ELECTRON)env.ELECTRON_RUN_AS_NODE='1';
const dump=args=>execFileSync(runtime,[...command,...args,'--dump-config'],{...opts,stdio:['ignore','pipe','pipe'],encoding:'utf8',maxBuffer:8*1024*1024,timeout:30000});
let server,browser,output='';
try{
  dump(['--from-default-profile','web']);
  const pkg=path.join(profile,'package.json');
  const cfg=JSON.parse(fs.readFileSync(pkg,'utf8'));
  for(const [name,src,files] of [
    ['dsh-dfy-memory',root,['lib','package.json','index.js','client.js','cordis.patch.yml']],
    ['qq-agent-presets',path.join(bridge,'plugins','qq-agent-presets'),['package.json','presets','qq-tool-restrict.mjs','qq-self-key.mjs','reflect-tool-restrict.mjs']]
  ]){
    if(standalone&&name==='qq-agent-presets')continue;
    const dest=path.join(profile,'node_modules',name);
    fs.mkdirSync(dest,{recursive:true});
    for(const f of files) fs.cpSync(path.join(src,f),path.join(dest,f),{recursive:true});
    if(solitude && name==='dsh-dfy-memory'){
      const entry=path.join(dest,'index.js');
      fs.copyFileSync(path.join(root,'scripts','verify-solitude-profile.mjs'),path.join(dest,'verify-solitude-profile.mjs'));
      const marker="ctx.inject?.(['agents','sessions','llm'],host=>{";
      const source=fs.readFileSync(entry,'utf8');
      assert.ok(source.includes(marker));
      fs.writeFileSync(entry,"import {observeSolitude} from './verify-solitude-profile.mjs';\n"+
        source.replace(marker,marker+'\n    observeSolitude(host,config,binding);'));
    }
    if((a1||p3) && name==='dsh-dfy-memory'){
      const entry=path.join(dest,'index.js'), client=path.join(dest,'client.js');
      const {probe,observe,loadProbe}=await import('./verify-chat-profile.mjs');
      const load=backlog?'('+loadProbe.toString()+')(ctx,config.dataRoot);\n':'';
      fs.writeFileSync(entry,fs.readFileSync(entry,'utf8').replace('const hub = {',
        marker=>'('+probe.toString()+')(ctx,'+(modelSwitch?'config.dataRoot':'null')+');\n'+load+marker));
      fs.writeFileSync(client,fs.readFileSync(client,'utf8').replace('apply(ctx) {',
        marker=>marker+'\n('+observe.toString()+')(ctx);'));
    }
    if(name==='dsh-dfy-memory' && (process.argv.includes('--m0')||process.argv.includes('--stored'))){
      const script=process.argv.includes('--stored')?'verify-stored-route.mjs':'m0-session.mjs';
      const entry=path.join(dest,'index.js');
      const marker='export function apply(ctx, config = {}) {';
      const src=fs.readFileSync(entry,'utf8');
      assert(src.includes(marker));
      fs.copyFileSync(path.join(root,'scripts',script),path.join(dest,script));
      fs.writeFileSync(entry,`import {probe} from './${script}';\n`+src.replace(marker,marker+'\n  probe(ctx,config);'));
    }
    cfg.dsh.profile.bundles.push(name);
    cfg.dependencies[name]='file:node_modules/'+name;
  }
  fs.writeFileSync(pkg,JSON.stringify(cfg));
  const config={chatJournal:a1,dataRoot:path.join(tmp,'data'),bridgeConfig:path.join(tmp,'config.json'),
    bindingFile:env.DFY_BINDING_FILE,settingsTokenFile:path.join(tmp,'settings.token'),emotionMode:'multi'};
  if(qq)config.chatQQOwner='123';
  fs.writeFileSync(config.settingsTokenFile,settingsToken,{mode:0o600});
  if(standalone){
    delete config.bindingFile;
    if (personal) config.bridgeConfig=false;
    else delete config.bridgeConfig;
  }else fs.writeFileSync(config.bridgeConfig,JSON.stringify({role:p3?{injectEnabled:false}:{},memory:{dir:path.join(tmp,'data','memory')}}));
  fs.writeFileSync(path.join(profile,'cordis.patch.yml'),JSON.stringify([{id:'dfy-memory',config}]));
  const tree=dump([]);
  if(personal) {
    assert.doesNotMatch(tree,/qq-agent-presets|preset-qq-chat|preset-dfy-reflect/);
    assert.ok(!fs.readdirSync(path.join(profile,'node_modules')).includes('qq-agent-presets'));
  }
  for(const id of standalone?['dfy-memory']:['dfy-memory','preset-qq-chat-v2','preset-dfy-reflect']) assert.ok(tree.includes('id: '+id),id);
  console.log('DSH profile composition OK');
  server=spawn(runtime,[...command,'--host','127.0.0.1','--port','0','--no-open'],{...opts,stdio:['ignore','pipe','pipe']});
  const ready=await new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>reject(Error('DSH startup timeout')),45000);
    const finish=fn=>arg=>{clearTimeout(timer);fn(arg);};
    server.once('error',finish(reject));
    server.once('exit',finish(code=>reject(Error('DSH exited '+code))));
    for(const stream of [server.stdout,server.stderr]) stream.on('data',buf=>{
      output=(output+buf.toString()).slice(-60000);
      const url=output.match(/dsh web: (http:\/\/127\.0\.0\.1:\d+[^\s]*)[\r\n]/)?.[1];
      if(url) finish(resolve)(url);
    });
  });
  const origin=new URL(ready).origin;
  const log=path.join(tmp,'data','state','logs','memory.jsonl');
  for(let i=0;i<50&&!fs.existsSync(log);i++) await new Promise(r=>setTimeout(r,100));
  assert.ok(fs.existsSync(log),'Memory plugin did not start');
  console.log('DSH web listening on loopback, memory plugin started');
  if(process.argv.includes('--stored')){
    const result=path.join(config.dataRoot,'stored-check.json');
    for(let i=0;i<150&&!fs.existsSync(result);i++)await new Promise(r=>setTimeout(r,100));
    const report=JSON.parse(fs.readFileSync(result,'utf8'));
    console.log('Stored session check',report);
    assert.deepEqual(report,{unloaded:true,persisted:true,selected:true,saved:true,stillUnloaded:true});
  }
  if(process.argv.includes('--m0')){
    const result=path.join(config.dataRoot,'probe.json');
    for(let i=0;i<200&&!fs.existsSync(result);i++)await new Promise(r=>setTimeout(r,100));
    const probe=JSON.parse(fs.readFileSync(result,'utf8'));
    console.log(probe);
    assert.equal(probe.archived,true);
    assert.equal(probe.error,undefined);
    assert.ok(probe.cancel && probe.attached && !probe.memory && probe.tools===0);
    assert.equal(probe.owned.length,5);
    assert.ok(probe.owned.every(x=>x.cancel && x.tools===0 && !x.attached && !x.session));
    fs.writeFileSync('m0-session.json',JSON.stringify(probe));
  }
  if(process.argv.includes('--ui')){
    const {chromium}=createRequire(path.resolve(process.env.TEST_DSH_DESKTOP||path.join(os.homedir(),'.dsh','profiles','desktop'),'package.json'))('playwright-core');
    browser=await chromium.launch({channel:process.env.TEST_BROWSER_CHANNEL||'msedge',headless:true});
    const page=await browser.newPage();
    await page.route('**/*',route=>new URL(route.request().url()).origin===origin?route.continue():route.abort());
    // 模拟 Electron forwardWebRequest。宿主登录由隔离的 Web profile 完成。
    let interrupted=false, disconnected=false, failures=0;
    async function reconnect(){
      assert.ok(interrupted && disconnected);
      const pending=()=>page.evaluate(()=>JSON.parse(sessionStorage.getItem('dfy.pendingOrigins.v1'))?.ids.length);
      assert.equal(await pending(),1);
      await page.context().setOffline(true);
      try {
        await page.waitForTimeout(120000);
        assert.equal(await pending(),1);
        assert.ok(failures>=4);
      }finally{
        disconnected=false;
        await page.context().setOffline(false);
      }
      await page.waitForFunction(()=>!sessionStorage.getItem('dfy.pendingOrigins.v1'),null,{timeout:40000});
      console.log('A2 reconnect OK: 120 s offline, queued registration acknowledged',failures);
    }
    await page.route('**/api/dfy-memory/**',async route=>{
      const req=route.request();
      const url=new URL(req.url());
      if(url.origin!==origin)return route.abort();
      if(a1 && !interrupted && url.pathname.endsWith('/panel/chat-origin') && req.method()==='POST'){
        interrupted=true;
        disconnected=outage;
        return route.abort();
      }
      if(disconnected){failures++;return route.abort();}
      const headers={...req.headers()};
      for(const key of ['host','cookie','origin','sec-fetch-site','x-dfy-panel'])delete headers[key];
      const response=await page.request.fetch(url.href,{headers,method:req.method(),data:req.postDataBuffer()??undefined,maxRedirects:0});
      await route.fulfill({response});
    });
    await page.goto(ready,{waitUntil:'domcontentloaded'});
    await page.waitForTimeout(1800);
    const response=await page.request.get(origin+'/api/dfy-memory/binding',{headers:{'x-dfy-settings':settingsToken}});
    assert.equal(response.status(),200);
    assert.equal((await response.json()).bound,false);
    console.log('Browser authenticated request OK');
    let api;
    if(standalone){
      api=async(route,body)=>{
        const r=await page.request.fetch(origin+'/api/dfy-memory/'+route,{
          method:body?'POST':'GET',headers:{'x-dfy-settings':settingsToken},data:body});
        assert.equal(r.status(),200,route);
        return r.json();
      };
      assert.equal((await api('tuning')).source,'default');
      assert.equal((await api('tuning',{patch:{injectEveryNWakes:7}})).source,'plugin');
      assert.equal((await api('tuning')).values.injectEveryNWakes,7);
      assert.equal((await api('self-inject',{patch:{enabled:true}})).settings.enabled,true);
      await api('binding',{chatSessionId:'standalone-fixture',revision:0});
      const file=path.join(profile,'.dfy-memory','binding.json');
      assert.equal(JSON.parse(fs.readFileSync(file,'utf8')).chatSessionId,'standalone-fixture');
      await api('binding',{chatSessionId:null,revision:1});
      assert.equal(fs.existsSync(path.join(tmp,'config.json')),false);
      console.log('Standalone DSH OK: native profile binding, self injection and tuning');
    }
    const panelResponse=await page.request.get(origin+'/api/dfy-memory/panel/binding');
    assert.equal(panelResponse.status(),200,'panel binding without custom headers');
    assert.equal((await panelResponse.json()).bound,false);
    console.log('Panel authentication OK',path.basename(path.dirname(modules)));
    page.setDefaultTimeout(5000);
    await page.keyboard.press('Escape');
    const text=s=>page.getByText(s,{exact:true}).first();
    const button=name=>page.getByRole('button',{name,exact:true}).first();
    if(await text('继续').isVisible()) await text('继续').click();
    await page.waitForTimeout(450);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(350);
    for(const label of ['我知道了','知道了','继续','确认','开始使用','好的']){
      if(await button(label).isVisible()) await button(label).click();
    }
    await page.waitForTimeout(500);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(400);
    await page.keyboard.press('Control+Alt+Comma');
    await page.waitForTimeout(500);
    if(!await text('大肥鱼记忆').isVisible() && await text('添加 API Key').isVisible()){
      await text('添加 API Key').click();
      await page.waitForTimeout(500);
      await text('稍后配置').click();
      await page.waitForTimeout(600);
      await page.keyboard.press('Control+Alt+Comma');
    }
    const navFish=page.locator('nav button .dfy-nav-label .dfy-fish');
    await navFish.waitFor();
    assert.equal(await navFish.evaluate(el=>el.getBoundingClientRect().width),16);
    assert.equal(await navFish.evaluate(el=>getComputedStyle(el.closest('button').firstElementChild).display),'none');
    await text('大肥鱼记忆').click();
    await page.locator('.dfy-light header .dfy-fish').waitFor();
    await text('此刻的感受与精力').waitFor();
    assert.equal(await page.locator('input[type=password]').count(),0);
    if(personal){
      const {exercisePersonalPanel}=await import('./verify-personal.mjs');
      await exercisePersonalPanel({page,origin,settingsToken,config,button,tmp});
    }else if(standalone){
      await button('记忆参数').click();
      await page.getByText('正在使用插件保存的记忆参数。').waitFor();
      const warning=page.getByText('上下文压缩预警阈值',{exact:false}).locator('..').locator('input');
      assert.equal(await warning.inputValue(),'55');
      await warning.fill('52');
      const maintenance=page.locator('select').filter({has:page.locator('option[value="plugin-dsh"]')});
      assert.equal(await maintenance.inputValue(),'bridge');
      await maintenance.selectOption('plugin-dsh');
      await button('保存').click();
      await page.getByText('已保存 2 项',{exact:false}).waitFor();
      assert.equal((await api('tuning')).values.contextWarningPercent,52);
      await button('重新读取').click();
      await page.locator('select:has(option[value="plugin-dsh"]:checked)').waitFor();
      assert.equal(await warning.inputValue(),'52');
      await button('注入').click();
      await text('高级参数').click();
      await page.locator('select').filter({has:page.locator('option[value="turn"]')}).selectOption('turn');
      await button('保存').click();
      await page.getByText('按回合注入已绑定会话',{exact:false}).waitFor();
      await button('关闭自注入').click();
      await button('打开自注入').waitFor();
      await button('独处与兴趣').click();
      await button('独处设置').click();
      await button('仅插件观察').click({timeout:6000});
      await text('独处执行方 · 插件观察').waitFor();
      await page.getByText(/聊天会话卸载后仍可使用/).waitFor({timeout:5000});
      await button('恢复桥接调度').click();
      await text('独处执行方 · 桥接调度').waitFor();
    }else{
    const {pathToFileURL}=await import('node:url');
    const {NodeApiClient,unwrap}=await import(pathToFileURL(path.join(bridge,'src/dsh-client.js')));
    const host=new NodeApiClient(origin);
    host.doFetch=async (input,init)=>{
      const url=new URL(input,origin);
      assert.equal(url.origin,origin);
      const res=await page.request.fetch(url.href,{method:init.method,headers:Object.fromEntries(new Headers(init.headers)),data:init.body,maxRedirects:0});
      return new Response(await res.body(),{status:res.status(),headers:res.headers()});
    };
    const ws=unwrap(await host.workspace.create({path:tmp}),'workspace');
    const sessionId=p3||modelSwitch?'qqb-p-123':'session-fixture-A';
    unwrap(await host.sessions.create({workspaceId:ws.workspace.workspaceId,sessionId}),'fixture session');
    unwrap(await host.sessions.rename({sessionId,title:'圆子（测试）'}),'rename');
    await button('刷新会话').click();
    await button('选择会话').click();
    await page.getByRole('button',{name:new RegExp(sessionId)}).click();
    await button('确认绑定').click();
    await button('解除绑定').waitFor();
    const checkBinding=()=>page.evaluate(async()=>{const r=await fetch('/api/dfy-memory/panel/binding');return r.json()});
    assert.ok((await checkBinding()).sessions.some(s=>s.id===sessionId&&s.title==='圆子（测试）'));
    await text('圆子（测试）').waitFor();
    const binding=JSON.parse(fs.readFileSync(env.DFY_BINDING_FILE,'utf8'));
    const {fetchPromptBlock}=await import(pathToFileURL(path.join(bridge,'bridge-plugins','memory-injection','plugin.mjs')));
    const {createRuntimeLog}=await import(pathToFileURL(path.join(bridge,'bridge-plugins','_host','runtime-log.mjs')));
    const trace=createRuntimeLog(path.join(tmp,'state','logs'),'bridge');
    const memory={sessionId:binding.chatSessionId,grant:binding.grant,revision:binding.revision};
    const fetchBlock=()=>fetchPromptBlock(origin,{trace,memory,fetchImpl:host.doFetch,parts:'all',plan:true,timeoutMs:3000});
    const block=await fetchBlock();
    const linkPath=path.join(bridge,'bridge-plugins','_host','memory-link.mjs');
    let link;
    if(fs.existsSync(linkPath)) {
      const {createMemoryLink}=await import(pathToFileURL(linkPath));
      const {createMemoryTransport}=await import(pathToFileURL(path.join(bridge,'bridge-plugins','_host','memory-auth.mjs')));
      const current=()=>memory;
      link=createMemoryLink({getBase:()=>origin,current,transport:createMemoryTransport(()=>host,current),trace});
      const state=await link.sync(memory,false);
      assert.ok(state && Number.isSafeInteger(state.manualMoodCount));
      assert.deepEqual(state.days,[]);
      assert.equal(state.due,null);
      assert.equal((await link.contact({memory})).mode,'off');
    }
    const {default:autonomy}=await import(pathToFileURL(path.join(bridge,'bridge-plugins','autonomy','plugin.mjs')));
    const services={};
    autonomy.apply({trace,memoryTransport:host.doFetch,log:()=>{},provide:(k,v)=>services[k]=v,
      config:{...autonomy.config,enabled:true,mode:'run',roleName:'writer'}});
    const snapshot=()=>({role:'writer',core:'虚构角色',base:origin,memory,signature:'fixture',seq:1,
      personaId:'default',free:true,idleMs:3600000,time:new Date(2026,0,1,11).getTime()});
    await services['autonomy.check']({snapshot,run:async()=>({action:'propose',interest:'素描',title:'画一幅夜景',purpose:'练习透视',nextStep:'勾勒天际线'})});
    assert.equal(services['autonomy.status']().reason,'saved');
    await button('独处与兴趣').click();
    await page.getByText(/勾勒天际线/).first().waitFor();
    await page.getByText(/独处时发现/).first().waitFor();
    await page.getByText(/尚未写下片段/).first().waitFor();
    await button('运行日志').click();
    const logSearch=page.getByPlaceholder('按追踪 ID、接口或工具筛选');
    await logSearch.fill('prompt-block');
    await page.getByText(/route=prompt-block/).first().waitFor();
    assert.equal(await page.getByText(/route=prompt-block/).count(),2);
    await logSearch.fill('autonomy/commit');
    assert.equal(await page.getByText(/route=autonomy\/commit/).count(),2);
    await logSearch.fill('');
    const panel=await page.locator('body').innerText();
    for(const value of [binding.grant,settingsToken,'勾勒天际线']) assert.ok(!panel.includes(value));
    if(a1||p3){
      const {verify,verifyLoad}=await import('./verify-chat-profile.mjs');
      if(backlog)await verifyLoad(page,config.dataRoot);
      await verify({page,host,memory,config,unwrap,link,reconnect:outage?reconnect:null,p3:p3?bridge:null,
        qqBridge:qq?bridge:null,modelSwitch});
    }
    if(solitude){
      const result=path.join(config.dataRoot,'solitude-result.json');
      fs.writeFileSync(path.join(config.dataRoot,'solitude-start'),'start');
      for(let i=0;i<200&&!fs.existsSync(result);i++)await page.waitForTimeout(50);
      const report=JSON.parse(fs.readFileSync(result,'utf8'));
      console.log('Private session check',report);
      assert.deepEqual(report,{calls:2,registered:0,events:0,persisted:0,tools:0,archiveChanges:0});
    }
    unwrap(await host.workspace.archiveSession({sessionId,stopActivity:true}),'archive');
    assert.equal(JSON.parse(fs.readFileSync(env.DFY_BINDING_FILE,'utf8')).chatSessionId,null);
    if(a1||p3){if(a1)assert.ok(interrupted);assert.equal((await checkBinding()).bound,false);}
    else {
      await button('刷新会话').click();
      await text('未绑定').waitFor();
    }
    assert.equal(block.ok,true);
    assert.equal((await fetchBlock()).reason,'http-403');
    if(link) {
      assert.equal(await link.sync(memory,false),null);
      if(a1) await assert.rejects(link.registerPrompt(memory,randomUUID()));
      console.log('QQ link OK: authenticated sync, contact policy and revocation');
    }
    console.log('Profile UI OK: bound, requested, simulated proposal saved, traces paired, revoked');
    }
  }
}catch(e){
  const diagnostic=String(e.stderr||output).split(/\r?\n/).filter(l=>/error|not found|failed|unknown|invalid/i.test(l)&&!/token|key|credential|https?:|cookie|authoriz/i.test(l)).slice(-6);
  console.error(e.stack?.split('\n').find(l=>/verify-(?:dsh-profile|chat-profile|model-switch|personal)\.mjs:/.test(l)));
  console.error(e.name, String(e.message).split('\n')[0].replace(/https?:\S+/g,'[url]').slice(0,155),diagnostic.map(l=>l.slice(0,180)));
  process.exitCode=1;
}finally{
  await browser?.close();
  if(server?.pid && server.exitCode===null && server.signalCode===null){
    const exited=once(server,'exit');
    server.kill();
    await exited;
  }
  fs.rmSync(tmp,{recursive:true,force:true,maxRetries:3});
}
