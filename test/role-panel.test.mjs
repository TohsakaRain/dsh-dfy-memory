// T01 · 面板 → 角色卡库 → 已注册工具 的联合验证。所有请求都经过真实
// handleApi/registerTools 路径；这里只替换宿主准入与 HTTP 传输。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {Readable} from 'node:stream';
import {createBinding} from '../lib/session-binding.js';
import {createMemoryFacade, resolvePaths, registerTools} from '../index.js';
import {handleApi} from '../lib/webapi.mjs';
import {renderRoleBody} from '../lib/role-injection.js';

const TEXT='甲'.repeat(60);
const LONG='乙'.repeat(3000);
const PNG=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64');

function stream(payload,during){
  const chunks=payload===undefined?[]:[Buffer.from(payload)];
  let i=0,changed=false;
  return new Readable({read(){
    if(i<chunks.length){this.push(chunks[i++]);return;}
    if(!changed){changed=true;during?.();}
    this.push(null);
  }});
}

function fixture(t){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'dfy-role-panel-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const bindingFile=path.join(dir,'binding.json');
  const binding=createBinding({bindingFile});
  binding.change('chat-a',0);
  const dataRoot=path.join(dir,'data');
  const bridgeRoot=path.join(dir,'bridge');
  const paths=resolvePaths({dataRoot});
  const trace=[];
  const f={dir,bindingFile,binding,dataRoot,bridgeRoot,paths,trace};
  f.make=readOnly=>createMemoryFacade(paths,{binding,bridgeRoot,readOnlyTools:readOnly===true});
  f.facade=f.make(false);
  f.request=async ({body,method='POST',pathname='/api/dfy-memory/panel/roles',headers={},peer='127.0.0.1',
    readOnly=false,admission=()=> 'accepted',during,readOnlyTools=false}={})=>{
    const payload=body===undefined?undefined:typeof body==='string'?body:JSON.stringify(body);
    const s=binding.read();
    const req=stream(payload,during);
    Object.assign(req,{method,socket:{remoteAddress:peer},headers:{
      ...(method==='POST'?{'content-type':'application/json'}:{}),
      ...(s.chatSessionId?{'x-dfy-session':s.chatSessionId,'x-dfy-grant':s.grant,'x-dfy-revision':String(s.revision)}:{}),
      ...headers}});
    const res={statusCode:0,headers:{},text:'',
      setHeader(name,value){this.headers[name.toLowerCase()]=String(value);},
      end(text){this.text=text??'';try{this.body=JSON.parse(this.text);}catch{this.body=this.text;}}};
    await handleApi(req,res,new URL(pathname,'http://127.0.0.1'),readOnlyTools?f.make(true):f.facade,paths,
      {binding,readOnly,panelAdmission:admission,trace:(kind,details)=>trace.push([kind,details])},'127.0.0.1');
    return res;
  };
  return f;
}

// index.js 的 watchBoundAgent 分支：只有 binding.authorize(agent) 非空时才注册工具。
function mountTools(f,agent,{readOnlyTools=false,readOnlyFacade=false}={}){
  const allow=f.binding.authorize(agent);
  const specs=new Map();
  if(allow)registerTools({tools:{register:spec=>specs.set(spec.name,spec)}},f.make(readOnlyFacade),()=>{},
    {readOnlyTools},allow,(...args)=>f.trace.push(['tool',...args]));
  return {agent,allow,specs,
    run:async(name,args={})=>{const spec=specs.get(name);assert.ok(spec,`未挂载工具 ${name}`);return spec.execute(args,{agent});}};
}

function roleFiles(f){
  const root=path.join(f.dataRoot,'state','plugin-roles');
  const names=fs.existsSync(root)?fs.readdirSync(root).filter(name=>name.endsWith('.json')):[];
  const file=names.length===1?path.join(root,names[0]):null;
  return {root,names,file,
    bytes:file?fs.readFileSync(file):null,
    bak:file?path.join(root,names[0].replace(/\.json$/,'.bak')):null};
}

