import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createRequire} from 'node:module';
import {createBinding} from '../lib/session-binding.js';
import {openChatJournal} from '../lib/chat-journal.js';
import {openChatDays, scopeOf, setMeta} from '../lib/chat-days.js';
import {dayOf} from '../lib/chatlog.js';

for(const key of Object.keys(process.env)) if(/^DFY_/i.test(key)) delete process.env[key];

function fixture(t,{boundAt}={}){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'dfy-m10-days-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const bindingFile=path.join(dir,'binding.json');
  const binding=createBinding({bindingFile});
  binding.change('chat',0);
  if(boundAt!==undefined){
    const raw=JSON.parse(fs.readFileSync(bindingFile,'utf8'));
    raw.boundAt=boundAt;
    fs.writeFileSync(bindingFile,JSON.stringify(raw));
  }
  const {grant,revision,boundAt:baseAt}=binding.read();
  const events=[];
  const agent={id:'chat',session:{id:'chat',get seq(){return events.length;},
    snapshotEvents:(from=0,to)=>events.slice(from,to)}};
  const proof=(requestId,origin='dsh-direct')=>({grant,revision,sessionId:'chat',requestId,origin});
  let turn=0,step=1;
  const emit=(type,data,surfaceOp)=>events.push({type,seq:events.length,time:baseAt+events.length+1000,data,surfaceOp});
  function start(){emit('turn/start',{turn:++turn});step=1;emit('step/start',{turn,step});}
  function user(rpcId,text){emit('user/message',{id:'u'+events.length,source:{kind:'user',rpcId},
    content:[{type:'text',text}]},'append');}
  function answer(text){emit('assistant/message',{turn,step,message:{id:'a'+events.length,
    source:{kind:'model'},content:[{type:'text',text}]}},'append');}
  function end(){emit('step/end',{turn,step});emit('turn/end',{turn,reason:{kind:'completed'}});}
  const open=()=>{
    const db=openChatJournal({file:path.join(dir,'chat.sqlite'),binding,agent,chatQQOwner:'123'});
    t.after(()=>{try{db?.close();}catch{}});
    return db;
  };
  const days=()=>{
    const view=openChatDays({file:path.join(dir,'chat.sqlite'),binding});
    t.after(()=>view?.close());
    return view;
  };
  return {dir,binding,bindingFile,agent,events,proof,emit,start,user,answer,end,open,days,scope:scopeOf(binding.read())};
}

test('M10 C08 upgrade initializes once, keeps old rows and reads a settled unloaded day',t=>{
  const yesterday=new Date();yesterday.setDate(yesterday.getDate()-1);yesterday.setHours(9,0,0,0);
  const f=fixture(t,{boundAt:yesterday.getTime()});
  const file=path.join(f.dir,'chat.sqlite');
  // 先建立旧版基础表，再移除新表与元数据，模拟未升级的既有 SQLite。
  let db=f.open();
  const scope=f.scope,day=dayOf(yesterday.getTime());
  db.close();
  const raw=createRequire(import.meta.url)('node:sqlite');
  let probe=new raw.DatabaseSync(file);
  probe.exec('DROP TABLE chat_days; DROP TABLE chat_settings; DROP TABLE chat_jobs; DROP TABLE chat_writes; DROP TABLE chat_meta;');
  probe.prepare(`INSERT INTO messages(id,scope,turn,seq,day,ts,who,text,recorded)
    VALUES('legacy',?,0,0,?,?,'me','legacy line',?)`).run(scope,day,yesterday.getTime(),Date.now());
  probe.close();
  // 首次升级：建新表、登记既有日期，保留原进度与记录。
  db=f.open();
  assert.ok(db.register(f.proof('req')));
  f.start();f.user('req','new question');f.answer('new answer');f.end();
  const first=db.flush();
  assert.equal(first.inserted,2);
  db.close();
  // 重开两次：初始化幂等，不重复登记/回放。
  for(let i=0;i<2;i++){
    db=f.open();
    const again=db.flush();
    assert.equal(again.inserted,0);
    assert.equal(again.pos,f.events.length);
    db.close();
  }
  const view=f.days();
  const snap=view.snapshot(day);
  assert.equal(snap.day,day);
  assert.equal(snap.complete,true);
  assert.equal(snap.issue,null);
  assert.equal(snap.rev,2);
  assert.match(snap.fingerprint,/^[a-f0-9]{64}$/);
  assert.deepEqual(snap.rows.map(r=>r.text),['legacy line','new question','new answer']);
  assert.deepEqual(snap.rows.map(r=>r.direction),['in','in','out']);
  assert.deepEqual(snap.rows.map(r=>r.status),['appended','appended','completed']);
  assert.deepEqual(snap.rows.map(r=>r.source),['dsh','dsh','dsh']);
  probe=new raw.DatabaseSync(file);
  try{
    assert.equal(probe.prepare('SELECT count(*) n FROM chat_days WHERE scope=?').get(scope).n,1);
    assert.equal(probe.prepare('SELECT pos FROM progress WHERE scope=?').get(scope).pos,f.events.length);
  }finally{probe.close();}
  view.close();
});

