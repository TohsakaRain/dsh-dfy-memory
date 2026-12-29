import fs from 'node:fs';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {bytes,check,digest,locate,lockLibrary,replace,stat} from './personal-files.js';
import {readCurrentRoleName} from './role-card.js';
import {rolePolicy} from './role-injection.js';
import {publication,samePublication} from './role-publication.js';

const hash=value=>digest(JSON.stringify(value));
function decode(raw,persona){
  const {schema,checksum,db}=JSON.parse(raw);
  check(schema===1 && checksum===hash(db) && db.persona===persona &&
    Array.isArray(db.cards) && Number.isSafeInteger(db.revision) &&
    typeof db.paused==='boolean' && db.cards.some(c=>c.id===db.active),'卡库校验失败，请先核对备份');
  return db;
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

function validate(sections){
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

export function pluginRoles({dataRoot,bridgeRoot,bridgeConfig,personal}){
  function access(input,owner,delivery=false){
    const {action}=input;
    const write=!['read','diff','preview','previewPublish'].includes(action);
    return personal.authorized(write,(b,guard,store)=>{
      const root=locate(dataRoot,'state/plugin-roles','dir');
      const persona=digest(b.personaId);
      const file=locate(root,persona+'.json');
      function run(){
        guard();
        const previous=stat(file)?bytes(file):null;
        check(previous||!stat(locate(root,persona+'.bak')),'当前卡库缺失，请先核对备份');
        const db=previous?decode(previous,persona):{persona,cards:[],paused:false,active:null,revision:0};
        const policy=()=>rolePolicy(bridgeConfig,b,db.injectEnabled===true);
        if(delivery){
          if(!db.injectEnabled)return {policy:{provider:'none'}};
          const active=db.cards.find(c=>c.id===db.active);
          return {policy:policy(),epoch:db.injectEpoch,card:{id:active.id,name:active.name,...active.history.at(-1)}};
        }
        const token=()=>hash([b.grant,b.revision,root,db]);
        const version=token();
        let card=db.cards.find(c=>c.id===db.active);
        const current=card?.history.at(-1);
        const choices=()=>db.cards.map(({id,name})=>({id,name}));
        function view(){
          const item=card?.history.at(-1);
          const result={version:token(),paused:db.paused,card:card?{id:card.id,name:card.name,
            revision:item.revision,at:item.at,by:item.by,sections:item.sections}:null};
          if(owner){result.choices=choices();result.policy=policy();}
          if(card)result.history=card.history.slice().reverse().map(({revision,at,by,publication})=>({revision,at,by,
            ...(publication?{publication:{section:publication.section,from:publication.from}}:{})}));
          return result;
        }
        if(!owner)check(card,'尚未配置插件角色卡，请在设置页建卡');
        if(action==='read')return view();
        if(action==='preview'){
          check(owner);
          return {...view(),draft:preview(bridgeRoot)};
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
        check(input.version===version,'角色卡或授权已变更，请重新读取');
        const old=card?.history.find(v=>v.revision===input.revision);
        if(action==='diff'){
          check(old,'未找到版本');
          return {changes:current.sections.map(s=>{
            const before=old.sections.find(x=>x.id===s.id);
            return {id:s.id,title:s.title,previousTitle:before?.title,before:before?.text??'',after:s.text,
              previousPublication:before?.published,published:s.published,
              wasEditable:before?.editable,editable:s.editable};
          }).filter(x=>x.before!==x.after||x.wasEditable!==x.editable||x.previousTitle!==x.title||
            !samePublication(x.previousPublication,x.published)),
          removed:old.sections.filter(s=>!current.sections.some(x=>x.id===s.id)).map(s=>s.title)};
        }
        let sections;
        if(publishing){
          const {target,text,selected,proof}=publishing;
          sections=structuredClone(current.sections);
          const next=sections.find(s=>s.id===target.id);
          next.text=text;
          next.published=selected;
          validate(sections);
          if(action==='previewPublish')return {proof,section:target.id,revision:current.revision,
            before:target.text,after:text,previousPublication:target.published,published:selected};
          if(target.text===text && samePublication(target.published,selected))return {...view(),unchanged:true};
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
          sections=structuredClone(old.sections);
        }else if(owner && action==='pause'){
          check(typeof input.paused==='boolean');
          db.paused=input.paused;
        }else if(owner && ['create','edit'].includes(action)){
          check(label(input.name)&&!db.cards.some(c=>c.name===input.name&&(action==='create'||c!==card)),'卡名无效或重复');
          if(input.source)check(action==='create'&&preview(bridgeRoot).source===input.source,'原卡已变化，请重新预览');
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
        }else{
          check(current && (owner||!db.paused),'自主修改已暂停');
          sections=structuredClone(current.sections);
          const target=sections.find(s=>s.id===input.section);
          check(target && (owner||target.editable),'章节未授权');
          delete target.published;
          if(action==='restore'){
            const saved=old?.sections.find(s=>s.id===target.id);
            check(saved && (owner||saved.editable),'历史章节未授权或不存在');
            target.text=saved.text;
            if(saved.published)target.published=saved.published;
          }else{
            check(action==='write'&&typeof input.text==='string'&&input.text.trim().length>=50&&input.text.length<=3000,'自主正文需 50～3000 字');
            target.text=input.text.trim();
          }
        }
        db.revision++;
        if(sections){
          validate(sections);
          const event={revision:db.revision,at:Date.now(),by:owner?'owner':'self',sections};
          if(publishing)event.publication={section:input.section,from:current.revision,
            proof:publishing.proof,scope:hash([b.grant,b.revision])};
          card.history.push(event);
        }
        const data=JSON.stringify({schema:1,db,checksum:hash(db)});
        check(Buffer.byteLength(data)<=32*1024*1024,'版本库达到容量上限，请先备份');
        guard();
        if(previous)replace(locate(root,persona+'.bak'),previous,guard);
        replace(file,data,()=>{
          if(publishing)check(publication(store,input,card,current).proof===publishing.proof,'来源已变化，请重新预览');
          if(input.source)check(preview(bridgeRoot).source===input.source,'原卡已变化，请重新预览');
          check(previous?bytes(file).equals(previous):!stat(file),'卡库发生变化');
          guard();
        });
        return view();
      }
      return write?lockLibrary(root,run):run();
    });
  }
  return {panel:input=>access(input,true),tool:input=>access(input,false),
    delivery:()=>access({action:'read'},false,true)};
}
