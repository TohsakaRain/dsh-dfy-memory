import { h } from '../../react.js';
import { S } from '../../styles/theme.js';

export function Journal({s, button, jpost, format, entry, setEntry}) {
  return s && h('div',{style:S.card},h('h3',{style:S.h3},'私人手记'),
    ...s.recent.map(e=>h('div',{key:e.id},button(e.title+' · '+format(e.createdAt),async()=>{
      setEntry((await jpost('/autonomy/entry',{id:e.id})).entry);
    }))),
    entry?h('div',{style:{whiteSpace:'pre-wrap'}},entry.body):null);
}
