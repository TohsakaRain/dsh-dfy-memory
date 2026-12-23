import { h } from '../../react.js';
import { S } from '../../styles/theme.js';

export function Reflection({s, button, jpost, refresh, format, names}) {
  return Array.isArray(s?.reviews) && h('div',{style:S.card},
    h('h3',{style:S.h3},'自我反思与认知 · '+(s.reflection?'已开启':'已关闭')),
    h('p',{style:S.meta},'在已有独处机会中回看相隔至少 24 小时的相关决定与经历。每 7 天最多写一次。正文私密，只有另写的近况摘要可进入聊天。'),
    s.reason==='busy'?h('p',{style:S.meta},'本次独处结束后可调整。'):
      button(s.reflection?'关闭自我反思':'开启自我反思',async()=>{
        await jpost('/autonomy/reflection',{enabled:!s.reflection,revision:s.revision});
        await refresh();
      }),
    s.reflection&&!s.reviews.length&&h('p',{style:S.meta},'暂时没有回顾。圆子可以选择跳过。'),
    ...s.reviews.map(r=>h('details',{key:r.id,style:S.p},
      h('summary',null,format(r.createdAt)+' · '+r.evidence.map(e=>names[e.action]).join(' → ')),
      h('div',{style:S.meta},r.evidence.map(e=>format(e.at)+' '+names[e.action]).join(' → ')),
      h('div',{style:{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}},r.body),
      h('p',{style:S.meta},r.selfSummary?'给自己的摘要 · '+r.selfSummary:'仅保留私密正文'),
      s.reason!=='busy'&&button('移除这次回顾',async()=>{
        if(!window.confirm('移除这篇回顾及摘要？保留原始手记和已有聊天记录。'))return;
        await jpost('/autonomy/forgetReview',{id:r.id,revision:s.revision});
        await refresh();
      }))));
}
