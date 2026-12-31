import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {createAutonomy} from '../lib/autonomy.js';
import {createBinding} from '../lib/session-binding.js';
import {createSolitude} from '../lib/solitude.js';
import {requestPrivate,requestReflection} from '../lib/reflection-request.js';
import {ReflectionFailure,prepareSteps} from '../lib/reflection-failure.js';
import {createRuntimeLog} from '../lib/runtime-log.mjs';

const minute=60000;
const REQUEST=new URL('../lib/reflection-request.js',import.meta.url).href;

function sandbox(t){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'dfy-m9-private-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const binding=createBinding({bindingFile:path.join(dir,'binding.json')});
  binding.change('chat',0);
  let now=new Date(2026,4,1,10).getTime();
  const clock=()=>now;
  const route={provider:'fixture',model:'example'};
  const session={id:'chat',requestHeader:()=>({config:route})};
  const agent={id:'chat',status:'idle',session,inbox:{hasPending:false}};
  return {dir,binding,clock,route,session,agent,advance:m=>now+=m*minute};
}
function runMode(a,binding){
  const s=a.executor();
  if(!s.authorized || s.mode!=='run')
    a.executor({mode:'run',revision:a.status().revision,bindingRevision:binding.read().revision,confirm:true});
}
function workerOn(s,host,logs,options={}){
  const a=createAutonomy({binding:s.binding,stateDir:s.dir,clock:s.clock});
  runMode(a,s.binding);
  const worker=createSolitude({clock:s.clock,binding:s.binding,autonomy:a,host,request:requestReflection,
    trace:(event,data)=>logs.push({event,...data}),...options});
  return {a,worker};
}
function baseHost(s,{stream}={}){
  const llm={stream:stream??(()=>{throw Error('stream must not run');})};
  return {agents:{get:id=>id==='chat'?s.agent:null},sessions:{get:()=>null,prepare(){}},llm};
}

test('prepare step whitelist is fixed',()=>{
  assert.deepEqual([...prepareSteps],['service','legacy','resolve','load','header','data','construct','isolation']);
});

test('C01 old prepare failure and unresolvable new packages are located without spending',async t=>{
  // 旧版：没有 sessionData 能力，旧 prepare 抛错 → legacy。
  const legacy=sandbox(t);
  const legacyStreams={calls:0};
  const legacyHost=baseHost(legacy,{stream:()=>{legacyStreams.calls++;throw Error('stream must not run');}});
  legacyHost.sessions.prepare=()=>{throw Error('SECRET-legacy-error');};
  const legacyLogs=[];
  const first=workerOn(legacy,legacyHost,legacyLogs);
  legacy.advance(31);
  await Promise.all([first.worker.tick(),first.worker.tick()]);
  assert.equal(first.a.status().attempts,1);
  assert.equal(first.a.status().count,0);
  const legacyHistory=first.a.overview().history;
  assert.equal(legacyHistory.length,1);
  assert.deepEqual([legacyHistory[0].outcome,legacyHistory[0].reasonCode,legacyHistory[0].technical,legacyHistory[0].detail],
    ['aborted','unavailable',true,'session-prepare']);
  assert.equal('prepareStep' in legacyHistory[0],false);
  assert.equal(legacyLogs.at(-1).event,'autonomy');
  assert.equal(legacyLogs.at(-1).reason,'session-prepare');
  assert.equal(legacyLogs.at(-1).result,'error');
  assert.equal(legacyLogs.at(-1).prepareStep,'legacy');
  assert.equal(legacyStreams.calls,0);
  assert.doesNotMatch(JSON.stringify([legacyLogs,first.a.overview()]),/SECRET|reflect-|SECRET-legacy/);
  // 同一时刻只结束一次尝试，重试窗口不重复领取。
  assert.equal(first.a.status().reason,'retry-wait');
  await first.worker.tick();
  assert.equal(first.a.status().attempts,1);

  // 新版：有 sessionData 服务，但宿主入口无法解析拆分包 → resolve。
  const fresh=sandbox(t);
  const freshHost=baseHost(fresh);
  freshHost.get=()=>({marker:'service'});
  let legacyCalled=0;
  freshHost.sessions.prepare=()=>{legacyCalled++;throw Error('legacy must not be used');};
  const freshLogs=[];
  const second=workerOn(fresh,freshHost,freshLogs);
  fresh.advance(31);
  await Promise.all([second.worker.tick(),second.worker.tick()]);
  assert.equal(second.a.status().attempts,1);
  assert.equal(second.a.status().count,0);
  const freshHistory=second.a.overview().history;
  assert.deepEqual([freshHistory[0].outcome,freshHistory[0].reasonCode,freshHistory[0].technical,freshHistory[0].detail],
    ['aborted','unavailable',true,'session-prepare']);
  assert.equal(freshLogs.at(-1).prepareStep,'resolve');
  assert.equal(legacyCalled,0);
  assert.equal(freshLogs.at(-1).idleMinutes,31);
});

