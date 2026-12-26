import { React, h } from '../../react.js';
import { icon } from '../../components/icon.js';
import { S } from '../../styles/theme.js';

const pageSize = 5;
const row = {
  ...S.btn, display:'flex', alignItems:'center', gap:12, width:'100%',
  boxSizing:'border-box', padding:'12px 0', border:0, textAlign:'left',
};
const summary = { ...S.actions, flex:'1 1 auto', minWidth:0, rowGap:2 };
const title = { flex:'1 1 210px', minWidth:0, fontSize:13, fontWeight:500, lineHeight:1.6, overflowWrap:'anywhere' };
const date = { ...S.meta, flex:'0 0 136px', textAlign:'right', fontVariantNumeric:'tabular-nums', whiteSpace:'nowrap' };
export function Journal({s, run, busy, jpost, format, entry, setEntry}) {
  const [page,setPage]=React.useState(0);
  if(!s) return null;
  const pages=Math.ceil(s.recent.length/pageSize);
  const current=Math.min(page,Math.max(0,pages-1));
  const offset=current*pageSize;
  const move=delta=>{setEntry(null);setPage(current+delta);};
  return h('div',{style:s.recent.length?{...S.card,paddingBottom:0}:S.card},
    h('h3',{style:{...S.h3,marginBottom:12}},'私人手记'),
    !s.recent.length && h('div',{style:S.meta},'还没有手记。'),
    ...s.recent.slice(offset,offset+pageSize).map(e=>{
      const open=entry?.id===e.id;
      const time=format(e.createdAt);
      const toggle=()=>run(async()=>{
        if(open) return setEntry(null);
        const {entry:note}=await jpost('/autonomy/entry',{id:e.id});
        setEntry({...note,id:e.id});
      });
      return h('div',{key:e.id,style:{borderTop:S.card.border}},
        h('button',{type:'button',style:row,disabled:busy,onClick:toggle,
          'aria-expanded':open,'aria-label':(open?'收起 · ':'')+e.title+' · '+time},
          h('span',{style:summary},h('span',{style:title},e.title),h('time',{style:date},time)),
          icon(open?'ChevronDown':'ChevronRight',14)),
        open && h('div',{style:{...S.p,margin:0,paddingBottom:12,whiteSpace:'pre-wrap'}},entry.body));
    }),
    pages>1 && h('nav',{'aria-label':'私人手记翻页',style:{...S.actions,
      justifyContent:'space-between',borderTop:S.card.border,padding:'12px 0'}},
      h('button',{type:'button',style:S.btnTiny,disabled:busy||current===0,onClick:()=>move(-1)},'上一页'),
      h('span',{style:S.meta,'aria-live':'polite'},'最近 '+s.recent.length+' 条 · '+(current+1)+' / '+pages),
      h('button',{type:'button',style:S.btnTiny,disabled:busy||current===pages-1,onClick:()=>move(1)},'下一页')));
}
