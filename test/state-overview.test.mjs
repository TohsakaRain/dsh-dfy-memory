import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {collectStateOverview,renderStateOverview} from '../lib/state-overview.js';

function root(t){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'dfy-m9-overview-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  return dir;
}
const writeJson=(dir,name,value)=>fs.writeFileSync(path.join(dir,name),JSON.stringify(value));
function bindingOf({grant='g1',personaId='demo',chatSessionId='chat-a',error}={}){
  return {read:()=>({chatSessionId,grant,personaId,revision:1,...(error?{error}:{})})};
}
const scopeOf=grant=>createHash('sha256').update(grant).digest('hex');
function readAll(dir){
  const out={};
  for(const name of fs.readdirSync(dir,{recursive:true}).map(String).sort()){
    const file=path.join(dir,...name.split(/[\\/]/));
    if(fs.statSync(file).isFile()) out[name]=fs.readFileSync(file);
  }
  return out;
}
const hhmm=(date,h,m=0)=>new Date(date.getFullYear(),date.getMonth(),date.getDate(),h,m,0).getTime();
const plainEmotion=(now)=>({
  version:3,baseline:6.5,revision:2,
  mood:{tone:'安稳',score:7.5,baseline:6.5,residue:0,intensity:3,decayHours:8,since:now-3600000,kind:'good',cause:'RELATION-CAUSE'},
  history:[{t:now-3600000,score:7.5,source:'feeling'}],
  feelings:[{eventId:'SECRET-EVENT',type:'joy',weight:0.8,since:now-6*3600000,halfLifeHours:6,
    cause:'SECRET-FEELING-CAUSE',entryId:'SECRET-ENTRY',memoryIds:['SECRET-MEMORY']}],
  energy:{value:0.9,since:now-6*3600000},
  affinity:{'RELATION-WHO':{score:8,baseline:6,note:'RELATION-NOTE',noteAt:now-1000,updatedAt:now-1000}},
});
const fullCommitments=(day,hour)=>{
  const now=hhmm(day,hour);
  return {version:1,items:[
    {id:'p1',text:'SHOW-DAILY max',kind:'daily',completed:2,total:5,dueAt:hhmm(day,11),notifiedAt:hhmm(day,11)},
    {id:'p2',text:'SHOW-ONCE',kind:'once',completed:0,dueAt:now,notifiedAt:0},
    {id:'p3',text:'SHOW-WEEKLY',kind:'weekly',weekdays:[5],nextDay:'2031-05-09',completed:1,total:3,
      dueAt:hhmm(day,15),notifiedAt:0},
  ],history:[{id:'h1',text:'SECRET-HISTORY',kind:'once',state:'cancelled'}]};
};

