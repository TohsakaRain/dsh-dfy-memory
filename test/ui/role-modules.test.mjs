import test from 'node:test';
import assert from 'node:assert/strict';
import {chromium} from 'playwright-core';
import {preview} from '../../scripts/preview-ui.mjs';

const sections=()=>[
  {id:'s1',title:'身份',text:'固定身份',editable:false,level:2},
  {id:'s2',title:'近况',text:'原始内容',editable:true,level:2},
];
const card=(overrides={})=>({
  id:'card-a',name:'甲卡',modular:true,modules:{safety:'甲卡安全底线',external:'甲卡外部指引'},
  history:[{revision:1,at:1000,by:'owner',sections:sections(),modules:{safety:'甲卡安全底线',external:'甲卡外部指引'}}],
  ...overrides,
});
async function installMock(page,initial){
  await page.addInitScript(initial=>{
    let real=null,seq=0;
    const fx=window.__roles={cards:initial.cards??[],active:initial.active??'card-a',version:'v1',
      calls:[],readOnly:initial.readOnly===true,paused:initial.paused===true,legacy:initial.legacy===true,
      policy:{enabled:initial.enabled===true,bridge:'absent',provider:initial.provider??'plugin',conflict:false},
      binding:{available:true,bound:true,revision:1,id:'chat-a',bridgeId:null,sessions:[
        {id:'chat-a',title:'甲会话'},{id:'chat-b',title:'乙会话'}]},
      holdPost:false,releasePost:null};
    window.confirm=()=>fx.allowConfirm!==false;
    const current=()=>fx.cards.find(c=>c.id===fx.active)??null;
    const bump=()=>{fx.version='v'+(++seq+1);};
    const push=(card,event)=>{card.history.push({revision:card.history.length+1,at:Date.now(),by:'owner',...event});};
    const snapshot=()=>{
      const c=current();
      const card=c?{id:c.id,name:c.name,revision:c.history.at(-1).revision,at:c.history.at(-1).at,
        by:c.history.at(-1).by,sections:c.history.at(-1).sections,modular:c.modular===true,
        modules:c.modular===true?c.modules:{safety:'',external:''}}:null;
      const result={ok:true,version:fx.version,paused:fx.paused,readOnly:fx.readOnly,choices:fx.cards.map(c=>({id:c.id,name:c.name})),
        card,history:c?c.history.slice().reverse().map(v=>({revision:v.revision,at:v.at,by:v.by,
          ...(v.modules?{modules:v.modules}:{})})):[],policy:{...fx.policy},confirmed:null};
      if(!fx.legacy)result.apiVersion=2;
      return result;
    };
    const bad=error=>Response.json({ok:false,error},{status:400});
    const mapped=(card,mapping)=>{
      const removed=new Set(mapping.map(item=>item.section));
      const add={safety:[],external:[]};
      for(const item of mapping){
        const section=card.history.at(-1).sections.find(s=>s.id===item.section);
        add[item.key].push('## '+section.title+'\n\n'+section.text);
      }
      const modules={safety:[card.modules.safety,...add.safety].filter(Boolean).join('\n\n'),
        external:[card.modules.external,...add.external].filter(Boolean).join('\n\n')};
      return {sections:card.history.at(-1).sections.filter(s=>!removed.has(s.id))
        .map(section=>({...section})),modules};
    };
    const handle=body=>{
      fx.calls.push(body);
      const c=current();
      if(body.action==='read')return snapshot();
      if(fx.legacy)return bad('后端不支持');
      if(body.version!==undefined&&body.version!==fx.version)return bad('角色卡或授权已变更，请重新读取');
      if(['setModule','restoreModule','previewModules','migrateModules','previewDelivery','select'].includes(body.action)&&
        body.cardId&&(!c||body.cardId!==c.id))return bad('当前卡已变化，请重新读取');
      if(body.action==='pause'){fx.paused=body.paused===true;bump();return snapshot();}
      if(body.action==='injection'){fx.policy={...fx.policy,enabled:body.enabled===true};bump();return snapshot();}
      if(body.action==='select'){fx.active=body.id;bump();return snapshot();}
      if(body.action==='create'){
        const id='card-'+Math.random().toString(36).slice(2,8);
        const made={id,name:body.name,modular:body.modules!==undefined,modules:body.modules??{safety:'',external:''},
          history:[]};
        push(made,{sections:body.sections.map((s,i)=>({id:'s'+(i+1),...s})),
          ...(made.modular?{modules:made.modules}:{})});
        fx.cards.push(made);fx.active=id;fx.version='v'+(++seq+10);return snapshot();
      }
      if(!c)return bad('尚未配置插件角色卡');
      if(body.action==='edit'){
        c.name=body.name;
        const current=c.history.at(-1);
        push(c,{sections:body.sections.map(s=>({...s})),...(c.modular?{modules:c.modules}:{})});
        bump();return snapshot();
      }
      if(body.action==='setModule'){
        c.modules={...c.modules,[body.key]:body.text};c.modular=true;
        push(c,{sections:c.history.at(-1).sections,modules:c.modules});bump();return snapshot();
      }
      if(body.action==='restoreModule'){
        const old=c.history.find(v=>v.revision===body.revision);
        c.modules={...c.modules,[body.key]:old?.modules?.[body.key]??''};
        push(c,{sections:c.history.at(-1).sections,modules:c.modules});bump();return snapshot();
      }
      if(body.action==='previewModules'){
        const result=mapped(c,body.mapping);
        return {ok:true,version:fx.version,sections:result.sections,modules:result.modules,
          proof:'proof-'+c.id+'-'+c.history.length};
      }
      if(body.action==='migrateModules'){
        const result=mapped(c,body.mapping);c.modular=true;c.modules=result.modules;
        push(c,{sections:result.sections,modules:c.modules,moduleSource:{revision:c.history.at(-1).revision,mapping:body.mapping}});
        bump();return snapshot();
      }
      if(body.action==='previewDelivery'){
        return {ok:true,version:fx.version,provider:fx.policy.provider,
          body:'**本卡安全底线**\n\n'+c.modules.safety+'\n\n## 身份\n固定身份',
          guide:'内置说明：仅提示已挂载工具。',
          reason:fx.policy.provider==='plugin'?null:'Bridge 正在提供角色卡，插件不重复投递'};
      }
      if(body.action==='diff'){
        const old=c.history.find(v=>v.revision===body.revision);
        const current=c.history.at(-1);
        return {ok:true,changes:[],removed:[],moduleChanges:[
          ...['safety','external'].flatMap(key=>{
            const before=old?.modules?.[key]??null,after=c.modular?(c.modules[key]??''):null;
            return before===after?[]:[{key,before,after}];
          }),
        ]};
      }
      if(body.action==='restoreCard'){
        const old=c.history.find(v=>v.revision===body.revision);
        push(c,{sections:old.sections.map(s=>({...s})),...(c.modular?{modules:c.modules}:{})});
        bump();return snapshot();
      }
      return bad('未模拟该操作');
    };
    const proxy=async(url,opts={})=>{
      const u=new URL(url,location.origin);
      const key=u.pathname.startsWith('/api/dfy-memory/panel/')?u.pathname.slice('/api/dfy-memory/panel/'.length):'';
      const method=opts.method||'GET';
      if(key==='binding')return Response.json({ok:true,...fx.binding});
      if(key==='roles'){
        try{
          const body=JSON.parse(opts.body??'{}');
          if(fx.holdPost&&method==='POST')await new Promise(resolve=>{fx.releasePost=resolve;});
          const result=handle(body);
          return Response.json(result,{status:result.ok===false?400:200});
        }catch{return bad('请求格式错误');}
      }
      if(!real)throw Error('fetch not ready');
      return real(url,opts);
    };
    Object.defineProperty(window,'fetch',{set(fn){real=fn;},get(){return proxy;}});
  },initial);
}
async function open(t,initial,{width=1100,height=1000,openRoles=true}={}){
  const server=await preview();
  t.after(()=>server.close());
  const browser=await chromium.launch({channel:process.env.TEST_BROWSER_CHANNEL||'msedge',headless:true});
  t.after(()=>browser.close());
  const page=await browser.newPage({viewport:{width,height}});
  page.setDefaultTimeout(6000);
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await installMock(page,initial);
  await page.goto(server.origin);
  if(openRoles){
    await page.getByRole('button',{name:'角色卡',exact:true}).click();
    await page.getByRole('heading',{name:'插件角色卡'}).waitFor();
  }
  return {page,errors};
}

