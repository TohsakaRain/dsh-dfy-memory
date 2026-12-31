import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {Readable} from 'node:stream';
import {createStateOverviewWriter} from '../lib/state-overview-writer.js';
import {createBinding} from '../lib/session-binding.js';
import {resolvePaths} from '../lib/data-paths.js';
import {handlePostPaths} from '../lib/web-paths.mjs';
import * as plugin from '../index.js';

const sha=buffer=>createHash('sha256').update(buffer).digest('hex');
function sandbox(t){
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'dfy-m9-writer-'));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  const bindingFile=path.join(root,'binding.json');
  const binding=createBinding({bindingFile});
  binding.change('chat-a',0);
  let now=new Date(2031,4,4,12,0,0).getTime();
  const stateDir=path.join(root,'state');
  const logs=[];
  const clock=()=>now;
  const make=options=>createStateOverviewWriter({stateDir,binding,emotionMode:'legacy',clock,log:msg=>logs.push(msg),...options});
  return {root,binding,bindingFile,stateDir,clock,logs,make,advance:m=>{now+=m*60000;}};
}
const write=(file,finder)=>{
  const value=finder;
  fs.writeFileSync(file,JSON.stringify(value));
};
function validOwnMarkdown(bytes){
  const text=bytes.toString('utf8');
  const cut=text.lastIndexOf('\n<!-- dfy-emotion-sha256:');
  if(cut<0)return null;
  const markdown=text.slice(0,cut+1);
  const match=/^<!-- dfy-emotion-sha256:([0-9a-f]{64}) -->\n$/.exec(text.slice(cut+1));
  if(!match||sha(Buffer.from(markdown,'utf8'))!==match[1])return null;
  return markdown;
}
const tmpFiles=dir=>fs.readdirSync(dir).filter(name=>name.endsWith('.tmp'));

test('C20 writer creates emotion.md on start, follows business changes on the 30s timer and waits for a missing directory',t=>{
  const s=sandbox(t);
  t.mock.timers.enable({apis:['setInterval']});
  fs.mkdirSync(s.stateDir);
  const writer=s.make();
  const stop=writer.start();
  t.after(()=>stop());
  const target=path.join(s.stateDir,'emotion.md');
  assert.ok(fs.existsSync(target));
  let bytes=fs.readFileSync(target);
  let markdown=validOwnMarkdown(bytes);
  assert.ok(markdown&&markdown.startsWith('<!-- dfy-emotion-overview:v1 -->\n<a id="top"></a>\n# 当前状态\n'));
  assert.ok(validOwnMarkdown(bytes));
  assert.deepEqual([...new Set(s.logs)],[]);
  // 业务写入新承诺：最迟下一轮反映。
  write(path.join(s.stateDir,'commitments.json'),{version:1,items:[{id:'p',text:'SECRET',kind:'daily',completed:1,total:2}],history:[]});
  s.advance(1);
  t.mock.timers.tick(30000);
  bytes=fs.readFileSync(target);
  markdown=validOwnMarkdown(bytes);
  assert.match(markdown,/活跃 1 项 · 当前应做 1 项/);
  assert.match(markdown,/已完成 1\/2 次/);
  // 删除生成的派生文件后，下一轮重建。
  fs.rmSync(target);
  s.advance(1);
  t.mock.timers.tick(30000);
  assert.ok(fs.existsSync(target));
  assert.ok(validOwnMarkdown(fs.readFileSync(target)));
  // 目录不存在：不创建目录、不写文件，等业务建立后恢复。
  const missing=sandbox(t);
  const writer2=missing.make();
  assert.equal(writer2.tick(),'skipped');
  assert.equal(fs.existsSync(missing.stateDir),false);
  fs.mkdirSync(missing.stateDir);
  assert.equal(writer2.tick(),'written');
  assert.ok(fs.existsSync(path.join(missing.stateDir,'emotion.md')));
  // 路径优先级：默认、config、环境变量各自只落在解析出的 stateDir。
  const base=sandbox(t);
  const dataRoot=path.join(base.root,'data');
  const custom=path.join(base.root,'custom-state');
  const envState=path.join(base.root,'env-state');
  assert.equal(resolvePaths({dataRoot}).stateDir,path.join(dataRoot,'state'));
  assert.equal(resolvePaths({dataRoot,stateDir:custom}).stateDir,custom);
  const prior=process.env.DFY_STATE_DIR;
  process.env.DFY_STATE_DIR=envState;
  try{
    assert.equal(resolvePaths({dataRoot,stateDir:custom}).stateDir,envState);
  }finally{
    if(prior===undefined)delete process.env.DFY_STATE_DIR;else process.env.DFY_STATE_DIR=prior;
  }
  for(const mode of ['default','config','env']){
    const box=sandbox(t);
    const modeRoot=path.join(box.root,'data');
    let dir;
    if(mode==='default') dir=resolvePaths({dataRoot:modeRoot}).stateDir;
    else if(mode==='config') dir=resolvePaths({dataRoot:modeRoot,stateDir:path.join(box.root,'custom-state')}).stateDir;
    else{
      const previous=process.env.DFY_STATE_DIR;
      process.env.DFY_STATE_DIR=path.join(box.root,'env-state');
      try{dir=resolvePaths({dataRoot:modeRoot}).stateDir;}
      finally{if(previous===undefined)delete process.env.DFY_STATE_DIR;else process.env.DFY_STATE_DIR=previous;}
    }
    fs.mkdirSync(dir,{recursive:true});
    const w=createStateOverviewWriter({stateDir:dir,binding:box.binding,emotionMode:'legacy',clock:box.clock});
    assert.equal(w.tick(),'written');
    assert.ok(fs.existsSync(path.join(dir,'emotion.md')));
    const files=fs.readdirSync(box.root,{recursive:true}).map(String).filter(name=>name.split(/[\\/]/).pop()==='emotion.md');
    assert.equal(files.length,1,mode+' 只应在解析出的 stateDir 生成');
  }
});

