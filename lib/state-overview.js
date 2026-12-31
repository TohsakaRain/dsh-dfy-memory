// 当前状态的只读汇总：只读白名单源文件并生成一份中文 Markdown。
// 不写任何业务文件、不触发提醒或模型调用；原始数据仍由各自模块管理。
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {loadEmotion,currentMood,moodTrend,listAffinity,formatAffinityNote,affinityScoreTime} from './emotion.js';
import {feelingSnapshot} from './feelings.js';
import {loadCommitments,isCurrentPromise} from './commitments.js';
import {createStore} from './autonomy-store.js';
import {read as readCheckpoint} from './checkpoint.js';
import {interestTimeline} from './autonomy.js';
import {statsWorks} from './works.js';
import {statsMemories} from './memory-store.js';
import {escapeMarkdown, anchoredHeading, TOP_ANCHOR} from './overview-format.js';

const MAX_SOURCE_BYTES=4*1024*1024;
const FILES={
  emotion:'emotion.json', promises:'commitments.json', unfinished:'unfinished.json',
  autonomy:'autonomy.json', diary:'daily-diary.json', maintenance:'maintenance.json',
};
const LINKS={
  emotion:'查看心情原文件', promises:'查看承诺原文件', unfinished:'查看未完事项原文件',
  diary:'查看日记队列原文件', maintenance:'查看维护记录原文件',
};
const KINDS={once:'一次性',daily:'每日计划',weekly:'每周计划',standing:'长期约定'};
const EXECUTORS={bridge:'桥接调度',observe:'插件观察',run:'插件执行'};
const MODES={'plugin-qq':'plugin-qq','plugin-dsh':'plugin-dsh'};
const pad=n=>String(n).padStart(2,'0');
function localTime(ms){
  if(!Number.isFinite(ms)) return null;
  const d=new Date(ms);
  if(Number.isNaN(d.getTime())) return null;
  return d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate())+' '+pad(d.getHours())+':'+pad(d.getMinutes());
}
const validDay=s=>typeof s==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(s)&&!Number.isNaN(Date.parse(s+'T12:00:00'));
const safeCount=n=>Number.isSafeInteger(n)&&n>=0?n:0;
const safeTime=n=>Number.isFinite(n)&&n>0&&!Number.isNaN(new Date(n).getTime())?n:null;

function inspect(stateDir,name){
  const file=path.join(stateDir,name);
  let st;
  try{st=fs.lstatSync(file);}
  catch(e){return {exists:false,file};}
  if(!st.isFile()||st.isSymbolicLink()||st.nlink!==1) return {exists:true,unsafe:true,file};
  if(st.size>MAX_SOURCE_BYTES) return {exists:true,unsafe:true,file};
  return {exists:true,file,size:st.size};
}

function readBinding(binding){
  let current=null;
  try{current=binding?.read?.();}catch{current=null;}
  const valid=!!(current && !current.error && typeof current.chatSessionId==='string' && current.chatSessionId &&
    typeof current.grant==='string' && current.grant && typeof current.personaId==='string' && current.personaId);
  return {
    valid,
    personaId:valid?current.personaId:null,
    scope:valid?createHash('sha256').update(current.grant).digest('hex'):null,
  };
}

