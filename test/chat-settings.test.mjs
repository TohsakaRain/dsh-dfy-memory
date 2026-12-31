import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {PassThrough} from 'node:stream';
import {createRequire} from 'node:module';
import {createBinding} from '../lib/session-binding.js';
import {openChatJournal} from '../lib/chat-journal.js';
import {openChatDays, scopeOf, setMeta} from '../lib/chat-days.js';
import {createChatArchive} from '../lib/chat-archive.js';
import {createMemoryFacade, resolvePaths} from '../index.js';
import {handleApi} from '../lib/webapi.mjs';
import {dayOf} from '../lib/chatlog.js';

for(const key of Object.keys(process.env)) if(/^DFY_/i.test(key)) delete process.env[key];

function fixture(t,{enabled=true,ready=true}={}){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'dfy-m10-settings-'));
  const cleanup={days:null};
  t.after(()=>{try{cleanup.days?.close();}catch{}fs.rmSync(dir,{recursive:true,force:true});});
  const binding=createBinding({bindingFile:path.join(dir,'binding.json')});
  binding.change('chat',0);
  const file=path.join(dir,'chat-journal.sqlite');
  let archive=null;
  let days=null;
  if(enabled && ready){
    let db=openChatJournal({file,binding,evidenceOnly:true});
    db.close();
    days=openChatDays({file,binding});
    cleanup.days=days;
    archive=createChatArchive({days,paths:resolvePaths({dataRoot:dir}),binding,
      tuning:()=>({values:{maintenanceMode:'plugin-dsh',lifecycleEnabled:true}})});
  }
  const paths=resolvePaths({dataRoot:dir});
  const facade=createMemoryFacade(paths,{binding,chatJournal:enabled,
    chatArchive:archive,tuning:()=>({values:{maintenanceMode:'plugin-dsh',lifecycleEnabled:true}})});
  const state={enabled:true,archive,readOnly:false,tuning:()=>({values:{maintenanceMode:'plugin-dsh',lifecycleEnabled:true}})};
  const hub={binding,chatJournal:enabled,panelAdmission:()=> 'accepted',describe:()=>({dataRoot:dir}),
    chatSettings:()=>({...state,enabled:enabled&&state.enabled?true:enabled}),
    trace:()=>{},readOnly:false,tuning:state.tuning};
  async function request(method,body,{panel=true,headers={},stateOverride={}}={}){
    Object.assign(state,stateOverride);
    const req=new PassThrough();
    req.method=method;
    req.headers={...(body!==undefined?{'content-type':'application/json'}:{}),...headers};
    req.socket={remoteAddress:'127.0.0.1'};
    res: {
      const out={statusCode:0,headers:{},text:'',setHeader(k,v){this.headers[k.toLowerCase()]=v;},
        end(chunk){this.text+=chunk??'';}};
      const url=new URL('http://127.0.0.1/api/dfy-memory/'+(panel?'panel/':'')+'chat-settings');
      const pending=handleApi(req,out,url,facade,paths,hub,undefined);
      req.end(body===undefined?undefined:JSON.stringify(body));
      await pending;
      return {status:out.statusCode,body:out.text?JSON.parse(out.text):null,headers:out.headers};
    }
  }
  return {dir,file,binding,paths,facade,archive,days,state,hub,request,scope:scopeOf(binding.read()),
    setDays(view){cleanup.days=view;return view;}};
}

test('M10 C19 defaults without a database, refuses enablement or unauthorized access, never echoes inputs',async t=>{
  const f=fixture(t,{enabled:false,ready:false});
  const got=await f.request('GET');
  assert.equal(got.status,200);
  assert.equal(got.body.ok,true);
  assert.equal(got.body.mode,'A');
  assert.equal(got.body.graceDays,2);
  assert.equal(got.body.eligibleFrom,null);
  assert.equal(got.body.health.capture,'off');
  assert.equal(got.body.health.pending,null);
  assert.equal(fs.existsSync(f.file),false,'关闭时读取不能建库');
  const denied=await f.request('POST',{version:got.body.version,mode:'B',graceDays:2,confirmCost:true});
  assert.equal(denied.status,409);
  assert.equal(denied.body.code,'inactive');
  assert.equal(fs.existsSync(f.file),false);
  const readOnly=await f.request('POST',{version:got.body.version,mode:'A',graceDays:2,confirmCost:false},
    {stateOverride:{readOnly:true}});
  assert.equal(readOnly.status,403);
  const nonPanel=await f.request('GET',undefined,{panel:false,headers:{'x-dfy-panel':'settings'}});
  assert.equal(nonPanel.status,403);
  assert.doesNotMatch(JSON.stringify([got.body,denied.body,readOnly.body]),/secret-body|granthash/i);
});

