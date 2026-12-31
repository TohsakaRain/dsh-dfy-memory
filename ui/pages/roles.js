import {React,h} from '../react.js';
import {S} from '../styles/theme.js';
import {RoleTabs,ModuleEditor,MigrationPanel,InjectionPreview} from './role-modules.js';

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
  return '当前允许大肥鱼自主修改';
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
// 仅“空二级 + 紧跟三级子节”允许空正文；该分组不能授权，避免提交服务端必拒的状态。
function emptyGroup(sections,i){
  const s=sections[i],next=sections[i+1];
  return s?.level===2 && !String(s.text??'').trim() && next?.level===3;
}
function normalizedSections(sections){
  return sections.map((s,i)=>emptyGroup(sections,i)?{...s,editable:false}:s);
}

export function useRoles({tab,jpost,setErr,setMsg,flash,busy,setBusy,initial}){
  const [data,setData]=React.useState(null);
  const [draft,setDraft]=React.useState(null);
  const [diff,setDiff]=React.useState(null);
  const [moduleTab,setModuleTab]=React.useState('sections');
  const [moduleDraft,setModuleDraft]=React.useState({safety:'',external:''});
  const [moduleDirty,setModuleDirty]=React.useState({safety:false,external:false});
  const [moduleConfirm,setModuleConfirm]=React.useState({safety:false,external:false});
  const [deliveryPreview,setDeliveryPreview]=React.useState(null);
  const [modulePreview,setModulePreview]=React.useState(null);
  const [migration,setMigration]=React.useState({});
  const [collapsed,setCollapsed]=React.useState({});
  const [epoch,setEpoch]=React.useState(0);
  const [bound,setBound]=React.useState(()=>validBinding(initial));
  const generation=React.useRef(0);
  const inFlight=React.useRef(0);
  const sequence=React.useRef(0);
  const seen=React.useRef(bindingKey(initial));
  const moduleDirtyRef=React.useRef({safety:false,external:false});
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
    setModuleTab('sections');setModuleDraft({safety:'',external:''});
    moduleDirtyRef.current={safety:false,external:false};
    setModuleDirty({safety:false,external:false});setModuleConfirm({safety:false,external:false});
    setDeliveryPreview(null);setModulePreview(null);setMigration({});
    setCollapsed({});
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
      const result=await jpost('/roles',{action,version:data?.version,apiVersion:2,...fields});
      if(gen!==generation.current||mark!==inFlight.current)return;
      if(action==='diff'){setDiff({...result,revision:fields.revision});return;}
      if(action==='previewDelivery'){setDeliveryPreview(result);return;}
      if(action==='previewModules'){
        setModulePreview({...result,mapping:fields.mapping,cardId:fields.cardId});return;
      }
      setDiff(null);
      setData(result);
      setDeliveryPreview(null);setModulePreview(null);
      if(['read','preview','create','migrateModules','restoreCard'].includes(action))setDraft(result.draft??null);
      else if(['edit','publish','restore','write','select'].includes(action))setDraft(null);
      syncModules(result.card,action,fields);
      if(action==='select'){setMigration({});setModuleTab('sections');setCollapsed({});}
      if(action==='migrateModules')setMigration({});
      if(action==='injection')flash('角色卡注入设置已保存，下个符合条件的回合生效');
      else if(action==='setModule'||action==='restoreModule')flash('已保存本卡的保护域，未改变角色卡注入设置');
      else if(!['read','preview'].includes(action))flash('已更新插件卡，未改变角色卡注入设置');
    }catch(e){
      if(gen===generation.current&&mark===inFlight.current)setErr(e.message);
    }finally{
      if(gen===generation.current&&mark===inFlight.current){inFlight.current=0;setBusy(false);}
    }
  }
  function syncModules(card,action,fields={}){
    const modules=card?.modules??{};
    if(!card||['create','select','restoreCard','migrateModules'].includes(action)){
      const next={safety:modules.safety??'',external:modules.external??''};
      moduleDirtyRef.current={safety:false,external:false};
      setModuleDraft(next);setModuleDirty({safety:false,external:false});
      setModuleConfirm({safety:false,external:false});
      return;
    }
    if(action==='setModule'||action==='restoreModule'){
      const saved=fields.key;
      const nextDirty={...moduleDirtyRef.current,[saved]:false};
      moduleDirtyRef.current=nextDirty;
      setModuleDirty({...nextDirty});
      setModuleDraft(prev=>{
        const next={...prev,[saved]:modules[saved]??''};
        for(const key of ['safety','external'])
          if(key!==saved&&!nextDirty[key])next[key]=modules[key]??'';
        return next;
      });
      setModuleConfirm(prev=>({...prev,[saved]:false}));
      return;
    }
    setModuleDraft(prev=>{
      const next={...prev};
      for(const key of ['safety','external'])
        if(!moduleDirtyRef.current[key])next[key]=modules[key]??'';
      return next;
    });
  }
  function setModuleValue(key,value){
    moduleDirtyRef.current={...moduleDirtyRef.current,[key]:true};
    setModuleDirty({...moduleDirtyRef.current});
    setModuleConfirm(prev=>({...prev,[key]:false}));
    setModuleDraft(prev=>({...prev,[key]:value}));
  }
  function setModuleConfirmValue(key,value){
    setModuleConfirm(prev=>({...prev,[key]:value===true}));
  }
  function saveModule(key){
    if(!data?.card||data.card.modular!==true||!moduleDirty[key]||moduleConfirm[key]!==true)return;
    void request('setModule',{cardId:data.card.id,key,text:moduleDraft[key],confirmed:true});
  }
  function updateMigration(next){
    setMigration(next);setModulePreview(null);
  }
  function previewMigration(){
    const mapping=Object.entries(migration).filter(([,key])=>key!=='keep')
      .map(([section,key])=>({section,key}));
    if(!mapping.length){setErr('请至少选择一个要迁移的完整普通章节');return;}
    void request('previewModules',{cardId:data.card.id,mapping});
  }
  function commitMigration(){
    if(!modulePreview)return;
    if(!window.confirm('将把所选章节移入保护域，并从普通区删除。旧版本保留在历史中。确认继续？'))return;
    void request('migrateModules',{cardId:data.card.id,mapping:modulePreview.mapping,
      proof:modulePreview.proof,confirmed:true});
  }
  React.useEffect(()=>{
    if(tab==='roles'&&bound&&!data&&!inFlight.current)request('read');
  },[tab,epoch]);
  const button=(title,fn,primary=false)=>h('button',{type:'button',style:primary?S.btnPrimary:S.btn,disabled:busy,onClick:fn},title);
  function modify(index,patch){
    setDraft({...draft,sections:draft.sections.map((s,i)=>i===index?{...s,...patch}:s)});
  }
  function removeSection(i){
    const sections=draft.sections;
    const removed=sections[i];
    if(removed?.level===3){
      let p=i-1;
      while(p>=0&&sections[p].level===3)p--;
      if(p>=0&&sections[p].level===2&&!String(sections[p].text??'').trim()){
        let count=0;
        for(let j=p+1;j<sections.length&&sections[j].level===3;j++)count++;
        if(count===1){
          const ok=window.confirm('删除这个子节会让分组「'+sections[p].title+'」变成空分组。\n确定：同时删除空分组；取消：保留分组，请补正文或继续保留子节。');
          if(!ok)return;
          setDraft({...draft,sections:sections.filter((_,j)=>j!==i&&j!==p)});
          return;
        }
      }
    }
    setDraft({...draft,sections:sections.filter((_,j)=>j!==i)});
  }
  function moveSection(index,direction){
    const list=draft.sections;
    const blockEnd=i=>{
      let end=i;
      if((list[i].level??2)===2){
        while(end+1<list.length&&list[end+1].level===3)end++;
      }
      return end;
    };
    let start=index,end=blockEnd(index);
    if(list[index].level===3){
      start=index;
      while(start>0&&list[start-1].level===3)start--;
      const parent=start-1;
      if(direction<0&&index-1<=parent)return;
      if(direction>0&&index+1>end)return;
      const target=index+direction;
      const next=[...list];
      [next[index],next[target]]=[next[target],next[index]];
      setDraft({...draft,sections:next});
      return;
    }
    if(direction<0){
      if(start===0)return;
      let previousStart=start-1;
      if(list[previousStart].level===3){
        while(previousStart>0&&list[previousStart-1].level===3)previousStart--;
        previousStart--;
      }
      const previous=list.slice(previousStart,start),block=list.slice(start,end+1);
      setDraft({...draft,sections:[...list.slice(0,previousStart),...block,...previous,...list.slice(end+1)]});
    }else{
      if(end===list.length-1)return;
      const nextEnd=blockEnd(end+1);
      const block=list.slice(start,end+1),next=list.slice(end+1,nextEnd+1);
      setDraft({...draft,sections:[...list.slice(0,start),...next,...block,...list.slice(nextEnd+1)]});
    }
  }
  function renderRoles(){
    const card=data?.card;
    const modern=data?.apiVersion===2;
    const readOnly=data?.readOnly===true || (!!data&&!modern);
    const modular=card?.modular===true;
    const moduleEditor=key=>h(ModuleEditor,{key,domain:key,value:moduleDraft[key],dirty:moduleDirty[key],
      confirmed:moduleConfirm[key],onChange:value=>setModuleValue(key,value),
      onConfirm:value=>setModuleConfirmValue(key,value),onSave:()=>saveModule(key),
      busy,readOnly});
    const sectionEditor=draft?h('fieldset',{disabled:busy,style:{border:0,padding:0,minWidth:0}},
      h('legend',null,draft.source?'导入预览 · 确认后复制并选用':'编辑基础卡'),
      h('p',null,'默认仅用户可改。请只开放自我描述、表达方式或日常形象，保留身份与行为边界。'),
      h('input',{style:S.input,placeholder:'卡名',value:draft.name,onChange:e=>setDraft({...draft,name:e.target.value})}),
      draft.sections.map((s,i)=>h('div',{key:s.id??i,style:{marginTop:14}},
        h('div',{style:row},
          h('input',{style:S.input,placeholder:'章节名',value:s.title,onChange:e=>modify(i,{title:e.target.value})}),
          h('label',null,h('input',{type:'checkbox',checked:s.editable&&!emptyGroup(draft.sections,i),
            disabled:busy||emptyGroup(draft.sections,i),
            onChange:e=>modify(i,{editable:e.target.checked})}),'允许大肥鱼修改'),
          emptyGroup(draft.sections,i)&&h('span',{style:wrapMeta},'空分组不能授权：请补正文或仅授权三级子节。'),
          button('上移',()=>moveSection(i,-1)),
          button('下移',()=>moveSection(i,1)),
          button(collapsed[s.id??i]?'展开':'折叠',()=>setCollapsed({...collapsed,[s.id??i]:!collapsed[s.id??i]})),
          button('移除章节',()=>removeSection(i))),
        !collapsed[s.id??i]&&h('textarea',{style:multiline,placeholder:'正文（无需标题）',value:s.text,
          onChange:e=>modify(i,{text:e.target.value})}))),
      h('div',{style:row},button('添加章节',()=>setDraft({...draft,sections:[...draft.sections,blank()]})),
        button(draft.id?'保存修订':'确认创建并选用',()=>request(draft.id?'edit':'create',{
          name:draft.name,sections:normalizedSections(draft.sections),
          ...(draft.source?{source:draft.source}:{}),
          ...(draft.id?{cardId:data.card.id}:{modules:{safety:'',external:''}}),
        }),true),
        button('取消',()=>setDraft(null))))
      : h(React.Fragment,null,
        card&&h(React.Fragment,null,
          h('strong',{style:{display:'block',marginTop:8,overflowWrap:'anywhere'}},'插件正式卡「'+card.name+'」 · 修订 '+card.revision),
          h('p',{style:wrapMeta},'只有明确发布的自述卡版本会更新授权章节。首选、修改草稿或换图不会自动发布。图注与图片不进入聊天提示。'),
          !readOnly&&!card.sections.some(s=>s.editable===true)&&h('p',{style:wrapMeta},
            '当前没有任何允许大肥鱼自主修改的章节。开放步骤：编辑章节与权限 → 允许大肥鱼修改 → 保存修订 → 重新读取。'),
          card.sections.map(s=>h('div',{key:s.id},
            h('h4',{style:wrapText},s.title,' · ',s.editable===true?'大肥鱼可改（已授权）':'用户专属（未授权）'),
            h('p',{style:wrapMeta},describeRoleAccess(data,s)),
            s.published&&h('p',{style:wrapMeta},provenance(s.published)),
            h('p',{style:{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}},s.text)))));
    const historyPanel=card&&h(React.Fragment,null,
      h('h4',null,'版本历史'),
      data.history.map(v=>h('div',{key:v.revision,style:row},'#'+v.revision,
        new Date(v.at).toLocaleString(),v.by==='self'?'大肥鱼':'用户',
        v.publication&&h('span',{style:wrapText},'发布 · 从修订 '+v.publication.from),
        button('对比',()=>request('diff',{revision:v.revision})))),
      diff&&h('div',null,h('strong',null,'版本 '+diff.revision+' → 当前'),
        !readOnly&&button('恢复全部章节与权限',()=>{
          if(window.confirm('将恢复该版本的所有章节和授权。当前版本会保留在历史中。'))
            request('restoreCard',{revision:diff.revision});
        }),
        !diff.changes.length&&!diff.removed.length&&!(diff.moduleChanges?.length)&&h('p',null,'章节无变化'),
        diff.removed.map(title=>h('p',{key:title,style:wrapText},'已移除：'+title)),
        (diff.moduleChanges??[]).map(change=>h('div',{key:change.key},
          h('h4',{style:wrapText},change.key==='safety'?'安全底线':'外部工具'),
          h('p',{style:wrapMeta},'当时未配置 → 当前' ),
          h('textarea',{readOnly:true,style:multiline,'aria-label':'历史保护域差异',
            value:(change.before===null?'（当时未配置）':change.before)+'\n\n—— 当前 ——\n\n'+change.after}),
          !readOnly&&change.before!==null&&button('恢复此域',()=>{
            if(window.confirm('只恢复该保护域，其它章节、保护域与权限保持不变。确认继续？'))
              request('restoreModule',{cardId:card.id,key:change.key,revision:diff.revision,confirmed:true});
          }))),
      diff.changes.map(c=>h('div',{key:c.id},h('h4',{style:wrapText},c.previousTitle&&c.previousTitle!==c.title?c.previousTitle+' → '+c.title:c.title),
        h('p',{style:wrapText},'允许大肥鱼修改：',String(c.wasEditable??'新增'),' → ',String(c.editable)),
        (c.previousPublication||c.published)&&h('p',{style:wrapMeta},provenance(c.previousPublication)+' → '+provenance(c.published)),
        h('textarea',{readOnly:true,style:multiline,value:c.before}),
        h('textarea',{readOnly:true,style:multiline,value:c.after}),
        !readOnly&&c.before&&button(c.previousPublication||c.published?'恢复该节正文与关联':'仅恢复该节正文',
          ()=>request('restore',{section:c.id,revision:diff.revision}))))));
    const modulePanel=key=>modular?moduleEditor(key):h('p',{style:wrapMeta},
      '这张旧卡尚未模块化。请到「人格与设定」选择要迁移的完整章节并显式确认迁移，才能编辑该保护域。');
    return h('div',{style:S.card},
      h('h3',null,'插件角色卡'),
      h('p',{style:S.meta},'本页只管理插件卡。注入仅用于绑定聊天，独立于记忆开关，不会写回 Bridge。'),
      data&&!modern&&h('p',{role:'alert',style:S.warn},'当前插件后端不支持模块化人格卡（缺少 apiVersion:2）。本页保持只读，请升级插件后重新读取。'),
      data?.policy&&!draft&&h('div',null,
        !readOnly&&h('label',null,h('input',{type:'checkbox',disabled:busy||!card,checked:data.policy.enabled===true,
          onChange:e=>request('injection',{enabled:e.target.checked})}),'角色卡注入'),
        h('p',{style:wrapMeta},'Bridge '+({absent:'未接入',on:'开启（含旧版）',off:'关闭',unknown:'状态未知'}[data.policy.bridge]??'状态未知')+
          ' · 投递策略 '+providerText(data.policy.provider)+' · 开关冲突 '+
          (data.policy.conflict===true?'是':data.policy.conflict===false?'否':'未知')),
        data.policy.conflict===true&&h('p',{role:'alert',style:wrapText},'两个开关同时开启，插件已暂停投递。要使用插件卡，请关闭 Bridge 的角色卡注入后重新读取。'),
        h('p',{style:wrapMeta},describeRoleDelivery(data)),
      ),
      h(React.Fragment,null,
        h('div',{style:row},button('重新读取',()=>request('read')),
          readOnly&&h('span',null,data?.readOnly?'只读模式':modern?'':'只读模式（旧后端）'),
          data&&!readOnly&&button('新建插件卡',()=>setDraft({name:'',sections:[blank()]})),
          data&&!readOnly&&button('预览 Bridge 当前卡',()=>request('preview'))),
        data&&!card&&h(React.Fragment,null,
          !draft&&h('p',null,'尚未创建插件角色卡'),
          draft&&sectionEditor),
        card&&h(React.Fragment,null,
          h('div',{style:row},h('select',{style:{...S.input,maxWidth:'100%'},'aria-label':'当前插件卡',disabled:busy||readOnly,value:card.id,
            onChange:e=>{
              if((draft||moduleDirtyRef.current.safety||moduleDirtyRef.current.external)&&
                !window.confirm('当前卡有未保存的修改，切换后会清空这些草稿，继续？'))return;
              request('select',{id:e.target.value});
            }},
            data.choices.map(c=>h('option',{key:c.id,value:c.id},c.name))),
            !readOnly&&button('编辑章节与权限',()=>setDraft(card)),
            !readOnly&&button(data.paused?'恢复自主修改':'暂停自主修改',()=>request('pause',{paused:!data.paused}))),
          h(RoleTabs,{tab:moduleTab,onTab:setModuleTab,busy}),
          moduleTab==='sections'&&h('div',null,sectionEditor,
            !draft&&h(MigrationPanel,{card,readOnly,busy,mapping:migration,setMapping:updateMigration,
              preview:modulePreview,onPreview:previewMigration,onCommit:commitMigration,
              onCancel:()=>{setModulePreview(null);setMigration({});}})),
          moduleTab==='safety'&&modulePanel('safety'),
          moduleTab==='external'&&h('div',null,modulePanel('external'),
            h('p',{style:wrapMeta},'记忆用法由插件按实际挂载工具生成；卡内不提供可编辑的记忆模块。')),
          moduleTab==='history'&&historyPanel,
          h(InjectionPreview,{data,preview:deliveryPreview,canPreview:modern,
            onPreview:()=>request('previewDelivery',{cardId:card.id}),busy}))));
  }
  return {renderRoles,onBindingSnapshot};
}
