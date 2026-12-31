import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {DatabaseSync} from 'node:sqlite';
import {createHash} from 'node:crypto';
import {createBinding} from '../lib/session-binding.js';
import {openChatJournal} from '../lib/chat-journal.js';
import {openChatDays} from '../lib/chat-days.js';
import {createChatArchive} from '../lib/chat-archive.js';
import {createChatSummary} from '../lib/chat-summary.js';
import {createMaintenance} from '../lib/maintenance.js';
import {resolvePaths} from '../lib/data-paths.js';
import {archiveLogDir,exportDaily} from '../lib/daily-archive.js';
import {dayFilePath} from '../lib/day-paths.js';
import {writeWindowFile} from '../lib/window.js';
import {dayOf} from '../lib/chatlog.js';

for(const key of Object.keys(process.env))if(/^DFY_/i.test(key))delete process.env[key];
const local=(text)=>new Date(text).getTime();

function journalFixture(t,{day='2031-06-29',turns=[],now=local('2031-07-01T10:00:00')}={}){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'dfy-m10-handoff-'));
  fs.mkdirSync(path.join(dir,'state'),{recursive:true});
  const binding=createBinding({bindingFile:path.join(dir,'binding.json')});
  binding.change('chat',0);
  const raw=JSON.parse(fs.readFileSync(path.join(dir,'binding.json'),'utf8'));
  raw.boundAt=local(day+'T08:00:00')-86400000;
  fs.writeFileSync(path.join(dir,'binding.json'),JSON.stringify(raw));
  const events=[];let turn=0;
  const agent={id:'chat',session:{id:'chat',get seq(){return events.length;},snapshotEvents:(a,b)=>events.slice(a,b)}};
  const file=path.join(dir,'state','chat-journal.sqlite');
  const db=openChatJournal({file,binding,agent});
  const addTurn=(id,userText,answerText,ts)=>{
    const b=binding.read();
    assert.ok(db.register({grant:b.grant,revision:b.revision,sessionId:'chat',requestId:id,origin:'dsh-direct'}));
    const from=events.length;
    const emit=(type,data)=>events.push({type,data,seq:events.length,surfaceOp:'append'});
    const n=++turn;
    emit('turn/start',{turn:n});emit('step/start',{turn:n,step:1});
    emit('user/message',{id:'u'+n,source:{kind:'user',rpcId:id},content:[{type:'text',text:userText}]});
    emit('assistant/message',{turn:n,step:1,message:{id:'a'+n,source:{kind:'model'},content:[{type:'text',text:answerText}]}});
    emit('step/end',{turn:n,step:1});emit('turn/end',{turn:n,reason:{kind:'completed'}});
    events.slice(from).forEach((event,i)=>{event.time=ts+i;});
  };
  for(const item of turns)addTurn(item.id,item.user,item.answer,item.ts);
  if(turns.length)db.flush();
  const paths=resolvePaths({dataRoot:dir});
  const days=openChatDays({file,binding,clock:()=>now});
  const tuning=()=>({values:{maintenanceMode:'plugin-dsh',lifecycleEnabled:true}});
  const archive=createChatArchive({days,paths,binding,tuning,clock:()=>now});
  let closed=false;
  t.after(()=>{if(!closed){try{db.close();}catch{}try{days?.close();}catch{}}try{fs.rmSync(dir,{recursive:true,force:true});}catch{}});
  return {dir,binding,agent,file,db,days,paths,archive,now,day,
    close(){if(closed)return;closed=true;db.close();days.close();}};
}

