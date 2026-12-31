import {React,h} from '../react.js';
import {S} from '../styles/theme.js';

const row={display:'flex',gap:8,flexWrap:'wrap',alignItems:'center',marginBottom:10};
const multiline={...S.input,width:'100%',height:110,resize:'vertical',padding:8};
const blank=()=>({title:'',text:'',editable:false});
function provenance(p){
  const label=r=>r.title+' v'+r.version;
  return p?'自述卡「'+label(p.source)+'」'+(p.images.length?' · 设定图 '+p.images.map(label).join('、'):''):'未关联自述卡';
}

const bindingKey=s=>[s?.revision,s?.bound,s?.id,s?.error??''].join('\u0000');
const validBinding=s=>!!s&&s.bound===true&&!s.error;
function providerText(provider){
  return provider==='plugin'?'plugin（仅插件卡投递）':provider==='bridge'?'bridge（Bridge 优先，插件暂停投递）':
    provider==='none'?'none（两端均未投递）':provider==='blocked'?'blocked（配置或会话权限异常，暂停插件投递）':
      '未提供投递策略（状态未知）';
}
// 保存的授权看 section.editable；当前能否自主修改还要看只读、暂停与授权。
// 顺序固定：只读 → 暂停 → 未授权 → 允许自主修改。缺失布尔值不当作可写。
export function describeRoleAccess(data,section){
  if(!data)return '尚未读取角色卡';
  if(data.readOnly===true)return '当前不可自主修改：只读模式';
  if(data.paused===true)return '当前不可自主修改：自主修改已暂停';
  if(section?.editable!==true)return '当前不可自主修改：章节未授权';
  return '当前允许圆子自主修改';
}
// confirmed 只表示最近一次宿主确认，必须卡 ID 与修订同时匹配才是当前版。
function describeRoleDelivery(data){
  const confirmed=data?.confirmed;
  if(!confirmed||typeof confirmed.cardId!=='string'||!Number.isSafeInteger(confirmed.revision))
    return '本会话暂无插件卡投递确认';
  const card=data.card;
  if(card&&confirmed.cardId===card.id&&confirmed.revision===card.revision)
    return '本会话最近确认：当前插件卡「'+card.name+'」修订 '+card.revision+' 已被宿主接收';
  const name=Array.isArray(data.choices)?data.choices.find(c=>c.id===confirmed.cardId)?.name:undefined;
  return '本会话最近确认：历史卡'+(name?'「'+name+'」':'')+' v'+confirmed.revision+
    (card?'；当前插件卡修订 '+card.revision+' 尚未确认':'；当前没有插件正式卡');
}
const wrapMeta={...S.meta,overflowWrap:'anywhere'};
const wrapText={overflowWrap:'anywhere'};