function emotionSection(stateDir,mode,now){
  const file=inspect(stateDir,FILES.emotion);
  if(!file.exists) return {status:'missing'};
  if(file.unsafe) return {status:'invalid'};
  let doc;
  try{doc=loadEmotion(file.file);}catch{return {status:'invalid'};}
  try{
    const mood=currentMood(doc,now);
    const multi=mode==='multi'&&doc.version===3;
    const snap=feelingSnapshot(doc,now);
    const feelings=multi?snap.feelings.slice(0,3).map(f=>{
      if(!Number.isFinite(f.weight)) throw Error('bad feeling weight');
      return {type:f.type,name:f.name,weight:Number(f.weight.toFixed(3))};
    }):null;
    const energy=multi&&doc.energy?Number(snap.energy.toFixed(3)):null;
    if(energy!==null&&!Number.isFinite(energy)) throw Error('bad energy');
    return {status:'ok',link:true,values:{
      mood:mood?{effective:mood.effective,baseline:mood.baseline,faded:mood.faded,tone:mood.tone,
        kind:mood.kind,cause:mood.cause,residue:mood.residue,impulse:mood.impulse,hours:mood.hours,
        since:mood.since}:null,
      affinity:listAffinity(doc).map(a => {
        const at=affinityScoreTime(a);
        return {who:String(a.who??''),score:a.score,note:formatAffinityNote(a),at:safeTime(at)};
      }),
      trend:(()=>{const t=moodTrend(doc,{now,days:7});return {points:t.points??[],text:t.text??''};})(),
      relations:Object.keys(doc.affinity??{}).length,
      multi,feelings,energy,
    }};
  }catch{return {status:'invalid'};}
}

function promisesSection(stateDir,now){
  const file=inspect(stateDir,FILES.promises);
  if(!file.exists) return {status:'missing'};
  if(file.unsafe) return {status:'invalid'};
  let store;
  try{store=loadCommitments(file.file);}catch{return {status:'invalid'};}
  try{
    const items=[];
    let current=0,dueNow=0,next=null,nextFuture=null;
    const todayKey=(()=>{const d=new Date(now);return d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate());})();
    let order=0;
    for(const [i,item] of store.items.entries()){
      const kind=item.kind===undefined?'once':(Object.hasOwn(KINDS,item.kind)?item.kind:'unknown');
      const completed=safeCount(item.completed);
      const total=Number.isSafeInteger(item.total)&&item.total>0?item.total:null;
      const nextDay=kind==='weekly'&&validDay(item.nextDay)?item.nextDay:null;
      const dueAt=safeTime(item.dueAt);
      const notified=safeTime(item.notifiedAt)!==null;
      const reminder=dueAt===null?'none':notified?'notified':'pending';
      if(isCurrentPromise(kind==='unknown'?{...item,kind:'unknown'}:item,now)) current++;
      if(reminder==='pending'){
        if(dueAt<=now) dueNow++;
        if(next===null||dueAt<next) next=dueAt;
        if(dueAt>now&&(nextFuture===null||dueAt<nextFuture)) nextFuture=dueAt;
      }
      const currentPromise=isCurrentPromise(kind==='unknown'?{...item,kind:'unknown'}:item,now);
      let group='进行中';
      if(kind==='standing') group='长期约定';
      else if(kind==='weekly'){
        if(nextDay===null||nextDay===undefined) group='待核对';
        else if(nextDay<todayKey) group='进行中·逾期';
        else if(nextDay===todayKey) group='进行中·今日';
        else group='接下来';
      } else if(kind==='daily'){
        group=item.doneDay===todayKey?'接下来·明天':(currentPromise?'进行中·今日':'接下来');
      } else if(kind==='once'){
        group=(dueAt!==null&&dueAt>now&&!notified)?'接下来·待提醒':'进行中';
      } else group='待核对';
      items.push({index:i+1,kind,completed,total,nextDay,reminder,dueAt,notified:safeTime(item.notifiedAt),
        notifiedAt:safeTime(item.notifiedAt),text:String(item.text??''),group,order:order++,
        dueSort:dueAt===null?Number.MAX_SAFE_INTEGER:dueAt});
    }
    const GROUP_ORDER=['长期约定','进行中·逾期','进行中·今日','进行中','接下来·待提醒','接下来·明天','接下来','待核对'];
    items.sort((a,b)=>GROUP_ORDER.indexOf(a.group)-GROUP_ORDER.indexOf(b.group)||a.dueSort-b.dueSort||a.order-b.order);
    return {status:'ok',link:true,values:{
      total:store.items.length,current,dueNow,nextReminderAt:next,nextFutureReminderAt:nextFuture,
      items,historyCount:store.history.length,groups:GROUP_ORDER,
    }};
  }catch{return {status:'invalid'};}
}

