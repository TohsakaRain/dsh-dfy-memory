import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {createMemoryFacade, registerTools, resolvePaths} from '../index.js';
import {buildInjectionPlan} from '../lib/injection-plan.js';
import {bridgeOverlap, selectDelivery, turnInjection} from '../lib/turn-injection.js';
import {composeSelfInject} from '../lib/inject-parts.js';
import {createPluginSettings} from '../lib/plugin-settings.js';

for (const key of Object.keys(process.env)) if (/^DFY_/i.test(key)) delete process.env[key];

function fixture(t) {
  const dataRoot=fs.mkdtempSync(path.join(os.tmpdir(),'dfy-plan-'));
  t.after(()=>fs.rmSync(dataRoot,{recursive:true,force:true}));
  const paths=resolvePaths({dataRoot});
  const facade=createMemoryFacade(paths);
  const p=facade.promises;
  const plan=(promiseMode,injectMode='cadence',text)=>buildInjectionPlan({
    paths,facade,values:{promiseMode,injectMode},now:Date.now(),partsParam:'promises',
    messages:text==null?undefined:[{role:'user',content:[{type:'text',text}]}],
  });
  const specs=[];
  registerTools({tools:{register:s=>specs.push(s)}},facade);
  const call=async(name,args)=>(await specs.find(s=>s.name===name).execute(args)).message;
  return {paths,facade,p,plan,call};
}

test('continuous delivery includes old undated, notified and future items on every turn',t=>{
  const {paths,facade,p,plan}=fixture(t);
  p.save({items:[{id:'old',createdAt:100,text:'晚安约定',dueAt:null,notifiedAt:0}]});
  const alarm=p.add({text:'已提醒',dueInMinutes:1}).item;
  p.markNotified(alarm.id);
  p.add({text:'即将到期',dueInMinutes:30});
  p.add({text:'未来事项',dueInMinutes:120});
  for(const mode of ['cadence','every-turn']){
    for(const turn of [1,2,3,6]){
      const {text}=selectDelivery(plan(undefined,mode),turn);
      for(const label of ['晚安约定','已提醒','即将到期','未来事项']) assert.ok(text.includes(label));
    }
  }
  assert.match(composeSelfInject({facade,parts:['promises']}),/晚安约定/);
  const legacy=plan('legacy');
  assert.match(legacy.priority,/即将到期/);
  assert.doesNotMatch(legacy.full,/晚安约定|已提醒|未来事项/);
  assert.equal(legacy.small.split('\n- ').length-1,3);
  const cfg=createPluginSettings({stateDir:paths.stateDir,bridgeConfig:false});
  assert.equal(cfg.tuning().values.promiseMode,'continuous');
  cfg.saveTuning({promiseMode:'keyword'});
  cfg.saveTuning({injectMode:'every-turn'});
  assert.equal(cfg.tuning().values.promiseMode,'keyword');
  assert.throws(()=>cfg.saveTuning({promiseMode:'invalid'}));
  p.update({id:'old',action:'edit',kind:'standing',trigger:'晚安'});
  for(const mode of ['cadence','every-turn']){
    const show=text=>selectDelivery(plan('keyword',mode,text),1).text;
    assert.doesNotMatch(show('午安'),/晚安约定/);
    assert.match(show('午安'),/未来事项/);
    assert.match(show('说声晚安'),/晚安约定/);
    assert.match(show(),/晚安约定/);
  }
});

test('native keyword matching uses only this turn and picks up setting changes',async t=>{
  const {paths,facade,p}=fixture(t);
  const cfg=createPluginSettings({stateDir:paths.stateDir,bridgeConfig:false});
  const agent={session:{surface:{replaceGeneration:0}}};
  p.add({text:'收好画册',kind:'standing',trigger:'晚安'});
  p.add({text:'日常练习',kind:'daily'});
  const wire=turnInjection({agent,enabled:()=>true,overlap:bridgeOverlap(),
    build:(_,messages)=>buildInjectionPlan({paths,facade,values:cfg.tuning().values,
      now:Date.now(),partsParam:'promises',messages,native:true})});
  async function deliver(turn,text){
    const messages=[{role:'user',content:[{type:'text',text}]}];
    const decision=await wire.preStep({agent,turn,step:1,messages},async()=>({kind:'enter',messages}));
    const [block]=decision.messages;
    wire.observe(agent.session,{type:'user/message',data:block});
    assert.match(block.content[0].text,/日常练习/);
    return block.content[0].text;
  }
  assert.match(await deliver(1,'下午好'),/收好画册/);
  cfg.saveTuning({promiseMode:'keyword'});
  assert.match(await deliver(2,'晚安啦'),/收好画册/);
  assert.doesNotMatch(await deliver(3,'早上好'),/收好画册/);
  cfg.saveTuning({promiseMode:'continuous',injectMode:'every-turn'});
  assert.match(await deliver(4,'早上好'),/收好画册/);
});