test('M10 C20 saving once is versioned, stale repeats conflict, identical latest config is idempotent and keeps eligibleFrom',async t=>{
  const f=fixture(t);
  let got=await f.request('GET');
  assert.equal(got.status,200);
  assert.equal(got.body.mode,'A');
  const first=await f.request('POST',{version:got.body.version,mode:'C',graceDays:2,confirmCost:true});
  assert.equal(first.status,200);
  assert.equal(first.body.mode,'C');
  assert.equal(first.body.graceDays,2);
  assert.equal(first.body.eligibleFrom,dayOf(Date.now()));
  assert.notEqual(first.body.version,got.body.version);
  assert.equal(f.archive.settings().version,1);
  const eligible=first.body.eligibleFrom;
  const stale=await f.request('POST',{version:got.body.version,mode:'A',graceDays:2,confirmCost:false});
  assert.equal(stale.status,409);
  assert.equal(stale.body.code,'stale');
  const same=await f.request('POST',{version:first.body.version,mode:'C',graceDays:2,confirmCost:true});
  assert.equal(same.status,200);
  assert.equal(same.body.version,first.body.version);
  assert.equal(same.body.eligibleFrom,eligible);
  assert.equal(f.archive.settings().version,1,'相同配置不产生新修订');
  got=await f.request('GET');
  assert.equal(got.body.version,first.body.version);
  assert.equal(got.body.mode,'C');
});

test('M10 C21 invalid values and content types never change the stored settings',async t=>{
  const f=fixture(t);
  const got=await f.request('GET');
  const bad=[
    {version:got.body.version,mode:'D',graceDays:2,confirmCost:false},
    {version:got.body.version,mode:'C',graceDays:0,confirmCost:true},
    {version:got.body.version,mode:'C',graceDays:31,confirmCost:true},
    {version:got.body.version,mode:'C',graceDays:1.5,confirmCost:true},
    {version:got.body.version,mode:'C',graceDays:2,confirmCost:false},
    {version:got.body.version,mode:'A',graceDays:2,confirmCost:true},
    {version:got.body.version,mode:'A',graceDays:2},
    {mode:'A',graceDays:2,confirmCost:false},
    {version:got.body.version,mode:'A',graceDays:'2',confirmCost:false},
    {version:got.body.version,mode:'A',graceDays:2,confirmCost:false,extra:true},
  ];
  for(const body of bad){
    const res=await f.request('POST',body);
    assert.equal(res.status,400,JSON.stringify(body));
    assert.equal(res.body.code,'invalid');
  }
  const wrongType=await f.request('POST',{version:got.body.version,mode:'C',graceDays:2,confirmCost:true},
    {headers:{'content-type':'text/plain'}});
  assert.equal(wrongType.status,415);
  assert.equal(f.archive.settings().mode,'A');
  assert.equal(f.archive.settings().version,0);
  for(const graceDays of [1,30]){
    const ok=await f.request('POST',{version:(await f.request('GET')).body.version,mode:'C',graceDays,confirmCost:true});
    assert.equal(ok.status,200);
    assert.equal(ok.body.graceDays,graceDays);
    const back=await f.request('POST',{version:ok.body.version,mode:'A',graceDays:2,confirmCost:false});
    assert.equal(back.status,200);
  }
});