async function failureOf(host,{signal=new AbortController().signal,input='SECRET-MATERIAL'}={}){
  try{
    await requestPrivate(host,{provider:'fixture',model:'example'},signal,'sys',input,()=>null);
    return {ok:true};
  }catch(e){
    return {ok:false,name:e.name,detail:e.detail??null,prepareStep:e.prepareStep??null,message:e.message};
  }
}

test('C02 service, legacy, isolation and session-input failures keep fixed labels',async t=>{
  // service：读取服务抛错；底层异常碰巧带模型错误码也不能归类成模型故障。
  const service=await failureOf({get(){const e=Error('SECRET-provider');e.code='RATE_LIMIT';throw e;},
    sessions:{get:()=>null,prepare(){throw Error('legacy must not be used');}},llm:{stream(){throw Error('no');}}});
  assert.deepEqual(service,{ok:false,name:'Error',detail:'session-prepare',prepareStep:'service',message:'unavailable'});

  // legacy：旧 prepare 抛错（包括抛 ReflectionFailure 的底层异常）。
  for(const error of [()=>{throw Error('SECRET-legacy');},()=>{throw new ReflectionFailure('model-stream');}]){
    const legacy=await failureOf({sessions:{get:()=>null,prepare:error},llm:{stream(){throw Error('no');}}});
    assert.deepEqual(legacy,{ok:false,name:'Error',detail:'session-prepare',prepareStep:'legacy',message:'unavailable'});
  }
  const missing=await failureOf({sessions:{get:()=>null},llm:{stream(){throw Error('no');}}});
  assert.equal(missing.prepareStep,'legacy');

  // isolation：返回身份、预设、注册表或会话方法不满足就不进入 append。
  const variants=[
    s=>{s.id='other';},
    s=>{s.header={agentPreset:'chat'};},
    s=>{delete s.append;},
    s=>{delete s.deriveMessages;},
  ];
  let appended=0;
  for(const mutate of variants){
    const host={sessions:{get:()=>null,prepare:(id,{meta})=>{
      const s={id,header:meta,append(){appended++;},deriveMessages(){appended++;return [{role:'user'}];}};
      mutate(s);return s;}},llm:{stream(){throw Error('no');}}};
    const result=await failureOf(host);
    assert.equal(result.detail,'session-prepare');
    assert.equal(result.prepareStep,'isolation');
  }
  assert.equal(appended,0);
  // 已登记同 ID 会话也算隔离失败。
  const taken=await failureOf({sessions:{get:()=>'existing',prepare:(id,{meta})=>({id,header:meta,append(){appended++;},deriveMessages(){return [];}})},llm:{stream(){throw Error('no');}}});
  assert.equal(taken.prepareStep,'isolation');
  assert.equal(appended,0);

  // session-input：追加或派生消息失败保持原分类，且没有 prepareStep。
  for(const breakInput of [
    s=>{s.append=()=>{throw Error('SECRET-append');};},
    s=>{s.deriveMessages=()=>[];},
  ]){
    let streams=0;
    const host={sessions:{get:()=>null,prepare:(id,{meta})=>{
      const s={id,header:meta,append(){},deriveMessages(){return [{role:'user'}];}};breakInput(s);return s;}},
      llm:{stream(){streams++;throw Error('no');}}};
    const result=await failureOf(host);
    assert.equal(result.ok,false);
    assert.equal(result.detail,'session-input');
    assert.equal(result.prepareStep,null);
    assert.equal(streams,0);
  }
});

test('C02 abort signal wins before construction and no step leaks on success',async t=>{
  let calls=0;
  const controller=new AbortController();controller.abort('fixture');
  const host={get(){calls++;return {};},sessions:{get:()=>null,prepare(){calls++;}},llm:{stream(){calls++;}}};
  await assert.rejects(requestPrivate(host,{provider:'p',model:'m'},controller.signal,'sys','input',()=>null));
  assert.equal(calls,0);
});

