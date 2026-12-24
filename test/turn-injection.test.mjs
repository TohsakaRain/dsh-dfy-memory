import test from 'node:test';
import assert from 'node:assert/strict';
import {bridgeOverlap, selectDelivery, turnInjection} from '../lib/turn-injection.js';
import {buildInjectionPlan,recentContext} from '../lib/injection-plan.js';
import {handleGetPromptBlock} from '../lib/web-prompt.mjs';

function fixture() {
  const agent={session:{surface:{replaceGeneration:0}}};
  const plan={mode:'cadence',every:4,phase:2,full:'full',priority:'current',
    small:'small',memoryVersion:'one',selfContext:'recent'};
  let builds=0, active=true;
  const overlap=bridgeOverlap();
  const wire=turnInjection({agent,enabled:()=>active,overlap,build:()=>{ builds++; return plan; }});
  const ack=(msg,session=agent.session)=>wire.observe(session,{type:'user/message',data:msg});
  async function propose(turn,{step=1,input='hello',kind='enter',signal,actor=agent}={}) {
    const messages=input?[{role:'user',content:[{type:'text',text:input}]}]:[];
    const result=await wire.preStep({turn,agent:actor,step,signal,messages},async()=>({kind,messages}));
    if(result.messages===messages)return;
    assert.equal(result.messages[1],messages[0]);
    return result.messages[0];
  }
  async function admit(turn) {
    const msg=await propose(turn);
    if(msg)ack(msg);
    return msg?.content[0].text;
  }
  return {agent,plan,overlap,ack,propose,admit,builds:()=>builds,disable:()=>{active=false}};
}

test('cadence, dynamic state, summary changes and replace recovery',async()=>{
  const f=fixture();
  assert.equal(await f.admit(1),'full\n\nrecent');
  assert.equal(await f.admit(2),'full\n\nrecent');
  assert.equal(await f.admit(3),'current');
  f.plan.selfContext='changed';
  assert.equal(await f.admit(4),'current\n\nchanged');
  assert.equal(await f.admit(5),'current');
  assert.equal(await f.admit(6),'full\n\nchanged');
  f.agent.session.surface.replaceGeneration++;
  assert.equal(await f.admit(7),'full\n\nchanged');
  f.plan.mode='every-turn';
  assert.equal(await f.admit(8),'small\n\nchanged');
  f.plan.mode='cadence';
  assert.equal(await f.admit(9),'full\n\nchanged');
});

test('only exact admissions commit changes, stale proposals and other sessions cannot acknowledge',async()=>{
  const f=fixture();
  const first=await f.propose(3);
  f.ack(first,{});
  f.ack({id:'other'});
  const retry=await f.propose(4);
  assert.match(retry.content[0].text,/full/);
  f.ack(first);
  assert.match(await f.admit(5),/full/);
  await f.propose(6);
  assert.match(await f.admit(7),/full/);
  f.plan.memoryVersion='two';
  await f.propose(8);
  assert.match(await f.admit(9),/full/);
  await f.admit(10);
  f.plan.selfContext='new';
  await f.propose(11);
  assert.equal(await f.admit(12),'current\n\nnew');
});

test('never creates a wake, repeats a tool step, or injects after revocation',async()=>{
  const f=fixture();
  for(const opts of [{input:''},{kind:'reject'},{actor:{}},{signal:AbortSignal.abort()},{step:2}])
    assert.equal(await f.propose(1,opts),undefined);
  assert.equal(f.builds(),0);
  await f.admit(1);
  assert.equal(await f.propose(1),undefined);
  f.disable();
  assert.equal(await f.propose(2),undefined);
  assert.equal(f.builds(),1);
});

test('cold wake recognizes complete Bridge text but not the heading alone',async()=>{
  const f=fixture();
  f.overlap.remember(['heading\nbody']);
  assert.equal(await f.propose(1,{input:'role\n\nheading\r\nbody\nhello'}),undefined);
  assert.equal(f.builds(),0);
  assert.ok(await f.propose(3,{input:'heading\nnew'}));
});

test('native plan avoids unused variants and keeps recent context behind all-parts and write access',()=>{
  const facade={memory:{forPrompt:()=> 'short',forPromptFull:()=>assert.fail('unused')},
    autonomy:{selfContext:()=> 'summary'}};
  const options={facade,paths:{stateDir:'.'},partsParam:'memory',native:true,values:{injectMode:'every-turn'}};
  assert.equal(selectDelivery(buildInjectionPlan(options),1).text,'short');
  facade.memory.forPromptFull=()=> '';
  const empty=buildInjectionPlan({...options,values:{}});
  assert.equal(selectDelivery(empty,1).text,'short');
  assert.equal(recentContext(facade,'memory',false),'');
  assert.equal(recentContext(facade,'all',true),'');
  assert.equal(recentContext(facade,'all',false),'summary');
});

test('Bridge still receives proactive tickets and snapshots, no text from either endpoint variant',async()=>{
  const facade={emotion:{snapshot:()=>({multi:true})},autonomy:{shareTicket:()=> 'ticket'}};
  for(const suffix of ['','&plan=1','&plan=1&proactive=1']) {
    let body;
    await handleGetPromptBlock({url:new URL('http://localhost/?parts=all'+suffix),
      facade,hub:{selfInject:()=>({ownsTurn:()=>true})},
      sendJson:(_,status,data)=>{assert.equal(status,200);body=data}});
    for(const key of ['text','full','small','priority','selfContext'])assert.equal(body[key],'');
    assert.equal(body.snapshot.multi,true);
    assert.equal(body.shareTicket,suffix.includes('proactive')?'ticket':undefined);
  }
});