test('C01 empty reads stay empty and one formal card serves both entries',async t=>{
  const f=fixture(t);
  const read=await f.request({body:{action:'read'}});
  assert.equal(read.statusCode,200);
  assert.equal(read.body.ok,true);
  assert.equal(read.body.card,null);
  assert.deepEqual(read.body.choices,[]);
  assert.equal(read.body.paused,false);
  assert.equal(read.body.readOnly,false);
  assert.equal('history' in read.body,false);
  assert.equal(read.body.confirmed,null);
  assert.deepEqual(read.body.policy,{enabled:false,bridge:'absent',provider:'none',conflict:false});
  assert.equal(read.headers['cache-control'],'no-store');
  assert.equal(fs.existsSync(path.join(f.dataRoot,'state','plugin-roles')),false);
  assert.equal(fs.existsSync(path.join(f.dataRoot,'persona')),false);
  assert.equal(fs.existsSync(path.join(f.dataRoot,'works')),false);

  const tools=mountTools(f,{id:'chat-a'});
  assert.ok(tools.allow);
  const empty=await tools.run('dfy_role_read');
  assert.equal(empty.ok,false);
  assert.match(empty.error,/尚未配置插件角色卡/);
  assert.equal(empty.card,undefined);
  assert.equal(empty.choices,undefined);
  assert.equal(empty.policy,undefined);
  assert.equal(fs.existsSync(path.join(f.dataRoot,'state','plugin-roles')),false);

  const created=await f.request({body:{action:'create',version:read.body.version,name:'样卡',
    sections:[{title:'身份',text:'甲',editable:false},{title:'近况',text:'乙',editable:false}]}});
  assert.equal(created.statusCode,200);
  assert.equal(created.body.card.revision,1);
  assert.deepEqual(created.body.card.sections.map(s=>[s.title,s.text,s.editable]),
    [['身份','甲',false],['近况','乙',false]]);
  assert.deepEqual(created.body.choices.map(c=>c.name),['样卡']);
  const cardId=created.body.card.id;

  const seen=await tools.run('dfy_role_read');
  assert.equal(seen.ok,true);
  assert.equal(seen.card.id,cardId);
  assert.deepEqual(seen.card.sections.map(s=>[s.title,s.text,s.editable]),
    [['身份','甲',false],['近况','乙',false]]);
  assert.equal('choices' in seen,false);
  assert.equal('policy' in seen,false);

  const files=roleFiles(f);
  assert.ok(files.bytes);
  const bytes=files.bytes;
  const draft=f.facade.personal.save({category:'cards',title:'样卡',text:TEXT});
  assert.equal(draft.ok,true);
  const prefer=f.facade.personal.manage({action:'prefer',id:draft.item.id,expectedVersion:1});
  assert.equal(prefer.ok,true);
  assert.equal(prefer.preferred,draft.item.id);
  assert.equal(prefer.item,undefined);

  const again=await tools.run('dfy_role_read');
  assert.equal(again.version,seen.version);
  assert.equal(again.card.id,cardId);
  assert.ok(fs.readFileSync(files.file).equals(bytes));
  assert.equal('choices' in again,false);
  assert.equal('policy' in again,false);
  const panelAgain=await f.request({body:{action:'read'}});
  assert.equal(panelAgain.body.version,seen.version);
  assert.equal(panelAgain.body.policy.enabled,false);
  assert.equal(panelAgain.body.card.id,cardId);
  assert.equal(panelAgain.body.confirmed,null);
});