test('C15 six sections render readable Markdown with safe relative links and private text excluded',t=>{
  const dir=root(t);
  const now=new Date(2031,4,4,12,0,0).getTime();
  const day=new Date(now);
  writeJson(dir,'emotion.json',plainEmotion(now));
  fs.writeFileSync(path.join(dir,'emotion.md'),'# 心情\nSECRET-EMOTION-MD');
  writeJson(dir,'commitments.json',fullCommitments(day,12));
  writeJson(dir,'unfinished.json',{version:1,updatedAt:now,active:[
    {id:'u_1',what:'SHOW-WHAT 很长\n[链接](https://evil.example)',why:'SECRET-WHY',state:'paused',touchedAt:now-3600000},
    {id:'u_2',what:'SHOW-WHAT2',state:'paused',touchedAt:now-7200000},
  ],history:[{id:'u_3',state:'done',note:'SECRET-DONE'},{id:'u_4',state:'dropped',note:'SECRET-DROP'}]});
  writeJson(dir,'autonomy.json',{version:1,personaId:'demo',revision:3,paused:false,executor:'run',
    interests:[{id:'i1',label:'SHOW-LABEL1'},{id:'i2',label:'SHOW-LABEL2'}],
    intentions:[{id:'n1',status:'open',title:'SHOW-TITLE1'},{id:'n2',status:'deferred',title:'SHOW-TITLE2'},
      {id:'n3',status:'done',title:'SECRET-TITLE3'}],
    attempts:[{id:'a1',startedAt:now-3600000,outcome:'rest'},
      {id:'a2',startedAt:now-1000,outcome:'aborted',technical:true,detail:'session-prepare'},
      {id:'a3',startedAt:now-2000,outcome:'aborted',technical:true,detail:'session-input'},
      {id:'a4',startedAt:now-3000,outcome:'aborted',technical:true,detail:'model-stream'}],
    entries:[{id:'e1',title:'SECRET-ENTRY-TITLE'}],active:null,lastAttemptAt:null,
    continuity:true,growth:true,reflection:false,sharing:false,guidance:true,contactMode:'off'});
  writeJson(dir,'daily-diary.json',{version:1,scope:scopeOf('g1'),lastDay:'2031-05-04',
    pending:[{date:'2031-05-03',attempts:1},{date:'2031-05-04',attempts:3}]});
  writeJson(dir,'maintenance.json',{version:1,at:now-1000,day:'2031-05-04',scope:scopeOf('g1'),mode:'plugin-dsh'});
  // 非白名单文件与自由文本里的私人标记不得进入总览。
  fs.writeFileSync(path.join(dir,'autonomy.json.bak'),'SECRET-BACKUP');
  fs.writeFileSync(path.join(dir,'chat.sqlite'),'SECRET-SQLITE');
  fs.mkdirSync(path.join(dir,'roles'));
  fs.writeFileSync(path.join(dir,'roles','secret.md'),'SECRET-ROLE');
  const before=readAll(dir);
  const snapshot=collectStateOverview({stateDir:dir,binding:bindingOf(),emotionMode:'multi',now});
  const markdown=renderStateOverview(snapshot);
  const after=readAll(dir);
  assert.deepEqual(Object.keys(after),Object.keys(before),'只读总览不应创建或删除文件');
  for(const name of Object.keys(before)) assert.ok(after[name].equals(before[name]),name+' 被改写');
  assert.ok(markdown.startsWith('<!-- dfy-state-overview:v1 -->\n<a id="top"></a>\n# 当前状态\n'));
  assert.ok(!markdown.includes('\r'));
  assert.ok(markdown.endsWith('\n'));
  const order=['## 心情','## 好感度','## 最近 7 天','## 承诺','## 未完事项','## 独处与兴趣',
    '## 日记队列','## 维护','## 兴趣与意向','## 成长','## 近期活动'];
  let cursor=-1;
  for(const heading of order){
    const at=markdown.indexOf(heading);
    assert.ok(at>cursor,'缺少或乱序：'+heading);
    cursor=at;
  }
  const links=[...markdown.matchAll(/\]\(\.\/([^)]+)\)/g)].map(m=>m[1]);
  for(const name of ['emotion.json','commitments.json','unfinished.json','daily-diary.json','maintenance.json'])
    assert.ok(links.includes(name),'缺少相对链接 '+name);
  assert.equal(links.includes('emotion.md'),false,'不得自链接');
  assert.equal(links.includes('autonomy.json'),false,'不得链接独处私人库');
  for(const name of links) assert.ok(fs.statSync(path.join(dir,name)).isFile(),name+' 链接不可达');
  assert.match(markdown,/当前有效分值：7\.34（底色 6\.5）· 状态：未散/);
  assert.match(markdown,/当前感受：开心 0\.4/);
  assert.match(markdown,/精力：75%/);
  assert.match(markdown,/关系对象：1 个/);
  assert.match(markdown,/活跃 3 项 · 当前应做 2 项 · 到点待提醒 1 项/);
  assert.match(markdown,/2\/5/);
  assert.match(markdown,/1\/3/);
  assert.match(markdown,/活跃 2 项 · 暂停中 2 项/);
  assert.match(markdown,/历史保留：完成 1 项 · 放弃 1 项/);
  assert.match(markdown,/执行方设置：插件执行/);
  assert.match(markdown,/未结念头 2 个（open 1 · deferred 1）/);
  assert.match(markdown,/今日普通领取 1 次 · 今日技术中断 3 次/);
  assert.match(markdown,/近况同步：开 · 成长：开 · 反思：关 · 主动分享：关/);
  assert.match(markdown,/待写 2 条 · 需人工核对 1 条 · 最早待写日：2031-05-03/);
  assert.match(markdown,/上次记忆维护：/);
  assert.match(markdown,/旧窗口滚动检查点：2031-05-04 · 模式 plugin-dsh/);
  assert.ok(markdown.includes('SHOW-WHAT'));
  assert.ok(markdown.includes('\\[链接\\]'));
  assert.ok(markdown.includes('https&#58;//evil.example'));
  assert.doesNotMatch(markdown,/SECRET|\]\(https?:\/\/|chat-a|personaId|grant|demo|undefined|NaN/);
  assert.match(markdown,/RELATION-WHO.*8.*RELATION-NOTE/);
  assert.match(markdown,/RELATION-CAUSE/);
  assert.ok(!markdown.includes(dir),'不得包含绝对路径');
});

test('M10 review: overview statistics never create works directories and omit self/private links',t=>{
  const base=root(t),dir=path.join(base,'state');
  fs.mkdirSync(dir);
  const now=hhmm(new Date(2031,4,4),12);
  writeJson(dir,'emotion.json',plainEmotion(now));
  const before=fs.readdirSync(dir).sort();
  const markdown=renderStateOverview(collectStateOverview({stateDir:dir,binding:bindingOf(),emotionMode:'multi',now}));
  assert.deepEqual(fs.readdirSync(dir).sort(),before,'统计不得创建作品目录或索引');
  assert.equal(fs.existsSync(path.join(base,'works')),false);
  assert.equal(markdown.includes('](./emotion.md)'),false,'总览不得链接自身');
  assert.equal(markdown.includes('](./autonomy.json)'),false,'不得链接独处私人库');
  const links=[...markdown.matchAll(/\]\(\.\/([^)]+)\)/g)].map(match=>match[1]);
  for(const name of links) assert.ok(fs.statSync(path.join(dir,name)).isFile(),name+' 链接不可达');
});

