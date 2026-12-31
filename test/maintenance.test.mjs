import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import {createMaintenance} from '../lib/maintenance.js';
import {createMemoryFacade} from '../lib/memory-facade.js';
import {resolvePaths} from '../lib/data-paths.js';
import {dayOf} from '../lib/chatlog.js';
import {dayFilePath} from '../lib/day-paths.js';
import {archiveLogDir} from '../lib/daily-archive.js';

for(const k of Object.keys(process.env)) if(/^DFY_/i.test(k))delete process.env[k];

function fixture(t) {
  const dataRoot=fs.mkdtempSync(path.join(os.tmpdir(),'dfy-m5-'));
  t.after(()=>fs.rmSync(dataRoot,{recursive:true,force:true}));
  const paths=resolvePaths({dataRoot});
  const time=new Date(2026,4,2,23,58).getTime();
  const state={now:time,chatSessionId:'chat',grant:'temporary-grant',boundAt:time-120000};
  const binding={read:()=>({...state})};
  const values={maintenanceMode:'plugin-dsh',lifecycleEnabled:true,lifecycleIntervalMs:600000};
  const calls=[];
  const facade={window:{roll:()=>{calls.push('roll');return {events:1}}},
    memory:{maintain:()=>{calls.push('maintain');return {}}}};
  const boot=(opts={})=>createMaintenance({stateDir:paths.stateDir,binding,tuning:()=>({values}),
    facade,clock:()=>state.now,...opts});
  return {state,paths,values,calls,facade,boot,binding,file:path.join(paths.stateDir,'maintenance.json')};
}

test('A2 suppresses legacy roll in both local modes and rejects manual writes',t=>{
  const {boot,values,calls,paths,binding}=fixture(t);
  for(const mode of ['plugin-dsh','plugin-qq']){
    values.maintenanceMode=mode;
    boot({chatJournal:true}).tick();
  }
  assert.deepEqual(calls,['maintain']);
  const facade=createMemoryFacade(paths,{binding,chatJournal:true});
  assert.throws(()=>facade.window.roll([]),/disabled/);
});

test('single run across timer, restart, local midnight, interval change and rebind',t=>{
  const {boot,calls,state,file,values}=fixture(t);
  const a=boot(),b=boot();
  a.tick(); b.tick(); boot().tick();
  assert.deepEqual(calls,['roll','maintain']);
  state.now+=180000;
  b.tick(); a.tick();
  assert.deepEqual(calls.splice(0),['roll','maintain','roll']);
  values.lifecycleIntervalMs=60000;
  a.tick(); b.tick();
  state.grant='replacement';
  b.tick(); a.tick();
  assert.deepEqual(calls,['maintain','roll']);
  assert.doesNotMatch(fs.readFileSync(file,'utf8'),/temporary-grant|chat|replacement/);
});

test('read-only, disabled, bridge, unbound and live lock do no maintenance',t=>{
  const {boot,state,values,calls,file}=fixture(t);
  boot({readOnly:true}).tick();
  const a=boot();
  values.maintenanceMode='bridge'; a.tick();
  values.maintenanceMode='plugin-qq'; values.lifecycleEnabled=false; a.tick();
  values.lifecycleEnabled=true; state.chatSessionId=null; a.tick();
  assert.ok(!fs.existsSync(file));
  state.chatSessionId='chat';
  fs.mkdirSync(path.dirname(file),{recursive:true});
  fs.writeFileSync(file+'.lock',String(process.pid));
  a.tick();
  assert.deepEqual(calls,[]);
  fs.unlinkSync(file+'.lock');
  a.tick();
  assert.deepEqual(calls,['roll','maintain']);
});

test('independent retries preserve the successful checkpoint',t=>{
  const {boot,state,calls,facade}=fixture(t);
  const a=boot();
  let failed=false;
  facade.window.roll=()=>{calls.push('roll');a.tick();return failed?{}:{archiveLog:{error:'failed'}}};
  a.tick(); a.tick();
  failed=true;state.now+=60000;a.tick();
  assert.deepEqual(calls.splice(0),['roll','maintain','roll']);
  facade.memory.maintain=()=>{calls.push('fail');throw Error('test')};
  state.now+=600000;a.tick();a.tick();
  facade.memory.maintain=()=>{calls.push('retry')};
  state.now+=60000;a.tick();
  assert.deepEqual(calls,['roll','fail','retry']);
});

