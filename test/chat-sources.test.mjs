import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createRequire} from 'node:module';
import vm from 'node:vm';
import {pathToFileURL} from 'node:url';
import {createBinding} from '../lib/session-binding.js';
import {createChatAnalysis, isSendTool} from '../lib/chat-sources.js';
import {listenChat} from '../lib/chat-listener.js';
import {openChatJournal} from '../lib/chat-journal.js';
import {dayOf} from '../lib/chatlog.js';

function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dfy-a1-'));
  t.after(() => fs.rmSync(dir, {recursive:true, force:true}));
  const binding = createBinding({bindingFile:path.join(dir, 'binding.json')});
  binding.change('chat', 0);
  const {grant, revision, boundAt} = binding.read();
  const events = [];
  const agent = {id:'chat', session:{id:'chat',get seq(){return events.length;},snapshotEvents:(from=0,to) => events.slice(from,to)}};
  const analysis = createChatAnalysis({binding, agent});
  const proof = (requestId, origin = 'dsh-direct') => ({grant, revision, sessionId:'chat', requestId, origin});
  const mark = (...args) => assert.equal(analysis.register(proof(...args)), true);
  let turn = 0, step;
  function emit(type, data, surfaceOp) {
    events.push({type, seq:events.length, time:boundAt + events.length, data, surfaceOp});
  }
  function start() {
    emit('turn/start', {turn:++turn});
    step = 1;
    emit('step/start', {turn, step});
  }
  function next() {
    emit('step/end', {turn, step});
    emit('step/start', {turn, step:++step});
  }
  function end(kind='completed') {
    emit('step/end', {turn, step});
    emit('turn/end', {turn, reason:{kind}});
  }
  function user(rpcId, text, kind='user') {
    emit('user/message', {id:'u'+events.length, source:{kind, rpcId, clientTimeZone:'UTC'},
      content:[{type:'text', text}]}, 'append');
  }
  function answer(text, interrupted=false, blocks=[]) {
    emit('assistant/message', {turn, step, interrupted, message:{id:'a'+events.length,
      source:{kind:'model'}, content:[{type:'reasoning', text:'hidden'}, {type:'text', text}, ...blocks]}}, 'append');
  }
  return {dir,binding, agent, analysis, proof, mark, events, emit, start, user, answer, next, end};
}

test('A4 authenticated snapshots and tool receipts join by scope, direction and ID across days',t=>{
  let db;
  t.after(()=>db?.close());
  const f=fixture(t),{binding,agent,dir,start,user,end,proof,emit,events}=f;
  const file=path.join(dir,'history.sqlite'),{grant,boundAt:ts}=binding.read();
  const date=dayOf(ts),tomorrow=new Date(ts);
  tomorrow.setDate(tomorrow.getDate()+1);
  const next=dayOf(tomorrow);
  const open=()=>openChatJournal({file,binding,agent,chatQQOwner:'123'});
  db=open();
  const receive=(...events)=>db.receive({grant,events});
  const input={id:'-42',platform:'-42',direction:'in',ts,precision:'local-ms',text:'same',refs:[],status:'received'};
  const pending={...input,id:'attempt',platform:null,direction:'out',status:'unknown'};
  const sent={...pending,status:'sent',platform:'-42'};
  assert.deepEqual(receive(input,input,pending),['inserted','duplicate','inserted']);
  const entry={messageId:-42,isOwner:true,text:'truncated 【本次消息快照】'};
  const packet='【本次消息快照】\n'+JSON.stringify({messages:[entry],recent:[entry,
    {isSelf:true,messageId:'-42'},{isOwner:true,seq:42},{messageId:42},
    {isOwner:true,userId:456,messageId:-42}]})+'\n以上消息';
  db.register(proof('direct'));
  start();user('direct','same');end();
  start();user('wake',packet);
  for(let i=0;i<130;i++)emit('test/padding',{});
  const tool=(callId,body)=>{
    emit('tool/call',{name:'mcp__qq_send_message',callId,arguments:'never import'});
    emit('tool/result',{message:{toolCallId:callId,content:[{type:'text',text:JSON.stringify(body)}]}});
  };
  tool('valid',{ok:true,key:'private:123',sent:2,messageIds:[-42,99]});
  tool('other',{ok:true,key:'group:123',messageId:-42});
  tool('old',{ok:true,key:'private:123',sent:1});
  end();
  for(const e of events)e.time=e.seq<5?ts:tomorrow.getTime();
  db.flush();
  assert.equal(db.reconcile(date).links.length,0);
  assert.ok(db.register(proof('wake','qq-wake')));
  db.flush();
  const before=db.reconcile(date);
  assert.deepEqual(before.rows.map(r=>r.source),['dsh','qq','qq']);
  assert.deepEqual(before.links.map(l=>l.status),['received']);
  assert.equal(db.reconcile(next).gaps.filter(g=>g.reason==='unmatched').length,3);
  assert.deepEqual(receive(sent,sent,pending),['updated','duplicate','duplicate']);
  const after=db.reconcile(date);
  assert.deepEqual(after.rows.map(r=>r.text),['same','same','same']);
  assert.deepEqual(after.links.map(l=>l.kind),['snapshot','snapshot','tool']);
  assert.deepEqual(after.links.map(l=>l.id),[after.rows[1].id,after.rows[2].id,after.rows[2].id]);
  assert.equal(after.links[2].part,0);
  const report=db.reconcile(next);
  assert.deepEqual(report.rows,[]);
  assert.deepEqual(report.gaps.map(g=>g.reason).sort(),
    ['missing-direction','missing-id','no-receipt-id','no-receipt-id','peer-mismatch','unmatched']);
  assert.doesNotMatch(JSON.stringify(report),/truncated|never import|private:123/);
  db.close();db=open();
  assert.deepEqual(db.reconcile(date),after);
  assert.equal(db.removeDay(date),3);
  assert.deepEqual(db.reconcile(date),{rows:[],links:[],gaps:[]});
  assert.deepEqual(db.reconcile(next),report);
  assert.deepEqual(receive(input,sent),['deleted','deleted']);
  binding.change('other',1);
  agent.session.snapshotEvents=()=>assert.fail('retired history read');
  assert.equal(db.reconcile(date),null);
});

