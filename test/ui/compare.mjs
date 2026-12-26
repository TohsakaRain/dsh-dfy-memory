import {execFileSync} from 'node:child_process';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {chromium} from 'playwright-core';
import {preview} from '../../scripts/preview-ui.mjs';

// Compare the same synthetic pages on the same browser, independent of OS fonts.
const base=process.argv[2]||'f9f7289';
assert.match(base,/^[0-9a-f]{7,40}$/);
const before=execFileSync('git',['show',base+':client.js']);
const server=await preview();
let browser;
try{
  browser=await chromium.launch({channel:process.env.TEST_BROWSER_CHANNEL||'msedge',headless:true});
  const scenes=[
    ['大肥鱼状态','此刻的感受与精力'],['独处与兴趣','主会话可见内容'],['数据目录','数据根目录'],
    ['记忆参数','注入间隔'],['注入','打开自注入'],['运行日志','preview-0'],['介绍','这是什么'],
  ];
  const differences=[];
  for(const width of [1000,390]){
    const pages=await Promise.all([true,false].map(async old=>{
      const page=await browser.newPage({viewport:{width,height:820}});
      page.setDefaultTimeout(4000);
      if(old)await page.route('**/client.js',route=>route.fulfill({contentType:'text/javascript',body:before}));
      await page.goto(server.origin);
      return page;
    }));
    for(const [tab,ready] of scenes){
      const shots=await Promise.all(pages.map(async page=>{
        await page.getByRole('button',{name:tab,exact:true}).click();
        await page.getByText(ready).first().waitFor();
        await page.mouse.move(0,0);
        return page.screenshot({fullPage:true,animations:'disabled'});
      }));
      if(!shots[0].equals(shots[1])){
        differences.push([width,tab]);
        fs.mkdirSync('artifacts/ui',{recursive:true});
        shots.forEach((shot,i)=>fs.writeFileSync('artifacts/ui/'+width+'-'+tab+'-'+i+'.png',shot));
      }
    }
    await Promise.all(pages.map(p=>p.close()));
  }
  assert.deepEqual(differences,[]);
  console.log('14 张设置页截图与 '+base+' 一致');
}finally{
  await browser?.close();
  server.close();
}
