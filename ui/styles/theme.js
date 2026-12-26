export const MONO = 'ui-monospace, SFMono-Regular, Consolas, monospace';
export const sectionGap = 10;
const border = '1px solid #e4e4e7';
const btn = {
  padding:'5px 11px', borderRadius:6, cursor:'pointer', border,
  background:'var(--dfy-btn, #fff)', color:'#3f3f46', fontFamily:'inherit', fontSize:12, lineHeight:'18px',
};
const note = {fontSize:12, lineHeight:1.6};
export const S = {
  card: {border, background:'#fff', borderRadius:8, padding:'14px 16px', marginBottom:sectionGap},
  label: {fontSize:12,color:'#52525b',marginBottom:4},
  big: {fontSize:15,fontWeight:600,color:'#09090b'},
  stats: {display:'grid',gap:sectionGap,gridTemplateColumns:'repeat(2,minmax(0,1fr))'},
  actions: {display:'flex',gap:8,flexWrap:'wrap',alignItems:'center'},
  meta: {...note,color:'#52525b'},
  btn,
  btnPrimary: {...btn,background:'var(--dfy-primary, #18181b)',color:'white',fontWeight:500},
  btnTiny: {...btn,padding:'2px 8px',fontSize:11},
  tab: {...btn,border:0,background:'var(--dfy-btn, transparent)',color:'#52525b'},
  tabOn: {background:'#fff',color:'#09090b',fontWeight:600},
  input: {flex:'1 1 240px',minWidth:0,maxWidth:'100%',boxSizing:'border-box',height:36,
    padding:'6px 10px',borderRadius:7,border,background:'#fff',color:'#18181b',fontFamily:'inherit',fontSize:13},
  err: {...note,color:'#e11d48'},
  ok: {...note,color:'#059669'},
  warn: {...note,color:'#d97706'},
  code: {fontFamily:MONO,fontSize:11,wordBreak:'break-all'},
  box: {marginTop:10,padding:'10px 12px',borderRadius:8,border,background:'#f8fafc'},
  dirItem: {...btn,display:'inline-block',padding:'3px 10px',margin:'0 6px 6px 0'},
  kv: {display:'grid',gridTemplateColumns:'auto minmax(0,1fr)',gap:'2px 12px',fontSize:12,lineHeight:1.9,alignItems:'center'},
  kt: {color:'#52525b'},
  h3: {fontSize:14,fontWeight:600,margin:'0 0 6px',color:'#09090b'},
  p: {fontSize:13,lineHeight:1.7,margin:'0 0 10px'},
};

export const numberInput = { ...S.input, flex: '0 1 150px', width: 150 };
export const selectInput = { ...S.input, flex: '0 1 210px', width: 210 };