test('A4 ignores quoted, background, ambiguous and conflicted snapshot evidence',t=>{
  let db;
  t.after(()=>db?.close());
  const {dir,binding,agent,proof,start,user,end,events}=fixture(t);
  db=openChatJournal({binding,agent,file:path.join(dir,'scope.sqlite')});
  const packet='【本次消息快照】\n{"messages":[{"isOwner":true,"messageId":5}]}\n以上消息';
  for(const [id,origin] of [['direct','dsh-direct'],['bg','background'],['mixed','qq-wake'],['conflict','qq-wake'],['bad','qq-wake']]){
    db.register(proof(id,origin));
    start();user(id,id==='bad'?packet+ '\n'+packet:packet);
    if(id==='mixed')user('other',packet);
    end();
  }
  const time=binding.read().boundAt;
  for(const e of events)e.time=time;
  db.flush();
  assert.equal(db.register(proof('conflict','background')),false);
  const result=db.reconcile(dayOf(time));
  assert.deepEqual(result.rows.map(r=>r.text),[packet]);
  assert.deepEqual(result.links,[]);
  assert.deepEqual(result.gaps.map(g=>g.reason),['ambiguous-turn','invalid-packet']);
  agent.session.snapshotEvents=(a,b)=>{binding.change('other',1);return events.slice(a,b);};
  assert.equal(db.reconcile(dayOf(time)),null);
});

test('A2 auto capture survives a cold agent, failed flush, reload and A-B-A rotation',t=>{
  t.mock.timers.enable({apis:['setTimeout','setInterval']});
  const {dir,binding,agent,events,start,user,answer,end,proof}=fixture(t);
  const file=path.join(dir,'auto.sqlite');
  const handlers=new Map();
  let live,fail=true;
  const host={agents:{get:id=>id===live?.id?live:undefined},on:(name,fn)=>handlers.set(name,fn)};
  const snapshot=agent.session.snapshotEvents;
  agent.session.snapshotEvents=from=>{
    if(fail){fail=false;throw Error('transient');}
    return snapshot(from);
  };
  function rows(){
    const db=openChatJournal({binding,agent,file});
    try{return db.day(dayOf(events[0].time)).map(r=>r.text);}
    finally{db.close();}
  }
  let worker=listenChat({host,binding,file});
  t.after(()=>worker.stop());
  assert.equal(worker.register(proof('one')),true);
  live=agent;
  start();user('one','hello');
  handlers.get('agent/created')({agent});
  t.mock.timers.tick(1);
  assert.deepEqual(rows(),[]);
  t.mock.timers.tick(300);
  assert.deepEqual(rows(),['hello']);
  worker.stop();
  answer('world');end();
  assert.equal(worker.register(proof('two')),false);
  worker=listenChat({host,binding,file});
  assert.deepEqual(rows(),['hello','world']);
  start();user('stale','old');answer('old answer');end();
  handlers.get('session/event')(agent.session,events.at(-1));
  binding.change('other',1);
  binding.change('chat',2);
  assert.equal(worker.register(proof('stale')),false);
  const {grant,revision,boundAt}=binding.read();
  const register=id=>worker.register({...proof(id),grant,revision});
  assert.ok(register('stale'));
  t.mock.timers.tick(1);
  assert.deepEqual(rows(),[]);
  const n=events.length;
  start();user('latest','fresh');answer('fresh answer');end();
  for(const e of events.slice(n))e.time=boundAt;
  handlers.get('session/event')(agent.session,events.at(-1));
  t.mock.timers.tick(1);
  assert.deepEqual(rows(),[]);
  assert.ok(register('latest'));
  // Disposal wins the race against the queued late-evidence flush.
  live=undefined;
  handlers.get('agent/disposed')({agent});
  assert.deepEqual(rows(),['fresh','fresh answer']);
  binding.change(null,3);
  assert.equal(register('latest'),false);
});

function journalFixture(t){
  let db;
  t.after(()=>db?.close());
  const f=fixture(t);
  const file=path.join(f.dir,'journal.sqlite');
  const open=()=>{
    db?.close();
    db=openChatJournal({...f,file});
    return db;
  };
  return {...f,open,file};
}

test('A2 direct image references use message positions without media or path disclosure',t=>{
  const f=journalFixture(t);
  const db=f.open();
  db.register(f.proof('image'));
  f.start();
  f.emit('user/message',{id:'fixture',source:{kind:'user',rpcId:'image'},
    content:[{type:'image',data:'fixture-media',name:'fixture-path'}]},'append');
  f.answer('answer');
  f.end();
  assert.equal(db.flush().inserted,2);
  const date=dayOf(f.events[0].time);
  const rows=db.day(date);
  assert.deepEqual(rows.map(r=>r.status),['appended','completed']);
  assert.match(rows[0].refs[0],/^image:[a-f0-9]{64}$/);
  assert.doesNotMatch(JSON.stringify(rows),/fixture-media|fixture-path/);
  assert.equal(db.removeDay(date),2);
  assert.deepEqual(db.day(date),[]);
});

