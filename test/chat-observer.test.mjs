import test from 'node:test';
import assert from 'node:assert/strict';
import {setImmediate as tick} from 'node:timers/promises';
import {observeChat} from '../ui/chat-observer.js';

function fixture(){
  const win=new EventTarget();
  const store=new Map();
  win.sessionStorage={getItem:k=>store.get(k),setItem:(k,v)=>store.set(k,v),removeItem:k=>store.delete(k)};
  let session,retained;
  const sessions={
    binding:id=>{assert.equal(id,'chat');return {session};},
    retainInfo:()=>({subscribe(fn){retained=fn;return ()=>{retained=null;};}})
  };
  const ctx={get:()=>sessions};
  function show(){
    let notify,pendingSubmissions=[];
    session={
      subscribe(fn){notify=fn;return ()=>{notify=null;};},
      getSnapshot:()=>({pendingSubmissions})
    };
    retained?.();
    return (...ids)=>{
      pendingSubmissions=ids.map(requestId=>({requestId,time:10,get text(){throw Error('private');}}));
      notify?.();
    };
  }
  const info={enabled:true,sessionId:'chat',revision:1,scope:'first',boundAt:5};
  const refresh=()=>win.dispatchEvent(new Event('online'));
  return {ctx,win,info,show,refresh,store};
}

test('A2 retains pending origins through a simulated day offline and retries without an online event',async t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  const {ctx,win,info,show,store}=fixture();
  let offline=false,attempts=0;
  const sent=[];
  t.after(observeChat(ctx,async body=>{
    if(offline){attempts++;throw Error('offline');}
    if(!body)return {ok:true,json:async()=>info};
    sent.push(body.requestId);
    return {status:200};
  },win));
  await tick();
  const submit=show();
  offline=true;
  submit('first');
  await tick();
  for(let i=0;i<2880;i++){
    t.mock.timers.tick(30000);
    await tick();
    if(i===1440)submit('second');
  }
  assert.ok(attempts>=2880);
  assert.deepEqual(JSON.parse([...store.values()][0]).ids,['first','second']);
  offline=false;
  t.mock.timers.tick(30000);
  await tick();
  assert.deepEqual(sent,['first','second']);
  assert.equal(store.size,0);
});

test('A2 watches retained sessions, restores a disconnected batch across reload and releases callbacks',async t=>{
  const {ctx,win,info,show,store}=fixture();
  let offline=true;
  const sent=[];
  async function request(body){
    if(!body)return {ok:true,json:async()=>info};
    sent.push(body.requestId);
    if(offline)throw Error();
    return {status:200};
  }
  const stop=observeChat(ctx,request,win);
  t.after(stop);
  await tick();
  const old=show();
  old('one','two','three');
  await tick();
  assert.deepEqual(sent,['one']);
  assert.deepEqual(JSON.parse([...store.values()][0]),{scope:'first',ids:['one','two','three']});
  stop();
  const fresh=show();
  offline=false;
  const end=observeChat(ctx,request,win);
  t.after(end);
  await tick();
  old('ignored');
  fresh('four');fresh('four');
  await tick();
  assert.deepEqual(sent,['one','one','two','three','four']);
  assert.equal(store.size,0);
  end();
  fresh('after');
  assert.equal(sent.length,5);
});

test('A2 stale refresh, late POST and pending echoes cannot cross same-ID rebind',async t=>{
  const {ctx,win,info,show,store,refresh}=fixture();
  const sent=[];
  let release,finish,block=false;
  async function request(body){
    if(!body){
      const snapshot={...info};
      if(block)await new Promise(resolve=>release=resolve);
      return {ok:true,json:async()=>snapshot};
    }
    sent.push([body.scope,body.requestId]);
    if(body.scope==='first')await new Promise(resolve=>finish=resolve);
    return {status:200};
  }
  t.after(observeChat(ctx,request,win));
  await tick();
  const submit=show();
  submit('old','queued');
  block=true;
  refresh();
  block=false;
  Object.assign(info,{revision:3,scope:'third',boundAt:11});
  win.dispatchEvent(new Event('dfy-binding-change'));
  await tick();
  release();finish();
  await tick();
  assert.equal(store.size,0);
  submit('late');
  assert.deepEqual(sent,[['first','old']]);
});