function writePackage(dir,name,source){
  const root=path.join(dir,'node_modules',...name.split('/'));
  fs.mkdirSync(root,{recursive:true});
  fs.writeFileSync(path.join(root,'package.json'),JSON.stringify({name,version:'1.0.0'}));
  fs.writeFileSync(path.join(root,'index.js'),source);
}
const GOOD={
  '@deepseek-ai/dsh-session-store':'exports.Session={fromData(data){return {id:data.header.id,header:data.header,append(){},deriveMessages(){return [{role:"user"}]}};}};',
  '@deepseek-ai/dsh-session-data':'exports.ArraySessionData=class{constructor(init){this.header=init.header;}};',
  '@deepseek-ai/dsh-session':'exports.buildSessionHeader=(id,meta)=>Object.assign({id},meta);',
};
function legacySessionHost(s,stream){
  return {agents:{get:id=>id==='chat'?s.agent:null},sessions:{get:()=>null,prepare:(id,{meta})=>{
    let message=null;
    return {id,header:meta,append(name,value){if(name==='user/message')message=value;},
      deriveMessages:()=>message?[message]:[]};
  }},llm:{stream}};
}
function runPackageScenario(t,packages,{hostSource}={}){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'dfy-m9-step-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  for(const [name,source] of Object.entries(packages))writePackage(dir,name,source);
  const script=path.join(dir,'entry.mjs');
  const host=hostSource??'{get:()=>({}),sessions:{get:()=>null},llm:{stream:async function*(){yield {type:"text-delta",index:0,text:"{\\"action\\":\\"rest\\"}"};yield {type:"finish",reason:{kind:"stop"}};}}}';
  fs.writeFileSync(script,[
    'import {requestPrivate} from '+JSON.stringify(REQUEST)+';',
    'const host='+host+';',
    'try{',
    '  const out=await requestPrivate(host,{provider:"fixture",model:"example"},new AbortController().signal,"sys","input",data=>data);',
    '  console.log("OUT"+JSON.stringify({ok:true,out}));',
    '}catch(e){',
    '  console.log("OUT"+JSON.stringify({ok:false,detail:e.detail??null,prepareStep:e.prepareStep??null,message:e.message}));',
    '}',
  ].join('\n'));
  const child=spawnSync(process.execPath,[script],{encoding:'utf8',timeout:60000});
  assert.equal(child.status,0,child.stderr);
  const line=child.stdout.split(/\r?\n/).find(item=>item.startsWith('OUT'));
  assert.ok(line,'子进程没有输出结果：'+child.stdout.slice(0,200));
  return JSON.parse(line.slice(3));
}

test('C02 resolve, load, header, data and construct failures come from real module resolution',t=>{
  const resolved=runPackageScenario(t,{});
  assert.deepEqual(resolved,{ok:false,detail:'session-prepare',prepareStep:'resolve',message:'unavailable'});
  const load=runPackageScenario(t,{...GOOD,'@deepseek-ai/dsh-session-store':'exports.Other=1;'});
  assert.deepEqual(load,{ok:false,detail:'session-prepare',prepareStep:'load',message:'unavailable'});
  const header=runPackageScenario(t,{...GOOD,'@deepseek-ai/dsh-session':'exports.buildSessionHeader=()=>{throw Error("SECRET-header")};'});
  assert.deepEqual(header,{ok:false,detail:'session-prepare',prepareStep:'header',message:'unavailable'});
  const data=runPackageScenario(t,{...GOOD,'@deepseek-ai/dsh-session-data':'exports.ArraySessionData=class{constructor(){throw Error("SECRET-data")}};'});
  assert.deepEqual(data,{ok:false,detail:'session-prepare',prepareStep:'data',message:'unavailable'});
  const construct=runPackageScenario(t,{...GOOD,'@deepseek-ai/dsh-session-store':'exports.Session={fromData(){throw Error("SECRET-construct")}};'});
  assert.deepEqual(construct,{ok:false,detail:'session-prepare',prepareStep:'construct',message:'unavailable'});
  const ok=runPackageScenario(t,GOOD);
  assert.deepEqual(ok,{ok:true,out:{action:'rest'}});
});