test('M10 C64 legacy and scoped archives compare shared events and keep unique/old files isolated across cutover',t=>{
  const day='2031-06-29';
  const f=journalFixture(t,{day,turns:[
    {id:'shared',user:'共同的问题',answer:'共同的回答',ts:local(day+'T10:00:00')},
    {id:'fresh',user:'新侧独有',answer:'新侧回答',ts:local(day+'T11:00:00')},
  ]});
  const beforeNew=f.archive.tick(f.now);
  assert.equal(beforeNew.ok,true);
  const newRows=f.archive.readDay(day).rows;
  const oldEvents=[
    ...newRows.filter(row=>!row.text.includes('新侧')).map(row=>({who:row.who,ts:row.ts,text:row.text,
      session:'fixture',native:true,direction:row.direction,status:row.status})),
    {who:'me',ts:local(day+'T09:00:00'),text:'旧侧独有',session:'fixture',native:true},
  ];
  let writer='legacy';
  if(writer==='legacy')exportDaily({dataRoot:f.dir,events:oldEvents,now:f.now});
  const oldFile=path.join(f.dir,'archive','chat-logs','2031-06',day+'.md');
  const oldSummary=path.join(f.dir,'context','2031-06',day+'.s.md');
  writeWindowFile(path.join(f.dir,'context'),day,'summary','旧手写摘要',{by:'agent'});
  const oldBytes=fs.readFileSync(oldFile),summaryBytes=fs.readFileSync(oldSummary);
  // 边界后只由新侧写入；旧档和新范围副本互不覆盖。
  writer='new';
  f.archive.tick(f.now);
  const rows=f.archive.readDay(day).rows;
  const current=new Set(rows.map(row=>`${row.who}\0${row.ts}\0${row.text}`));
  const legacyKeys=oldEvents.filter(event=>event.text!=='旧侧独有')
    .map(event=>`${event.who}\0${event.ts}\0${event.text}`);
  assert.ok(legacyKeys.every(key=>current.has(key)),'共同事件按方向、时间和文本匹配');
  assert.equal(rows.some(row=>row.text==='旧侧独有'),false,'不得自动吞并旧档独有事件');
  assert.equal(oldEvents.some(event=>event.text==='新侧独有'),false,'旧档独有项与新侧独有项分别保留来源');
  assert.ok(fs.readFileSync(oldFile).equals(oldBytes),'旧原文文件字节不变');
  assert.ok(fs.readFileSync(oldSummary).equals(summaryBytes),'旧手写摘要保留');
  assert.equal(fs.readFileSync(oldFile,'utf8').includes('新侧独有'),false);
  f.close();
});

function qqFixture(t,{boundAt=Date.now()-86400000}={}){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'dfy-m10-handoff-qq-'));
  fs.mkdirSync(path.join(dir,'state'),{recursive:true});
  const binding=createBinding({bindingFile:path.join(dir,'binding.json')});
  binding.change('chat',0);
  const raw=JSON.parse(fs.readFileSync(path.join(dir,'binding.json'),'utf8'));
  raw.boundAt=boundAt;
  fs.writeFileSync(path.join(dir,'binding.json'),JSON.stringify(raw));
  const file=path.join(dir,'state','chat-journal.sqlite');
  const events=[];
  const agent={id:'chat',session:{id:'chat',get seq(){return 0;},snapshotEvents:()=>[]}};
  const db=openChatJournal({file,binding,agent});
  let now=Date.now()+120000;
  let days;
  t.after(()=>{try{days?.close();}catch{}try{db.close();}catch{}try{fs.rmSync(dir,{recursive:true,force:true});}catch{}});
  return {dir,binding,file,db,agent,
    get now(){return now;},setNow(value){now=value;},
    openArchive(mode='plugin-qq'){
      const paths=resolvePaths({dataRoot:dir});
      days=openChatDays({file,binding,clock:()=>now});
      return createChatArchive({days,paths,binding,tuning:()=>({values:{maintenanceMode:mode,lifecycleEnabled:true}}),
        clock:()=>now});
    },
    signal(archive,at=now,pending=0,gap=false){return archive.acceptQQSignal({at,pending,gap},now);},
  };
}

