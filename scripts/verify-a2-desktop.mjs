// Disposable unpacked DSH desktop only. No installed user profile or network services.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {DatabaseSync} from 'node:sqlite';
import {execFileSync,fork} from 'node:child_process';
import {_electron as electron} from 'playwright-core';
import {setTimeout as wait} from 'node:timers/promises';
import {probe,observe,loadProbe,verify,verifyLoad} from './verify-chat-profile.mjs';

const app=fs.realpathSync(process.env.FIXTURE_DESKTOP);
const compare=process.argv.includes('--a5');
const auditHistory=compare || process.argv.includes('--a4');
assert.equal(path.dirname(app).toLowerCase(),fs.realpathSync(os.tmpdir()).toLowerCase());
assert.match(path.basename(app),/^dfy-a2-desktop-\w+$/);
assert.equal(JSON.parse(fs.readFileSync(path.join(app,'package.json'))).version,'0.4.0-rc.1');
const root=fileURLToPath(new URL('../',import.meta.url));
const bridge=path.resolve(root,'../qq-bridge');
const runtime=path.join(app,'electron');
const exe=path.join(runtime,'electron.exe');
if(!fs.existsSync(exe))fs.copyFileSync(path.join(runtime,'DeepSeek Harness.exe'),exe,fs.constants.COPYFILE_EXCL);
assert.ok(!fs.existsSync(path.join(runtime,'resources','app.asar')));
const tmp=fs.mkdtempSync(path.join(app,'run-'));
const home=path.join(tmp,'.dsh'),project=path.join(app,'dsh'),profile=path.join(home,'profiles','desktop');
const guard=path.join(tmp,'local.cjs'),boot=path.join(tmp,'main.cjs');
const dataRoot=path.join(tmp,'data');
const config={chatJournal:true,chatQQOwner:'123',dataRoot,bindingFile:path.join(tmp,'binding.json'),
  bridgeConfig:path.join(tmp,'config.json'),settingsTokenFile:path.join(tmp,'settings.token'),emotionMode:'multi'};
fs.mkdirSync(dataRoot);
fs.writeFileSync(config.bridgeConfig,JSON.stringify({memory:{dir:path.join(dataRoot,'memory')}}));
fs.writeFileSync(config.settingsTokenFile,crypto.randomUUID());
const env=Object.fromEntries(Object.entries(process.env).filter(([k])=>/^(SystemRoot|WINDIR|ComSpec|PATH|PATHEXT|OS|PROCESSOR_ARCHITECTURE|NUMBER_OF_PROCESSORS)$/i.test(k)));
Object.assign(env,{HOME:tmp,USERPROFILE:tmp,APPDATA:tmp,LOCALAPPDATA:tmp,TEMP:tmp,TMP:tmp,DSH_HOME:home,
  DFY_BINDING_FILE:config.bindingFile,DFY_PERSONA_ID:'default',DSH_DESKTOP_OPEN_DEVTOOLS:'0',
  DSH_DESKTOP_DSH_DIR:project,DSH_DESKTOP_PRIMARY_RUNTIME_DIR:path.join(runtime,'resources/runtime/primary-runtime'),
  DSH_DESKTOP_PNPM_ENTRY:path.join(runtime,'resources/runtime/primary-runtime/dependencies/pnpm/bin/pnpm.mjs')});