test('C03 local log keeps only whitelisted steps and new failures do not reach history or panel',async t=>{
  const s=sandbox(t);
  const logDir=path.join(s.dir,'logs');
  const log=createRuntimeLog(logDir,'memory');
  const logs=[];
  const host=baseHost(s);
  host.sessions.prepare=()=>{throw Error('SECRET-LEGACY-TEXT');};
  const aut=createAutonomy({binding:s.binding,stateDir:s.dir,clock:s.clock});
  runMode(aut,s.binding);
  const worker=createSolitude({clock:s.clock,binding:s.binding,autonomy:aut,host,request:requestReflection,
    config:{roleCore:'SECRET-ROLE-MARKER'},
    trace:(event,data)=>{logs.push({event,...data});log(event,data);}});
  s.advance(31);
  await worker.tick();
  const raw=fs.readFileSync(path.join(logDir,'memory.jsonl'),'utf8');
  const rows=raw.trim().split('\n').map(line=>JSON.parse(line));
  const autonomy=rows.filter(row=>row.event==='autonomy').at(-1);
  assert.equal(autonomy.reason,'session-prepare');
  assert.equal(autonomy.prepareStep,'legacy');
  assert.equal(autonomy.result,'error');
  assert.equal(autonomy.source,'reflect');
  assert.doesNotMatch(raw,/SECRET|reflect-|LEGACY-TEXT/);
  const history=aut.overview().history;
  assert.equal(history[0].detail,'session-prepare');
  assert.equal('prepareStep' in history[0],false);
  assert.doesNotMatch(JSON.stringify(aut.overview()),/prepareStep|LEGACY-TEXT|SECRET-ROLE-MARKER/);

  // 未知步骤、非目标事件/来源/结果一律省略 prepareStep。
  const before=rows.length;
  log('autonomy',{source:'reflect',result:'error',reason:'session-prepare',prepareStep:'unknown'});
  log('autonomy',{source:'other',result:'error',reason:'session-prepare',prepareStep:'resolve'});
  log('autonomy',{source:'reflect',result:'ok',reason:'session-prepare',prepareStep:'resolve'});
  log('autonomy',{source:'reflect',result:'error',reason:'model-stream',prepareStep:'resolve'});
  log('http',{source:'reflect',result:'error',reason:'session-prepare',prepareStep:'resolve'});
  log('tool',{source:'reflect',result:'error',reason:'session-prepare',prepareStep:'resolve'});
  const after=fs.readFileSync(path.join(logDir,'memory.jsonl'),'utf8').trim().split('\n').map(line=>JSON.parse(line));
  assert.equal(after.length,before+6);
  assert.ok(after.slice(before).every(row=>!('prepareStep' in row)));

  // 关闭日志时不落文件。
  const silent=createRuntimeLog(path.join(s.dir,'off'),'memory',{enabled:false});
  silent('autonomy',{source:'reflect',result:'error',reason:'session-prepare',prepareStep:'resolve'});
  assert.equal(fs.existsSync(path.join(s.dir,'off','memory.jsonl')),false);
});

test('C04 old history survives restart and prepareStep never carries into later results',async t=>{
  const s=sandbox(t);
  const logs1=[];
  const host1=baseHost(s);
  host1.sessions.prepare=()=>{throw Error('old prepare failure');};
  const first=workerOn(s,host1,logs1);
  s.advance(31);
  await first.worker.tick();
  assert.equal(first.a.status().attempts,1);
  assert.equal(logs1.at(-1).prepareStep,'legacy');

  // 重启读取旧历史（旧记录没有 prepareStep 也能解析）。
  const logs2=[];
  const host2=legacySessionHost(s,async function*(){throw Error('SECRET-stream');});
  const second=workerOn(s,host2,logs2);
  const old=second.a.overview().history;
  assert.equal(old.length,1);
  assert.equal(old[0].detail,'session-prepare');
  assert.equal('prepareStep' in old[0],false);

  s.advance(31); // 重启会重置空闲计时；重试窗口也已过。
  await second.worker.tick();
  const modelError=second.a.overview().history[0];
  assert.equal(modelError.detail,'model-stream');
  assert.equal(modelError.technical,true);
  assert.equal(second.a.overview().history.length,2);
  assert.equal(logs2.at(-1).reason,'model-stream');
  assert.equal('prepareStep' in logs2.at(-1),false);

  // 成功后不携带旧步骤，只增加一次普通领取。
  const logs3=[];
  const host3=legacySessionHost(s,async function*(){
    yield {type:'text-delta',index:0,text:'{"action":"rest"}'};
    yield {type:'finish',reason:{kind:'stop'}};
  });
  const third=workerOn(s,host3,logs3);
  s.advance(31); // 新工作器重新计算空闲，且已过 15 分钟技术重试窗口。
  await third.worker.tick();
  assert.equal(logs3.at(-1).reason,'saved');
  assert.equal(logs3.at(-1).result,'ok');
  assert.equal('prepareStep' in logs3.at(-1),false);
  const status=third.a.status();
  assert.equal(status.count,1);
  assert.equal(status.last,'rest');
  assert.equal(status.attempts,3);
  assert.equal(third.a.overview().history.length,3);
});

