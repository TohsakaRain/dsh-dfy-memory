import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createDailyDiary} from '../lib/daily-diary.js';
import {createMemoryFacade,resolvePaths,registerTools} from '../index.js';
import {dayOf} from '../lib/chatlog.js';
import {ReflectionFailure} from '../lib/reflection-failure.js';

for(const key of Object.keys(process.env)) if(/^DFY_/i.test(key)) delete process.env[key];
const minute=60000;
function fixture(t) {
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'dfy-day-'));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  t.mock.timers.enable({apis:['Date'],now:new Date(2031,4,5,21,59).getTime()});
  const paths=resolvePaths({dataRoot:root});
  const facade=createMemoryFacade(paths);
  const values={autoDiary:true,diaryHour:22};
  const current={grant:'a',chatSessionId:'fixture',boundAt:Date.now()-minute};
  const binding={read:()=>({...current}),authorize:()=>()=>true};
  const route={model:'mock',provider:'mock'};
  const agent={status:'idle',inbox:{hasPending:false},session:{id:'fixture',requestHeader:()=>({config:route})}};
  const calls=[];
  const host={agents:{get:()=>agent},sessions:{get:()=>undefined,prepare(id,{meta}){
    const messages=[];
    return {id,header:meta,append(type,data){if(type==='user/message')messages.push(data);},deriveMessages:()=>messages};
  }},llm:{async *stream(input){
    calls.push(input);
    yield {type:'text-delta',index:0,text:JSON.stringify({text:'我给自己留了一行字。'})};
    yield {type:'finish',reason:{kind:'stop'}};
  }}};
  const make=(options={})=>createDailyDiary({host,binding,facade,stateDir:paths.stateDir,
    tuning:()=>({values}),collect:()=>({excerpts:[]}),...options});
  return {root,facade,paths,agent,current,calls,make,values,host,route};
}

test('only actual run days qualify, including restart and idle background writing',async t=>{
  const {make,facade,calls}=fixture(t);
  const day=dayOf(Date.now());
  await make().tick();
  assert.equal(calls.length,0);
  t.mock.timers.tick(2*86400000);
  const worker=make();
  await worker.tick();
  assert.equal(calls.length,1);
  assert.deepEqual(calls[0].tools,[]);
  assert.equal(JSON.parse(calls[0].messages[0].content[0].text).date,day);
  assert.match(facade.diary.read({date:day}).text,/补写于 2031-05-07/);
  assert.ok(facade.diary.read({date:'2031-05-06'}).empty);
  t.mock.timers.tick(minute);
  await worker.tick();
  await make().tick();
  assert.equal(calls.length,2);
  assert.equal(facade.diary.status().todaySections,1);
});

test('midnight and parallel polls do not shift the target or append twice',async t=>{
  const {make,facade}=fixture(t);
  t.mock.timers.tick(120*minute);
  const day=dayOf(Date.now());
  let calls=0;
  const first=make({request:async()=>{
    calls++;
    await make({request:async()=>{calls++;}}).tick();
    t.mock.timers.tick(2*minute);
    return '跨日';
  }});
  await first.tick();
  assert.equal(calls,1);
  assert.match(facade.diary.read({date:day}).text,/补写于 2031-05-06/);
  assert.equal(facade.diary.status().todaySections,0);
});

test('busy, disabled, unbound, read-only and handwritten days make no model request',async t=>{
  const {make,values,current,agent,facade,calls}=fixture(t);
  t.mock.timers.tick(minute);
  await make({readOnly:true}).tick();
  values.autoDiary=false;
  await make().tick();
  values.autoDiary=true;
  current.grant=null;
  await make().tick();
  current.grant='b';
  agent.status='running';
  await make().tick();
  agent.status='idle';
  facade.diary.write({text:'自己写的'});
  await make().tick();
  assert.equal(calls.length,0);
  assert.equal(facade.diary.status().todaySections,1);
});