test('daily progress survives restart, is idempotent, and ends after the target',async t=>{
  t.mock.timers.enable({apis:['Date'],now:new Date(2026,1,1,23,55).getTime()});
  const {paths,p,plan,call}=fixture(t);
  const act=args=>call('dfy_promise',args);
  await act({kind:'daily',text:'写一篇',total:2,dueInMinutes:2});
  const [{id}]=p.list();
  await act({action:'edit',id,dueInMinutes:3});
  assert.equal(p.list()[0].dueAt,Date.now()+180000);
  await act({action:'today',id});
  await act({action:'today',id});
  assert.equal(createMemoryFacade(paths).promises.list()[0].completed,1);
  assert.equal(p.due(Date.now()+200000),null);
  for(const mode of ['keyword','continuous','legacy']){
    const {full,priority,small}=plan(mode);
    assert.equal(full+priority+small,'');
  }
  t.mock.timers.tick(5*60000);
  assert.match(plan().priority,/每日 1\/2.*写一篇/);
  await act({action:'today',id});
  assert.equal(plan().priority,'');
  assert.equal(p.list().length,0);
  assert.match(await call('dfy_promises',{history:true}),/已完成 2 天.*已完成/);
});

test('finishing and cancelling stop injection and alarms, without deleting history',async t=>{
  const {p,call,plan}=fixture(t);
  const first=p.add({text:'完成事项',dueInMinutes:1}).item;
  const second=p.add({text:'取消事项',dueInMinutes:1}).item;
  await call('dfy_promise',{id:first.id,action:'finish'});
  await call('dfy_promise_drop',{id:second.id});
  assert.equal(p.due(Date.now()+120000),null);
  assert.equal(plan().small,'');
  assert.equal(plan().full,'');
  assert.deepEqual(p.list({history:true}).map(x=>x.status),['cancelled','completed']);
  const again=p.add({text:'完成事项'}).item;
  assert.notEqual(again.id,first.id);
  assert.throws(()=>p.update({id:again.id,action:'today'}));
  assert.equal(p.list({history:true}).length,2);
});

test('weekly starts Sunday, persists overdue, completes once and resets across years',async t=>{
  t.mock.timers.enable({apis:['Date'],now:new Date(2026,11,26,12).getTime()});
  const {p,plan,call,paths}=fixture(t);
  const day=86400000;
  const add={kind:'weekly',text:'回顾',total:2};
  assert.match(await call('dfy_promise',add),/周日.*下次 2026-12-27/);
  const [{id}]=p.list();
  const done={action:'today',id};
  assert.throws(()=>p.update(done),/未到/);
  for(const mode of ['keyword','continuous','legacy']){
    const {priority,small,full}=plan(mode);
    assert.equal(priority+small+full,'');
  }
  t.mock.timers.tick(day);
  assert.match(plan().priority,/今日待做.*回顾/);
  t.mock.timers.tick(9*day);
  p.add({...add,weekdays:[7]});
  assert.match(plan().small,/逾期 2026-12-27/);
  await call('dfy_promise',done);
  p.update(done);
  const [item]=createMemoryFacade(paths).promises.list();
  assert.equal(item.completed,1);
  assert.equal(item.nextDay,'2027-01-10');
  assert.equal(plan().priority,'');
  t.mock.timers.tick(5*day);
  assert.match(plan().priority,/今日待做/);
  p.update(done);
  assert.equal(p.list().length,0);
  assert.match(await call('dfy_promises',{history:true}),/2\/2 次.*已完成/);
});

test('weekly supports multiple days, validates edits and suppresses stale alarms',async t=>{
  t.mock.timers.enable({apis:['Date'],now:new Date(2026,11,28,12).getTime()});
  const {p,plan,call}=fixture(t);
  for(const weekdays of [[],[0],[8],[2.5],['1'],null,1]){
    assert.throws(()=>p.add({kind:'weekly',weekdays,text:'错误'}));
  }
  assert.throws(()=>p.add({kind:'daily',text:'错误',weekdays:[1]}));
  await call('dfy_promise',{kind:'weekly',text:'练习',weekdays:[5,1,5],dueInMinutes:5});
  const [{id}]=p.list();
  assert.match(plan().priority,/周一、周五/);
  const edit={action:'edit',id,weekdays:[3]};
  assert.throws(()=>p.update(edit),/闹钟/);
  assert.equal(p.list()[0].nextDay,'2026-12-28');
  p.update({action:'today',id});
  assert.equal(p.due(Date.now()+600000),null);
  assert.equal(p.list()[0].nextDay,'2027-01-01');
  assert.equal(p.update({...edit,weekdays:[1,3]}).nextDay,'2026-12-30');
  assert.throws(()=>p.update({action:'edit',id,dueInMinutes:1440}),/闹钟/);
  t.mock.timers.tick(2*86400000);
  assert.match(plan('keyword').small,/练习/);
  p.drop(id);
  assert.equal(plan().priority,'');
});
