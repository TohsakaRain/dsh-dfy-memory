import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createMemoryFacade,registerTools,resolvePaths} from '../index.js';
import {inspectWriting} from '../lib/memory-writing.js';
import {loadStore} from '../lib/memory-store.js';

for (const key of Object.keys(process.env)) if (/^DFY_/i.test(key)) delete process.env[key];
const sequence='早上我读了书，然后去做杯子，接着又画了画，最后回家吃饭。';
const task='明天要联系陶艺工作室确认烧制时间。';
function setup(t) {
  const dataRoot=fs.mkdtempSync(path.join(os.tmpdir(),'writing-'));
  t.after(()=>fs.rmSync(dataRoot,{recursive:true,force:true}));
  const paths=resolvePaths({dataRoot});
  const f=createMemoryFacade(paths);
  const trace=[];
  const mount=(readOnlyTools=false)=>{
    const tools={};
    registerTools({tools:{register:s=>tools[s.name]=s}},f,undefined,{readOnlyTools},null,(...args)=>trace.push(args));
    return tools;
  };
  const tools=mount();
  const run=(name,args,agent)=>tools['dfy_memory_'+name].execute(args,{agent});
  const bytes=()=>fs.readFileSync(path.join(paths.memoryDir,'memory.json'),'utf8');
  return {mount,run,bytes,f,trace,entries:()=>loadStore(paths.memoryDir).entries};
}
function confirm(result) {
  assert.equal(result.ok,false);
  assert.match(result.message,/未保存/);
  return {retryToken:result.message.match(/retryToken="([^"]+)"/)[1],keepReason:'这段经历让我记得最初的勇气'};
}

test('ordinary facts, quotations, habits and meaningful first experiences remain writable',()=>{
  for(const text of ['我最喜欢蓝色。','我每周日通常去陶艺室。','他曾说「明天要来」，后来取消了。',
    '我第一次烧出自己的杯子。'+sequence+'杯口的那点歪我一直舍不得抹掉。'.repeat(4),
    '那天我原本很担心，后来我发现，原来我也能独自完成。','他答应明天来，后来没有来。']){
    assert.equal(inspectWriting(text).hold,undefined);
  }
  assert.match(inspectWriting(sequence).hold,/复述/);
  assert.match(inspectWriting(task).hold,/dfy_promise/);
  assert.equal(inspectWriting('「今天」是书名。').tips.length,0);
  assert.match(inspectWriting('昨天我第一次学拉坯。').tips.join(),/日期/);
  assert.match(inspectWriting('偏好'.repeat(50)).tips.join(),/较长/);
});

test('hold is side effect free, rewrite invalidates retry and old tool calls still deduplicate',async t=>{
  const {run,entries,bytes,mount}=setup(t);
  const draft={text:sequence};
  const retry=confirm(await run('save',draft));
  assert.equal(entries().length,0);
  const text='我最喜欢留下陶杯边缘那一点点自然的弧度。';
  await run('save',{text});
  const before=bytes();
  assert.equal((await run('save',{...draft,...retry})).ok,false);
  assert.equal(bytes(),before);
  assert.match((await run('save',{text})).message,/已经记过/);
  assert.equal(entries().length,1);
  assert.match((await run('save',{text:text.replace('自然','手工')})).message,/文字接近/);
  assert.equal(entries().length,2);
  assert.equal(mount(true).dfy_memory_save,undefined);
  assert.equal(mount(true).dfy_memory_update,undefined);
});

test('kept drafts require matching caller, payload, registration and nonempty reason, once only',async t=>{
  const {run,entries,bytes,trace,mount}=setup(t);
  const agent={};
  const draft={text:sequence,tags:'测试',tier:'important'};
  const retry=confirm(await run('save',draft,agent));
  const input={...draft,...retry};
  assert.equal((await mount().dfy_memory_save.execute(input,{agent})).ok,false);
  assert.equal((await run('save',input,{})).ok,false);
  for(const patch of [{text:task},{tier:'core'},{keepReason:'  '},{text:''},{text:'甲'.repeat(301)}]){
    assert.equal((await run('save',{...input,...patch},agent)).ok,false);
  }
  assert.equal(entries().length,0);
  assert.match((await run('save',input,agent)).message,/记住了/);
  const before=bytes();
  assert.equal((await run('save',input,agent)).ok,false);
  assert.equal(bytes(),before);
  assert.equal(entries()[0].text,sequence);
  for(const value of Object.values(retry)) assert.ok(!(before+JSON.stringify(trace)).includes(value));
  assert.ok(!JSON.stringify(trace).includes(sequence));
});

test('updates protect original bytes, allow metadata and reject stale target or expired retry',async t=>{
  t.mock.timers.enable({apis:['Date'],now:Date.now()});
  const {run,bytes,f,entries}=setup(t);
  const {id}=f.memory.add({text:'我喜欢陶杯。'}).entry;
  const draft={id,text:task};
  const before=bytes();
  const retry=confirm(await run('update',draft));
  assert.equal(bytes(),before);
  await run('update',{id,tags:'陶艺'});
  assert.equal((await run('update',{...draft,...retry})).ok,false);
  const expired=confirm(await run('update',draft));
  t.mock.timers.tick(600001);
  assert.equal((await run('update',{...draft,...expired})).ok,false);
  assert.equal(entries()[0].text,'我喜欢陶杯。');
  const fresh=confirm(await run('update',draft));
  assert.match((await run('update',{...draft,...fresh})).message,/改好了/);
  assert.equal(entries()[0].text,task);
  assert.deepEqual(entries()[0].tags,['陶艺']);
});
