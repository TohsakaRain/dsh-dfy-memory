import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {publishOverview,ownOverviewMarkdown,OVERVIEW_HEADER,BASE_MARKER} from '../lib/overview-publish.js';
import {createStateOverviewWriter} from '../lib/state-overview-writer.js';
import {createBinding} from '../lib/session-binding.js';
import {loadEmotion,renderEmotionMarkdown,saveEmotion} from '../lib/emotion.js';

const tempState=(t,now=Date.now(),setup=true)=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'dfy-m10-publish-'));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  const stateDir=path.join(root,'state');
  fs.mkdirSync(stateDir,{recursive:true});
  const binding=createBinding({bindingFile:path.join(root,'binding.json')});
  binding.change('chat-a',0);
  if(setup) saveEmotion(path.join(stateDir,'emotion.json'),{version:2,baseline:6.5,
    mood:{tone:'初始',score:7,baseline:6.5,residue:0,decayHours:8,since:now-3600000,kind:'good',cause:'初始原因'}});
  return {root,stateDir,binding,now:()=>now};
};

test('M10 review: first publish falls back to wx placeholder when hard links are unavailable',t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'dfy-m10-publish-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const target=path.join(dir,'emotion.md');
  const realLink=fs.linkSync;
  const link=t.mock.method(fs,'linkSync',(from,to,...rest)=>{
    if(to===target){const error=Error('fixture');error.code='EPERM';throw error;}
    return realLink(from,to,...rest);
  });
  const result=publishOverview({stateDir:dir,render:()=> '# 当前状态\n\n- 内容更新于（本地时间）：2031-05-04 12:00\n'});
  link.mock.restore();
  assert.equal(result,'written');
  const bytes=fs.readFileSync(target);
  assert.ok(bytes.toString('utf8').startsWith(OVERVIEW_HEADER+'\n'));
  assert.ok(ownOverviewMarkdown(bytes));
  assert.ok(fs.readFileSync(target,'utf8').includes('# 当前状态'));
  assert.deepEqual(fs.readdirSync(dir),['emotion.md']);
});

