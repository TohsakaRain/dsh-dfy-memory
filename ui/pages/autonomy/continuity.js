import { h } from '../../react.js';
import { S } from '../../styles/theme.js';

export function Continuity({s}) {
  return typeof s?.selfContext==='string' && h('div',{style:S.card},
    h('h3',{style:S.h3},'主会话可见内容 · 预览'),
    h('p',{style:{...S.p,whiteSpace:'pre-wrap',overflowWrap:'anywhere'}},s.continuity?(s.selfContext||'暂时没有可带入聊天的经历或念头。'):'已关闭，之前带入聊天的内容仍会保留。'),
    h('div',{style:S.meta},'最多 200 字。私人手记正文不会自动带入聊天。'));
}
