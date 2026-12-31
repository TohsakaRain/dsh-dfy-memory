import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {zstdCompressSync} from 'node:zlib';
import {DatabaseSync} from 'node:sqlite';
import {createBinding} from '../lib/session-binding.js';
import {openChatJournal} from '../lib/chat-journal.js';
import {dayOf,extractEvents} from '../lib/chatlog.js';
import {resolvePaths} from '../lib/data-paths.js';
import {createMemoryFacade} from '../lib/memory-facade.js';
import {archiveLogDir,exportDaily} from '../lib/daily-archive.js';
import {dayFilePath,resolveDayFile} from '../lib/day-paths.js';
import {readWindowFile,summarizeDay} from '../lib/window.js';
import {read,save} from '../lib/checkpoint.js';
import {rehearsalSchedule} from '../scripts/a5-schedule.mjs';

for(const k of Object.keys(process.env))if(/^DFY_/i.test(k))delete process.env[k];
const at=new Date(2024,0,31,23,50).getTime(),date=dayOf(at),now=at+20*60000;
const input=id=>({id,platform:id,ts:at,direction:'in',precision:'local-ms',status:'received',text:'same',refs:[]});
const attempt=(id,status='unknown',platform=null)=>({...input(id),direction:'out',status,platform});

function fixture(t){
  const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'dfy-a5-'));
  const root=path.join(tmp,'sessions'),file=path.join(tmp,'journal.sqlite');
  const bindingFile=path.join(tmp,'binding.json'),binding=createBinding({bindingFile});
  const home=process.env.DSH_HOME;
  process.env.DSH_HOME=tmp;
  let journal,agent,log,events,turn;
  t.after(()=>{
    if(home===undefined)delete process.env.DSH_HOME;else process.env.DSH_HOME=home;
    journal?.close();
    fs.rmSync(tmp,{recursive:true,force:true});
  });
  function reopen(dbFile=file){
    journal=openChatJournal({file:dbFile,binding,agent,chatQQOwner:'123'});
    return journal;
  }
  function bind(id,ts){
    binding.change(id,binding.read().revision);
    fs.writeFileSync(bindingFile,JSON.stringify({...binding.read(),boundAt:ts}));
    const dir=path.join(root,'workspace',id);
    fs.mkdirSync(dir,{recursive:true});
    log=path.join(dir,'session.v4.jsonl.zstd');
    events=[];
    turn=0;
    agent={id,session:{id,get seq(){return events.length;},snapshotEvents:(a,b)=>events.slice(a,b)}};
  }
  bind('fixture-old',at-1000);
  function append(origin,text,ts=at,tools=[]){
    const b=binding.read(),requestId='req-'+(++turn);
    if(journal)assert.ok(journal.register({...b,sessionId:b.chatSessionId,origin,requestId}));
    const emit=(type,data)=>events.push({type,data,seq:events.length,time:ts,surfaceOp:'append'});
    emit('turn/start',{turn});
    emit('step/start',{turn,step:1});
    emit('user/message',{id:'user-'+turn,source:{kind:'user',rpcId:requestId},content:[{type:'text',text}]});
    for(const [callId,ids] of tools){
      emit('tool/call',{callId,name:'qq_send_message',arguments:JSON.stringify({messages:['same','unconfirmed']})});
      emit('tool/result',{callId,message:{toolCallId:callId,content:[{type:'text',
        text:JSON.stringify({ok:true,key:'private:123',sent:ids.length,messageIds:ids})}]}});
    }
    emit('assistant/message',{turn,step:1,message:{id:'reply-'+turn,source:{kind:'model'},
      content:[{type:'text',text:origin==='dsh-direct'?'answer':'background-only'}]}});
    emit('step/end',{turn,step:1});
    emit('turn/end',{turn,reason:{kind:'completed'}});
    fs.writeFileSync(log,zstdCompressSync(events.map(e=>JSON.stringify(e)).join('\n')));
  }
  return {tmp,root,file,binding,bind,append,reopen,get seq(){return events.length;},
    stop(){journal.close();journal=undefined;},
    preview:(previous,options={})=>journal.preview({root,date,now,previous,...options}),
    receive:(...events)=>journal.receive({grant:binding.read().grant,events})};
}