test('C02 explicit section grant, one-shot writes, pause and body limits',async t=>{
  const f=fixture(t);
  const agent={id:'chat-a'};
  const tools=mountTools(f,agent);
  const opened=await f.request({body:{action:'read'}});
  const created=await f.request({body:{action:'create',version:opened.body.version,name:'样卡',
    sections:[{title:'身份',text:'甲',editable:false},{title:'近况',text:'乙',editable:false}]}});
  assert.equal(created.statusCode,200);
  const [s1,s2]=created.body.card.sections.map(s=>s.id);
  let snap=created.body;
  const files=roleFiles(f);

  // D3.1 当前两节均未授权：拒绝且库字节、历史不变。
  const bytes0=files.bytes;
  const denied=await tools.run('dfy_role_write',{version:snap.version,section:s2,text:TEXT});
  assert.equal(denied.ok,false);
  assert.match(denied.error,/章节未授权/);
  assert.ok(fs.readFileSync(files.file).equals(bytes0));
  assert.equal(JSON.parse(bytes0).db.cards[0].history.length,1);

  // 用户经面板显式授权第二节。
  const granted=await f.request({body:{action:'edit',version:snap.version,name:'样卡',
    sections:snap.card.sections.map(s=>({...s,editable:s.id===s2}))}});
  assert.equal(granted.statusCode,200);
  assert.equal(granted.body.card.revision,2);
  assert.deepEqual(granted.body.card.sections.map(s=>[s.id,s.text,s.editable]),
    [[s1,'甲',false],[s2,'乙',true]]);
  snap=granted.body;
  const bytes1=files.bytes=fs.readFileSync(files.file);

  // D3.2 旧 V1 仍因版本失效被拒；重读后 s1 拒绝，s2 成功一次，同一令牌不能追加修订。
  const stale=await tools.run('dfy_role_write',{version:created.body.version,section:s2,text:TEXT});
  assert.equal(stale.ok,false);
  assert.match(stale.error,/重新读取/);
  const other=await tools.run('dfy_role_write',{version:snap.version,section:s1,text:TEXT});
  assert.equal(other.ok,false);
  assert.match(other.error,/章节未授权/);
  assert.ok(fs.readFileSync(files.file).equals(bytes1));
  const written=await tools.run('dfy_role_write',{version:snap.version,section:s2,text:TEXT});
  assert.equal(written.ok,true);
  assert.equal(written.card.revision,3);
  assert.deepEqual(written.card.sections.map(s=>[s.id,s.text,s.editable]),
    [[s1,'甲',false],[s2,TEXT,true]]);
  assert.equal('choices' in written,false);
  assert.equal('policy' in written,false);
  const replay=await tools.run('dfy_role_write',{version:snap.version,section:s2,text:TEXT});
  assert.equal(replay.ok,false);
  assert.match(replay.error,/重新读取/);
  assert.equal((await tools.run('dfy_role_read')).card.revision,3);
  snap=await tools.run('dfy_role_read');

  // 成功只改选中 ID 的正文；正文长度 50～3000，含标题拒绝，失败不增修订。
  const beforeLimits=fs.readFileSync(files.file);
  const r49=await tools.run('dfy_role_write',{version:snap.version,section:s2,text:'甲'.repeat(49)});
  assert.equal(r49.ok,false);
  assert.match(r49.error,/50～3000/);
  const r50=await tools.run('dfy_role_write',{version:snap.version,section:s2,text:'甲'.repeat(50)});
  assert.equal(r50.ok,true);
  assert.equal(r50.card.revision,4);
  assert.equal(r50.card.sections.find(s=>s.id===s2).text,'甲'.repeat(50));
  assert.equal(r50.card.sections.find(s=>s.id===s1).text,'甲');
  snap=await tools.run('dfy_role_read');
  assert.equal(snap.card.sections.find(s=>s.id===s2).text,'甲'.repeat(50));
  const r3000=await tools.run('dfy_role_write',{version:snap.version,section:s2,text:LONG});
  assert.equal(r3000.ok,true);
  assert.equal(r3000.card.revision,5);
  assert.equal(r3000.card.sections.find(s=>s.id===s2).text,LONG);
  assert.equal(r3000.card.sections.find(s=>s.id===s1).text,'甲');
  snap=await tools.run('dfy_role_read');
  assert.equal(snap.card.sections.find(s=>s.id===s2).text,LONG);
  const beforeRejects=fs.readFileSync(files.file);
  const r3001=await tools.run('dfy_role_write',{version:snap.version,section:s2,text:'丙'.repeat(3001)});
  assert.equal(r3001.ok,false);
  assert.match(r3001.error,/50～3000/);
  const rHeading=await tools.run('dfy_role_write',{version:snap.version,section:s2,
    text:'甲'.repeat(50)+'\n## 标题'});
  assert.equal(rHeading.ok,false);
  assert.match(rHeading.error,/标题/);
  assert.ok(fs.readFileSync(files.file).equals(beforeRejects));
  assert.equal((await tools.run('dfy_role_read')).card.revision,5);
  assert.ok(fs.readFileSync(files.file).equals(beforeRejects));

  // D3.3 暂停期间授权仍在但工具写拒绝；恢复后可用新令牌写，再撤权立即阻止后续写。
  const paused=await f.request({body:{action:'pause',version:snap.version,paused:true}});
  assert.equal(paused.statusCode,200);
  assert.equal(paused.body.paused,true);
  assert.equal(paused.body.card.sections.find(s=>s.id===s2).editable,true);
  const duringPause=await tools.run('dfy_role_write',{version:paused.body.version,section:s2,text:TEXT});
  assert.equal(duringPause.ok,false);
  assert.match(duringPause.error,/暂停/);
  const resumed=await f.request({body:{action:'pause',version:paused.body.version,paused:false}});
  assert.equal(resumed.body.paused,false);
  assert.equal(resumed.body.card.sections.find(s=>s.id===s2).editable,true);
  const resumedWrite=await tools.run('dfy_role_write',{version:resumed.body.version,section:s2,text:TEXT});
  assert.equal(resumedWrite.ok,true);
  assert.equal(resumedWrite.card.revision,8);
  const revoked=await f.request({body:{action:'edit',version:resumedWrite.version,name:'样卡',
    sections:resumedWrite.card.sections.map(s=>({...s,editable:false}))}});
  assert.equal(revoked.statusCode,200);
  assert.deepEqual(revoked.body.card.sections.map(s=>s.editable),[false,false]);
  const staleAfterRevoke=await tools.run('dfy_role_write',{version:resumedWrite.version,section:s2,text:TEXT});
  assert.equal(staleAfterRevoke.ok,false);
  assert.match(staleAfterRevoke.error,/重新读取/);
  const freshAfterRevoke=await tools.run('dfy_role_write',{version:revoked.body.version,section:s2,text:TEXT});
  assert.equal(freshAfterRevoke.ok,false);
  assert.match(freshAfterRevoke.error,/章节未授权/);
  const finalRead=await tools.run('dfy_role_read');
  assert.equal(finalRead.card.revision,9);
  assert.deepEqual(finalRead.card.sections.map(s=>s.editable),[false,false]);

  // D3.4 投递策略与 confirmed 独立：打开插件投递后 provider 为 plugin，但尚无宿主确认回执。
  const enabled=await f.request({body:{action:'injection',version:finalRead.version,enabled:true}});
  assert.equal(enabled.statusCode,200);
  assert.deepEqual(enabled.body.policy,{enabled:true,bridge:'absent',provider:'plugin',conflict:false});
  assert.equal(enabled.body.confirmed,null);
  assert.equal(enabled.body.card.revision,9);
  const delivery=f.facade.role.delivery();
  assert.equal(delivery.ok,true);
  assert.equal(delivery.policy.provider,'plugin');
  assert.equal(delivery.card.id,created.body.card.id);
  assert.equal(f.facade.role.delivery().policy.provider,'plugin');
});