test('M10 C44 permission labels say 大肥鱼 and self history is displayed without changing stored values',async t=>{
  const c=card({history:[
    {revision:1,at:1000,by:'owner',sections:sections(),modules:{safety:'甲卡安全底线',external:'甲卡外部指引'}},
    {revision:2,at:2000,by:'self',sections:sections(),modules:{safety:'甲卡安全底线',external:'甲卡外部指引'}},
  ]});
  const {page,errors}=await open(t,{cards:[c],active:c.id});
  assert.doesNotMatch(await page.locator('body').innerText(),/圆子/);
  await page.getByRole('button',{name:'编辑章节与权限',exact:true}).click();
  assert.ok(await page.getByLabel('允许大肥鱼修改').count()>=1);
  await page.getByRole('tab',{name:'版本历史'}).click();
  assert.match(await page.locator('body').innerText(),/大肥鱼/);
  assert.deepEqual(errors,[]);
});

test('M10 C45/C46 empty groups cannot be granted and the last child deletion asks before removing its parent',async t=>{
  const c=card({modular:false,modules:{safety:'',external:''},history:[{revision:1,at:1000,by:'owner',
    sections:[{id:'s1',title:'分组',text:'',editable:false,level:2},
      {id:'s2',title:'子节',text:'子节正文',editable:false,level:3},
      {id:'s3',title:'保留',text:'末尾正文',editable:false,level:2}]}]});
  const {page,errors}=await open(t,{cards:[c],active:c.id});
  await page.getByRole('button',{name:'编辑章节与权限',exact:true}).click();
  const boxes=page.getByLabel('允许大肥鱼修改');
  assert.equal(await boxes.nth(0).isDisabled(),true);
  assert.equal(await boxes.nth(1).isDisabled(),false);
  const remove=page.getByRole('button',{name:'移除章节',exact:true});
  await page.evaluate(()=>{window.__roles.allowConfirm=false;});
  await remove.nth(1).click();
  await page.waitForTimeout(50);
  assert.equal(await page.getByPlaceholder('章节名').count(),3,'取消后保留分组和子节');
  await page.evaluate(()=>{window.__roles.allowConfirm=true;});
  await remove.nth(1).click();
  await page.waitForTimeout(50);
  assert.equal(await page.getByPlaceholder('章节名').count(),1,'确认后同时删除空分组');
  assert.deepEqual(errors,[]);
});

