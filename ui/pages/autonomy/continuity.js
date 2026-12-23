import { h } from '../../react.js';
import { S } from '../../styles/theme.js';

export function Continuity({s, button, jpost, refresh}) {
  return typeof s?.selfContext==='string' && h('div',{style:S.card},
    h('h3',{style:S.h3},'主会话可见内容 · 预览'),
    h('p',{style:{...S.p,whiteSpace:'pre-wrap',overflowWrap:'anywhere'}},s.continuity?(s.selfContext||'暂时没有可带入聊天的经历或念头。'):'已关闭，之前带入聊天的内容仍会保留。'),
    h('p',{style:S.meta},'完整注入时随记忆更新，最多 200 字。独处可以另写一句给自己的摘要。私密正文不会自动带入聊天，分享权限单独设置。'),
    s.reason==='busy'?h('p',{style:S.meta},'本次独处结束后可切换。'):
      button(s.continuity?'关闭近况同步':'开启近况同步',async()=>{
        await jpost('/autonomy/continuity',{enabled:!s.continuity,revision:s.revision});
        await refresh();
      }));
}