function unfinishedSection(stateDir){
  const file=inspect(stateDir,FILES.unfinished);
  if(!file.exists) return {status:'missing'};
  if(file.unsafe) return {status:'invalid'};
  let doc;
  try{doc=JSON.parse(fs.readFileSync(file.file,'utf8').replace(/^\uFEFF/,''));}catch{return {status:'invalid'};}
  if(!doc||typeof doc!=='object'||Array.isArray(doc)||
     (doc.active!==undefined&&!Array.isArray(doc.active))||(doc.history!==undefined&&!Array.isArray(doc.history)))
    return {status:'invalid'};
  const active=Array.isArray(doc.active)?doc.active:[];
  const history=Array.isArray(doc.history)?doc.history:[];
  return {status:'ok',link:true,values:{
    active:active.length,
    paused:active.filter(item=>item?.state==='paused').length,
    items:active.map((item,i)=>({index:i+1,paused:item?.state==='paused',touchedAt:safeTime(item?.touchedAt),
      what:String(item?.what??''),resume:String(item?.resume??'')})),
    historyDone:history.filter(item=>item?.state==='done').length,
    historyDropped:history.filter(item=>item?.state==='dropped').length,
  }};
}

function autonomySection(stateDir,b,now){
  const file=inspect(stateDir,FILES.autonomy);
  if(!file.exists) return {status:'missing'};
  if(file.unsafe) return {status:'invalid'};
  let doc;
  try{doc=JSON.parse(fs.readFileSync(file.file,'utf8').replace(/^\uFEFF/,''));}catch{return {status:'invalid'};}
  if(!doc||typeof doc!=='object'||Array.isArray(doc)||doc.version!==1||typeof doc.personaId!=='string')
    return {status:'invalid'};
  if(!b.valid||doc.personaId!==b.personaId) return {status:'unscoped'};
  let state;
  try{state=createStore(stateDir,b.personaId).read();}catch{return {status:'invalid'};}
  try{
    const executor=state.executor===undefined?'bridge':(Object.hasOwn(EXECUTORS,state.executor)?state.executor:'unknown');
    const midnight=new Date(now);midnight.setHours(0,0,0,0);
    const today=state.attempts.filter(a=>Number.isFinite(a?.startedAt)&&a.startedAt>=midnight.getTime());
    const technical=today.filter(a=>a.technical===true).length;
    const open=state.intentions.filter(a=>a?.status==='open').length;
    const deferred=state.intentions.filter(a=>a?.status==='deferred').length;
    const timeline=safeTimeline(state,now);
    const interestNames=new Map(timeline.map(x=>[x.id,x.label]));
    const intentions=state.intentions.filter(a=>['open','deferred'].includes(a?.status)).map(a=>({
      title:String(a.title??''),status:a.status,interest:interestNames.get(a.interestId)??null,
      notBefore:safeTime(a.notBefore),
    }));
    const lastAttempt=state.attempts.length?state.attempts[state.attempts.length-1]:null;
    return {status:'ok',link:false,values:{
      paused:state.paused===true,executor,interests:state.interests.length,
      open,deferred,openTotal:open+deferred,
      todayNormal:today.length-technical,todayTechnical:technical,
      continuity:state.continuity!==false,growth:state.growth===true,
      reflection:state.reflection===true,sharing:state.sharing===true,
      interestItems:timeline.map(x=>({label:x.label,stage:x.stageLabel,activityDays:x.activityDays,
        lastActivityAt:x.lastActivityAt,dormant:x.stage==='dormant'})),
      intentions,
      lastAttemptAt:safeTime(lastAttempt?.startedAt),
      lastAttemptOutcome:typeof lastAttempt?.outcome==='string'?lastAttempt.outcome:null,
      traits:(Array.isArray(state.traits)?state.traits:[]).filter(t=>t?.status==='established').length,
      reviews:Array.isArray(state.reviews)?state.reviews.length:0,
    }};
  }catch{return {status:'invalid'};}
}

function safeTimeline(state,now){
  try{return interestTimeline(state,now).map(x=>({...x,label:String(x.label??'')}));}
  catch{return [];}
}

