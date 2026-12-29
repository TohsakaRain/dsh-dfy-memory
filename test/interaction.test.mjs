import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {registerTools,createMemoryFacade,resolvePaths} from '../index.js';

for (const k of Object.keys(process.env)) if (/^DFY_/i.test(k)) delete process.env[k];
const day=86400000;
function fixture(t,emotionMode) {
  const dataRoot=fs.mkdtempSync(path.join(os.tmpdir(),'relation-'));
  t.after(()=>fs.rmSync(dataRoot,{recursive:true,force:true}));
  t.mock.timers.enable({apis:['Date'],now:new Date(2030,0,1,12).getTime()});
  const paths=resolvePaths({dataRoot});
  const open=()=>createMemoryFacade(paths,{emotionMode,owner:()=> 'A'});
  const f=open();
  const specs={};
  registerTools({tools:{register:s=>specs[s.name]=s}},f);
  const call=async (name,args)=>(await specs['dfy_'+name].execute(args)).message;
  for(const who of ['A','B']) f.emotion.setAffinity({who,score:8.5,note:'原备注'});
  return {f,open,call,specs,read:who=>open().emotion.getAffinity(who)};
}
const kept={who:'A',type:'kept_promise'};
for(const mode of ['legacy','multi']){
  test(mode+' only explicit interaction moves one existing relationship',async t=>{
    const {call,read,specs}=fixture(t,mode);
    assert.equal(Object.keys(specs).length,53);
    const b=read('B'), a=read('A');
    await call('mood',{score:1,cause:'下雨'});
    assert.deepEqual(read('A'),a);
    t.mock.timers.tick(60000);
    const cause='按约还了借走的书';
    await call('mood',{score:2,cause,interaction:kept});
    assert.equal(read('A').score,8.6);
    assert.equal(read('A').updatedAt,Date.now());
    assert.equal(read('A').noteAt,a.noteAt);
    assert.deepEqual(read('B'),b);
    const stamp=Date.now();
    t.mock.timers.tick(1000);
    await call('affinity',{note:'说到做到'});
    assert.equal(read('A').updatedAt,stamp);
    assert.equal(read('A').note,'说到做到');
    await call('mood',{score:9,cause:'按约送来资料',interaction:kept});
    assert.equal(read('A').updatedAt,stamp);
    t.mock.timers.tick(day);
    await call('mood',{score:9,cause:cause+'。',interaction:kept});
    assert.equal(read('A').score,8.6);
    await call('mood',{score:9,cause:'没有遵守明确的边界',interaction:{who:'A',type:'crossed_boundary'}});
    assert.equal(read('A').score,8.5);
    assert.equal(read('A').updatedAt,Date.now());
    assert.deepEqual(read('B'),b);
  });
}

test('unscored feelings, invalid events, limits and unrelated energy',async t=>{
  const {call,f,read}=fixture(t,'multi');
  const cause='对方认真尊重我的选择';
  for (const interaction of [{...kept,who:'unknown'},{...kept,score:10},{...kept,type:'__proto__'}]){
    await assert.rejects(call('mood',{cause,score:8,interaction}),/相处事件/);
  }
  await assert.rejects(call('mood',{score:8,interaction:kept}),/相处事件/);
  assert.equal(f.emotion.changesToday(),0);
  await call('mood',{energy:0.2});
  assert.equal(read('A').score,8.5);
  await call('mood',{cause,feelings:[{type:'gratitude',weight:0.8}],interaction:{who:'A',type:'respected_boundary'}});
  assert.equal(read('A').score,8.6);
  assert.doesNotMatch(await call('mood_search',{}),/undefined|NaN/);
  f.emotion.setAffinity({who:'B',score:10});
  const b=read('B');
  await call('mood',{score:5,cause,interaction:{...kept,who:'B'}});
  assert.deepEqual(read('B'),b);
  await call('mood',{score:1,cause:'对方故意破坏约定',interaction:{who:'B',type:'broke_promise'}});
  assert.deepEqual(read('B'),b);
});

test('tool descriptions reference registered tools and valid sub parameters',async t=>{
  const {specs,call}=fixture(t,'multi');
  for (const s of Object.values(specs)) {
    const hints=[s.description,...Object.values(s.parameters.properties).map(x=>x.description)].join(' ');
    for (const name of hints.match(/dfy_[a-z_]+/g)??[]) assert.ok(specs[name],s.name+' references '+name);
  }
  assert.match(await call('work_save',{title:'草图',text:'测试'}),/sub=/);
  await call('mail_send',{text:'消息甲',from:'me'});
  await call('mail_send',{text:'消息乙',from:'her'});
  const inbox=await call('mail_list',{unreadOnly:true,as:'her'});
  assert.match(inbox,/消息甲/);
  assert.doesNotMatch(inbox,/消息乙/);
});