function localOnly(){
  const net=require('node:net'),os=require('node:os');
  os.homedir=()=>process.env.USERPROFILE;
  require('node:module').syncBuiltinESMExports();
  if(process.env.ELECTRON_RUN_AS_NODE==='1' && process.argv[1]?.includes('dsh-desktop-host')){
    const fs=require('node:fs'),path=require('node:path');
    const file=n=>path.join(process.env.USERPROFILE,n);
    const sockets=new Set(),emit=net.Server.prototype.emit;
    net.Server.prototype.emit=function(name,...args){
      if(name==='connection' && args[0].remoteAddress){
        const socket=args[0];
        if(fs.existsSync(file('offline'))){socket.destroy();return false;}
        sockets.add(socket);
        socket.once('close',()=>sockets.delete(socket));
      }
      return emit.call(this,name,...args);
    };
    setInterval(()=>{
      if(fs.existsSync(file('offline'))&&sockets.size){
        fs.writeFileSync(file('cut'),String(sockets.size));
        for(const socket of sockets)socket.destroy();
      }
      if(fs.existsSync(file('stop-test-host'))){
        fs.renameSync(file('stop-test-host'),file('host-stopped'));
        process.kill(process.pid,'SIGKILL');
      }
    },20).unref();
  }
  const connect=net.Socket.prototype.connect;
  net.Socket.prototype.connect=function(...args){
    const x=Array.isArray(args[0])?args[0][0]:args[0];
    const host=typeof x==='object'?x.host:args[1];
    if(!x?.path && !['127.0.0.1','::1','localhost'].includes(host))throw Error('fixture external connection blocked');
    return connect.apply(this,args);
  };
}
function bootstrap(){
  const {app,session}=require('electron'),path=require('node:path'),fs=require('node:fs');
  const cwd=process.env.USERPROFILE,root=path.dirname(cwd);
  if(app.isPackaged || !path.basename(root).startsWith('dfy-a2-desktop-'))throw Error('expected disposable development app');
  app.setAppPath(root);
  app.setVersion('0.4.0-rc.1');
  app.setName('DSH A2 Fixture');
  app.on('child-process-gone',(_,info)=>console.log('child exit',info.type,info.reason));
  for(const key of ['home','appData','userData','sessionData','logs','crashDumps','documents','downloads']){
    const dir=path.join(cwd,key);
    fs.mkdirSync(dir,{recursive:true});
    app.setPath(key,dir);
  }
  app.setPath('sessionData',app.getPath('userData'));
  process.env.NODE_OPTIONS='--require="'+path.join(cwd,'local.cjs').split(path.sep).join('/')+'"';
  app.whenReady().then(()=>{
    session.defaultSession.webRequest.onBeforeRequest({urls:['http://*/*','https://*/*','ws://*/*','wss://*/*']},(request,done)=>{
      done({cancel:new URL(request.url).hostname!=='127.0.0.1'});
    });
  });
  require('./local.cjs');
  try{require(path.join(root,'lib/main.js'));}catch(e){fs.writeFileSync(path.join(cwd,'start-error'),String(e));app.exit(1);}
}
fs.writeFileSync(guard,'('+localOnly.toString()+')()');
fs.writeFileSync(boot,'('+bootstrap.toString()+')()');
const cli=path.join(project,'node_modules/@deepseek-ai/dsh/lib/bin.js');
execFileSync(process.execPath,['--require',guard,cli,'--profile','fixture','--from-default-profile','web','--dump-config'],
  {cwd:tmp,env,windowsHide:true,stdio:'ignore',timeout:30000});
fs.mkdirSync(profile,{recursive:true});
const manifest=JSON.parse(fs.readFileSync(path.join(home,'profiles/fixture/package.json')));
const name='dsh-dfy-memory',dest=path.join(profile,'node_modules',name);
fs.mkdirSync(dest,{recursive:true});
for(const file of ['lib','index.js','client.js','package.json','cordis.patch.yml'])fs.cpSync(path.join(root,file),path.join(dest,file),{recursive:true});