test('A2 batches a long turn, preserves the answer across a boundary and replays late evidence',t=>{
  const f=journalFixture(t);
  let db=f.open();
  const spans=[];
  f.agent.session.snapshotEvents=(from,to)=>{
    spans.push([from,to]);
    assert.ok(to-from<=1024);
    return f.events.slice(from,to);
  };
  f.start();f.user('late','before');
  while(f.events.length<2047)f.emit('fixture',{});
  f.answer('after');f.end();
  assert.equal(db.flush().more,true);
  assert.equal(db.flush().more,true);
  assert.ok(db.register(f.proof('late')));
  assert.equal(db.flush().inserted,1);
  assert.equal(db.flush().pos,0);
  assert.equal(db.flush().inserted,1);
  assert.deepEqual(spans,[[0,1024],[1024,2048],[0,1024],[1024,2048],[2048,2050]]);
  db=f.open();
  assert.equal(db.flush().inserted,0);
  assert.equal(db.flush().pos,f.events.length);
});

test('A2 listener schedules remaining batches and cancels old work on unbind',t=>{
  t.mock.timers.enable({apis:['setTimeout','setInterval']});
  const f=fixture(t);
  for(let i=0;i<2300;i++)f.emit('fixture',{});
  const reads=[];
  f.agent.session.snapshotEvents=(from,to)=>{
    reads.push(from);
    return f.events.slice(from,to);
  };
  const handlers={};
  const host={agents:{get:()=>f.agent},on:(name,fn)=>{handlers[name]=fn;}};
  const worker=listenChat({host,binding:f.binding,file:path.join(f.dir,'auto.sqlite')});
  t.after(()=>worker.stop());
  assert.deepEqual(reads,[0]);
  t.mock.timers.tick(5);
  assert.deepEqual(reads,[0,1024,2048]);
  f.start();f.user('retired','ignored');
  handlers['session/event'](f.agent.session,f.events.at(-1));
  f.binding.change(null,1);
  t.mock.timers.tick(5);
  assert.equal(reads.length,3);
});

test('A2 stores same-day direct text across restart and resumes at open turn',t=>{
  const {open,start,user,answer,end,proof,events}=journalFixture(t);
  let db=open();
  assert.ok(db.register(proof('first')));
  start();user('first','  question  ');
  assert.equal(db.flush().inserted,1);
  db=open();
  answer('final');end();
  assert.equal(db.flush().inserted,1);
  assert.equal(db.flush().pos,events.length);
  db=open();
  assert.equal(db.flush().inserted,0);
  assert.deepEqual(db.day(dayOf(events[0].time)).map(e=>e.text),['  question  ','final']);
  assert.ok(db.register(proof('second')));
  start();user('second','  question  ');answer('final');end();
  assert.equal(db.flush().inserted,2);
  db=open();
  assert.equal(db.flush().inserted,0);
  assert.deepEqual(db.day(dayOf(events[0].time)).map(e=>e.text),['  question  ','final','  question  ','final']);
});

test('A2 late evidence replays a completed turn once and excludes other sources',t=>{
  const {open,start,user,answer,end,proof,events}=journalFixture(t);
  let db=open();
  for(const origin of ['qq-wake','background','unconfirmed','direct']){
    if(['qq-wake','background'].includes(origin))db.register(proof(origin,origin));
    start();user(origin,'input');answer('output');end();
  }
  assert.equal(db.flush().inserted,0);
  db=open();
  assert.ok(db.register(proof('direct')));
  assert.equal(db.flush().inserted,2);
  start();user('direct','duplicate');answer('again');end();
  assert.equal(db.flush().inserted,0);
  assert.equal(db.day(dayOf(events.at(-1).time)).length,2);
  assert.equal(db.register(proof('direct','background')),false);
  assert.equal(db.day(dayOf(events.at(-1).time)).length,0);
});

test('A2 authorization revoked mid-batch rolls back and blocks old sessions',t=>{
  const f=journalFixture(t);
  assert.equal(openChatJournal({...f,readOnly:true}),null);
  assert.equal(fs.existsSync(f.file),false);
  const db=f.open();
  db.register(f.proof('first'));
  f.start();f.user('first','private');f.answer('answer');f.end();
  f.agent.session.snapshotEvents=()=>{f.binding.change('replacement',1);return f.events;};
  assert.equal(db.flush(),null);
  assert.equal(db.flush(),null);
  assert.equal(db.day(dayOf(Date.now())),null);
  assert.equal(db.register(f.proof('late')),false);
  assert.equal(f.open(),null);
  assert.ok(!fs.readFileSync(f.file).includes('private'));
});

test('A2 failed write rolls back both messages and checkpoint, retry succeeds',t=>{
  const f=journalFixture(t);
  const db=f.open();
  db.register(f.proof('one'));
  f.start();f.user('one','before');f.answer('after');f.end();
  const {DatabaseSync}=createRequire(import.meta.url)('node:sqlite');
  const probe=new DatabaseSync(f.file);
  try{
    probe.exec("CREATE TRIGGER fail BEFORE UPDATE ON progress BEGIN SELECT RAISE(ABORT,'fixture failure'); END");
    assert.throws(()=>db.flush(),/fixture failure/);
    assert.equal(probe.prepare('SELECT pos FROM progress').get().pos,0);
    assert.equal(probe.prepare('SELECT count(*) AS n FROM messages').get().n,0);
    probe.exec('DROP TRIGGER fail');
    assert.equal(db.flush().inserted,2);
  }finally{probe.close();}
});

