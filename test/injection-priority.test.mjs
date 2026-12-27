import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {recallForPrompt, updateMemory} from '../lib/memory-store.js';
import {currentStateBlock} from '../lib/inject-parts.js';
import {createMemoryFacade,registerTools,resolvePaths} from '../index.js';

function fixture(t, entries) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dfy-priority-'));
  t.after(() => fs.rmSync(dir,{recursive:true,force:true}));
  fs.writeFileSync(path.join(dir,'memory.json'),JSON.stringify({version:1, entries}));
  return {memory:{dir,fullMaxChars:500,fullSpec:{normal:'body'}}};
}

test('limited full block preserves revised important body, skips oversized rows and counts the header', t=>{
  const cfg=fixture(t,[
    {id:'c',tier:'core',text:'核心正文',createdAt:1},
    {id:'i',tier:'important',text:'旧记录的新正文'+'X'.repeat(285),hook:'不能整层降级',createdAt:1,revisedAt:99},
    {id:'j',tier:'important',text:'Y'.repeat(300),hook:'较旧的摘要',createdAt:2},
    {id:'k',tier:'normal',text:'Z'.repeat(300),hook:'Q'.repeat(80),createdAt:101},
    {id:'n',tier:'normal',text:'短条',createdAt:100},
  ]);
  const block=recallForPrompt(cfg, Date.now(), {variant:'full'});
  assert.ok(block.length<=500);
  assert.equal(block.split('dfy_memory_recall').length-1,1);
  assert.match(block,/核心正文[\s\S]*旧记录的新正文X{285}[\s\S]*〔摘要〕较旧的摘要[\s\S]*短条[\s\S]*1 条没放下/);
  assert.doesNotMatch(block,/不能整层降级/);
});

test('one guide per block, and first real recall returns the complete restored text once',async t=>{
  const now=Date.now();
  const original='蓝色风车放在窗边。'+'一段足够长的虚构记忆。'.repeat(30)+'末尾还有一封信。';
  const entries=['a','b'].map(id=>({id,tier:'important',createdAt:now,text:'简略记录'+id,
    textBefore:original+id,blurStage:1,recallCount:2,strength:1,hook:'旧钩子'+id}));
  const cfg=fixture(t,entries);
  cfg.memory.fullMaxChars=2000;
  const dir=cfg.memory.dir;
  const file=path.join(dir,'memory.json');
  const facade=createMemoryFacade({...resolvePaths({dataRoot:dir}),memoryDir:dir});
  const tools=new Map();
  registerTools({tools:{register:spec=>tools.set(spec.name,spec)}},facade);
  const recall=query=>tools.get('dfy_memory_recall').execute({query});
  const check=n=>{
    for(const variant of ['small','full']){
      const block=recallForPrompt(cfg,now,{variant});
      assert.equal(block.split('dfy_memory_recall').length-1,n);
    }
  };
  check(1);
  const before=fs.readFileSync(file,'utf8');
  const miss=await recall('没有这个词');
  assert.match(miss.message,/没有真正命中/);
  assert.equal(fs.readFileSync(file,'utf8'),before);
  const hit=await recall('蓝色风车');
  for(const e of entries) assert.ok(hit.message.includes(e.textBefore));
  assert.doesNotMatch(hit.message,/旧钩子|简略记录|这条已经模糊/);
  for(const row of JSON.parse(fs.readFileSync(file)).entries){
    assert.equal(row.text,original+row.id);
    assert.equal(row.blurStage,0);
    assert.equal(row.recallCount,3);
    assert.equal(row.restoreCount,1);
  }
  assert.doesNotMatch(recallForPrompt(cfg,now,{variant:'full'}),/dfy_memory_recall/);
  // 精简模式仍使用钩子，所以仍需说明。
  assert.equal(recallForPrompt(cfg,now).split('dfy_memory_recall').length-1,1);
});

test('injected rows end at the body, never at generated metadata, and stored quotes survive',t=>{
  const now=Date.now();
  const rows=['core','important','normal'].map((tier,i)=>({
    id:String(i),tier,createdAt:now,text:'原文'+i+'。',quote:'仅供查询',recallCount:1,
    blurStage:i===1?1:0, strength:1
  }));
  const cfg=fixture(t,rows);
  const store=path.join(cfg.memory.dir,'memory.json');
  const before=fs.readFileSync(store,'utf8');
  const full=recallForPrompt(cfg,now,{variant:'full'});
  for(const block of [full,recallForPrompt(cfg,now)]) {
    const bodies=block.split('\n').filter(l=>l.startsWith('- [')).map(l=>l.slice(l.indexOf('] ')+2));
    assert.deepEqual(bodies,['原文0。','〔摘要〕原文1。','原文2。']);
  }
  assert.equal(fs.readFileSync(store,'utf8'),before);
  rows[0].recallCount++;
  rows[0].quote='改了原话字段';
  fs.writeFileSync(store,JSON.stringify({entries:rows}));
  assert.equal(recallForPrompt(cfg,now,{variant:'full'}),full);
  rows[0].text='正文自己包含（原话：请保留）〔想起 1 次〕';
  fs.writeFileSync(store,JSON.stringify({entries:rows}));
  assert.ok(recallForPrompt(cfg,now,{variant:'full'}).includes(rows[0].text));
});

