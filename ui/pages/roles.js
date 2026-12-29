import {React,h} from '../react.js';
import {S} from '../styles/theme.js';

const row={display:'flex',gap:8,flexWrap:'wrap',alignItems:'center',marginBottom:10};
const multiline={...S.input,width:'100%',height:110,resize:'vertical',padding:8};
const blank=()=>({title:'',text:'',editable:false});
function provenance(p){
  const label=r=>r.title+' v'+r.version;
  return p?'自述卡「'+label(p.source)+'」'+(p.images.length?' · 设定图 '+p.images.map(label).join('、'):''):'未关联自述卡';
}

export function useRoles({tab,jpost,setErr,flash,busy,setBusy}){
  const [data,setData]=React.useState(null);
  const [draft,setDraft]=React.useState(null);
  const [diff,setDiff]=React.useState(null);
  const generation=React.useRef(0);
  React.useEffect(()=>{
    function reset(){generation.current++;setData(null);setDraft(null);setDiff(null);}
    window.addEventListener('dfy-binding-change',reset);
    return ()=>window.removeEventListener('dfy-binding-change',reset);
  },[]);
  async function request(action,fields={}){
    const mark=++generation.current;
    setBusy(true);setErr('');
    try{
      const result=await jpost('/roles',{action,version:data?.version,...fields});
      if(mark!==generation.current)return;
      if(action==='diff'){setDiff({...result,revision:fields.revision});return;}
      setDiff(null);
      setData(result);
      setDraft(result.draft??null);
      if(action==='injection')flash('角色卡注入设置已保存，下个符合条件的回合生效');
      else if(!['read','preview'].includes(action))flash('已更新插件卡，未改变角色卡注入设置');
    }catch(e){if(mark===generation.current)setErr(e.message);}
    finally{setBusy(false);}
  }
  React.useEffect(()=>{if(tab==='roles'&&!data)request('read');},[tab]);
  const button=(title,fn,primary=false)=>h('button',{type:'button',style:primary?S.btnPrimary:S.btn,disabled:busy,onClick:fn},title);
  function modify(index,patch){
    setDraft({...draft,sections:draft.sections.map((s,i)=>i===index?{...s,...patch}:s)});
  }
  return ()=>{
    const card=data?.card;
    return h('div',{style:S.card},
      h('h3',null,'插件角色卡'),
      h('p',{style:S.meta},'本页只管理插件卡。注入仅用于绑定聊天，独立于记忆开关，不会写回 Bridge。'),
      data?.policy&&!draft&&h('div',null,
        h('label',null,h('input',{type:'checkbox',disabled:busy||!card||data.readOnly,checked:data.policy.enabled,
          onChange:e=>request('injection',{enabled:e.target.checked})}),'角色卡注入'),
        h('p',{style:S.meta},'Bridge '+({absent:'未接入',on:'开启（含旧版）',off:'关闭',unknown:'状态未知'}[data.policy.bridge])+
          ' · 投递策略 '+({bridge:'Bridge 优先',plugin:'插件卡 v'+card?.revision,none:'均关闭',blocked:'配置或会话权限异常，暂停插件投递'}[data.policy.provider])),
        data.policy.conflict&&h('p',{role:'alert'},'两个开关同时开启，插件已暂停投递。要使用插件卡，请关闭 Bridge 的角色卡注入后重新读取。'),
        h('p',{style:S.meta},data.confirmed?'本会话最近确认的插件卡 · '+(data.choices.find(c=>c.id===data.confirmed.cardId)?.name??'历史卡')+
          ' v'+data.confirmed.revision:'本会话暂无插件卡投递确认')),
      draft?h('fieldset',{disabled:busy,style:{border:0,padding:0,minWidth:0}},
        h('legend',null,draft.source?'导入预览 · 确认后复制并选用':'编辑基础卡'),
        h('p',null,'默认仅用户可改。请只开放自我描述、表达方式或日常形象，保留身份与行为边界。'),
        h('input',{style:S.input,placeholder:'卡名',value:draft.name,onChange:e=>setDraft({...draft,name:e.target.value})}),
        draft.sections.map((s,i)=>h('div',{key:s.id??i,style:{marginTop:14}},
          h('div',{style:row},
            h('input',{style:S.input,placeholder:'章节名',value:s.title,onChange:e=>modify(i,{title:e.target.value})}),
            h('label',null,h('input',{type:'checkbox',checked:s.editable,onChange:e=>modify(i,{editable:e.target.checked})}),'允许圆子修改'),
            button('移除章节',()=>setDraft({...draft,sections:draft.sections.filter((_,j)=>i!==j)}))),
          h('textarea',{style:multiline,placeholder:'正文（无需标题）',value:s.text,onChange:e=>modify(i,{text:e.target.value})}))),
        h('div',{style:row},button('添加章节',()=>setDraft({...draft,sections:[...draft.sections,blank()]})),
          button(draft.id?'保存修订':'确认创建并选用',()=>request(draft.id?'edit':'create',
            {name:draft.name,sections:draft.sections,source:draft.source}),true),
          button('取消',()=>setDraft(null)))) :
      h(React.Fragment,null,
        h('div',{style:row},button('重新读取',()=>request('read')),
          data?.readOnly&&h('span',null,'只读模式'),
          data&&!data.readOnly&&button('新建插件卡',()=>setDraft({name:'',sections:[blank()]})),
          data&&!data.readOnly&&button('预览 Bridge 当前卡',()=>request('preview'))),
        data&&!card&&h('p',null,'尚未创建插件角色卡'),
        card&&h(React.Fragment,null,
          h('div',{style:row},h('select',{style:S.input,'aria-label':'当前插件卡',disabled:busy||data.readOnly,value:card.id,
            onChange:e=>request('select',{id:e.target.value})},
            data.choices.map(c=>h('option',{key:c.id,value:c.id},c.name))),
            !data.readOnly&&button('编辑章节与权限',()=>setDraft(card)),
            !data.readOnly&&button(data.paused?'恢复自主修改':'暂停自主修改',()=>request('pause',{paused:!data.paused}))),
          h('strong',null,'当前组合 · 修订 '+card.revision),
          h('p',{style:S.meta},'只有明确发布的自述卡版本会更新授权章节。首选、修改草稿或换图不会自动发布。图注与图片不进入聊天提示。'),
          card.sections.map(s=>h('div',{key:s.id},h('h4',null,s.title,' · ',s.editable?'圆子可改':'用户专属'),
            s.published&&h('p',{style:S.meta},provenance(s.published)),
            h('p',{style:{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}},s.text))),
          h('h4',null,'版本历史'),
          data.history.map(v=>h('div',{key:v.revision,style:row},'#'+v.revision,
            new Date(v.at).toLocaleString(),v.by==='self'?'圆子':'用户',
            v.publication&&h('span',null,'发布 · 从修订 '+v.publication.from),
            button('对比',()=>request('diff',{revision:v.revision})))),
          diff&&h('div',null,h('strong',null,'版本 '+diff.revision+' → 当前'),
            !data.readOnly&&button('恢复全部章节与权限',()=>{
              if(window.confirm('将恢复该版本的所有章节和授权。当前版本会保留在历史中。'))
                request('restoreCard',{revision:diff.revision});
            }),
            !diff.changes.length&&!diff.removed.length&&h('p',null,'章节无变化'),
            diff.removed.map(title=>h('p',{key:title},'已移除：'+title)),
            diff.changes.map(c=>h('div',{key:c.id},h('h4',null,c.previousTitle&&c.previousTitle!==c.title?c.previousTitle+' → '+c.title:c.title),
              h('p',null,'允许圆子修改：',String(c.wasEditable??'新增'),' → ',String(c.editable)),
              (c.previousPublication||c.published)&&h('p',{style:S.meta},provenance(c.previousPublication)+' → '+provenance(c.published)),
              h('textarea',{readOnly:true,style:multiline,value:c.before}),
              h('textarea',{readOnly:true,style:multiline,value:c.after}),
              !data.readOnly&&c.before&&button(c.previousPublication||c.published?'恢复该节正文与关联':'仅恢复该节正文',
                ()=>request('restore',{section:c.id,revision:diff.revision}))))))));
  };
}
