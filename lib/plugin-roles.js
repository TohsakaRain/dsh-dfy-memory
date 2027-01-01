import fs from 'node:fs';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {bytes,check,digest,locate,lockLibrary,replace,stat} from './personal-files.js';
import {readCurrentRoleName} from './role-card.js';
import {rolePolicy,renderCard} from './role-injection.js';
import {publication,samePublication} from './role-publication.js';
import {
  isModular,moduleChanges,modulesOf,mapSectionsToModules,normalizeModuleText,normalizeModules,
} from './role-modules.js';

const hash=value=>digest(JSON.stringify(value));
const NEW_ACTIONS=new Set(['setModule','restoreModule','previewModules','migrateModules','previewDelivery']);
const READ_ACTIONS=new Set(['read','diff','preview','previewPublish','previewModules','previewDelivery']);
const PANEL_FIELDS={
  read:['version'], preview:['version'], diff:['version','revision'],
  previewPublish:['version','section','publish'], publish:['version','section','publish','proof'],
  injection:['version','enabled'], select:['version','id'], restoreCard:['version','revision'],
  pause:['version','paused'], create:['version','name','sections','modules','source'],
  edit:['version','cardId','name','sections','modules'],
  write:['version','section','text'], restore:['version','section','revision'],
  setModule:['version','cardId','key','text','confirmed'],
  restoreModule:['version','cardId','key','revision','confirmed'],
  previewModules:['version','cardId','mapping'],
  migrateModules:['version','cardId','mapping','proof','confirmed'],
  previewDelivery:['version','cardId'],
};
const TOOL_FIELDS={
  read:[], diff:['version','revision','section','publish'], previewPublish:['version','section','publish'],
  publish:['version','section','publish','proof'], write:['version','section','text'],
  restore:['version','section','revision'],
};
function validInput(input,owner,delivery){
  check(input && typeof input==='object' && !Array.isArray(input),'请求格式不正确');
  const map=delivery?{read:['action']}:owner?PANEL_FIELDS:TOOL_FIELDS;
  const {action}=input;
  check(typeof action==='string' && Object.hasOwn(map,action),'未知操作');
  const allowed=new Set(['action',...(owner?['apiVersion']:[]),...map[action]]);
  check(Object.keys(input).every(key=>input[key]===undefined||allowed.has(key)),'请求包含无效字段或混合操作');
  return action;
}
function decode(raw,persona){
  const {schema,checksum,db}=JSON.parse(raw);
  check((schema===1||schema===2) && checksum===hash(db) && db.persona===persona &&
    Array.isArray(db.cards) && Number.isSafeInteger(db.revision) &&
    typeof db.paused==='boolean' && db.cards.some(c=>c.id===db.active),'卡库校验失败，请先核对备份');
  for(const card of db.cards){
    check(typeof card?.id==='string' && typeof card?.name==='string' && Array.isArray(card.history),'卡库校验失败，请先核对备份');
    for(const item of card.history){
      check(Number.isSafeInteger(item?.revision) && Number.isSafeInteger(item?.at) &&
        (item?.by==='owner'||item?.by==='self') && Array.isArray(item?.sections),'卡库校验失败，请先核对备份');
      validate(item.sections,item.modules);
      if(item.moduleSource!==undefined){
        check(item.moduleSource && Number.isSafeInteger(item.moduleSource.revision) &&
          Array.isArray(item.moduleSource.mapping) &&
          item.moduleSource.mapping.every(x=>x && typeof x.section==='string' &&
            (x.key==='safety'||x.key==='external')),'卡库校验失败，请先核对备份');
      }
    }
  }
  return {schema,db};
}

export function verifyRoleCopy(src,dst){
  const root=locate(src,'state/plugin-roles','dir');
  if(!stat(root))return;
  const target=locate(dst,'state/plugin-roles','dir');
  for(const name of fs.readdirSync(root)){
    if(name==='versions'){
      check(!fs.readdirSync(locate(root,name,'dir')).length,'卡库写入尚未完成');
      continue;
    }
    check(/^[a-f0-9]{64}\.(json|bak)$/.test(name),'卡库存在未确认文件');
    const raw=bytes(locate(root,name));
    decode(raw,name.split('.')[0]);
    check(raw.equals(bytes(locate(target,name))),'角色卡迁移校验失败');
  }
}
const heading=/^#{1,6}\s/m;
const plain=s=>typeof s==='string' && s.trim() && s.isWellFormed() && !/[\0\r\u2028\u2029]/.test(s);
const label=s=>plain(s)&&s.length<=100&&!s.includes('\n')&&!s.startsWith('#');
const modes=/[\[〔（(]\s*(?:[一二12]\s*代|v[12]|reserved2?)\s*[\]〕）)]/i;