test('A2 split across midnight, then replace the binding without rescanning or losing previous rows',t=>{
  const f=journalFixture(t);
  const db=f.open();
  db.register(f.proof('night'));
  f.start();f.user('night','evening');f.answer('morning');f.end();
  const midnight=new Date();
  midnight.setDate(midnight.getDate()+1);
  midnight.setHours(0,0,0,0);
  f.events.forEach(e=>{e.time=midnight.getTime()+e.seq-3;});
  assert.equal(db.flush().inserted,2);
  const today=dayOf(midnight.getTime()-1);
  assert.deepEqual(db.day(today).map(e=>e.text),['evening']);
  assert.deepEqual(db.day(dayOf(midnight)).map(e=>e.text),['morning']);
  f.binding.change('next',1);
  f.agent.session.snapshotEvents=()=>assert.fail('retired source read');
  assert.equal(db.flush(),null);
  const next=openChatJournal({binding:f.binding,file:f.file,agent:{
    id:'next',session:{id:'next',seq:0,snapshotEvents:()=>[]}
  }});
  try{
    assert.equal(next.register(f.proof('night')),false);
    assert.deepEqual(next.day(today),[]);
    const {DatabaseSync}=createRequire(import.meta.url)('node:sqlite');
    const view=new DatabaseSync(f.file,{readOnly:true});
    try{assert.equal(view.prepare('SELECT count(*) AS n FROM messages').get().n,2);}
    finally{view.close();}
  }finally{next.close();}
});

test('A2 day removal survives late replay, preserves new input and rejects revoked handles',t=>{
  const f=journalFixture(t);
  let db=f.open();
  const time=f.binding.read().boundAt;
  const day=dayOf(time);
  function add(request){
    const offset=f.events.length;
    f.start();f.user(request,request);f.answer('answer');f.end();
    for(const e of f.events.slice(offset))e.time=time;
  }
  add('late');add('known');
  db.register(f.proof('known'));
  assert.equal(db.flush().inserted,2);
  assert.throws(()=>db.removeDay('2026-02-31'),/Invalid/);
  assert.equal(db.removeDay(day),2);
  assert.equal(db.removeDay(day),0);
  db=f.open();
  assert.ok(db.register(f.proof('late')));
  assert.equal(db.flush().inserted,0);
  assert.deepEqual(db.day(day),[]);
  add('new');
  assert.ok(db.register(f.proof('new')));
  assert.equal(db.flush().inserted,2);
  assert.deepEqual(db.day(day).map(row=>row.text),['new','answer']);
  f.binding.change(null,1);
  assert.equal(db.removeDay(day),null);
});

test('A2 reads only the new suffix, rejects truncated history and keeps prior progress',t=>{
  const f=journalFixture(t);
  const db=f.open();
  f.start();f.user('late','unclassified');f.answer('ignored');f.end();
  const {pos}=db.flush();
  f.start();f.user('now','current');f.answer('visible');f.end();
  db.register(f.proof('now'));
  const read=f.agent.session.snapshotEvents;
  f.agent.session.snapshotEvents=from=>{assert.equal(from,pos);return read(from);};
  assert.equal(db.flush().inserted,2);
  f.events.length=0;
  assert.throws(()=>db.flush(),/truncated/);
});

test('P1 private arguments and tool results stay out of the direct transcript', t => {
  const f=fixture(t);
  f.mark('direct');
  f.start();
  f.user('direct','question');
  f.answer('working',false,[{type:'tool-call',name:'dfy_personal_read'}]);
  f.emit('tool/call',{name:'dfy_personal_read',callId:'read',arguments:'private metadata'});
  f.emit('tool/result',{message:{toolCallId:'read',content:[{type:'text',text:'private body'}]}});
  f.next();
  f.answer('reply');
  f.end();
  assert.deepEqual(f.analysis.inspect().candidates.map(e=>e.text),['question','reply']);
});

test('mixed turns require independent evidence, even with a snapshot or timezone', t => {
  const {analysis, mark, start, user, answer, next, end, emit} = fixture(t);
  const quote = '【本次消息快照】\n{"messages":[{"text":"sample"}]}\n以上消息';
  mark('a'); mark('b','qq-wake'); mark('c','background'); mark('d');
  start();
  user('a', quote);
  for (const kind of ['dfy-memory','agent-instructions','runtime-context','skill-catalog','time-context','model-selection'])
    user('', 'context', kind);
  answer('working', false, [{type:'tool-call', name:'read'}]);
  next(); answer('final'); end();
  start(); user('b', quote);
  for (const isError of [true,false]) {
    const callId = 'call'+isError;
    emit('tool/call', {name:'mcp__qq_send_message', callId, arguments:'secret'});
    emit('tool/result', {message:{toolCallId:callId, isError}});
  }
  answer('sent'); end();
  start(); user('c','task'); answer('diary'); end();
  start(); user('unmarked','other'); answer('unknown'); end();
  start(); user('d','again'); answer('reply'); end();
  const result = analysis.inspect();
  assert.deepEqual(result.candidates.map(e => [e.who,e.text]),
    [['me',quote],['her','final'],['me','again'],['her','reply']]);
  assert.deepEqual(result.counts, {'dsh-direct':2,'qq-wake':1,sendAttempt:2,
    sendToolError:1,sendToolReturned:1,background:1,unknown:1});
  assert.deepEqual(analysis.inspect(), result);
});

