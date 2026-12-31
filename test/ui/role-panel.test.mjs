import test from 'node:test';
import assert from 'node:assert/strict';
import {chromium} from 'playwright-core';
import {build} from 'esbuild';
import {preview} from '../../scripts/preview-ui.mjs';

// 浏览器夹具：真实预览页 + 仅替换绑定/角色卡两个接口，其余仍走既有虚构数据。
async function installAppMock(page){
  await page.addInitScript(()=>{
    const initialView=()=>({paused:false,readOnly:false,
      policy:{enabled:false,bridge:'absent',provider:'none',conflict:false},confirmed:null});
    const makeCard=(id,name,at,sections)=>({
      version:'V-'+id.split('-').pop().toUpperCase()+'1',view:initialView(),
      card:{id,name,revision:1,at,by:'owner',sections},
      history:[{revision:1,at,by:'owner',sections:sections.map(section=>({...section}))}],
    });
    const cards={
      'chat-a':makeCard('card-a','甲卡',1000,[{id:'a1',title:'身份',text:'甲卡正文一',editable:false}]),
      'chat-b':makeCard('card-b','乙卡',2000,[{id:'b1',title:'身份',text:'乙卡正文一',editable:false},
        {id:'b2',title:'近况',text:'乙卡正文二',editable:true}]),
      'chat-c':makeCard('card-c','丙卡',3000,[{id:'c1',title:'身份',text:'丙卡正文一',editable:false},
        {id:'c2',title:'近况',text:'丙卡正文二',editable:false}]),
    };
    const fx=window.__fx={
      binding:{available:true,bound:true,revision:1,id:'chat-a',bridgeId:null,hint:'',sessions:[
        {id:'chat-a',title:'甲会话'},{id:'chat-b',title:'乙会话'},{id:'chat-c',title:'丙会话'}]},
      cards,calls:[],plan:[],held:[],events:0,overrides:{},omit:[],
    };
    window.addEventListener('dfy-binding-change',()=>fx.events++);
    const snapshot=id=>{
      const c=cards[id];
      const card=c?{...c.card,modular:c.card.modular===true,modules:c.card.modules??{safety:'',external:''}}:null;
      const base=c?{ok:true,apiVersion:2,version:c.version,paused:c.view.paused,readOnly:c.view.readOnly,
        choices:[{id:c.card.id,name:c.card.name}],card,history:c.history.slice().reverse(),
        policy:{...c.view.policy},confirmed:c.view.confirmed}
        :{ok:true,apiVersion:2,version:'V-empty',paused:false,readOnly:false,choices:[],card:null,
          policy:{enabled:false,bridge:'absent',provider:'none',conflict:false},confirmed:null};
      const result={...base,...fx.overrides};
      for(const key of fx.omit)delete result[key];
      return result;
    };
    const stale=()=>({ok:false,error:'角色卡或授权已变更，请重新读取'});
    const bump=c=>{c.version='V'+Math.random().toString(36).slice(2,8);};
    function roles(body){
      const c=cards[fx.binding.id];
      if(body.action==='read')return c?snapshot(fx.binding.id):{ok:false,error:'尚未配置插件角色卡'};
      if(!c)return {ok:false,error:'尚未配置插件角色卡'};
      if(body.version!==undefined&&body.version!==c.version)return stale();
      if(body.action==='edit'){
        bump(c);
        const sections=body.sections.map(s=>({id:s.id,title:s.title,text:s.text,editable:s.editable}));
        c.card={...c.card,name:body.name??c.card.name,revision:c.card.revision+1,sections};
        c.history.push({revision:c.card.revision,at:Date.now(),by:'owner',
          sections:sections.map(section=>({...section}))});
        return snapshot(fx.binding.id);
      }
      if(body.action==='pause'){bump(c);c.view.paused=body.paused===true;return snapshot(fx.binding.id);}
      if(body.action==='injection'){bump(c);c.view.policy={...c.view.policy,enabled:body.enabled===true};
        return snapshot(fx.binding.id);}
      if(body.action==='diff')return {ok:true,changes:[],removed:[]};
      if(body.action==='restoreCard'){
        const old=c.history.find(entry=>entry.revision===body.revision);
        if(!old||!old.sections)return {ok:false,error:'未找到版本'};
        bump(c);
        const sections=old.sections.map(section=>({...section}));
        c.card={...c.card,revision:c.card.revision+1,sections};
        c.history.push({revision:c.card.revision,at:Date.now(),by:'owner',
          sections:sections.map(section=>({...section}))});
        return snapshot(fx.binding.id);
      }
      return {ok:false,error:'未模拟该操作'};
    }
    let real=null;
    Object.defineProperty(window,'fetch',{set(fn){real=fn;},get(){
      return async (url,opts={})=>{
        const u=new URL(url,location.origin);
        const key=u.pathname.startsWith('/api/dfy-memory/panel/')?u.pathname.slice('/api/dfy-memory/panel/'.length):'';
        const method=opts.method||'GET';
        if(key==='binding'){
          if(method==='GET'){
            fx.calls.push(['binding','GET']);
            return Response.json({ok:true,...fx.binding});
          }
          const body=JSON.parse(opts.body);
          fx.calls.push(['binding','POST',body]);
          if(body.revision!==fx.binding.revision)return Response.json({ok:false,error:'绑定失败，请核对 ID、配置及版本并刷新'},{status:409});
          fx.binding={...fx.binding,id:body.chatSessionId,bound:!!body.chatSessionId,revision:fx.binding.revision+1};
          return Response.json({ok:true,...fx.binding});
        }
        if(key==='roles'){
          const body=JSON.parse(opts.body);
          fx.calls.push(['roles',body]);
          const plan=fx.plan.length?fx.plan.shift():{};
          const send=()=>{const r=roles(body);return r.ok?Response.json(r):Response.json(r,{status:400});};
          if(plan.kind==='failRead')return Response.json({ok:false,error:'模拟读取故障'},{status:500});
          if(plan.kind==='stale')return Response.json({ok:false,error:'角色卡或授权已变更，请重新读取'},{status:400});
          if(plan.kind==='hold')return await new Promise(resolve=>{fx.held.push({release:()=>resolve(send())});});
          if(plan.kind==='dropAfterWrite'){roles(body);throw new TypeError('Failed to fetch');}
          return send();
        }
        return real(url,opts);
      };
    }});
  });
}