test('discard a late completion on interruption, lost grant or a competing manual entry',async t=>{
  const {make,agent,current,facade}=fixture(t);
  t.mock.timers.tick(minute);
  const worker=make({request:async()=>{
    worker.activity(agent.session,{type:'turn/start'});
    return '丢弃';
  }});
  await worker.tick();
  t.mock.timers.tick(6*minute);
  await make({request:async()=>{current.grant='changed';return '丢弃';}}).tick();
  assert.equal(facade.diary.status().todaySections,0);
  await make({request:async()=>{facade.diary.write({text:'手写'});return '丢弃';}}).tick();
  assert.doesNotMatch(facade.diary.read().text,/丢弃/);
  assert.equal(facade.diary.status().todaySections,1);
});

test('invalid responses have a persisted retry cap',async t=>{
  const {make,facade}=fixture(t);
  t.mock.timers.tick(minute);
  let calls=0;
  for(let n=0;n<5;n++){
    await make({request:async(host,route,signal,system,input,validate)=>{
      calls++;
      return validate({text:'拒绝',extra:true});
    }}).tick();
    t.mock.timers.tick(16*minute);
  }
  assert.equal(calls,3);
  assert.equal(facade.diary.status().todaySections,0);
});

test('a short digest covers changed decisions and open questions without touching raw or diary',async t=>{
  const {root,facade}=fixture(t);
  const day='2031-05-04';
  const dir=path.join(root,'archive','chat-logs');
  fs.mkdirSync(dir,{recursive:true});
  const file=path.join(dir,day+'.md');
  const source='先买陶土吧。\n还是去工作室借工具吧。\n好。烧制时间还没定。';
  fs.writeFileSync(file,source);
  const tools={};
  registerTools({tools:{register:x=>tools[x.name]=x}},facade);
  const call=async (name,args)=>(await tools[name].execute(args)).message;
  await call('dfy_context_raw',{day});
  const text='我和老大从买陶土改为借工作室工具。烧制时间未定。';
  assert.match(await call('dfy_context_summarize',{day,text}),/压好了/);
  assert.match(await call('dfy_context_search',{query:'烧制',source:'summary'}),/烧制/);
  assert.equal(fs.readFileSync(file,'utf8'),source);
  assert.equal(facade.diary.status().todaySections,0);
  assert.match(await call('dfy_diary_write',{text:'杯口歪得像在笑。'}),/写好了/);
  assert.equal(facade.diary.status().todaySections,1);
  assert.equal(facade.promises.list().length,0);
});

test('summary needs a complete, unchanged source, quotations are optional',async t=>{
  const {root,facade}=fixture(t);
  const dir=path.join(root,'archive','chat-logs');
  fs.mkdirSync(dir,{recursive:true});
  const day='2031-05-04', file=path.join(dir,day+'.md');
  fs.writeFileSync(file,'甲'.repeat(750));
  const tools={};
  registerTools({tools:{register:x=>tools[x.name]=x}},facade);
  const raw=offset=>tools.dfy_context_raw.execute({day,offset,limit:500});
  const save=async()=>(await tools.dfy_context_summarize.execute({day,text:'我和老大确定了写作计划。',force:true})).message;
  await raw(500);
  assert.match(await save(),/先读原声/);
  await raw(0);
  assert.match(await save(),/offset=500/);
  await raw(500);
  fs.appendFileSync(file,'乙');
  assert.match(await save(),/先读原声/);
  await raw(0);await raw(500);
  assert.match(await save(),/压好了/);
  const search=async source=>(await tools.dfy_context_search.execute({source,query:'写作计划'})).message;
  assert.match(await search('summary'),/写作计划/);
  assert.match(await search('raw'),/没真正命中/);
  fs.writeFileSync(file,'🌧'+'甲'.repeat(59)+'写作计划'+'乙'.repeat(89)+'🌦');
  const snippet=await search('raw');
  assert.match(snippet,/🌧.*写作计划.*🌦/);
  assert.ok(snippet.isWellFormed());
});