test('expiry retries a failed monthly append without duplicating the index or losing core memory',t=>{
  const {boot,state,paths,binding}=fixture(t);
  const real=createMemoryFacade(paths,{binding});
  real.memory.add({tier:'normal',text:'临时车站记录'});
  real.memory.add({tier:'core',text:'永久车站记录'});
  state.now=Date.now()+40*86400000;
  const task=boot({facade:{memory:real.memory,window:{roll:()=>({events:0})}}});
  const append=fs.appendFileSync;
  let fail=true;
  t.mock.method(fs,'appendFileSync',(file,...args)=>{
    if(fail && /\d{4}-\d{2}\.jsonl$/.test(file)) throw Error('simulated disk failure');
    return append(file,...args);
  });
  const active=()=>JSON.parse(fs.readFileSync(path.join(paths.memoryDir,'memory.json'),'utf8')).entries;
  task.tick();
  assert.equal(active().length,2);
  fail=false;
  state.now+=60000;
  task.tick();
  assert.deepEqual(active().map(e=>e.tier),['core']);
  const dir=path.join(paths.memoryDir,'archive');
  const files=fs.readdirSync(dir).filter(f=>f.endsWith('.jsonl'));
  assert.equal(files.length,2);
  for(const file of files)assert.equal(fs.readFileSync(path.join(dir,file),'utf8').trim().split('\n').length,1);
});

test('timer stops with the host scope',t=>{
  const {boot,calls,state}=fixture(t);
  t.mock.timers.enable({apis:['setInterval']});
  const stop=boot().start();
  t.mock.timers.tick(30000);
  assert.deepEqual(calls,['roll','maintain']);
  stop();
  state.now+=86400000;
  t.mock.timers.tick(60000);
  assert.equal(calls.length,2);
});

test('scheduled archives use only bound, completed days and selected message sources',t=>{
  const {paths,binding,boot,state,values}=fixture(t);
  const original=process.env.DSH_HOME;
  process.env.DSH_HOME=paths.dataRoot;
  t.after(()=>{if(original===undefined)delete process.env.DSH_HOME;else process.env.DSH_HOME=original});
  const dir=path.join(paths.dataRoot,'sessions','workspace','chat');
  fs.mkdirSync(dir,{recursive:true});
  const save=rows=>fs.writeFileSync(path.join(dir,'session.v4.jsonl.zstd'),
    zlib.zstdCompressSync(rows.map(row=>JSON.stringify(row)).join('\n')));
  const user=(text,kind='user',time=state.now)=>({type:'user/message',time,
    data:{source:{kind},content:[{type:'text',text}]}});
  const rows=[user('prebinding','user',state.boundAt-1),user('question'),user('memory','dfy-memory'),
    user('instructions','agent-instructions'),{type:'assistant/message',time:state.now+100,
      data:{message:{source:{kind:'model'},content:[{type:'reasoning',text:'private'},{type:'text',text:'answer'}]}}},
    {type:'tool/call',time:state.now+200,data:{callId:'out',name:'qq_send_message',arguments:'{"message":"qq-only"}'}}];
  save(rows);
  const facade=createMemoryFacade(paths,{binding});
  const task=boot({facade});
  const day=dayOf(state.now),file=dayFilePath(archiveLogDir(paths.dataRoot),day);
  task.tick();
  assert.equal(fs.existsSync(file),false);
  save([...rows,user('last','user',state.now+300)]);
  state.now+=180000;
  task.tick();
  const raw=fs.readFileSync(file,'utf8');
  assert.match(raw,/question[\s\S]*answer[\s\S]*last/);
  assert.doesNotMatch(raw,/private|memory|instructions|prebinding|qq-only/);
  assert.ok(facade.window.get(day));
  values.maintenanceMode='plugin-qq';
  task.tick();
  assert.equal(fs.readFileSync(file,'utf8'),raw);
  assert.match(facade.window.get(day).text,/qq-only/);
  save([user('【本次消息快照】')]);
  assert.throws(()=>facade.window.roll(undefined,{now:state.now,mode:'plugin-dsh',grant:state.grant}),/QQ/);
});