function auditProbe(host,root,current){
  const audit=path.join(root,'a4-check');
  const check=setInterval(()=>{
    if(!fs.existsSync(audit))return;
    const date=fs.readFileSync(audit,'utf8');
    const result=current()?.reconcile(date);
    if(!result)return;
    const {rows,links,gaps}=result;
    if(fs.existsSync(audit+'.compare')){
      try{
        const preview=current().preview({date,root:path.join(path.dirname(root),'.dsh','sessions')});
        if(!preview)return;
        fs.writeFileSync(audit+'.report',JSON.stringify({report:preview.report,count:preview.input.length}));
      }catch(error){
        fs.writeFileSync(audit+'.report',JSON.stringify({error:error.message}));
      }
    }
    fs.writeFileSync(audit+'.tmp',JSON.stringify({rows:rows.length,
      same:rows.filter(r=>r.text==='fixture-question').map(r=>r.source).sort(),
      linked:links.map(l=>[l.kind,l.status,rows.some(r=>r.id===l.id && r.text==='fixture-question')]),
      gaps:gaps.length}));
    fs.renameSync(audit+'.tmp',audit+'.json');
    clearInterval(check);
  },100);
  host.effect(()=>()=>clearInterval(check));
}
function resumeProbe(host,root){
  host.on('session/event',(session,event)=>{
    if(session.id==='qqb-p-123' && event.type==='turn/end' && fs.existsSync(path.join(root,'fixture-rate-limit'))){
      const reason=event.data.reason;
      fs.writeFileSync(path.join(root,'limited'),JSON.stringify({kind:reason.kind,code:reason.failure?.code??reason.error?.code}));
    }
  });
  const mark=path.join(root,'cursor-check');
  const timer=setInterval(()=>{
    if(!fs.existsSync(mark))return;
    const session=host.sessions.get('qqb-p-123');
    if(!session)return;
    const from=Number(fs.readFileSync(mark,'utf8'));
    const extra=session.snapshotEvents(from,session.seq).map(e=>e.type);
    fs.writeFileSync(mark+'.tmp',JSON.stringify({seq:session.seq,extra}));
    fs.renameSync(mark+'.tmp',mark+'.json');
    clearInterval(timer);
  },50);
  host.effect(()=>()=>clearInterval(timer));
}
function bigProbe(ctx,root){
  const timer=setInterval(async()=>{
    if(!fs.existsSync(path.join(root,'big-run')))return;
    clearInterval(timer);
    const {openChatJournal}=await import('./lib/chat-journal.js');
    const binding=createBinding({bindingFile:path.join(root,'big-binding.json')});
    binding.change('big',0);
    const {boundAt:time,grant,revision}=binding.read();
    const events=[];
    const emit=(type,data)=>events.push({type,data,time,seq:events.length,surfaceOp:'append'});
    const session={id:'big',get seq(){return events.length;},snapshotEvents:(a,b)=>events.slice(a,b)};
    const db=openChatJournal({binding,file:path.join(root,'big.sqlite'),agent:{id:'big',session}});
    db.register({sessionId:'big',grant,revision,origin:'dsh-direct',requestId:'big'});
    emit('turn/start',{turn:1});
    emit('step/start',{turn:1,step:1});
    emit('user/message',{id:'big',source:{kind:'user',rpcId:'big'},content:[{type:'text',text:'🌊'.repeat(4*1024*1024)}]});
    emit('assistant/message',{turn:1,step:1,message:{id:'r',source:{kind:'model'},content:[{type:'text',text:'fixture'}]}});
    emit('step/end',{turn:1,step:1});
    emit('turn/end',{turn:1,reason:{kind:'completed'}});
    const start=performance.now();
    const {inserted}=db.flush();
    const ms=performance.now()-start;
    db.close();
    fs.writeFileSync(path.join(root,'big-end'),JSON.stringify({inserted,ms}));
  },10);
  ctx.effect(()=>()=>clearInterval(timer));
}
async function measure(page){
  async function interact(active=false){
    const start=performance.now();
    const tab=name=>page.locator('.dfy-tabs').getByRole('button',{name,exact:true});
    await tab('大肥鱼状态').click();
    await page.getByText('今天日记',{exact:true}).waitFor();
    await tab('数据目录').click();
    assert.equal(await tab('数据目录').getAttribute('aria-pressed'),'true');
    await tab('运行日志').click();
    const ms=performance.now()-start;
    console.log(active?'Busy':'Idle','3 desktop tabs ms',Math.round(ms));
    if(active)assert.ok(!fs.existsSync(path.join(dataRoot,'load-end')));
  }
  await interact();
  await verifyLoad(page,dataRoot,()=>interact(true));
  const big=path.join(dataRoot,'big-end'),start=performance.now();
  fs.writeFileSync(path.join(dataRoot,'big-run'),'1');
  const timings=[];
  do{
    const at=performance.now();
    assert.ok(await page.evaluate(async()=>(await fetch('/api/dfy-memory/panel/chat-origin')).ok));
    timings.push(performance.now()-at);
    assert.ok(performance.now()-start<8000);
  }while(!fs.existsSync(big));
  const {inserted,ms}=JSON.parse(fs.readFileSync(big));
  assert.equal(inserted,2);
  const db=new DatabaseSync(path.join(dataRoot,'big.sqlite'),{readOnly:true});
  try{assert.equal(db.prepare('select max(length(cast(text as blob))) n from messages').get().n,16*1024*1024);}
  finally{db.close();}
  timings.sort((a,b)=>a-b);
  console.log('16 MiB flush / panel samples / p95 / max ms',Math.round(ms),timings.length,Math.round(timings[Math.floor(.95*timings.length)]),Math.round(timings.at(-1)));
  for(const name of ['load-start','big-run'])fs.unlinkSync(path.join(dataRoot,name));
}