function validate(sections,modules){
  check(Array.isArray(sections)&&sections.length>0&&sections.length<=64,'需要 1 至 64 个章节');
  const titles=new Set();
  let size=0;
  for(const [i,s] of sections.entries()){
    const level=s.level??2;
    check(level===2 || (level===1&&i===0) ||
      (level===3&&i>0&&(sections[i-1].level??2)>=2),'标题层级无效');
    check(label(s.title)&&!modes.test(s.title)&&!titles.has(s.title.trim()),'标题重复、无效或含模式标记');
    titles.add(s.title.trim());
    const group=level===2&&s.text===''&&!s.editable&&sections[i+1]?.level===3;
    check(group||(plain(s.text)&&!heading.test(s.text)),'正文不能为空或包含标题');
    check(typeof s.editable==='boolean');
    size+=Buffer.byteLength(s.title+s.text)+(s.level?level+5:6);
  }
  if(modules!==undefined&&modules!==null){
    const normalized=normalizeModules(modules);
    size+=Buffer.byteLength(normalized.safety)+Buffer.byteLength(normalized.external);
  }
  check(size<=65536,'卡片超过 64 KiB');
}

// Only the owner can explicitly request a read-only snapshot of the active Bridge card.
function preview(root){
  check(root&&path.isAbsolute(root),'未配置 Bridge');
  locate(root,'state/current-role.json');
  const name=readCurrentRoleName(root);
  check(/^[\w\u4e00-\u9fff-]{1,40}$/.test(name),'没有可导入的当前卡');
  const text=new TextDecoder('utf-8',{fatal:true}).decode(bytes(locate(root,'roles/'+name+'.md'),65536)).replaceAll('\r\n','\n');
  const sections=[];
  for(const line of text.split('\n')){
    if(!sections.length && /^#\s+/.test(line)){
      check(!modes.test(line),'卡名含模式标记，请手工映射');
      sections.push({title:'文件头',text:line.slice(1).trim(),editable:false});
      continue;
    }
    if(/^##\s+/.test(line)){
      sections.push({title:line.slice(2).trim(),text:'',editable:false});
    }else{
      check(!heading.test(line) && (sections.length||!line.trim()),'存在文件头或嵌套标题，请手工映射');
      if(sections.length)sections.at(-1).text+=line+'\n';
    }
  }
  for(const section of sections)section.text=section.text.trim();
  validate(sections);
  check(sections.filter(s=>/^二[、.．]?\s*我现在的样子$/.test(s.title)).length===1,'缺少唯一第二节，请手工映射');
  return {name,sections,source:hash([name,text])};
}

function saveMigrationSnapshot(dataRoot,persona,revision,previous){
  const root=locate(dataRoot,'state/plugin-role-snapshots','dir');
  fs.mkdirSync(root,{recursive:true,mode:0o700});
  const directory=stat(root);
  check(directory?.isDirectory() && !directory.isSymbolicLink(),'迁移快照目录不可用');
  const file=path.join(root,`${persona.slice(0,16)}-${revision}-${randomUUID()}.json`);
  try{
    fs.writeFileSync(file,previous,{flag:'wx',mode:0o600});
    check(bytes(file).equals(previous),'迁移快照校验失败');
  }catch(error){check(false,error?.message==='迁移快照校验失败'?'迁移快照校验失败':'迁移快照写入失败');}
  return file;
}

