import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';

export async function measure({browser,origin,cfg,extraHTTPHeaders}){
  const dir=path.join(cfg.dataRoot,'state','logs');
  const file=path.join(dir,'memory.jsonl');
  const initial=fs.existsSync(file)?fs.readFileSync(file):Buffer.alloc(0);
  const rows=Array.from({length:25},(_,i)=>({ts:new Date(Date.now()+i).toISOString(),event:'tool',result:'ok',component:'memory',traceId:'00000000-0000-0000-0000-'+String(i).padStart(12,'0')}));
  fs.mkdirSync(dir,{recursive:true});
  fs.writeFileSync(file,rows.map(x=>JSON.stringify(x)).join('\n')+'\n');
  const report={browser:browser.version(),start:new Date(),clientBytes:fs.statSync(new URL('../client.js',import.meta.url)).size,runs:[]};
  const cache=new Map();
  for(const mock of [false,true]){
    const page=await browser.newPage({viewport:{width:1000,height:820},extraHTTPHeaders});
    const session=await page.context().newCDPSession(page);
    const run={mock,cold:[],errors:0,requests:0};
    report.runs.push(run);
    page.on('pageerror',()=>run.errors++);
    await page.route('**/*',async route=>{
      const url=new URL(route.request().url());
      if(url.origin!==origin)return route.abort();
      if(!url.pathname.includes('/panel/'))return route.continue();
      run.requests++;
      const request=route.request();
      const signature=request.method()+' '+url.pathname;
      run.routes??={};
      run.routes[signature]=(run.routes[signature]||0)+1;
      if(request.method()==='POST'){
        run.writes??=[];
        const data=request.postDataJSON();
        assert.deepEqual(data,{enabled:run.writes.length%2===0});
        run.writes.push(data);
      }
      if(!mock)return route.continue();
      const key=url.pathname;
      if(!cache.has(key))return route.abort();
      const data=cache.get(key);
      if(route.request().method()==='POST')Object.assign(data.settings,route.request().postDataJSON().patch??route.request().postDataJSON());
      await route.fulfill({json:data});
    });
    page.on('response',async r=>{
      if(!r.url().includes('/panel/'))return;
      if(!r.ok())run.errors++;
      if(!mock && r.request().method()==='GET'&&!cache.has(new URL(r.url()).pathname)){
        try{cache.set(new URL(r.url()).pathname,await r.json())}catch{run.errors++}
      }
    });
    await page.addInitScript(()=>{
      window.long=[];
      new PerformanceObserver(list=>window.long.push(...list.getEntries().map(x=>x.duration))).observe({type:'longtask'});
      window.frame=()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(performance.now()))));
      window.until=async test=>{
        const t=performance.now();
        while(!test()){
          if(performance.now()-t>4000)throw Error('Timeout '+test.toString());
          await new Promise(r=>requestAnimationFrame(r));
        }
        return window.frame();
      };
      window.btn=name=>[...document.querySelectorAll('button')].find(x=>x.textContent===name);
      window.ready=()=>document.body.innerText.includes('此刻的感受与精力')&&btn('刷新')&&!btn('刷新').disabled;
    });
    for(let i=0;i<15;i++){
      await page.goto(origin+'/settings-test',{waitUntil:'domcontentloaded'});
      run.cold.push(await page.evaluate(async()=>({ms:await until(ready),long:window.long})));
    }
    const heap=async()=>{
      await session.send('HeapProfiler.collectGarbage');
      return {...await session.send('Memory.getDOMCounters'),bytes:(await session.send('Runtime.getHeapUsage')).usedSize};
    };
    run.before=await heap();
    run.operations=await page.evaluate(async()=>{
      const samples={};
      const time=async(name,act,done)=>{
        const t=performance.now();act();
        (samples[name]??=[]).push(await until(done)-t);
      };
      for(let i=0;i<50;i++){
        await time('close',unmount,()=>!document.querySelector('#panel>*'));
        await time('open',mount,ready);
      }
      return samples;
    });
    run.after=await heap();
    fs.writeFileSync(file,rows.map(x=>JSON.stringify(x)).join('\n')+'\n');
    run.actions=await page.evaluate(async()=>{
      const samples={};
      const time=async(name,act,done)=>{
        const t=performance.now();act();
        (samples[name]??=[]).push(await until(done)-t);
      };
      await time('logs',()=>btn('运行日志').click(),()=>btn('下一页')&&!btn('下一页').disabled);
      const input=document.querySelector('input[placeholder^="按追踪"]');
      function search(value){
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,value);
        input.dispatchEvent(new Event('input',{bubbles:true}));
      }
      for(let i=0;i<10;i++){
        await time('next',()=>btn('下一页').click(),()=>!btn('上一页').disabled);
        await time('search',()=>search('000000000003'),()=>btn('00000000-0000-0000-0000-000000000003'));
        await time('clear',()=>search(''),()=>btn('下一页')&&!btn('下一页').disabled);
      }
      await time('inject',()=>btn('注入').click(),()=>btn('打开自注入'));
      for(let i=0;i<10;i++){
        await time('enable',()=>btn('打开自注入').click(),()=>btn('关闭自注入')&&!btn('关闭自注入').disabled);
        await time('disable',()=>btn('关闭自注入').click(),()=>btn('打开自注入')&&!btn('打开自注入').disabled);
      }
      return {samples,long:window.long};
    });
    console.log('M0 UI',mock,run.requests,run.errors,run.before,run.after);
    assert.equal(run.errors,0);
    assert.equal(run.writes.length,20);
    const baseline=new URL('../docs/m0/m0-ui.json',import.meta.url);
    const expected=JSON.parse(fs.readFileSync(baseline)).runs.find(x=>x.mock===mock);
    if(expected.routes)assert.deepEqual(run.routes,expected.routes);
    await page.close();
  }
  fs.writeFileSync(file,initial);
  fs.writeFileSync('m0-ui.json',JSON.stringify(report));
}
