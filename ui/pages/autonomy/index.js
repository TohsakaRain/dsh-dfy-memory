import { React, h } from '../../react.js';
import { S, sectionGap } from '../../styles/theme.js';
import { Continuity } from './continuity.js';
import { Preferences } from './preferences.js';
import { Executor, Schedule, modes } from './executor.js';
import { Reflection } from './reflection.js';
import { Growth } from './growth.js';
import { Guidance } from './guidance.js';
import { Contact } from './contact.js';
import { Sharing } from './sharing.js';
import { Interests } from './interests.js';
import { Intentions } from './intentions.js';
import { History } from './history.js';
import { Journal } from './journal.js';

const views=['近况与兴趣','成长与手记','独处设置'];

export function Activity({jget,jpost}) {
  const [view,setView]=React.useState(views[0]);
  const [s,setStatus]=React.useState(null);
  const [entry,setEntry]=React.useState(null);
  const [error,setError]=React.useState('');
  const [busy,setBusy]=React.useState(false);
  const names={propose:'产生念头',progress:'留下片段',finish:'完成',defer:'延期',drop:'放下',rest:'休息',review:'自我反思',
    running:'进行中',expired:'已过期',cancelled:'已取消',aborted:'中断',ready:'预算可用',disabled:'已停用',
    'retry-wait':'技术故障，等待重试','retry-limit':'今日技术故障已达上限，暂停重试',
    unbound:'未绑定',busy:'已有任务',paused:'已暂停',capacity:'容量已满',cooldown:'冷却中','daily-limit':'今日已达上限'};
  const format=t=>new Date(t).toLocaleString('zh-CN');
  async function run(work) {
    setBusy(true);setError('');
    try { await work(); } catch(e){setError(e.message);}
    finally {setBusy(false);}
  }
  const refresh=async()=>setStatus(await jget('/autonomy/status'));
  React.useEffect(()=>{run(refresh);},[]);
  const button=(title,work)=>h('button',{style:S.btn,disabled:busy,onClick:()=>run(work)},title);
  const props = {s, button, jpost, refresh, format, names, run, busy, entry, setEntry};
  return h('div',{style:{overflowWrap:'anywhere'}},
    error?h('p',{style:S.err},error):null,
    h('div',{style:{...S.actions,marginBottom:sectionGap}},
      button('刷新',refresh),
      s && button(s.paused?'恢复独处资格':'暂停独处',async()=>{
        await jpost('/autonomy/pause',{paused:!s.paused,revision:s.revision});
        await refresh();
      })),
    s && h('div',{style:S.card},
      h('div',{style:{...S.actions,justifyContent:'space-between'}},
        h('strong',{style:S.big},names[s.reason]||s.reason),
        s.executor && h('span',{style:S.meta},modes[s.executor.mode])),
      h('div',{style:{...S.meta,marginTop:4}},'今日已用额度 '+s.count+' 次 · 共保存 '+s.entries+' 段手记'),
      ['retry-wait','retry-limit'].includes(s.reason) && h('div',{style:S.meta},'最早重试时间 '+format(s.retryWindowAt??s.nextEligibleAt)+' · 仍需满足运行时段和空闲条件'),
      ['cooldown','daily-limit','busy'].includes(s.reason)&&h('div',{style:S.meta},'最早可再尝试 '+format(s.nextEligibleAt)),
      h(Schedule,props)),
    s && h('div',{role:'group','aria-label':'独处内容',style:{
      display:'grid',gridTemplateColumns:'repeat(3,minmax(0,1fr))',gap:3,
      borderRadius:9,padding:3,background:'rgba(127,127,127,.07)',marginBottom:sectionGap}},
      ...views.map(label=>h('button',{key:label,type:'button','aria-pressed':view===label,
        onClick:()=>setView(label),style:{...S.tab,...(view===label?S.tabOn:{}),
          minWidth:0,whiteSpace:'normal',padding:'7px 2px',fontSize:12}},label))),
    s && view===views[0] && h(React.Fragment,null,
      h(Continuity,props),h(Interests,props),h(Intentions,props),h(Guidance,props)),
    s && view===views[1] && h(React.Fragment,null,
      h(Growth,props),h(Reflection,props),h(Journal,props),h(History,props)),
    s && view===views[2] && h(React.Fragment,null,
      h(Executor,{...props,key:s.executor?.bindingRevision}),h(Preferences,props),
      h(Contact,props),h(Sharing,props))
  );
}