test('interrupted, incomplete, replayed and mixed replies never inherit the previous input', t => {
  const {analysis, mark, start, user, answer, next, end, emit} = fixture(t);
  for (const id of ['a','b','c','d','e','f']) mark(id);
  start(); user('a','one'); answer('partial',true); end('aborted');
  start(); user('a','one'); answer('duplicate'); end();
  start(); user('b','two'); answer('partial',true); next(); answer('ok'); end();
  start(); user('c','three'); next(); user('unknown','steer'); answer('ambiguous'); end();
  start(); user('d','four'); emit('tool/call',{name:'qq_reply',callId:'x'}); answer('sent'); end();
  start(); user('e','five'); answer('cut'); end('max-tokens');
  start(); user('f','six'); answer('open');
  assert.deepEqual(analysis.inspect().candidates.map(e=>e.text), ['one','two','ok','three','four','five','six']);
});

test('evidence is scoped, conflicts stay unknown and revocation prevents reads', t => {
  const {analysis, agent, binding, proof, start, user, answer, end, mark} = fixture(t);
  start(); user('a','sample'); answer('result'); end();
  for (const bad of [{grant:'other'}, {revision:0}, {sessionId:'other'}, {origin:'user'}])
    assert.equal(analysis.register({...proof('a'), ...bad}), false);
  assert.deepEqual(analysis.inspect().candidates, []);
  mark('a'); mark('a');
  assert.equal(analysis.inspect().candidates.length, 2);
  assert.equal(analysis.register(proof('a','background')), false);
  assert.equal(analysis.register(proof('a')), false);
  assert.deepEqual(analysis.inspect().candidates, []);
  agent.session.snapshotEvents = () => assert.fail('forbidden session read');
  assert.equal(createChatAnalysis({binding, agent, readOnly:true}).inspect(), null);
  agent.session.header = {agentPreset:'dfy-reflect'};
  assert.equal(analysis.inspect(), null);
  delete agent.session.header;
  binding.change('new',1);
  assert.equal(analysis.inspect(), null);
  binding.change('chat',2);
  assert.equal(analysis.inspect(), null);
  binding.change(null,3);
  assert.equal(createChatAnalysis({binding, agent}).inspect(), null);
});

test('ignore prebinding turns and reject discontinuous event batches', t => {
  const {analysis, mark, start, user, answer, end, events} = fixture(t);
  mark('a'); start(); user('a','before'); answer('after'); end();
  events[0].time--;
  assert.deepEqual(analysis.inspect().candidates, []);
  events.splice(2,1);
  assert.equal(analysis.inspect(), null);
});

test('replacement during inspection discards the batch; multiple inputs do not claim one reply', t => {
  const {analysis, agent, binding, events, mark, start, user, answer, end} = fixture(t);
  mark('a'); mark('b');
  start(); user('a','same'); user('b','same'); answer('uncertain'); end();
  assert.deepEqual(analysis.inspect().candidates.map(e=>e.text), ['same','same']);
  agent.session.snapshotEvents = () => {
    binding.change('other',1);
    return events;
  };
  assert.equal(analysis.inspect(), null);
});

test('Bridge preserves an explicit prompt request ID independently of transport IDs',
  {skip:!process.env.TEST_QQ_BRIDGE}, async () => {
    const {NodeApiClient} = await import(pathToFileURL(path.join(process.env.TEST_QQ_BRIDGE,'src/dsh-client.js')));
    const ids = [];
    const transport = {
      mintRpcId:()=> 'transport-'+ids.length, onEnvelope() {},
      postJson(route, envelope) {
        assert.equal(route,'/api/session/prompt');
        ids.push(envelope.payload.args.request.requestId);
        return {json:()=>({type:'server-response',rpcId:envelope.rpcId,result:{ok:true}})};
      }
    };
    for (const requestId of ['same','same',undefined,undefined]) {
      await NodeApiClient.prototype.callUnary.call(transport,'session.prompt',{requestId});
    }
    assert.deepEqual(ids.slice(0,2), ['same','same']);
    assert.ok(ids[2] && ids[3] && ids[2] !== ids[3]);
  });

test('compacted Bridge self messages cannot become direct inputs', {skip:!process.env.TEST_QQ_BRIDGE}, async t => {
  const {compactModelMessage} = await import(pathToFileURL(path.join(process.env.TEST_QQ_BRIDGE,'src/qq-model-view.js')));
  const recent = compactModelMessage({isSelf:true, isOwner:false, text:'duplicate'});
  assert.equal(recent.isOwner, undefined);
  const {analysis, mark, start, user, answer, end} = fixture(t);
  mark('q','qq-wake');
  start(); user('q','【本次消息快照】\n'+JSON.stringify({recent:[recent]})+'\n以上消息'); answer('duplicate'); end();
  assert.deepEqual(analysis.inspect().candidates, []);
});