test('A5 compressed legacy extractors vs journal: direct, mixed, duplicate, background and late receipt',t=>{
  const f=fixture(t),db=f.reopen();
  f.append('dsh-direct','same');
  assert.throws(()=>f.preview(),/Incomplete/);
  db.flush();
  assert.equal(f.preview().report.dsh.matched,2);
  const snapshot='【本次消息快照】\n'+JSON.stringify({messages:[{isOwner:true,messageId:7,text:'short'}],
    recent:[{isOwner:true,messageId:7,text:'short'}]})+'\n以上消息';
  f.append('qq-wake',snapshot,at,[['call:1',['8','9']]]);
  f.append('background','private fixture');
  db.flush();
  const pending=attempt('b'),confirmed=attempt('b','sent','9');
  assert.deepEqual(f.receive(input('7'),input('7'),input('silent'),attempt('a','sent','8'),pending,attempt('c','failed')),
    ['inserted','duplicate','inserted','inserted','inserted','inserted']);
  const before=f.preview();
  assert.equal(before.report.dsh.blocked,true);
  assert.equal(before.report.dsh.accepted,2);
  assert.deepEqual(before.report.qq,{legacy:3,duplicates:1,matched:2,changedText:1,legacyOnly:1,
    currentOnly:1,accepted:3,unknown:1,failed:1,blocked:false});
  assert.equal(before.input.filter(r=>r.text==='same').length,4);
  assert.ok(before.input.every(r=>['same','answer'].includes(r.text)));
  assert.doesNotMatch(JSON.stringify(before.report),/same|private|call:1|short/);
  assert.equal(f.preview(undefined,{now:at}).checkpoint,null);
  assert.deepEqual(f.receive(confirmed,confirmed,pending),['updated','duplicate','duplicate']);
  const after=f.preview(before.checkpoint);
  assert.equal(after.summary,'pending-update');
  assert.equal(after.report.qq.matched,3);
  assert.equal(after.report.qq.unknown,0);
  assert.equal(after.input.length,6);
  assert.equal(f.preview(after.checkpoint).summary,'unchanged');
  assert.deepEqual(f.preview(undefined,{date:dayOf(now)}).input,[]);
  assert.equal(db.removeDay(date),7);
  assert.equal(f.preview(after.checkpoint).summary,'review-deletion');
  assert.deepEqual(f.receive(confirmed,input('7')),['deleted','deleted']);
  assert.deepEqual(f.preview().input,[]);
});

test('A5 same-day rotation retires old comparison, evidence and summary checkpoint',t=>{
  const f=fixture(t),old=f.reopen(),grant=f.binding.read().grant;
  f.append('dsh-direct','same');
  old.flush();
  const a=f.preview();
  f.bind('fixture-new',at+1000);
  assert.equal(f.preview(),null);
  f.stop();
  const next=f.reopen();
  f.append('dsh-direct','same',at+2000);
  next.flush();
  assert.equal(next.receive({grant,events:[input('7')]}),null);
  assert.throws(()=>f.preview(a.checkpoint),/scope mismatch/);
  const b=f.preview();
  assert.equal(b.input.length,2);
  assert.notEqual(a.input[0].id,b.input[0].id);
  const check=new DatabaseSync(f.file,{readOnly:true});
  try{assert.equal(check.prepare('SELECT COUNT(*) n FROM messages').get().n,4);}
  finally{check.close();}
});