test('C21 lock, no-op minutes, stale lock recovery and changed source or binding during publish are discarded',t=>{
  const s=sandbox(t);
  fs.mkdirSync(s.stateDir);
  const target=path.join(s.stateDir,'emotion.md'),lock=path.join(s.stateDir,'emotion.md.lock');
  const first=s.make(),second=s.make();
  assert.equal(first.tick(),'written');
  assert.equal(second.tick(),'unchanged');
  // 活跃锁：跳过，不清别人的锁。
  fs.writeFileSync(lock,String(process.pid));
  const before=fs.readFileSync(target);
  assert.equal(second.tick(),'skipped');
  assert.ok(fs.existsSync(lock));
  assert.equal(fs.readFileSync(path.join(s.stateDir,'emotion.md.lock'),'utf8'),String(process.pid));
  assert.ok(fs.readFileSync(target).equals(before));
  fs.rmSync(lock);
  // 失效锁按现有 acquire 机制回收，下一次才能写。
  fs.writeFileSync(lock,'999999999');
  assert.equal(first.tick(),'skipped');
  assert.equal(fs.existsSync(lock),false);
  assert.equal(first.tick(),'unchanged');
  // 时间前进但可见内容不变：不改文件时间。
  const statBefore=fs.lstatSync(target).mtimeMs;
  s.advance(1);
  assert.equal(first.tick(),'unchanged');
  assert.equal(fs.lstatSync(target).mtimeMs,statBefore);
  // 到点提醒变化可见后重写。
  const dueAt=s.clock()+30000;
  write(path.join(s.stateDir,'commitments.json'),{version:1,items:[{id:'p',text:'SECRET',kind:'once',dueAt,notifiedAt:0}],history:[]});
  assert.equal(first.tick(),'written');
  const beforeDue=fs.readFileSync(target);
  assert.match(validOwnMarkdown(beforeDue),/到点待提醒 0 项/);
  s.advance(1);
  assert.equal(first.tick(),'written');
  assert.match(validOwnMarkdown(fs.readFileSync(target)),/到点待提醒 1 项/);
  // 临时文件写入后源变化：整轮放弃，目标不动；下一轮只发布最新快照。
  const realWrite=fs.writeFileSync;
  let hook=true;
  const beforeRace=fs.readFileSync(target);
  write(path.join(s.stateDir,'commitments.json'),{version:1,items:[{id:'a',text:'SECRET',kind:'once'}],history:[]});
  const method=t.mock.method(fs,'writeFileSync',(file,value,...rest)=>{
    realWrite(file,value,...rest);
    if(hook&&typeof file==='string'&&/emotion\.md\..*\.tmp$/.test(file)){
      hook=false;
      write(path.join(s.stateDir,'commitments.json'),{version:1,items:[
        {id:'a',text:'SECRET',kind:'once',dueAt:0,notifiedAt:0},
        {id:'b',text:'SECRET',kind:'daily',completed:0},
      ],history:[]});
    }
  });
  assert.equal(first.tick(),'skipped');
  method.mock.restore();
  assert.ok(fs.readFileSync(target).equals(beforeRace));
  assert.deepEqual(tmpFiles(s.stateDir),[]);
  assert.equal(first.tick(),'written');
  const latest=fs.readFileSync(target);
  assert.match(validOwnMarkdown(latest),/活跃 2 项/);
  assert.equal(latest.toString('utf8').split('<!-- dfy-emotion-sha256:').length,2);
  // 写入期间换绑：同样放弃旧绑定结果。
  const beforeRebind=fs.readFileSync(target);
  write(path.join(s.stateDir,'commitments.json'),{version:1,items:[{id:'a',text:'SECRET',kind:'once'},
    {id:'b',text:'SECRET',kind:'daily'},{id:'c',text:'SECRET',kind:'weekly',nextDay:'2031-05-09'}],history:[]});
  let armed=true;
  const hook2=t.mock.method(fs,'writeFileSync',(file,value,...rest)=>{
    realWrite(file,value,...rest);
    if(armed&&typeof file==='string'&&/emotion\.md\..*\.tmp$/.test(file)){
      armed=false;
      s.binding.change('chat-b',s.binding.read().revision);
    }
  });
  assert.equal(first.tick(),'skipped');
  hook2.mock.restore();
  assert.ok(fs.readFileSync(target).equals(beforeRebind));
  assert.deepEqual(tmpFiles(s.stateDir),[]);
});

