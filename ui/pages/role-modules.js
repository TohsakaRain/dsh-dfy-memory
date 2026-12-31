import {React,h} from '../react.js';
import {S} from '../styles/theme.js';

const row={display:'flex',gap:8,flexWrap:'wrap',alignItems:'center',marginBottom:10};
const multiline={...S.input,width:'100%',height:120,resize:'vertical',padding:8};
const wrapMeta={...S.meta,overflowWrap:'anywhere'};
const wrapText={overflowWrap:'anywhere'};
export const ROLE_TABS=[
  ['sections','人格与设定'],
  ['safety','安全底线'],
  ['external','外部工具'],
  ['history','版本历史'],
];
const DOMAINS={
  safety:{title:'安全底线',note:'本卡独有的最高优先级文字边界。文字不能替代宿主和插件的权限隔离；切卡不会自动改工具授权。'},
  external:{title:'外部工具指引',note:'只说明去哪里查、何时用，不代表本机一定装有所述工具。绘画或发送类工具可能造成外发，先核实再决定。'},
};

export function RoleTabs({tab,onTab,busy}){
  return h('div',{className:'dfy-tabs','aria-label':'角色卡区域',role:'tablist'},...ROLE_TABS.map(([key,label])=>
    h('button',{key,type:'button',role:'tab','aria-selected':tab===key,'aria-pressed':tab===key,
      disabled:busy,style:tab===key?{...S.tab,...S.tabOn}:S.tab,onClick:()=>onTab(key)},label)));
}

export function ModuleEditor({domain,value,dirty,confirmed,onChange,onConfirm,onSave,busy,readOnly}){
  const meta=DOMAINS[domain];
  return h('section',{style:{marginTop:12}},
    h('h4',{style:wrapText},meta.title),
    h('p',{style:wrapMeta},meta.note),
    h('textarea',{style:multiline,'aria-label':meta.title+'正文',placeholder:'可用空正文明确表示未配置',
      value,readOnly:readOnly||busy,onChange:e=>onChange(e.target.value)}),
    !readOnly&&h('div',{style:{...row,marginTop:8}},
      h('label',{style:{fontSize:12,lineHeight:1.6,display:'flex',gap:6,alignItems:'flex-start'}},
        h('input',{type:'checkbox',checked:confirmed===true,disabled:busy||!dirty,
          onChange:e=>onConfirm(e.target.checked)}),
        h('span',null,'我确认保存本卡的「'+meta.title+'」域，并已核对清空或改写后的差异')),
      h('button',{type:'button',style:S.btnPrimary,disabled:busy||!dirty||confirmed!==true,onClick:onSave},
        '保存'+meta.title)),
    readOnly&&h('p',{style:wrapMeta},'当前不可修改该域。'));
}

export function MigrationPanel({card,readOnly,busy,mapping,setMapping,preview,onPreview,onCommit,onCancel}){
  if(!card||card.modular||readOnly)return null;
  const set=id=>e=>setMapping({...mapping,[id]:e.target.value});
  return h('section',{style:{...S.box,marginTop:12},'aria-label':'迁移普通章节'},
    h('h4',null,'把旧卡章节显式迁入保护域'),
    h('p',{style:wrapMeta},'只迁移完整普通章节；保留、迁入安全底线或外部工具由你逐项选择。确认后普通区会移除被选章节，旧版本仍保留在历史中。'),
    card.sections.map(section=>h('label',{key:section.id,style:{display:'flex',gap:8,flexWrap:'wrap',alignItems:'center',marginBottom:6}},
      h('span',{style:{minWidth:120,overflowWrap:'anywhere'}},section.title),
      h('select',{style:{...S.input,maxWidth:'100%'},'aria-label':'迁移目标 '+section.title,
        value:mapping[section.id]??'keep',disabled:busy,onChange:set(section.id)},
        h('option',{value:'keep'},'保留普通区'),
        h('option',{value:'safety'},'移入安全底线'),
        h('option',{value:'external'},'移入外部工具')))) ,
    h('div',{style:row},
      h('button',{type:'button',style:S.btn,disabled:busy,onClick:onPreview},'预览迁移差异'),
      preview&&h('button',{type:'button',style:S.btnPrimary,disabled:busy,onClick:onCommit},'确认迁移'),
      preview&&h('button',{type:'button',style:S.btn,disabled:busy,onClick:onCancel},'取消迁移')),
    preview&&h('div',{style:{marginTop:8}},
      h('p',{style:wrapMeta},'迁移后普通章节 '+preview.sections.length+' 节；安全底线 '+
        (preview.modules.safety?.length??0)+' 字；外部工具 '+(preview.modules.external?.length??0)+' 字。'),
      preview.modules.safety&&h('p',{style:{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}},'安全底线差异：'+preview.modules.safety),
      preview.modules.external&&h('p',{style:{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}},'外部工具差异：'+preview.modules.external)));
}

export function InjectionPreview({data,preview,onPreview,busy,canPreview=true}){
  if(!data?.card)return null;
  const provider=preview?.provider??data.policy?.provider;
  const providerLabel={plugin:'插件卡',bridge:'Bridge 优先',none:'两端均未投递',blocked:'配置或权限阻塞'}[provider]??'未知';
  return h('section',{style:{...S.box,marginTop:12},'aria-label':'注入预览'},
    h('h4',null,'注入预览（只读）'),
    h('p',{style:wrapMeta},'最近确认：'+(!data.confirmed?'本会话暂无插件卡投递确认':
      (data.card&&data.confirmed.cardId===data.card.id&&data.confirmed.revision===data.card.revision?
        '当前卡修订 '+data.card.revision+' 已确认':'历史卡 v'+data.confirmed.revision+' 已确认'))),
    h('p',{style:wrapMeta},'当前提供方：'+providerLabel+'；预览不会发送、不会改开关或确认状态。'),
    h('button',{type:'button',style:S.btn,disabled:busy||!canPreview,onClick:onPreview},'生成当前注入预览'),
    !canPreview&&h('p',{style:wrapMeta},'旧后端不支持预览，请升级插件。'),
    preview&&h('div',{style:{marginTop:8}},
      preview.reason&&h('p',{style:S.warn},preview.reason),
      h('p',{style:wrapMeta},'候选卡文本（本卡）'),
      h('pre',{style:{...S.code,whiteSpace:'pre-wrap',overflowWrap:'anywhere',maxHeight:260,overflow:'auto'}},preview.body||''),
      h('p',{style:wrapMeta},'内置记忆说明（插件生成，不写回卡库）'),
      h('pre',{style:{...S.code,whiteSpace:'pre-wrap',overflowWrap:'anywhere'}},preview.guide||'（当前无可用记忆工具说明）')));
}