function stateFixture(t){
  const base=root(t),dir=path.join(base,'state');
  fs.mkdirSync(dir);
  return {base,dir};
}

test('M10 C34 weekly reminder shows planned and actual times, stays current and only advances via business data',t=>{
  const {dir}=stateFixture(t);
  const day=new Date(2031,4,4,11,0,0);
  const now=day.getTime();
  const dueAt=hhmm(day,10,5),notifiedAt=hhmm(day,10,17);
  const doc={version:1,items:[{id:'w',text:'每周画图',kind:'weekly',weekdays:[0,1,2,3,4,5,6],
    nextDay:'2031-05-04',completed:2,total:5,dueAt,notifiedAt}],history:[]};
  writeJson(dir,'commitments.json',doc);
  let snap=collectStateOverview({stateDir:dir,binding:bindingOf(),emotionMode:'legacy',now});
  let item=snap.promises.values.items[0];
  assert.equal(item.group,'进行中·今日');
  assert.equal(item.reminder,'notified');
  let markdown=renderStateOverview(snap);
  assert.match(markdown,/已提醒 2031-05-04 10:17 · 计划 2031-05-04 10:05/);
  assert.match(markdown,/2\/5/);
  assert.equal(snap.promises.values.dueNow,0,'已通知不再计待提醒');
  const before=readAll(dir);
  renderStateOverview(collectStateOverview({stateDir:dir,binding:bindingOf(),emotionMode:'legacy',now}));
  const after=readAll(dir);
  assert.deepEqual(Object.keys(after),Object.keys(before));
  for(const name of Object.keys(before)) assert.ok(after[name].equals(before[name]));
  // 履约推进来自业务写入；总览只反映它。
  doc.items[0].completed=3;doc.items[0].nextDay='2031-05-11';doc.items[0].notifiedAt=0;
  writeJson(dir,'commitments.json',doc);
  snap=collectStateOverview({stateDir:dir,binding:bindingOf(),emotionMode:'legacy',now});
  item=snap.promises.values.items[0];
  assert.equal(item.group,'接下来');
  assert.equal(item.completed,3);
  markdown=renderStateOverview(snap);
  assert.match(markdown,/下次执行日：2031-05-11/);
  assert.match(markdown,/3\/5/);
});

test('M10 C35 missing baseline falls back to finite values and absent energy stays unrecorded',t=>{
  const {dir}=stateFixture(t);
  const now=new Date(2031,4,4,12,0,0).getTime();
  const doc=plainEmotion(now);
  delete doc.energy;delete doc.mood.baseline;doc.baseline=7;
  writeJson(dir,'emotion.json',doc);
  let snap=collectStateOverview({stateDir:dir,binding:bindingOf(),emotionMode:'multi',now});
  assert.equal(snap.emotion.values.mood.baseline,7);
  assert.equal(snap.emotion.values.energy,null);
  let markdown=renderStateOverview(snap);
  assert.match(markdown,/精力：未记录/);
  assert.doesNotMatch(markdown,/NaN/);
  delete doc.baseline;
  writeJson(dir,'emotion.json',doc);
  snap=collectStateOverview({stateDir:dir,binding:bindingOf(),emotionMode:'multi',now});
  assert.equal(snap.emotion.values.mood.baseline,6.5);
  doc.energy={value:0.9,since:now-6*3600000};
  writeJson(dir,'emotion.json',doc);
  snap=collectStateOverview({stateDir:dir,binding:bindingOf(),emotionMode:'multi',now});
  assert.equal(snap.emotion.values.energy,0.75);
  assert.match(renderStateOverview(snap),/精力：75%/);
});

