import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {pathToFileURL} from 'node:url';

// Only injected into a temporary Web profile. No provider network calls.
export function probe(ctx){
  let turn=0;
  ctx.inject(['llm'],host=>{
    const demo={provider:'fixture',id:'demo',name:'Demo',reasoning:{efforts:[{id:'high',name:'High'}]}};
    const stream=async function*(){
      yield {type:'text-delta',index:0,text:'fixture-answer-'+(++turn)};
      yield {type:'finish',reason:{kind:'stop'}};
    };
    host.llm.registerAdapter(['fixture'],{
      providerInfo:id=>({id,name:'Fixture'}),providerRetryPolicy:()=>undefined,
      listModels:async()=>[demo],resolveModel:async()=>demo,prepareCall:async()=>({model:demo,stream}),stream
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

export async function verifyLoad(page,root){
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
  while(!fs.existsSync(path.join(root,'load-end'))){
    assert.ok(performance.now()-start<30000,'backlog timeout');
    durations.push(await sample());
  }
  assert.ok(durations.length>1);
  const {DatabaseSync}=await import('node:sqlite');
  const db=new DatabaseSync(path.join(root,'load.sqlite'),{readOnly:true});
  try{
    assert.equal(db.prepare('SELECT pos FROM progress').get().pos,50000);
    assert.equal(db.prepare('SELECT count(*) n FROM messages').get().n,0);
  }finally{db.close();}
  const batches=JSON.parse(fs.readFileSync(path.join(root,'load-end'),'utf8'));
  assert.equal(batches.length,49);
  console.log('Max batch ms / slowest panel request index',Math.round(Math.max(...batches)),
    durations.indexOf(Math.max(...durations)));
  durations.sort((a,b)=>a-b);
  console.log('Backlog OK, panel requests / p95 ms / max ms / total ms',durations.length,
    Math.round(durations[Math.floor(durations.length*.95)]),
    Math.round(Math.max(...durations)),Math.round(performance.now()-start));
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

export async function verify({page,host,memory,config,unwrap,link,reconnect,p3}){
  const catalog=async()=>{
    const result=await host.callUnary('models.catalog',{}).catch(()=>null);
    return unwrap(result?.result?.ok?result:await host.callUnary('session.modelCatalog',{}),'catalog');
  };
  const before=(await catalog()).default;
  await page.getByRole('button',{name:'选择对话模型'}).click();
  const model=page.getByRole('combobox',{name:'对话模型',exact:true});
  await model.selectOption({label:'Fixture · Demo (demo)'});
  await page.getByRole('combobox',{name:'思考强度',exact:true}).selectOption('high');
  await page.getByRole('button',{name:'应用到当前会话'}).click();
  await page.getByText('已更新当前会话的对话模型').waitFor();
  await page.getByRole('button',{name:'刷新模型'}).click();
  const projection=unwrap(await host.callUnary('session.projections',{sessionId:memory.sessionId}),'projection');
  assert.equal(projection.values.modelSelection.next.model,'demo');
  assert.equal(projection.values.modelSelection.next.reasoningEffort,'high');
  assert.deepEqual((await catalog()).default,before);
  console.log('Chat model OK: pending selection, effort, unchanged global default');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(500);
  const roles=p3?await roleFixture(page,p3,memory):null;
  const requestId=roles?roles.prompt.requestId:randomUUID();
  if(config.chatJournal){
  await assert.rejects(link.registerPrompt(memory,requestId,'dsh-direct'));
  const wrong=await page.request.post(new URL('/api/dfy-memory/chat-origin',page.url()).href,{
    headers:{'x-dfy-session':memory.sessionId,'x-dfy-revision':String(memory.revision),'x-dfy-grant':randomUUID()},
    data:{version:1,requestId,origin:'qq-wake'}});
  assert.equal(wrong.status(),403);
  const forged=await page.request.post(new URL('/api/dfy-memory/panel/chat-origin',page.url()).href,{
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
  const later=randomUUID();
  await link.registerPrompt(memory,later);
  unwrap(await host.sessions.prompt({...payload,requestId:later}),'second synthetic wake');
  await page.getByText('fixture-answer-3',{exact:true}).first().waitFor();
  const background=randomUUID();
  await link.registerPrompt(memory,background,'background');
  unwrap(await host.sessions.prompt({...payload,requestId:background,content:[{type:'text',text:'fixture-background'}]}),'background');
  await page.getByText('fixture-answer-4',{exact:true}).first().waitFor();
  await editor.click();
  await page.keyboard.insertText('fixture-question');
  await page.keyboard.press('Enter');
  await page.getByText('fixture-answer-5',{exact:true}).first().waitFor();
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
  } finally {db.close();}
  console.log('A2 OK: only editor input and its visible answer persisted');
  console.log('A1 OK: authenticated registration, editor submission, visible answer and retry');
  await page.keyboard.press('Control+Alt+Comma');
  await page.getByText('大肥鱼记忆',{exact:true}).first().click();
  await page.getByRole('button',{name:'刷新会话',exact:true}).waitFor();
}