// 仅在测试沙箱的内存副本中导出客户端内部类。替换网络和宿主服务，不启动 DSH。
async function localSubmission() {
  const file = path.resolve(process.env.TEST_DSH_MODULES, '@deepseek-ai/dsh-api-session-controller/lib/client.js');
  const code = fs.readFileSync(file,'utf8');
  let ClientSession;
  const loader = {load({factory}) {
    const deps = {RemoteJournalStream:class {}, notifySubscribers:list=>list.forEach(fn=>fn())};
    ClientSession = factory(()=>deps).TestSession;
  }};
  vm.runInNewContext(code.replace('return module.exports', 'module.exports.TestSession = Session; return module.exports'),
    {window:{__ModuleLoader__:loader}, crypto:globalThis.crypto, queueMicrotask});
  let request;
  const client = new ClientSession('chat',{session:{prompt(input) {
    request = input;
    return {ok:true, value:{accepted:true}};
  }}});
  const seen = new Set();
  const stop = client.subscribe(()=>{
    for (const item of client.getSnapshot().pendingSubmissions) seen.add(item.requestId);
  });
  const {requestId} = client.beginSubmission({mode:'queue',text:'in',attachments:[]});
  await Promise.resolve();
  await client.prompt([{type:'text',text:'in'}],'queue',new AbortController().signal,requestId);
  assert.ok(seen.has(requestId));
  stop();
  assert.equal(request.requestId, requestId);
  return requestId;
}

test('installed DSH client, Session and V4 codec preserve request and message identities',
  {skip:!process.env.TEST_DSH_MODULES}, async t => {
    const rpcId = await localSubmission();
    const load = createRequire(path.resolve(process.env.TEST_DSH_MODULES,'package.json'));
    const {Session} = load('@deepseek-ai/dsh-session');
    const {createUserMessage, createAssistantMessage} = load('@deepseek-ai/dsh-llm');
    const {sessionFormatCatalog} = load('@deepseek-ai/dsh-session-format-catalog');
    const {binding, proof} = fixture(t);
    const header={id:'chat',version:4,createdAt:Date.now(),isSeeded:false,delegationDepth:0};
    const session = Session ? new Session('chat',undefined,header) :
      load('@deepseek-ai/dsh-session-store').Session.fromData(
        new (load('@deepseek-ai/dsh-session-data').ArraySessionData)({header,events:[],inheritedEventCount:0}),
        {mode:'create'});
    const input = createUserMessage({source:{kind:'user',rpcId},content:[{type:'text',text:'in'}]});
    const reply = createAssistantMessage({source:{provider:'fake',model:'fake'},content:[{type:'text',text:'out'}]});
    session.append('turn/start',{turn:1});
    session.append('step/start',{turn:1,step:1});
    session.append('user/message',input,{surfaceOp:'append'});
    session.append('assistant/message',{turn:1,step:1,message:reply},{surfaceOp:'append'});
    session.append('step/end',{turn:1,step:1});
    session.append('turn/end',{turn:1,reason:{kind:'completed'}});
    assert.deepEqual(session.snapshotEvents(2,4).map(e=>e.seq),[2,3]);
    const rows = session.snapshotEvents().map(event=>sessionFormatCatalog.encodeCurrentEvent(event));
    const replay = {id:'chat',snapshotEvents:()=>JSON.parse(JSON.stringify(rows))};
    for (const source of [session,replay]) {
      const analysis = createChatAnalysis({binding,agent:{id:'chat',session:source}});
      assert.deepEqual(analysis.inspect().candidates, []);
      assert.ok(analysis.register(proof(rpcId)));
      assert.deepEqual(analysis.inspect().candidates.map(e=>e.key), ['dsh:'+input.id,'dsh:'+reply.id]);
  }
});

test('M10 C05 send tools share one predicate across analysis and reconciliation',t=>{
  for(const name of ['qq_draw','mcp__qq_draw','qq_send_message','qq_send_private_message','qq_reply'])
    assert.equal(isSendTool(name),true,name);
  for(const name of ['read','qq_manual','qq_draw_preview','xqq_draw','',undefined])
    assert.equal(isSendTool(name),false,String(name));
  const f=fixture(t);
  const ids=['draw1','draw2','send1','read1'];
  for(const id of ids)f.mark(id);
  for(const [i,name] of ['qq_draw','mcp__qq_draw','qq_send_message'].entries()){
    f.start();f.user(ids[i],name);f.answer('working',false,[{type:'tool-call',name}]);
    const callId='c-'+name;
    f.emit('tool/call',{name,callId});
    f.emit('tool/result',{message:{toolCallId:callId,content:[{type:'text',text:'{"ok":true,"key":"private:123","sent":1,"messageIds":[-3]}'}]}});
    f.next();f.answer('sent-final');f.end();
  }
  f.start();f.user(ids[3],'read');f.answer('working',false,[{type:'tool-call',name:'read'}]);
  f.emit('tool/call',{name:'read',callId:'read1'});
  f.emit('tool/result',{message:{toolCallId:'read1',content:[{type:'text',text:'private result'}]}});
  f.next();f.answer('visible');f.end();
  const result=f.analysis.inspect();
  assert.deepEqual(result.candidates.map(e=>e.text),
    ['qq_draw','mcp__qq_draw','qq_send_message','read','visible']);
  assert.doesNotMatch(JSON.stringify(result),/private result|working/);

  const j=fixture(t);
  const db=openChatJournal({binding:j.binding,agent:j.agent,chatQQOwner:'123',
    file:path.join(j.dir,'draw.sqlite')});
  t.after(()=>{try{db.close();}catch{}});
  const {grant,boundAt:ts}=j.binding.read();
  const sent=(id,platform)=>({id,direction:'out',ts,precision:'local-ms',text:'sent',refs:[],status:'sent',platform});
  assert.deepEqual(db.receive({grant,events:[sent('draw-attempt','-9'),sent('send-attempt','-10')]}),
    ['inserted','inserted']);
  assert.ok(db.register(j.proof('wake','qq-wake')));
  j.start();j.user('wake','【本次消息快照】\n{"messages":[]}\n以上消息');
  for(const [callId,name,id] of [['draw1','qq_draw',-9],['send1','mcp__qq_send_message',-10]]){
    j.emit('tool/call',{name,callId,arguments:'never import'});
    j.emit('tool/result',{message:{toolCallId:callId,content:[{type:'text',
      text:JSON.stringify({ok:true,key:'private:123',sent:1,messageIds:[id]})}]}});
  }
  j.end();
  db.flush();
  const report=db.reconcile(dayOf(ts));
  assert.deepEqual(report.links.filter(l=>l.kind==='tool').map(l=>l.id).sort(),
    report.rows.filter(r=>r.source==='qq').map(r=>r.id).sort());
  assert.equal(report.links.filter(l=>l.kind==='tool').length,2);
  assert.equal(report.gaps.length,0);
  assert.doesNotMatch(JSON.stringify(report),/never import|private:123/);
  db.close();
});