test('A5 scheduled month boundary, retry, restart, late draft and single maintenance owner',t=>{
  t.mock.timers.enable({apis:['setInterval']});
  const f=fixture(t),journal=f.reopen();
  f.append('dsh-direct','same');
  journal.flush();
  let clock=at,fail=true,calls=0;
  const errors=[],runs=[];
  const values={maintenanceMode:'plugin-dsh',lifecycleEnabled:true,lifecycleIntervalMs:60000};
  const boot=()=>rehearsalSchedule({dir:f.tmp,binding:f.binding,clock:()=>clock,
    tuning:()=>({values}),trace:(_,row)=>{if(row.result==='error')errors.push(row.route);},
    observe:status=>runs.push(status),draft:{preview:f.preview,model:rows=>{
      calls++;
      if(fail)throw Error('fixture interrupted');
      return 'draft '+rows.map(r=>r.text).join(' / ');
    }}});
  const next=ms=>{clock+=ms;t.mock.timers.tick(30000);};
  const primary=boot(),file=path.join(primary.stateDir,date+'.json');
  const stop=primary.start();
  next(30000);
  assert.equal(calls,0);
  assert.ok(!fs.existsSync(file));
  next(now-clock);
  assert.deepEqual(errors,['maintain']);
  assert.ok(!fs.existsSync(file));
  fail=false;
  next(30000);
  assert.equal(calls,1);
  next(30000);
  const first=read(file);
  const draftDir=cp=>path.join(primary.stateDir,'drafts',cp.fingerprint);
  const old=dayFilePath(draftDir(first),date,'.s.md');
  const bytes=fs.readFileSync(old);
  assert.equal(readWindowFile(draftDir(first),date,'summary').text.trim(),'draft same / answer');
  stop();
  // Recreate the state after draft commit but before checkpoint replacement.
  fs.unlinkSync(file);
  const stopA=boot().start(),stopB=boot().start();
  t.after(()=>{stopA();stopB();});
  next(60000);
  assert.deepEqual(read(file),first);
  assert.equal(calls,2);
  assert.equal(runs.length,3);
  const late={...input('31'),text:'late'};
  assert.deepEqual(f.receive(late),['inserted']);
  values.maintenanceMode='bridge';
  next(60000);
  assert.deepEqual(read(file),first);
  values.maintenanceMode='plugin-qq';
  next(60000);
  const second=read(file);
  assert.notEqual(second.fingerprint,first.fingerprint);
  assert.equal(readWindowFile(draftDir(second),date,'summary').text.trim(),'draft same / answer / late');
  assert.deepEqual(f.receive(late),['duplicate']);
  next(60000);
  assert.equal(calls,3);
  assert.equal(runs.length,5);
  assert.deepEqual(fs.readFileSync(old),bytes);
  assert.equal(read(path.join(primary.stateDir,'maintenance.json')).day,undefined);
  assert.deepEqual(f.receive({...input('32'),ts:now,text:'next day'}),['inserted']);
  next(60000);
  assert.equal(calls,3);
  next(86400000);
  const other=read(path.join(primary.stateDir,dayOf(now)+'.json'));
  assert.equal(readWindowFile(draftDir(other),dayOf(now),'summary').text.trim(),'draft next day');
  assert.equal(calls,4);
  journal.removeDay(dayOf(now));
  next(60000);
  assert.deepEqual(runs.at(-1).deleted,[dayOf(now)]);
  assert.equal(calls,4);
  assert.deepEqual(read(path.join(primary.stateDir,dayOf(now)+'.json')),other);
  f.binding.change('replacement',1);
  next(60000);
  assert.equal(runs.length,8);
  assert.deepEqual(read(file),second);
});

test('A5 late original requests one replacement draft, preserves the previous summary and ignores replay',t=>{
  const f=fixture(t),db=f.reopen();
  f.append('dsh-direct','same');
  db.flush();
  const first=f.preview();
  assert.equal(first.summary,'initial');
  const ctxDir=path.join(f.tmp,'context'),draft=path.join(f.tmp,'draft');
  const checkpoint=path.join(f.tmp,'summary.json'),pending=path.join(f.tmp,'pending.json');
  summarizeDay({ctxDir,day:date,text:'fixture handwritten summary'});
  const old=dayFilePath(ctxDir,date,'.s.md'),copy=path.join(f.tmp,'original.md');
  fs.copyFileSync(old,copy,fs.constants.COPYFILE_EXCL);
  save(checkpoint,first.checkpoint);
  const late={...input('after-midnight'),ts:at+1000,text:'late original'};
  assert.deepEqual(f.receive(late,late),['inserted','duplicate']);
  const update=f.preview(read(checkpoint));
  assert.equal(update.summary,'pending-update');
  save(pending,update.checkpoint);
  f.stop();
  f.reopen();
  const resumed=f.preview(read(checkpoint));
  assert.equal(resumed.summary,'pending-update');
  assert.deepEqual(read(pending),resumed.checkpoint);
  const model=rows=>'fixture draft '+rows.map(r=>r.text).join(' / ');
  summarizeDay({ctxDir:draft,day:date,text:model(resumed.input)});
  assert.equal(readWindowFile(draft,date,'summary').text.trim(),'fixture draft same / answer / late original');
  assert.deepEqual(fs.readFileSync(old),fs.readFileSync(copy));
  // Only the disposable preview acknowledges the draft. No automatic overwrite.
  save(checkpoint,resumed.checkpoint);
  assert.deepEqual(f.receive(late),['duplicate']);
  assert.equal(f.preview(read(checkpoint)).summary,'unchanged');
  assert.equal(f.preview(undefined,{date:dayOf(now)}).input.length,0);
  const recovery=path.join(f.tmp,'recovered');
  fs.mkdirSync(recovery);
  fs.copyFileSync(copy,path.join(recovery,date+'.s.md'));
  assert.equal(readWindowFile(recovery,date,'summary').text.trim(),'fixture handwritten summary');
});