test('C22 user files, edits, unknown markers, links and write failures keep the previous target intact',t=>{
  const s=sandbox(t);
  fs.mkdirSync(s.stateDir);
  const target=path.join(s.stateDir,'emotion.md');
  // 用户同名文档。
  fs.writeFileSync(target,'我的手工文档\n');
  const writer=s.make();
  assert.equal(writer.tick(),'skipped');
  assert.equal(fs.readFileSync(target,'utf8'),'我的手工文档\n');
  assert.equal(writer.tick(),'skipped');
  assert.equal(s.logs.filter(line=>/目标已被修改|目标不是可更新/.test(line)).length,0,'路径和内容冲突不写日志');
  // 正常生成后手工改一个字符：校验不过即保留。
  fs.rmSync(target);
  assert.equal(writer.tick(),'written');
  const generated=fs.readFileSync(target,'utf8');
  fs.writeFileSync(target,generated.replace('当前状态','被改过的状态'));
  assert.equal(writer.tick(),'skipped');
  assert.ok(fs.readFileSync(target,'utf8').includes('被改过的状态'));
  // 未知标记 / 大目标 / 目录 / 链接。
  fs.writeFileSync(target,'<!-- dfy-emotion-overview:v2 -->\n# 当前状态\n');
  assert.equal(writer.tick(),'skipped');
  assert.ok(fs.readFileSync(target,'utf8').startsWith('<!-- dfy-emotion-overview:v2 -->'));
  fs.writeFileSync(target,'<!-- dfy-emotion-overview:v1 -->\n'+'x'.repeat(300*1024));
  assert.equal(writer.tick(),'skipped');
  assert.equal(fs.statSync(target).size,Buffer.byteLength('<!-- dfy-emotion-overview:v1 -->\n')+300*1024);
  fs.rmSync(target);fs.mkdirSync(target);
  assert.equal(writer.tick(),'skipped');
  assert.ok(fs.statSync(target).isDirectory());
  fs.rmdirSync(target);
  const shadow=path.join(s.stateDir,'shadow.md');
  fs.writeFileSync(shadow,'shadow');
  let symlink=false;
  try{fs.symlinkSync(shadow,target,'file');symlink=true;}catch{}
  if(symlink){
    assert.equal(writer.tick(),'skipped');
    assert.ok(fs.lstatSync(target).isSymbolicLink());
    fs.unlinkSync(target);
  }
  // 恢复可识别的自有文件后只发布一份完整新内容。
  assert.equal(writer.tick(),'written');
  assert.ok(validOwnMarkdown(fs.readFileSync(target)));
  // 首次发布被抢占：保留竞争者。
  const fresh=sandbox(t);
  fs.mkdirSync(fresh.stateDir);
  const freshTarget=path.join(fresh.stateDir,'emotion.md');
  let first=true;
  const realLink=fs.linkSync;
  const linkHook=t.mock.method(fs,'linkSync',(from,to)=>{
    if(first&&to===freshTarget){first=false;fs.writeFileSync(to,'competitor-file');const e=Error();e.code='EEXIST';throw e;}
    return realLink(from,to);
  });
  assert.equal(fresh.make().tick(),'skipped');
  linkHook.mock.restore();
  assert.equal(fs.readFileSync(freshTarget,'utf8'),'competitor-file');
  assert.deepEqual(tmpFiles(fresh.stateDir),[]);
  // 写入失败与改名失败：旧目标完好，故障解除后恢复。
  const old=fs.readFileSync(target);
  let failWrite=true;
  const realWrite2=fs.writeFileSync;
  const writeHook=t.mock.method(fs,'writeFileSync',(file,value,...rest)=>{
    if(failWrite&&typeof file==='string'&&/emotion\.md\..*\.tmp$/.test(file)){failWrite=false;const e=Error('secret-path');e.code='EIO';throw e;}
    return realWrite2(file,value,...rest);
  });
  write(path.join(s.stateDir,'commitments.json'),{version:1,items:[{id:'x',text:'SECRET',kind:'once'}],history:[]});
  assert.equal(writer.tick(),'error');
  assert.ok(fs.readFileSync(target).equals(old));
  assert.deepEqual(tmpFiles(s.stateDir),[]);
  writeHook.mock.restore();
  assert.equal(writer.tick(),'written');
  const updated=fs.readFileSync(target);
  let failRename=true;
  const realRename=fs.renameSync;
  const renameHook=t.mock.method(fs,'renameSync',(from,to)=>{
    if(failRename&&typeof to==='string'&&to.endsWith('emotion.md')){failRename=false;const e=Error();e.code='EACCES';throw e;}
    return realRename(from,to);
  });
  write(path.join(s.stateDir,'commitments.json'),{version:1,items:[],history:[]});
  assert.equal(writer.tick(),'error');
  assert.ok(fs.readFileSync(target).equals(updated));
  assert.deepEqual(tmpFiles(s.stateDir),[]);
  renameHook.mock.restore();
  assert.equal(writer.tick(),'written');
  assert.match(validOwnMarkdown(fs.readFileSync(target)),/活跃 0 项/);
  assert.doesNotMatch(JSON.stringify(s.logs),/secret-path|competitor|dfy-m9-writer/);
});

