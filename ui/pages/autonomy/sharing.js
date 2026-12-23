import { h } from '../../react.js';
import { S } from '../../styles/theme.js';

export function Sharing({s, button, jpost, refresh, format}) {
  return s?.shares && h('div',{style:S.card},
    h('h3',{style:S.h3},'主动分享 · '+(s.sharing?'已开启':'已关闭')),
    h('p',{style:S.meta},'仅在已有的私聊主动机会中考虑明确想分享的新手记。到时不自动发送，暂停独处也会暂停分享。'),
    s.reason!=='busy' && button(s.sharing?'关闭主动分享':'开启主动分享',async()=>{
      await jpost('/autonomy/sharing',{enabled:!s.sharing,revision:s.revision});
      await refresh();
    }),
    !s.shares.length && h('p',{style:S.meta},'还没有记录想主动分享的经历。'),
    ...s.shares.map((e,i)=>h('div',{key:i,style:S.p},e.title+' · '+(
      e.state==='waiting'?'最早考虑于 '+format(e.due):
      ({opened:'已查看，未确认发送',shared:'已分享（模型标记）',dismiss:'已放下'})[e.state]||e.state))));
}
