import test from 'node:test';
import assert from 'node:assert/strict';
import {Readable} from 'node:stream';
import {handleApi} from '../lib/webapi.mjs';

function fixture(){
  const scope={chatSessionId:'fixture',revision:1,grant:'temporary'};
  const agent={id:scope.chatSessionId,status:'idle',inbox:{hasPending:false}};
  const start={provider:'demo',model:'first'};
  const selected={current:start};
  const writes=[];
  const host={agents:{get:()=>agent},workspaceRegistry:{archivedSessionIds:[]},
    llm:{resolveCallConfig:async x=>x},
    sessionController:{
      modelCatalog:async()=>({groups:[{id:'demo',name:'Example',models:[
        {id:'first',name:'First'},{id:'second',name:'Second',reasoning:{efforts:[{id:'high',name:'High'}]}}
      ]}],failures:[{message:'secret'}]}),
      selectModel:()=>assert.fail('global selection'),
      agents:{selectionFor:()=>selected,serializeImageAdmission:(_agent,cb)=>cb(),
        selectForNextRequest(a,next){assert.equal(a,agent);writes.push(next);selected.current=next;}}
    }};
  const hub={binding:{read:()=>({...scope}),authorize:()=>a=>a===agent},panelAdmission:()=>'accepted',modelHost:()=>host};
  async function call(body,panel=true){
    const req=Readable.from(body?[Buffer.from(JSON.stringify(body))]:[]);
    Object.assign(req,{socket:{remoteAddress:'127.0.0.1'},headers:{'content-type':'application/json',
      'x-dfy-session':'fixture','x-dfy-revision':'1','x-dfy-grant':'temporary'},method:body?'POST':'GET'});
    const res={setHeader(){},end(raw){this.body=JSON.parse(raw);}};
    await handleApi(req,res,new URL('http://localhost/api/dfy-memory/'+(panel?'panel/':'')+'chat-model'),{}, {},hub);
    return {status:res.statusCode,...res.body};
  }
  return {agent,host,hub,scope,writes,selected,call,body:{sessionId:'fixture',revision:1,expected:start,
    provider:'demo',model:'second',reasoningEffort:'high'}};
}

test('panel selects only the bound session and filters catalog fields',async()=>{
  const {call,writes,body}=fixture();
  const view=await call();
  assert.equal(view.options.length,2);
  assert.doesNotMatch(JSON.stringify(view),/secret|temporary/);
  const result=await call({...body,extra:'ignored'});
  assert.equal(result.status,200);
  assert.deepEqual(writes,[{provider:'demo',model:'second',reasoningEffort:'high'}]);
  assert.equal((await call(body)).status,409);
  assert.equal((await call({...body,expected:result.selected})).status,200);
  assert.equal(writes.length,1);
});

test('model switch rejects invalid, stale, busy, unauthorized and unsupported requests',async()=>{
  const {agent,host,hub,call,writes,body}=fixture();
  assert.equal((await call(body,false)).status,403);
  for(const patch of [{model:'absent'},{provider:'other'},{reasoningEffort:'unsupported'}])
    assert.equal((await call({...body,...patch})).status,400);
  for(const patch of [{revision:2},{sessionId:'other'}])assert.equal((await call({...body,...patch})).status,409);
  agent.inbox.hasPending=true;
  assert.equal((await call(body)).status,409);
  agent.inbox.hasPending=false;
  hub.readOnly=true;
  assert.equal((await call(body)).status,403);
  hub.readOnly=false;
  delete host.sessionController.agents.selectForNextRequest;
  assert.equal((await call(body)).status,503);
  assert.deepEqual(writes,[]);
});

test('recheck authorization and current selection after asynchronous validation',async()=>{
  for(const change of [f=>f.scope.grant='new',f=>f.selected.current={model:'other'},f=>f.agent.status='running']){
    const f=fixture();
    f.host.llm.resolveCallConfig=async x=>{change(f);return x;};
    assert.equal((await f.call(f.body)).status,409);
    assert.deepEqual(f.writes,[]);
  }
});

test('DSH 0.3 uses models.catalog and AgentModel with no initial selection',async()=>{
  const {host,agent,body,call,writes}=fixture();
  const controller=host.sessionController;
  const catalog=controller.modelCatalog;
  host.get=name=>name==='modelController'?{catalog}:undefined;
  delete controller.modelCatalog;
  delete controller.agents.selectionFor;
  delete controller.agents.selectForNextRequest;
  agent.model={current:()=>writes.at(-1),select:next=>writes.push(next)};
  host.llm.resolveCallConfig=async input=>({...input,
    reasoningEffort:input.reasoningEffort??'high'});
  const view=await call();
  assert.equal(view.status,200);
  assert.equal(view.options.length,2);
  assert.deepEqual(view.selected,{});
  const result=await call({...body,expected:view.selected});
  assert.equal(result.status,200);
  assert.equal(result.selected.reasoningEffort,'high');
  const auto=await call({...body,expected:result.selected,reasoningEffort:undefined});
  assert.deepEqual(auto.selected,{provider:'demo',model:'second'});
  assert.equal(writes.length,2);
});
