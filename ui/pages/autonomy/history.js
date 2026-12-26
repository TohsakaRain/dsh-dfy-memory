import { reasons } from './executor.js';
import { h } from '../../react.js';
import { S } from '../../styles/theme.js';

export function History({s, format, names}) {
  return s && h('div',{style:S.card},h('h3',{style:S.h3},'最近尝试'),
    ...s.history.map((a,i)=>h('div',{key:i,style:S.p},format(a.startedAt)+' · '+(names[a.outcome]||a.outcome)+(a.reasonCode?' · '+(reasons[a.detail]||reasons[a.reasonCode]||'原因未知'):''),
      a.technical&&h('div',{style:S.meta},'技术故障，本次未占用独处额度'),
      a.advice&&h('div',{style:S.meta},'当时的建议 · '+a.advice))));
}
