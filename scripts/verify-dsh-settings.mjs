// 使用已安装的 DSH WebServer、前端 React 和独立浏览器上下文。
// 在临时 profile 模拟设置插槽，不加载正式配置、凭证或 QQ 服务。
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {createRequire} from 'node:module';
import {randomUUID} from 'node:crypto';
import assert from 'node:assert/strict';

for(const key of Object.keys(process.env)) if(/^DFY_/i.test(key)) delete process.env[key];
const home=path.join(os.homedir(),'.dsh');
const modules=path.resolve(process.env.TEST_DSH_MODULES||path.join(home,'extracted-asar','dsh','node_modules'));
const load=createRequire(path.join(modules,'package.json'));
const {Context}=load('@deepseek-ai/cordis');
const {WebServer}=load('@deepseek-ai/dsh-host-webserver');
const {SystemPrompt}=load('@deepseek-ai/dsh-system-prompt');
const {ToolRuntime}=load('@deepseek-ai/dsh-tools');
const {chromium}=createRequire(path.resolve(process.env.TEST_DSH_DESKTOP||path.join(home,'profiles','desktop'),'package.json'))('playwright-core');
const assets=path.join(modules,'@deepseek-ai','dsh-web-frontend','dist','assets');
const files=fs.readdirSync(assets).filter(n=>/^(index|vendor)-[\w-]+\.js$/.test(n));
const index=files.find(n=>n.startsWith('index-'));
assert.ok(index,'缺少 DSH 前端入口');
const plugin=await import('../index.js');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'dfy-settings-'));
const ctx=new Context();
let browser;
try{
  const cfg={dataRoot:path.join(dir,'data'),bridgeConfig:path.join(dir,'config.json'),
    bindingFile:path.join(dir,'binding.json'),emotionMode:'multi'};
  process.env.DFY_SETTINGS_TOKEN=randomUUID();
  fs.writeFileSync(cfg.bridgeConfig,JSON.stringify({role:{},memory:{dir:path.join(cfg.dataRoot,'memory')}}));
  await ctx.plugin(WebServer,{host:'127.0.0.1',port:0});
  await ctx.plugin(SystemPrompt);
  await ctx.plugin(ToolRuntime);
  const fixture={sessionId:'fixture-chat-A',projections:{values:{title:'圆子（测试）'}}};
  ctx.reflect.provide('sessionController',{list:async()=>({items:[fixture,{...fixture,sessionId:'fixture-chat-B'}]})});
  ctx.reflect.provide('workspaceRegistry',{archivedSessionIds:[]});
  ctx.reflect.provide('sessionQuery',{listSessions:async()=>['fixture-chat-A','fixture-chat-B'].map(id=>({header:{id}}))});
  await ctx.plugin(plugin,cfg);
  const origin=ctx.webServer.getOrigin();
  // 这个最小宿主只有 WebServer。完整宿主认证另由 verify-dsh-profile 验证。
  ctx.reflect.provide('connection',{requestRejection(req){
    if(req.headers.origin && req.headers.origin!==origin) return 403;
    return req.headers['sec-fetch-site']==='same-origin'?undefined:401;
  }});
  const serve=(pathname,mime,body)=>ctx.webServer.register({kind:'exact',path:pathname,handler:(_,res)=>{
    res.setHeader('content-type',mime+'; charset=utf-8');res.end(body);
  }});
  for(const file of files) serve('/'+file,'text/javascript',fs.readFileSync(path.join(assets,file)));
  serve('/client.js','text/javascript',fs.readFileSync(new URL('../client.js',import.meta.url)));
  serve('/settings-test','text/html',`<!doctype html><meta charset="utf-8"><div id="root" hidden></div><div id="panel"></div>
    <script>
    window.__ModuleLoader__={
      load(module){this.module=module},
      create({staticModules}){
        const plugin=this.module.factory(id=>staticModules[id]);
        const root=staticModules['react-dom/client'].createRoot(document.getElementById('panel'));
        plugin.apply({slots:{inject:(name,cb)=>cb(),register:(spec,render)=>root.render(render())}});
        // 仅挂载当前插件，保留空的宿主启动页。
        return {manifest:{plugins:[{id:'fixture',immediately:true}]},prefetch:()=>new Promise(()=>{})};
      }
    };
    </script><script src="/client.js"></script><script type="module" src="/${index}"></script>`);
  browser=await chromium.launch({channel:process.env.TEST_BROWSER_CHANNEL||'msedge',headless:true});
  const page=await browser.newPage({viewport:{width:1000,height:820}});
  page.setDefaultTimeout(6000);
  const errors=[];
  page.on('pageerror',e=>errors.push(e.name+': '+e.message.slice(0,150)));
  await page.route('**/*',route=>new URL(route.request().url()).origin===origin?route.continue():route.abort());
  const button=name=>page.getByRole('button',{name,exact:true});
  const password=page.locator('input[type=password]');
  try{
    await page.goto(origin+'/settings-test');
    await page.getByText('此刻的感受与精力',{exact:true}).waitFor();
    assert.equal(await password.count(),0);
    assert.equal((await page.request.get(origin+'/api/dfy-memory/binding')).status(),403);
    const endpoint=origin+'/api/dfy-memory/binding';
    const headers={'x-dfy-panel':'settings','sec-fetch-site':'same-origin','origin':origin};
    const data={chatSessionId:'not-in-directory',revision:0};
    assert.equal((await page.request.post(endpoint,{headers:{...headers,origin:'https://example.invalid'},data})).status(),403);
    assert.equal((await page.request.post(endpoint,{headers,data})).status(),409);
    await button('选择会话').click();
    await page.getByPlaceholder('搜索会话名称或 ID').fill('fixture-chat-A');
    await page.getByRole('button',{name:/fixture-chat-A/}).click();
    await button('确认绑定').click();
    await button('解除绑定').waitFor();
    fixture.projections.values.title='改名后的会话';
    await button('刷新会话').click();
    await page.getByText('改名后的会话',{exact:true}).waitFor();
    await button('选择会话').click();
    await page.getByRole('button',{name:/fixture-chat-B/}).click();
    await button('确认换绑').click();
    await page.getByText(/会话 ID.*fixture-chat-B/).waitFor();
    assert.equal(JSON.parse(fs.readFileSync(cfg.bindingFile,'utf8')).chatSessionId,'fixture-chat-B');
    await button('运行日志').click();
    await page.getByText(/会话绑定 · 正常/).first().waitFor();
    await page.getByLabel('只看失败和拒绝').check();
    await page.getByText(/接口 · 拒绝/).first().waitFor();
    await page.getByLabel('只看失败和拒绝').uncheck();
    await button('刷新日志').click();
    await page.getByRole('button',{name:/^[a-f0-9-]{36}$/}).first().click();
    assert.match(await page.getByPlaceholder('按追踪 ID、接口或工具筛选').inputValue(),/^[a-f0-9-]{36}$/);
    await button('独处与兴趣').click();
    await button('暂停独处').click();
    await button('恢复独处资格').click();
    await button('暂停独处').waitFor();
    await page.setViewportSize({width:390,height:844});
    await button('解除绑定').click();
    await button('确认解绑').click();
    await page.getByText('未绑定',{exact:true}).waitFor();
    assert.equal(JSON.parse(fs.readFileSync(cfg.bindingFile,'utf8')).chatSessionId,null);
    assert.deepEqual(errors,[]);
    console.log('DSH settings OK: local WebServer, frontend React, direct settings, bind, rename, pause, resume, unbind');
  }catch(e){console.error('Browser errors',errors);throw e;}
}finally{
  await browser?.close();
  await ctx.fiber.dispose();
  fs.rmSync(dir,{recursive:true,force:true});
}
