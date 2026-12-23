import { h } from '../../react.js';
import { S } from '../../styles/theme.js';

export function Growth({s, button, jpost, refresh, format}) {
  return Array.isArray(s?.traits) && h('div',{style:S.card},
    h('h3',{style:S.h3},'经历与人格成长 · '+(s.growth?'已开启':'已关闭')),
    h('p',{style:S.meta},'独处时可以记录自己的偏好、观点和习惯。每类保留一条，至少 3 天有手记支持且首尾相隔满 7 天后，才会随近况进入聊天。'),
    s.reason==='busy'?h('p',{style:S.meta},'本次独处结束后可调整。'):
      button(s.growth?'关闭人格成长':'开启人格成长',async()=>{
        await jpost('/autonomy/growth',{enabled:!s.growth,revision:s.revision});
        await refresh();
      }),
    s.growth&&!s.continuity&&h('p',{style:S.meta},'近况同步已关闭，成长记录仅供独处和此处查看。'),
    s.growth&&!s.traits.length&&h('p',{style:S.meta},'尚未记录观察。不会从旧手记自动推断。'),
    ...s.traits.map(t=>h('div',{key:t.kind,style:{...S.p,overflowWrap:'anywhere'}},
      h('strong',null,t.label+' · '+(t.established?'已形成':'观察中')),
      h('div',null,t.text),
      h('div',{style:S.meta},'有 '+t.days+' 天的手记支持 · 首次 '+format(t.first)+' · 最近 '+format(t.last)),
      s.reason!=='busy'&&button('移除这条'+t.label,async()=>{
        if(!window.confirm('移除这条观察及其累计记录？原始手记和已有聊天记录将保留。'))return;
        await jpost('/autonomy/forgetTrait',{kind:t.kind,revision:s.revision});
        await refresh();
      }))));
}