test('M10 C09 owner QQ replay is deduplicated by ID while same text with another ID stays distinct',t=>{
  const f=fixture(t,{boundAt:Date.now()-60000});
  const file=path.join(f.dir,'chat.sqlite');
  const evidence=openChatJournal({file,binding:f.binding,evidenceOnly:true});
  const base={direction:'in',ts:f.binding.read().boundAt+1000,precision:'local-ms',text:'same words',refs:[],status:'received'};
  assert.deepEqual(evidence.receive({grant:f.binding.read().grant,events:[
    {id:'owner-1',platform:'owner-1',...base},
    {id:'owner-1',platform:'owner-1',...base},
    {id:'owner-2',platform:'owner-2',...base},
  ]}),['inserted','duplicate','inserted']);
  evidence.close();
  const agent={id:'chat',session:{id:'chat',seq:0,snapshotEvents:()=>[]}};
  const db=openChatJournal({file,binding:f.binding,agent});
  try{
    const day=dayOf(base.ts);
    assert.deepEqual(db.day(day).map(r=>r.text),['same words','same words']);
  }finally{db.close();}
  // 无关群聊/其他私聊由既有 chat-qq 路由按 owner peer 返回 403，不进 journal。
});

test('M10 C10 same-ms ordering, failed exclusion, unknown→sent single update and conflict stops sealing',t=>{
  const yesterday=new Date();yesterday.setDate(yesterday.getDate()-1);yesterday.setHours(9,0,0,0);
  const f=fixture(t,{boundAt:yesterday.getTime()});
  const file=path.join(f.dir,'chat.sqlite');
  const db=f.open();
  const {grant,boundAt}=f.binding.read();
  const ts=boundAt+5000;
  f.events.length=0;
  const push=(type,data,surfaceOp)=>f.events.push({type,seq:f.events.length,time:ts,data,surfaceOp});
  push('turn/start',{turn:1});push('step/start',{turn:1,step:1});
  push('user/message',{id:'u1',source:{kind:'user',rpcId:'direct'},content:[{type:'text',text:'direct question'}]},'append');
  push('assistant/message',{turn:1,step:1,message:{id:'a1',source:{kind:'model'},content:[{type:'text',text:'direct answer'}]}},'append');
  push('step/end',{turn:1,step:1});push('turn/end',{turn:1,reason:{kind:'completed'}});
  assert.ok(db.register(f.proof('direct')));
  assert.equal(db.flush().inserted,2);
  const day=dayOf(ts);
  assert.deepEqual(db.receive({grant,events:[
    {id:'received-1',direction:'in',text:'owner message',platform:'received-1',status:'received',ts,precision:'local-ms',refs:[]},
    {id:'attempt-1',direction:'out',text:'sending',platform:null,status:'unknown',ts,precision:'local-ms',refs:[]},
  ]}),['inserted','inserted']);
  const {DatabaseSync}=createRequire(import.meta.url)('node:sqlite');
  const meta=new DatabaseSync(file);
  const setSignal=()=>{
    setMeta(meta,`qqConfigured:${f.scope}`,1);
    setMeta(meta,`qqPending:${f.scope}`,0);
    setMeta(meta,`qqGap:${f.scope}`,0);
    setMeta(meta,`qqAt:${f.scope}`,Date.now());
  };
  const view=f.days();
  const emptySignal=view.snapshot(day);
  assert.equal(emptySignal.complete,false,'没有队列心跳不能封日');
  setSignal();
  let snap=view.snapshot(day);
  assert.equal(snap.complete,false);
  assert.equal(snap.issue,'incomplete');
  assert.deepEqual(snap.rows.map(r=>r.text),['direct question','direct answer','owner message']);
  const beforeRev=snap.rev;
  const beforeFp=snap.fingerprint;
  // 未知发送收敛为合法 sent：只更新一次，指纹与版本随之变化。
  assert.deepEqual(db.receive({grant,events:[{id:'attempt-1',direction:'out',text:'sending',
    platform:'-42',status:'sent',ts,precision:'local-ms',refs:[]}]}),['updated']);
  assert.deepEqual(db.receive({grant,events:[{id:'attempt-1',direction:'out',text:'sending',
    platform:'-42',status:'sent',ts,precision:'local-ms',refs:[]}]}),['duplicate']);
  const sent=view.snapshot(day);
  assert.equal(sent.complete,true);
  assert.equal(sent.issue,null);
  assert.equal(sent.rev,beforeRev+1);
  assert.notEqual(sent.fingerprint,beforeFp);
  assert.deepEqual(sent.rows.map(r=>[r.source,r.direction,r.text]),
    [['dsh','in','direct question'],['dsh','out','direct answer'],['qq','in','owner message'],['qq','out','sending']]);
  // failed 是明确终态但不入正文，也不阻止封日。
  assert.deepEqual(db.receive({grant,events:[{id:'failed-1',direction:'out',text:'failed text',
    platform:null,status:'failed',ts,precision:'local-ms',refs:[]}]}),['inserted']);
  const failed=view.snapshot(day);
  assert.equal(failed.complete,true);
  assert.equal(failed.rows.length,4);
  // 另一条记录抢占已占用的平台号：保存冲突不落库，但当天标 conflict 并保持不可封日。
  assert.deepEqual(db.receive({grant,events:[{id:'attempt-2',direction:'out',text:'other',
    platform:'-42',status:'sent',ts,precision:'local-ms',refs:[]}]}),['conflict']);
  const conflict=view.snapshot(day);
  assert.equal(conflict.complete,false);
  assert.equal(conflict.issue,'conflict');
  assert.equal(conflict.rows.length,4);
  meta.close();view.close();db.close();
});