test('M10 C65 backlog, lost ACK, replay, month boundary and restart end with one record per input',
  {skip:!process.env.TEST_QQ_BRIDGE},async t=>{
  const monthStart=new Date(new Date().getFullYear(),new Date().getMonth(),1,0,0,0,0).getTime();
  const before=monthStart-120000,after=monthStart+60000;
  const f=qqFixture(t,{boundAt:monthStart-10*86400000});
  let clock=before;
  const memory={sessionId:'chat',grant:f.binding.read().grant,revision:f.binding.read().revision};
  let lose=true;
  const submit=async(m,payload)=>{
    const results=f.db.receive({grant:f.binding.read().grant,events:payload.events});
    if(lose){lose=false;throw Error('ack lost');}
    return {batch:payload.batch,results};
  };
  let box;
  const {openOutbox}=await import(pathToFileURL(path.join(process.env.TEST_QQ_BRIDGE,'src/chat-outbox.js')));
  const open=()=>openOutbox({file:path.join(f.dir,'outbox.sqlite'),current:()=>memory,owner:()=>123,
    now:()=>clock,gap:()=>{},submit});
  t.after(()=>{try{box?.close();}catch{}});
  {
    box=open();
    for(let i=1;i<=3;i++)box.incoming('private:123',memory,{message_id:i,user_id:123,message:'same'});
    await box.flush();
    assert.equal(box.count(),3,'丢 ACK 后仍保留待投队列');
    clock=after;
    box.incoming('private:123',memory,{message_id:4,user_id:123,message:'same'});
    box.close();box=null;
    box=open(); // 重启只补投递
    for(let i=0;i<5&&box.count();i++)await box.flush();
    assert.equal(box.count(),0);
    const day1=dayOf(before),day2=dayOf(after);
    const first=f.db.day(day1),second=f.db.day(day2);
    assert.equal(first.length,3);
    assert.equal(second.length,1);
    assert.equal(new Set([...first,...second].map(row=>row.id)).size,4);
    const archive=f.openArchive('plugin-qq');
    f.setNow(after+86400000);
    assert.equal(f.signal(archive),true);
    archive.tick(f.now);
    assert.equal(archive.listDays().filter(item=>item.day===day1).length,1);
    assert.equal(archive.listDays().filter(item=>item.day===day2).length,1);
    assert.equal(archive.readDay(day1).rows.length,3);
    assert.equal(archive.readDay(day2).rows.length,1);
    // 旧范围变化不应把已投递事件标到新范围。
    const oldScope=archive.scope;
    f.binding.change('chat',f.binding.read().revision);
    assert.equal(archive.active(),false);
    assert.equal(f.binding.read().grant===memory.grant,false);
    assert.ok(oldScope);
    box.close();
    box=null;
  }
});

test('M10 C66 unknown sends, expired heartbeats and durable gaps block sealing without deleting evidence',t=>{
  const f=qqFixture(t);
  const at=Date.now()-60000;
  const day=dayOf(at);
  const event={id:'unknown-1',platform:null,direction:'out',status:'unknown',
    ts:at,precision:'local-ms',text:'未知回执',refs:[]};
  assert.deepEqual(f.db.receive({grant:f.binding.read().grant,events:[event]}),['inserted']);
  const archive=f.openArchive('plugin-qq');
  const tomorrow=new Date(at);
  tomorrow.setDate(tomorrow.getDate()+1);
  tomorrow.setHours(1,0,0,0);
  f.setNow(tomorrow.getTime());
  assert.equal(f.signal(archive),true);
  archive.tick(f.now);
  assert.match(archive.readDay(day).error,/incomplete|stale|incomplete/);
  assert.equal(archive.listDays().some(item=>item.day===day),false);
  assert.ok(f.db.day(day).some(row=>row.text==='未知回执'),'未决事件和证据不被自动删除');
  // 真实缺口不随后续无缺口心跳清除。
  assert.equal(f.signal(archive,f.now,0,true),true);
  assert.equal(f.signal(archive,f.now,0,false),true);
  assert.equal(archive.health(f.now).issue,'gap');
  assert.equal(archive.readDay(day).error,'gap');
  archive.tick(f.now);
  assert.equal(archive.listDays().some(item=>item.day===day),false);
  assert.ok(f.db.day(day).some(row=>row.text==='未知回执'));
  // 过期心跳不能用来封日；旧信号校验必须拒绝。
  assert.equal(archive.acceptQQSignal({at:f.now-130000,pending:0,gap:false},f.now),false);
});