test('M10 C59 empty library creates a four-area card, supports folds/order and keeps section drafts across tabs',async t=>{
  const {page,errors}=await open(t,{cards:[],active:null});
  await page.getByRole('button',{name:'新建插件卡',exact:true}).click();
  await page.getByPlaceholder('卡名').fill('新卡');
  await page.getByPlaceholder('章节名').first().fill('身份');
  await page.getByPlaceholder('正文（无需标题）').first().fill('固定身份');
  await page.getByRole('button',{name:'添加章节',exact:true}).click();
  await page.getByPlaceholder('章节名').nth(1).fill('近况');
  await page.getByPlaceholder('正文（无需标题）').nth(1).fill('第二段');
  await page.getByRole('button',{name:'确认创建并选用',exact:true}).click();
  await page.getByRole('tab',{name:'安全底线'}).waitFor();
  assert.equal(await page.getByRole('tab').count(),4);
  await page.getByRole('tab',{name:'安全底线'}).click();
  await page.getByLabel('安全底线正文').fill('新卡安全底线');
  await page.getByLabel(/我确认保存本卡/).check();
  await page.getByRole('button',{name:'保存安全底线',exact:true}).click();
  await page.waitForFunction(()=>window.__roles.calls.some(body=>body.action==='setModule'));
  // 普通区：排序、折叠和切区草稿保留。
  await page.getByRole('tab',{name:'人格与设定'}).click();
  await page.getByRole('button',{name:'编辑章节与权限',exact:true}).click();
  const titles=()=>page.getByPlaceholder('章节名').evaluateAll(items=>items.map(item=>item.value));
  assert.deepEqual(await titles(),['身份','近况']);
  await page.getByRole('button',{name:'下移',exact:true}).first().click();
  assert.deepEqual(await titles(),['近况','身份']);
  const areas=()=>page.getByPlaceholder('正文（无需标题）').count();
  const before=await areas();
  await page.getByRole('button',{name:'折叠',exact:true}).first().click();
  assert.equal(await areas(),before-1);
  await page.getByRole('button',{name:'展开',exact:true}).first().click();
  await page.getByPlaceholder('正文（无需标题）').nth(1).fill('未保存的切区草稿');
  await page.getByRole('tab',{name:'外部工具'}).click();
  await page.getByRole('tab',{name:'人格与设定'}).click();
  assert.equal(await page.getByPlaceholder('正文（无需标题）').nth(1).inputValue(),'未保存的切区草稿');
  assert.deepEqual(errors,[]);
});