test('stored session uses its last model and never restores the chat agent',async t=>{
  const {make,host,calls,route}=fixture(t);
  t.mock.timers.tick(minute);
  host.agents.get=()=>undefined;
  const directory={
    workspaceRegistry:{archivedSessionIds:[]},
    sessionPersistence:{stat:async id=>({header:{id}})},
    sessionController:{projections:async()=>({kind:'sequenced',values:{modelSelection:{lastUsed:route}}})},
  };
  const worker=make({stored:()=>directory});
  await worker.tick();
  assert.equal(calls.length,1);
  assert.equal(calls[0].model,route.model);
});

test('a disabled setting invalidates a pending write, with no private text in logs',async t=>{
  const {make,values,facade}=fixture(t);
  t.mock.timers.tick(minute);
  const logs=[];
  const worker=make({trace:(...event)=>logs.push(event),request:async()=>{
    values.autoDiary=false;
    return 'private-draft';
  }});
  await worker.tick();
  assert.equal(facade.diary.status().todaySections,0);
  assert.doesNotMatch(JSON.stringify(logs),/private-draft/);
});

test('M9 private construction and stream failures share the persisted 5 and 10 minute retry schedule',async t=>{
  const {make,facade,paths}=fixture(t);
  t.mock.timers.tick(minute);
  const day=dayOf(Date.now());
  const state=()=>JSON.parse(fs.readFileSync(path.join(paths.stateDir,'daily-diary.json'),'utf8'));
  let calls=0;
  const request=async()=>{
    calls++;
    if(calls===1) throw new ReflectionFailure('session-prepare',undefined,'legacy');
    if(calls===2) throw new ReflectionFailure('model-stream');
    return '按期写下的日记。';
  };
  await make({request}).tick();
  assert.equal(calls,1);
  assert.equal(state().pending[0].attempts,1);
  assert.equal(state().pending[0].retryAt,Date.now()+5*minute);
  assert.equal(facade.diary.status().todaySections,0);
  t.mock.timers.tick(4*minute);
  await make({request}).tick();
  assert.equal(calls,1);
  t.mock.timers.tick(minute);
  await make({request}).tick();
  assert.equal(calls,2);
  assert.equal(state().pending[0].attempts,2);
  assert.equal(state().pending[0].retryAt,Date.now()+10*minute);
  t.mock.timers.tick(9*minute);
  await make({request}).tick();
  assert.equal(calls,2);
  t.mock.timers.tick(minute);
  await make({request}).tick();
  assert.equal(calls,3);
  assert.equal(state().pending.length,0);
  assert.match(facade.diary.read({date:day}).text,/按期写下的日记。/);
  assert.equal(facade.diary.status().todaySections,1);
});

test('M9 diary stops after three private failures',async t=>{
  const {make,facade}=fixture(t);
  t.mock.timers.tick(minute);
  let calls=0;
  const failing=make({request:async()=>{calls++;throw new ReflectionFailure('session-prepare',undefined,'resolve');}});
  for(let i=0;i<5;i++){
    await failing.tick();
    t.mock.timers.tick(16*minute);
  }
  assert.equal(calls,3);
  assert.equal(facade.diary.status().todaySections,0);
});

test('M9 a manual diary entry cancels the pending private retry',async t=>{
  const {make,facade}=fixture(t);
  t.mock.timers.tick(minute);
  let manualCalls=0;
  await make({request:async()=>{
    manualCalls++;
    throw new ReflectionFailure('session-prepare',undefined,'legacy');
  }}).tick();
  assert.equal(manualCalls,1);
  facade.diary.write({text:'手写的当天记录。'});
  t.mock.timers.tick(16*minute);
  await make({request:async()=>{manualCalls++;return '不应写入的补写';}}).tick();
  assert.equal(manualCalls,1);
  assert.match(facade.diary.read().text,/手写的当天记录。/);
  assert.doesNotMatch(facade.diary.read().text,/不应写入的补写/);
});