test('M10 C11 late evidence rewinds once; conflict hides rows; failed transaction rolls back rows and day rev together',t=>{
  const yesterday=new Date();yesterday.setDate(yesterday.getDate()-1);yesterday.setHours(9,0,0,0);
  const f=fixture(t,{boundAt:yesterday.getTime()});
  const db=f.open();
  f.start();f.user('late','before');f.answer('after');f.end();
  assert.equal(db.flush().inserted,0,'来源未知时不存正文');
  const day=dayOf(f.events[0].time);
  let emptyView=f.days();
  assert.equal(emptyView.snapshot(day),null,'尚未形成日记录');
  emptyView.close();
  assert.ok(db.register(f.proof('late')));
  assert.equal(db.flush().inserted,2);
  let view=f.days();
  let snap=view.snapshot(day);
  assert.deepEqual(snap.rows.map(r=>r.text),['before','after']);
  assert.equal(snap.rev,1);
  // 冲突来源：旧回合正文不可见，版本增加一次。
  assert.equal(db.register(f.proof('late','background')),false);
  snap=view.snapshot(day);
  assert.deepEqual(snap.rows,[]);
  assert.equal(snap.rev,2);
  assert.equal(snap.complete,false);
  assert.equal(snap.issue,'conflict');
  view.close();

  // 记录与日版本在同一事务：中途失败一起回滚，重试后才推进。
  const g=fixture(t);
  const db2=g.open();
  assert.ok(db2.register(g.proof('first')));
  g.start();g.user('first','one');g.answer('two');g.end();
  assert.equal(db2.flush().inserted,2);
  const gday=dayOf(g.events[0].time);
  const view2=g.days();
  assert.equal(view2.snapshot(gday).rev,1);
  assert.ok(db2.register(g.proof('second')));
  g.start();g.user('second','three');g.answer('four');g.end();
  const {DatabaseSync}=createRequire(import.meta.url)('node:sqlite');
  const probe=new DatabaseSync(path.join(g.dir,'chat.sqlite'));
  probe.exec("CREATE TRIGGER fail_day BEFORE UPDATE ON chat_days BEGIN SELECT RAISE(ABORT,'fixture'); END");
  assert.throws(()=>db2.flush(),/fixture/);
  assert.deepEqual(view2.snapshot(gday).rows.map(r=>r.text),['one','two']);
  assert.equal(view2.snapshot(gday).rev,1);
  probe.exec('DROP TRIGGER fail_day');
  assert.equal(db2.flush().inserted,2);
  const after=view2.snapshot(gday);
  assert.deepEqual(after.rows.map(r=>r.text),['one','two','three','four']);
  assert.equal(after.rev,2);
  assert.equal(db2.flush().inserted,0);
  assert.equal(view2.snapshot(gday).rev,2,'无变化回放不增加版本');
  probe.close();view2.close();db2.close();db.close();
});

