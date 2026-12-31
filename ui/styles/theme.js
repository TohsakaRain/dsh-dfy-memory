export const sectionGap = 10;
const border = '1px solid var(--dfy-border)';
const btn = {
  padding:'5px 11px', borderRadius:6, cursor:'pointer', border,
  background:'var(--dfy-btn, var(--dfy-surface))', color:'var(--dfy-button)', fontFamily:'inherit', fontSize:12, lineHeight:'18px',
};
const note = {fontSize:12, lineHeight:1.6};
export const S = {
  card: {border, background:'var(--dfy-surface)', borderRadius:8, padding:'14px 16px', marginBottom:sectionGap},
  label: {fontSize:12,color:'var(--dfy-muted)',marginBottom:4},
  big: {fontSize:15,fontWeight:600,color:'var(--dfy-heading)'},
  stats: {display:'grid',gap:sectionGap,gridTemplateColumns:'repeat(2,minmax(0,1fr))'},
  actions: {display:'flex',gap:8,flexWrap:'wrap',alignItems:'center'},
  meta: {...note,color:'var(--dfy-muted)'},
  btn,
  btnPrimary: {...btn,background:'var(--dfy-primary, var(--dfy-text))',color:'var(--dfy-surface)',fontWeight:500},
  btnTiny: {...btn,padding:'2px 8px',fontSize:11},
  tab: {...btn,border:0,background:'var(--dfy-btn, transparent)',color:'var(--dfy-muted)'},
  tabOn: {background:'var(--dfy-surface)',color:'var(--dfy-heading)',fontWeight:600},
  input: {flex:'1 1 240px',minWidth:0,maxWidth:'100%',boxSizing:'border-box',height:30,
    padding:'4px 8px',borderRadius:6,border,background:'var(--dfy-surface)',color:'var(--dfy-text)',fontFamily:'inherit',fontSize:12},
  err: {...note,color:'var(--dfy-error)'},
  ok: {...note,color:'var(--dfy-success)'},
  warn: {...note,color:'var(--dfy-warning)'},
  code: {fontSize:11,wordBreak:'break-all'},
  box: {marginTop:10,padding:'10px 12px',borderRadius:8,border,background:'var(--dfy-inset)'},
  dirItem: {...btn,display:'inline-block',padding:'3px 10px',margin:'0 6px 6px 0'},
  kv: {display:'grid',gridTemplateColumns:'auto minmax(0,1fr)',gap:'2px 12px',fontSize:12,lineHeight:1.9,alignItems:'center'},
  kt: {color:'var(--dfy-muted)'},
  h3: {fontSize:14,fontWeight:600,margin:'0 0 6px',color:'var(--dfy-heading)'},
  p: {fontSize:13,lineHeight:1.7,margin:'0 0 10px'},
};

export const numberInput = { ...S.input, flex: '0 1 150px', width: 150 };
export const selectInput = { ...S.input, flex: '0 1 210px', width: 210 };