const labels=page=>page.evaluate(()=>window.__fx.calls);
const readCount=async page=>(await labels(page)).filter(([kind,body])=>kind==='roles'&&body.action==='read').length;
async function readNow(page){
  const before=await readCount(page);
  await page.getByRole('button',{name:'重新读取',exact:true}).click();
  await page.waitForFunction(count=>window.__fx.calls
    .filter(([kind,body])=>kind==='roles'&&body.action==='read').length===count+1,before);
  await page.waitForTimeout(60);
}

test('C06 role page drops stale card on binding change and auto-reads only valid bindings',async t=>{
  const browser=await chromium.launch({channel:process.env.TEST_BROWSER_CHANNEL||'msedge',headless:true});
  t.after(()=>browser.close());
  const server=await preview();
  t.after(()=>server.close());
  const page=await browser.newPage({viewport:{width:1000,height:900}});
  page.setDefaultTimeout(6000);
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await installAppMock(page);
  await page.goto(server.origin);
  await page.getByText('已绑定',{exact:true}).waitFor();
  await page.getByRole('button',{name:'角色卡',exact:true}).click();
  await page.getByText('甲卡正文一').waitFor();
  assert.equal(await readCount(page),1);
  assert.equal(await page.evaluate(()=>window.__fx.events),0);

  // 另一个客户端把绑定改到乙；本页 GET 刷新后立即清旧视图并只自动读一次。
  await page.evaluate(()=>{
    window.__fx.binding={...window.__fx.binding,id:'chat-b',bound:true,revision:window.__fx.binding.revision+1};
  });
  await page.getByRole('button',{name:'刷新会话',exact:true}).click();
  await page.getByText('乙卡正文一').waitFor();
  assert.equal(await page.getByText('甲卡正文一').count(),0);
  assert.equal(await readCount(page),2);
  assert.equal(await page.evaluate(()=>window.__fx.events),0);

  // 页面内直接换绑到丙：POST 成功同样只通知一次，旧卡不再可见。
  await page.getByRole('button',{name:'选择会话',exact:true}).click();
  await page.getByRole('button',{name:/丙会话/}).click();
  await page.getByRole('button',{name:'确认换绑',exact:true}).click();
  await page.getByText('丙卡正文一').waitFor();
  assert.equal(await page.getByText('乙卡正文一').count(),0);
  assert.equal(await readCount(page),3);
  assert.equal(await page.evaluate(()=>window.__fx.events),1);

  // 同绑定切标签与刷新不丢草稿，也不重复读取；GET 刷新不触发聊天观察器事件。
  await page.getByRole('button',{name:'编辑章节与权限',exact:true}).click();
  await page.getByText('编辑基础卡',{exact:true}).waitFor();
  const textarea=page.getByPlaceholder('正文（无需标题）').first();
  await textarea.fill('草稿里的修改');
  await page.getByRole('button',{name:'注入',exact:true}).click();
  await page.getByRole('button',{name:'角色卡',exact:true}).click();
  assert.equal(await textarea.inputValue(),'草稿里的修改');
  assert.equal(await readCount(page),3);
  await page.getByRole('button',{name:'刷新会话',exact:true}).click();
  await page.waitForFunction(()=>window.__fx.calls.filter(([kind,method])=>kind==='binding'&&method==='GET').length===3);
  await page.waitForTimeout(80);
  assert.equal(await textarea.inputValue(),'草稿里的修改');
  assert.equal(await readCount(page),3);
  assert.equal(await page.evaluate(()=>window.__fx.events),1);

  // 解绑：清掉旧卡和草稿，不发起读取；重新绑回同一 ID 的新代次再自动读一次。
  await page.getByRole('button',{name:'解除绑定',exact:true}).click();
  await page.getByRole('button',{name:'确认解绑',exact:true}).click();
  await page.waitForFunction(()=>window.__fx.binding.bound===false);
  await page.getByText('未绑定',{exact:true}).first().waitFor();
  await page.waitForTimeout(120);
  assert.equal(await page.getByText('丙卡正文一').count(),0);
  assert.equal(await page.getByText('草稿里的修改').count(),0);
  assert.equal(await readCount(page),3);
  assert.equal(await page.evaluate(()=>window.__fx.events),2);

  await page.getByRole('button',{name:'选择会话',exact:true}).click();
  await page.getByRole('button',{name:/丙会话/}).click();
  await page.getByRole('button',{name:'确认绑定',exact:true}).click();
  await page.getByText('丙卡正文一').waitFor();
  assert.equal(await readCount(page),4);
  assert.equal(await page.evaluate(()=>window.__fx.events),3);
  assert.equal(await page.getByText('编辑基础卡').count(),0);
  assert.deepEqual(errors,[]);
});