test('M10 C36 promises keep one main group across midnight and paused unfinished items show how to resume',t=>{
  const {dir}=stateFixture(t);
  const day=new Date(2031,4,4,12,0,0),now=day.getTime();
  const commitments={version:1,items:[
    {id:'over',text:'逾期周计划',kind:'weekly',nextDay:'2031-05-03',completed:1,total:2},
    {id:'done',text:'今天做过的每日',kind:'daily',doneDay:'2031-05-04',completed:1,total:1},
    {id:'future',text:'未来提醒',kind:'once',dueAt:hhmm(day,18),notifiedAt:0},
    {id:'standing',text:'长期约定',kind:'standing',trigger:'鲸鱼',completed:0},
  ],history:[]};
  writeJson(dir,'commitments.json',commitments);
  writeJson(dir,'unfinished.json',{version:1,active:[
    {id:'u',state:'paused',what:'继续做的事',resume:'从第二段接着读',touchedAt:now-1000},
  ],history:[]});
  let snap=collectStateOverview({stateDir:dir,binding:bindingOf(),emotionMode:'legacy',now});
  assert.deepEqual(snap.promises.values.items.map(item=>[item.text,item.group]),[
    ['长期约定','长期约定'],['逾期周计划','进行中·逾期'],['未来提醒','接下来·待提醒'],['今天做过的每日','接下来·明天'],
  ]);
  let markdown=renderStateOverview(snap);
  assert.match(markdown,/### 长期约定/);
  assert.match(markdown,/### 进行中·逾期/);
  assert.match(markdown,/从第二段接着读/);
  assert.match(markdown,/停在这里（暂停）/);
  const next=now+86400000;
  snap=collectStateOverview({stateDir:dir,binding:bindingOf(),emotionMode:'legacy',now:next});
  const daily=snap.promises.values.items.find(item=>item.text==='今天做过的每日');
  assert.equal(daily.group,'进行中·今日');
  assert.equal(snap.promises.values.items.filter(item=>item.group==='进行中·今日').length,1);
});

test('M10 C37 interests, intentions and growth are visible without private internals or index writes',t=>{
  const {base,dir}=stateFixture(t);
  const now=new Date(2031,4,4,12,0,0).getTime();
  const autonomy={version:1,personaId:'demo',revision:3,paused:false,executor:'run',
    interests:[{id:'i1',label:'星空',status:'active',createdAt:now-3*86400000,lastEngagedAt:now-1000},
      {id:'i2',label:'旧兴趣',status:'archived',createdAt:now-40*86400000}],
    intentions:[
      {id:'n1',status:'open',title:'看星图',interestId:'i1',createdAt:now-3*86400000,updatedAt:now-1000},
      {id:'n2',status:'deferred',title:'以后再说',interestId:'i1',createdAt:now-3*86400000,updatedAt:now-2000,
        notBefore:now+86400000},
      {id:'n3',status:'done',title:'已结束意向',interestId:'i1',createdAt:now-3*86400000,updatedAt:now-3000},
    ],
    attempts:[{id:'a1',startedAt:now-1000,outcome:'rest'},{id:'a2',startedAt:now-2000,outcome:'aborted',technical:true}],
    entries:[{id:'e1',intentionId:'n1',title:'绝不能显示的手记标题',body:'绝不能显示的手记正文',createdAt:now-2000}],
    active:null,traits:[{id:'t1',status:'established',text:'私密特质'},{id:'t2',status:'candidate'}],
    reviews:[{id:'r1',body:'私密反思'}]};
  writeJson(dir,'autonomy.json',autonomy);
  const before=fs.readdirSync(base).sort();
  const snap=collectStateOverview({stateDir:dir,binding:bindingOf(),emotionMode:'legacy',now});
  const item=snap.autonomy.values.interestItems.find(entry=>entry.label==='星空');
  assert.deepEqual({stage:item.stage,activityDays:item.activityDays}, {stage:'探索中',activityDays:1});
  assert.deepEqual(snap.autonomy.values.intentions.map(entry=>[entry.title,entry.status,entry.interest]),[
    ['看星图','open','星空'],['以后再说','deferred','星空'],
  ]);
  assert.equal(snap.autonomy.values.traits,1);
  assert.equal(snap.autonomy.values.reviews,1);
  const markdown=renderStateOverview(snap);
  assert.match(markdown,/星空 · 探索中 · 活跃 1 天/);
  assert.match(markdown,/看星图 · 进行中 · 对应 星空/);
  assert.match(markdown,/以后再说 · 延期/);
  assert.match(markdown,/已确认的成长特质 1 条 · 历史反思 1 条/);
  assert.doesNotMatch(markdown,/不能显示|私密|i1|n1|t1|r1/);
  assert.deepEqual(fs.readdirSync(base).sort(),before,'不得创建作品索引或目录');
  const hidden=collectStateOverview({stateDir:dir,binding:bindingOf({personaId:'other'}),emotionMode:'legacy',now});
  assert.equal(hidden.autonomy.status,'unscoped');
  assert.doesNotMatch(renderStateOverview(hidden),/星空|看星图/);
});

test('M10 C38 hostile overview text stays escaped, tables stay intact and every anchor has a unique target',t=>{
  const {dir}=stateFixture(t);
  const now=new Date(2031,4,4,12,0,0).getTime();
  const doc=plainEmotion(now);
  doc.mood.tone='开心 | [伪造](https://bad.example) <img src=x>';
  doc.mood.cause='原因 | <script>alert(1)</script> 下一行\n伪造注释 <!-- fake -->';
  doc.affinity['RELATION-WHO']={score:8,baseline:6,note:'备注 | [链接](https://bad.example)\n第二行',
    noteAt:now-1000,updatedAt:now-1000};
  doc.history.push({t:now-3600000,score:7.5,source:'manual'});
  writeJson(dir,'emotion.json',doc);
  writeJson(dir,'commitments.json',{version:1,items:[
    {id:'p',text:'承诺 | [危险](https://bad.example) <b>粗体</b>\n换行',kind:'once'},
  ],history:[]});
  const markdown=renderStateOverview(collectStateOverview({stateDir:dir,binding:bindingOf(),emotionMode:'multi',now}));
  assert.doesNotMatch(markdown,/<script|<img|<\/?b>|<!-- fake -->/);
  assert.doesNotMatch(markdown,/\]\(https?:\/\//);
  assert.match(markdown,/开心 \\\| \\\[伪造\\\]/);
  const ids=[...markdown.matchAll(/<a id="([^"]+)"><\/a>/g)].map(match=>match[1]);
  assert.equal(new Set(ids).size,ids.length,'锚点唯一');
  for(const id of ['top','mood','affinity','trend','promises','unfinished','autonomy','interests','growth','diary','maintenance','activity'])
    assert.ok(ids.includes(id),'缺少锚点 '+id);
  for(const target of [...markdown.matchAll(/\]\(#([^)]+)\)/g)].map(match=>match[1]))
    assert.ok(ids.includes(target),'锚点目标不可达 '+target);
  assert.match(markdown,/\| 日期 \| 平均 \| 次数 \|/);
});

test('C16 due boundaries, notified items, completions and midnight keep counts exact',t=>{
  const dir=root(t);
  const day=new Date(2031,4,4,12,0,0);
  const noon=day.getTime();
  writeJson(dir,'commitments.json',fullCommitments(day,12));
  const collect=now=>collectStateOverview({stateDir:dir,binding:bindingOf(),emotionMode:'legacy',now});
  let snap=collect(noon-1);
  assert.equal(snap.promises.values.dueNow,0);
  assert.equal(snap.promises.values.nextReminderAt,noon);
  assert.equal(snap.promises.values.nextFutureReminderAt,noon);
  snap=collect(noon);
  let values=snap.promises.values;
  assert.equal(values.total,3);
  assert.equal(values.dueNow,1);
  assert.equal(values.nextReminderAt,noon);
  assert.equal(values.nextFutureReminderAt,hhmm(day,15));
  assert.equal(values.current,2); // 每日与一次性应做；每周未到执行日
  assert.deepEqual(values.items.map(item=>[item.index,item.completed,item.total,item.reminder]),
    [[1,2,5,'notified'],[2,0,null,'pending'],[3,1,3,'pending']]);
  assert.equal(values.historyCount,1);
  let markdown=renderStateOverview(snap);
  assert.match(markdown,/最近待提醒：2031-05-04 12:00 · 下一未来提醒：2031-05-04 15:00/);
  assert.match(markdown,/1\. 每日计划 · 已完成 2\/5 次 · 提醒：已提醒 2031-05-04 11:00 · 计划 2031-05-04 11:00/);
  assert.match(markdown,/2\. 一次性 · 已完成 0 次 · 提醒：待提醒（计划 2031-05-04 12:00）/);
  assert.match(markdown,/3\. 每周计划 · 已完成 1\/3 次 · 下次执行日：2031-05-09 · 提醒：待提醒（计划 2031-05-04 15:00）/);
  // 提醒后仍活跃，但不再计入待提醒。
  const notified=fullCommitments(day,12);
  notified.items[1].notifiedAt=noon;
  writeJson(dir,'commitments.json',notified);
  values=collect(noon).promises.values;
  assert.equal(values.dueNow,0);
  assert.equal(values.nextReminderAt,hhmm(day,15));
  assert.equal(values.nextFutureReminderAt,hhmm(day,15));
  assert.ok(values.items.some(item=>item.reminder==='notified'&&item.index===2));
  assert.equal(values.current,2);
  // 取消/完结进入历史：活跃减少、历史计数增加。
  const closed=fullCommitments(day,12);
  closed.history.push({...closed.items.shift(),state:'cancelled'});
  writeJson(dir,'commitments.json',closed);
  values=collect(noon).promises.values;
  assert.equal(values.total,2);
  assert.equal(values.historyCount,2);
  // 今日完成不算当前应做；每周未来执行日也不算。
  const done=fullCommitments(day,12);
  done.items[0].doneDay='2031-05-04';
  writeJson(dir,'commitments.json',done);
  assert.equal(collect(noon).promises.values.current,1);
  // 跨日后每日重新应做；每周仍需等到 nextDay。
  values=collect(noon+86400000).promises.values;
  assert.equal(values.current,2);
  values=collect(hhmm(day,12)+5*86400000).promises.values; // 05-09：weekly nextDay 当日
  assert.equal(values.current,3);
  // 无任何提醒时间时明确显示无待提醒/未设置。
  writeJson(dir,'commitments.json',{version:1,items:[{id:'x',text:'SECRET',kind:'once'}],history:[]});
  snap=collect(noon);
  markdown=renderStateOverview(snap);
  assert.match(markdown,/最近待提醒：无待提醒 · 下一未来提醒：无未来提醒/);
  assert.match(markdown,/1\. 一次性 · 已完成 0 次 · 提醒：未设置提醒/);
  assert.equal(collect(noon).promises.values.nextReminderAt,null);
});

test('C17 unfinished counts and autonomy attempts stay separate and capabilities never mirror writability',t=>{
  const dir=root(t);
  const day=new Date(2031,4,4,12,0,0),noon=day.getTime();
  const unfinished={version:1,active:[
    {id:'u_1',state:'paused',touchedAt:noon-1000,what:'SECRET',why:'SECRET'},
    {id:'u_2',state:'paused',touchedAt:noon-2000,what:'SECRET'},
  ],history:[{id:'u_3',state:'done'},{id:'u_4',state:'dropped'}]};
  writeJson(dir,'unfinished.json',unfinished);
  writeJson(dir,'autonomy.json',{version:1,personaId:'demo',revision:1,paused:true,executor:'observe',
    interests:[{id:'i1'}],
    intentions:[{id:'n1',status:'open'},{id:'n2',status:'deferred'}],
    attempts:[{id:'a1',startedAt:noon-1000,outcome:'rest'},
      {id:'a2',startedAt:noon-2000,outcome:'aborted',technical:true},
      {id:'a3',startedAt:noon-3000,outcome:'aborted',technical:true},
      {id:'a4',startedAt:noon-4000,outcome:'aborted',technical:true}],
    entries:[],active:null});
  const before=readAll(dir);
  let snap=collectStateOverview({stateDir:dir,binding:bindingOf(),emotionMode:'legacy',now:noon});
  assert.equal(snap.unfinished.values.paused,2);
  assert.deepEqual([snap.unfinished.values.historyDone,snap.unfinished.values.historyDropped],[1,1]);
  assert.equal(snap.unfinished.values.items.every(item=>item.paused),true);
  let markdown=renderStateOverview(snap);
  assert.match(markdown,/活跃 2 项 · 暂停中 2 项/);
  assert.match(markdown,/1\. 停在这里（暂停） · SECRET.*最近更新：2031-05-04 11:59 · 未设置到期时间/);
  assert.match(markdown,/执行方设置：插件观察/);
  assert.match(markdown,/暂停：是/);
  assert.match(markdown,/未结念头 2 个（open 1 · deferred 1）/);
  assert.match(markdown,/今日普通领取 1 次 · 今日技术中断 3 次/);
  assert.match(markdown,/近况同步：开 · 成长：关 · 反思：关 · 主动分享：关/);
  // 关闭一条暂停事项、再清空当前项；独处未结念头不随之改变。
  unfinished.active.pop();
  writeJson(dir,'unfinished.json',unfinished);
  snap=collectStateOverview({stateDir:dir,binding:bindingOf(),emotionMode:'legacy',now:noon});
  assert.equal(snap.unfinished.values.paused,1);
  assert.equal(snap.autonomy.values.openTotal,2);
  unfinished.active=[];
  writeJson(dir,'unfinished.json',unfinished);
  snap=collectStateOverview({stateDir:dir,binding:bindingOf(),emotionMode:'legacy',now:noon});
  assert.equal(snap.unfinished.values.paused,0);
  assert.equal(snap.autonomy.values.openTotal,2);
  // 损坏的未完事项显示不可用，不写任何通知文件。
  fs.writeFileSync(path.join(dir,'unfinished.json'),'{broken');
  snap=collectStateOverview({stateDir:dir,binding:bindingOf(),emotionMode:'legacy',now:noon});
  assert.equal(snap.unfinished.status,'invalid');
  markdown=renderStateOverview(snap);
  assert.match(markdown,/## 未完事项\n暂不可用/);
  assert.equal(fs.existsSync(path.join(dir,'unfinished-notice.json')),false);
  assert.deepEqual(Object.keys(readAll(dir)).sort(),Object.keys(before).sort());
  // 次日技术计数归零，独立于普通领取。
  const next=noon+86400000;
  const nextAutonomy={version:1,personaId:'demo',revision:2,paused:false,executor:'run',interests:[],
    intentions:[],attempts:[{id:'b1',startedAt:next-1000,outcome:'rest'}],entries:[],active:null};
  writeJson(dir,'autonomy.json',nextAutonomy);
  snap=collectStateOverview({stateDir:dir,binding:bindingOf(),emotionMode:'legacy',now:next});
  assert.deepEqual([snap.autonomy.values.todayNormal,snap.autonomy.values.todayTechnical],[1,0]);
  const unknown={...nextAutonomy,executor:'other'};
  writeJson(dir,'autonomy.json',unknown);
  markdown=renderStateOverview(collectStateOverview({stateDir:dir,binding:bindingOf(),emotionMode:'legacy',now:next}));
  assert.match(markdown,/执行方设置：未知/);
});

test('C18 emotion versions, multi feelings, energy decay and midnight reset follow rules without touching files',t=>{
  const dir=root(t);
  const now=new Date(2031,4,4,12,0,0).getTime();
  const v3=plainEmotion(now);
  writeJson(dir,'emotion.json',v3);
  const bytes=fs.readFileSync(path.join(dir,'emotion.json'));
  let snap=collectStateOverview({stateDir:dir,binding:bindingOf(),emotionMode:'multi',now});
  assert.deepEqual(
    {effective:snap.emotion.values.mood.effective,baseline:snap.emotion.values.mood.baseline,
      faded:snap.emotion.values.mood.faded},
    {effective:7.34,baseline:6.5,faded:false});
  assert.equal(snap.emotion.values.mood.cause,'RELATION-CAUSE');
  assert.deepEqual(snap.emotion.values.feelings,[{type:'joy',name:'开心',weight:0.4}]);
  assert.equal(snap.emotion.values.energy,0.75);
  assert.equal(snap.emotion.values.relations,1);
  let markdown=renderStateOverview(snap);
  assert.match(markdown,/当前感受：开心 0\.4/);
  assert.match(markdown,/精力：75%/);
  assert.match(markdown,/RELATION-WHO|RELATION-CAUSE/);
  assert.doesNotMatch(markdown,/SECRET|EVENT/);
  assert.ok(fs.readFileSync(path.join(dir,'emotion.json')).equals(bytes));
  assert.equal(fs.existsSync(path.join(dir,'emotion.md')),false);
  // 衰减 6 小时后权重与精力继续减半。
  const later=now+6*3600000;
  snap=collectStateOverview({stateDir:dir,binding:bindingOf(),emotionMode:'multi',now:later});
  assert.equal(snap.emotion.values.feelings[0].weight,0.2);
  assert.equal(snap.emotion.values.energy,0.675);
  // 切到 legacy：保留心情与关系，不展示感受与精力。
  markdown=renderStateOverview(collectStateOverview({stateDir:dir,binding:bindingOf(),emotionMode:'legacy',now}));
  assert.match(markdown,/当前有效分值/);
  assert.doesNotMatch(markdown,/当前感受|精力：/);
  // 未记录精力不展示默认 0.6。
  const noEnergy=plainEmotion(now);delete noEnergy.energy;
  writeJson(dir,'emotion.json',noEnergy);
  snap=collectStateOverview({stateDir:dir,binding:bindingOf(),emotionMode:'multi',now});
  assert.equal(snap.emotion.values.energy,null);
  markdown=renderStateOverview(snap);
  assert.match(markdown,/精力：未记录/);
  assert.doesNotMatch(markdown,/精力：60%/);
  // 无心情；已散。
  const noMood=plainEmotion(now);noMood.mood=null;
  writeJson(dir,'emotion.json',noMood);
  assert.match(renderStateOverview(collectStateOverview({stateDir:dir,binding:bindingOf(),emotionMode:'multi',now})),
    /当前心情：暂无当前心情/);
  const faded=plainEmotion(now);faded.mood={tone:'安稳',score:6.5,baseline:6.5,residue:0,decayHours:2,since:now-24*3600000};
  writeJson(dir,'emotion.json',faded);
  assert.equal(collectStateOverview({stateDir:dir,binding:bindingOf(),emotionMode:'multi',now}).emotion.values.mood.faded,true);
  assert.match(renderStateOverview(collectStateOverview({stateDir:dir,binding:bindingOf(),emotionMode:'multi',now})),
    /状态：已散/);
  // 旧 v1 只在内存中迁移，不写回、不生成 emotion.md。
  const v1={mood:{intensity:4,cause:'SECRET-V1-CAUSE',state:'安稳',decayHours:8,startedAt:now-3600000},
    affinity:{'SECRET-V1-WHO':{score:7,note:'SECRET-V1-NOTE'}}};
  writeJson(dir,'emotion.json',v1);
  const v1Bytes=fs.readFileSync(path.join(dir,'emotion.json'));
  snap=collectStateOverview({stateDir:dir,binding:bindingOf(),emotionMode:'multi',now});
  assert.equal(snap.emotion.status,'ok');
  assert.equal(snap.emotion.values.multi,false);
  markdown=renderStateOverview(snap);
  assert.match(markdown,/SECRET-V1-CAUSE|SECRET-V1-WHO/);
  assert.doesNotMatch(markdown,/当前感受|精力：/);
  assert.ok(fs.readFileSync(path.join(dir,'emotion.json')).equals(v1Bytes));
  assert.equal(fs.existsSync(path.join(dir,'emotion.md')),false);
});

test('C19 diary and maintenance scopes, missing/invalid/4 MiB boundary, links and binding mismatch stay safe',t=>{
  const dir=root(t);
  const now=new Date(2031,4,4,12,0,0).getTime();
  const diary={version:1,scope:scopeOf('g1'),lastDay:'2031-05-04',
    pending:[{date:'2031-05-03',attempts:1},{date:'2031-05-04',attempts:3}]};
  writeJson(dir,'daily-diary.json',diary);
  writeJson(dir,'maintenance.json',{version:1,at:now-60000,day:'2031-05-04',scope:scopeOf('g1'),mode:'plugin-qq'});
  let snap=collectStateOverview({stateDir:dir,binding:bindingOf(),emotionMode:'legacy',now});
  assert.deepEqual([snap.diary.status,snap.diary.values.pending,snap.diary.values.reviewNeeded,snap.diary.values.earliest],
    ['ok',2,1,'2031-05-03']);
  assert.equal(snap.maintenance.values.windowCheckpoint.day,'2031-05-04');
  // 换绑：旧日记队列与旧滚窗日期不可见；目录维护时间仍可显示。
  snap=collectStateOverview({stateDir:dir,binding:bindingOf({grant:'g2'}),emotionMode:'legacy',now});
  assert.equal(snap.diary.status,'unscoped');
  assert.equal(snap.maintenance.values.windowCheckpoint,null);
  assert.equal(snap.maintenance.values.at,now-60000);
  let markdown=renderStateOverview(snap);
  assert.match(markdown,/## 日记队列\n当前绑定无可用记录/);
  assert.match(markdown,/旧窗口滚动检查点：当前绑定无记录/);
  assert.doesNotMatch(markdown,/待写 2|2031-05-03/);
  // 人格不匹配 → 独处节不可用；解绑 → 相关节不可用。
  writeJson(dir,'autonomy.json',{version:1,personaId:'other',revision:0,paused:false,interests:[],intentions:[],attempts:[],entries:[],active:null});
  snap=collectStateOverview({stateDir:dir,binding:bindingOf(),emotionMode:'legacy',now});
  assert.equal(snap.autonomy.status,'unscoped');
  snap=collectStateOverview({stateDir:dir,binding:bindingOf({chatSessionId:null}),emotionMode:'legacy',now});
  assert.equal(snap.diary.status,'unscoped');
  assert.equal(snap.maintenance.values.bound,false);
  markdown=renderStateOverview(snap);
  assert.match(markdown,/旧窗口滚动检查点：当前绑定无可用记录/);
  // 缺失与损坏分别显示。
  const empty=root(t);
  markdown=renderStateOverview(collectStateOverview({stateDir:empty,binding:bindingOf(),emotionMode:'legacy',now}));
  assert.match(markdown,/## 承诺\n暂无记录/);
  assert.match(markdown,/## 独处与兴趣\n暂无记录/);
  writeJson(dir,'daily-diary.json',{version:2,scope:scopeOf('g1')});
  writeJson(dir,'maintenance.json',{version:2});
  snap=collectStateOverview({stateDir:dir,binding:bindingOf(),emotionMode:'legacy',now});
  assert.equal(snap.diary.status,'invalid');
  assert.equal(snap.maintenance.status,'invalid');
  markdown=renderStateOverview(snap);
  assert.match(markdown,/## 日记队列\n暂不可用/);
  assert.match(markdown,/## 维护\n暂不可用/);
  // 恰好 4 MiB 的合法源文件可读；超出一字节则该节不可用。
  const base='{"version":1,"items":[],"history":[],"pad":"';
  const tail='"}';
  const exact=4*1024*1024;
  const padLen=exact-Buffer.byteLength(base)-Buffer.byteLength(tail);
  fs.writeFileSync(path.join(dir,'commitments.json'),base+'a'.repeat(padLen)+tail);
  assert.equal(fs.statSync(path.join(dir,'commitments.json')).size,exact);
  snap=collectStateOverview({stateDir:dir,binding:bindingOf(),emotionMode:'legacy',now});
  assert.equal(snap.promises.status,'ok');
  fs.writeFileSync(path.join(dir,'commitments.json'),base+'a'.repeat(padLen+1)+tail);
  assert.equal(collectStateOverview({stateDir:dir,binding:bindingOf(),emotionMode:'legacy',now}).promises.status,'invalid');
  // 目录、硬链接和（若可创建）符号链接都拒绝，阴影文件不读取。
  const shadow=path.join(dir,'shadow.json');
  fs.writeFileSync(shadow,'SECRET-SHADOW');
  for(const make of [
    ()=>{fs.rmSync(path.join(dir,'commitments.json'),{force:true});fs.mkdirSync(path.join(dir,'commitments.json'));},
    ()=>{fs.rmSync(path.join(dir,'commitments.json'),{force:true,recursive:true});fs.linkSync(shadow,path.join(dir,'commitments.json'));},
    ()=>{fs.rmSync(path.join(dir,'commitments.json'),{force:true,recursive:true});
      try{fs.symlinkSync(shadow,path.join(dir,'commitments.json'),'file');return true;}catch{return false;}},
  ]){
    make();
    snap=collectStateOverview({stateDir:dir,binding:bindingOf(),emotionMode:'legacy',now});
    assert.equal(snap.promises.status,'invalid');
    assert.doesNotMatch(renderStateOverview(snap),/SECRET-SHADOW/);
  }
  assert.equal(fs.existsSync(path.join(dir,'state.md')),false);
  assert.equal(fs.existsSync(path.join(dir,'unfinished-notice.json')),false);
});

test('invalid arguments and unknown enums are rejected or rendered as 未知',t=>{
  const dir=root(t);
  assert.throws(()=>collectStateOverview({stateDir:'relative/path',binding:bindingOf(),emotionMode:'legacy',now:1}),TypeError);
  assert.throws(()=>collectStateOverview({stateDir:dir,binding:bindingOf(),emotionMode:'legacy',now:Number.NaN}),TypeError);
  assert.throws(()=>renderStateOverview({asOf:Number.NaN}),TypeError);
  const now=new Date(2031,4,4,12,0,0).getTime();
  writeJson(dir,'commitments.json',{version:1,items:[{id:'x',text:'SECRET',kind:'weird',dueAt:'later'}],history:[]});
  writeJson(dir,'maintenance.json',{version:1,at:'not-a-time',scope:scopeOf('g1'),day:'2031-05-04',mode:'other'});
  const markdown=renderStateOverview(collectStateOverview({stateDir:dir,binding:bindingOf(),emotionMode:'legacy',now}));
  assert.match(markdown,/1\. 未知 · 已完成 0 次 · 提醒：未设置提醒/);
  assert.match(markdown,/上次记忆维护：暂无记录/);
  assert.match(markdown,/模式 未知/);
  assert.match(markdown,/内容：SECRET/);
  assert.doesNotMatch(markdown,/later|not-a-time/);
});
