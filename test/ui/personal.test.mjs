import test from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { preview } from '../../scripts/preview-ui.mjs';

test('P1 settings imports only after confirmation, desktop and narrow screen',async t=>{
  const server=await preview();
  t.after(()=>server.close());
  const browser=await chromium.launch({channel:process.env.TEST_BROWSER_CHANNEL||'msedge',headless:true});
  t.after(()=>browser.close());
  const page=await browser.newPage({viewport:{width:1000,height:820}});
  page.setDefaultTimeout(5000);
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  const click=name=>page.getByRole('button',{name,exact:true}).first().click();
  await page.goto(server.origin);
  await page.evaluate(()=>{
    const original=window.fetch;
    window.actions=[];
    window.fetch=async(url,opts)=>{
      if(url.endsWith('/personal/import')){
        window.actions.push(JSON.parse(opts.body).action);
        await new Promise(resolve=>setTimeout(resolve,60));
      }
      return original(url,opts);
    };
  });
  await click('数据目录');
  assert.deepEqual(await page.evaluate(()=>window.actions),[]);
  await click('从作品库导入');
  await page.getByLabel('示例/自述.md').check();
  await page.getByLabel('示例/archive/自述@01.md').check();
  await page.getByLabel('合并为同一条目',{exact:false}).check();
  await page.getByLabel('目标分类').selectOption('cards');
  await click('预览导入');
  await page.getByText(/2 个版本/).waitFor();
  await click('取消');
  assert.deepEqual(await page.evaluate(()=>window.actions),['sources','preview']);
  await page.setViewportSize({width:390,height:820});
  await click('从作品库导入');
  await page.locator('input[type=file]').setInputFiles({name:'测试图.png',mimeType:'image/png',
    buffer:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64')});
  await page.getByLabel('档案标题').waitFor();
  assert.equal(await page.getByLabel('目标分类').inputValue(),'appearance');
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await click('预览导入');
  await page.getByText(/appearance\/测试图.png/).waitFor();
  await page.getByRole('button',{name:'确认复制 1 项'}).evaluate(b=>{b.click();b.click();});
  await page.getByText('已保存 1',{exact:true}).waitFor();
  await click('完成');
  assert.deepEqual(await page.evaluate(()=>window.actions),['sources','preview','sources','preview','apply']);
  assert.deepEqual(errors,[]);
});
