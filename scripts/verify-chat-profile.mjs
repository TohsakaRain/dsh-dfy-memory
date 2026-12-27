import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {randomUUID} from 'node:crypto';

// Only injected into a temporary Web profile. No provider network calls.
export function probe(ctx,config,binding,createChatAnalysis){
  let agent,analysis,journal,turn=0;
  ctx.effect(()=>()=>journal?.close());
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
  function report(){
    const result=analysis?.inspect();
    if(!result)return;
    journal.flush();
    fs.writeFileSync(path.join(config.dataRoot,'a1-counts'),JSON.stringify({
      users:result.candidates.filter(e=>e.who==='me').length,
      replies:result.candidates.filter(e=>e.who==='her').length,
      wakes:result.counts['qq-wake']||0,unknown:result.counts.unknown||0,
      background:result.counts.background||0,
      final:result.candidates.some(e=>e.who==='her' && e.text==='fixture-answer-2')
    }));
  }
  ctx.on('agent/created',event=>{
    if(event.agent.id==='session-fixture-A')agent=event.agent;
  });
  ctx.on('session/event',(session,event)=>{
    if(session!==agent?.session)return;
    if(event.type==='user/message')journal?.flush();
    if(event.type==='turn/end')report();
  });
  return evidence=>{
    if(!agent)return false;
    analysis??=createChatAnalysis({binding,agent});
    journal??=openChatJournal({binding,agent,file:path.join(config.dataRoot,'a2.sqlite')});
    if(!journal?.register(evidence))return false;
    const ok=analysis.register(evidence);
    if(ok)report();
    return ok;
  };
}

export function observe(ctx){
  window.fixtureOpen=id=>ctx.get('uiWorkspace').openSession(id);
  window.fixtureBind=({id,revision})=>{
    const session=ctx.get('sessions')?.binding(id)?.session;
    if(!session)return false;
    const seen=new Map();
    const stop=session.subscribe(()=>{
      for(const {requestId} of session.getSnapshot().pendingSubmissions){
        if(!seen.has(requestId))seen.set(requestId,fetch('/api/dfy-memory/panel/chat-origin',{
          method:'POST',headers:{'content-type':'application/json'},redirect:'error',
          body:JSON.stringify({sessionId:id,revision,requestId})
        }).then(r=>r.status));
      }
    });
    window.fixtureFinish=()=>{stop();return Promise.all(seen.values());};
    return true;
  };
}

export async function verify({page,host,memory,config,unwrap,link}){
  const file=name=>path.join(config.dataRoot,'a1-'+name);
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
  const requestId=randomUUID();
  await assert.rejects(link.registerPrompt(memory,requestId,'dsh-direct'));
  const wrong=await page.request.post(new URL('/api/dfy-memory/chat-origin',page.url()).href,{
    headers:{'x-dfy-session':memory.sessionId,'x-dfy-revision':String(memory.revision),'x-dfy-grant':randomUUID()},
    data:{version:1,requestId,origin:'qq-wake'}});
  assert.equal(wrong.status(),403);
  const forged=await page.request.post(new URL('/api/dfy-memory/panel/chat-origin',page.url()).href,{
    data:{requestId,sessionId:memory.sessionId,revision:memory.revision,origin:'qq-wake'}});
  assert.equal(forged.status(),403);
  await link.registerPrompt(memory,requestId);
  const payload={sessionId:memory.sessionId,mode:'queue',requestId,content:[{type:'text',text:'fixture-wake'}]};
  unwrap(await host.sessions.prompt(payload),'synthetic wake');
  console.log('Bridge RPC OK');
  await page.waitForTimeout(700);
  await page.evaluate(id=>window.fixtureOpen(id),memory.sessionId);
  await page.getByText('fixture-answer-1',{exact:true}).first().waitFor();
  // Retry only after admission. Older hosts have a gap between queue removal
  // and user/message, and a prompt retry in that gap can dispatch twice.
  await link.registerPrompt(memory,requestId);
  unwrap(await host.sessions.prompt(payload),'replay after admission');
  console.log('Synthetic answer rendered');
  await page.waitForFunction(scope=>window.fixtureBind(scope),{id:memory.sessionId,revision:memory.revision},{timeout:5000});
  const editor=page.locator('[contenteditable=true]:visible').last();
  await editor.click();
  await page.keyboard.insertText('fixture-question');
  await page.keyboard.press('Enter');
  await page.getByText('fixture-answer-2',{exact:true}).first().waitFor();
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
  for(let i=0;i<50 && JSON.parse(fs.readFileSync(file('counts'),'utf8')).replies!==2;i++)await page.waitForTimeout(100);
  const statuses=await page.evaluate(()=>window.fixtureFinish());
  const counts=JSON.parse(fs.readFileSync(file('counts'),'utf8'));
  console.log('A1 registration status and counts',statuses,counts);
  assert.deepEqual(statuses,[200,200]);
  assert.deepEqual(counts,{users:2,replies:2,wakes:2,unknown:0,background:1,final:true});
  const {DatabaseSync}=await import('node:sqlite');
  const db=new DatabaseSync(path.join(config.dataRoot,'a2.sqlite'),{readOnly:true});
  try {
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
