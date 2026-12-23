import { React, h } from '../../react.js';
import { S, sectionGap } from '../../styles/theme.js';
import { Continuity } from './continuity.js';
import { Reflection } from './reflection.js';
import { Growth } from './growth.js';
import { Guidance } from './guidance.js';
import { Contact } from './contact.js';
import { Sharing } from './sharing.js';
import { Interests } from './interests.js';
import { Intentions } from './intentions.js';
import { History } from './history.js';
import { Journal } from './journal.js';

export function Activity({jget,jpost}) {
  const [s,setStatus]=React.useState(null);
  const [entry,setEntry]=React.useState(null);
  const [error,setError]=React.useState('');
  const [busy,setBusy]=React.useState(false);
  const names={propose:'产生念头',progress:'留下片段',finish:'完成',defer:'延期',drop:'放下',rest:'休息',review:'自我反思',
    running:'进行中',expired:'已过期',cancelled:'已取消',aborted:'中断',ready:'预算可用',disabled:'已停用',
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
      h('h3',{style:S.h3},names[s.reason]||s.reason),
      h('p',{style:S.p},'今日已领取 '+s.count+' 次 · 共保存 '+s.entries+' 段手记'),
      ['cooldown','daily-limit','busy'].includes(s.reason)?h('p',null,'最早可再尝试 '+format(s.nextEligibleAt)):null,
      h('p',{style:S.meta},'此处仅显示记忆端预算。桥接开启后台运行后才会消耗模型用量，实际运行还取决于会话是否空闲。')),
    h(Continuity, props),
    h(Reflection, props),
    h(Growth, props),
    h(Guidance, props),
    h(Contact, props),
    h(Sharing, props),
    h(Interests, props),
    h(Intentions, props),
    h(History, props),
    h(Journal, props),
  );
}