test('C23 read-only, pause, unsubscribe and binding-change refresh have no residual writes or timers',t=>{
  const s=sandbox(t);
  t.mock.timers.enable({apis:['setInterval']});
  fs.mkdirSync(s.stateDir);
  // 只读：不创建任何文件、不写锁。
  const readOnly=createStateOverviewWriter({stateDir:s.stateDir,binding:s.binding,emotionMode:'legacy',clock:s.clock,readOnly:true});
  const stopRO=readOnly.start();
  assert.equal(readOnly.tick(),'skipped');
  assert.equal(fs.existsSync(path.join(s.stateDir,'emotion.md')),false);
  assert.equal(fs.existsSync(path.join(s.stateDir,'emotion.md.lock')),false);
  stopRO();
  // 暂停/恢复；单独暂停写作器不触碰自主状态。
  const autonomy=path.join(s.stateDir,'autonomy.json');
  write(autonomy,{version:1,personaId:'default',revision:0,paused:false,interests:[],intentions:[],attempts:[],entries:[],active:null});
  const autonomyBytes=fs.readFileSync(autonomy);
  const writer=s.make();
  assert.equal(writer.tick(),'written');
  writer.pause(true);
  fs.rmSync(path.join(s.stateDir,'emotion.md'));
  assert.equal(writer.tick(),'skipped');
  assert.equal(fs.existsSync(path.join(s.stateDir,'emotion.md')),false);
  writer.pause(false);
  assert.equal(writer.tick(),'written');
  assert.ok(fs.readFileSync(autonomy).equals(autonomyBytes));
  assert.equal(fs.existsSync(path.join(s.stateDir,'unfinished-notice.json')),false);
  // 绑定变化经 subscribe 触发刷新。
  const stop=writer.start();
  t.after(()=>stop());
  write(path.join(s.stateDir,'daily-diary.json'),{version:1,
    scope:createHash('sha256').update(s.binding.read().grant).digest('hex'),
    pending:[{date:'2031-05-04',attempts:1}]});
  assert.equal(writer.tick(),'written');
  assert.match(validOwnMarkdown(fs.readFileSync(path.join(s.stateDir,'emotion.md'))),/待写 1 条/);
  s.binding.change('chat-b',s.binding.read().revision);
  assert.match(validOwnMarkdown(fs.readFileSync(path.join(s.stateDir,'emotion.md'))),/当前绑定无可用记录/);
  // 卸载：定时器、订阅与旧回调失效。
  stop();
  fs.rmSync(path.join(s.stateDir,'emotion.md'));
  s.advance(5);
  t.mock.timers.tick(30000);
  s.binding.change('chat-c',s.binding.read().revision);
  assert.equal(writer.tick(),'skipped');
  assert.equal(fs.existsSync(path.join(s.stateDir,'emotion.md')),false);
});

