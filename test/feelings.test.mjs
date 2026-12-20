import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
// 离线测试绝不继承实例的数据目录或管理凭据。
for (const key of Object.keys(process.env)) if (/^DFY_/i.test(key)) delete process.env[key];
import path from 'node:path';
import os from 'node:os';
import {createMemoryFacade,resolvePaths} from '../index.js';
import {validateDecision} from '../lib/autonomy.js';

test('mixed feelings decay separately, resolve independently and change effort without changing relationships',t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'dfy-feel-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const paths=resolvePaths({dataRoot:dir});
  const now=Date.now();
  const f=createMemoryFacade(paths,{emotionMode:'multi',clock:()=>now,
    binding:{read:()=>({personaId:'default',chatSessionId:'chat',revision:1})}});
  f.emotion.setAffinity({who:'admin',score:9});
  assert.equal(f.emotion.load().baseline,6.5);
  const a=f.emotion.setMood({score:8,feelings:[{type:'excitement',weight:0.8}],cause:'started',now});
  f.emotion.setMood({score:8,energy:0.3,feelings:[{type:'satisfaction',weight:0.8},{type:'curiosity',weight:0.6}],cause:'done',now});
  const s=f.emotion.snapshot(now+7200000);
  assert.equal(s.feelings.find(x=>x.type==='excitement').weight,0.4);
  assert.equal(s.feelings.find(x=>x.type==='satisfaction').weight,0.713);
  assert.equal(f.emotion.getAffinity('admin').score,9);
  assert.equal(f.emotion.snapshot(now).maxBody,400);
  const c=f.autonomy.claim({personaId:'default',requestId:'example'});
  assert.equal(c.maxBody,400);
  const decision={action:'finish',id:'story',kind:'fragment',body:'字'.repeat(500)};
  assert.throws(()=>validateDecision(decision,c.maxBody));
  assert.equal(validateDecision(decision).body.length,500);
  f.emotion.resolve(a.eventId,now+100);
  f.emotion.resolve(a.eventId,now+100);
  assert.equal(f.emotion.snapshot(now+200).feelings.length,2);
  assert.equal(f.emotion.changesToday(now),2);
  const previous=f.emotion.load().mood;
  f.emotion.setMood({energy:0.8,now:now+300});
  assert.deepEqual(f.emotion.load().mood,previous);
  assert.equal(f.emotion.changesToday(now+300),3);
  assert.equal(f.emotion.trend({now:now+300}).points[0].avg,8);
  assert.match(f.emotion.format({who:'admin',now,nudge:false}),/共同经历/);
  f.emotion.setAffinity({who:'admin',score:3});
  assert.match(f.emotion.format({who:'admin',now,nudge:false}),/个人边界/);
  assert.equal(f.emotion.snapshot(now+300).maxBody,1200);
  const file=path.join(paths.stateDir,'emotion.json');
  fs.writeFileSync(file,'{"version":99}');
  assert.throws(()=>f.emotion.setMood({score:3}));
  assert.equal(fs.readFileSync(file,'utf8'),'{"version":99}');
});

test('same mood score gives different speaking guidance',t=>{
  const hints=['excitement','satisfaction'].map(type=>{
    const dir=fs.mkdtempSync(path.join(os.tmpdir(),'dfy-tone-'));
    t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
    const f=createMemoryFacade(resolvePaths({dataRoot:dir}),{emotionMode:'multi'});
    f.emotion.setMood({score:8,feelings:[{type,weight:0.8}]});
    assert.equal(f.emotion.load().mood.score,8);
    return f.emotion.snapshot().hint;
  });
  assert.match(hints[0],/节奏快/);
  assert.match(hints[1],/自然收住/);
});