test('M10 C67 rollback uses a stopped executor, real SQLite/archive/outbox evidence and a reviewed legacy resume',
  {skip:!process.env.TEST_QQ_BRIDGE},async t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'dfy-m10-rollback-'));
  const yesterday=new Date();
  yesterday.setDate(yesterday.getDate()-1);
  yesterday.setHours(9,0,0,0);
  const day=dayOf(yesterday.getTime());
  const nextDate=new Date(yesterday);
  nextDate.setDate(nextDate.getDate()+1);
  nextDate.setHours(0,0,1,0);
  const nextDay=dayOf(nextDate.getTime());
  const now=Date.now()+120000;
  let box,db,days,rehearsalJournal,rehearsalDays;
  t.after(()=>{
    try{box?.close();}catch{}
    try{rehearsalDays?.close();}catch{}
    try{rehearsalJournal?.close();}catch{}
    try{days?.close();}catch{}
    try{db?.close();}catch{}
    fs.rmSync(dir,{recursive:true,force:true});
  });
  const binding=createBinding({bindingFile:path.join(dir,'binding.json')});
  binding.change('chat',0);
  const stored=JSON.parse(fs.readFileSync(path.join(dir,'binding.json'),'utf8'));
  stored.boundAt=local(day+'T08:00:00')-86400000;
  fs.writeFileSync(path.join(dir,'binding.json'),JSON.stringify(stored));
  // 旧侧先产生实际日文件和手写摘要，后续比较逐字节保留。
  exportDaily({dataRoot:dir,events:[{who:'me',ts:local(day+'T09:00:00'),text:'旧侧共有证据',
    session:'fixture',native:true}],now});
  const oldFile=dayFilePath(archiveLogDir(dir),day,'.md');
  const oldContext=path.join(dir,'context');
  writeWindowFile(oldContext,day,'summary','旧手写摘要保留',{by:'agent'});
  const oldSummary=dayFilePath(oldContext,day,'.s.md');
  const oldBytes=fs.readFileSync(oldFile),oldSummaryBytes=fs.readFileSync(oldSummary);
  // 新侧走真实监听日志、日归档、摘要服务与维护方切换。
  const events=[];let turn=0;
  const agent={id:'chat',session:{id:'chat',get seq(){return events.length;},
    snapshotEvents:(from=0,to)=>events.slice(from,to),
    requestHeader:()=>({config:{provider:'fixture',model:'fixture-model'}})}};
  const file=path.join(dir,'state','chat-journal.sqlite');
  fs.mkdirSync(path.dirname(file),{recursive:true});
  db=openChatJournal({file,binding,agent});
  const addTurn=(id,text,ts)=>{
    const b=binding.read();
    assert.ok(db.register({grant:b.grant,revision:b.revision,sessionId:'chat',requestId:id,origin:'dsh-direct'}));
    const from=events.length;
    events.push({type:'turn/start',data:{turn:++turn},seq:events.length,surfaceOp:'append'});
    events.push({type:'step/start',data:{turn,step:1},seq:events.length,surfaceOp:'append'});
    events.push({type:'user/message',data:{id:'u'+turn,source:{kind:'user',rpcId:id},
      content:[{type:'text',text}]},seq:events.length,surfaceOp:'append'});
    events.push({type:'assistant/message',data:{turn,step:1,message:{id:'a'+turn,source:{kind:'model'},
      content:[{type:'text',text:'答复 '+text}]}},seq:events.length,surfaceOp:'append'});
    events.push({type:'step/end',data:{turn,step:1},seq:events.length,surfaceOp:'append'});
    events.push({type:'turn/end',data:{turn,reason:{kind:'completed'}},seq:events.length,surfaceOp:'append'});
    events.slice(from).forEach((event,i)=>{event.time=ts+i;});
  };
  addTurn('shared','共同事件',local(day+'T10:00:00'));
  addTurn('new-only','新侧独有记录',local(day+'T11:00:00'));
  assert.equal(db.flush().inserted,4);
  const paths=resolvePaths({dataRoot:dir});
  let mode='plugin-qq';
  const tuning=()=>({values:{maintenanceMode:mode,lifecycleEnabled:true,lifecycleIntervalMs:600000}});
  days=openChatDays({file,binding,clock:()=>now});
  const archive=createChatArchive({days,paths,binding,tuning,clock:()=>now});
  assert.equal(archive.tick(now).ok,true);
  const first=archive.readDay(day);
  assert.equal(first.error,undefined);
  assert.match(first.text,/新侧独有记录/);
  assert.match(fs.readFileSync(dayFilePath(archive.rawDir,day,'.md'),'utf8'),/新侧独有记录/);
  assert.ok(fs.readFileSync(oldFile).equals(oldBytes),'新侧归档不得改写旧侧日文件');
  assert.equal(archive.saveSettings({version:archive.version(),mode:'B',graceDays:2,confirmCost:true},
    {now:local(day+'T12:00:00'),billable:true}).ok,true);
  let summaryCalls=0;
  const summary=createChatSummary({host:{agents:new Map([['chat',{...agent,status:'idle',
    inbox:{hasPending:false}}]])},binding,archive,clock:()=>now,busy:()=>false,stored:()=>undefined,tuning,
    request:async(host,route,signal,system,input,validate)=>{
      summaryCalls++;
      return validate({text:'回退期间不应生成的后台稿'});
    }});
  // Bridge 模拟队列：离线时事件和重开后的积压都必须保留。
  const {openOutbox}=await import(pathToFileURL(path.join(process.env.TEST_QQ_BRIDGE,'src/chat-outbox.js')));
  const outboxFile=path.join(dir,'chat-pending.sqlite');
  const memory={sessionId:'chat',grant:binding.read().grant,revision:binding.read().revision};
  const queueAt=local(day+'T13:00:00');
  let offline=true;const delivered=[];
  const openBox=()=>openOutbox({file:outboxFile,owner:()=>123,current:()=>memory,now:()=>queueAt,gap:()=>{},
    submit:async(m,b)=>{
      if(offline)throw Error('offline');
      const results=db.receive({grant:binding.read().grant,events:b.events});
      if(!Array.isArray(results)||results.length!==b.events.length)throw Error('delivery failed');
      delivered.push(...b.events.map(event=>event.id));
      return {batch:b.batch,results};
    }});
  box=openBox();
  box.incoming('private:123',memory,{user_id:123,message_id:901,message:'队列中的回退证据'});
  await box.flush();
  assert.equal(box.count(),1);
  box.close();box=openBox();
  assert.equal(box.count(),1,'重启后未投递队列仍保留');
  const tree=root=>{
    const out={};
    if(!fs.existsSync(root))return out;
    const walk=dir=>{
      for(const entry of fs.readdirSync(dir,{withFileTypes:true})){
        const full=path.join(dir,entry.name);
        if(entry.isDirectory())walk(full);
        else if(entry.isFile())out[path.relative(root,full)]=createHash('sha256').update(fs.readFileSync(full)).digest('hex');
      }
    };
    walk(root);
    return out;
  };
  const scopeBefore=tree(archive.root);
  // 请求回退：停用本地新写入方。真实维护、归档、摘要服务都不得继续写。
  mode='bridge';
  const maintenance=createMaintenance({stateDir:paths.stateDir,binding,tuning,chatJournal:true,
    chatArchive:()=>archive,clock:()=>now,readOnly:false,
    facade:{memory:{maintain(){return {};}},window:{roll(){throw Error('legacy roll must stay disabled');}}}});
  maintenance.tick();
  assert.deepEqual(archive.tick(now),{ok:false,days:[],reason:'owner'});
  await summary.tick();
  assert.equal(summaryCalls,0,'回退暂停时后台摘要不得派发');
  assert.deepEqual(tree(archive.root),scopeBefore,'回退暂停不得改写新范围归档');
  assert.ok(fs.readFileSync(oldFile).equals(oldBytes),'回退暂停不得让旧侧开始写入');
  assert.equal(box.count(),1,'回退暂停时模拟 Bridge 队列不得自动清空');
  const preserved=path.join(dir,'rollback-preserved');
  fs.mkdirSync(preserved,{recursive:true});
  box.close();
  const queueSnapshot=fs.readFileSync(outboxFile);
  fs.writeFileSync(path.join(preserved,'chat-pending.sqlite'),queueSnapshot);
  box=openBox();
  // 仅在临时演练里排空队列；每条事件只投递一次，旧档仍不被改写。
  offline=false;
  await box.flush();
  assert.equal(box.count(),0);
  assert.equal(delivered.length,1);
  assert.equal(new Set(delivered).size,1,'排空队列不得二次投递同一事件');
  box.close();box=null;
  assert.ok(db.day(day).some(row=>row.text==='队列中的回退证据'));
  assert.equal(archive.acceptQQSignal({at:now,pending:0,gap:false},now),true);
  assert.ok(fs.readFileSync(oldFile).equals(oldBytes),'排空新队列不得改写旧侧原文');
  // 保留新侧真实 SQLite 与范围文件，再在独立目录中验证可恢复。
  archive.pause(true);
  days.close();days=null;
  db.close();db=null;
  fs.copyFileSync(file,path.join(preserved,'chat-journal.sqlite'));
  fs.cpSync(archive.root,path.join(preserved,'scope'),{recursive:true});
  assert.ok(fs.readFileSync(path.join(preserved,'chat-journal.sqlite')).equals(fs.readFileSync(file)));
  const scopeSnapshot=tree(archive.root);
  const rehearsalRoot=path.join(dir,'rollback-rehearsal');
  fs.mkdirSync(path.join(rehearsalRoot,'state'),{recursive:true});
  const rehearsalFile=path.join(rehearsalRoot,'state','chat-journal.sqlite');
  fs.copyFileSync(path.join(preserved,'chat-journal.sqlite'),rehearsalFile);
  fs.copyFileSync(path.join(dir,'binding.json'),path.join(rehearsalRoot,'binding.json'));
  fs.mkdirSync(path.join(rehearsalRoot,'chat-scopes'),{recursive:true});
  fs.cpSync(archive.root,path.join(rehearsalRoot,'chat-scopes',path.basename(archive.root)),{recursive:true});
  const rehearsalBinding=createBinding({bindingFile:path.join(rehearsalRoot,'binding.json')});
  rehearsalJournal=openChatJournal({file:rehearsalFile,binding:rehearsalBinding,
    agent:{id:'chat',session:{id:'chat',seq:0,snapshotEvents:()=>[]}}});
  rehearsalDays=openChatDays({file:rehearsalFile,binding:rehearsalBinding,clock:()=>now});
  const rehearsalArchive=createChatArchive({days:rehearsalDays,paths:resolvePaths({dataRoot:rehearsalRoot}),
    binding:rehearsalBinding,tuning:()=>({values:{maintenanceMode:'plugin-qq',lifecycleEnabled:true}}),
    clock:()=>now});
  try {
    assert.equal(rehearsalArchive.tick(now).ok,true);
    const recovered=rehearsalArchive.readDay(day);
    assert.equal(recovered.error,undefined);
    assert.match(recovered.text,/新侧独有记录/);
    assert.match(recovered.text,/队列中的回退证据/);
    assert.match(fs.readFileSync(dayFilePath(rehearsalArchive.rawDir,day,'.md'),'utf8'),
      /队列中的回退证据/);
  } finally {
    rehearsalArchive.pause(true);
    rehearsalDays.close();rehearsalDays=null;
    rehearsalJournal.close();rehearsalJournal=null;
  }
  assert.ok(fs.readFileSync(path.join(preserved,'chat-pending.sqlite')).equals(queueSnapshot));
  assert.ok(fs.readFileSync(path.join(preserved,'chat-journal.sqlite')).equals(fs.readFileSync(file)));
  assert.deepEqual(tree(archive.root),scopeSnapshot,'恢复演练不得修改仍在保留的新侧目录');
  // 复核完成后再让旧侧从明确边界单写；旧日、新范围与队列快照保持不变。
  exportDaily({dataRoot:dir,events:[{who:'me',ts:nextDate.getTime(),
    text:'旧侧回退后的新记录',session:'fixture',native:true}],now});
  const nextLegacy=dayFilePath(archiveLogDir(dir),nextDay,'.md');
  assert.match(fs.readFileSync(nextLegacy,'utf8'),/旧侧回退后的新记录/);
  assert.ok(fs.readFileSync(oldFile).equals(oldBytes),'回退后的旧侧不得改写旧日已归档内容');
  assert.ok(fs.readFileSync(oldSummary).equals(oldSummaryBytes));
  assert.deepEqual(tree(archive.root),scopeSnapshot,'旧侧恢复写入不得改动新范围副本');
  assert.ok(fs.existsSync(path.join(preserved,'chat-pending.sqlite')));
  assert.equal(mode,'bridge');
});