function diarySection(stateDir,b,now){
  const file=inspect(stateDir,FILES.diary);
  if(!file.exists) return {status:'missing'};
  if(file.unsafe) return {status:'invalid'};
  if(!b.valid) return {status:'unscoped'};
  let state;
  try{state=readCheckpoint(file.file);}catch{return {status:'invalid'};}
  if(state.scope!==b.scope) return {status:'unscoped'};
  if(state.pending!==undefined&&!Array.isArray(state.pending)) return {status:'invalid'};
  const pending=state.pending??[];
  if(pending.some(item=>!item||typeof item!=='object'||!validDay(item.date)||
    !Number.isSafeInteger(item.attempts)||item.attempts<0)) return {status:'invalid'};
  const dates=pending.map(item=>item.date).sort();
  return {status:'ok',link:true,values:{
    pending:pending.length,
    reviewNeeded:pending.filter(item=>item.attempts>=3).length,
    earliest:dates[0]??null,
  }};
}

function maintenanceSection(stateDir,b){
  const file=inspect(stateDir,FILES.maintenance);
  if(!file.exists) return {status:'missing'};
  if(file.unsafe) return {status:'invalid'};
  let state;
  try{state=readCheckpoint(file.file);}catch{return {status:'invalid'};}
  const at=safeTime(state.at);
  const matched=b.valid&&state.scope===b.scope&&validDay(state.day)&&typeof state.mode==='string';
  return {status:'ok',link:true,values:{
    at,
    bound:b.valid,
    windowCheckpoint:matched?{day:state.day,mode:Object.hasOwn(MODES,state.mode)?state.mode:'unknown'}:null,
  }};
}

function activitySection(stateDir,paths,readHealth){
  const root=path.dirname(stateDir);
  let works=null,memories=null;
  try{works=statsWorks(paths?.worksDir??path.join(root,'works'));}catch{}
  try{memories=statsMemories(paths?.memoryDir??path.join(root,'memory'));}catch{}
  let health=null;
  if(typeof readHealth==='function'){
    try{const h=readHealth();if(h&&typeof h==='object')health=h;}catch{}
  }
  return {status:'ok',link:false,values:{
    works:works?{total:safeCount(works.total),drafts:safeCount(works.drafts)}:null,
    memories:memories?{total:safeCount(memories.total)}:null,
    health,
  }};
}

export function collectStateOverview({stateDir,binding,emotionMode,now,paths,readHealth}={}){
  if(typeof stateDir!=='string'||!path.isAbsolute(stateDir)) throw new TypeError('stateDir 必须是已解析的绝对路径');
  if(!Number.isFinite(now)) throw new TypeError('now 必须是有效的 Unix 毫秒');
  const b=readBinding(binding);
  const safe=(fn,fallback)=>{try{return fn();}catch{return fallback;}};
  return {
    asOf:now,
    emotion:safe(()=>emotionSection(stateDir,emotionMode,now),{status:'invalid'}),
    promises:safe(()=>promisesSection(stateDir,now),{status:'invalid'}),
    unfinished:safe(()=>unfinishedSection(stateDir),{status:'invalid'}),
    autonomy:safe(()=>autonomySection(stateDir,b,now),{status:'invalid'}),
    diary:safe(()=>diarySection(stateDir,b,now),{status:'invalid'}),
    maintenance:safe(()=>maintenanceSection(stateDir,b),{status:'invalid'}),
    activity:safe(()=>activitySection(stateDir,paths,readHealth),{status:'invalid'}),
  };
}

const STATUS_TEXT={missing:'暂无记录',invalid:'暂不可用',unscoped:'当前绑定无可用记录'};

function section(key,title,data,render,anchor=''){
  const lines=[...(anchor?[`<a id="${anchor}"></a>`]:[]),'## '+title];
  if(!data||data.status!=='ok'){
    lines.push(STATUS_TEXT[data?.status]??'暂不可用');
  }else{
    lines.push(...render(data.values??{}));
    if(data.link && LINKS[key]) lines.push('',`[${LINKS[key]}](./${FILES[key]})`);
  }
  if(anchor) lines.push('','[返回顶部](#top)');
  return lines;
}

