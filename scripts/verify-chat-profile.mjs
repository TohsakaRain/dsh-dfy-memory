import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {randomUUID,createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';

// Only injected into a temporary Web profile. No provider network calls.
export function probe(ctx,root){
  let turn=0;
  ctx.inject(['llm'],host=>{
    const demo={provider:'fixture',id:'demo',name:'Demo',reasoning:{efforts:[{id:'high',name:'High'}]}};
    if(root)demo.context={contextWindow:131072};
    const models=[demo];
    if(root)models.push({...demo,id:'alternate',name:'Alternate',reasoning:{efforts:[
      {id:'low',name:'Fixture Low'},{id:'high',name:'Fixture High'}]}});
    const resolveModel=async(_,id)=>models.find(model=>model.id===id);
    const stream=async function*(options){
      if(root){
        const {appendFileSync,existsSync}=await import('node:fs');
        const {provider,model,reasoningEffort}=options;
        appendFileSync(root+'/fixture-calls.jsonl',JSON.stringify({provider,model,reasoningEffort})+'\n');
        if(existsSync(root+'/fixture-rate-limit')){
          yield {type:'finish',reason:{kind:'error',failure:{code:'RATE_LIMIT',status:429,message:'HTTP 429 fixture'}}};
          return;
        }
      }
      yield {type:'text-delta',index:0,text:'fixture-answer-'+(++turn)};
      yield {type:'finish',reason:{kind:'stop'}};
    };
    host.llm.registerAdapter(['fixture'],{
      providerInfo:id=>({id,name:'Fixture'}),providerRetryPolicy:()=>undefined,imageRequestPricing:()=>undefined,
      listModels:async()=>models,resolveModel,prepareCall:async(...args)=>({model:await resolveModel(...args),stream}),stream
    });
  });
}

export function observe(ctx){
  window.fixtureOpen=id=>ctx.get('uiWorkspace').openSession(id);
}

// Injected into the temporary host only. Use a separate synthetic event source
// so the backlog cannot become model input or affect the editor assertions.
export function loadProbe(ctx,root){
  const start=path.join(root,'load-start');
  let worker,begin;
  const timer=setInterval(()=>{
    if(!fs.existsSync(start))return;
    clearInterval(timer);
    const binding=createBinding({bindingFile:path.join(root,'load-binding.json')});
    binding.change('load',0);
    const {boundAt:time}=binding.read();
    const events=[];
    function append(type,data){events.push({type,data,seq:events.length,time,surfaceOp:'append'});}
    for(let turn=1;turn<=10000;turn++){
      append('turn/start',{turn});
      append('step/start',{turn,step:1});
      append('user/message',{id:'u'+turn,source:{kind:'user',rpcId:'r'+turn},content:[]});
      append('step/end',{turn,step:1});
      append('turn/end',{turn,reason:{kind:'completed'}});
    }
    const batches=[];
    const session={id:'load',seq:events.length,snapshotEvents(from,to){
      const before=performance.now();
      queueMicrotask(()=>{
        batches.push(performance.now()-before);
        if(to===events.length)fs.writeFileSync(path.join(root,'load-end'),JSON.stringify(batches));
      });
      return events.slice(from,to);
    }};
    const agent={id:'load',session};
    const host={agents:{get:()=>agent},on(){}};
    fs.writeFileSync(path.join(root,'load-ready'),'ready');
    begin=setInterval(()=>{
      if(!fs.existsSync(path.join(root,'load-run')))return;
      clearInterval(begin);
      worker=listenChat({host,binding,file:path.join(root,'load.sqlite')});
    },10);
  },25);
  ctx.effect(()=>()=>{clearInterval(timer);clearInterval(begin);worker?.stop();});
}

export async function verifyLoad(page,root,interact){
  const durations=[];
  async function sample(){
    const now=performance.now();
    const ok=await page.evaluate(async()=>(
      await fetch('/api/dfy-memory/panel/chat-origin',{cache:'no-store'})).ok);
    assert.ok(ok);
    return performance.now()-now;
  }
  const idle=[];
  for(let i=0;i<60;i++){
    idle.push(await sample());
    await page.waitForTimeout(15);
  }
  idle.sort((a,b)=>a-b);
  console.log('Idle panel p95 / max ms',Math.round(idle[57]),Math.round(idle.at(-1)));
  fs.writeFileSync(path.join(root,'load-start'),'start');
  for(let i=0;i<500 && !fs.existsSync(path.join(root,'load-ready'));i++)await page.waitForTimeout(20);
  assert.ok(fs.existsSync(path.join(root,'load-ready')));
  const start=performance.now();
  fs.writeFileSync(path.join(root,'load-run'),'run');
  const interaction=interact?.();
  while(!fs.existsSync(path.join(root,'load-end'))){
    assert.ok(performance.now()-start<30000,'backlog timeout');
    durations.push(await sample());
  }
  const total=performance.now()-start;
  await interaction;
  assert.ok(durations.length>1);
  const {DatabaseSync}=await import('node:sqlite');
  const db=new DatabaseSync(path.join(root,'load.sqlite'),{readOnly:true});
  try{
    assert.equal(db.prepare('SELECT pos FROM progress').get().pos,50000);
    assert.equal(db.prepare('SELECT count(*) n FROM messages').get().n,0);
  }finally{db.close();}
  const batches=JSON.parse(fs.readFileSync(path.join(root,'load-end'),'utf8'));
  assert.equal(batches.length,49);
  console.log('Batch p95 / max ms / slowest panel request index',Math.round([...batches].sort((a,b)=>a-b)[46]),Math.round(Math.max(...batches)),
    durations.indexOf(Math.max(...durations)));
  durations.sort((a,b)=>a-b);
  console.log('Backlog OK, panel requests / p95 ms / max ms / total ms',durations.length,
    Math.round(durations[Math.floor(durations.length*.95)]),
    Math.round(Math.max(...durations)),Math.round(total));
}

async function roleFixture(page,bridge,memory){
  const {bridgeHarness}=await import(pathToFileURL(path.join(bridge,'scripts/audit-bridge-harness.mjs')));
  const h=await bridgeHarness({config:{role:{injectEnabled:false}}});
  try{
    const key='private:123';
    h.setMode('reserved2');
    h.state.sessions[key]=memory.sessionId;
    h.state.sessionPolicies[key]=h.sessionPolicy(key);
    const dir=path.join(h.temp,'state','dfy-private');
    fs.mkdirSync(dir,{recursive:true});
    fs.writeFileSync(path.join(dir,'binding.json'),JSON.stringify({version:1,personaId:'default',boundAt:1,
      revision:memory.revision,chatSessionId:memory.sessionId,grant:memory.grant}));
    await h.deliverPrompt(key,'',{wakeReason:'admin'});
    assert.ok(h.calls.prompts[0]?.sessionId===memory.sessionId,'unexpected Bridge session replacement');
    const call=async(action='read',fields={})=>{
      const result=await page.evaluate(async body=>(await fetch('/api/dfy-memory/panel/roles',{
        method:'POST',headers:{'content-type':'application/json','x-dfy-panel':'settings'},body:JSON.stringify(body)
      })).json(),{action,...fields});
      assert.ok(result.ok,result.error);
      return result;
    };
    const card=await call('create',{version:(await call()).version,name:'fixture',
      sections:[{title:'fixture',text:'fixture-original',editable:true}]});
    const enabled=await call('injection',{version:card.version,enabled:true});
    assert.equal(enabled.policy.provider,'plugin');
    return {call,prompt:h.calls.prompts[0],revision:card.card.revision};
  }finally{await h.close();}
}

// Use the actual Bridge ingress and send chain with a fake OneBot endpoint.
// Only the authenticated local test host receives archive events.
async function verifyQQ(bridge,host,config,memory){
  const {bridgeHarness}=await import(pathToFileURL(path.join(bridge,'scripts/audit-bridge-harness.mjs')));
  let sends=0,offline=true,lost=false;
  const h=await bridgeHarness({config:{plugins:{'memory-link':{enabled:true,chatJournal:true}}},
    globals:{fetch:async()=>{
      const n=++sends;
      if(n===3)throw Error('fixture timeout');
      return {ok:true,json:async()=>n===2?{status:'failed',retcode:1}:
        {status:'ok',retcode:0,data:{message_id:n}}};
    }}});
  try {
    const key='private:123';
    h.setMode('reserved2');
    h.state.sessions[key]=memory.sessionId;
    h.state.sessionPolicies[key]=h.sessionPolicy(key);
    const dir=path.join(h.temp,'state','dfy-private');
    fs.mkdirSync(dir,{recursive:true});
    fs.copyFileSync(config.bindingFile,path.join(dir,'binding.json'));
    h.api.resolveBase=()=>host.resolveBase();
    h.api.doFetch=async(url,init)=>{
      if(offline || !url.endsWith('/chat-qq'))throw Error('fixture offline');
      const response=await host.doFetch(url,init);
      if(response.ok && !lost){
        lost=true;
        throw Error('fixture lost acknowledgement');
      }
      return response;
    };
    h.getSocialV2State(key);
    h.socialV2.paused=true;
    const message={user_id:123,message_id:-22,message:[{type:'text',data:{text:'fixture-question'}}]};
    for(let i=0;i<2;i++)await h.handleIncoming('private',123,message,h.cfg);
    assert.equal(h.calls.prompts.length,0);
    h.socialV2.paused=false;
    await assert.rejects(h.sendMessagesV2(key,['one','two','three','four'],[],-22));
    assert.equal(h.chatOutbox.count(),6);
    const start=performance.now();
    offline=false;
    while(h.chatOutbox.count()){
      assert.ok(performance.now()-start<10000,'QQ recovery timed out');
      await h.chatOutbox.flush();
      await new Promise(resolve=>setTimeout(resolve,10));
    }
    assert.ok(lost);
    assert.equal(sends,4);
    console.log('QQ queue recovered after lost acknowledgement, ms',Math.round(performance.now()-start));
  } finally {await h.close();}
}

export async function verify({page,host,memory,config,unwrap,link,reconnect,p3,qqBridge,modelSwitch,request=page.request,openSettings}){
  const switching=modelSwitch?await import('./verify-model-switch.mjs'):null;
  if(switching)await switching.checkPanel(page);
  assert.equal(await page.getByText('选择对话模型',{exact:true}).count(),0);
  // Select only the synthetic adapter on this disposable DSH host.
  unwrap(await host.sessions.selectModel({sessionId:memory.sessionId,provider:'fixture',model:'demo',reasoningEffort:'high'}),'fixture model');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(500);
  const roles=p3?await roleFixture(page,p3,memory):null;
  const requestId=roles?roles.prompt.requestId:randomUUID();
  if(config.chatJournal){
  await assert.rejects(link.registerPrompt(memory,requestId,'dsh-direct'));
  const wrong=await request.post(new URL('/api/dfy-memory/chat-origin',page.url()).href,{
    headers:{'x-dfy-session':memory.sessionId,'x-dfy-revision':String(memory.revision),'x-dfy-grant':randomUUID()},
    data:{version:1,requestId,origin:'qq-wake'}});
  assert.equal(wrong.status(),403);
  const forged=await request.post(new URL('/api/dfy-memory/panel/chat-origin',page.url()).href,{
    data:{requestId,sessionId:memory.sessionId,revision:memory.revision,origin:'qq-wake'}});
  assert.equal(forged.status(),403);
  await link.registerPrompt(memory,requestId);
  }
  const payload={sessionId:memory.sessionId,mode:'queue',requestId,content:roles?.prompt.content??[{type:'text',text:'fixture-wake'}]};
  unwrap(await host.sessions.prompt(payload),'synthetic wake');
  console.log('Bridge RPC OK');
  await page.waitForTimeout(700);
  await page.evaluate(id=>window.fixtureOpen(id),memory.sessionId);
  await page.getByText('fixture-answer-1',{exact:true}).first().waitFor();
  // Retry only after admission. Older hosts have a gap between queue removal
  // and user/message, and a prompt retry in that gap can dispatch twice.
  if(config.chatJournal)await link.registerPrompt(memory,requestId);
  unwrap(await host.sessions.prompt(payload),'replay after admission');
  console.log('Synthetic answer rendered');
  if(switching){
    await switching.choose(page,host,memory,unwrap);
    await switching.wake(qqBridge,host,memory,config,link,unwrap,true);
  }
  if(roles){
    const view=await roles.call();
    assert.equal(view.confirmed?.revision,roles.revision);
    const {createBinding}=await import('../lib/session-binding.js');
    const {createMemoryFacade,resolvePaths}=await import('../index.js');
    const facade=createMemoryFacade(resolvePaths(config),{binding:createBinding(config)});
    const excerpt='fixture-modified '.repeat(5).trim();
    const draft=facade.personal.save({category:'cards',title:'fixture',text:excerpt+'\nnot-selected'}).item;
    const args={version:view.version,section:view.card.sections[0].id,
      publish:{cardId:view.card.id,id:draft.id,version:draft.version,excerpt}};
    const preview=facade.role.tool({action:'previewPublish',...args});
    const edit=facade.role.tool({action:'publish',...args,proof:preview.proof});
    assert.ok(edit.ok,edit.error);
    assert.equal(edit.card.sections[0].text,excerpt);
    assert.ok(facade.personal.save({id:draft.id,expectedVersion:1,text:'later-draft'}).ok);
    roles.revision=edit.card.revision;
  }
  const editor=page.locator('[contenteditable=true]:visible').last();
  await editor.click();
  await page.keyboard.insertText('fixture-question');
  await page.keyboard.press('Enter');
  await page.getByText('fixture-answer-2',{exact:true}).first().waitFor();
  if(roles){
    assert.equal((await roles.call()).confirmed?.revision,roles.revision);
    console.log('P3/P4 OK: Bridge request and editor turn confirmed original and published versions');
    if(!config.chatJournal){
      assert.equal(fs.existsSync(path.join(config.dataRoot,'state','chat-journal.sqlite')),false);
      await page.keyboard.press('Control+Alt+Comma');
      await page.getByText('大肥鱼记忆',{exact:true}).first().click();
      await page.getByRole('button',{name:'刷新会话',exact:true}).waitFor();
      return;
    }
  }
  await reconnect?.();
  if(qqBridge)await verifyQQ(qqBridge,host,config,memory);
  if(switching){
    await switching.effort(page,'Fixture High');
    await switching.wake(qqBridge,host,memory,config,link,unwrap);
  }
  else {
    const later=randomUUID();
    await link.registerPrompt(memory,later);
    unwrap(await host.sessions.prompt({...payload,requestId:later}),'second synthetic wake');
  }
  await page.getByText('fixture-answer-3',{exact:true}).first().waitFor();
  const background=randomUUID();
  await link.registerPrompt(memory,background,'background');
  unwrap(await host.sessions.prompt({...payload,requestId:background,content:[{type:'text',text:'fixture-background'}]}),'background');
  await page.getByText('fixture-answer-4',{exact:true}).first().waitFor();
  await editor.click();
  await page.keyboard.insertText('fixture-question');
  await page.keyboard.press('Enter');
  await page.getByText('fixture-answer-5',{exact:true}).first().waitFor();
  if(switching)await switching.checkCalls(config,host,memory,unwrap);
  const {DatabaseSync}=await import('node:sqlite');
  const db=new DatabaseSync(path.join(config.dataRoot,'state','chat-journal.sqlite'),{readOnly:true});
  try {
    for(let i=0;i<80 && db.prepare('SELECT count(*) n FROM messages').get().n!==4;i++)await page.waitForTimeout(100);
    const origins=db.prepare('SELECT origin FROM requests ORDER BY firstSeq').all();
    assert.deepEqual(origins.map(r=>r.origin),['qq-wake','dsh-direct','qq-wake','background','dsh-direct']);
    const rows=db.prepare('SELECT who,text FROM messages ORDER BY seq').all();
    assert.deepEqual(rows.map(r=>r.who),['me','her','me','her']);
    assert.ok(rows[0].text==='fixture-question' && rows[1].text==='fixture-answer-2');
    assert.ok(rows[2].text==='fixture-question' && rows[3].text==='fixture-answer-5');
    assert.ok(db.prepare('SELECT pos FROM progress').get().pos>0);
    if(qqBridge){
      const qq=db.prepare('SELECT status,text,refs,platform FROM qq WHERE scope=(SELECT scope FROM progress)').all();
      const reply='reply:'+createHash('sha256').update(JSON.stringify({id:'-22'})).digest('hex');
      for(const [text,status] of Object.entries({one:'sent',two:'failed',three:'unknown',four:'sent'})){
        const row=qq.find(r=>r.text===text);
        assert.equal(row.status,status);
        assert.equal(!!row.platform,status==='sent');
        assert.deepEqual(JSON.parse(row.refs),text==='one'?[reply]:[]);
      }
      console.log('QQ batch: first-only reply, sent / failed / unknown / sent');
      assert.deepEqual(qq.map(r=>r.status).sort(),['failed','received','sent','sent','unknown']);
      assert.equal(qq.find(r=>r.status==='received').text,rows[0].text);
      assert.deepEqual(qq.filter(r=>r.status==='sent').map(r=>r.text).sort(),['four','one']);
      assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check,'ok');
      console.log('A2 mixed journal OK: direct 4, QQ 5 (received 1, sent 2, failed 1, unknown 1)');
    }
  } finally {db.close();}
  console.log('A2 OK: only editor input and its visible answer persisted');
  console.log('A1 OK: authenticated registration, editor submission, visible answer and retry');
  if(openSettings)return openSettings(page);
  await page.keyboard.press('Control+Alt+Comma');
  await page.getByText('大肥鱼记忆',{exact:true}).first().click();
  await page.getByRole('button',{name:'刷新会话',exact:true}).waitFor();
}