const entry=path.join(dest,'index.js'),client=path.join(dest,'client.js');
fs.copyFileSync(path.join(root,'scripts/verify-solitude-profile.mjs'),path.join(dest,'verify-solitude-profile.mjs'));
const marker="ctx.inject?.(['agents','sessions','llm'],host=>{";
fs.writeFileSync(entry,"import {observeSolitude} from './verify-solitude-profile.mjs';\n"+
  fs.readFileSync(entry,'utf8').replace(marker,marker+'\n observeSolitude(host,config,binding);('+resumeProbe.toString()+')(host,config.dataRoot);'+
    (auditHistory?'('+auditProbe.toString()+')(host,config.dataRoot,()=>listener);':''))
    .replace('const hub = {',m=>'('+probe.toString()+')(ctx,config.dataRoot);\n('+loadProbe.toString()+')(ctx,config.dataRoot);\n('+bigProbe.toString()+')(ctx,config.dataRoot);\n'+m));
fs.writeFileSync(client,fs.readFileSync(client,'utf8').replace('apply(ctx) {',m=>m+'\n('+observe.toString()+')(ctx);'));
manifest.dsh.profile.bundles.push(name);
manifest.dependencies[name]='file:node_modules/'+name;
fs.writeFileSync(path.join(profile,'package.json'),JSON.stringify(manifest));
fs.writeFileSync(path.join(profile,'cordis.patch.yml'),JSON.stringify([{id:'dfy-memory',config}]));
async function start(){
  const instance=await electron.launch({executablePath:exe,env,cwd:tmp,timeout:30000,
    args:['--user-data-dir='+path.join(tmp,'userData'),'--disable-background-networking','--disable-sync','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1',boot]});
  return instance;
}
async function open(instance){
  const page=await instance.firstWindow({timeout:12000});
  page.setDefaultTimeout(8000);
  const welcome=instance.windows().find(p=>p!==page)??await instance.waitForEvent('window',{predicate:p=>p!==page,timeout:14000});
  await welcome.getByText('添加 API Key',{exact:true}).filter({visible:true}).first().click();
  await welcome.getByText('稍后配置',{exact:true}).click();
  await page.waitForFunction(()=>typeof window.fixtureOpen==='function');
  assert.ok(page.url().startsWith('dsh-app://app/'));
  await wait(3500);
  console.log('Desktop workspace ready',await instance.evaluate(({app})=>[app.getVersion(),process.versions.electron]));
  await page.keyboard.press('Escape');
  await wait(400);
  await openSettings(page);
  return page;
}
async function openSettings(page){
  await page.getByRole('button',{name:'账号菜单'}).click();
  await page.getByText('设置',{exact:true}).first().click();
  await page.getByText('大肥鱼记忆',{exact:true}).first().click();
  await page.locator('.dfy-shell').waitFor();
  return page;
}
const lib=p=>import(pathToFileURL(path.join(bridge,p)));
const {NodeApiClient,unwrap}=await lib('src/dsh-client.js');
const {createMemoryLink}=await lib('bridge-plugins/_host/memory-link.mjs');
const {createMemoryTransport}=await lib('bridge-plugins/_host/memory-auth.mjs');
const sessionId='qqb-p-123';
function transport(page){
  // Logical origin only. All requests traverse the desktop's authenticated dsh-app protocol.
  const origin='http://127.0.0.1:1';
  const host=new NodeApiClient(origin);
  host.doFetch=async(input,init={})=>{
    const u=new URL(input,origin);
    assert.ok(u.origin===origin||u.href.startsWith('dsh-app://app/'));
    assert.ok(u.pathname.startsWith('/api/'));
    const result=await page.evaluate(async({route,method,headers,body})=>{
      const res=await fetch(route,{method,headers,body,redirect:'error'});
      return {status:res.status,text:await res.text()};
    },{route:u.pathname+u.search,method:init.method,headers:Object.fromEntries(new Headers(init.headers)),body:init.body});
    return new Response(result.text,{status:result.status,headers:{'content-type':'application/json'}});
  };
  const request={post:async(url,{headers,data})=>{
    const r=await host.doFetch(url,{method:'POST',headers:{...headers,'content-type':'application/json'},body:JSON.stringify(data)});
    return {status:()=>r.status};
  }};
  return {host,request,origin};
}
function linked(t){
  const binding=JSON.parse(fs.readFileSync(config.bindingFile));
  assert.equal(binding.chatSessionId,sessionId);
  const memory={sessionId,grant:binding.grant,revision:binding.revision};
  const current=()=>memory;
  const link=createMemoryLink({getBase:()=>t.origin,current,transport:createMemoryTransport(()=>t.host,current),trace:()=>{}});
  return {...t,link,memory};
}
async function setup(page){
  const t=transport(page),host=t.host;
  const workspace=unwrap(await host.workspace.create({path:tmp}),'fixture workspace');
  unwrap(await host.sessions.create({workspaceId:workspace.workspace.workspaceId,sessionId}),'create');
  unwrap(await host.sessions.rename({sessionId,title:'虚构桌面会话'}),'rename');
  const button=name=>page.getByRole('button',{name,exact:true}).first();
  await button('刷新会话').click();
  await button('选择会话').click();
  await page.getByRole('button',{name:new RegExp(sessionId)}).click();
  await button('确认绑定').click();
  await button('解除绑定').waitFor();
  console.log('Desktop bound');
  const c=linked(t);
  if(!process.argv.includes('--a3') && !auditHistory)await measure(page);
  await verify({...c,page,config,unwrap,qqBridge:bridge,modelSwitch:true,openSettings});
  fs.writeFileSync(path.join(dataRoot,'solitude-start'),'start');
  const result=path.join(dataRoot,'solitude-result.json');
  for(let i=0;i<200&&!fs.existsSync(result);i++)await wait(50);
  assert.deepEqual(JSON.parse(fs.readFileSync(result)),{calls:2,registered:0,events:0,persisted:0,tools:0,archiveChanges:0});
  fs.unlinkSync(path.join(dataRoot,'solitude-start'));
  console.log('Desktop solitude isolated');
  return {...c,workspaceId:workspace.workspace.workspaceId};
}

