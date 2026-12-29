import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {randomUUID} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {createBinding} from '../lib/session-binding.js';
import {createMemoryFacade,resolvePaths} from '../index.js';
import {roleTurn} from '../lib/role-injection.js';

function setup(root,id,bridgeConfig){
  const binding=createBinding({bindingFile:path.join(root,'state','dfy-private','binding.json')});
  binding.change(id,0);
  const {role}=createMemoryFacade(resolvePaths({dataRoot:path.join(root,'data')}),{binding,bridgeConfig});
  const agent={id,session:{id,surface:{replaceGeneration:0}}};
  const allow=binding.authorize(agent);
  const mount=()=>roleTurn({agent,allow:()=>allow(agent),binding,role});
  const hook=mount();
  const read=()=>role.panel({action:'read'});
  const save=(action,fields)=>{const r=role.panel({version:read().version,action,...fields});assert.ok(r.ok,r.error);return r;};
  const create=name=>save('create',{name,sections:[{title:'style',text:'plugin-private',editable:false}]});
  create('first');
  function enter(turn,requestId=randomUUID(),controller=hook){
    const messages=[{role:'user',source:{kind:'user',rpcId:requestId},content:[{type:'text',text:'input'}]}];
    const r=controller.propose({agent,turn,step:1,messages},{kind:'enter',messages});
    return r.messages.length===2?r.messages[0]:null;
  }
  return {binding,agent,read,save,create,enter,hook,mount};
}

test('P3 standalone receipt, same-turn retry, revision, switch, reload, reset and revocation',t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'role-turn-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const {binding,agent,read,save,create,enter,hook,mount}=setup(dir,'chat');
  assert.equal(enter(1),null);
  save('injection',{enabled:true});
  const first=enter(2);
  assert.equal(enter(2).id,first.id);
  hook.observe(agent.session,{type:'user/message',data:{id:'different'}});
  assert.equal(hook.status(),null);
  const retry=enter(3);
  hook.observe(agent.session,{type:'user/message',data:retry});
  assert.equal(hook.status().revision,1);
  assert.equal(enter(3),null);
  assert.equal(enter(4),null);
  assert.ok(enter(4,randomUUID(),mount()));
  assert.ok(enter(7));
  const {card}=read();
  save('edit',{name:card.name,sections:[{...card.sections[0],text:'edited-private'}]});
  const updated=enter(8);
  assert.match(updated.content[0].text,/edited-private/);
  hook.observe(agent.session,{type:'user/message',data:updated});
  agent.session.surface.replaceGeneration++;
  assert.ok(enter(9));
  create('second');
  assert.match(enter(10).content[0].text,/second/);
  save('injection',{enabled:false});
  assert.equal(enter(11),null);
  save('injection',{enabled:true});
  binding.change(null,binding.read().revision);
  assert.equal(enter(12),null);
});

test('P3 paired legacy default, group mapping, unreadable peer and local-only session',t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'role-peer-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const config=path.join(dir,'config.json');
  fs.writeFileSync(config,'{}');
  const {save,read,enter}=setup(dir,'chat',config);
  save('injection',{enabled:true});
  assert.equal(read().policy.conflict,true);
  assert.equal(enter(1),null);
  fs.writeFileSync(config,'{');
  assert.equal(enter(2),null);
  fs.writeFileSync(config,JSON.stringify({ownerQQ:123,role:{injectEnabled:false}}));
  fs.writeFileSync(path.join(dir,'state','sessions.json'),JSON.stringify({sessions:{'group:456':'chat'}}));
  assert.equal(enter(3),null);
  fs.writeFileSync(path.join(dir,'state','sessions.json'),JSON.stringify({sessions:{}}));
  assert.ok(enter(4));
});