test('M10 C06/C07 listener logs error stages and keeps only valid direct and QQ events after recovery',t=>{
  t.mock.timers.enable({apis:['setTimeout','setInterval']});
  const f=fixture(t);
  const file=path.join(f.dir,'listen.sqlite');
  const traces=[];
  let live=f.agent,failing=false,readFail=false;
  const originalSnapshot=f.agent.session.snapshotEvents;
  f.agent.session.snapshotEvents=(from,to)=>{
    if(readFail)throw Error('private exception text');
    return originalSnapshot(from,to);
  };
  const handlers=new Map();
  const host={agents:{get:id=>{
    if(failing)throw Error('private agent lookup');
    return id===live?.id?live:undefined;
  }},on:(name,fn)=>handlers.set(name,fn)};
  const trace=(event,fields={})=>traces.push({event,...fields});
  let worker=listenChat({host,binding:f.binding,file,trace});
  t.after(()=>{try{worker.stop();}catch{}});
  assert.deepEqual(traces,[]);
  // Direct, background and QQ wake turns; only the direct input/answer are chat.
  for(const [id,origin] of [['bg','background'],['wake','qq-wake'],['direct','dsh-direct']]){
    assert.ok(worker.register(f.proof(id,origin)));
    f.start();f.user(id,id+' input');
    if(id==='direct'){
      f.answer('tool step',false,[{type:'tool-call',name:'read'}]);
      f.emit('tool/call',{name:'read',callId:'r1',arguments:'private arguments'});
      f.emit('tool/result',{message:{toolCallId:'r1',content:[{type:'text',text:'private result'}]}});
      f.next();f.answer('direct answer');
    }
    f.end();
  }
  readFail=true;
  handlers.get('session/event')(f.agent.session,f.events.at(-1));
  t.mock.timers.tick(1);
  assert.ok(traces.some(x=>x.event==='chat-journal'&&x.result==='error'&&x.reason==='retry'));
  assert.doesNotMatch(JSON.stringify(traces),/private exception text/);
  readFail=false;
  handlers.get('session/event')(f.agent.session,f.events.at(-1));
  t.mock.timers.tick(300);
  // Duplicate notification cannot create another copy.
  handlers.get('session/event')(f.agent.session,f.events.at(-1));
  t.mock.timers.tick(1);
  let db=openChatJournal({binding:f.binding,agent:f.agent,file});
  try{
    const rows=db.day(dayOf(f.events[0].time));
    assert.deepEqual(rows.map(x=>x.text),['direct input','direct answer']);
    assert.doesNotMatch(JSON.stringify(rows),/private arguments|private result|bg input|wake input/);
  }finally{db.close();}
  // A failing flush while the agent is disposed records resume-on-load.
  readFail=true;
  handlers.get('agent/disposed')({agent:f.agent});
  assert.ok(traces.some(x=>x.reason==='resume-on-load'&&x.result==='error'));
  readFail=false;
  // A binding change that cannot look up the new agent records detach.
  failing=true;
  f.binding.change('chat',f.binding.read().revision);
  assert.ok(traces.some(x=>x.reason==='detach'&&x.result==='error'));
  failing=false;
  worker.stop();
  // Closing a journal that fails records close without private data.
  worker=listenChat({host,binding:f.binding,file:path.join(f.dir,'close.sqlite'),trace});
  const {DatabaseSync}=createRequire(import.meta.url)('node:sqlite');
  const close=DatabaseSync.prototype.close;
  DatabaseSync.prototype.close=function(){close.call(this);throw Error('private close detail');};
  try{worker.stop();}
  finally{DatabaseSync.prototype.close=close;}
  assert.ok(traces.some(x=>x.reason==='close'&&x.result==='error'));
  assert.ok(traces.every(x=>x.event==='chat-journal'&&x.result==='error'));
  assert.doesNotMatch(JSON.stringify(traces),/private/);
});