async function postPaths(hub,body){
  const req=Readable.from([Buffer.from(JSON.stringify(body))]);
  Object.assign(req,{headers:{'content-type':'application/json'},method:'POST',socket:{remoteAddress:'127.0.0.1'}});
  const res={statusCode:200,headers:{},text:'',setHeader(k,v){this.headers[k.toLowerCase()]=v;},end(text){this.text=text;}};
  await handlePostPaths({req,res,hub,sendJson:(response,status,data)=>{response.statusCode=status;response.body=data;},describe:hub.describe,personal:hub.personal});
  return res;
}

test('C24 move pauses the writer, rollback resumes the original path and external stateDir is not copied',async t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'dfy-m9-move-'));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  const binding=createBinding({bindingFile:path.join(root,'binding.json')});
  binding.change('chat-a',0);
  const from=path.join(root,'data-from');
  const fromState=path.join(from,'state');
  fs.mkdirSync(fromState,{recursive:true});
  fs.mkdirSync(path.join(from,'memory'),{recursive:true});
  fs.writeFileSync(path.join(from,'memory','memory.json'),JSON.stringify({entries:[]}));
  const writer=createStateOverviewWriter({stateDir:fromState,binding,emotionMode:'legacy'});
  assert.equal(writer.tick(),'written');
  const pauses=[];
  const hub={
    describe:()=>({dataRoot:from}),
    pauseStateOverview:value=>writer.pause(value),
    personal:{pause:value=>pauses.push(value)},
  };
  // 搬迁抛错：目标已有数据，暂停后恢复。
  const blocked=path.join(root,'blocked');
  fs.mkdirSync(path.join(blocked,'state'),{recursive:true});
  let saved=null;
  hub.saveDataRoot=async next=>{saved=next;};
  let res=await postPaths(hub,{dataRoot:blocked});
  assert.equal(res.statusCode,400);
  assert.deepEqual(pauses,[true,false]);
  assert.equal(saved,null);
  write(path.join(fromState,'commitments.json'),{version:1,items:[{id:'a',text:'SECRET',kind:'once'}],history:[]});
  assert.equal(writer.tick(),'written');
  // 保存配置失败：回滚目录并恢复刷新。
  const target=path.join(root,'target-save-fail');
  hub.saveDataRoot=async()=>{throw Error('fixture-save');};
  res=await postPaths(hub,{dataRoot:target});
  assert.equal(res.statusCode,400);
  assert.ok(fs.existsSync(path.join(fromState,'emotion.md')));
  assert.deepEqual(pauses.slice(-2),[true,false]);
  write(path.join(fromState,'commitments.json'),{version:1,items:[{id:'b',text:'SECRET',kind:'once'},{id:'c',text:'SECRET',kind:'once'}],history:[]});
  assert.equal(writer.tick(),'written');
  assert.match(validOwnMarkdown(fs.readFileSync(path.join(fromState,'emotion.md'))),/活跃 2 项/);
  // 成功搬迁：旧实例暂停不再写旧根，新实例读新路径；旧目录不复活。
  const next=path.join(root,'target-ok');
  hub.saveDataRoot=async value=>{saved=value;};
  res=await postPaths(hub,{dataRoot:next});
  assert.equal(res.statusCode,200);
  assert.equal(saved,next);
  assert.equal(res.body.ok,true);
  assert.ok(res.body.move.moved);
  assert.equal(fs.existsSync(from),false,'旧根已改名留底');
  assert.equal(writer.tick(),'skipped');
  const movedWriter=createStateOverviewWriter({stateDir:path.join(next,'state'),binding,emotionMode:'legacy'});
  assert.equal(movedWriter.tick(),'unchanged');
  write(path.join(next,'state','commitments.json'),{version:1,items:[],history:[]});
  assert.equal(movedWriter.tick(),'written');
  assert.match(validOwnMarkdown(fs.readFileSync(path.join(next,'state','emotion.md'))),/活跃 0 项/);
  assert.equal(fs.existsSync(from),false);
  // 外置 stateDir：数据根搬迁不复制 emotion.md，新实例仍写外置目录。
  const ext=path.join(root,'external-state');
  fs.mkdirSync(ext);
  const external=createStateOverviewWriter({stateDir:ext,binding,emotionMode:'legacy'});
  assert.equal(external.tick(),'written');
  const from2=path.join(root,'data-from2');
  fs.mkdirSync(path.join(from2,'memory'),{recursive:true});
  const next2=path.join(root,'target2');
  const hub2={describe:()=>({dataRoot:from2}),pauseStateOverview:v=>external.pause(v),personal:{pause(){}},saveDataRoot:async()=>{}};
  res=await postPaths(hub2,{dataRoot:next2});
  assert.equal(res.statusCode,200);
  assert.equal(fs.existsSync(path.join(next2,'state','emotion.md')),false);
  assert.equal(external.tick(),'skipped'); // 成功后旧实例保持暂停
  const reloaded=createStateOverviewWriter({stateDir:resolvePaths({dataRoot:next2,stateDir:ext}).stateDir,binding,emotionMode:'legacy'});
  write(path.join(ext,'commitments.json'),{version:1,items:[{id:'q',text:'SECRET',kind:'once'}],history:[]});
  assert.equal(reloaded.tick(),'written');
  assert.match(validOwnMarkdown(fs.readFileSync(path.join(ext,'emotion.md'))),/活跃 1 项/);
  // emotion.md 只是派生文件：源 JSON 在搬迁后仍然可读，插件没有把它回灌。
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(ext,'commitments.json'),'utf8')).items.length,1);
});