async function hookHarness(){
  const result=await build({
    stdin:{contents:[
      "import React from 'react';",
      "import {createRoot} from 'react-dom/client';",
      "import {useRoles} from './ui/pages/roles.js';",
      'function Harness(){',
      '  const [busy,setBusy]=React.useState(false);',
      "  const [err,setErr]=React.useState('');",
      "  const [msg,setMsg]=React.useState('');",
      "  const roles=useRoles({tab:'roles',jpost:window.__jpost,setErr,setMsg,flash:setMsg,busy,setBusy,initial:window.__initial});",
      '  window.__hook={roles,busy,err,msg};',
      "  return React.createElement('div',{id:'harness'},roles.renderRoles(),",
      "    React.createElement('div',{id:'meta'},JSON.stringify({busy,err,msg})));",
      '}',
      "createRoot(document.getElementById('panel')).render(React.createElement(Harness));",
    ].join('\n'),resolveDir:process.cwd(),loader:'js'},
    bundle:true,write:false,format:'iife',platform:'browser',minify:false,
    define:{'process.env.NODE_ENV':'"production"'},
  });
  const js=result.outputFiles[0].text.replaceAll('</script','<\\/script');
  return '<!doctype html><html><body><div id="panel"></div><script>'+js+'</script></body></html>';
}

const snapshot=(id,name,text,revision=1)=>({ok:true,apiVersion:2,version:'V-'+id+'-'+revision,paused:false,readOnly:false,
  choices:[{id,name}],card:{id,name,revision,at:1000,by:'owner',modular:false,modules:{safety:'',external:''},
    sections:[{id:id+'s1',title:'身份',text,editable:false},{id:id+'s2',title:'近况',text:'原文',editable:true}]},
  history:[{revision,at:1000,by:'owner'}],
  policy:{enabled:false,bridge:'absent',provider:'none',conflict:false},confirmed:null});

test('C07 stale role successes and failures are ignored; double-click save sends one request',async t=>{
  const browser=await chromium.launch({channel:process.env.TEST_BROWSER_CHANNEL||'msedge',headless:true});
  t.after(()=>browser.close());
  const page=await browser.newPage({viewport:{width:1000,height:900}});
  page.setDefaultTimeout(6000);
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.addInitScript(()=>{
    window.__pending=[];
    window.__initial={available:true,bound:true,revision:1,id:'chat-a',sessions:[]};
    window.__jpost=(p,body)=>new Promise((resolve,reject)=>{
      window.__pending.push({p,body,resolve,reject});
    });
  });
  const html=await hookHarness();
  await page.route('http://role-harness.invalid/',route=>route.fulfill({contentType:'text/html',body:html}));
  await page.goto('http://role-harness.invalid/');
  const total=()=>page.evaluate(()=>window.__pending.length);
  const meta=()=>page.evaluate(()=>JSON.parse(document.getElementById('meta').textContent));
  const visible=()=>page.locator('#harness').innerText();
  const release=(index,value)=>page.evaluate(([i,v])=>{window.__pending[i].resolve(v);},[index,value]);
  const reject=(index,message)=>page.evaluate(([i,m])=>{window.__pending[i].reject(new Error(m));},[index,message]);

  // 首读自动发起，暂挂旧读。
  await page.waitForFunction(()=>window.__pending.length===1);
  const first=await page.evaluate(()=>window.__pending[0].body);
  assert.equal(first.action,'read');
  assert.equal(first.version,undefined);
  assert.equal((await meta()).busy,true);

  // 新代次：旧请求失效，新读发起；释放旧成功不显示数据，也不解锁新请求。
  await page.evaluate(()=>window.__hook.roles.onBindingSnapshot({available:true,bound:true,revision:2,id:'chat-b',sessions:[]}));
  await page.waitForFunction(()=>window.__pending.length===2);
  assert.equal((await page.evaluate(()=>window.__pending[1].body)).action,'read');
  await release(0,snapshot('chat-a','甲卡','旧卡正文不应显示'));
  await page.waitForTimeout(80);
  assert.doesNotMatch(await visible(),/旧卡正文不应显示/);
  assert.equal((await meta()).busy,true);
  assert.equal((await meta()).err,'');
  await release(1,snapshot('chat-b','乙卡','乙卡正文'));
  await page.getByText('乙卡正文').waitFor();
  assert.equal((await meta()).busy,false);
  assert.equal((await meta()).err,'');

  // 旧失败：不显示错误、不改变当前忙态；新读成功后正常显示。
  await page.getByRole('button',{name:'重新读取',exact:true}).click();
  await page.waitForFunction(()=>window.__pending.length===3);
  await page.evaluate(()=>window.__hook.roles.onBindingSnapshot({available:true,bound:true,revision:3,id:'chat-c',sessions:[]}));
  await page.waitForFunction(()=>window.__pending.length===4);
  await reject(2,'旧失败不应显示');
  await page.waitForTimeout(80);
  assert.equal((await meta()).err,'');
  assert.equal((await meta()).busy,true);
  assert.doesNotMatch(await visible(),/旧失败不应显示/);
  await release(3,snapshot('chat-c','丙卡','丙卡正文'));
  await page.getByText('丙卡正文').waitFor();
  assert.equal((await meta()).busy,false);

  // 先释放旧成功、后释放新成功：旧结果与提示均无效。
  await page.getByRole('button',{name:'重新读取',exact:true}).click();
  await page.waitForFunction(()=>window.__pending.length===5);
  await page.evaluate(()=>window.__hook.roles.onBindingSnapshot({available:true,bound:true,revision:4,id:'chat-a',sessions:[]}));
  await page.waitForFunction(()=>window.__pending.length===6);
  await release(5,snapshot('chat-a','甲卡','新成功正文',2));
  await page.getByText('新成功正文').waitFor();
  assert.equal((await meta()).busy,false);
  await release(4,snapshot('chat-b','乙卡','过期成功正文'));
  await page.waitForTimeout(80);
  assert.match(await visible(),/新成功正文/);
  assert.doesNotMatch(await visible(),/过期成功正文/);
  assert.equal((await meta()).busy,false);

  // 同一任务内双击保存只发一个写请求；旧写成功在换代后不显示结果或成功提示。
  await page.getByRole('button',{name:'编辑章节与权限',exact:true}).click();
  const before=await total();
  await page.evaluate(()=>{
    const button=[...document.querySelectorAll('button')].find(el=>el.textContent==='保存修订');
    button.click();button.click();
  });
  await page.waitForFunction(n=>window.__pending.length===n+1,before);
  await page.waitForTimeout(80);
  assert.equal(await total(),before+1);
  const edit=await page.evaluate(n=>window.__pending[n].body,before);
  assert.equal(edit.action,'edit');
  assert.equal(edit.version,'V-chat-a-2');
  await page.evaluate(()=>window.__hook.roles.onBindingSnapshot({available:true,bound:true,revision:5,id:'chat-b',sessions:[]}));
  await page.waitForFunction(n=>window.__pending.length===n+2,before);
  await release(before,snapshot('chat-a','甲卡','旧保存结果',3));
  await page.waitForTimeout(80);
  assert.doesNotMatch(await visible(),/旧保存结果/);
  assert.equal((await meta()).msg,'');
  assert.equal((await meta()).busy,true);
  await release(before+1,snapshot('chat-b','乙卡','乙卡最新正文',2));
  await page.getByText('乙卡最新正文').waitFor();
  assert.equal((await meta()).busy,false);
  assert.equal((await meta()).msg,'');
  assert.deepEqual(errors,[]);
});