const GOOD_STORE='exports.Session={fromData(data){globalThis.__prepared=(globalThis.__prepared||[]).concat(data.header.id);'+
  'let msg=null;return {id:data.header.id,header:data.header,append(type,value){if(type==="user/message")msg=value;},'+
  'deriveMessages(){return msg?[msg]:[]}};}};';

test('C05 legacy host builds one private session per request and never opens a writer',async t=>{
  const ids=[],calls=[];
  const host={
    sessions:{get:()=>null,prepare(id,{meta}){
      ids.push({id,meta});
      let message=null;
      return {id,header:meta,append(type,value){if(type==='user/message')message=value;},
        deriveMessages:()=>message?[message]:[]};
    }},
    get:()=>undefined,
    llm:{async *stream(options){
      calls.push(options);
      yield {type:'text-delta',index:0,text:'{"action":"rest"}'};
      yield {type:'finish',reason:{kind:'stop'}};
    }},
  };
  const offer={candidates:[],maxBody:100};
  const signal=new AbortController().signal;
  for(const role of ['first','second']){
    const result=await requestReflection(host,{provider:'fixture',model:'example'},offer,signal,role);
    assert.deepEqual(result,{action:'rest'});
  }
  assert.equal(ids.length,2);
  assert.notEqual(ids[0].id,ids[1].id);
  assert.ok(ids.every(item=>/^reflect-[0-9a-f-]{36}$/.test(item.id) && item.meta.agentPreset==='dfy-reflect'));
  assert.equal(calls.length,2);
  for(const [i,call] of calls.entries()){
    assert.equal(call.provider,'fixture');
    assert.equal(call.model,'example');
    assert.equal(call.maxTokens,4096);
    assert.deepEqual(call.tools,[]);
    assert.equal(call.messages.length,1);
    assert.equal(call.messages[0].role,'user');
    assert.match(call.messages[0].content[0].text,new RegExp('"role":"'+(i?'second':'first')+'"'));
  }
});

test('C05 new host constructs unpublished array data each time and never prepares a chat session',t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'dfy-m9-newhost-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  for(const [name,source] of Object.entries({...GOOD,'@deepseek-ai/dsh-session-store':GOOD_STORE}))writePackage(dir,name,source);
  const script=path.join(dir,'entry.mjs');
  fs.writeFileSync(script,[
    'import {requestPrivate} from '+JSON.stringify(REQUEST)+';',
    'const prepared=[];const calls=[];',
    'globalThis.__prepared=[];',
    'const data={create(){throw Error("persistent writer must not be used");}};',
    'const host={get:key=>key==="sessionData"?data:undefined,sessions:{get:()=>null,',
    '  prepare(){throw Error("sessions.prepare must not be used with a data service");}},',
    '  llm:{async *stream(options){calls.push({tools:options.tools,maxTokens:options.maxTokens,',
    '    messages:options.messages.map(m=>({role:m.role,text:m.content?.[0]?.text}))});',
    '    yield {type:"text-delta",index:0,text:"{\\"action\\":\\"rest\\"}"};yield {type:"finish",reason:{kind:"stop"}};}}};',
    'const results=[];',
    'for(let i=0;i<2;i++)results.push(await requestPrivate(host,{provider:"fixture",model:"example"},',
    '  new AbortController().signal,"sys","fixture-material-"+i,data=>data));',
    'console.log("OUT"+JSON.stringify({ok:true,results,prepared:globalThis.__prepared,calls}));',
  ].join('\n'));
  const child=spawnSync(process.execPath,[script],{encoding:'utf8',timeout:60000});
  assert.equal(child.status,0,child.stderr);
  const line=child.stdout.split(/\r?\n/).find(item=>item.startsWith('OUT'));
  const out=JSON.parse(line.slice(3));
  assert.deepEqual(out.results,[{action:'rest'},{action:'rest'}]);
  assert.equal(out.prepared.length,2);
  assert.notEqual(out.prepared[0],out.prepared[1]);
  assert.ok(out.prepared.every(id=>/^reflect-[0-9a-f-]{36}$/.test(id)));
  assert.equal(out.calls.length,2);
  for(const [i,call] of out.calls.entries()){
    assert.deepEqual(call.tools,[]);
    assert.equal(call.maxTokens,4096);
    assert.deepEqual(call.messages,[{role:'user',text:'fixture-material-'+i}]);
  }
});