const journal=path.join(dataRoot,'state','chat-journal.sqlite');
function counts(){
  const db=new DatabaseSync(journal,{readOnly:true});
  try{
    assert.equal(db.prepare('pragma integrity_check').get().integrity_check,'ok');
    const direct=db.prepare('select text from messages order by seq').all().map(x=>x.text);
    const pos=db.prepare('select pos from progress').get().pos;
    const qq=db.prepare('select status,text from qq order by text,status').all();
    return {direct,pos,qq};
  }finally{db.close();}
}
async function until(fn,ms=20000){
  const end=performance.now()+ms;
  while(!await fn()){
    assert.ok(performance.now()<end,'timeout: '+String(fn).slice(0,80));
    await wait(100);
  }
}
async function disconnect(page){
  await page.keyboard.press('Escape');
  await page.evaluate(id=>window.fixtureOpen(id),sessionId);
  const editor=page.locator('[contenteditable=true]:visible').last();
  await editor.waitFor();
  await page.evaluate(()=>{
    const original=window.fetch;
    window.fetch=async function(url,init){
      if(String(url).endsWith('/panel/chat-origin')&&init?.method==='POST'&&!window.releaseRegistration)
        await new Promise(r=>window.releaseRegistration=r);
      return original.call(this,url,init);
    };
  });
  await editor.click();
  await page.keyboard.insertText('fixture-question');
  await page.keyboard.press('Enter');
  await page.getByText('fixture-answer-6',{exact:true}).first().waitFor();
  await page.waitForFunction(()=>window.releaseRegistration!==undefined);
  const start=Date.now();
  fs.writeFileSync(path.join(tmp,'offline'),'1');
  await until(()=>fs.existsSync(path.join(tmp,'cut')),3000);
  await page.evaluate(()=>window.releaseRegistration());
  const pending=()=>page.evaluate(()=>JSON.parse(sessionStorage.getItem('dfy.pendingOrigins.v1'))?.ids.length??0);
  const reach=()=>page.evaluate(async()=>fetch('/api/dfy-memory/panel/chat-origin',{signal:AbortSignal.timeout(2000)}).then(r=>r.ok,()=>false));
  assert.equal(await reach(),false);
  assert.equal(await pending(),1);
  console.log('TCP cut, sockets disconnected',fs.readFileSync(path.join(tmp,'cut'),'utf8'));
  return async()=>{
    const duration=120000;
    while(Date.now()-start<duration){
      await wait(Math.min(15000,duration-(Date.now()-start)));
      assert.equal(await reach(),false);
      assert.equal(await pending(),1);
      assert.equal(pendingRows(),65);
      assert.equal(commits,0);
    }
    assert.equal(await reach(),false);
    assert.equal(await pending(),1);
    fs.unlinkSync(path.join(tmp,'offline'));
    console.log('Desktop outage ms / failed Bridge relay calls',Date.now()-start,blocked);
    await until(reach);
    await until(async()=>await pending()===0,45000);
    await until(()=>counts().direct.length===6);
    assert.deepEqual(counts().direct.slice(-2),['fixture-question','fixture-answer-6']);
    console.log('Delayed direct registration recovered');
  };
}
// Isolated Bridge process. Only the fixture's loopback relay accepts writes.
async function runWorker(){
  const {openOutbox}=await lib('src/chat-outbox.js');
  const {bridgeHarness}=await lib('scripts/audit-bridge-harness.mjs');
  const {base,binding}=await new Promise(resolve=>process.once('message',resolve));
  assert.match(base,/^http:\/\/127\.0\.0\.1:\d+$/);
  const h=await bridgeHarness({
    config:{plugins:{'memory-link':{enabled:true,chatJournal:true}}},
    globals:{
      openOutbox:args=>openOutbox({...args,file:path.join(tmp,'pending.sqlite')}),
      fetch:async()=>{throw Error('unexpected platform fetch');}
    }
  });
  const key='private:123';
  h.setMode('reserved2');
  h.state.sessions[key]=binding.chatSessionId;
  h.state.sessionPolicies[key]=h.sessionPolicy(key);
  const dir=path.join(h.temp,'state','dfy-private');
  fs.mkdirSync(dir,{recursive:true});
  fs.writeFileSync(path.join(dir,'binding.json'),JSON.stringify(binding));
  h.api.resolveBase=()=>base;
  h.api.doFetch=async(url,init)=>{
    assert.equal(String(url),base+'/api/dfy-memory/chat-qq');
    return fetch(url,{...init,redirect:'error'});
  };
  h.getSocialV2State(key);
  h.socialV2.paused=true;
  process.on('message',async command=>{
    if(command==='receive'){
      for(let i=0;i<65;i++)await h.handleIncoming('private',123,{
        user_id:123,message_id:9000+i,message:[{type:'text',data:{text:'offline-'+i}}]
      },h.cfg);
      assert.equal(h.calls.prompts.length,0);
    }
    if(command==='flush')await h.chatOutbox.flush();
    if(command==='close'){await h.close();process.exit(0);}
    process.send(h.chatOutbox.count());
  });
  process.send(h.chatOutbox.count());
}