test('M10 C39/C43 managed overview per directory wins and standalone base export cannot overwrite it',t=>{
  const a=tempState(t),b=tempState(t);
  const oldState=path.join(a.stateDir,'state.md');
  fs.writeFileSync(oldState,'旧 state.md 永不改动');
  const stopA=createStateOverviewWriter({stateDir:a.stateDir,binding:a.binding,clock:a.now}).start();
  assert.ok(fs.existsSync(path.join(a.stateDir,'emotion.md')));
  assert.match(fs.readFileSync(path.join(a.stateDir,'emotion.md'),'utf8'),/dfy-emotion-overview:v1/);
  const stopB=createStateOverviewWriter({stateDir:b.stateDir,binding:b.binding,clock:b.now}).start();
  // B 后注册不能抢走 A 的保存回调。
  saveEmotion(path.join(a.stateDir,'emotion.json'),{version:2,baseline:6.5,
    mood:{tone:'A 保存后的心情',score:7.5,baseline:6.5,residue:0,decayHours:8,since:a.now()-3600000,kind:'good',cause:'原因'}});
  let managed=fs.readFileSync(path.join(a.stateDir,'emotion.md'),'utf8');
  assert.match(managed,/A 保存后的心情/);
  assert.match(managed,/<a id="promises"><\/a>\n## 承诺/);
  assert.equal(fs.readFileSync(oldState,'utf8'),'旧 state.md 永不改动');
  stopA();
  const before=fs.readFileSync(path.join(a.stateDir,'emotion.md'));
  // 停机后的独立基础导出只能保留受管完整页，不得用简版覆盖。
  saveEmotion(path.join(a.stateDir,'emotion.json'),{version:2,baseline:6.5,
    mood:{tone:'不应覆盖受管页',score:8,baseline:6.5,residue:0,decayHours:8,since:a.now()-3600000,kind:'good',cause:'原因'}});
  assert.ok(fs.readFileSync(path.join(a.stateDir,'emotion.md')).equals(before));
  assert.deepEqual(fs.readdirSync(a.stateDir).filter(name=>name.endsWith('.tmp')||name.endsWith('.lock')),[]);
  stopB();
  // 全新独立目录仍能生成带基础标记的页面。
  const fresh=tempState(t,Date.now(),false);
  saveEmotion(path.join(fresh.stateDir,'emotion.json'),{version:2,baseline:6.5,mood:{tone:'独立基础',score:7,baseline:6.5,
    residue:0,decayHours:8,since:fresh.now()-3600000,kind:'good',cause:'独立'}});
  const base=fs.readFileSync(path.join(fresh.stateDir,'emotion.md'),'utf8');
  assert.match(base,new RegExp(BASE_MARKER.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')));
  assert.match(base,/# 大肥鱼的心情/);
  assert.equal(fs.existsSync(path.join(fresh.root,'state.md')),false);
});

test('M10 C40 reproducible legacy export is backed up once; hand edits and different backups are preserved',t=>{
  const a=tempState(t),now=new Date(2031,4,4,12,0,0).getTime();
  const file=path.join(a.stateDir,'emotion.json');
  const doc=loadEmotion(file);
  let legacy=renderEmotionMarkdown(doc,{now});
  legacy=legacy.replace(/^- 内容更新于（本地时间）：.*$/m,
    '> 由 emotion.js 生成，别手改（改 tools 那边）。更新于 2031-05-04 12:00');
  const target=path.join(a.stateDir,'emotion.md');
  fs.writeFileSync(target,legacy);
  const writer=createStateOverviewWriter({stateDir:a.stateDir,binding:a.binding,clock:a.now});
  assert.equal(writer.tick(),'written');
  assert.equal(fs.readFileSync(path.join(a.stateDir,'emotion.md.before-m10'),'utf8'),legacy);
  assert.match(fs.readFileSync(target,'utf8'),/dfy-emotion-overview:v1/);
  // 已有不同的备份：保留原件和备份，不接管。
  const b=tempState(t);fs.writeFileSync(path.join(b.stateDir,'emotion.md'),legacy);
  fs.writeFileSync(path.join(b.stateDir,'emotion.md.before-m10'),'另一个备份');
  assert.equal(createStateOverviewWriter({stateDir:b.stateDir,binding:b.binding,clock:b.now}).tick(),'skipped');
  assert.equal(fs.readFileSync(path.join(b.stateDir,'emotion.md'),'utf8'),legacy);
  assert.equal(fs.readFileSync(path.join(b.stateDir,'emotion.md.before-m10'),'utf8'),'另一个备份');
  // 手改旧版或伪造新头/校验都不接管。
  const c=tempState(t);fs.writeFileSync(path.join(c.stateDir,'emotion.md'),legacy+'手改');
  assert.equal(createStateOverviewWriter({stateDir:c.stateDir,binding:c.binding,clock:c.now}).tick(),'skipped');
  assert.equal(fs.readFileSync(path.join(c.stateDir,'emotion.md'),'utf8'),legacy+'手改');
  const d=tempState(t);fs.writeFileSync(path.join(d.stateDir,'emotion.md'),OVERVIEW_HEADER+'\n# 欺骗\n<!-- dfy-emotion-sha256:'+'0'.repeat(64)+' -->\n');
  assert.equal(createStateOverviewWriter({stateDir:d.stateDir,binding:d.binding,clock:d.now}).tick(),'skipped');
  assert.match(fs.readFileSync(path.join(d.stateDir,'emotion.md'),'utf8'),/# 欺骗/);
});

test('M10 C41 revoked binding blocks refresh and keeps the published bytes intact',t=>{
  const a=tempState(t);
  const writer=createStateOverviewWriter({stateDir:a.stateDir,binding:a.binding,clock:a.now});
  assert.equal(writer.tick(),'written');
  const target=path.join(a.stateDir,'emotion.md');
  const before=fs.readFileSync(target);
  fs.writeFileSync(path.join(a.stateDir,'commitments.json'),JSON.stringify({version:1,items:[
    {id:'u',text:'撤销后不可发布',kind:'once'},
  ],history:[]}));
  a.binding.change(null,a.binding.read().revision);
  assert.equal(writer.tick(),'skipped');
  assert.ok(fs.readFileSync(target).equals(before));
  assert.equal(fs.existsSync(path.join(a.stateDir,'emotion.md.lock')),false);
});
