import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {pathToFileURL} from 'node:url';
import {chromium} from 'playwright-core';
import {preview} from '../../scripts/preview-ui.mjs';

test('独立设置页保留草稿，处理首次加载失败和重复提交',async t=>{
  const server=await preview();
  t.after(()=>server.close());
  const browser=await chromium.launch({channel:process.env.TEST_BROWSER_CHANNEL||'msedge',headless:true});
  t.after(()=>browser.close());
  const page=await browser.newPage({viewport:{width:1000,height:820}});
  page.setDefaultTimeout(4000);
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.addInitScript(()=>{
    window.calls=[];
    let first=true, firstDirectory=true;
    Object.defineProperty(window,'fetch',{set(fn){
      this.mock=async(url,opts)=>{
        if(opts.headers['x-dfy-panel']!=='settings'||opts.redirect!=='error')throw Error('Bad panel headers');
        const path=url.split('/panel/')[1];
        window.calls.push([opts.method||'GET',path,opts.body&&JSON.parse(opts.body)]);
        if(first){
          first=false;
          await new Promise(resolve=>window.release=resolve);
          return Response.json({error:'模拟故障'},{status:503});
        }
        if(path==='paths' && firstDirectory){
          firstDirectory=false;
          return Response.json({error:'模拟目录故障'},{status:503});
        }
        if(opts.method==='POST'){
          if(opts.headers['content-type']!=='application/json')throw Error('Bad media type');
          await new Promise(resolve=>window.releaseSave=resolve);
        }
        const response=await fn(url,opts);
        if(path==='state'){
          const state=await response.json();
          state.diary.todaySections=0;
          return Response.json(state);
        }
        return response;
      };
    },get(){return this.mock}});
  });
  const button=name=>page.getByRole('button',{name,exact:true}).first();
  const see=text=>page.getByText(text).first().waitFor();
  const click=name=>button(name).click();
  await page.goto(server.origin);
  await see('正在读取 DSH 会话');
  await see('此刻的感受与精力');
  assert.deepEqual(await page.evaluate(()=>window.calls.map(c=>c[1])),['binding','state']);
  await page.evaluate(()=>window.release());
  await see('HTTP 503：模拟故障');
  await click('重试');
  await button('刷新会话').waitFor();
  const diary=page.locator('.dfy-stat').filter({hasText:'今天日记'});
  await diary.getByText('还没写').waitFor();
  fs.mkdirSync('artifacts/ui',{recursive:true});
  for(const colorScheme of ['light','dark','light']){
    await page.emulateMedia({colorScheme});
    const card=await diary.evaluate(el=>{
      const value=getComputedStyle(el.querySelector('.dfy-number'));
      const style=getComputedStyle(el);
      return {scheme:style.colorScheme,bg:style.backgroundColor,text:value.color,bodyFont:style.fontFamily,font:value.fontFamily};
    });
    assert.equal(card.scheme,colorScheme);
    assert.equal(card.font,card.bodyFont);
    assert.doesNotMatch(card.font,/monospace/i);
    assert.equal(card.bg,colorScheme==='dark'?'rgb(32, 32, 36)':'rgb(255, 255, 255)');
    assert.equal(card.text,colorScheme==='dark'?'rgb(250, 250, 250)':'rgb(9, 9, 11)');
    await diary.screenshot({path:'artifacts/ui/diary-'+colorScheme+'.png'});
  }
  assert.doesNotMatch(await page.locator('#panel').textContent(),/undefined|NaN/);
  for(const width of [1000,390]){
    await page.setViewportSize({width,height:820});
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    await page.screenshot({path:'artifacts/ui/status-'+width+'.png',fullPage:true});
  }
  await click('数据目录');
  await see('HTTP 503：模拟目录故障');
  await click('重试');
  const dir=page.getByPlaceholder('D:\\Preview');
  await dir.fill('D:\\Draft');
  await page.emulateMedia({colorScheme:'dark'});
  assert.equal(await dir.inputValue(),'D:\\Draft');
  assert.equal(await dir.evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(32, 32, 36)');
  await page.emulateMedia({colorScheme:'light'});
  await click('检查');
  await see('不存在（保存时新建）');
  await click('注入');
  await page.getByText('高级参数',{exact:true}).click();
  const order=page.getByRole('spinbutton').first();
  const buttonHeight=await button('重新读取').evaluate(el=>el.offsetHeight);
  assert.equal(buttonHeight,30);
  const fields=page.locator('.dfy-page select, .dfy-page input:not([type=checkbox])');
  assert.deepEqual(await fields.evaluateAll(items=>items.map(el=>el.offsetHeight)),Array(5).fill(buttonHeight));
  await page.locator('.dfy-page').screenshot({path:'artifacts/ui/injection-390.png'});
  await order.fill('10200');
  await click('记忆参数');
  await order.fill('6');
  const promiseMode=page.locator('.dfy-page select');
  assert.equal(await promiseMode.inputValue(),'continuous');
  await promiseMode.selectOption('keyword');
  assert.equal(await button('介绍').count(),0);
  await click('数据目录');
  assert.equal(await dir.inputValue(),'D:\\Draft');
  await click('注入');
  assert.equal(await order.inputValue(),'10200');
  await click('记忆参数');
  assert.equal(await order.inputValue(),'6');
  assert.equal(await promiseMode.inputValue(),'keyword');
  await click('保存');
  assert.ok(await button('保存中…').isDisabled());
  await button('保存中…').evaluate(el=>el.click());
  await page.evaluate(()=>window.releaseSave());
  await see('已保存 2 项');
  await click('运行日志');
  await click('下一页');
  await see('preview-10');
  await click('独处与兴趣');
  await see('正在等待 QQ 消息');
  await see('主会话可见内容');
  assert.equal(await button('近况与兴趣').getAttribute('aria-pressed'),'true');
  assert.equal(await button('关闭独处建议').count(),0);
  await page.setViewportSize({width:390,height:844});
  await click('独处设置');
  await see('成长与同步');
  assert.ok(await button('关闭独处建议').isVisible());
  assert.ok(await button('开启自我反思').isVisible());
  assert.ok(await button('暂停独处').isVisible());
  const policy=page.getByRole('combobox',{name:'私聊策略'});
  assert.deepEqual(await policy.evaluate(el=>{
    const style=getComputedStyle(el);
    return [style.height,style.borderRadius,style.fontSize,el.parentElement.scrollWidth<=el.parentElement.clientWidth];
  }),['30px','6px','12px',true]);
  await policy.selectOption('natural');
  assert.ok(await policy.isDisabled());
  await page.evaluate(()=>window.releaseSave());
  await page.waitForFunction(()=>document.querySelector('select:enabled')?.value==='natural');
  await click('成长与手记');
  await see('私人手记');
  await see('模型服务端异常');
  await see('技术故障，本次未占用独处额度');
  await see('最早重试时间');
  const notes=page.locator('button[aria-expanded]:has(time)');
  for(const width of [1000,390]){
    await page.setViewportSize({width,height:844});
    const rows=await notes.evaluateAll(items=>items.map(item=>{
      const time=item.querySelector('time').getBoundingClientRect();
      const title=item.querySelector('span span').getBoundingClientRect();
      return {width:item.offsetWidth,fits:item.scrollWidth<=item.clientWidth,
        stacked:time.top>=title.bottom,right:time.right};
    }));
    assert.equal(rows.length,5);
    assert.equal(rows[0].width,rows[1].width);
    assert.ok(rows.every(r=>r.fits && r.stacked===(width===390)));
    if(width===1000) assert.equal(rows[0].right,rows[1].right);
  }
  const pager=page.getByRole('navigation',{name:'私人手记翻页'});
  const prev=pager.getByRole('button',{name:'上一页'});
  const next=pager.getByRole('button',{name:'下一页'});
  assert.ok(await prev.isDisabled());
  for(let i=0;i<3;i++) await next.click();
  await see('最近 20 条 · 4 / 4');
  assert.ok(await next.isDisabled());
  assert.equal(await notes.count(),5);
  for(let i=0;i<3;i++) await prev.click();
  await page.getByRole('button',{name:/站台 ·/}).click();
  await page.evaluate(()=>window.releaseSave());
  await see('这是一篇虚构手记。');
  await page.getByRole('button',{name:/收起 · 站台/}).click();
  assert.equal(await page.getByText('这是一篇虚构手记。').count(),0);
  const calls=await page.evaluate(()=>window.calls);
  assert.deepEqual(calls.filter(([m])=>m==='POST'),[
    ['POST','tuning',{patch:{injectEveryNWakes:6,promiseMode:'keyword'}}],
    ['POST','autonomy/contact',{mode:'natural',revision:1}],
    ['POST','autonomy/entry',{id:'note'}],
  ]);
  assert.deepEqual(calls.filter(([m])=>m==='GET').map(x=>x[1]),[
    'binding','state','binding','paths','paths','paths?probe=D%3A%5CDraft','self-inject','tuning','logs','autonomy/status','autonomy/status'
  ]);
  assert.deepEqual(errors,[]);
});

test('离线深色面板可刷新、切换设置和筛选日志',async t=>{
  const browser=await chromium.launch({channel:process.env.TEST_BROWSER_CHANNEL||'msedge',headless:true});
  t.after(()=>browser.close());
  const page=await browser.newPage({colorScheme:'dark'});
  page.setDefaultTimeout(4000);
  const file='artifacts/ui/preview.html';
  fs.mkdirSync('artifacts/ui',{recursive:true});
  fs.writeFileSync(file,await preview(0,true));
  await page.goto(pathToFileURL(file).href);
  const diary=page.locator('.dfy-stat').filter({hasText:'今天日记'});
  await diary.getByText('3 段').waitFor();
  assert.equal(await diary.evaluate(el=>getComputedStyle(el).colorScheme),'dark');
  const click=name=>page.getByRole('button',{name,exact:true}).click();
  await page.getByText('已连接',{exact:true}).waitFor();
  await click('刷新');
  await page.getByText('已连接',{exact:true}).waitFor();
  await click('打开记忆设置');
  await page.getByRole('spinbutton').first().waitFor();
  for(const width of [1000,570,390]){
    await page.setViewportSize({width,height:840});
    for(const tab of await page.locator('.dfy-tabs button').all()){
      await tab.click();
      const fonts=await page.locator('.dfy-shell').evaluate(root=>new Set(Array.from(root.querySelectorAll('*'),el=>getComputedStyle(el).fontFamily)).size);
      assert.equal(fonts,1,await tab.innerText());
      assert.equal(await tab.getAttribute('aria-pressed'),'true');
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),await tab.innerText());
    }
  }
  await click('运行日志');
  await click('preview-0');
  assert.equal(await page.locator('.dfy-console article').count(),1);
  await click('选择会话');
  await page.getByRole('button',{name:/虚构会话/}).click();
  await click('确认绑定');
  assert.doesNotMatch(await page.locator('.dfy-shell').innerText(),/选择对话模型|模型未提供|思考强度/);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await click('解除绑定');
  await click('确认解绑');
  await page.getByText('未绑定',{exact:true}).first().waitFor();
  assert.equal(await page.getByRole('combobox',{name:'对话模型'}).count(),0);
});