import http from 'node:http';
import {once} from 'node:events';
const queueFile=path.join(tmp,'pending.sqlite');
let worker,active,relay,base,commits=0,blocked=0,release=false;
async function gateway(){
  relay=http.createServer(async(req,res)=>{
    try{
      if(req.method!=='POST'||req.url!=='/api/dfy-memory/chat-qq'||req.headers['x-dfy-grant']!==active.memory.grant)
        return res.writeHead(403).end();
      const chunks=[];
      for await(const part of req)chunks.push(part);
      const headers=Object.fromEntries(Object.entries(req.headers).filter(([k])=>k.startsWith('x-dfy-')));
      headers['content-type']='application/json';
      const r=await active.host.doFetch(req.url,{method:'POST',headers,body:Buffer.concat(chunks).toString()});
      if(r.ok){
        commits++;
        if(!release)return res.destroy();
      }
      res.writeHead(r.status,{'content-type':'application/json'}).end(await r.text());
    }catch{blocked++;res.destroy();}
  });
  relay.listen(0,'127.0.0.1');
  await once(relay,'listening');
  base='http://127.0.0.1:'+relay.address().port;
}
async function ask(command){
  assert.equal(worker.exitCode,null);
  const reply=once(worker,'message',{signal:AbortSignal.timeout(10000)});
  worker.send(command);
  return (await reply)[0];
}
async function launchBridge(){
  worker=fork(path.join(tmp,'worker.mjs'),[],{cwd:tmp,env,windowsHide:true,execArgv:[]});
  return ask({base,binding:JSON.parse(fs.readFileSync(config.bindingFile))});
}
async function stopBridge(){
  if(worker?.exitCode===null && !worker.signalCode){
    const gone=once(worker,'exit');
    worker.kill('SIGKILL');
    await gone;
  }
  worker=null;
}
function pendingRows(){
  const db=new DatabaseSync(queueFile,{readOnly:true});
  try{
    assert.equal(db.prepare('pragma integrity_check').get().integrity_check,'ok');
    return db.prepare('select count(*) n from pending').get().n;
  }finally{db.close();}
}
async function crashDesktop(){
  const closed=once(instance,'close',{signal:AbortSignal.timeout(12000)});
  fs.writeFileSync(path.join(tmp,'stop-test-host'),'1');
  await until(()=>fs.existsSync(path.join(tmp,'host-stopped')),3000);
  await instance.evaluate(({app},root)=>{
    if(app.getAppPath()!==root||process.type!=='browser')throw Error('wrong desktop');
    process.kill(process.pid,'SIGKILL');
  },app).catch(()=>{});
  await closed;
  instance=null;
}
async function recovery(page){
  await gateway();
  assert.equal(await launchBridge(),0);
  const before=counts();
  const reconnect=await disconnect(page);
  assert.equal(await ask('receive'),65);
  await until(()=>blocked>0);
  assert.equal(commits,0);
  assert.equal(counts().qq.length,5);
  await stopBridge();
  assert.equal(pendingRows(),65);
  assert.equal(await launchBridge(),65);
  assert.equal(await ask('flush'),65);
  console.log('Bridge killed offline, recovered 65 pending');
  await reconnect();
  await until(async()=>{await ask('flush');return commits>0;});
  await stopBridge();
  assert.equal(pendingRows(),65);

  const editor=page.locator('[contenteditable=true]:visible').last();
  for(const n of [7,8]){
    await editor.click();
    await page.keyboard.insertText('fixture-question');
    await page.keyboard.press('Enter');
    await page.getByText('fixture-answer-'+n,{exact:true}).first().waitFor();
  }
  await until(()=>counts().direct.length===10);
  const committed=counts();
  assert.deepEqual(committed.direct.slice(-4),['fixture-question','fixture-answer-7','fixture-question','fixture-answer-8']);
  console.log('Bridge stopped, two identical direct turns OK');
  assert.equal(committed.qq.length,69);
  assert.ok(committed.pos>before.pos);
  assert.deepEqual(committed.direct.slice(0,4),before.direct);
  await crashDesktop();
  console.log('Host and desktop terminated after commit without ACK');
  await wait(1100);
  assert.deepEqual(counts(),committed);
  instance=await start();
  const reopened=await open(instance);
  active=linked(transport(reopened));
  await reopened.keyboard.press('Escape');
  await reopened.evaluate(id=>window.fixtureOpen(id),sessionId);
  await reopened.getByText('fixture-answer-8',{exact:true}).first().waitFor();
  const mark=path.join(dataRoot,'cursor-check');
  fs.writeFileSync(mark,String(committed.pos));
  await until(()=>fs.existsSync(mark+'.json'));
  const {seq,extra}=JSON.parse(fs.readFileSync(mark+'.json'));
  console.log('Host events added on reopen',extra);
  assert.ok(extra.every(type=>type==='session/end-seed'));
  assert.equal(seq,committed.pos+extra.length);
  await until(()=>counts().pos===seq);
  assert.deepEqual(counts(),{...committed,pos:seq});
  release=true;
  assert.equal(await launchBridge(),65);
  await until(async()=>await ask('flush')===0);
  assert.equal(pendingRows(),0);
  const recovered=counts();
  await ask('receive');
  await until(async()=>await ask('flush')===0);
  assert.deepEqual(counts(),recovered);
  const replayed=counts();
  assert.equal(replayed.qq.length,70);
  assert.equal(new Set(replayed.qq.filter(x=>x.text.startsWith('offline-')).map(x=>x.text)).size,65);
  assert.deepEqual(replayed.direct,committed.direct);
  assert.ok(replayed.pos>=committed.pos);
  console.log('Desktop reopened: 10 direct, 70 QQ, 65 queued -> 0, integrity OK, cursor',before.pos,committed.pos,replayed.pos);
  fs.writeFileSync(path.join(dataRoot,'fixture-rate-limit'),'1');
  const requestId=crypto.randomUUID();
  await active.link.registerPrompt(active.memory,requestId);
  unwrap(await active.host.sessions.prompt({sessionId,mode:'queue',requestId,
    content:[{type:'text',text:'fixture-rate-limit'}]}),'limited wake');
  const limited=path.join(dataRoot,'limited');
  await until(()=>fs.existsSync(limited),60000);
  const reason=JSON.parse(fs.readFileSync(limited));
  console.log('Rate limit terminal outcome',reason);
  assert.deepEqual(reason,{kind:'error',code:'RATE_LIMIT'});
  await until(()=>counts().pos>replayed.pos);
  assert.deepEqual(counts().direct,replayed.direct);
  assert.deepEqual(counts().qq,replayed.qq);
  console.log('Rate-limited wake: no chat or send record');
  await openSettings(reopened);
  await reopened.getByRole('button',{name:'解除绑定',exact:true}).first().click();
  await reopened.getByRole('button',{name:'确认解绑',exact:true}).first().click();
  await until(()=>JSON.parse(fs.readFileSync(config.bindingFile)).chatSessionId===null);
  console.log('Desktop unbind OK');
}