test('C03 concurrent edits have one winner; selection, stale token and pause stay scoped',async t=>{
  const f=fixture(t);
  const agent={id:'chat-a'};
  const tools=mountTools(f,agent);
  const opened=await f.request({body:{action:'read'}});
  const first=await f.request({body:{action:'create',version:opened.body.version,name:'甲卡',
    sections:[{title:'身份',text:'甲一',editable:false},{title:'近况',text:'甲二',editable:false}]}});
  const secondCard=await f.request({body:{action:'create',version:first.body.version,name:'乙卡',
    sections:[{title:'身份',text:'乙一',editable:false},{title:'近况',text:'乙二',editable:false}]}});
  assert.equal(secondCard.statusCode,200);
  const a=first.body,b=secondCard.body;
  const selected=await f.request({body:{action:'select',version:b.version,id:a.card.id}});
  assert.equal(selected.statusCode,200);
  assert.equal(selected.body.card.id,a.card.id);
  const granted=await f.request({body:{action:'edit',version:selected.body.version,name:'甲卡',
    sections:selected.body.card.sections.map((s,i)=>({...s,editable:i===1}))}});
  assert.equal(granted.statusCode,200);
  assert.equal(granted.body.card.id,a.card.id);
  const [aFixed,aStyle]=granted.body.card.sections.map(s=>s.id);
  assert.ok(aFixed&&aStyle);
  const files=roleFiles(f);
  const beforeConcurrent=fs.readFileSync(files.file);
  const version=granted.body.version;
  const sectionsA=granted.body.card.sections;
  const editTo=marker=>f.request({body:{action:'edit',version,name:'甲卡',
    sections:sectionsA.map((s,i)=>({...s,text:i===0?marker:s.text}))}});
  const [one,two]=await Promise.all([editTo('甲一·并发一'),editTo('甲一·并发二')]);
  assert.deepEqual([one.statusCode,two.statusCode].sort(),[200,400]);
  const winner=one.statusCode===200?one:two;
  const loser=one.statusCode===200?two:one;
  assert.equal(loser.body.ok,false);
  assert.match(loser.body.error,/重新读取/);
  const winnerText=winner.body.card.sections[0].text;
  assert.ok(['甲一·并发一','甲一·并发二'].includes(winnerText));
  const loserMarker=winnerText==='甲一·并发一'?'甲一·并发二':'甲一·并发一';
  const afterConcurrent=fs.readFileSync(files.file);
  assert.equal(JSON.parse(afterConcurrent).db.cards.find(c=>c.id===a.card.id).history.length,3);
  assert.equal(afterConcurrent.toString().includes(loserMarker),false);
  // 替换前的有效库保留在 .bak（即并发前的内容）。
  assert.ok(fs.readFileSync(files.bak).equals(beforeConcurrent));
  // 并发赢家之后，输家令牌仍不能写；工具读到赢家结果。
  const [,aWinnerStyle]=winner.body.card.sections.map(s=>s.id);
  assert.equal(aWinnerStyle,aStyle);
  const afterRead=await tools.run('dfy_role_read');
  assert.equal(afterRead.card.id,a.card.id);
  assert.equal(afterRead.card.sections[0].text,winnerText);
  assert.equal(afterRead.card.sections[1].text,'甲二');
  assert.equal((await tools.run('dfy_role_write',{version,section:aStyle,text:TEXT})).ok,false);

  // 切到乙卡：旧令牌、甲卡节 ID、乙卡自己的节都按各自规则拒绝。
  const switched=await f.request({body:{action:'select',version:winner.body.version,id:b.card.id}});
  assert.equal(switched.statusCode,200);
  assert.equal(switched.body.card.id,b.card.id);
  assert.deepEqual(switched.body.card.sections.map(s=>[s.title,s.text]),[['身份','乙一'],['近况','乙二']]);
  assert.deepEqual(switched.body.card.sections.map(s=>s.editable),[false,false]);
  const [bFixed,bStyle]=switched.body.card.sections.map(s=>s.id);
  assert.notEqual(bStyle,aStyle);
  const oldToken=await tools.run('dfy_role_write',{version,section:aStyle,text:TEXT});
  assert.equal(oldToken.ok,false);
  assert.match(oldToken.error,/重新读取/);
  const crossCard=await tools.run('dfy_role_write',{version:switched.body.version,section:aStyle,text:TEXT});
  assert.equal(crossCard.ok,false);
  assert.match(crossCard.error,/章节未授权/);
  const notGranted=await tools.run('dfy_role_write',{version:switched.body.version,section:bStyle,text:TEXT});
  assert.equal(notGranted.ok,false);
  assert.match(notGranted.error,/章节未授权/);
  assert.equal(JSON.parse(fs.readFileSync(files.file)).db.active,b.card.id);

  // 暂停不等于删除授权：暂停中拒写，恢复后可写；授权未变。
  const grantedB=await f.request({body:{action:'edit',version:switched.body.version,name:'乙卡',
    sections:switched.body.card.sections.map(s=>({...s,editable:s.id===bStyle}))}});
  assert.deepEqual(grantedB.body.card.sections.map(s=>s.editable),[false,true]);
  const paused=await f.request({body:{action:'pause',version:grantedB.body.version,paused:true}});
  assert.equal(paused.body.paused,true);
  assert.equal(paused.body.card.sections.find(s=>s.id===bStyle).editable,true);
  const duringPause=await tools.run('dfy_role_write',{version:paused.body.version,section:bStyle,text:TEXT});
  assert.equal(duringPause.ok,false);
  assert.match(duringPause.error,/暂停/);
  const resumed=await f.request({body:{action:'pause',version:paused.body.version,paused:false}});
  assert.equal(resumed.body.card.sections.find(s=>s.id===bStyle).editable,true);
  const wrote=await tools.run('dfy_role_write',{version:resumed.body.version,section:bStyle,text:TEXT});
  assert.equal(wrote.ok,true);
  assert.equal(wrote.card.id,b.card.id);
  assert.equal(wrote.card.sections.find(s=>s.id===bStyle).text,TEXT);
  assert.equal(wrote.card.sections.find(s=>s.id===aStyle)?.text,undefined);
  assert.equal(wrote.card.sections.find(s=>s.id===aFixed)?.text,undefined);
  assert.equal(JSON.parse(fs.readFileSync(files.file)).db.cards.find(c=>c.id===a.card.id)
    .history.at(-1).sections[0].text,winnerText);
  // 候选卡表只属于用户面板；工具读不到。
  assert.equal('choices' in wrote,false);
  assert.equal('policy' in wrote,false);
  assert.equal(switched.body.choices.length,2);
});

