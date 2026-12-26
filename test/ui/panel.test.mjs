import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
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
    let first=true;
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
        if(opts.method==='POST'){
          if(opts.headers['content-type']!=='application/json')throw Error('Bad media type');
          await new Promise(resolve=>window.releaseSave=resolve);
        }
        return fn(url,opts);
      };
    },get(){return this.mock}});
  });
  const button=name=>page.getByRole('button',{name,exact:true}).first();
  const see=text=>page.getByText(text).first().waitFor();
  const click=name=>button(name).click();
  await page.goto(server.origin);
  await see('正在读取 DSH 会话');
  await page.evaluate(()=>window.release());
  await see('HTTP 503：模拟故障');
  await click('重试');
  await see('此刻的感受与精力');
  assert.doesNotMatch(await page.locator('#panel').textContent(),/undefined|NaN/);
  for(const width of [1000,390]){
    await page.setViewportSize({width,height:820});
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    fs.mkdirSync('artifacts/ui',{recursive:true});
    await page.screenshot({path:'artifacts/ui/status-'+width+'.png',fullPage:true});
  }
  await click('数据目录');
  const dir=page.getByPlaceholder('D:\\Preview');
  await dir.fill('D:\\Draft');
  await click('检查');
  await see('不存在（保存时新建）');
  await click('注入');
  await page.getByText('高级参数',{exact:true}).click();
  const order=page.getByRole('spinbutton').first();
  await order.fill('10200');
  await click('记忆参数');
  await order.fill('6');
  await click('介绍');
  await see('这是什么');
  await click('数据目录');
  assert.equal(await dir.inputValue(),'D:\\Draft');
  await click('注入');
  assert.equal(await order.inputValue(),'10200');
  await click('记忆参数');
  assert.equal(await order.inputValue(),'6');
  await click('保存');
  assert.ok(await button('保存中…').isDisabled());
  await button('保存中…').evaluate(el=>el.click());
  await page.evaluate(()=>window.releaseSave());
  await see('已保存 1 项');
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
  await click('成长与手记');
  await see('私人手记');
  await see('模型服务端异常');
  await see('技术故障，本次未占用独处额度');
  await see('最早重试时间');
  await page.getByRole('button',{name:/站台 ·/}).click();
  await page.evaluate(()=>window.releaseSave());
  await see('这是一篇虚构手记。');
  await page.getByRole('button',{name:/收起 · 站台/}).click();
  assert.equal(await page.getByText('这是一篇虚构手记。').count(),0);
  const calls=await page.evaluate(()=>window.calls);
  assert.deepEqual(calls.filter(([m])=>m==='POST'),[
    ['POST','tuning',{patch:{injectEveryNWakes:6}}],
    ['POST','autonomy/entry',{id:'note'}],
  ]);
  assert.deepEqual(calls.filter(([m])=>m==='GET').map(x=>x[1]),[
    'binding','binding','state','paths','paths?probe=D%3A%5CDraft','self-inject','tuning','logs','autonomy/status'
  ]);
  assert.deepEqual(errors,[]);
});
