import test from 'node:test';
import assert from 'node:assert/strict';
import {chromium} from 'playwright-core';
import {preview} from '../../scripts/preview-ui.mjs';

async function installArchiveMock(page, initial){
  await page.addInitScript(settings=>{
    let original=null;
    const fx=window.__archive={
      binding:{available:true,bound:true,revision:1,id:'chat-a',bridgeId:null,sessions:[
        {id:'chat-a',title:'甲会话'},{id:'chat-b',title:'乙会话'}]},
      settings,nextBinding:null,calls:[],heldGets:[],heldPosts:[],releasePost:null,
      holdGets:0,holdPost:false,stalePost:false,failGet:false,
    };
    const tag=url=>{
      const u=new URL(url,location.origin);
      return u.pathname.startsWith('/api/dfy-memory/panel/')?u.pathname.slice('/api/dfy-memory/panel/'.length):'';
    };
    const proxy=async(url,opts={})=>{
      const key=tag(url),method=opts.method||'GET';
      if(key==='binding'){
        if(method==='GET'){
          if(fx.nextBinding){fx.binding={...fx.binding,...fx.nextBinding};fx.nextBinding=null;}
          return Response.json({ok:true,...fx.binding});
        }
        return Response.json({ok:false,error:'测试只刷新绑定'},{status:409});
      }
      if(key==='chat-settings'){
        fx.calls.push([method,opts.body?JSON.parse(opts.body):null]);
        if(method==='GET'){
          if(fx.failGet)return Response.json({error:'模拟读取故障'},{status:503});
          const send=()=>Response.json(fx.settings);
          if(fx.holdGets>0){
            fx.holdGets--;
            return await new Promise(resolve=>fx.heldGets.push(()=>resolve(send())));
          }
          return send();
        }
        if(fx.holdPost)await new Promise(resolve=>{fx.releasePost=resolve;});
        if(fx.stalePost){
          fx.stalePost=false;
          fx.settings={...fx.settings,version:'v-server',mode:'C',graceDays:3,eligibleFrom:'2031-05-05',readOnly:false};
          return Response.json({error:'设置已变更',code:'stale'},{status:409});
        }
        const body=JSON.parse(opts.body);
        fx.settings={...fx.settings,version:'v-saved',mode:body.mode,graceDays:body.graceDays,
          eligibleFrom:body.mode==='A'?null:'2031-05-04',readOnly:false};
        return Response.json({ok:true,...fx.settings});
      }
      if(!original)throw Error('fetch not ready');
      return original(url,opts);
    };
    Object.defineProperty(window,'fetch',{set(fn){original=fn;},get(){return proxy;}});
  },initial);
}
const archiveText=page=>page.locator('section[aria-label="聊天原文与摘要"]').innerText();
async function open(t,settings){
  const server=await preview();
  t.after(()=>server.close());
  const browser=await chromium.launch({channel:process.env.TEST_BROWSER_CHANNEL||'msedge',headless:true});
  t.after(()=>browser.close());
  const page=await browser.newPage({viewport:{width:1100,height:1000}});
  page.setDefaultTimeout(6000);
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await installArchiveMock(page,settings);
  await page.goto(server.origin);
  await page.getByText('聊天原文与摘要').first().waitFor();
  return {page,errors};
}

test('M10 C31 archive card keeps mode and grace drafts across navigation without saving on browse',async t=>{
  const {page,errors}=await open(t,{version:'v1',readOnly:false,mode:'A',graceDays:2,eligibleFrom:null,
    health:{capture:'on',maintenance:'plugin-dsh',lastDay:'2031-05-04',pending:2,queue:0,
      handoff:{day:'2031-05-04',phase:'verified'},
      queueAt:1700000000000,issue:null}});
  assert.match(await page.locator('body').innerText(),/A · 角色按需手写/);
  assert.match(await archiveText(page),/旧档切换\s*2031-05-04 · 已核对/);
  assert.match(await archiveText(page),/最近归档\s*2031-05-04/);
  await page.getByLabel(/B · 插件后台独立请求/).check();
  await page.getByLabel(/我确认选择后台整理/).check();
  await page.getByRole('button',{name:'角色卡',exact:true}).click();
  await page.getByRole('button',{name:'大肥鱼状态',exact:true}).click();
  assert.equal(await page.getByLabel(/B · 插件后台独立请求/).isChecked(),true);
  assert.equal(await page.getByLabel(/我确认选择后台整理/).isChecked(),true);
  await page.getByLabel(/C · 先等角色/).check();
  await page.getByLabel('等待天数').fill('5');
  await page.getByRole('button',{name:'角色卡',exact:true}).click();
  await page.getByRole('button',{name:'大肥鱼状态',exact:true}).click();
  assert.equal(await page.getByLabel('等待天数').inputValue(),'5');
  assert.equal(await page.getByLabel(/我确认选择后台整理/).isChecked(),false);
  assert.equal(await page.evaluate(()=>window.__archive.calls.some(([method])=>method==='POST')),false);
  assert.deepEqual(errors,[]);
});