test('C23 plugin apply starts the writer only when writable and stops it on dispose',t=>{
  t.mock.timers.enable({apis:['setInterval']});
  function run(readOnlyTools){
    const root=fs.mkdtempSync(path.join(os.tmpdir(),'dfy-m9-apply-'));
    t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
    const bindingFile=path.join(root,'binding.json');
    const binding=createBinding({bindingFile});
    binding.change('chat-a',0);
    fs.mkdirSync(path.join(root,'state'),{recursive:true});
    const disposers=[];
    const ctx={
      effect(fn){const stop=fn();if(typeof stop==='function')disposers.push(stop);},
      get(){return undefined;},
      logger:{info(){},warn(){}},
    };
    plugin.apply(ctx,{dataRoot:root,bindingFile,enabled:true,readOnlyTools,runtimeLog:{enabled:false}});
    return {root,state:path.join(root,'state','emotion.md'),disposers};
  }
  const writable=run(false);
  assert.ok(fs.existsSync(writable.state));
  assert.ok(validOwnMarkdown(fs.readFileSync(writable.state)));
  const readOnly=run(true);
  assert.equal(fs.existsSync(readOnly.state),false);
  for(const stop of writable.disposers.reverse())stop();
  fs.rmSync(writable.state);
  t.mock.timers.tick(30000);
  assert.equal(fs.existsSync(writable.state),false,'卸载后定时器不能再写');
});