test('C08 retry after failed first read, draft and token retention, dropped response and other page drafts',async t=>{
  const browser=await chromium.launch({channel:process.env.TEST_BROWSER_CHANNEL||'msedge',headless:true});
  t.after(()=>browser.close());
  const server=await preview();
  t.after(()=>server.close());
  const page=await browser.newPage({viewport:{width:1000,height:900}});
  page.setDefaultTimeout(6000);
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await installAppMock(page);
  await page.goto(server.origin);
  await page.getByText('已绑定',{exact:true}).waitFor();

  // 首读失败：只提示，不自动重试；手动重试成功。
  await page.evaluate(()=>{window.__fx.plan=[{kind:'failRead'}];});
  await page.getByRole('button',{name:'角色卡',exact:true}).click();
  await page.getByText('HTTP 500：模拟读取故障').waitFor();
  await page.waitForTimeout(200);
  assert.equal(await readCount(page),1);
  assert.equal(await page.getByText('甲卡正文一').count(),0);
  await page.getByRole('button',{name:'重新读取',exact:true}).click();
  await page.getByText('甲卡正文一').waitFor();
  assert.equal(await readCount(page),2);

  // 其他页草稿保留；普通切页返回不重复读取，草稿不被清。
  await page.getByRole('button',{name:'记忆参数',exact:true}).click();
  const spin=page.getByRole('spinbutton').first();
  await spin.fill('6');
  await page.getByRole('button',{name:'数据目录',exact:true}).click();
  await page.getByRole('button',{name:'角色卡',exact:true}).click();
  await page.getByRole('button',{name:'编辑章节与权限',exact:true}).click();
  const textarea=page.getByPlaceholder('正文（无需标题）').first();
  await textarea.fill('第一稿');
  await page.getByRole('button',{name:'注入',exact:true}).click();
  await page.getByRole('button',{name:'记忆参数',exact:true}).click();
  assert.equal(await spin.inputValue(),'6');
  await page.getByRole('button',{name:'注入',exact:true}).click();
  await page.getByRole('button',{name:'角色卡',exact:true}).click();
  assert.equal(await textarea.inputValue(),'第一稿');
  assert.equal(await readCount(page),2);

  // 同绑定刷新不清草稿、不重读。
  await page.getByRole('button',{name:'刷新会话',exact:true}).click();
  await page.waitForFunction(()=>window.__fx.calls.filter(([kind,method])=>kind==='binding'&&method==='GET').length===2);
  await page.waitForTimeout(80);
  assert.equal(await textarea.inputValue(),'第一稿');
  assert.equal(await readCount(page),2);

  // 令牌失效：提示核对，保留草稿与原令牌；取消草稿后重读拿到新版本。
  await page.evaluate(()=>{window.__fx.plan=[{kind:'stale'}];});
  await page.getByRole('button',{name:'保存修订',exact:true}).click();
  await page.getByText(/HTTP 400：角色卡或授权已变更，请重新读取/).waitFor();
  assert.equal(await textarea.inputValue(),'第一稿');
  let lastEdit=(await labels(page)).filter(([kind,body])=>kind==='roles'&&body.action==='edit').at(-1)[1];
  assert.equal(lastEdit.version,'V-A1');
  await page.getByRole('button',{name:'取消',exact:true}).click();
  await page.evaluate(()=>{
    const c=window.__fx.cards['chat-a'];
    c.version='V-A9';
    c.card={...c.card,revision:2,sections:c.card.sections.map(s=>s.id==='a1'?{...s,text:'外部新版本正文'}:s)};
  });
  await page.getByRole('button',{name:'重新读取',exact:true}).click();
  await page.getByText('外部新版本正文').waitFor();
  assert.equal((await page.evaluate(()=>window.__fx.calls.filter(([k,b])=>k==='roles'&&b.action==='read').length)),3);

  // 服务器已写但响应断开：不自动重试，不换令牌；取消并重读能看到已写内容。
  await page.getByRole('button',{name:'编辑章节与权限',exact:true}).click();
  const box=page.getByPlaceholder('正文（无需标题）').first();
  await box.fill('服务器已写正文');
  await page.evaluate(()=>{window.__fx.plan=[{kind:'dropAfterWrite'}];});
  const editsBefore=(await labels(page)).filter(([kind,body])=>kind==='roles'&&body.action==='edit').length;
  await page.getByRole('button',{name:'保存修订',exact:true}).click();
  await page.getByText('Failed to fetch').waitFor();
  await page.waitForTimeout(150);
  assert.equal(await box.inputValue(),'服务器已写正文');
  assert.equal((await labels(page)).filter(([kind,body])=>kind==='roles'&&body.action==='edit').length,editsBefore+1);
  await page.getByRole('button',{name:'取消',exact:true}).click();
  await page.getByRole('button',{name:'重新读取',exact:true}).click();
  await page.getByText('服务器已写正文').waitFor();
  assert.equal((await labels(page)).filter(([kind,body])=>kind==='roles'&&body.action==='edit').length,editsBefore+1);

  // 角色请求在途时组合忙态生效（Header 刷新禁用），结束时恢复。
  await page.evaluate(()=>{window.__fx.plan=[{kind:'hold'}];});
  await page.getByRole('button',{name:'重新读取',exact:true}).click();
  await page.waitForFunction(()=>window.__fx.held.length===1);
  assert.equal(await page.getByRole('button',{name:'刷新',exact:true}).isDisabled(),true);
  await page.evaluate(()=>window.__fx.held.shift().release());
  await page.waitForFunction(()=>window.__fx.held.length===0);
  await page.waitForTimeout(80);
  assert.equal(await page.getByRole('button',{name:'刷新',exact:true}).isDisabled(),false);
  assert.deepEqual(errors,[]);
});