test('small block reserves all cores and removes obsolete hooks on body rewrite', t=>{
  const now=Date.now();
  const cfg=fixture(t,[
    ...Array.from({length:55},(_,i)=>({id:'c'+i,tier:'core',text:'core-'+i,createdAt:now})),
    {id:'i',tier:'important',text:'以前的内容',hook:'旧钩子',createdAt:now-10},
    {id:'n',tier:'normal',text:'普通',strength:100,createdAt:now}
  ]);
  cfg.memory.injectLimit=1;
  updateMemory(cfg.memory.dir,'i',{text:'修订后'});
  const block=recallForPrompt(cfg);
  assert.equal(block.match(/core-\d+/g).length,55);
  assert.match(block,/修订后/);
  assert.doesNotMatch(block,/旧钩子|普通/);
});

test('legacy current state contains only requested mood and nearest pending commitments',()=>{
  const facade={emotion:{format:()=> '心情'},promises:{
    list:()=>[9,7,4,2,1,99].map(n=>({text:'T'+n,dueAt:n*60000,notifiedAt:n===1?1:null})),
    format:items=>items.map(x=>x.text).join(',')
  }};
  const block=currentStateBlock({facade,now:1,parts:[],promiseMode:'legacy'});
  assert.match(block,/T2,T4,T7[\s\S]*心情/);
  assert.doesNotMatch(block,/T1|T9/);
  assert.equal(currentStateBlock({facade,now:1,parts:['memory']}),'');
});

test('fresh wake wins over delayed tick, only accepted changes advance the version', {
  skip:!process.env.TEST_QQ_BRIDGE
},async()=>{
  const {default:plugin}=await import(pathToFileURL(path.join(process.env.TEST_QQ_BRIDGE,'bridge-plugins/memory-injection/plugin.mjs')));
  const hooks={},services={};
  const memory={sessionId:'sid',revision:1,grant:'fixture'};
  const payload={memory,dshBase:'http://127.0.0.1:12345',wakeNumber:3};
  let version='A',late,first=true;
  let selfContext='';
  const response=v=>Response.json({ok:true,small:'small',full:'current '+v,priority:'current',memoryVersion:v,selfContext,mode:'cadence',every:4,phase:2});
  plugin.apply({config:{...plugin.config,parts:'all'},log(){},provide:(k,v)=>services[k]=v,on:(k,v)=>hooks[k]=v,
    memoryTransport:async()=>{
      if(first){first=false;return new Promise(resolve=>late=resolve)}
      return version ? response(version) : new Response('',{status:500});
    }});
  const tick=hooks.tick(payload);
  const prepare=()=>services['memory.prepare'](payload);
  const confirm=await prepare();
  late(response('obsolete'));
  await tick;
  assert.equal(hooks.inject(payload),'current A');
  confirm();
  await prepare();
  assert.equal(hooks.inject(payload),'current');
  assert.equal(hooks.inject({...payload,wakeNumber:6}),'current A');
  selfContext='recent';
  await prepare();
  assert.equal(hooks.inject(payload),'current\n\nrecent');
  const accepted=await prepare();
  assert.equal(hooks.inject(payload),'current\n\nrecent');
  accepted();
  await prepare();
  assert.equal(hooks.inject(payload),'current');
  assert.equal(hooks.inject({...payload,wakeNumber:6}),'current A\n\nrecent');
  selfContext='';
  version='B';
  await prepare();
  assert.equal(hooks.inject(payload),'current B');
  const ack=await prepare();
  assert.equal(hooks.inject(payload),'current B');
  ack();
  version='';
  await prepare();
  assert.equal(hooks.inject(payload),null);
  version='B';
  await prepare();
  assert.equal(hooks.inject(payload),'current');
  hooks['session:lifecycle']();
  assert.equal(hooks.inject(payload),null);
});

test('real bridge wake builds once after refresh and leaves legacy impressions queryable', {
  skip:!process.env.TEST_QQ_BRIDGE
},async t=>{
  const {bridgeHarness}=await import(pathToFileURL(path.join(process.env.TEST_QQ_BRIDGE,'scripts/audit-bridge-harness.mjs')));
  const h=await bridgeHarness({config:{security:{toolAllow:{memorySource:'new'}}}});
  t.after(()=>h.close());
  h.setMode('reserved2');
  const key='private:123';
  const id=await h.ensureSession(key);
  const file=path.join(h.temp,'state/dfy-private/binding.json');
  fs.mkdirSync(path.dirname(file),{recursive:true});
  const binding={version:1,personaId:'default',chatSessionId:id,revision:1,boundAt:1,grant:'a'.repeat(36)};
  fs.writeFileSync(file,JSON.stringify(binding));
  const st=h.getSocialV2State(key);
  st.memberImpressions={someone:{traits:['legacy-trait']}};
  st.activeTopics=[{text:'recent-topic',lastMentionAt:Date.now()}];
  const order=[];
  h.api.resolveBase=()=>'http://127.0.0.1:12345';
  h.setBridgePlugins({
    services:name=>name==='memory.prepare'?async()=>{order.push('refresh');return ()=>order.push('accepted')}:null,
    injectLines:({memory})=>{order.push('build');return memory?['new-block']:[]}
  });
  await h.sendWakePromptV2(key,'admin');
  assert.deepEqual(order,['refresh','build','accepted']);
  const text=h.calls.prompts[0].content[0].text;
  assert.match(text,/new-block/);
  assert.match(text,/recent-topic/);
  assert.doesNotMatch(text,/legacy-trait/);
  assert.equal(st.memberImpressions.someone.traits[0],'legacy-trait');
  h.cfg.security.toolAllow.memorySource='both';
  assert.match(h.buildWakePromptV2(key,'admin'),/legacy-trait/);
});