test('M10 C22 queue signal is scoped, old timestamps ignored, staleness blocks sealing and zero is distinct from unknown',t=>{
  let now=Date.now();
  const f=fixture(t);
  {
    const raw=JSON.parse(fs.readFileSync(path.join(f.dir,'binding.json'),'utf8'));
    raw.boundAt=now-2*86400000;
    fs.writeFileSync(path.join(f.dir,'binding.json'),JSON.stringify(raw));
  }
  let db=openChatJournal({file:f.file,binding:f.binding,evidenceOnly:true});
  const day=dayOf(now-86400000);
  assert.deepEqual(db.receive({grant:f.binding.read().grant,events:[{id:'q1',platform:'q1',direction:'in',
    ts:now-86000000,precision:'local-ms',text:'owner',refs:[],status:'received'}]}),['inserted']);
  db.close();
  // 需要一个可注入时钟的读取器与档案
  f.days.close?.();
  const view=f.setDays(openChatDays({file:f.file,binding:f.binding,clock:()=>now}));
  const a=createChatArchive({days:view,paths:f.paths,binding:f.binding,clock:()=>now,
    tuning:()=>({values:{maintenanceMode:'plugin-qq',lifecycleEnabled:true}})});
  // 旧范围 5 条不泄露到当前范围
  const meta=new (createRequire(import.meta.url)('node:sqlite').DatabaseSync)(f.file);
  setMeta(meta,`qqPending:old-scope`,5);
  meta.close();
  assert.equal(a.acceptQQSignal({at:now,pending:2,gap:false},now),true);
  assert.equal(a.health(now).queue,2);
  assert.equal(a.health(now).queueAt,now);
  assert.equal(a.health(now).issue,'backlog');
  const backlog=a.readDay(day);
  assert.ok(backlog.error,'有待投递队列时不能发布/封日');
  assert.equal(a.acceptQQSignal({at:now-1,pending:0,gap:false},now),false,'乱序旧时间必须忽略');
  assert.equal(a.health(now).queue,2);
  now+=130000;
  assert.equal(a.health(now).issue,'stale');
  assert.ok(a.readDay(day).error);
  const at2=now;
  assert.equal(a.acceptQQSignal({at:at2,pending:0,gap:false},now),true);
  assert.equal(a.health(now).queue,0);
  assert.notEqual(a.health(now).queue,null);
});

test('M10 C23 old bridge leaves queue unknown, gap persists across ACKs and restart, pure DSH is unaffected',t=>{
  let now=Date.now();
  const f=fixture(t);
  f.days.close();
  const days=f.setDays(openChatDays({file:f.file,binding:f.binding,clock:()=>now}));
  const tuning=()=>({values:{maintenanceMode:'plugin-qq',lifecycleEnabled:true}});
  const archive=createChatArchive({days,paths:f.paths,binding:f.binding,clock:()=>now,tuning});
  archive.markQQConfigured();
  assert.equal(days.meta(`qqPending:${f.scope}`),null);
  // 旧版 Bridge 省略 archive 字段：未知不能当 0。
  const unknown=archive.health(now);
  assert.equal(unknown.queue,null);
  archive.acceptQQSignal({at:now,pending:0,gap:true},now);
  assert.equal(archive.health(now).issue,'gap');
  assert.equal(archive.acceptQQSignal({at:now+1,pending:0,gap:false},now+1),true);
  now+=1;
  assert.equal(archive.health(now).issue,'gap','真实缺口不能随下一次 ACK 清除');
  // 重启后新档案实例仍看到同一缺口。
  const restarted=createChatArchive({days,paths:f.paths,binding:f.binding,clock:()=>now,tuning});
  assert.equal(restarted.health(now).issue,'gap');
  // 纯 DSH：无 QQ 行/心跳，仍可封日并发布。
  const g=fixture(t);
  const before=new Date();before.setDate(before.getDate()-1);before.setHours(9,0,0,0);
  const raw=JSON.parse(fs.readFileSync(path.join(g.dir,'binding.json'),'utf8'));
  raw.boundAt=before.getTime();fs.writeFileSync(path.join(g.dir,'binding.json'),JSON.stringify(raw));
  const db=openChatJournal({file:g.file,binding:g.binding,agent:{id:'chat',session:{id:'chat',seq:0,snapshotEvents:()=>[]}}});
  db.close();
  const d2=g.days;
  const a2=createChatArchive({days:d2,paths:g.paths,binding:g.binding,clock:()=>now,
    tuning:()=>({values:{maintenanceMode:'plugin-dsh',lifecycleEnabled:true}})});
  assert.equal(a2.health(now).queue,null,'纯 DSH 不伪造队列数');
});