test('mobile opt-in replays only verified complete native turns and survives restart',t=>{
  const f=fixture(t),{binding,agent,dir}=f;
  const file=path.join(dir,'mobile.sqlite'), day=dayOf(binding.read().boundAt);
  const open=(opts={})=>openChatJournal({file,binding,agent,...opts});
  const {DatabaseSync}=createRequire(import.meta.url)('node:sqlite');
  let db=open(),sql=new DatabaseSync(file);
  const origins=()=>sql.prepare('SELECT origin FROM requests ORDER BY firstSeq').all().map(r=>r.origin);
  try{
    f.start();f.user('a','first');f.answer('answer');f.end();
    assert.equal(db.flush().inserted,0);
    assert.deepEqual(origins(),[null]);
    db.close();db=open({directFallback:true,evidenceOnly:true});
    assert.deepEqual(origins(),[null]);
    db.close();db=open({directFallback:true});
    assert.equal(sql.prepare('SELECT pos FROM progress').get().pos,0);
    assert.equal(db.flush().inserted,2);
    f.start();f.user('b','second');
    assert.equal(db.flush().inserted,0);
    assert.deepEqual(origins(),['dsh-direct',null]);
    f.answer('reply');f.end();
    assert.equal(db.flush().inserted,2);
    assert.deepEqual(origins(),['dsh-direct','dsh-direct']);
    assert.ok(db.register(f.proof('b')));
    db.close();db=open({directFallback:true});
    assert.equal(db.flush().inserted,0);
    assert.deepEqual(db.day(day).map(x=>x.text),['first','answer','second','reply']);
    assert.equal(db.register(f.proof('a','qq-wake')),false);
    assert.deepEqual(db.day(day).map(x=>x.text),['second','reply']);
  }finally{sql.close();db.close();}
});

test('native fallback rejects mixed, Bridge-tagged, cancelled and QQ tool turns',t=>{
  const f=fixture(t),{binding,agent,dir}=f;
  const file=path.join(dir,'mobile.sqlite');
  const db=openChatJournal({file,binding,agent,directFallback:true});
  try{
    f.start();f.user('mixed','one');f.user('other','two');f.answer('mixed');f.end();
    f.start();f.user('cancel','one');f.answer('no');f.end('cancelled');
    f.start();f.user('send','one');f.emit('tool/call',{name:'qq_reply',callId:'call'});f.answer('hidden');f.end();
    f.start();f.user('wake','【本次消息快照】{}');f.answer('hidden');f.end();
    f.start();f.user('12345678-1111-8111-a111-111111111111','hidden');f.answer('hidden');f.end();
    assert.equal(db.flush().inserted,0);
    assert.ok(db.register(f.proof('wake','qq-wake')));
    assert.ok(db.register(f.proof('other','background')));
    f.start();f.user('later','unconfirmed');f.answer('hidden');f.end();
    assert.equal(db.flush().inserted,0);
    assert.deepEqual(db.day(dayOf(binding.read().boundAt)),[]);
  }finally{db.close();}
});

test('unknown request remains unclaimed with configured QQ, connected Bridge or prior QQ evidence',t=>{
  const f=fixture(t),{binding,agent,dir}=f;
  const file=path.join(dir,'mixed.sqlite');
  const open=opts=>openChatJournal({file,binding,agent,directFallback:true,...opts});
  f.start();f.user('native','user');f.answer('reply');f.end();
  let db=open({chatQQOwner:'123'});
  try{
    assert.equal(db.flush().inserted,0);
    db.close();db=open({pureDsh:()=>false});
    assert.equal(db.flush().inserted,0);
    assert.deepEqual(db.receive({grant:binding.read().grant,events:[{direction:'in',id:'x',platform:'x',
      ts:binding.read().boundAt,precision:'local-ms',text:'qq',refs:[],status:'received'}]}),['inserted']);
    db.close();db=open({});
    assert.equal(db.flush().inserted,0);
    assert.ok(db.register(f.proof('native')));
    assert.equal(db.flush().inserted,2);
  }finally{db.close();}
});

test('listener replays a native turn across batches but late origin evidence wins',t=>{
  const f=fixture(t),{binding,agent,dir}=f;
  const file=path.join(dir,'mobile.sqlite');
  f.start();f.user('long','phone');
  for(let i=0;i<1024;i++)f.emit('noop',{});
  f.answer('response');f.end();
  const host={agents:{get:()=>agent},on(){}};
  const worker=listenChat({host,binding,file,directFallback:true});
  const {DatabaseSync}=createRequire(import.meta.url)('node:sqlite');
  const sql=new DatabaseSync(file);
  try{
    assert.equal(sql.prepare('SELECT origin FROM requests').get().origin,null);
    assert.equal(worker.register(f.proof('long','background')),true);
    worker.stop();
    const db=openChatJournal({binding,agent,file,directFallback:true});
    try{
      while(db.flush().more){}
      assert.equal(sql.prepare('SELECT origin FROM requests').get().origin,'background');
      assert.equal(sql.prepare('SELECT count(*) n FROM messages').get().n,0);
    }finally{db.close();}
  }finally{worker.stop();sql.close();}
});

test('mobile recovery revalidates every request and respects deleted-day fences',t=>{
  const f=fixture(t),{binding,agent,dir}=f;
  const file=path.join(dir,'mobile.sqlite'),day=dayOf(binding.read().boundAt);
  for(const id of ['one','two']){
    f.start();f.user(id,id);f.answer('reply');f.end();
  }
  let db=openChatJournal({binding,agent,file});
  try{
    assert.equal(db.flush().inserted,0);
    db.removeDay(day);
    db.close();db=openChatJournal({binding,agent,file,directFallback:true});
    assert.equal(db.flush().inserted,0);
    assert.deepEqual(db.day(day),[]);
    f.start();f.user('new','fresh');f.answer('reply');f.end();
    assert.equal(db.flush().inserted,2);
  }finally{db.close();}
});