test('C04 panel admission, request shape, read-only filters and revocation fail closed',async t=>{
  const f=fixture(t);
  const opened=await f.request({body:{action:'read'}});
  const created=await f.request({body:{action:'create',version:opened.body.version,name:'样卡',
    sections:[{title:'身份',text:'甲'.repeat(60),editable:false},{title:'近况',text:'乙'.repeat(60),editable:true}]}});
  assert.equal(created.statusCode,200);
  const edited=await f.request({body:{action:'edit',version:created.body.version,name:'样卡',
    sections:created.body.card.sections.map(s=>({...s,text:s.id===created.body.card.sections[1].id?TEXT:s.text}))}});
  assert.equal(edited.statusCode,200);
  const version=edited.body.version;
  const [s1,s2]=edited.body.card.sections.map(s=>s.id);
  const files=roleFiles(f);
  const bytes=fs.readFileSync(files.file);
  const rejected=(res,status,text)=>{
    assert.equal(res.statusCode,status);
    assert.equal(res.body.ok,false);
    if(text!==undefined)assert.equal(res.body.error,text);
    assert.doesNotMatch(JSON.stringify(res.body),/甲甲甲|乙乙乙/);
  };

  rejected(await f.request({body:{action:'read'},admission:()=>undefined}),503,'DSH 连接服务尚未就绪');
  rejected(await f.request({body:{action:'read'},admission:()=>'unavailable'}),503,'DSH 连接服务尚未就绪');
  rejected(await f.request({body:{action:'read'},admission:()=>401}),401,'DSH 登录已失效，请重新打开桌面端');
  rejected(await f.request({body:{action:'read'},admission:()=>403}),403,'DSH 未接受设置页请求来源');
  rejected(await f.request({body:{action:'read'},peer:'10.0.0.7'}),403,'只接受本机请求');
  rejected(await f.request({body:{action:'read'},pathname:'/api/dfy-memory/roles'}),403,'未授权或绑定已失效');
  rejected(await f.request({body:{action:'read'},pathname:'/api/dfy-memory/roles',
    headers:{'x-dfy-panel':'settings'}}),403,'请使用已绑定且可写的设置面板');
  rejected(await f.request({body:{action:'read'},headers:{'content-type':'text/plain'}}),415,'设置写入需要 JSON 请求');
  rejected(await f.request({method:'GET',pathname:'/api/dfy-memory/panel/roles'}),403,'请使用已绑定且可写的设置面板');
  rejected(await f.request({body:'{"action":'}),400,'请求过大或格式错误');
  rejected(await f.request({body:JSON.stringify({action:'read',pad:'x'.repeat(520*1024)})}),400,'请求过大或格式错误');
  assert.ok(fs.readFileSync(files.file).equals(bytes));

  // 只读模式：面板 read/diff 可用，写操作 403；工具注册期过滤掉写工具。
  const roRead=await f.request({body:{action:'read'},readOnly:true});
  assert.equal(roRead.statusCode,200);
  assert.equal(roRead.body.readOnly,true);
  assert.equal(roRead.body.card.id,created.body.card.id);
  const roDiff=await f.request({body:{action:'diff',version:roRead.body.version,revision:1},readOnly:true});
  assert.equal(roDiff.statusCode,200);
  assert.equal(roDiff.body.ok,true);
  assert.deepEqual(roDiff.body.changes.map(c=>c.id),[s2]);
  rejected(await f.request({body:{action:'edit',version:roRead.body.version,name:'样卡',
    sections:roRead.body.card.sections},readOnly:true}),403,'只读模式不可修改角色卡');
  rejected(await f.request({body:{action:'pause',version:roRead.body.version,paused:true},readOnly:true}),
    403,'只读模式不可修改角色卡');
  rejected(await f.request({body:{action:'write',version:roRead.body.version,section:s2,text:TEXT},readOnly:true}),
    403,'只读模式不可修改角色卡');
  assert.ok(fs.readFileSync(files.file).equals(bytes));

  const agent={id:'chat-a'};
  const normal=mountTools(f,agent);
  const ro=mountTools(f,agent,{readOnlyTools:true,readOnlyFacade:true});
  assert.equal(normal.specs.has('dfy_role_write'),true);
  assert.deepEqual([...ro.specs.keys()].filter(name=>name.startsWith('dfy_role_')).sort(),
    ['dfy_role_diff','dfy_role_read']);
  const roList=await ro.run('dfy_role_read');
  assert.equal(roList.ok,true);
  const roDiffTool=await ro.run('dfy_role_diff',{version:roList.version,revision:1});
  assert.equal(roDiffTool.ok,true);
  assert.deepEqual(roDiffTool.changes.map(c=>c.id),[s2]);
  const roWrite=f.make(true).role.tool({action:'write',version:roList.version,section:s2,text:TEXT});
  assert.equal(roWrite.ok,false);
  const roPanelEdit=await f.request({body:{action:'edit',version,name:'样卡',
    sections:edited.body.card.sections},readOnlyTools:true});
  assert.equal(roPanelEdit.statusCode,400);
  assert.ok(fs.readFileSync(files.file).equals(bytes));

  // 读体途中换绑：403；旧工具、旧会话、办公与独处都不可用。
  const edit={action:'edit',version,name:'样卡',
    sections:edited.body.card.sections.map(s=>({...s,text:s.id===s1?'甲'.repeat(59)+'丙':s.text}))};
  let changed=false;
  const during=await f.request({body:edit,during:()=>{
    changed=true;
    f.binding.change('chat-b',f.binding.read().revision);
  }});
  assert.equal(changed,true);
  rejected(during,403,'绑定已变更');
  assert.ok(fs.readFileSync(files.file).equals(bytes));
  assert.deepEqual(await normal.run('dfy_role_read'),{ok:false,message:'会话未授权'});
  assert.deepEqual(await normal.run('dfy_role_write',{version,section:s2,text:TEXT}),{ok:false,message:'会话未授权'});
  assert.equal(f.binding.authorize({id:'chat-a'}),null);
  assert.equal(f.binding.authorize({'id':'office'}),null);
  const retiredOld=mountTools(f,{id:'chat-a'});
  assert.equal(retiredOld.allow,null);
  assert.equal(retiredOld.specs.size,0);
  const office=mountTools(f,{id:'office'});
  assert.equal(office.allow,null);
  assert.equal(office.specs.size,0);

  const fresh=mountTools(f,{id:'chat-b'});
  assert.ok(fresh.allow);
  const freshRead=await fresh.run('dfy_role_read');
  assert.equal(freshRead.ok,true);
  assert.equal(freshRead.card.id,created.body.card.id);
  assert.equal(freshRead.card.sections.find(s=>s.id===s2).text,TEXT);
  assert.equal(freshRead.card.sections.find(s=>s.id===s1).text,'甲'.repeat(60));
  assert.deepEqual(await fresh.specs.get('dfy_role_read').execute({},{agent:{id:'office'}}),
    {ok:false,message:'会话未授权'});
  assert.deepEqual(await fresh.specs.get('dfy_role_read').execute({},{agent:{id:'chat-b',session:{header:{agentPreset:'dfy-reflect'}}}}),
    {ok:false,message:'会话未授权'});
  assert.deepEqual(await fresh.specs.get('dfy_role_read').execute({},{agent:{id:'chat-b',session:{id:'chat-c'}}}),
    {ok:false,message:'会话未授权'});

  // 拒绝不产生新副本、额外注入或私有凭据；日志只含状态与计数。
  assert.deepEqual(fs.readdirSync(files.root,{recursive:true}).map(String).sort(),
    [files.names[0],files.names[0].replace(/\.json$/,'.bak'),'versions'].sort());
  const delivery=f.facade.role.delivery();
  assert.deepEqual(delivery.policy,{provider:'none'});
  assert.equal('card' in delivery,false);
  const logs=JSON.stringify(f.trace);
  assert.doesNotMatch(logs,/甲甲甲|乙乙乙/);
  assert.equal(logs.includes(f.binding.read().grant),false);
  assert.equal(logs.includes('甲'.repeat(60)),false);
  // 解绑后：面板与任何已注册工具都拒绝。
  f.binding.change(null,f.binding.read().revision);
  const unbound=await f.request({body:{action:'read'}});
  rejected(unbound,403,'请使用已绑定且可写的设置面板');
  assert.deepEqual(await fresh.run('dfy_role_read'),{ok:false,message:'会话未授权'});
});

