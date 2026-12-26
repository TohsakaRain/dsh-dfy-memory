import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
// 离线测试绝不继承实例的数据目录或管理凭据。
for (const key of Object.keys(process.env)) if (/^DFY_/i.test(key)) delete process.env[key];
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import {apply} from '../index.js';
import {createBinding,watchBoundAgent} from '../lib/session-binding.js';
import {findSessions, extractEvents,lastCompactionAt} from '../lib/chatlog.js';

function fixture(t){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'dfy-scope-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const config={dataRoot:path.join(dir,'data'),bindingFile:path.join(dir,'binding.json'),personaId:'fixture',selfInject:{enabled:true}};
  return {dir,config,b:createBinding(config)};
}
test('unbound, invalid, stale and revoked bindings fail closed',t=>{
  const {b,config}=fixture(t);
  assert.equal(b.read().chatSessionId,null);
  assert.throws(()=>b.change('../unsafe',0));
  b.change('chat-A',0);
  fs.writeFileSync(config.bindingFile,JSON.stringify({...b.read(),sessionFile:'office',root:'other'}));
  assert.equal(b.read().sessionFile,undefined);
  assert.equal(b.read().root,undefined);
  assert.throws(()=>b.change('office',0));
  assert.equal(createBinding(config).read().chatSessionId,'chat-A');
  assert.equal(createBinding({...config,personaId:'other'}).read().chatSessionId,null);
  b.change(null,1);
  assert.equal(b.read().chatSessionId,null);
  fs.writeFileSync(config.bindingFile,'{');
  assert.equal(b.read().chatSessionId,null);
  assert.throws(()=>b.change('chat-A',0));
});
test('agent-local registration, execution and prompt isolation including A → B → A',async t=>{
  const {b,config}=fixture(t);
  b.change('chat-A',0);
  const listeners=[];
  apply({on:(name,fn)=>listeners.push(fn),tools:{register(){assert.fail('global tool')}}},config);
  function create(id,preset='qq-chat-v2'){
    const tools=new Map(),sections=[];
    const agent={id,session:{header:{agentPreset:preset,cwd:'same'}},ctx:{
      tools:{register:spec=>tools.set(spec.name,spec)},systemPrompt:{section:s=>sections.push(s)}
    }};
    listeners.forEach(fn=>fn({agent}));
    return {tools,agent,text:()=>sections.map(s=>s.text()).join('')};
  }
  const a=create('chat-A'),x=create('office-X');
  assert.equal(a.tools.size,49);
  assert.ok(a.text().length);
  assert.equal(x.tools.size,0);
  assert.equal(x.text(),'');
  assert.equal(create('chat-A','dfy-reflect').tools.size,0);
  const tool=a.tools.get('dfy_memory_save');
  for (const exec of [{agent:x.agent},undefined]){
    assert.equal((await tool.execute({text:'invalid',sessionId:'chat-A'},exec)).ok,false);
  }
  assert.equal(fs.existsSync(path.join(config.dataRoot,'memory','memory.json')),false);
  await tool.execute({text:'fixture valid'},{agent:a.agent});
  assert.ok(fs.existsSync(path.join(config.dataRoot,'memory','memory.json')));
  b.change('chat-B',1);
  assert.equal(a.text(),'');
  b.change('chat-A',2);
  assert.equal((await tool.execute({text:'stale'},{agent:a.agent})).ok,false);
  assert.equal(a.text(),'');
});
test('only selected log is read, even without qq-bridge workspace',t=>{
  const {dir}=fixture(t);
  for(const id of ['chat-A','chat-AA','office-X','reflect']){
    const base=path.join(dir,'same',id);
    fs.mkdirSync(base,{recursive:true});
    const lines=[99,101].map(time=>JSON.stringify({time,type:'tool/call',data:{callId:String(time),name:'qq_send_message',arguments:JSON.stringify({message:id})}}));
    lines.push(JSON.stringify({time:id==='chat-A'?102:999,type:'compaction/end',data:{turn:3}}));
    fs.writeFileSync(path.join(base,'session.v4.jsonl.zstd'),zlib.zstdCompressSync(lines.join('\n')));
  }
  const opts={root:dir,chatSessionId:'chat-A',boundAt:100};
  assert.deepEqual(findSessions({root:dir}),[]);
  const read=fs.readFileSync;
  t.mock.method(fs,'readFileSync',(f,...args)=>{
    assert.equal(path.basename(path.dirname(f)),'chat-A');
    return read(f,...args);
  });
  assert.deepEqual(extractEvents(opts).map(e=>e.text),['chat-A']);
  assert.equal(lastCompactionAt(opts)?.at,102);
  assert.equal(lastCompactionAt({...opts,boundAt:103}),null);
  assert.equal(lastCompactionAt({root:dir}),null);
  assert.deepEqual(extractEvents({...opts,chatSessionId:'missing'}),[]);
  fs.cpSync(path.join(dir,'same'),path.join(dir,'duplicate'),{recursive:true});
  assert.deepEqual(extractEvents(opts),[]);
});
test('bound read-only agent keeps the runtime reader set and cannot create intentions',t=>{
  const {b,config}=fixture(t);
  b.change('chat-A',0);
  const listeners=[],names=[];
  apply({on:(name,fn)=>listeners.push(fn)}, {...config,readOnlyTools:true});
  const agent={id:'chat-A',ctx:{tools:{register:spec=>names.push(spec.name)}}};
  listeners.forEach(fn=>fn({agent}));
  assert.equal(names.length,17);
  for(const name of ['dfy_role_read','dfy_timeline','dfy_task_list']) assert.ok(names.includes(name));
  for(const name of ['dfy_role_write','dfy_intention','dfy_task_pause']) assert.ok(!names.includes(name));
});

test('reload and simultaneous agent announcement share one mount per binding generation',async()=>{
  const agent={id:'fixture',ctx:{}};
  let grant='first',announce,pending,release,count=0;
  const ctx={
    on(event,fn){assert.equal(event,'agent/created');announce=fn;},
    inject(deps,fn){
      assert.deepEqual(deps,['agents']);
      pending=fn({agents:{get(id){assert.equal(id,agent.id);return agent;}}});
    }
  };
  const gate=new Promise(resolve=>{release=resolve;});
  watchBoundAgent(ctx,{read:()=>({chatSessionId:agent.id,grant})},async()=>{count++;await gate;});
  const concurrent=announce({agent});
  await announce({agent:{id:'office',ctx:{}}});
  assert.equal(count,1);
  release();
  await Promise.all([pending,concurrent]);
  await announce({agent});
  assert.equal(count,1);
  grant='second';
  await announce({agent});
  assert.equal(count,2);
});
