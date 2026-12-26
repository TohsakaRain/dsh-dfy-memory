import { h } from '../../react.js';
import { S } from '../../styles/theme.js';

export function Journal({s, button, jpost, format, entry, setEntry}) {
  return s && h('div',{style:S.card},h('h3',{style:S.h3},'私人手记'),
    !s.recent.length && h('div',{style:S.meta},'还没有手记。'),
    ...s.recent.map(e=>h('div',{key:e.id,style:{marginTop:8}},
      button((entry?.id===e.id?'收起 · ':'')+e.title+' · '+format(e.createdAt),async()=>{
        if(entry?.id===e.id) return setEntry(null);
        const {entry:note}=await jpost('/autonomy/entry',{id:e.id});
        setEntry({...note,id:e.id});
      }),
      entry?.id===e.id && h('div',{style:{...S.box,...S.p,marginTop:8,whiteSpace:'pre-wrap'}},entry.body))));
}