test('M10 C60 module saves are per-domain, preserve the other draft, and history restores one domain',async t=>{
  const c=card({history:[
    {revision:1,at:1000,by:'owner',sections:sections(),modules:{safety:'旧安全底线',external:'旧外部指引'}},
    {revision:2,at:2000,by:'owner',sections:sections(),modules:{safety:'甲卡安全底线',external:'甲卡外部指引'}},
  ]});
  const {page,errors}=await open(t,{cards:[c],active:c.id});
  await page.getByRole('tab',{name:'安全底线'}).click();
  await page.getByLabel('安全底线正文').fill('保存后的安全底线');
  await page.getByLabel(/我确认保存本卡/).check();
  await page.getByRole('button',{name:'保存安全底线',exact:true}).click();
  await page.waitForFunction(()=>window.__roles.calls.some(body=>body.action==='setModule'));
  await page.getByRole('tab',{name:'外部工具'}).click();
  await page.getByLabel('外部工具指引正文').fill('尚未保存的外部草稿');
  await page.getByRole('tab',{name:'安全底线'}).click();
  await page.getByLabel('安全底线正文').fill('第二次安全底线');
  await page.getByLabel(/我确认保存本卡/).check();
  await page.getByRole('button',{name:'保存安全底线',exact:true}).click();
  await page.waitForFunction(()=>window.__roles.calls.filter(body=>body.action==='setModule').length===2);
  await page.getByRole('tab',{name:'外部工具'}).click();
  assert.equal(await page.getByLabel('外部工具指引正文').inputValue(),'尚未保存的外部草稿');
  assert.equal(await page.getByRole('button',{name:'保存外部工具指引',exact:true}).isDisabled(),true);
  await page.getByRole('tab',{name:'版本历史'}).click();
  const diffs=page.getByRole('button',{name:'对比',exact:true});
  await diffs.nth(1).click();
  await page.getByRole('button',{name:'恢复此域',exact:true}).first().click();
  await page.waitForFunction(()=>window.__roles.calls.some(body=>body.action==='restoreModule'));
  assert.ok(await page.evaluate(()=>window.__roles.calls.some(body=>body.action==='restoreModule'&&body.key==='safety')));
  assert.deepEqual(errors,[]);
});

test('M10 C61 injection preview separates provider, candidate and built-in guide without mutation',async t=>{
  const c=card();
  const {page,errors}=await open(t,{cards:[c],active:c.id,provider:'bridge',enabled:true});
  await page.getByRole('button',{name:'生成当前注入预览',exact:true}).click();
  await page.getByText(/Bridge 正在提供角色卡，插件不重复投递/).waitFor();
  assert.match(await page.locator('body').innerText(),/当前提供方：Bridge 优先/);
  assert.match(await page.locator('body').innerText(),/内置说明：仅提示已挂载工具/);
  assert.match(await page.locator('body').innerText(),/候选卡文本（本卡）/);
  assert.equal(await page.evaluate(()=>window.__roles.calls.filter(body=>body.action==='previewDelivery').length),1);
  assert.deepEqual(errors,[]);
});

