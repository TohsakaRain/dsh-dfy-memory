import test from 'node:test';
import assert from 'node:assert/strict';
import {Readable} from 'node:stream';
import {randomUUID} from 'node:crypto';
import {handleApi} from '../lib/webapi.mjs';

test('chat-origin keeps owner and Bridge registration roles separate',async()=>{
  const current={chatSessionId:'fixture',revision:1,grant:randomUUID()};
  const accepted=[];
  const hub={binding:{read:()=>({...current})},panelAdmission:()=> 'accepted',
    chatOrigin:item=>{accepted.push(item);return true;}};
  const auth={'x-dfy-session':current.chatSessionId,'x-dfy-revision':'1','x-dfy-grant':current.grant};
  const req={socket:{remoteAddress:'127.0.0.1'},method:'GET',headers:{}};
  let info;
  await handleApi(req,{setHeader(){},end(raw){assert.ok(!raw.includes(current.grant));info=JSON.parse(raw);}},
    new URL('http://localhost/api/dfy-memory/panel/chat-origin'),{},{},hub);
  assert.ok(info.enabled && info.scope);
  const unavailable={setHeader(){},end(){}};
  await handleApi(req,unavailable,new URL('http://localhost/api/dfy-memory/panel/chat-origin'),
    {},{},{...hub,binding:{read:()=>({error:'invalid-binding'})}});
  assert.equal(unavailable.statusCode,503);
  const direct={scope:info.scope,sessionId:current.chatSessionId,revision:1,requestId:randomUUID()};
  const wake={version:1,requestId:randomUUID(),origin:'qq-wake'};
  async function send(panel,body,headers={}){
    const req=Readable.from([Buffer.from(JSON.stringify(body))]);
    Object.assign(req,{socket:{remoteAddress:'127.0.0.1'},method:'POST',
      headers:{'content-type':'application/json',...headers}});
    const res={setHeader(){},end(raw){assert.ok(!raw.includes(current.grant));}};
    await handleApi(req,res,new URL('http://localhost/api/dfy-memory/'+(panel?'panel/':'')+'chat-origin'),{},{},hub);
    return res.statusCode;
  }
  assert.equal(await send(true,direct),200);
  assert.equal(await send(true,{...direct,scope:'retired'}),403);
  assert.equal(await send(false,wake,auth),200);
  assert.equal(await send(false,{...wake,origin:'dsh-direct'},auth),403);
  assert.equal(await send(false,wake,{'x-dfy-panel':'settings'}),403);
  assert.equal(await send(true,direct,auth),403);
  assert.equal(await send(true,{...direct,origin:'background'}),403);
  assert.equal(await send(true,{...direct,revision:2}),403);
  assert.equal(await send(false,wake,{...auth,'x-dfy-revision':'2'}),403);
  assert.equal(await send(false,wake,{}),403);
  assert.equal(await send(true,{...direct,requestId:'not-an-id'}),400);
  hub.readOnly=true;
  assert.equal(await send(true,direct),403);
  assert.equal(await send(false,wake,auth),403);
  hub.readOnly=false;
  hub.panelAdmission=()=>401;
  assert.equal(await send(true,direct),401);
  assert.deepEqual(accepted.map(item=>item.origin),['dsh-direct','qq-wake']);
  hub.chatOrigin=()=>{throw Error('fixture');};
  assert.equal(await send(false,wake,auth),503);
  delete hub.chatOrigin;
  assert.equal(await send(false,wake,auth),403);
});