test('A5 isolated rollback restores legacy history and maintenance while retaining post-cut journal and cursor',t=>{
  const f=fixture(t),binding=f.binding;
  const dataRoot=path.join(f.tmp,'legacy'),paths=resolvePaths({dataRoot});
  const base=path.join(f.tmp,'backup'),restore=path.join(f.tmp,'restored');
  const state=path.join(paths.stateDir,'maintenance.json');
  fs.mkdirSync(paths.stateDir,{recursive:true});
  save(state,{version:1,day:'2024-01-30',mode:'plugin-dsh',at:at-86400000});
  const logs=archiveLogDir(dataRoot),historical='2024-01-29';
  exportDaily({dataRoot,now,events:[{ts:at-172800000,who:'me',text:'history',session:'former',native:true}]});
  const flat=path.join(logs,historical+'.md');
  fs.renameSync(dayFilePath(logs,historical),flat);
  const legacy=createMemoryFacade(paths,{binding});
  legacy.window.summarize(date,'protected');
  const summary=dayFilePath(legacy.window.dir,date,'.s.md');
  const snapshot=[state,flat,summary].map(file=>[path.relative(dataRoot,file),fs.readFileSync(file)]);
  fs.cpSync(dataRoot,base,{recursive:true,errorOnExist:true,force:false});
  const scheduled={mode:'plugin-dsh',now,grant:binding.read().grant};
  const capture=createMemoryFacade(paths,{binding,chatJournal:true});
  assert.throws(()=>capture.window.roll(undefined,scheduled),/disabled/);
  const db=f.reopen();
  f.append('dsh-direct','post-cut');
  const {pos}=db.flush();
  assert.deepEqual(f.receive(input('silent')),['inserted']);
  const before=f.preview();
  assert.equal(before.input.length,3);
  assert.equal(before.report.qq.currentOnly,1);
  for(const [name,bytes] of snapshot)assert.deepEqual(fs.readFileSync(path.join(dataRoot,name)),bytes);
  f.stop();
  const frozen=path.join(f.tmp,'retained.sqlite');
  fs.copyFileSync(f.file,frozen,fs.constants.COPYFILE_EXCL);
  const check=new DatabaseSync(frozen,{readOnly:true});
  try{
    assert.equal(check.prepare('PRAGMA integrity_check').get().integrity_check,'ok');
    assert.equal(check.prepare('SELECT pos FROM progress').get().pos,pos);
    assert.equal(check.prepare('SELECT COUNT(*) n FROM qq').get().n,1);
  }finally{check.close();}
  fs.cpSync(base,restore,{recursive:true,errorOnExist:true,force:false});
  for(const [name,bytes] of snapshot)assert.deepEqual(fs.readFileSync(path.join(restore,name)),bytes);
  const restored=createMemoryFacade(resolvePaths({dataRoot:restore}),{binding});
  assert.equal(restored.window.get(date).text.trim(),'protected');
  const restoredLogs=archiveLogDir(restore);
  assert.equal(resolveDayFile(restoredLogs,historical),path.join(restoredLogs,historical+'.md'));
  // A new binding after rollback fences off the retained interval.
  f.bind('fixture-resumed',at+5000);
  const dir=path.join(f.root,'workspace','fixture-resumed');
  const rows=['before fence','after fence'].map((text,i)=>({type:'user/message',time:at+4000+2000*i,
    data:{id:'resume-'+i,source:{kind:'user'},content:[{type:'text',text}]}}));
  fs.writeFileSync(path.join(dir,'session.v4.jsonl.zstd'),zstdCompressSync(rows.map(e=>JSON.stringify(e)).join('\n')));
  assert.throws(()=>restored.window.roll(undefined,scheduled),/Binding changed/);
  const result=restored.window.roll(undefined,{...scheduled,grant:binding.read().grant});
  assert.equal(result.events,1);
  const raw=fs.readFileSync(dayFilePath(restoredLogs,date),'utf8');
  assert.match(raw,/after fence/);
  assert.doesNotMatch(raw,/before fence|post-cut/);
  assert.equal(restored.window.get(date).text.trim(),'protected');
  assert.deepEqual(fs.readFileSync(resolveDayFile(restoredLogs,historical)),fs.readFileSync(flat));
  assert.deepEqual(fs.readFileSync(f.file),fs.readFileSync(frozen));
});