test('M10 C32 unknown queue, read retry, double save and stale 409 show current values for reconfirmation',async t=>{
  const {page,errors}=await open(t,{version:'v1',readOnly:false,mode:'A',graceDays:2,eligibleFrom:null,
    health:{capture:'on',maintenance:'plugin-dsh',lastDay:null,pending:null,queue:null,queueAt:null,issue:'stale'}});
  assert.match(await archiveText(page),/队列\s*未知/);
  assert.match(await archiveText(page),/阻塞原因\s*队列心跳已过期/);
  await page.evaluate(()=>{window.__archive.failGet=true;});
  await page.getByRole('button',{name:'刷新状态',exact:true}).click();
  await page.getByText('HTTP 503：模拟读取故障').waitFor();
  await page.evaluate(()=>{window.__archive.failGet=false;});
  await page.getByRole('button',{name:'重试',exact:true}).click();
  await page.getByLabel(/B · 插件后台独立请求/).waitFor();
  await page.getByLabel(/B · 插件后台独立请求/).check();
  await page.getByLabel(/我确认选择后台整理/).check();
  await page.evaluate(()=>{window.__archive.holdPost=true;window.__archive.stalePost=true;});
  const save=page.getByRole('button',{name:/保存/});
  await save.click();
  await page.waitForFunction(()=>window.__archive.releasePost!==null);
  await save.evaluate(el=>el.click());
  await page.evaluate(()=>window.__archive.releasePost());
  await page.getByText(/服务端当前为 C，等待 3 天；待保存输入为 B，等待 2 天/).waitFor();
  assert.equal(await page.evaluate(()=>window.__archive.calls.filter(([method])=>method==='POST').length),1);
  assert.equal(await page.getByLabel(/B · 插件后台独立请求/).isChecked(),true);
  assert.equal(await page.getByLabel(/我确认选择后台整理/).isChecked(),false);
  assert.equal(await page.getByRole('button',{name:'保存归档设置',exact:true}).isDisabled(),true);
  assert.deepEqual(errors,[]);
});

test('M10 C33 binding generation drops late responses, keeps new busy state and read-only disables edits',async t=>{
  const {page,errors}=await open(t,{version:'v-old',readOnly:false,mode:'B',graceDays:4,eligibleFrom:'2031-05-01',
    health:{capture:'on',maintenance:'plugin-dsh',lastDay:'2031-05-04',pending:1,queue:0,
      queueAt:1700000000000,issue:null}});
  await page.evaluate(()=>{window.__archive.holdGets=1;});
  await page.getByRole('button',{name:'刷新状态',exact:true}).click();
  await page.waitForFunction(()=>window.__archive.heldGets.length===1);
  await page.evaluate(()=>{
    window.__archive.nextBinding={bound:true,revision:2,id:'chat-b'};
    window.__archive.settings={...window.__archive.settings,version:'v-b',mode:'C',graceDays:1,readOnly:false,
      health:{...window.__archive.settings.health,lastDay:'2031-06-01'}};
  });
  await page.getByRole('button',{name:'刷新会话',exact:true}).click();
  await page.getByText('2031-06-01',{exact:true}).waitFor();
  await page.getByLabel(/C · 先等角色/).waitFor();
  assert.equal(await page.getByLabel(/C · 先等角色/).isChecked(),true);
  await page.evaluate(()=>window.__archive.heldGets.shift()());
  await page.waitForTimeout(100);
  assert.equal(await page.getByLabel(/C · 先等角色/).isChecked(),true,'旧绑定响应不能复活旧 B 草稿');
  assert.equal(await page.getByLabel('等待天数').inputValue(),'1');
  // 同一绑定只读：选项和保存全部不能操作。
  await page.evaluate(()=>{
    window.__archive.settings={...window.__archive.settings,readOnly:true,version:'v-ro',mode:'C',graceDays:1};
  });
  await page.getByRole('button',{name:'刷新状态',exact:true}).click();
  await page.getByText(/只读模式：可查看，不能修改归档设置/).waitFor();
  assert.equal(await page.getByLabel(/C · 先等角色/).isDisabled(),true);
  assert.equal(await page.getByRole('button',{name:'保存归档设置',exact:true}).isDisabled(),true);
  assert.deepEqual(errors,[]);
});