test('C09 describeRoleAccess orders reasons and never infers writability from missing fields',async t=>{
  const browser=await chromium.launch({channel:process.env.TEST_BROWSER_CHANNEL||'msedge',headless:true});
  t.after(()=>browser.close());
  const result=await build({
    stdin:{contents:"import {describeRoleAccess} from './ui/pages/roles.js';window.__describeRoleAccess=describeRoleAccess;",
      resolveDir:process.cwd(),loader:'js'},
    bundle:true,write:false,format:'iife',platform:'browser',minify:true,
    define:{'process.env.NODE_ENV':'"production"'},
  });
  const js=result.outputFiles[0].text.replaceAll('</script','<\\/script');
  const page=await browser.newPage();
  await page.route('http://role-fn.invalid/',route=>route.fulfill({contentType:'text/html',
    body:'<!doctype html><div id="panel"></div><script>'+js+'</script>'}));
  await page.goto('http://role-fn.invalid/');
  const call=(data,section)=>page.evaluate(([d,s])=>window.__describeRoleAccess(d,s),[data,section]);
  assert.equal(await call(null,{editable:true}),'尚未读取角色卡');
  // 只读 → 暂停 → 未授权 → 允许自主修改，前项优先。
  assert.equal(await call({readOnly:true,paused:true},{editable:false}),'当前不可自主修改：只读模式');
  assert.equal(await call({readOnly:true,paused:false},{editable:true}),'当前不可自主修改：只读模式');
  assert.equal(await call({readOnly:false,paused:true},{editable:false}),'当前不可自主修改：自主修改已暂停');
  assert.equal(await call({readOnly:false,paused:true},{editable:true}),'当前不可自主修改：自主修改已暂停');
  assert.equal(await call({readOnly:false,paused:false},{editable:false}),'当前不可自主修改：章节未授权');
  assert.equal(await call({paused:false},{}),'当前不可自主修改：章节未授权');
  assert.equal(await call({paused:false},{editable:null}),'当前不可自主修改：章节未授权');
  assert.equal(await call({paused:false},{editable:false}),'当前不可自主修改：章节未授权');
  assert.equal(await call({readOnly:false,paused:false},{editable:true}),'当前允许大肥鱼自主修改');
});

