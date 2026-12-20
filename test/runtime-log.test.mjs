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
