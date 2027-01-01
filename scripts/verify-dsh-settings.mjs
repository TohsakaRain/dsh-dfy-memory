// 使用已安装的 DSH WebServer、前端 React 和独立浏览器上下文。
// 在临时 profile 模拟设置插槽，不加载正式配置、凭证或 QQ 服务。
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {createRequire} from 'node:module';
import {randomUUID} from 'node:crypto';
import assert from 'node:assert/strict';
import {createBinding} from '../lib/session-binding.js';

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
const reactDir=path.join(modules,'@deepseek-ai','dsh-client-ui-react','lib');
const splitReact=fs.existsSync(path.join(reactDir,'client.react-dom-client.js'));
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
  if(SystemPrompt.inject?.includes('sessionProjections')){
    await ctx.plugin(load('@deepseek-ai/dsh-session-data').SessionDataService);
    await ctx.plugin(load('@deepseek-ai/dsh-session-projection').SessionProjectionRegistry);
  }
  await ctx.plugin(SystemPrompt);
  await ctx.plugin(ToolRuntime);
  const fixture={sessionId:'fixture-chat-A',projections:{values:{title:'圆子（测试）'}}};
  ctx.reflect.provide('sessionController',{list:async()=>({items:[fixture,{...fixture,sessionId:'fixture-chat-B'}]})});
  ctx.reflect.provide('workspaceRegistry',{archivedSessionIds:[]});
  ctx.reflect.provide('sessionQuery',{listSessions:async()=>['fixture-chat-A','fixture-chat-B'].map(id=>({header:{id}}))});
  await ctx.plugin(plugin,cfg);
  const origin=ctx.webServer.getOrigin();
  // The isolated 0.4 WebServer requires an owner peer even for fixture assets.
  const fixtureKey=randomUUID();
  if(typeof ctx.webServer.authorize==='function'){
    ctx.on('webserver/authorize',request=>{
      if(request.headers['x-fixture']!==fixtureKey ||
        (request.headers.origin && request.headers.origin!==origin))return {kind:'deny',status:403};
      return {kind:'allow',peer:{principal:{kind:'owner'},signal:request.signal}};
    });
  }
  // 这个最小宿主只有 WebServer。完整宿主认证另由 verify-dsh-profile 验证。
  ctx.reflect.provide('connection',{requestRejection(req){
    if(req.headers.origin && req.headers.origin!==origin) return 403;
    return req.headers['sec-fetch-site']==='same-origin'?undefined:401;
  }});
  const serve=(pathname,mime,body)=>ctx.webServer.register({kind:'exact',path:pathname,handler:(_,res)=>{
    res.setHeader('content-type',mime+'; charset=utf-8');res.end(body);
  }});
  for(const file of files) serve('/'+file,'text/javascript',fs.readFileSync(path.join(assets,file)));
  const chunks=splitReact?fs.readdirSync(reactDir).filter(f=>/^client[.\w-]*\.js$/.test(f)):[];
  for(const file of chunks)serve('/react/'+file,'text/javascript',fs.readFileSync(path.join(reactDir,file)));
  serve('/client.js','text/javascript',fs.readFileSync(new URL('../client.js',import.meta.url)));
  serve('/settings-test','text/html',`<!doctype html><meta charset="utf-8"><div id="root" hidden></div><div id="panel"></div>
    <script>
    window.__ModuleLoader__={
      chunks:new Map(),
      load(module){
        if(module.chunk)this.chunks.set('./'+module.chunk,module.factory);
        else if(module.provides)this.provides=module.provides;
        else this.module=module;
      },
      mountReact(){
        const cache=new Map();
        const load=id=>{
          if(!cache.has(id))cache.set(id,this.chunks.get(id)(load));
          return cache.get(id);
        };
        this.create({staticModules:Object.fromEntries(['react','react-dom/client'].map(id=>[id,this.provides[id](load)]))});
      },
      create({staticModules}){
        const plugin=this.module.factory(id=>staticModules[id]);
        const root=staticModules['react-dom/client'].createRoot(document.getElementById('panel'));
        plugin.apply({slots:{inject:(name,cb)=>cb(),register:(spec,render)=>{
          ${process.argv.includes('--m0')?'window.mount=()=>root.render(render());window.unmount=()=>root.render(null);':''}
          root.render(render());
        }}});
        // 仅挂载当前插件，保留空的宿主启动页。
        return {manifest:{plugins:[{id:'fixture',immediately:true}]},prefetch:()=>new Promise(()=>{})};
      }
    };
    </script><script src="/client.js"></script>${splitReact?
      chunks.map(f=>'<script src="/react/'+f+'"></script>').join('')+'<script>window.__ModuleLoader__.mountReact()</script>':
      '<script type="module" src="/'+index+'"></script>'}`);
  browser=await chromium.launch({channel:process.env.TEST_BROWSER_CHANNEL||'msedge',headless:true});
  const extraHTTPHeaders={'x-fixture':fixtureKey};
  if(process.argv.includes('--m0')) await (await import('./m0-ui.mjs')).measure({browser,origin,cfg,extraHTTPHeaders});
  const page=await browser.newPage({viewport:{width:1000,height:820},extraHTTPHeaders});
  page.setDefaultTimeout(6000);
  const errors=[];
  page.on('pageerror',e=>errors.push(e.name+': '+e.message.slice(0,150)));
  await page.route('**/*',route=>new URL(route.request().url()).origin===origin?route.continue():route.abort());
  const button=name=>page.getByRole('button',{name,exact:true});
  const password=page.locator('input[type=password]');
  try{
    await page.goto(origin+'/settings-test');
    await page.getByText('此刻的感受与精力',{exact:true}).waitFor();
    const cause='完成了今天的写作，也整理好了年表和人物表';
    await page.route('**/panel/state',route=>route.fulfill({json:{
      mood:{tone:'像刚出锅的米饭，热气还没散',cause,hours:2,effective:6.88},
      snapshot:{multi:true,energy:.6,maxBody:1200,feelings:[{type:'content',name:'满足',weight:.11,cause}]},
      memory:{total:44,core:14,important:30},promises:{total:2},diary:{todaySections:3,lastDate:'2026-12-21'},
      works:{total:107,drafts:101,versions:117,projects:4},mail:{total:16,unread:3}
    }}),{times:1});
    await button('刷新').click();
    await page.locator('.dfy-meter').filter({hasText:'满足'}).getByText('11%').waitFor();
    const details=page.getByText('查看状态详情');
    await details.click();
    await page.getByText('心情强度 6.88').waitFor();
    assert.equal(await page.getByText(cause).count(),1);
    await details.click();
    for(const width of [570,390]){
      await page.setViewportSize({width,height:850});
      const cards=await page.getByText('长期记忆',{exact:true}).first().evaluate(label=>
        [...label.parentElement.parentElement.children].map(el=>el.getBoundingClientRect().toJSON()));
      const [memory,a,b,c,d]=cards;
      assert.equal(a.y,b.y);
      assert.equal(c.y,d.y);
      assert.equal(a.x,c.x);
      assert.equal(b.x,d.x);
      assert.equal(memory.right,b.right);
      assert.equal(b.left-a.right,10);
      assert.equal(c.top-a.bottom,10);
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      if(width===570) assert.equal((await button('大肥鱼状态').boundingBox()).y,(await button('角色卡').boundingBox()).y);
      if(process.env.TEST_STATUS_PREVIEW) await page.locator('#panel').screenshot({path:process.env.TEST_STATUS_PREVIEW+width+'.png'});
    }
    await page.setViewportSize({width:1000,height:820});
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
    const personalFixture=plugin.createMemoryFacade(plugin.resolvePaths(cfg),{binding:createBinding(cfg)});
    await button('角色卡').click();
    await button('新建插件卡').click();
    await page.getByPlaceholder('卡名').fill('演示卡');
    await page.getByPlaceholder('章节名').fill('自我描述');
    await page.getByPlaceholder('正文（无需标题）').fill('虚构段落');
    await page.getByLabel('允许大肥鱼修改').check();
    await button('确认创建并选用').click();
    await page.getByText('虚构段落',{exact:true}).waitFor();
    const injectRole=page.getByLabel('角色卡注入',{exact:true});
    assert.equal(await injectRole.isChecked(),false);
    await injectRole.click();
    await page.getByText(/角色卡注入设置已保存/).first().waitFor();
    assert.equal(personalFixture.role.panel({action:'read'}).policy.enabled,true);
    assert.ok(await injectRole.isChecked());
    await injectRole.click();
    await page.waitForFunction(()=>[...document.querySelectorAll('label')].some(l=>
      l.textContent==='角色卡注入'&&!l.querySelector('input').checked&&!l.querySelector('input').disabled));
    assert.equal(personalFixture.role.panel({action:'read'}).policy.enabled,false);
    const current=personalFixture.role.tool({action:'read'});
    assert.equal(current.card.sections[0].editable,true);
    await button('编辑章节与权限').click();
    await page.getByPlaceholder('正文（无需标题）').fill('修订示例');
    await button('保存修订').click();
    await page.getByText('修订示例',{exact:true}).waitFor();
    await page.getByRole('tab',{name:'版本历史'}).click();
    await page.getByRole('button',{name:'对比',exact:true}).last().click();
    await button('仅恢复该节正文').click();
    await page.getByRole('tab',{name:'人格与设定'}).click();
    await page.getByText('虚构段落',{exact:true}).waitFor();
    await button('暂停自主修改').click();
    await button('恢复自主修改').waitFor();
    assert.equal(personalFixture.role.tool({action:'read'}).paused,true);
    personalFixture.works.saveText({title:'虚构便条',text:'示例内容',project:'演示'});
    await button('数据目录').click();
    // 前面的角色卡操作已经创建 persona，预览不得新增个人档案。
    const notesBefore=personalFixture.personal.list({category:'notes'}).items;
    await button('从作品库导入').click();
    await page.getByLabel('演示/虚构便条.md').check();
    await page.getByLabel('目标分类').selectOption('notes');
    await button('预览导入').click();
    await button('确认复制 1 项').waitFor();
    assert.deepEqual(personalFixture.personal.list({category:'notes'}).items,notesBefore);
    await button('确认复制 1 项').click();
    await page.getByText('已保存 1',{exact:true}).waitFor();
    await button('完成').click();
    const [imported]=personalFixture.personal.list({category:'notes'}).items;
    assert.equal(personalFixture.personal.read({id:imported.id}).text,'示例内容');
    await button('角色卡').click();
    await button('恢复自主修改').click();
    await button('暂停自主修改').waitFor();
    const draft=personalFixture.personal.save({category:'cards',title:'虚构自述',text:'示例内容'.repeat(16)}).item;
    const {card,version}=personalFixture.role.tool({action:'read'});
    const args={version,section:card.sections[0].id,publish:{cardId:card.id,id:draft.id,version:1}};
    const {proof}=personalFixture.role.tool({action:'previewPublish',...args});
    assert.ok(personalFixture.role.tool({action:'publish',...args,proof}).ok);
    await button('重新读取').click();
    await page.getByText('自述卡「虚构自述 v1」',{exact:true}).waitFor();
    await page.getByRole('tab',{name:'版本历史'}).click();
    await page.getByRole('button',{name:'对比',exact:true}).last().click();
    await button('恢复该节正文与关联').click();
    await page.getByRole('tab',{name:'人格与设定'}).click();
    await page.getByText('虚构段落',{exact:true}).waitFor();
    assert.equal(personalFixture.role.tool({action:'read'}).card.sections[0].published,undefined);
    await button('运行日志').click();
    assert.equal(await button('运行日志').evaluate(el=>el.nextElementSibling.textContent),'角色卡');
    const search=page.getByPlaceholder('按追踪 ID、接口或工具筛选');
    await search.fill('binding');
    await page.getByText(/会话绑定 · 正常/).first().waitFor();
    await search.fill('');
    await page.getByLabel('只看失败和拒绝').check();
    await page.getByText(/接口 · 拒绝/).first().waitFor();
    await page.getByLabel('只看失败和拒绝').uncheck();
    await button('刷新日志').click();
    await page.getByRole('button',{name:/^[a-f0-9-]{36}$/}).first().click();
    assert.match(await page.getByPlaceholder('按追踪 ID、接口或工具筛选').inputValue(),/^[a-f0-9-]{36}$/);
    assert.deepEqual(await search.evaluate(el=>[el.offsetHeight,getComputedStyle(el).borderRadius]),[30,'6px']);
    const rows=Array.from({length:21},(_,i)=>({ts:Date.now()-i,component:'memory',event:'tool',
      result:i===20?'error':'ok',traceId:'fixture-log-'+i}));
    await page.route('**/panel/logs',route=>route.fulfill({json:{memory:'ok',bridge:'empty',rows}}));
    await search.fill('');
    await button('刷新日志').click();
    await button('fixture-log-0').waitFor();
    assert.equal(await page.getByRole('button',{name:/^fixture-log-/}).count(),10);
    assert.ok(await button('上一页').first().isDisabled());
    await button('下一页').first().click();
    await button('fixture-log-10').waitFor();
    await button('下一页').last().click();
    await button('fixture-log-20').waitFor();
    assert.ok(await button('下一页').first().isDisabled());
    await page.getByLabel('只看失败和拒绝').check();
    await page.getByText('共 1 条 · 第 1 / 1 页',{exact:true}).waitFor();
    await page.getByLabel('只看失败和拒绝').uncheck();
    await button('下一页').first().click();
    await button('刷新日志').click();
    await button('fixture-log-0').waitFor();
    await search.fill('no-such-trace');
    await page.getByText('暂无匹配记录').waitFor();
    const legacy=fs.readFileSync(cfg.bridgeConfig,'utf8');
    await button('记忆参数').click();
    await button('导入当前桥接参数').click();
    await page.getByText('正在使用插件保存的记忆参数。').waitFor();
    const promiseMode=page.locator('select:has(option[value="continuous"])');
    const hour=page.getByRole('spinbutton').last();
    assert.equal(await hour.inputValue(),'22');
    await hour.fill('21');
    assert.equal(await promiseMode.inputValue(),'continuous');
    await promiseMode.selectOption('legacy');
    await button('保存').click();
    await page.getByText('已保存 2 项',{exact:false}).waitFor();
    await button('重新读取').click();
    await page.locator('select:has(option[value="legacy"]:checked)').waitFor();
    assert.equal(await hour.inputValue(),'21');
    assert.equal(fs.readFileSync(cfg.bridgeConfig,'utf8'),legacy);
    assert.ok(fs.existsSync(path.join(cfg.dataRoot,'state','memory-settings.json')));
    let now=Date.now()-3*86400000;
    const life=plugin.createMemoryFacade(plugin.resolvePaths(cfg),{binding:createBinding(cfg),clock:()=>now}).autonomy;
    const {intentionId}=life.chat({action:'spark',title:'试着画一张路线图',interest:'虚构交通'});
    await button('独处与兴趣').click();
    await page.getByText('虚构交通',{exact:true}).waitFor();
    await page.getByText('· 初识',{exact:true}).waitFor();
    const checkSpacing=async label=>{
      const action=button(label);
      await action.waitFor();
      const gaps=await action.evaluate(btn=>{
        const a=btn.previousElementSibling.getBoundingClientRect();
        const b=btn.getBoundingClientRect();
        const status=btn.parentElement.nextElementSibling;
        const card=status.getBoundingClientRect();
        const next=status.nextElementSibling.getBoundingClientRect();
        return [b.top>=a.bottom?b.top-a.bottom:b.left-a.right,card.top-b.bottom,next.top-card.bottom];
      });
      assert.deepEqual(gaps,[8,10,10]);
    };
    await checkSpacing('暂停独处');
    await page.getByText('主会话可见内容 · 预览',{exact:true}).waitFor();
    await button('独处设置').click();
    await button('关闭近况同步').click();
    await button('开启近况同步').click();
    await button('关闭近况同步').waitFor();
    await button('开启人格成长').click();
    await button('关闭人格成长').waitFor();
    const {attemptId,revision}=life.claim({personaId:'default',requestId:'growth-ui'});
    life.commit({personaId:'default',attemptId,revision,decision:{action:'progress',kind:'fragment',
      id:intentionId,body:'草图里画了一条河',nextStep:'补画桥梁',trait:{kind:'habit',text:'我习惯先画路线图'}}});
    await page.locator('.dfy-page').getByRole('button',{name:'刷新',exact:true}).click();
    await button('成长与手记').click();
    await page.getByText('习惯 · 观察中',{exact:true}).waitFor();
    page.once('dialog',dialog=>dialog.accept());
    await button('移除这条习惯').click();
    await button('移除这条习惯').waitFor({state:'detached'});
    assert.equal(life.overview().traits.length,0);
    assert.equal(life.status().entries,1);
    await button('独处设置').click();
    await button('开启自我反思').click();
    await button('关闭自我反思').waitFor();
    const writeActivity=(requestId,decision)=>{
      now+=86400000;
      const {attemptId,revision}=life.claim({personaId:'default',requestId});
      life.commit({personaId:'default',attemptId,revision,decision});
    };
    writeActivity('next-ui',{action:'finish',id:intentionId,kind:'fragment',body:'画完了两座桥'});
    writeActivity('review-ui',{action:'review',body:'我发现先画河流更容易确定桥的位置。'});
    await page.locator('.dfy-page').getByRole('button',{name:'刷新',exact:true}).click();
    await button('成长与手记').click();
    await page.locator('summary').filter({hasText:'留下片段 → 完成'}).click();
    await page.getByText('我发现先画河流更容易确定桥的位置。',{exact:true}).waitFor();
    page.once('dialog',dialog=>dialog.accept());
    await button('移除这次回顾').click();
    await button('移除这次回顾').waitFor({state:'detached'});
    assert.equal(life.overview().reviews.length,0);
    assert.equal(life.status().entries,2);
    await button('独处设置').click();
    await page.getByLabel('私聊策略').selectOption('topics');
    await button('开启主动分享').click();
    await button('关闭主动分享').waitFor();
    await button('开启独处建议').click();
    await button('关闭独处建议').waitFor();
    await button('近况与兴趣').click();
    await page.getByText('独处建议 · 已开启',{exact:true}).waitFor();
    await button('暂停独处').click();
    await page.setViewportSize({width:390,height:844});
    await checkSpacing('恢复独处资格');
    await button('独处设置').click();
    await button('关闭自我反思').click();
    await button('开启自我反思').waitFor();
    await button('关闭人格成长').click();
    await button('开启人格成长').waitFor();
    assert.equal(await page.getByLabel('私聊策略').inputValue(),'topics');
    await button('关闭主动分享').click();
    await button('开启主动分享').waitFor();
    await button('关闭独处建议').click();
    await button('开启独处建议').waitFor();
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