test('C09 role page shows saved grant separately from current reason; read-only hides write entries',async ctx=>{
  const browser=await chromium.launch({channel:process.env.TEST_BROWSER_CHANNEL||'msedge',headless:true});
  ctx.after(()=>browser.close());
  const server=await preview();
  ctx.after(()=>server.close());
  const page=await browser.newPage({viewport:{width:1000,height:900}});
  page.setDefaultTimeout(6000);
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.addInitScript(()=>{window.confirm=()=>true;});
  await installAppMock(page);
  await page.goto(server.origin);
  await page.getByText('已绑定',{exact:true}).waitFor();
  await page.getByRole('button',{name:'角色卡',exact:true}).click();
  await page.getByText('甲卡正文一').waitFor();
  const text=()=>page.locator('.dfy-page').innerText();
  let t=await text();
  assert.match(t,/插件正式卡「甲卡」 · 修订 1/);
  assert.match(t,/用户专属（未授权）/);
  assert.match(t,/当前不可自主修改：章节未授权/);
  assert.match(t,/当前没有任何允许大肥鱼自主修改的章节。开放步骤：编辑章节与权限 → 允许大肥鱼修改 → 保存修订 → 重新读取。/);
  assert.equal(await page.locator('.dfy-page fieldset input[type=checkbox]').count(),0);
  const injection=page.locator('.dfy-page label',{hasText:'角色卡注入'}).locator('input[type=checkbox]');
  assert.equal(await injection.count(),1);
  assert.equal(await injection.isChecked(),false);
  assert.equal((await labels(page)).filter(([kind,body])=>kind==='roles'&&body.action==='edit').length,0);
  assert.equal(await page.getByText('角色卡注入',{exact:true}).count(),1);

  // 两节都未授权：提示仍显示；编辑草稿初始不勾选，用户显式勾选并保存后才生效。
  await page.evaluate(()=>{
    const c=window.__fx.cards['chat-a'];
    const sections=[{id:'a1',title:'身份',text:'身份正文',editable:false},
      {id:'a2',title:'近况',text:'近况正文',editable:false}];
    c.card={...c.card,revision:1,name:'甲卡',sections};
    c.history=[{revision:1,at:1000,by:'owner',sections:sections.map(s=>({...s}))}];
  });
  await readNow(page);
  t=await text();
  assert.equal((t.match(/当前不可自主修改：章节未授权/g)||[]).length,2);
  await page.getByRole('button',{name:'编辑章节与权限',exact:true}).click();
  const checks=page.locator('.dfy-page input[type=checkbox]');
  assert.equal(await checks.count(),2);
  assert.deepEqual(await checks.evaluateAll(items=>items.map(el=>el.checked)),[false,false]);
  // 打开草稿不会自动授权：此刻仍没有 edit/pause 请求，草稿可以取消。
  assert.equal((await labels(page)).filter(([kind,body])=>kind==='roles'&&body.action!=='read').length,0);
  await checks.nth(1).check();
  await page.getByRole('button',{name:'保存修订',exact:true}).click();
  await page.getByText('大肥鱼可改（已授权）').waitFor();
  t=await text();
  assert.match(t,/插件正式卡「甲卡」 · 修订 2/);
  assert.equal((t.match(/大肥鱼可改（已授权）/g)||[]).length,1);
  assert.equal((t.match(/用户专属（未授权）/g)||[]).length,1);
  assert.match(t,/当前允许大肥鱼自主修改/);
  assert.match(t,/当前不可自主修改：章节未授权/);
  assert.doesNotMatch(t,/当前没有任何允许大肥鱼自主修改的章节/);
  const edits=(await labels(page)).filter(([kind,body])=>kind==='roles'&&body.action==='edit');
  assert.equal(edits.length,1);
  assert.deepEqual(edits[0][1].sections.map(s=>s.editable),[false,true]);

  // 暂停：保存的已授权不变，但当前原因变为暂停。
  await page.getByRole('button',{name:'暂停自主修改',exact:true}).click();
  await page.getByRole('button',{name:'恢复自主修改',exact:true}).waitFor();
  t=await text();
  assert.match(t,/大肥鱼可改（已授权）/);
  assert.match(t,/当前不可自主修改：自主修改已暂停/);
  assert.doesNotMatch(t,/当前允许大肥鱼自主修改/);

  // 只读（且仍暂停）：只读优先，所有写入口隐藏，投递策略仍可见。
  await page.evaluate(()=>{window.__fx.overrides={readOnly:true};});
  await readNow(page);
  t=await text();
  assert.match(t,/大肥鱼可改（已授权）/);
  assert.match(t,/当前不可自主修改：只读模式/);
  assert.doesNotMatch(t,/当前不可自主修改：自主修改已暂停/);
  assert.match(t,/投递策略/);
  for(const name of ['编辑章节与权限','新建插件卡','预览 Bridge 当前卡','恢复自主修改','暂停自主修改'])
    assert.equal(await page.getByRole('button',{name,exact:true}).count(),0,name);
  assert.equal(await page.getByText('角色卡注入',{exact:true}).count(),0);

  // 退出只读后暂停原因恢复；用界面恢复后当前允许，但必须保留授权勾选。
  await page.evaluate(()=>{window.__fx.overrides={};});
  await readNow(page);
  t=await text();
  assert.match(t,/当前不可自主修改：自主修改已暂停/);
  await page.getByRole('button',{name:'恢复自主修改',exact:true}).click();
  await page.getByRole('button',{name:'暂停自主修改',exact:true}).waitFor();
  t=await text();
  assert.match(t,/当前允许大肥鱼自主修改/);
  assert.match(t,/大肥鱼可改（已授权）/);

  // 全部关闭且暂停：暂停优先但仍提示开放步骤；放开后只剩“章节未授权”。
  await page.getByRole('button',{name:'编辑章节与权限',exact:true}).click();
  await page.locator('.dfy-page input[type=checkbox]').nth(1).uncheck();
  await page.getByRole('button',{name:'保存修订',exact:true}).click();
  await page.getByText('当前没有任何允许大肥鱼自主修改的章节').waitFor();
  await page.getByRole('button',{name:'暂停自主修改',exact:true}).click();
  await page.getByRole('button',{name:'恢复自主修改',exact:true}).waitFor();
  t=await text();
  assert.equal((t.match(/当前不可自主修改：自主修改已暂停/g)||[]).length,2);
  assert.doesNotMatch(t,/当前不可自主修改：章节未授权/);
  assert.match(t,/当前没有任何允许大肥鱼自主修改的章节。开放步骤：编辑章节与权限 → 允许大肥鱼修改 → 保存修订 → 重新读取。/);
  await page.getByRole('button',{name:'恢复自主修改',exact:true}).click();
  await page.getByRole('button',{name:'暂停自主修改',exact:true}).waitFor();
  t=await text();
  assert.equal((t.match(/当前不可自主修改：章节未授权/g)||[]).length,2);

  // 缺字段：editable 缺失不得当作可写；paused/readOnly 缺失也不得当作暂停/只读。
  await page.evaluate(()=>{
    const c=window.__fx.cards['chat-a'];
    c.card={...c.card,sections:[{id:'a1',title:'身份',text:'缺字段正文'}]};
    window.__fx.omit=['paused','readOnly'];
  });
  await readNow(page);
  t=await text();
  assert.match(t,/用户专属（未授权）/);
  assert.match(t,/当前不可自主修改：章节未授权/);
  assert.doesNotMatch(t,/当前不可自主修改：只读模式|当前不可自主修改：自主修改已暂停/);
  assert.match(t,/当前没有任何允许大肥鱼自主修改的章节/);
  assert.doesNotMatch(t,/\bundefined\b|NaN/);
  await page.evaluate(()=>{window.__fx.omit=[];});

  // 历史恢复流程仍可用：恢复历史版本需要确认，保存的权限随整卡恢复。
  await page.getByRole('button',{name:'重新读取',exact:true}).click();
  await page.waitForTimeout(80);
  await page.getByRole('tab',{name:'版本历史'}).click();
  const diffButtons=page.getByRole('button',{name:'对比',exact:true});
  assert.ok(await diffButtons.count()>=1);
  await diffButtons.first().click();
  await page.getByRole('button',{name:'恢复全部章节与权限',exact:true}).click();
  await page.waitForFunction(()=>window.__fx.calls.some(([kind,body])=>kind==='roles'&&body.action==='restoreCard'));
  assert.deepEqual(errors,[]);
});