test('M10 C12 removal blocks replay, new events beyond the cutoff reopen only that scope and day',t=>{
  const yesterday=new Date();yesterday.setDate(yesterday.getDate()-1);yesterday.setHours(9,0,0,0);
  const f=fixture(t,{boundAt:yesterday.getTime()});
  const file=path.join(f.dir,'chat.sqlite');
  const db=f.open();
  assert.ok(db.register(f.proof('old')));
  f.start();f.user('old','old line');f.answer('old answer');f.end();
  assert.equal(db.flush().inserted,2);
  const day=dayOf(f.events[0].time);
  let view=f.days();
  assert.equal(view.snapshot(day).rows.length,2);
  assert.equal(db.removeDay(day),2);
  let snap=view.snapshot(day);
  assert.deepEqual(snap.rows,[]);
  assert.equal(snap.complete,false);
  assert.equal(snap.issue,'deleted');
  const removedRev=snap.rev;
  // 旧事件重放不能复活；检查点未动，版本也不变。
  assert.equal(db.flush().inserted,0);
  assert.equal(view.snapshot(day).rev,removedRev);
  assert.deepEqual(view.snapshot(day).rows,[]);
  // 越过删除水位的新事件允许出现，旧数据仍不可见。
  assert.ok(db.register(f.proof('new')));
  f.start();f.user('new','new line');f.answer('new answer');f.end();
  assert.equal(db.flush().inserted,2);
  snap=view.snapshot(day);
  assert.deepEqual(snap.rows.map(r=>r.text),['new line','new answer']);
  assert.equal(snap.rev,removedRev+1);
  assert.equal(snap.issue,null);
  // 换绑：旧句柄立即失效，新范围不继承旧日。
  f.binding.change('other',f.binding.read().revision);
  assert.equal(db.day(day),null);
  assert.equal(view.snapshot(day),null);
  assert.deepEqual(view.listDirty(8),[]);
  view.close();
  const otherBinding=f.binding;
  const otherFile=file;
  const before=(()=>{const p=new (createRequire(import.meta.url)('node:sqlite').DatabaseSync)(otherFile);
    try{return p.prepare('SELECT count(*) n FROM chat_days').get().n;}finally{p.close();}})();
  const nextView=openChatDays({file:otherFile,binding:otherBinding});
  assert.equal(nextView.snapshot(day),null);
  assert.deepEqual(nextView.listDirty(8),[]);
  nextView.close();
  const afterProbe=new (createRequire(import.meta.url)('node:sqlite').DatabaseSync)(otherFile);
  try{
    assert.equal(afterProbe.prepare('SELECT count(*) n FROM chat_days').get().n,before,'只读查询不初始化新范围');
    assert.equal(afterProbe.prepare('SELECT count(*) n FROM chat_days WHERE scope=?').get(scopeOf(otherBinding)).n,0);
  }finally{afterProbe.close();}
  // 只读打开不触碰文件。
  const bytes=fs.readFileSync(file);
  assert.equal(openChatJournal({file,binding:otherBinding,agent:{id:'other',session:{id:'other'}},readOnly:true}),null);
  assert.ok(fs.readFileSync(file).equals(bytes));
  db.close();
});