test('C05 pinned publication through tools, idempotent replay, rejected proofs and separate rollbacks',async t=>{
  const f=fixture(t);
  const agent={id:'chat-a'};
  const tools=mountTools(f,agent);
  const opened=await f.request({body:{action:'read'}});
  const image=path.join(f.dir,'example.png');
  fs.writeFileSync(image,PNG);
  const {file}=f.facade.works.saveImage({source:image,title:'example',project:'images'});
  const p=f.facade.personal;
  const appearance=p.save({category:'appearance',title:'一图',description:'私密图注',workFile:file}).item;
  const draft=p.save({category:'cards',title:'自述',text:'旧稿开头\n'+TEXT+'\n旧稿结尾'}).item;
  const second=p.save({id:draft.id,expectedVersion:1,text:'第二版正文'.repeat(12)}).item;
  assert.equal(second.version,2);
  assert.ok(p.manage({action:'prefer',id:draft.id,expectedVersion:2}).ok);
  fs.mkdirSync(path.join(f.bridgeRoot,'roles'),{recursive:true});
  const bridgeFile=path.join(f.bridgeRoot,'roles','current.md');
  fs.writeFileSync(bridgeFile,'## 固定\nBridge 不理插件发布\n');
  const bridgeBefore=fs.readFileSync(bridgeFile);

  const created=await f.request({body:{action:'create',version:opened.body.version,name:'正式卡',
    sections:[{title:'身份',text:'甲'.repeat(60),editable:false},{title:'近况',text:'乙'.repeat(60),editable:true}]}});
  assert.equal(created.statusCode,200);
  const switched=await f.request({body:{action:'injection',version:created.body.version,enabled:true}});
  assert.equal(switched.statusCode,200);
  assert.equal(switched.body.policy.provider,'plugin');
  const cardId=created.body.card.id;
  const [fixed,style]=switched.body.card.sections.map(s=>s.id);
  const originalFixed=switched.body.card.sections.find(s=>s.id===fixed).text;

  const base={version:switched.body.version,section:style,
    publish:{cardId,id:draft.id,version:1,excerpt:TEXT,images:[{id:appearance.id,version:1}]}};
  const preview=await tools.run('dfy_role_diff',base);
  assert.equal(preview.ok,true);
  assert.equal(preview.section,style);
  assert.equal(preview.revision,1);
  assert.equal(preview.before,'乙'.repeat(60));
  assert.equal(preview.after,TEXT);
  assert.equal(preview.previousPublication,undefined);
  assert.equal(preview.published.source.id,draft.id);
  assert.equal(preview.published.source.version,1);
  assert.equal(preview.published.source.title,'自述');
  assert.deepEqual(preview.published.images.map(x=>[x.id,x.version]),[[appearance.id,1]]);
  assert.equal(preview.raw,undefined);

  const commit={...base,action:'publish',proof:preview.proof};
  const written=await tools.run('dfy_role_write',commit);
  assert.equal(written.ok,true);
  assert.equal(written.card.revision,3);
  const published=written.card.sections.find(s=>s.id===style);
  assert.equal(published.text,TEXT);
  assert.equal(published.editable,true);
  assert.equal(published.published.source.id,draft.id);
  assert.equal(published.published.source.version,1);
  assert.deepEqual(published.published.images.map(x=>[x.id,x.version]),[[appearance.id,1]]);
  assert.equal(written.card.sections.find(s=>s.id===fixed).text,originalFixed);
  assert.equal(written.card.sections.find(s=>s.id===fixed).published,undefined);
  const rendered=renderRoleBody(written.card.sections);
  assert.ok(rendered.includes(TEXT));
  assert.doesNotMatch(rendered,/私密图注|旧稿开头|旧稿结尾|第二版正文|一图|example|images/);
  assert.doesNotMatch(JSON.stringify(written),/私密图注|旧稿开头|第二版正文/);
  const formalBytes=fs.readFileSync(roleFiles(f).file);

  // 同一请求紧接着重放：幂等，不增加修订。
  const replay=await tools.run('dfy_role_write',commit);
  assert.equal(replay.ok,true);
  assert.equal(replay.unchanged,true);
  assert.equal(replay.version,written.version);
  assert.equal(replay.card.revision,3);
  assert.equal(replay.history.length,2);
  assert.ok(fs.readFileSync(roleFiles(f).file).equals(formalBytes));

  // 首选变化不改变证明、正式卡字节或令牌；恢复 P1 旧稿也不动正式卡。
  const another=p.save({category:'cards',title:'另一张',text:'另一张正文'.repeat(12)}).item;
  assert.ok(p.manage({action:'prefer',id:another.id,expectedVersion:1}).ok);
  const afterPrefer=await tools.run('dfy_role_read');
  assert.equal(afterPrefer.version,written.version);
  assert.ok(fs.readFileSync(roleFiles(f).file).equals(formalBytes));
  const previewAgain=await tools.run('dfy_role_diff',{...base,version:afterPrefer.version});
  assert.equal(previewAgain.ok,true);
  // 再次改首选（当前令牌不变）不改变同一来源版本的证明。
  assert.ok(p.manage({action:'prefer',id:draft.id,expectedVersion:2}).ok);
  const previewThird=await tools.run('dfy_role_diff',{...base,version:afterPrefer.version});
  assert.equal(previewThird.ok,true);
  assert.equal(previewThird.proof,previewAgain.proof);
  assert.notEqual(previewThird.proof,preview.proof);
  assert.ok(fs.readFileSync(roleFiles(f).file).equals(formalBytes));
  assert.ok(p.manage({action:'restore',id:draft.id,expectedVersion:2,version:1}).ok);
  assert.equal(p.read({id:draft.id}).item.version,3);
  const afterP1Restore=await tools.run('dfy_role_read');
  assert.equal(afterP1Restore.version,written.version);
  assert.equal(afterP1Restore.card.sections.find(s=>s.id===style).published.source.version,1);
  assert.ok(fs.readFileSync(roleFiles(f).file).equals(formalBytes));

  // 非法证明：误用其他卡 ID、换 proof、换图后沿用旧 proof、撤权。
  const wrongCard=await tools.run('dfy_role_diff',{...base,publish:{...base.publish,cardId:'another-card'}});
  assert.equal(wrongCard.ok,false);
  assert.match(wrongCard.error,/目标卡已变化/);
  const wrongProof=await tools.run('dfy_role_write',{...commit,proof:'0'.repeat(64)});
  assert.equal(wrongProof.ok,false);
  assert.match(wrongProof.error,/重新预览/);
  const image2=p.save({id:appearance.id,expectedVersion:1,description:'第二版图注'}).item;
  assert.equal(image2.version,2);
  const base2={...base,version:afterP1Restore.version,publish:{...base.publish,images:[{id:appearance.id,version:2}]}};
  const preview2=await tools.run('dfy_role_diff',base2);
  assert.equal(preview2.ok,true);
  assert.notEqual(preview2.proof,preview.proof);
  const mixProof=await tools.run('dfy_role_write',{...base2,action:'publish',proof:preview.proof});
  assert.equal(mixProof.ok,false);
  assert.match(mixProof.error,/重新预览/);
  const revoked=await f.request({body:{action:'edit',version:afterP1Restore.version,name:'正式卡',
    sections:afterP1Restore.card.sections.map(s=>({...s,editable:s.id===style?false:s.editable}))}});
  assert.equal(revoked.statusCode,200);
  assert.equal(revoked.body.card.sections.find(s=>s.id===style).editable,false);
  const revokedBytes=fs.readFileSync(roleFiles(f).file);
  const blockedPreview=await tools.run('dfy_role_diff',base);
  assert.equal(blockedPreview.ok,false);
  assert.match(blockedPreview.error,/章节未授权/);
  const blockedCommit=await tools.run('dfy_role_write',commit);
  assert.equal(blockedCommit.ok,false);
  assert.match(blockedCommit.error,/章节未授权/);
  assert.equal((await tools.run('dfy_role_read')).card.revision,4);
  assert.ok(fs.readFileSync(roleFiles(f).file).equals(revokedBytes));
  const regranted=await f.request({body:{action:'edit',version:revoked.body.version,name:'正式卡',
    sections:revoked.body.card.sections.map(s=>({...s,editable:s.id===style?true:s.editable}))}});
  assert.equal(regranted.statusCode,200);
  const staleProof=await tools.run('dfy_role_write',commit);
  assert.equal(staleProof.ok,false);
  assert.match(staleProof.error,/重新读取/);

  // 单节恢复保留当前权限：先把本来不可改的固定节授权为 true，再见证恢复不替换它。
  const widened=await f.request({body:{action:'edit',version:regranted.body.version,name:'正式卡',
    sections:regranted.body.card.sections.map(s=>({...s,editable:true}))}});
  assert.equal(widened.statusCode,200);
  const restored=await tools.run('dfy_role_write',{version:widened.body.version,section:style,revision:1});
  assert.equal(restored.ok,true);
  assert.equal(restored.card.revision,7);
  assert.deepEqual(restored.card.sections.map(s=>[s.id,s.text,s.editable]),
    [[fixed,originalFixed,true],[style,'乙'.repeat(60),true]]);

  // 整卡恢复按用户明确确认带回历史章节与历史权限。
  const whole=await f.request({body:{action:'restoreCard',version:restored.version,revision:1}});
  assert.equal(whole.statusCode,200);
  assert.equal(whole.body.card.revision,8);
  assert.deepEqual(whole.body.card.sections.map(s=>[s.id,s.text,s.editable]),
    [[fixed,originalFixed,false],[style,'乙'.repeat(60),true]]);

  // 独立回退：投递开关、Bridge 文件、P1 档案都未随正式卡变化。
  assert.ok(fs.readFileSync(bridgeFile).equals(bridgeBefore));
  assert.equal(whole.body.policy.enabled,true);
  assert.equal(whole.body.policy.provider,'plugin');
  assert.equal(f.facade.role.delivery().policy.provider,'plugin');
  assert.equal(p.read({id:draft.id}).item.version,3);
  assert.equal(p.read({id:appearance.id}).item.version,2);
  assert.equal(JSON.parse(formalBytes).db.injectEnabled,true);
});