test('P5 mixed turns keep one complete card after offline edit, reconnect, reload and context replacement',
  {skip:!process.env.TEST_QQ_BRIDGE},async t=>{
  const {bridgeHarness}=await import(pathToFileURL(path.join(process.env.TEST_QQ_BRIDGE,'scripts/audit-bridge-harness.mjs')));
  const h=await bridgeHarness({config:{role:{injectEnabled:false}},
    files:{'roles/sample.md':'bridge-private','state/current-role.json':{role:'sample',mode:'active'}}});
  t.after(()=>h.close());
  h.setMode('reserved2');
  const key='private:123',id=await h.ensureSession(key);
  const {agent,save,read,hook,mount,enter}=setup(h.temp,id,path.join(h.temp,'config.json'));
  save('injection',{enabled:true});
  const numbers=[];
  h.api.resolveBase=()=>'http://127.0.0.1:12345';
  h.setBridgePlugins({injectLines:({wakeNumber})=>{numbers.push(wakeNumber);return ['memory-fixture'];}});
  const opts={wakeReason:'private'};
  const edit=tail=>{
    const text='云'.repeat(5000)+tail;
    save('edit',{name:'first',sections:[
      {level:1,title:'设定',text:'开头',editable:false},
      {level:2,title:'分组',text:'',editable:false},
      {level:3,title:'描述',text,editable:false},
    ]});
    return '# 设定\n\n开头\n\n## 分组\n\n### 描述\n\n'+text;
  };
  const confirm=(controller,turn,body,requestId)=>{
    const card=enter(turn,requestId,controller);
    const {revision}=read().card;
    assert.equal(card.content[0].text,'【插件角色卡 · first · v'+revision+'】\n\n'+body+'\n\n【插件角色卡结束】');
    controller.observe(agent.session,{type:'user/message',data:card});
    assert.equal(controller.status().revision,revision);
    assert.equal(enter(turn,requestId,controller),null);
  };
  const first=edit('旧尾');
  await h.deliverPrompt(key,'fixture',opts);
  confirm(hook,1,first,h.calls.prompts[0].requestId);
  assert.equal(enter(2),null); // 编辑器直聊沿用已确认的版本
  h.setReady(false);
  assert.ok((await h.deliverPrompt(key,'fixture',opts)).queued);
  assert.equal(h.calls.prompts.length,1);
  const current=edit('新尾');
  h.setReady(true);
  await h.flushQueue();
  await h.flushQueue();
  assert.equal(h.calls.prompts.length,2);
  confirm(hook,3,current,h.calls.prompts[1].requestId);
  assert.deepEqual(numbers,[1,2]);
  for(const prompt of h.calls.prompts){
    const text=prompt.content.map(p=>p.text).join('');
    assert.doesNotMatch(text,/bridge-private|当前角色|插件角色卡|旧尾|新尾/);
    assert.match(text,/会话令牌/);
    assert.equal(text.match(/memory-fixture/g)?.length,1);
  }
  for(let turn=4;turn<=6;turn++)assert.equal(enter(turn),null);
  confirm(hook,7,current);
  const reloaded=mount();
  confirm(reloaded,8,current);
  agent.session.surface.replaceGeneration++;
  assert.equal(reloaded.status(),null);
  confirm(reloaded,9,current);
  assert.equal(enter(10,randomUUID(),reloaded),null);
});