function flakyLegacyHost(s,shouldFail){
  let streams=0;
  const host={
    agents:{get:id=>id==='chat'?s.agent:null},
    sessions:{get:()=>null,prepare:(id,{meta})=>{
      if(shouldFail()) throw Error('construction failed');
      let message=null;
      return {id,header:meta,append(type,value){if(type==='user/message')message=value;},
        deriveMessages:()=>message?[message]:[]};
    }},
    llm:{async *stream(){streams++;yield {type:'text-delta',index:0,text:'{"action":"rest"}'};
      yield {type:'finish',reason:{kind:'stop'}};}},
  };
  return {host,streams:()=>streams};
}

test('C07 construction failures retry at 5 and 15 minutes, stop at three, survive restart and reset next day',async t=>{
  const s=sandbox(t);
  const flaky=flakyLegacyHost(s,()=>true);
  const logs=[];
  const first=workerOn(s,flaky.host,logs);
  s.advance(30);
  await first.worker.tick();
  let status=first.a.status();
  assert.equal(status.attempts,1);
  assert.equal(status.count,0);
  assert.equal(status.reason,'retry-wait');
  const started=s.clock();
  assert.equal(status.nextEligibleAt,started+5*minute);
  s.advance(4);
  await first.worker.tick();
  assert.equal(first.a.status().attempts,1);
  s.advance(1);
  await first.worker.tick();
  status=first.a.status();
  assert.equal(status.attempts,2);
  assert.equal(status.count,0);
  assert.equal(status.reason,'retry-wait');
  assert.equal(status.nextEligibleAt,s.clock()+15*minute);
  s.advance(14);
  await first.worker.tick();
  assert.equal(first.a.status().attempts,2);
  s.advance(1);
  await first.worker.tick();
  status=first.a.status();
  assert.equal(status.attempts,3);
  assert.equal(status.count,0);
  assert.equal(status.reason,'retry-limit');
  assert.equal(status.eligible,false);
  // 重放与重启都不清零。
  await first.worker.tick();
  assert.equal(first.a.status().attempts,3);
  const restarted=workerOn(s,flaky.host,[]);
  assert.equal(restarted.a.status().attempts,3);
  assert.equal(restarted.a.status().reason,'retry-limit');
  s.advance(300);
  await restarted.worker.tick();
  assert.equal(restarted.a.status().attempts,3);
  assert.equal(flaky.streams(),0);
  // 次日预算复位；仍需空闲与运行时段，且正常使用只计一次。
  const now=new Date(s.clock());
  const tomorrow=new Date(now.getFullYear(),now.getMonth(),now.getDate()+1,10,0,0).getTime();
  s.advance((tomorrow-s.clock())/minute);
  const next=workerOn(s,flakyLegacyHost(s,()=>false).host,logs);
  s.advance(30);
  await next.worker.tick();
  status=next.a.status();
  assert.equal(status.attempts,4);
  assert.equal(status.count,1);
  assert.equal(status.last,'rest');
  assert.equal(status.reason,'cooldown');
  const history=next.a.overview().history;
  assert.equal(history.filter(item=>item.technical===true&&item.detail==='session-prepare').length,3);
  assert.equal(history[0].outcome,'rest');
});

test('C08 recovery after construction failure restores ordinary cooldown and keeps the technical record',async t=>{
  const s=sandbox(t);
  let fail=true;
  const flaky=flakyLegacyHost(s,()=>fail);
  const logs=[];
  const w=workerOn(s,flaky.host,logs);
  s.advance(30);
  await w.worker.tick();
  assert.equal(w.a.status().reason,'retry-wait');
  assert.equal(logs.at(-1).prepareStep,'legacy');
  fail=false;
  s.advance(5);
  await w.worker.tick();
  let status=w.a.status();
  assert.equal(status.last,'rest');
  assert.equal(status.count,1);
  assert.equal(status.attempts,2);
  assert.equal(status.reason,'cooldown');
  const history=w.a.overview().history;
  assert.equal(history.length,2);
  assert.equal(history[1].technical,true);
  assert.equal(history[1].detail,'session-prepare');
  assert.equal(history[0].outcome,'rest');
  // 普通冷却内不会再次领取或重复计数。
  s.advance(1);
  await w.worker.tick();
  assert.equal(w.a.status().attempts,2);
  assert.equal(w.a.status().count,1);
  assert.equal(flaky.streams(),1);
});
