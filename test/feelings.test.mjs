import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
// 离线测试绝不继承实例的数据目录或管理凭据。
for (const key of Object.keys(process.env)) if (/^DFY_/i.test(key)) delete process.env[key];
import path from 'node:path';
import os from 'node:os';
import {createMemoryFacade,registerTools,resolvePaths} from '../index.js';
import {validateDecision} from '../lib/autonomy.js';

test('affinity note-only edits preserve score, dates and mood while refreshing the export',async t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'dfy-note-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const paths=resolvePaths({dataRoot:dir});
  const f=createMemoryFacade(paths,{emotionMode:'multi',owner:()=> 'fixture'});
  f.emotion.setMood({score:7,feelings:[{type:'curiosity',weight:0.6}]});
  const file=path.join(paths.stateDir,'emotion.json');
  const doc=f.emotion.load();
  doc.affinity.fixture={score:7.3,baseline:7,updatedAt:new Date(2020,0,1).getTime(),note:'old',noteAt:1000,linkedAt:new Date(2021,0,1,12,30).getTime(),linkedDelta:0.3};
  fs.writeFileSync(file,JSON.stringify(doc));
  const specs=[];
  registerTools({tools:{register:s=>specs.push(s)}},f);
  const tool=specs.find(s=>s.name==='dfy_affinity');
  assert.match((await tool.execute({})).message,/old/);
  assert.equal(fs.readFileSync(file,'utf8'),JSON.stringify(doc));
  assert.throws(()=>f.emotion.setAffinity({who:'other',note:'unknown'}),/首次/);
  assert.match((await tool.execute({note:'new reason'})).message,/new reason/);
  const after=f.emotion.load();
  const {noteAt}=after.affinity.fixture;
  assert.ok(noteAt>2000);
  assert.deepEqual(after.affinity.fixture,{...doc.affinity.fixture,noteAt,note:'new reason'});
  assert.deepEqual(after.feelings,doc.feelings);
  assert.equal(after.baseline,doc.baseline);
  assert.match(fs.readFileSync(path.join(paths.stateDir,'emotion.md'),'utf8'),/new reason \| 2021-01-01 12:30/);
  f.emotion.setAffinity({who:'fixture',score:8});
  assert.equal(f.emotion.getAffinity('fixture').noteAt,noteAt);
});

test('score timestamp ignores notes and same-score writes, with no mandatory reminder',async t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'dfy-review-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  t.mock.timers.enable({apis:['Date'],now:Date.UTC(2026,0,1,12)});
  const paths=resolvePaths({dataRoot:dir});
  const opts={emotionMode:'multi',owner:()=> 'fixture'};
  const f=createMemoryFacade(paths,opts);
  const format=(facade=f)=>facade.emotion.format({who:'fixture',nudge:false});
  f.emotion.setAffinity({who:'fixture',score:7,note:'initial'});
  const specs=[];
  registerTools({tools:{register:s=>specs.push(s)}},f);
  const tool=specs.find(s=>s.name==='dfy_affinity');
  assert.equal(tool.parameters.properties.score,undefined);
  assert.equal((await tool.execute({score:10,note:'override'})).ok,false);
  assert.equal(f.emotion.getAffinity('fixture').score,7);
  t.mock.timers.tick(14*86400000);
  assert.doesNotMatch(format(),/dfy_affinity/);
  const first=f.emotion.getAffinity('fixture').updatedAt;
  f.emotion.setAffinity({who:'fixture',score:7});
  assert.equal(f.emotion.getAffinity('fixture').updatedAt,first);
  assert.doesNotMatch(format(),/dfy_affinity/);
  f.emotion.setAffinity({who:'fixture',score:8});
  const scoreTime=f.emotion.getAffinity('fixture').updatedAt;
  assert.equal(scoreTime,Date.now());
  assert.match(fs.readFileSync(path.join(paths.stateDir,'emotion.md'),'utf8'),
    /〔2026-01-01〕initial \| 2026-01-15/);
  assert.match((await tool.execute({})).message,/〔2026-01-01〕initial/);
  for (const emotionMode of ['legacy','multi']) {
    assert.match(format(createMemoryFacade(paths,{...opts,emotionMode})),/〔2026-01-01〕initial/);
  }
  assert.doesNotMatch(format(createMemoryFacade(paths,opts)),/dfy_affinity/);
  t.mock.timers.tick(86400000);
  await tool.execute({note:'new'});
  assert.equal(f.emotion.getAffinity('fixture').updatedAt,scoreTime);
  assert.doesNotMatch(format(),/dfy_affinity/);
  await tool.execute({note:'repeat'});
  assert.equal(f.emotion.getAffinity('fixture').note,'new');
  t.mock.timers.tick(1000);
  f.emotion.setAffinity({who:'fixture',score:6});
  assert.equal(f.emotion.getAffinity('fixture').updatedAt,Date.now());
});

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