test('A5 fails closed on missing or broken compressed input and does not fall back to another session',t=>{
  const f=fixture(t),db=f.reopen();
  f.append('dsh-direct','same');
  db.flush();
  const file=path.join(f.root,'workspace','fixture-old','session.v4.jsonl.zstd');
  const other=path.join(f.root,'workspace','other');
  fs.mkdirSync(other);
  fs.renameSync(file,path.join(other,'session.v4.jsonl.zstd'));
  assert.throws(()=>f.preview(),/unique session/);
  fs.writeFileSync(file,zstdCompressSync('not-json'));
  assert.throws(()=>f.preview(),/Incomplete/);
  fs.writeFileSync(file,zstdCompressSync('{"seq":0}'));
  assert.throws(()=>f.preview(),/Incomplete comparison range/);
  assert.throws(()=>f.preview(undefined,{date:'2024-02-31'}),/Invalid/);
  assert.equal(db.day(date).length,2);
});

test('A5 same-grant rollback drains offline QQ first and fences same-ms direct replay by committed sequence',
  {skip:!process.env.TEST_QQ_BRIDGE},async t=>{
  const {openOutbox}=await import(pathToFileURL(path.join(process.env.TEST_QQ_BRIDGE,'src/chat-outbox.js')));
  const f=fixture(t),db=f.reopen(),b=f.binding.read();
  const memory={sessionId:b.chatSessionId,revision:b.revision,grant:b.grant};
  f.append('dsh-direct','same');
  const {pos}=db.flush();
  let offline=true;
  const gaps=[];
  const open=()=>openOutbox({file:path.join(f.tmp,'pending.sqlite'),owner:()=>123,
    current:()=>memory,gap:reason=>gaps.push(reason),now:()=>at,submit:async(m,batch)=>{
      if(offline)throw Error('fixture offline');
      return {batch:batch.batch,results:db.receive({grant:m.grant,events:batch.events})};
    }});
  let queue=open();
  try{
    const incoming={user_id:123,message_id:17,time:at/1000,message:[{type:'text',data:{text:'same'}}]};
    queue.incoming('private:123',memory,incoming);
    queue.incoming('private:123',memory,incoming);
    await queue.flush();
    assert.equal(queue.count(),2);
    queue.close();
    offline=false;
    queue=open();
    await queue.flush();
    assert.equal(queue.count(),0);
    assert.deepEqual(gaps,['unavailable']);
  }finally{queue.close();}
  assert.deepEqual(f.preview().input.map(r=>r.source),['dsh','dsh','qq']);
  f.stop();
  const frozen=fs.readFileSync(f.file);
  f.append('dsh-direct','same');
  assert.deepEqual(f.binding.read(),b);
  const all=extractEvents({...b,root:f.root,nativeChat:true,strict:true,
    comparison:{end:f.seq,date,duplicates:0}});
  assert.equal(all.length,4);
  const tail=all.filter(e=>e.seq>=pos);
  assert.deepEqual(tail.map(e=>e.text),['same','answer']);
  assert.ok(all.every(e=>e.ts===at));
  const dataRoot=path.join(f.tmp,'legacy-resume');
  const restored=createMemoryFacade(resolvePaths({dataRoot}),{binding:f.binding});
  assert.equal(restored.window.roll(tail).events,2);
  const archive=dayFilePath(archiveLogDir(dataRoot),date);
  const raw=fs.readFileSync(archive,'utf8');
  assert.equal(raw.match(/\*\* You/g)?.length,1);
  restored.window.roll(tail);
  assert.equal(fs.readFileSync(archive,'utf8'),raw);
  assert.deepEqual(fs.readFileSync(f.file),frozen);
});

test('A5 legacy native misattributes background and a direct quote cannot establish QQ provenance',t=>{
  const f=fixture(t),db=f.reopen();
  f.append('dsh-direct','same');
  f.append('background','same');
  db.flush();
  const native=f.preview();
  assert.equal(native.report.dsh.matched,2);
  assert.equal(native.report.dsh.legacyOnly,2);
  assert.deepEqual(native.input.map(r=>r.text),['same','answer']);
  f.append('dsh-direct','【本次消息快照】\n{"messages":[{"isOwner":true,"messageId":7,"text":"same"}]}\n以上消息');
  db.flush();
  f.receive(input('7'));
  const mixed=f.preview();
  assert.equal(mixed.report.qq.matched,0);
  assert.equal(mixed.report.qq.legacyOnly,1);
  assert.equal(mixed.report.qq.currentOnly,1);
  assert.equal(mixed.input.length,5);
});
