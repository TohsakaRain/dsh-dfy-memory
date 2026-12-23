import { h } from '../../react.js';
import { S } from '../../styles/theme.js';

export function Intentions({s, format}) {
  return s && h('div',{style:S.card},h('h3',{style:S.h3},'未完成的念头 · '+s.intentions.length),
    !s.intentions.length && h('p',{style:S.meta},'暂时没有想继续的事。'),
    ...s.intentions.map(i=>h('div',{key:i.id,style:S.p},
      h('strong',null,i.title),
      h('div',{style:S.meta},(i.source==='chat'?'聊天':'独处')+' · '+format(i.createdAt)+' · '+(i.interest||'独立灵感')+
        ' · '+(i.fragments?i.fragments+' 段手记':'尚未写下片段')),
      i.purpose&&h('div',null,i.purpose),
      i.nextStep&&h('div',null,'下一步 · '+i.nextStep),
      i.status==='deferred'&&h('div',{style:S.meta},'推迟至 '+format(i.notBefore)) )));
}