export function renderStateOverview(snapshot){
  if(!snapshot||!Number.isFinite(snapshot.asOf)) throw new TypeError('snapshot.asOf 无效');
  const stamp=localTime(snapshot.asOf)??'未知';
  const lines=[
    '<!-- dfy-state-overview:v1 -->',
    TOP_ANCHOR,
    '# 当前状态','',
    '- 内容更新于（本地时间）：'+stamp,
    '- 本文件由记忆插件生成，只汇总当前状态；修改原数据请走插件已有入口。',
    '- 打开原文件可能含私人内容，请按本地敏感资料保管。',
    '',
    '## 目录','',
    '- [此刻心情](#mood) · [好感度](#affinity) · [最近 7 天](#trend)',
    '- [承诺](#promises) · [未完事项](#unfinished) · [独处与兴趣](#autonomy)',
    '- [兴趣与意向](#interests) · [成长](#growth) · [日记队列](#diary) · [维护](#maintenance) · [近期活动](#activity)',
    '',
  ];
  const time=v=>localTime(v)??'未记录';
  // 心情
  lines.push(...section('emotion','心情',snapshot.emotion,v=>{
    const out=[];
    if(!v.mood) out.push('当前心情：暂无当前心情');
    else {
      out.push('当前有效分值：'+v.mood.effective+'（底色 '+v.mood.baseline+'）· 状态：'+(v.mood.faded?'已散':'未散'));
      if(v.mood.tone) out.push('此刻心情：'+escapeMarkdown(v.mood.tone)+' · 冲量 '+v.mood.impulse+
        ' · 残留 '+v.mood.residue+' · 已持续 '+v.mood.hours+' 小时');
      if(v.mood.cause) out.push('原因：'+escapeMarkdown(v.mood.cause));
    }
    if(v.multi){
      out.push('当前感受：'+(v.feelings?.length?v.feelings.map(f=>f.name+' '+f.weight).join('、'):'无'));
      out.push('精力：'+(v.energy===null||v.energy===undefined?'未记录':Math.round(v.energy*100)+'%'));
    }
    out.push('关系对象：'+v.relations+' 个');
    return out;
  },'mood'),'');
  // 好感度与 7 日趋势（来自同一份 emotion.json，只读）
  {
    const em=snapshot.emotion;
    lines.push('<a id="affinity"></a>','## 好感度');
    if(!em||em.status!=='ok') lines.push(STATUS_TEXT[em?.status]??'暂不可用');
    else {
      const aff=em.values?.affinity??[];
      if(!aff.length) lines.push('暂无（还没记过）');
      else for(const a of aff)
        lines.push('- '+escapeMarkdown(a.who)+' · '+a.score+' / 10'+(a.note?' · '+escapeMarkdown(a.note):'')+
          (a.at?' · '+time(a.at):''));
      if(em.link) lines.push('','[查看好感度原数据](./emotion.json)');
    }
    lines.push('','[返回顶部](#top)','');
    lines.push('<a id="trend"></a>','## 最近 7 天');
    if(!em||em.status!=='ok') lines.push(STATUS_TEXT[em?.status]??'暂不可用');
    else {
      const trend=em.values?.trend;
      if(!trend?.points?.length) lines.push('（这段时间还没记过心情）');
      else {
        lines.push('| 日期 | 平均 | 次数 |','|---|---|---|');
        for(const p of trend.points) lines.push('| '+escapeMarkdown(p.day)+' | '+escapeMarkdown(p.avg)+' / 10 | '+escapeMarkdown(p.n)+' |');
        if(trend.text) lines.push('',escapeMarkdown(trend.text));
      }
    }
    lines.push('','[返回顶部](#top)','');
  }
  // 承诺
  lines.push(...section('promises','承诺',snapshot.promises,v=>{
    const out=['活跃 '+v.total+' 项 · 当前应做 '+v.current+' 项 · 到点待提醒 '+v.dueNow+' 项',
      '最近待提醒：'+(v.nextReminderAt?time(v.nextReminderAt):'无待提醒')+
      ' · 下一未来提醒：'+(v.nextFutureReminderAt?time(v.nextFutureReminderAt):'无未来提醒')];
    let lastGroup=null;
    for(const item of v.items){
      const kind=Object.hasOwn(KINDS,item.kind)?KINDS[item.kind]:'未知';
      const progress=item.total?'已完成 '+item.completed+'/'+item.total+' 次':'已完成 '+item.completed+' 次';
      const nextDay=item.nextDay?' · 下次执行日：'+item.nextDay:'';
      const reminder=item.reminder==='pending'?'待提醒（计划 '+time(item.dueAt)+'）':
        item.reminder==='notified'?'已提醒 '+time(item.notifiedAt??item.dueAt)+' · 计划 '+time(item.dueAt):
        '未设置提醒';
      if(item.group&&item.group!==lastGroup){out.push('### '+escapeMarkdown(item.group));lastGroup=item.group;}
      out.push(item.index+'. '+kind+' · '+progress+nextDay+' · 提醒：'+reminder+
        ' · 内容：'+escapeMarkdown(item.text||'（无文字）'));
    }
    out.push('历史保留 '+v.historyCount+' 条（不计入活跃）');
    return out;
  },'promises'),'');
  // 未完事项
  lines.push(...section('unfinished','未完事项',snapshot.unfinished,v=>{
      const out=['活跃 '+v.active+' 项 · 暂停中 '+v.paused+' 项'];
      for(const item of v.items)
        out.push(item.index+'. '+(item.paused?'停在这里（暂停）':'进行中')+
          (item.what?' · '+escapeMarkdown(item.what):'')+
          (item.resume?' · 续做：'+escapeMarkdown(item.resume):'')+
          ' · 最近更新：'+(item.touchedAt?time(item.touchedAt):'未记录')+' · 未设置到期时间');
    out.push('历史保留：完成 '+v.historyDone+' 项 · 放弃 '+v.historyDropped+' 项（仅为文件保留范围）');
    return out;
  },'unfinished'),'');
  // 独处与兴趣
  lines.push(...section('autonomy','独处与兴趣',snapshot.autonomy,v=>[
    '执行方设置：'+(Object.hasOwn(EXECUTORS,v.executor)?EXECUTORS[v.executor]:'未知')+'（仅为设置值）',
    '暂停：'+(v.paused?'是':'否'),
    '兴趣 '+v.interests+' 个 · 未结念头 '+v.openTotal+' 个（open '+v.open+' · deferred '+v.deferred+'）',
    '今日普通领取 '+v.todayNormal+' 次 · 今日技术中断 '+v.todayTechnical+' 次',
    '近况同步：'+(v.continuity?'开':'关')+' · 成长：'+(v.growth?'开':'关')+
      ' · 反思：'+(v.reflection?'开':'关')+' · 主动分享：'+(v.sharing?'开':'关'),
  ],'autonomy'),'');
  // 日记队列
  lines.push(...section('diary','日记队列',snapshot.diary,v=>[
    '待写 '+v.pending+' 条 · 需人工核对 '+v.reviewNeeded+' 条 · 最早待写日：'+(v.earliest??'无'),
    '（待写仅指当前队列记录，不等于一定缺日记。）',
  ],'diary'),'');
  // 维护
  lines.push(...section('maintenance','维护',snapshot.maintenance,v=>{
    const out=['上次记忆维护：'+(v.at?time(v.at):'暂无记录')];
    if(v.windowCheckpoint)
      out.push('旧窗口滚动检查点：'+v.windowCheckpoint.day+' · 模式 '+
        (Object.hasOwn(MODES,v.windowCheckpoint.mode)?v.windowCheckpoint.mode:'未知'));
    else out.push('旧窗口滚动检查点：'+(v.bound?'当前绑定无记录':'当前绑定无可用记录'));
    out.push('（检查点只表示旧窗口滚动记录，不代表新归档是否启用或完整。）');
    return out;
  },'maintenance'),'');
  // 兴趣与意向（具体名称与阶段，不输出内部 ID、动机或私人下一步）
  {
    const a=snapshot.autonomy;
    lines.push('<a id="interests"></a>','## 兴趣与意向');
    if(!a||a.status!=='ok') lines.push(STATUS_TEXT[a?.status]??'暂不可用');
    else{
      const items=a.values?.interestItems??[];
      if(!items.length) lines.push('暂无兴趣记录');
      else{
        const active=items.filter(x=>!x.dormant),dormant=items.filter(x=>x.dormant);
        if(active.length) for(const it of active){
          lines.push('- '+escapeMarkdown(it.label)+' · '+escapeMarkdown(it.stage)+' · 活跃 '+safeCount(it.activityDays)+
            ' 天'+(it.lastActivityAt?' · 最近活动 '+time(it.lastActivityAt):''));
        }
        if(dormant.length){
          lines.push('### 休眠');
          for(const it of dormant) lines.push('- '+escapeMarkdown(it.label)+' · '+escapeMarkdown(it.stage)+
            (it.lastActivityAt?' · 最近活动 '+time(it.lastActivityAt):''));
        }
      }
      const intents=a.values?.intentions??[];
      if(intents.length){
        lines.push('### 意向');
        for(const it of intents){
          const status=it.status==='deferred'?'延期':'进行中';
          lines.push('- '+escapeMarkdown(it.title)+' · '+status+' · '+
            (it.interest?'对应 '+escapeMarkdown(it.interest):'未关联')+
            (it.notBefore?' · 不早于 '+time(it.notBefore):''));
        }
      }else lines.push('暂无未结意向');
    }
    lines.push('','[返回顶部](#top)','');
  }
  // 成长（只计数与枚举结果，不读反思正文、手记或证据原句）
  {
    const a=snapshot.autonomy;
    lines.push('<a id="growth"></a>','## 成长');
    if(!a||a.status!=='ok') lines.push(STATUS_TEXT[a?.status]??'暂不可用');
    else{
      const v=a.values??{};
      lines.push('独处执行方：'+(Object.hasOwn(EXECUTORS,v.executor)?EXECUTORS[v.executor]:'未知')+
        ' · 暂停：'+(v.paused?'是':'否'));
      lines.push('今日正常尝试 '+safeCount(v.todayNormal)+' 次 · 技术尝试 '+safeCount(v.todayTechnical)+' 次');
      lines.push('最近一次尝试：'+(v.lastAttemptAt?time(v.lastAttemptAt):'暂无')+(v.lastAttemptOutcome?' · 结果 '+v.lastAttemptOutcome:''));
      lines.push('已确认的成长特质 '+safeCount(v.traits)+' 条 · 历史反思 '+safeCount(v.reviews)+' 条（正文不在此展示）');
    }
    lines.push('','[返回顶部](#top)','');
  }
  // 近期活动与统计
  {
    const active=snapshot.activity;
    lines.push('<a id="activity"></a>','## 近期活动');
    if(!active||active.status!=='ok') lines.push(STATUS_TEXT[active?.status]??'暂不可用');
    else{
      const v=active.values??{};
      lines.push('作品 '+safeCount(v.works?.total)+' 件 · 草稿 '+safeCount(v.works?.drafts)+' 篇 · 记忆 '+safeCount(v.memories?.total)+' 条');
      const h=v.health;
      if(h){
        lines.push('归档采集：'+(h.capture??'未知')+' · 维护方：'+(h.maintenance??'未知')+
          ' · 最近归档：'+(h.lastDay??'暂无')+' · 待摘：'+(h.pending===null||h.pending===undefined?'未知':h.pending)+
          ' · 队列：'+(h.queue===null||h.queue===undefined?'未知':h.queue)+
          ' · 阻塞原因：'+(h.issue??'无'));
      }else lines.push('归档健康：未提供');
    }
    lines.push('','[返回顶部](#top)','');
  }
  return lines.join('\n').replace(/\n+$/,'')+'\n';
}
