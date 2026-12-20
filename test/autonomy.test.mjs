import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {createAutonomy} from '../lib/autonomy.js';
import {createBinding} from '../lib/session-binding.js';

const hour=3600000;
const proposal={action:'propose',interest:'虚构交通',title:'夜班车站',purpose:'用站名讲故事',nextStep:'想三个站名'};
const progress={action:'progress',kind:'fragment',body:'旧邮局、薄雾巷、末班桥。',nextStep:'补一段描述'};
function fixture(t){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'dfy-action-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const binding=createBinding({bindingFile:path.join(dir,'binding.json')});
  binding.change('chat-A',0);
  let now=new Date(2026,0,1,9).getTime();
  const start=()=>createAutonomy({stateDir:dir,binding,clock:()=>now});
  let service=start();
  return {dir,binding,get service(){return service;},restart:()=>service=start(),advance:n=>now+=n*hour,
    claim:requestId=>service.claim({requestId,personaId:'default'}),
    commit:({attemptId,revision},decision)=>service.commit({attemptId,revision,personaId:'default',decision})};
}
test('two days, two original fragments, one restart, idempotent delivery', t=>{
  const f=fixture(t);
  assert.equal(f.service.status().eligible,true);
  assert.equal(fs.existsSync(path.join(f.dir,'autonomy.json')),false);
  const a=f.claim('one');
  assert.deepEqual(f.claim('one'),a);
  assert.equal(f.claim('other').eligible,false);
  const {intentionId:id}=f.commit(a,proposal);
  assert.equal(f.service.status().entries,0);
  f.advance(4);
  const b=f.claim('two');
  const result=f.commit(b,{...progress,id});
  assert.equal(f.service.entry(result.entryId).body,progress.body);
  assert.equal(f.service.chat({action:'recall',query:'旧邮局'}),null);
  f.advance(4);
  assert.equal(f.claim('three').reason,'daily-limit');
  f.advance(16);
  f.restart();
  const c=f.claim('four');
  assert.equal(c.candidates[0].excerpt,progress.body);
  const finish={action:'finish',kind:'fragment',id,body:'过桥以后只停两站。',visibility:'recallable'};
  assert.deepEqual(f.commit(c,finish),f.commit(c,finish));
  assert.throws(()=>f.commit(c,{action:'rest'}));
  assert.equal(f.service.chat({action:'recall',query:'过桥'}).excerpt,finish.body);
  assert.equal(f.service.chat({action:'recall',query:'无关'}),null);
  f.advance(4);
  const d=f.claim('five');
  assert.equal(d.candidates.length,0);
  f.commit(d,{action:'rest'});
  const s=f.service.status();
  assert.deepEqual([s.entries,s.attempts,s.open],[2,4,0]);
});
test('a week of rest, interrupted work and daily restarts never creates catch-up work',t=>{
  const f=fixture(t);
  let id;
  for(let day=0;day<7;day++){
    f.restart();
    assert.equal(f.service.status().count,0);
    const first=f.claim('first-'+day);
    assert.equal(first.eligible,true);
    if(day===0) id=f.commit(first,proposal).intentionId;
    else if(day===1) f.commit(first,{...progress,id});
    else if(day===2) f.service.abort({personaId:'default',attemptId:first.attemptId,reasonCode:'interrupted'});
    else if(day===6){
      assert.equal(first.candidates[0].excerpt,progress.body);
      f.commit(first,{id,action:'finish',kind:'fragment',body:'到站。'});
    }else f.commit(first,{action:'rest'});
    assert.equal(f.claim('too-early-'+day).reason,'cooldown');
    f.advance(4);
    const second=f.claim('second-'+day);
    f.commit(second,{action:'rest'});
    assert.equal(f.claim('extra-'+day).reason,'daily-limit');
    assert.equal(f.service.status().attempts,2*(day+1));
    f.advance(20);
  }
  const state=JSON.parse(fs.readFileSync(path.join(f.dir,'autonomy.json'),'utf8'));
  assert.equal(state.active,null);
  assert.ok(state.attempts.every(a=>a.outcome!=='running'));
  assert.equal(f.service.status().entries,2);
  assert.equal(f.service.status().open,0);
});
test('pause, timeout, malformed decisions and revoked sessions cannot write',t=>{
  const f=fixture(t);
  const a=f.claim('a');
  assert.throws(()=>f.commit(a,{action:'rest',path:'no'}));
  assert.throws(()=>f.commit(a,{...progress,id:'unknown'}));
  f.advance(1);
  assert.throws(()=>f.commit(a,proposal));
  f.advance(3);
  const b=f.claim('b');
  f.binding.change(null,1);
  assert.throws(()=>f.commit(b,proposal));
  assert.equal(f.service.status().eligible,false);
  f.service.pause({paused:true,revision:f.service.status().revision});
  f.binding.change('chat-B',2);
  assert.equal(f.claim('c').reason,'paused');
  assert.equal(f.service.status().entries,0);
});
test('defer, drop and corrupt store',t=>{
  const f=fixture(t);
  const {intentionId:id}=f.commit(f.claim('a'),proposal);
  f.advance(4);
  f.commit(f.claim('b'),{action:'defer',hours:24,id});
  f.advance(20);
  const c=f.claim('c');
  assert.deepEqual(c.candidates,[]);
  f.service.abort({personaId:'default',attemptId:c.attemptId,reasonCode:'interrupted'});
  f.advance(4);
  f.commit(f.claim('d'),{action:'drop',id});
  assert.equal(f.service.status().open,0);
  const file=path.join(f.dir,'autonomy.json');
  fs.writeFileSync(file,'{');
  assert.throws(()=>f.claim('e'));
  assert.equal(fs.readFileSync(file,'utf8'),'{');
});
