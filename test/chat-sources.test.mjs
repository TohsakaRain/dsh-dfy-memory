import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createRequire} from 'node:module';
import vm from 'node:vm';
import {pathToFileURL} from 'node:url';
import {createBinding} from '../lib/session-binding.js';
import {createChatAnalysis} from '../lib/chat-sources.js';
import {openChatJournal} from '../lib/chat-journal.js';
import {dayOf} from '../lib/chatlog.js';

function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dfy-a1-'));
  t.after(() => fs.rmSync(dir, {recursive:true, force:true}));
  const binding = createBinding({bindingFile:path.join(dir, 'binding.json')});
  binding.change('chat', 0);
  const {grant, revision, boundAt} = binding.read();
  const events = [];
  const agent = {id:'chat', session:{id:'chat',get seq(){return events.length;},snapshotEvents:(from=0) => events.slice(from)}};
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
    const rows = session.snapshotEvents().map(event=>sessionFormatCatalog.encodeCurrentEvent(event));
    const replay = {id:'chat',snapshotEvents:()=>JSON.parse(JSON.stringify(rows))};
    for (const source of [session,replay]) {
      const analysis = createChatAnalysis({binding,agent:{id:'chat',session:source}});
      assert.deepEqual(analysis.inspect().candidates, []);
      assert.ok(analysis.register(proof(rpcId)));
      assert.deepEqual(analysis.inspect().candidates.map(e=>e.key), ['dsh:'+input.id,'dsh:'+reply.id]);
    }
  });