test('C10 delivery policy, conflict and confirmed tri-state never impersonate authorization',async ctx=>{
  const browser=await chromium.launch({channel:process.env.TEST_BROWSER_CHANNEL||'msedge',headless:true});
  ctx.after(()=>browser.close());
  const server=await preview();
  ctx.after(()=>server.close());
  const page=await browser.newPage({viewport:{width:1000,height:900}});
  page.setDefaultTimeout(6000);
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await installAppMock(page);
  await page.goto(server.origin);
  await page.getByText('已绑定',{exact:true}).waitFor();
  await page.getByRole('button',{name:'角色卡',exact:true}).click();
  await page.getByText('甲卡正文一').waitFor();
  const text=()=>page.locator('.dfy-page').innerText();

  // 同卡修订 2（历史含修订 1），另一张卡修订号同为 2。
  await page.evaluate(()=>{
    const c=window.__fx.cards['chat-a'];
    const sections=[{id:'a1',title:'身份',text:'身份正文',editable:false},
      {id:'a2',title:'近况',text:'近况正文',editable:true}];
    c.card={...c.card,id:'card-a',name:'甲卡',revision:2,sections};
    c.history=[{revision:1,at:1000,by:'owner',sections:sections.map(s=>({...s}))},
      {revision:2,at:2000,by:'owner',sections:sections.map(s=>({...s}))}];
    window.__fx.overrides={choices:[{id:'card-a',name:'甲卡'},{id:'card-z',name:'同号乙卡'}]};
  });
  await readNow(page);

  const policy=(provider,extra={})=>({enabled:provider==='plugin'||provider==='bridge',
    bridge:provider==='bridge'||extra.conflict?'on':provider==='none'?'absent':'off',provider,
    conflict:false,...extra});
  const seen=new Set();
  for(const provider of ['plugin','bridge','none','blocked']){
    await page.evaluate(p=>{window.__fx.overrides={...window.__fx.overrides,policy:p,confirmed:null};},policy(provider));
    await readNow(page);
    const pageText=await text();
    const line=pageText.split('\n').find(item=>item.includes('投递策略'));
    assert.ok(line&&line.includes(provider+'（'),'缺少投递策略 '+provider+'：'+line);
    seen.add(line.slice(line.indexOf('投递策略'),line.indexOf('投递策略')+40));
    assert.match(pageText,/本会话暂无插件卡投递确认/);
    assert.doesNotMatch(pageText,/已被宿主接收|已生效/);
  }
  assert.equal(seen.size,4);
  assert.match(await text(),/当前允许大肥鱼自主修改/);

  // 双开冲突单列；没有写请求，也没有自动开启开关。
  const writesBefore=(await labels(page)).filter(([kind,body])=>kind==='roles'&&body.action!=='read').length;
  await page.evaluate(p=>{window.__fx.overrides={...window.__fx.overrides,policy:p};},
    policy('blocked',{enabled:true,bridge:'on',conflict:true}));
  await readNow(page);
  let t=await text();
  assert.match(t,/投递策略 blocked（配置或会话权限异常，暂停插件投递）/);
  assert.match(t,/开关冲突 是/);
  assert.match(t,/两个开关同时开启，插件已暂停投递/);
  await page.evaluate(p=>{window.__fx.overrides={...window.__fx.overrides,policy:p};},policy('plugin'));
  await readNow(page);
  t=await text();
  assert.match(t,/开关冲突 否/);
  assert.doesNotMatch(t,/两个开关同时开启/);
  assert.equal((await labels(page)).filter(([kind,body])=>kind==='roles'&&body.action!=='read').length,writesBefore);

  // confirmed 三态：空、不同 ID（修订号相同）、旧修订、当前修订。
  const confirmed=value=>page.evaluate(v=>{window.__fx.overrides={...window.__fx.overrides,confirmed:v};},value);
  await confirmed({cardId:'card-z',revision:2,at:1500});
  await readNow(page);
  t=await text();
  assert.match(t,/本会话最近确认：历史卡「同号乙卡」 v2；当前插件卡修订 2 尚未确认/);
  assert.doesNotMatch(t,/已被宿主接收/);
  await confirmed({cardId:'card-a',revision:1,at:1100});
  await readNow(page);
  t=await text();
  assert.match(t,/本会话最近确认：历史卡「甲卡」 v1；当前插件卡修订 2 尚未确认/);
  assert.doesNotMatch(t,/已被宿主接收/);
  await confirmed({cardId:'card-a',revision:2,at:2100});
  await readNow(page);
  t=await text();
  assert.match(t,/本会话最近确认：当前插件卡「甲卡」修订 2 已被宿主接收/);
  assert.doesNotMatch(t,/已生效|模型已使用|成功使用/);
  await confirmed(null);
  await readNow(page);
  assert.match(await text(),/本会话暂无插件卡投递确认/);
  await confirmed({cardId:'card-a'});
  await readNow(page);
  assert.match(await text(),/本会话暂无插件卡投递确认/); // 缺修订号不推测

  // 长标题、来源、提示与按钮在桌面与 360px 下都不溢出；深浅色跟随系统。
  const longName='长标题'.repeat(40);
  await page.evaluate(([name])=>{
    const c=window.__fx.cards['chat-a'];
    const sections=[{id:'a1',title:'很长章节标题'.repeat(20),text:'正文'.repeat(400),editable:false,
      published:{source:{title:'很长的自述卡标题'.repeat(10),version:7},
        images:[{title:'设定图标题'.repeat(10),version:2}]}}];
    c.card={...c.card,name,revision:2,sections};
    window.__fx.overrides={...window.__fx.overrides,choices:[{id:'card-a',name}],
      policy:{enabled:true,bridge:'on',provider:'blocked',conflict:true},
      confirmed:{cardId:'card-a',revision:2,at:2200}};
  },[longName]);
  await readNow(page);
  for(const width of [1000,360]){
    await page.setViewportSize({width,height:900});
    for(const scheme of ['light','dark']){
      await page.emulateMedia({colorScheme:scheme});
      const metrics=await page.evaluate(()=>{
        const root=document.documentElement;
        const shell=document.querySelector('.dfy-shell');
        const item=document.querySelector('.dfy-page');
        const buttons=[...item.querySelectorAll('button')];
        const fonts=new Set(Array.from(shell.querySelectorAll('*'),el=>getComputedStyle(el).fontFamily));
        return {pageOverflow:root.scrollWidth>window.innerWidth,
          cardOverflow:item.scrollWidth>item.clientWidth+1,
          buttonOverflow:buttons.some(button=>button.getBoundingClientRect().right>window.innerWidth+1),
          scheme:getComputedStyle(shell).colorScheme,fonts:[...fonts]};
      });
      assert.equal(metrics.pageOverflow,false,width+' '+scheme+' 页面横向溢出');
      assert.equal(metrics.cardOverflow,false,width+' '+scheme+' 卡片横向溢出');
      assert.equal(metrics.buttonOverflow,false,width+' '+scheme+' 按钮溢出');
      assert.equal(metrics.scheme,scheme);
      assert.equal(metrics.fonts.length,1);
    }
  }
  const finalText=await text();
  assert.match(finalText,/很长的自述卡标题/);
  assert.match(finalText,/设定图标题/);
  assert.deepEqual(errors,[]);
});
