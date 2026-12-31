import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import {spawnSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';
import {createBinding} from '../lib/session-binding.js';
import {openChatJournal} from '../lib/chat-journal.js';
import {listenChat} from '../lib/chat-listener.js';
import {handleApi} from '../lib/webapi.mjs';
import {dayOf} from '../lib/chatlog.js';

for(const k of Object.keys(process.env))if(/^DFY_/i.test(k))delete process.env[k];

// Only the disposable child exits abruptly. Neither run has a QQ transport.
async function crashProbe(dir,phase){
  const {pathToFileURL}=await import('node:url');
  const path=await import('node:path');
  const http=await import('node:http');
  const {default:assert}=await import('node:assert/strict');
  const {createBinding}=await import('./lib/session-binding.js');
  const {openChatJournal}=await import('./lib/chat-journal.js');
  const {handleApi}=await import('./lib/webapi.mjs');
  const paired=file=>import(pathToFileURL(path.join(process.env.TEST_QQ_BRIDGE,file)));
  const {openOutbox}=await paired('src/chat-outbox.js');
  const {createMemoryLink}=await paired('bridge-plugins/_host/memory-link.mjs');
  const binding=createBinding({bindingFile:path.join(dir,'binding.json')});
  const current=()=>{
    const {chatSessionId:sessionId,revision,grant}=binding.read();
    return {sessionId,revision,grant};
  };
  const db=openChatJournal({binding,file:path.join(dir,'journal.sqlite'),evidenceOnly:true});
  const hub={binding,chatQQOwner:'123',chatQQ:db.receive};
  const server=http.createServer((req,res)=>{
    if(phase==='crash')res.end=raw=>{
      const ack=JSON.parse(raw);
      if(ack.ok && ack.results.length===64 && ack.results.every(x=>x==='inserted'))process.exit(73);
      process.exit(74);
    };
    return handleApi(req,res,new URL(req.url,'http://127.0.0.1'),{},{},hub);
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const getBase=()=>'http://127.0.0.1:'+server.address().port;
  const link=createMemoryLink({getBase,current,transport:fetch});
  const queue=openOutbox({file:path.join(dir,'pending.sqlite'),owner:()=>123,current,
    submit:link.submitChat,gap:reason=>assert.fail(reason)});
  if(phase==='crash'){
    for(let i=1;i<=65;i++)queue.incoming('private:123',current(),{user_id:123,message_id:i,message:'fixture'});
  }
  assert.equal(queue.count(),65);
  await queue.flush();
  assert.equal(queue.count(),1);
  await queue.flush();
  assert.equal(queue.count(),0);
  queue.close();
  db.close();
  server.close();
}

test('A2 process exits after QQ commit before HTTP acknowledgement, resumes without duplicates',
  {skip:!process.env.TEST_QQ_BRIDGE},t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'a2-qq-restart-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  createBinding({bindingFile:path.join(dir,'binding.json')}).change('fixture',0);
  for(const [phase,code,count,left] of [['crash',73,64,65],['resume',0,65,0]]){
    const child=spawnSync(process.execPath,['--input-type=module','-e',
      'await ('+crashProbe.toString()+')(...process.argv.slice(1))',dir,phase],
      {timeout:20000,windowsHide:true,encoding:'utf8'});
    assert.equal(child.status,code,child.stderr);
    for(const [file,table,n] of [['journal','qq',count],['pending','pending',left]]){
      const db=new DatabaseSync(path.join(dir,file+'.sqlite'),{readOnly:true});
      try {
        assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check,'ok');
        assert.equal(db.prepare('SELECT count(*) n FROM '+table).get().n,n);
      } finally {db.close();}
    }
  }
});

test('QQ and direct share a journal, platform outcomes survive lost ack and mixed replay',
  {skip:!process.env.TEST_QQ_BRIDGE},async t=>{
  const {bridgeHarness}=await import(pathToFileURL(path.join(process.env.TEST_QQ_BRIDGE,'scripts/audit-bridge-harness.mjs')));
  let sends=0;
  const h=await bridgeHarness({config:{plugins:{'memory-link':{enabled:true,chatJournal:true}}},
    globals:{fetch:async()=>{
      const i=++sends;
      if(i===3)throw Error('lost');
      return {ok:true,json:async()=>i===2?{status:'failed',retcode:1}:
        {status:'ok',retcode:0,data:{message_id:i}}};
    }}});
  let listener,db,server;
  t.after(()=>{
    server?.close();
    listener?.stop();
    db?.close();
    return h.close();
  });
  h.setMode('reserved2');
  const key='private:123',id=await h.ensureSession(key);
  h.getSocialV2State(key);
  h.socialV2.paused=true;
  const binding=createBinding({bindingFile:path.join(h.temp,'state/dfy-private/binding.json')});
  binding.change(id,0);
  const {grant,boundAt:time}=binding.read(),date=dayOf(time);
  const file=path.join(h.temp,'journal.sqlite'),events=[];
  const session={id,get seq(){return events.length;},snapshotEvents:(a,b)=>events.slice(a,b)};
  const agent={id,session},host={agents:new Map(),on(){}};
  listener=listenChat({host,binding,file,chatQQOwner:'123'});
  const hub={binding,panelAdmission:()=> 'accepted',chatQQOwner:'123',chatQQ:listener.receive,chatOrigin:listener.register};
  server=http.createServer((req,res)=>handleApi(req,res,new URL(req.url,'http://127.0.0.1'),{},{},hub));
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  const base='http://127.0.0.1:'+server.address().port;
  h.api.resolveBase=()=>base;
  let outage=true,drop=true,lost=false;
  h.api.doFetch=async(url,init)=>{
    if(outage)throw Error('offline');
    const response=await fetch(url,init);
    if(drop && url.endsWith('/chat-qq')){
      const ack=await response.json();
      lost=ack.ok===true;
      throw Error('lost ack');
    }
    return response;
  };
  const msg={user_id:123,message_id:-22,message:[{type:'text',data:{text:'same'}}]};
  await h.handleIncoming('private',123,msg,h.cfg);
  await h.handleIncoming('private',123,msg,h.cfg);
  assert.equal(h.calls.prompts.length,0);
  h.socialV2.paused=false;
  await assert.rejects(h.sendMessagesV2(key,['same','no','maybe','yes & [fixture]'],[],-22),error=>{
    h.recordSentMessagesV2(key,error.sent);
    return true;
  });
  assert.equal(sends,4);
  assert.equal(h.chatOutbox.count(),6);
  outage=false;
  const drain=async()=>{
    for(let i=0;i<60 && h.chatOutbox.count();i++){
      await h.chatOutbox.flush();
      await new Promise(r=>setTimeout(r,5));
      if(drop && lost)break;
    }
  };
  await drain();
  assert.ok(lost);
  assert.ok(h.chatOutbox.count());
  db=openChatJournal({file,binding,agent});
  assert.equal(db.day(date).length,5);
  drop=false;
  await drain();
  assert.equal(h.chatOutbox.count(),0);
  assert.equal(sends,4);
  host.agents.set(id,agent);
  h.setBridgePlugins({injectLines:()=>[],dispatch:async()=>[]});
  await h.sendWakePromptV2(key,'admin');
  assert.equal(h.calls.prompts.length,1);
  const wakeId=h.calls.prompts[0].requestId;
  const check=new DatabaseSync(file,{readOnly:true});
  try {
    const digest=createHash('sha256').update(JSON.stringify(wakeId)).digest('hex');
    assert.equal(check.prepare('SELECT origin FROM requests WHERE id=?').get(digest)?.origin,'qq-wake');
  } finally {check.close();}
  const emit=(type,data)=>events.push({seq:events.length,time,type,data,surfaceOp:'append'});
  for(const [turn,origin] of [[1,'dsh-direct'],[2,'qq-wake'],[3,'background']]){
    const requestId=turn===2?wakeId:randomUUID();
    if(origin==='dsh-direct')listener.register({grant,sessionId:id,revision:1,origin,requestId});
    else if(turn===3)await h.memoryLink.registerPrompt({grant,sessionId:id,revision:1},requestId,origin);
    emit('turn/start',{turn});
    emit('step/start',{turn,step:1});
    const content=origin==='qq-wake'?h.calls.prompts[0].content:[{type:'text',text:'same'}];
    emit('user/message',{id:'u'+turn,source:{kind:'user',rpcId:requestId},content});
    emit('assistant/message',{turn,step:1,message:{id:'a'+turn,source:{kind:'model'},content:[{type:'text',text:'answer'}]}});
    emit('step/end',{turn,step:1});
    emit('turn/end',{turn,reason:{kind:'completed'}});
  }
  db.flush();
  const rows=db.day(date);
  const audit=listener.reconcile(date);
  assert.deepEqual(audit.rows,rows);
  assert.deepEqual(audit.links.map(l=>l.status).sort(),['received','sent','sent']);
  assert.deepEqual(audit.gaps,[]);
  assert.deepEqual(audit.rows.filter(r=>r.text==='same').map(r=>r.source).sort(),['dsh','qq','qq']);
  assert.deepEqual(rows.filter(r=>r.source==='dsh').map(r=>r.text),['same','answer']);
  assert.deepEqual(rows.filter(r=>r.source==='qq').map(r=>r.status).sort(),['failed','received','sent','sent','unknown']);
  const outgoing=rows.filter(r=>r.source==='qq' && r.direction==='out');
  assert.deepEqual(outgoing.find(r=>r.text==='same').refs,
    ['reply:'+createHash('sha256').update(JSON.stringify({id:'-22'})).digest('hex')]);
  assert.ok(outgoing.some(r=>r.text==='yes & [fixture]' && r.status==='sent'));
  assert.ok(outgoing.filter(r=>r.text!=='same').every(r=>r.refs.length===0));
  for(const retcode of [0,1]){
    h.bot.sendPrivateMessage=async()=>{
      throw Object.assign(Error('fixture'),{response:{status:'failed',retcode}});
    };
    await h.sendToQQ(key,'sdk-'+retcode,{ai:true});
  }
  await drain();
  const sdk=db.day(date).filter(r=>r.text.startsWith('sdk-'));
  assert.deepEqual(sdk.map(r=>[r.text,r.status]),[['sdk-0','unknown'],['sdk-1','failed']]);
  const payload={version:1,batch:randomUUID(),peer:createHash('sha256').update(key).digest('hex'),events:[{}]};
  const post=(body,headers={})=>fetch(base+'/api/dfy-memory/chat-qq',{method:'POST',headers:{
    'content-type':'application/json','x-dfy-session':id,'x-dfy-revision':'1','x-dfy-grant':grant,...headers},
    body:JSON.stringify(body)}).then(r=>r.status);
  assert.equal(await post(payload,{'x-dfy-grant':'wrong'}),403);
  assert.equal(await post({...payload,peer:'wrong'}),403);
  assert.equal(await post(payload,{'x-dfy-panel':'settings'}),403);
  assert.equal(await post({...payload,events:Array(65).fill({})}),400);
  hub.readOnly=true;
  assert.equal(await post(payload),403);
  hub.readOnly=false;
  binding.change('other',1);
  binding.change(id,2);
  assert.equal(await post(payload),403);
  assert.equal(db.day(date),null);
});

test('A3 media references and terminal receipts remain scoped across a live rebind',
  {skip:!process.env.TEST_QQ_BRIDGE,timeout:30000},async t=>{
  const {verifyMedia}=await import('../scripts/verify-a3-media.mjs');
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'fixture-media-'));
  const config={bindingFile:path.join(root,'binding.json')},journal=path.join(root,'journal.sqlite');
  const binding=createBinding(config);
  binding.change('fixture-old',0);
  const listener=listenChat({host:{agents:new Map(),on(){}},binding,file:journal});
  const hub={binding,chatQQOwner:'123',chatQQ:listener.receive};
  const server=http.createServer((req,res)=>handleApi(req,res,new URL(req.url,'http://127.0.0.1'),{},{},hub));
  t.after(()=>{
    server.close();
    listener.stop();
    fs.rmSync(root,{recursive:true,force:true});
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const base='http://127.0.0.1:'+server.address().port;
  await verifyMedia({bridge:process.env.TEST_QQ_BRIDGE,config,journal,
    host:{resolveBase:()=>base,doFetch:fetch},rebind:()=>binding.change('fixture-new',1)});
});

test('QQ late confirmation, platform collision, rollback, day deletion and offline restore',t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'fixture-qq-'));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  const bindingFile=path.join(root,'binding.json'),file=path.join(root,'journal.sqlite');
  const binding=createBinding({bindingFile});
  binding.change('chat',0);
  const scope=binding.read();
  const ts=new Date(scope.boundAt-86400000).setHours(12,0,0,0);
  fs.writeFileSync(bindingFile,JSON.stringify({...JSON.parse(fs.readFileSync(bindingFile)),boundAt:ts}));
  const agent={id:'chat',session:{id:'chat',seq:0}};
  const grant=scope.grant,date=dayOf(ts);
  let db=openChatJournal({file,binding,agent});
  const receive=(...events)=>db.receive({grant,events});
  const item={id:randomUUID(),direction:'out',status:'unknown',text:'fixture',refs:[],ts,precision:'local-ms'};
  const sent={...item,status:'sent',platform:'-98'};
  const other={...item,id:randomUUID(),ts:Date.now()};
  const attachment={direction:'in',status:'received',platform:'-15',id:'-15',precision:'platform-s',
    ts:ts+1000,text:'',refs:['image:'+'a'.repeat(64)]};
  const sql=new DatabaseSync(file);
  sql.exec("CREATE TRIGGER fault BEFORE INSERT ON qq WHEN (SELECT count(*) FROM qq)>0 BEGIN SELECT raise(ABORT,'fault'); END");
  assert.throws(()=>receive(item,other),/fault/);
  assert.equal(db.day(date).length,0);
  sql.exec('DROP TRIGGER fault');
  sql.close();
  assert.deepEqual(receive(item,sent,item,sent,{...sent,id:randomUUID()},{...sent,text:'other'},{}),
    ['inserted','updated','duplicate','duplicate','conflict','conflict','missing']);
  assert.equal(db.day(date)[0].status,'sent');
  assert.deepEqual(receive(attachment,{...item,ts:ts-1},{...sent,platform:null},
    {...item,direction:'background'}),['inserted','invalid','invalid','invalid']);
  assert.deepEqual(db.day(date)[1].refs,attachment.refs);
  assert.deepEqual(receive(other),['inserted']);
  assert.equal(db.removeDay(date),2);
  db.close();
  const copy=path.join(root,'copy.sqlite');
  fs.copyFileSync(file,copy);
  db=openChatJournal({file:copy,binding,agent});
  assert.deepEqual(receive(sent,{...item,id:randomUUID()},other,attachment),['deleted','deleted','duplicate','deleted']);
  assert.equal(db.day(date).length,0);
  assert.equal(db.day(dayOf(other.ts)).length,1);
  db.close();
});