export function useRoles({tab,jpost,setErr,setMsg,flash,busy,setBusy,initial}){
  const [data,setData]=React.useState(null);
  const [draft,setDraft]=React.useState(null);
  const [diff,setDiff]=React.useState(null);
  const [epoch,setEpoch]=React.useState(0);
  const [bound,setBound]=React.useState(()=>validBinding(initial));
  const generation=React.useRef(0);
  const inFlight=React.useRef(0);
  const sequence=React.useRef(0);
  const seen=React.useRef(bindingKey(initial));
  // 卸载后旧请求不能再改本页状态。
  React.useEffect(()=>()=>{generation.current++;inFlight.current=0;},[]);
  function onBindingSnapshot(next){
    const key=bindingKey(next);
    if(key===seen.current)return;
    seen.current=key;
    generation.current++;
    inFlight.current=0;
    setBusy(false);
    setData(null);setDraft(null);setDiff(null);
    setErr('');setMsg('');
    setEpoch(v=>v+1);
    setBound(validBinding(next));
  }
  async function request(action,fields={}){
    if(inFlight.current)return;
    const mark=++sequence.current;
    const gen=generation.current;
    inFlight.current=mark;
    setBusy(true);setErr('');
    try{
      const result=await jpost('/roles',{action,version:data?.version,...fields});
      if(gen!==generation.current||mark!==inFlight.current)return;
      if(action==='diff'){setDiff({...result,revision:fields.revision});return;}
      setDiff(null);
      setData(result);
      setDraft(result.draft??null);
      if(action==='injection')flash('角色卡注入设置已保存，下个符合条件的回合生效');
      else if(!['read','preview'].includes(action))flash('已更新插件卡，未改变角色卡注入设置');
    }catch(e){
      if(gen===generation.current&&mark===inFlight.current)setErr(e.message);
    }finally{
      if(gen===generation.current&&mark===inFlight.current){inFlight.current=0;setBusy(false);}
    }
  }
  React.useEffect(()=>{
    if(tab==='roles'&&bound&&!data&&!inFlight.current)request('read');
  },[tab,epoch]);
  const button=(title,fn,primary=false)=>h('button',{type:'button',style:primary?S.btnPrimary:S.btn,disabled:busy,onClick:fn},title);
  function modify(index,patch){
    setDraft({...draft,sections:draft.sections.map((s,i)=>i===index?{...s,...patch}:s)});
  }
  function renderRoles(){
    const card=data?.card;
    return h('div',{style:S.card},
      h('h3',null,'插件角色卡'),
      h('p',{style:S.meta},'本页只管理插件卡。注入仅用于绑定聊天，独立于记忆开关，不会写回 Bridge。'),
      data?.policy&&!draft&&h('div',null,
        !data.readOnly&&h('label',null,h('input',{type:'checkbox',disabled:busy||!card,checked:data.policy.enabled===true,
          onChange:e=>request('injection',{enabled:e.target.checked})}),'角色卡注入'),
        h('p',{style:wrapMeta},'Bridge '+({absent:'未接入',on:'开启（含旧版）',off:'关闭',unknown:'状态未知'}[data.policy.bridge]??'状态未知')+
          ' · 投递策略 '+providerText(data.policy.provider)+' · 开关冲突 '+
          (data.policy.conflict===true?'是':data.policy.conflict===false?'否':'未知')),
        data.policy.conflict===true&&h('p',{role:'alert',style:wrapText},'两个开关同时开启，插件已暂停投递。要使用插件卡，请关闭 Bridge 的角色卡注入后重新读取。'),
        h('p',{style:wrapMeta},describeRoleDelivery(data)),
      ),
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
          h('div',{style:row},h('select',{style:{...S.input,maxWidth:'100%'},'aria-label':'当前插件卡',disabled:busy||data.readOnly,value:card.id,
            onChange:e=>request('select',{id:e.target.value})},
            data.choices.map(c=>h('option',{key:c.id,value:c.id},c.name))),
            !data.readOnly&&button('编辑章节与权限',()=>setDraft(card)),
            !data.readOnly&&button(data.paused?'恢复自主修改':'暂停自主修改',()=>request('pause',{paused:!data.paused}))),
          h('strong',{style:{display:'block',marginTop:8,overflowWrap:'anywhere'}},'插件正式卡「'+card.name+'」 · 修订 '+card.revision),
          h('p',{style:wrapMeta},'只有明确发布的自述卡版本会更新授权章节。首选、修改草稿或换图不会自动发布。图注与图片不进入聊天提示。'),
          !data.readOnly&&!card.sections.some(s=>s.editable===true)&&h('p',{style:wrapMeta},
            '当前没有任何允许圆子自主修改的章节。开放步骤：编辑章节与权限 → 允许圆子修改 → 保存修订 → 重新读取。'),
          card.sections.map(s=>h('div',{key:s.id},
            h('h4',{style:wrapText},s.title,' · ',s.editable===true?'圆子可改（已授权）':'用户专属（未授权）'),
            h('p',{style:wrapMeta},describeRoleAccess(data,s)),
            s.published&&h('p',{style:wrapMeta},provenance(s.published)),
            h('p',{style:{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}},s.text))),
          h('h4',null,'版本历史'),
          data.history.map(v=>h('div',{key:v.revision,style:row},'#'+v.revision,
            new Date(v.at).toLocaleString(),v.by==='self'?'圆子':'用户',
            v.publication&&h('span',{style:wrapText},'发布 · 从修订 '+v.publication.from),
            button('对比',()=>request('diff',{revision:v.revision})))),
          diff&&h('div',null,h('strong',null,'版本 '+diff.revision+' → 当前'),
            !data.readOnly&&button('恢复全部章节与权限',()=>{
              if(window.confirm('将恢复该版本的所有章节和授权。当前版本会保留在历史中。'))
                request('restoreCard',{revision:diff.revision});
            }),
            !diff.changes.length&&!diff.removed.length&&h('p',null,'章节无变化'),
            diff.removed.map(title=>h('p',{key:title,style:wrapText},'已移除：'+title)),
            diff.changes.map(c=>h('div',{key:c.id},h('h4',{style:wrapText},c.previousTitle&&c.previousTitle!==c.title?c.previousTitle+' → '+c.title:c.title),
              h('p',{style:wrapText},'允许圆子修改：',String(c.wasEditable??'新增'),' → ',String(c.editable)),
              (c.previousPublication||c.published)&&h('p',{style:wrapMeta},provenance(c.previousPublication)+' → '+provenance(c.published)),
              h('textarea',{readOnly:true,style:multiline,value:c.before}),
              h('textarea',{readOnly:true,style:multiline,value:c.after}),
              !data.readOnly&&c.before&&button(c.previousPublication||c.published?'恢复该节正文与关联':'仅恢复该节正文',
                ()=>request('restore',{section:c.id,revision:diff.revision}))))))));
  }
  return {renderRoles,onBindingSnapshot};
}