test('M10 C62 double module save sends once, old backend stays read-only, and binding changes clear drafts',async t=>{
  const c=card();
  const {page,errors}=await open(t,{cards:[c],active:c.id});
  await page.getByRole('tab',{name:'安全底线'}).click();
  await page.getByLabel('安全底线正文').fill('双击只保存一次');
  await page.getByLabel(/我确认保存本卡/).check();
  await page.evaluate(()=>{window.__roles.holdPost=true;});
  const save=page.getByRole('button',{name:/保存安全底线/});
  await save.click();
  await page.waitForFunction(()=>window.__roles.releasePost!==null);
  await save.evaluate(el=>el.click());
  await page.evaluate(()=>window.__roles.releasePost());
  await page.waitForFunction(()=>window.__roles.calls.some(body=>body.action==='setModule'));
  assert.equal(await page.evaluate(()=>window.__roles.calls.filter(body=>body.action==='setModule').length),1);
  await page.getByText('已保存本卡的保护域，未改变角色卡注入设置').waitFor();
  // 旧服务没有 apiVersion：新面板只读并说明升级。
  const legacy=await open(t,{cards:[card()],active:'card-a',legacy:true});
  await legacy.page.getByText(/缺少 apiVersion:2/).waitFor();
  assert.equal(await legacy.page.getByRole('button',{name:'编辑章节与权限',exact:true}).count(),0);
  assert.deepEqual(legacy.errors,[]);
  assert.deepEqual(errors,[]);
});

test('M10 C59/C61 legacy migration previews, cancels without mutation and only commits after confirmation',async t=>{
  const c=card({modular:false,modules:{safety:'',external:''},history:[{revision:1,at:1000,by:'owner',
    sections:[{id:'s1',title:'身份',text:'固定身份',editable:false},
      {id:'s2',title:'可迁移',text:'迁移正文',editable:true}]}]});
  const {page,errors}=await open(t,{cards:[c],active:c.id});
  await page.getByLabel('迁移目标 可迁移').selectOption('safety');
  await page.getByRole('button',{name:'预览迁移差异',exact:true}).click();
  await page.getByText(/迁移后普通章节 1 节/).waitFor();
  assert.equal(await page.evaluate(()=>window.__roles.calls.some(body=>body.action==='migrateModules')),false);
  await page.getByRole('button',{name:'取消迁移',exact:true}).click();
  assert.equal(await page.getByText(/迁移后普通章节/).count(),0);
  await page.getByLabel('迁移目标 可迁移').selectOption('safety');
  await page.getByRole('button',{name:'预览迁移差异',exact:true}).click();
  await page.getByRole('button',{name:'确认迁移',exact:true}).click();
  await page.waitForFunction(()=>window.__roles.calls.some(body=>body.action==='migrateModules'));
  await page.getByRole('tab',{name:'安全底线'}).click();
  assert.equal(await page.getByLabel('安全底线正文').count(),1);
  assert.deepEqual(errors,[]);
});

test('M10 C63 narrow keyboard-accessible tabs do not overflow and pause does not change personal archive display',async t=>{
  const c=card({name:'很长的角色卡名称'.repeat(10)});
  const {page,errors}=await open(t,{cards:[c],active:c.id,paused:true},{width:390,height:900});
  const tab=page.getByRole('tab',{name:'安全底线'});
  await tab.focus();
  await page.keyboard.press('Enter');
  await page.getByLabel('安全底线正文').waitFor();
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  assert.equal(await page.getByRole('button',{name:'编辑章节与权限',exact:true}).count(),1,'暂停只限制自主修改');
  assert.deepEqual(errors,[]);
});