test('P3 actual Bridge dispatch, console, four combinations, queued changes and separate receipts',
  {skip:!process.env.TEST_QQ_BRIDGE},async t=>{
  const {bridgeHarness}=await import(pathToFileURL(path.join(process.env.TEST_QQ_BRIDGE,'scripts/audit-bridge-harness.mjs')));
  const h=await bridgeHarness({files:{'roles/sample.md':'bridge-body','state/current-role.json':{role:'sample',mode:'active'}}});
  const server=h.startConsoleServer();
  t.after(async()=>{await new Promise(resolve=>server.close(resolve));await h.close();});
  if(!server.listening)await new Promise(resolve=>server.once('listening',resolve));
  const api=async(route,body)=>{
    const url=new URL('http://127.0.0.1:'+server.address().port+'/api/'+route);
    url.searchParams.set('token','fixture-console-token');
    const res=await fetch(url,body?{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)}:{});
    assert.equal(res.status,200);
    return res.json();
  };
  const toggle=async enabled=>assert.equal((await api('roles/injection',{enabled})).injectEnabled,enabled);
  h.setMode('reserved2');
  const key='private:123',id=await h.ensureSession(key);
  const {read,save,enter,binding}=setup(h.temp,id,path.join(h.temp,'config.json'));
  const counts=[];
  h.api.resolveBase=()=>'http://127.0.0.1:12345';
  h.setBridgePlugins({injectLines:({wakeNumber})=>{counts.push(wakeNumber);return ['memory-only'];}});
  const dispatch=async(opts={wakeReason:'admin'},target=key)=>{
    const before=h.calls.prompts.length;
    const result=await h.deliverPrompt(target,'fixture',opts);
    assert.ok(result.ok);
    assert.equal(h.calls.prompts.length,before+1);
    return h.calls.prompts.at(-1);
  };
  assert.equal(read().policy.bridge,'on'); // legacy configuration
  assert.equal((await api('roles')).injectEnabled,true);
  const old=await dispatch();
  assert.match(old.content[0].text,/bridge-body/);
  assert.equal(enter(1,old.requestId),null);
  save('injection',{enabled:true});
  assert.equal(read().policy.conflict,true);
  const both=await dispatch();
  assert.match(both.content[0].text,/【当前角色】/);
  assert.equal(enter(2,both.requestId),null);
  assert.equal(enter(3),null);
  await toggle(false);
  assert.equal(enter(4,old.requestId),null);
  const off=await dispatch();
  assert.doesNotMatch(off.content[0].text,/bridge-body|当前角色|角色卡结束/);
  assert.match(off.content[0].text,/会话令牌/);
  assert.match(off.content[0].text,/memory-only/);
  assert.match(enter(5,off.requestId).content[0].text,/plugin-private/);
  assert.ok(enter(6));
  assert.deepEqual(counts,[1,2,3]);
  for(const roleMode of ['operator','v1','reminder']){
    const p=await dispatch({roleMode});
    assert.doesNotMatch(p.content[0].text,/bridge-body|当前角色/);
    assert.equal(enter(7,p.requestId),null);
  }
  assert.equal((await api('socialV2/prompt?key='+key)).role.hint,'');
  const group=await dispatch({wakeReason:'admin'},'group:456');
  assert.equal(enter(8,group.requestId),null);
  save('injection',{enabled:false});
  const neither=await dispatch();
  assert.doesNotMatch(neither.content[0].text,/bridge-body|当前角色/);
  assert.equal(enter(9,neither.requestId),null);
  await toggle(true);
  const submit=h.api.sessions.prompt;
  h.api.sessions.prompt=async()=>{throw Error('rejected');};
  await assert.rejects(dispatch(),/rejected/);
  h.api.sessions.prompt=submit;
  assert.match((await dispatch()).content[0].text,/bridge-body/);
  assert.deepEqual(counts.slice(-3),[4,5,5]);
  const file=path.join(h.temp,'roles/sample.md');
  const st=fs.statSync(file);
  fs.writeFileSync(file,'bridge-edit');
  fs.utimesSync(file,st.atime,st.mtime);
  assert.match((await dispatch()).content[0].text,/bridge-edit/);
  assert.match((await dispatch({roleMode:'operator'})).content[0].text,/当前角色/);
  assert.match((await dispatch({roleMode:'v1'})).content[0].text,/bridge-edit/);
  assert.match((await dispatch({roleMode:'reminder'})).content[0].text,/当前角色/);
  // P5 dry run, including the brief both-off intervals in each direction.
  const selected=read().card;
  let turn=20;
  async function expectSource(expected){
    const wake=await dispatch();
    const plugin=enter(turn++,wake.requestId);
    const text=[wake.content[0].text,plugin?.content[0].text].join('\n');
    assert.equal(text.match(/bridge-edit/g)?.length??0,Number(expected==='bridge'));
    assert.equal(text.match(/plugin-private/g)?.length??0,Number(expected==='plugin'));
    assert.match(text,/memory-only/);
    assert.match(text,/会话令牌/);
  }
  await toggle(false);
  await expectSource('none');
  save('injection',{enabled:true});
  await expectSource('plugin');
  save('injection',{enabled:false});
  await expectSource('none');
  await toggle(true);
  await expectSource('bridge');
  assert.deepEqual(read().card,selected);
  assert.equal((await api('roles')).current,'sample');
  let release,started;
  const waiting=new Promise(r=>{started=r;});
  h.api.sessions.prompt=async p=>{started();await new Promise(r=>{release=r;});return submit(p);};
  const first=h.deliverPrompt(key,'fixture',{roleMode:'v1'});
  await waiting;
  const queued=h.deliverPrompt(key,'fixture',{roleMode:'v1'});
  await toggle(false);
  h.api.sessions.prompt=submit;
  release();
  await Promise.all([first,queued]);
  assert.match(h.calls.prompts.at(-1).content[0].text,/fixture$/);
  assert.doesNotMatch(h.calls.prompts.at(-1).content[0].text,/bridge-edit|当前角色/);
  save('injection',{enabled:true});
  const before=binding.read(),sent=h.calls.prompts.length;
  h.setBridgePlugins({services:()=>async()=>{binding.change(null,before.revision);}});
  const stale=await h.deliverPrompt(key,'fixture',{wakeReason:'admin'});
  assert.equal(stale.skipped,true);
  assert.equal(h.calls.prompts.length,sent);
  assert.equal(enter(10,off.requestId),null);
  h.setMode('chat');
  const chatId=await h.ensureSession(key);
  binding.change(chatId,binding.read().revision);
  const agent={id:chatId,session:{id:chatId}},allow=binding.authorize(agent);
  const role=createMemoryFacade(resolvePaths({dataRoot:path.join(h.temp,'data')}),
    {binding,bridgeConfig:path.join(h.temp,'config.json')}).role;
  const direct=roleTurn({agent,binding,role,allow:()=>allow(agent)});
  const ordinary=await dispatch({roleMode:'v1'});
  const messages=[{role:'user',source:{kind:'user',rpcId:ordinary.requestId},content:ordinary.content}];
  const result=direct.propose({agent,turn:1,step:1,messages},{kind:'enter',messages});
  assert.match(result.messages[0].content[0].text,/plugin-private/);
});