export function pluginRoles({dataRoot,bridgeRoot,bridgeConfig,personal,guide}){
  function access(input,owner,delivery=false,refresh=false){
    let action;
    try{action=validInput(input,owner,delivery);}
    catch(error){return {ok:false,error:error?.message??'请求格式不正确'};}
    const write=refresh||!READ_ACTIONS.has(action);
    return personal.authorized(write,(b,guard,store)=>{
      const root=locate(dataRoot,'state/plugin-roles','dir');
      const persona=digest(b.personaId);
      const file=locate(root,persona+'.json');
      function run(){
        guard();
        const previous=stat(file)?bytes(file):null;
        check(previous||!stat(locate(root,persona+'.bak')),'当前卡库缺失，请先核对备份');
        const loaded=previous?decode(previous,persona):
          {schema:1,db:{persona,cards:[],paused:false,active:null,revision:0}};
        const sourceSchema=loaded.schema;
        const db=loaded.db;
        const policy=()=>rolePolicy(bridgeConfig,b,db.injectEnabled===true);
        let card=db.cards.find(c=>c.id===db.active);
        let current=card?.history.at(-1);
        function exportView(){
          if(!card)return;
          const text=renderCard({...card,...card.history.at(-1)});
          store.renderRole('> 当前插件人格卡 · 第 '+card.history.at(-1).revision+' 版 · 只读阅读版，修改请在插件内进行。\n\n'+text+'\n');
        }
        if(refresh){exportView();return {};}
        if(delivery){
          if(!db.injectEnabled)return {policy:{provider:'none'}};
          return {policy:policy(),epoch:db.injectEpoch,
            card:card?{id:card.id,name:card.name,...current,modular:isModular(current),
              modules:modulesOf(current)}:null,
            guide:typeof guide==='function'?String(guide()??''):''};
        }
        const token=()=>hash([b.grant,b.revision,root,db]);
        const version=token();
        const choices=()=>db.cards.map(({id,name})=>({id,name}));
        function view(){
          const item=card?.history.at(-1);
          const result={ok:true,apiVersion:2,version:token(),paused:db.paused,card:card?{id:card.id,name:card.name,
            revision:item.revision,at:item.at,by:item.by,sections:item.sections,
            modular:isModular(item),modules:modulesOf(item)}:null};
          if(owner){result.choices=choices();result.policy=policy();}
          if(card)result.history=card.history.slice().reverse().map(({revision,at,by,publication,modules})=>({revision,at,by,
            ...(owner && isModular({modules})?{modules:modulesOf({modules})}:{}),
            ...(publication?{publication:{section:publication.section,from:publication.from}}:{})}));
          return result;
        }
        if(!owner)check(card,'尚未配置插件角色卡，请在设置页建卡');
        if(action==='read')return view();
        if(action==='preview'){
          check(owner);
          return {...view(),draft:preview(bridgeRoot)};
        }
        if(owner && NEW_ACTIONS.has(action))check(input.apiVersion===2,'请升级设置面板后再使用模块功能');
        // Old panels cannot safely rewrite a modular card: they would silently
        // erase modules. Role tools keep their narrower section contract.
        if(owner && card && current && isModular(current) && input.apiVersion!==2 &&
          ['edit','restoreCard','publish','write','restore'].includes(action))
          check(false,'旧版面板不支持模块化角色卡，请升级后重试');
        if(action==='previewDelivery'){
          check(owner);
          check(card && input.cardId===card.id,'当前卡已变化，请重新读取');
          check(input.version===version,'角色卡或授权已变更，请重新读取');
          const p=policy();
          const guideText=typeof guide==='function'?String(guide()??''):'';
          let reason=null;
          if(p.provider!=='plugin')reason=p.provider==='bridge'?'Bridge 正在提供角色卡，插件不重复投递':
            p.provider==='none'?'插件角色卡未启用':'当前路由阻塞或权限异常';
          return {ok:true,version,provider:p.provider,body:renderCard({...card,...current,modules:modulesOf(current),
            modular:isModular(current)}),guide:guideText,reason};
        }
        let publishing;
        if(action==='publish'||action==='previewPublish'){
          check(!owner && current && !db.paused,'自主发布已暂停或未配置');
          publishing=publication(store,input,card,current);
          if(action==='publish'){
            check(input.proof===publishing.proof,'发布内容或版本已变，请重新预览');
            if(current.publication?.proof===input.proof && current.publication.scope===hash([b.grant,b.revision]))
              return {...view(),unchanged:true};
          }
        }
        const replayable=action==='publish'&&current?.publication?.proof===input.proof&&
          current.publication.scope===hash([b.grant,b.revision]);
        if(!replayable)check(input.version===version,'角色卡或授权已变更，请重新读取');
        const old=card?.history.find(v=>v.revision===input.revision);
        if(action==='diff'){
          check(old,'未找到版本');
          const result={changes:current.sections.map(s=>{
            const before=old.sections.find(x=>x.id===s.id);
            return {id:s.id,title:s.title,previousTitle:before?.title,before:before?.text??'',after:s.text,
              previousPublication:before?.published,published:s.published,
              wasEditable:before?.editable,editable:s.editable};
          }).filter(x=>x.before!==x.after||x.wasEditable!==x.editable||x.previousTitle!==x.title||
            !samePublication(x.previousPublication,x.published)),
          removed:old.sections.filter(s=>!current.sections.some(x=>x.id===s.id)).map(s=>s.title)};
          if(owner)result.moduleChanges=moduleChanges(old,current);
          return result;
        }
        const currentModules=current?modulesOf(current):null;
        const currentModular=!!current&&isModular(current);
        const snapshotRevision=current?.revision??db.revision;
        let sections,eventModules=null,moduleSource=null;
        if(action==='previewModules'||action==='migrateModules'){
          check(owner);check(card&&input.cardId===card.id,'当前卡已变化，请重新读取');
          const mapped=mapSectionsToModules(current,input.mapping,currentModular?currentModules:null);
          validate(mapped.sections,mapped.modules);
          const proof=hash([version,card.id,current.revision,input.mapping,mapped.sections,mapped.modules]);
          if(action==='previewModules')return {ok:true,version,sections:mapped.sections,modules:mapped.modules,proof};
          check(input.confirmed===true,'请确认迁移内容');
          check(input.proof===proof,'迁移内容或版本已变，请重新预览');
          sections=mapped.sections;eventModules=mapped.modules;
          moduleSource={revision:current.revision,mapping:mapped.mapping};
        }else if(action==='setModule'||action==='restoreModule'){
          check(owner);check(card&&input.cardId===card.id,'当前卡已变化，请重新读取');
          check(currentModular,'旧卡需先显式迁移才能修改保护域');
          check(input.key==='safety'||input.key==='external','未知保护域');
          let text;
          if(action==='setModule'){
            check(input.confirmed===true,'请确认保存该保护域');
            text=normalizeModuleText(input.text);
          }else{
            check(input.confirmed===true,'请确认恢复该保护域');
            const saved=card.history.find(v=>v.revision===input.revision);
            check(saved&&isModular(saved),'该历史版本没有可恢复的保护域');
            text=modulesOf(saved)[input.key];
          }
          const modules={...currentModules,[input.key]:text};
          if(modules.safety===currentModules.safety&&modules.external===currentModules.external)
            return {...view(),unchanged:true};
          sections=structuredClone(current.sections);eventModules=normalizeModules(modules);
        }else if(publishing){
          const {target,text,selected,proof}=publishing;
          sections=structuredClone(current.sections);
          const next=sections.find(s=>s.id===target.id);
          next.text=text;
          next.published=selected;
          validate(sections,currentModular?currentModules:null);
          if(action==='previewPublish')return {proof,section:target.id,revision:current.revision,
            before:target.text,after:text,previousPublication:target.published,published:selected};
          if(target.text===text && samePublication(target.published,selected))return {...view(),unchanged:true};
          if(currentModular)eventModules=currentModules;
        }else if(owner && action==='injection'){
          check(card && typeof input.enabled==='boolean','请先创建插件卡');
          db.injectEnabled=input.enabled;
          db.injectEpoch=db.revision+1;
        }else if(owner && action==='select'){
          card=db.cards.find(c=>c.id===input.id);
          check(card);
          db.active=card.id;
          db.injectEpoch=db.revision+1;
        }else if(owner && action==='restoreCard'){
          check(old,'未找到版本');
          const migrated=new Set(card.history.flatMap(v=>(v.moduleSource?.mapping??[]).map(x=>x.section)));
          if(old.sections.some(s=>migrated.has(s.id)&&!current.sections.some(x=>x.id===s.id)))
            check(false,'已迁入保护域的章节不能整卡恢复，请逐节恢复合法章节');
          sections=structuredClone(old.sections);
          if(currentModular)eventModules=currentModules;
        }else if(owner && action==='pause'){
          check(typeof input.paused==='boolean');
          db.paused=input.paused;
        }else if(owner && ['create','edit'].includes(action)){
          check(label(input.name)&&!db.cards.some(c=>c.name===input.name&&(action==='create'||c!==card)),'卡名无效或重复');
          if(input.source)check(action==='create'&&preview(bridgeRoot).source===input.source,'原卡已变化，请重新预览');
          if(input.modules!==undefined){
            check(action==='create'||currentModular,'旧卡需先显式迁移才能增加保护域');
            const modules=normalizeModules(input.modules);
            if(action==='edit')check(hash(modules)===hash(currentModules),'普通修订不能同时清空或改写保护域');
            eventModules=modules;
          }else if(action==='edit'&&currentModular)eventModules=currentModules;
          validate(input.sections);
          const ids=new Set();
          sections=input.sections.map(({id,title,text,editable,level})=>{
            if(id!==undefined)check(action==='edit'&&current.sections.some(s=>s.id===id)&&!ids.has(id));
            ids.add(id);
            const prior=current?.sections.find(s=>s.id===id);
            return {id:id??randomUUID(),title,text,editable,...(level?{level}:{}),
              ...(prior?.published && prior.text===text?{published:prior.published}:{})};
          });
          if(action==='create'){
            card={id:randomUUID(),history:[]};
            db.cards.push(card);
            db.active=card.id;
          }
          check(card);
          card.name=input.name;
          if(action==='create'&&input.modules===undefined)eventModules=null;
          if(action==='edit'&&!currentModular)eventModules=null;
        }else{
          check(current && (owner||!db.paused),'自主修改已暂停');
          sections=structuredClone(current.sections);
          const target=sections.find(s=>s.id===input.section);
          check(target && (owner||target.editable),'章节未授权');
          delete target.published;
          if(action==='restore'){
            check(old,'未找到版本');
            const saved=old.sections.find(s=>s.id===target.id);
            check(saved && (owner||saved.editable),'历史章节未授权或不存在');
            target.text=saved.text;
            if(saved.published)target.published=saved.published;
          }else{
            check(action==='write'&&typeof input.text==='string'&&input.text.trim().length>=50&&input.text.length<=3000,'自主正文需 50～3000 字');
            target.text=input.text.trim();
          }
          if(currentModular)eventModules=currentModules;
        }
        db.revision++;
        if(sections){
          validate(sections,eventModules??(currentModular?currentModules:null));
          const event={revision:db.revision,at:Date.now(),by:owner?'owner':'self',sections};
          if(eventModules)event.modules=normalizeModules(eventModules);
          if(moduleSource)event.moduleSource=moduleSource;
          if(publishing)event.publication={section:input.section,from:current.revision,
            proof:publishing.proof,scope:hash([b.grant,b.revision])};
          card.history.push(event);
        }
        const outputSchema=sourceSchema===2 ||
          db.cards.some(entry=>entry.history.some(event=>isModular(event))) ? 2 : 1;
        const upgrading=!!previous&&sourceSchema===1&&outputSchema===2;
        const data=JSON.stringify({schema:outputSchema,db,checksum:hash(db)});
        check(Buffer.byteLength(data)<=32*1024*1024,'版本库达到容量上限，请先备份');
        guard();
        if(upgrading||action==='migrateModules')
          saveMigrationSnapshot(dataRoot,persona,snapshotRevision,previous);
        if(previous)replace(locate(root,persona+'.bak'),previous,guard);
        replace(file,data,()=>{
          if(publishing)check(publication(store,input,card,current).proof===publishing.proof,'来源已变化，请重新预览');
          if(input.source)check(preview(bridgeRoot).source===input.source,'原卡已变化，请重新预览');
          check(previous?bytes(file).equals(previous):!stat(file),'卡库发生变化');
          guard();
        });
        // The card has committed. A failed derived export must not re-run the edit.
        try{exportView();}catch{return {...view(),viewPending:true};}
        return view();
      }
      if(refresh&&!stat(file))return {};
      return write?lockLibrary(root,run):run();
    });
  }
  return {panel:input=>access(input,true),tool:input=>access(input,false),
    refreshView:()=>access({action:'read'},true,false,true),
    delivery:()=>access({action:'read'},false,true)};
}
