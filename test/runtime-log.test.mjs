import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import {createRuntimeLog,traceId} from '../lib/runtime-log.mjs';
import {createToolRegistrar} from '../lib/toolkit.mjs';

const temp=t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'dfy-logs-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  return dir;
};
test('solitude logs only diagnostic codes and model source, never provider, route or binding data',t=>{
  const dir=temp(t),log=createRuntimeLog(dir,'memory');
  log('autonomy',{source:'reflect',mode:'run',result:'skipped',reason:'qq-busy',idleMinutes:4,
    routeSource:'stored',provider:'sensitive',model:'sensitive',grant:'sensitive',sessionId:'sensitive'});
  log('autonomy',{reason:'model-server',message:'sensitive'});
  log('autonomy',{routeSource:'sensitive',reason:'sensitive'});
  const raw=fs.readFileSync(path.join(dir,'memory.jsonl'),'utf8');
  assert.doesNotMatch(raw,/sensitive/);
  const [first]=raw.trim().split('\n').map(JSON.parse);
  assert.equal(first.reason,'qq-busy');
  assert.match(raw,/model-server/);
  assert.equal(first.routeSource,'stored');
  assert.equal(first.idleMinutes,4);
});

test('R4c logs bounded references and sanitized emotions without raw identifiers',t=>{
  const dir=temp(t);
  const log=createRuntimeLog(dir,'bridge');
  log('injection',{refs:['private-id',...Array(150).fill('cs-0123456789ab')],
    feelings:[{type:'joy',weight:0.5,cause:'private-cause'},{type:'private-type',weight:1}],
    source:'keyword:private-text',score:8,affinity:9,variant:'full'});
  log('usage',{source:'reflect',totalTokens:4321,step:1,turn:2});
  const raw=fs.readFileSync(path.join(dir,'bridge.jsonl'),'utf8');
  assert.ok(!raw.includes('private'));
  const [first,second]=raw.trim().split('\n').map(JSON.parse);
  assert.equal(first.refs.length,128);
  assert.deepEqual(first.feelings,[{type:'joy',weight:0.5}]);
  assert.equal(first.affinity,9);
  assert.equal(second.totalTokens,4321);
  assert.equal(second.source,'reflect');
});
test('bounded rotation, restart, disabled and failed writes',t=>{
  const dir=temp(t);
  const cfg={maxBytes:1024,backups:2};
  const log=createRuntimeLog(dir,'memory',cfg);
  for(let i=0;i<40;i++) log('http',{count:i,traceId:traceId()});
  createRuntimeLog(dir,'memory',cfg)('start');
  const files=fs.readdirSync(dir);
  assert.deepEqual(files.sort(),['memory.1.jsonl','memory.2.jsonl','memory.jsonl']);
  for(const file of files){
    const bytes=fs.readFileSync(path.join(dir,file));
    assert.ok(bytes.length<=1024);
    for(const line of bytes.toString().trim().split('\n')) assert.equal(JSON.parse(line).component,'memory');
  }
  createRuntimeLog(dir,'bridge',{enabled:false})('start');
  assert.ok(!fs.existsSync(path.join(dir,'bridge.jsonl')));
  let warnings=0;
  const bad=createRuntimeLog(path.join(dir,'memory.jsonl'),'memory',{},()=>{warnings++;throw Error()});
  bad('http');bad('tool');
  assert.equal(warnings,1);
});
test('M9 prepareStep is kept only for reflect session-prepare errors and whitelisted values',t=>{
  const dir=temp(t),log=createRuntimeLog(dir,'memory');
  log('autonomy',{source:'reflect',result:'error',reason:'session-prepare',prepareStep:'resolve',routeSource:'stored'});
  log('autonomy',{source:'reflect',result:'error',reason:'session-prepare',prepareStep:'private-step',routeSource:'stored'});
  log('autonomy',{source:'other',result:'error',reason:'session-prepare',prepareStep:'resolve'});
  log('autonomy',{source:'reflect',result:'ok',reason:'session-prepare',prepareStep:'resolve'});
  log('autonomy',{source:'reflect',result:'error',reason:'model-stream',prepareStep:'resolve'});
  log('autonomy',{source:'reflect',result:'error',reason:'session-prepare',prepareStep:'constructor'});
  log('http',{source:'reflect',result:'error',reason:'session-prepare',prepareStep:'resolve'});
  const raw=fs.readFileSync(path.join(dir,'memory.jsonl'),'utf8');
  const rows=raw.trim().split('\n').map(line=>JSON.parse(line));
  assert.equal(rows.length,7);
  assert.equal(rows[0].prepareStep,'resolve');
  assert.equal(rows[0].reason,'session-prepare');
  assert.equal(rows[0].routeSource,'stored');
  assert.ok(rows.slice(1).every(row=>!('prepareStep' in row)));
  assert.doesNotMatch(raw,/private-step|constructor/);
});

test('only controlled metadata survives, including denied and throwing tools',async t=>{
  const dir=temp(t),trace=createRuntimeLog(dir,'memory');
  const secret='private-fixture';
  trace('http',{url:secret,route:secret,reason:secret,traceId:secret,error:secret,grant:secret});
  let tool,allowed=false;
  createToolRegistrar({tools:{register:t=>tool=t}},undefined,[],()=>allowed,trace)({
    name:'dfy_fixture',parameters:{},execute:()=>{throw Error(secret);}
  });
  assert.equal((await tool.execute({text:secret})).ok,false);
  allowed=true;
  await assert.rejects(tool.execute({text:secret}));
  const text=fs.readFileSync(path.join(dir,'memory.jsonl'),'utf8');
  assert.ok(!text.includes(secret));
  assert.deepEqual(text.trim().split('\n').map(line=>JSON.parse(line).result),['ok','denied','error']);
});

test('M10 C06 chat-journal failures keep only whitelisted stage codes',t=>{
  const dir=temp(t),trace=createRuntimeLog(dir,'memory');
  const secret='private-chat-body';
  trace('chat-journal',{result:'error',reason:'retry',error:secret,text:secret,sessionId:secret,grant:secret});
  trace('chat-journal',{result:'error',reason:'resume-on-load'});
  trace('chat-journal',{result:'error',reason:'close'});
  trace('chat-journal',{result:'error',reason:'detach'});
  trace('chat-journal',{result:'error',reason:secret});
  const raw=fs.readFileSync(path.join(dir,'memory.jsonl'),'utf8');
  const rows=raw.trim().split('\n').map(line=>JSON.parse(line));
  assert.equal(rows.length,5);
  assert.ok(rows.every(row=>row.event==='chat-journal'&&row.result==='error'));
  assert.deepEqual(rows.map(row=>row.reason),['retry','resume-on-load','close','detach',undefined]);
  assert.ok(!('reason' in rows[4]),'未知阶段名不落盘');
  assert.ok(rows.every(row=>!('error' in row)&&!('text' in row)&&!('sessionId' in row)&&!('grant' in row)));
  assert.doesNotMatch(raw,new RegExp(secret));
});