fs.writeFileSync(path.join(tmp,'worker.mjs'),"import fs from 'node:fs';import path from 'node:path';import assert from 'node:assert/strict';import {pathToFileURL} from 'node:url';\n"+
  'const tmp=process.cwd(),bridge='+JSON.stringify(bridge)+',lib='+lib.toString()+';\nawait ('+runWorker.toString()+')();');
let instance;
try{
  instance=await start();
  const page=await open(instance);
  active=await setup(page);
  if(auditHistory){
    const {dayOf}=await import('../lib/chatlog.js');
    const mark=path.join(dataRoot,'a4-check');
    if(compare)fs.writeFileSync(mark+'.compare','1');
    fs.writeFileSync(mark,dayOf(Date.now()));
    await until(()=>fs.existsSync(mark+'.json'));
    assert.deepEqual(JSON.parse(fs.readFileSync(mark+'.json')),{rows:9,same:['dsh','dsh','qq'],
      linked:[['snapshot','received',true]],gaps:0});
    console.log('A4 desktop: 9 rows, 3 identical texts retained, compact snapshot linked, zero gaps');
    if(compare){
      const {report,count,error}=JSON.parse(fs.readFileSync(mark+'.report'));
      assert.ok(report,error);
      console.log('A5 desktop comparison',report);
      assert.equal(count,7);
      assert.equal(report.dsh.blocked,true);
      assert.equal(report.dsh.accepted,4);
      assert.equal(report.qq.matched,1);
      assert.equal(report.qq.changedText,1);
      assert.equal(report.qq.currentOnly,2);
      assert.equal(report.qq.failed,1);
      assert.equal(report.qq.unknown,1);
      const {verifyStream}=await import('./verify-a5-stream.mjs');
      await verifyStream({lib,config,journal,active});
    }
  }else if(process.argv.includes('--a3')){
    const {verifyMedia}=await import('./verify-a3-media.mjs');
    await verifyMedia({bridge,config,journal,host:active.host,rebind:async()=>{
      const next='fixture-a3-new';
      unwrap(await active.host.sessions.create({workspaceId:active.workspaceId,sessionId:next}),'second fixture');
      const button=name=>page.getByRole('button',{name,exact:true}).first();
      await button('刷新会话').click();
      await button('选择会话').click();
      await page.getByRole('button',{name:new RegExp(next)}).click();
      await button('确认换绑').click();
      await until(()=>JSON.parse(fs.readFileSync(config.bindingFile)).chatSessionId===next);
    }});
  }else await recovery(page);
}finally{
  await stopBridge();
  relay?.close();
  await instance?.close();
}

