import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createBinding} from '../lib/session-binding.js';
import {createMemoryFacade,resolvePaths,registerTools} from '../index.js';
import {digest} from '../lib/personal-files.js';
import {roleTurn} from '../lib/role-injection.js';

function fixture(t){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'dfy-m10-role-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const binding=createBinding({bindingFile:path.join(dir,'binding.json')});
  binding.change('chat',0);
  const dataRoot=path.join(dir,'data'),bridgeRoot=path.join(dir,'bridge');
  const make=options=>createMemoryFacade(resolvePaths({dataRoot}),{binding,bridgeRoot,...options});
  const facade=make();
  const panel=body=>facade.role.panel(body);
  const tool=body=>facade.role.tool(body);
  const read=()=>panel({action:'read'});
  const tools=async()=>{
    const specs=new Map();
    registerTools({tools:{register:spec=>specs.set(spec.name,spec)}},facade);
    return {specs,run:(name,args={})=>specs.get(name).execute(args)};
  };
  return {dir,dataRoot,bridgeRoot,binding,facade,make,panel,tool,read,tools};
}
const body='这是一个足够长的普通章节正文，用于验证授权边界。'.repeat(3);
function createRole(f, {modules={safety:'',external:''}, name='卡', sections=[
  {title:'身份',text:'固定身份',editable:false},{title:'近况',text:'原始内容',editable:true},
]}={}){
  const result=f.panel({action:'create',apiVersion:2,version:f.read().version,name,sections,modules});
  assert.equal(result.ok,true,result.error);
  return result;
}
function writeLegacy(f,sections,title='底线说明'){
  const root=path.join(f.dataRoot,'state','plugin-roles');
  fs.mkdirSync(root,{recursive:true});
  const persona=digest('default');
  const db={persona,cards:[{id:'old-card',name:'旧卡',history:[{revision:1,at:1000,by:'owner',sections}]}],
    active:'old-card',revision:1,paused:false,injectEnabled:false,injectEpoch:0};
  fs.writeFileSync(path.join(root,persona+'.json'),JSON.stringify({schema:1,db,checksum:digest(JSON.stringify(db))}));
  return {file:path.join(root,persona+'.json'),bytes:fs.readFileSync(path.join(root,persona+'.json')),title};
}

test('M10 C47 schema 1 cards read unchanged, preview migration and cancel leaves bytes and protection untouched',t=>{
  const f=fixture(t);
  const sections=[
    {id:'s1',title:'底线说明',text:'普通标题恰含底线也不能自动认领',editable:true},
    {id:'s2',title:'身份',text:'保持原样',editable:false},
    {id:'s3',title:'近况',text:'保留普通区',editable:true},
  ];
  const legacy=writeLegacy(f,sections);
  const read=f.read();
  assert.equal(read.ok,true);
  assert.equal(read.apiVersion,2);
  assert.equal(read.card.modular,false);
  assert.deepEqual(read.card.modules,{safety:'',external:''});
  assert.deepEqual(read.card.sections,sections);
  assert.equal(read.card.name,'旧卡');
  assert.ok(fs.readFileSync(legacy.file).equals(legacy.bytes));
  const preview=f.panel({action:'previewModules',apiVersion:2,version:read.version,cardId:'old-card',
    mapping:[{section:'s1',key:'safety'}]});
  assert.equal(preview.ok,true,preview.error);
  assert.match(preview.modules.safety,/底线说明/);
  assert.equal(preview.sections.some(section=>section.id==='s1'),false);
  assert.ok(preview.proof);
  assert.ok(fs.readFileSync(legacy.file).equals(legacy.bytes),'预览与取消不得落库');
  const direct=f.panel({action:'setModule',apiVersion:2,version:read.version,cardId:'old-card',
    key:'safety',text:'旧卡不能直接写保护域',confirmed:true});
  assert.equal(direct.ok,false);
  assert.match(direct.error,/显式迁移/);
  const edited=f.panel({action:'edit',apiVersion:2,version:read.version,cardId:'old-card',name:'旧卡',
    sections:read.card.sections.map(section=>section.id==='s1'?{...section,text:'常规修订保留普通区'}:section)});
  assert.equal(edited.ok,true,edited.error);
  assert.equal(edited.card.modular,false);
  assert.deepEqual(edited.card.modules,{safety:'',external:''});
  assert.deepEqual(edited.card.sections.map(section=>section.id),['s1','s2','s3']);
});

test('M10 C48 migration is proof bound, saved as a snapshot, replays rejected and old section restore cannot reopen modules',t=>{
  const f=fixture(t);
  const sections=[
    {id:'s1',title:'身份',text:'固定身份',editable:false},
    {id:'s2',title:'可迁移',text:'迁移前正文',editable:true},
    {id:'s3',title:'保留',text:'普通区仍在',editable:true},
  ];
  const legacy=writeLegacy(f,sections);
  let snap=f.read();
  const preview=f.panel({action:'previewModules',apiVersion:2,version:snap.version,cardId:'old-card',
    mapping:[{section:'s2',key:'safety'}]});
  assert.equal(preview.ok,true,preview.error);
  const migrated=f.panel({action:'migrateModules',apiVersion:2,version:snap.version,cardId:'old-card',
    mapping:[{section:'s2',key:'safety'}],proof:preview.proof,confirmed:true});
  assert.equal(migrated.ok,true,migrated.error);
  assert.equal(migrated.card.modular,true);
  assert.match(migrated.card.modules.safety,/可迁移[\s\S]*迁移前正文/);
  assert.deepEqual(migrated.card.sections.map(section=>section.id),['s1','s3']);
  const parsed=JSON.parse(fs.readFileSync(legacy.file,'utf8'));
  assert.equal(parsed.schema,2);
  const latest=parsed.db.cards[0].history.at(-1);
  assert.deepEqual(latest.moduleSource,{revision:1,mapping:[{section:'s2',key:'safety'}]});
  const snapshots=path.join(f.dataRoot,'state','plugin-role-snapshots');
  const snapFiles=fs.readdirSync(snapshots);
  assert.equal(snapFiles.length,1);
  assert.ok(fs.readFileSync(path.join(snapshots,snapFiles[0])).equals(legacy.bytes),'迁移前必须保留原库完整快照');
  const replay=f.panel({action:'migrateModules',apiVersion:2,version:migrated.version,cardId:'old-card',
    mapping:[{section:'s2',key:'safety'}],proof:preview.proof,confirmed:true});
  assert.equal(replay.ok,false);
  const difference=f.panel({action:'diff',version:migrated.version,revision:1});
  assert.equal(difference.ok,true,difference.error);
  assert.ok(difference.moduleChanges.some(change=>change.key==='safety'&&change.before===null&&
    /迁移前正文/.test(change.after)));
  const restore=f.panel({action:'restoreCard',apiVersion:2,version:migrated.version,revision:1});
  assert.equal(restore.ok,false);
  assert.match(restore.error,/保护域|逐节/);
  assert.equal(f.panel({action:'read'}).card.modular,true);
});

test('M10 C47/C48 legacy regular operations keep schema 1 and the first confirmed modular write snapshots and upgrades once',async t=>{
  const f=fixture(t);
  const sections=[
    {id:'s1',title:'身份',text:'固定身份',editable:false},
    {id:'s2',title:'近况',text:'原始内容',editable:true},
    {id:'s3',title:'保留',text:'保留普通区',editable:true},
  ];
  const legacy=writeLegacy(f,sections);
  const read=()=>JSON.parse(fs.readFileSync(legacy.file,'utf8'));
  const expectLegacy=label=>{
    const parsed=read();
    assert.equal(parsed.schema,1,label+' 不能隐式升级旧库');
    assert.ok(parsed.db.cards.every(card=>card.history.every(item=>item.modules===undefined)),
      label+' 不能增加模块字段');
    assert.equal(parsed.checksum,digest(JSON.stringify(parsed.db)));
    return parsed;
  };
  expectLegacy('读取旧库');
  let state=f.read();
  assert.equal(state.card.modular,false);
  const edited=f.panel({action:'edit',apiVersion:2,version:state.version,cardId:'old-card',
    name:'旧卡修订',sections:state.card.sections.map(section=>section.id==='s2'
      ? {...section,text:'常规修订正文'} : section)});
  assert.equal(edited.ok,true,edited.error);
  expectLegacy('普通编辑');
  const tools=await f.tools();
  const written=await tools.run('dfy_role_write',{version:edited.version,section:'s2',text:body});
  assert.equal(written.ok,true,written.error);
  expectLegacy('自主修改');
  const paused=f.panel({action:'pause',apiVersion:2,version:written.version,paused:true});
  assert.equal(paused.ok,true,paused.error);
  expectLegacy('暂停');
  const injected=f.panel({action:'injection',apiVersion:2,version:paused.version,enabled:true});
  assert.equal(injected.ok,true,injected.error);
  expectLegacy('注入开关');
  const created=f.panel({action:'create',apiVersion:2,version:injected.version,name:'另一旧卡',
    sections:[{title:'身份',text:'第二卡身份',editable:false}]});
  assert.equal(created.ok,true,created.error);
  assert.equal(created.card.modular,false);
  expectLegacy('创建普通卡');
  const selected=f.panel({action:'select',apiVersion:2,version:created.version,id:'old-card'});
  assert.equal(selected.ok,true,selected.error);
  expectLegacy('切卡');
  assert.equal(fs.existsSync(path.join(f.dataRoot,'state','plugin-role-snapshots')),false,
    '没有真正模块化写入前不得产生迁移快照');
  const beforeUpgrade=fs.readFileSync(legacy.file);
  const preview=f.panel({action:'previewModules',apiVersion:2,version:selected.version,cardId:'old-card',
    mapping:[{section:'s2',key:'safety'}]});
  assert.equal(preview.ok,true,preview.error);
  const attempts=[
    {action:'migrateModules',apiVersion:2,version:selected.version,cardId:'old-card',
      mapping:[{section:'s2',key:'safety'}],proof:preview.proof,confirmed:true},
    {action:'migrateModules',apiVersion:2,version:selected.version,cardId:'old-card',
      mapping:[{section:'s2',key:'safety'}],proof:preview.proof,confirmed:true},
  ];
  const results=await Promise.all([Promise.resolve().then(()=>f.panel(attempts[0])),
    Promise.resolve().then(()=>f.panel(attempts[1]))]);
  assert.equal(results.filter(result=>result.ok).length,1,'并发模块化只能有一个成功');
  assert.equal(results.filter(result=>!result.ok).length,1);
  const parsed=read();
  assert.equal(parsed.schema,2);
  assert.equal(parsed.checksum,digest(JSON.stringify(parsed.db)));
  const snapshots=path.join(f.dataRoot,'state','plugin-role-snapshots');
  const files=fs.readdirSync(snapshots);
  assert.equal(files.length,1,'并发升级只保留一份迁移前完整快照');
  assert.ok(fs.readFileSync(path.join(snapshots,files[0])).equals(beforeUpgrade));
  const backup=legacy.file.replace(/\.json$/,'.bak');
  assert.ok(fs.readFileSync(backup).equals(beforeUpgrade),'升级前的完整旧库保留在 .bak');
});

test('M10 C48 first modular card creation and failed migration snapshot preserve recoverable legacy bytes',t=>{
  const f=fixture(t);
  const sections=[
    {id:'s1',title:'身份',text:'固定身份',editable:false},
    {id:'s2',title:'可迁移',text:'迁移前正文',editable:true},
  ];
  const legacy=writeLegacy(f,sections);
  const imported=f.panel({action:'create',apiVersion:2,version:f.read().version,name:'模块卡',
    sections:[{title:'身份',text:'模块卡身份',editable:false}],
    modules:{safety:'模块卡底线',external:''}});
  assert.equal(imported.ok,true,imported.error);
  const created=JSON.parse(fs.readFileSync(legacy.file,'utf8'));
  assert.equal(created.schema,2);
  const snapshots=path.join(f.dataRoot,'state','plugin-role-snapshots');
  const files=fs.readdirSync(snapshots);
  assert.equal(files.length,1);
  assert.ok(fs.readFileSync(path.join(snapshots,files[0])).equals(legacy.bytes),
    '创建首张模块化卡前必须保存完整旧库');
  const g=fixture(t);
  const legacy2=writeLegacy(g,sections);
  const backup=legacy2.file.replace(/\.json$/,'.bak');
  fs.writeFileSync(backup,'previous-backup-sentinel');
  const blocker=path.join(g.dataRoot,'state','plugin-role-snapshots');
  fs.mkdirSync(path.dirname(blocker),{recursive:true});
  fs.writeFileSync(blocker,'not a directory');
  const state=g.read();
  const preview=g.panel({action:'previewModules',apiVersion:2,version:state.version,cardId:'old-card',
    mapping:[{section:'s2',key:'safety'}]});
  assert.equal(preview.ok,true,preview.error);
  const failed=g.panel({action:'migrateModules',apiVersion:2,version:state.version,cardId:'old-card',
    mapping:[{section:'s2',key:'safety'}],proof:preview.proof,confirmed:true});
  assert.equal(failed.ok,false);
  assert.ok(fs.readFileSync(legacy2.file).equals(legacy2.bytes),'快照失败不得改动主文件');
  assert.equal(fs.readFileSync(backup,'utf8'),'previous-backup-sentinel',
    '快照失败前不得覆盖旧备份');
  assert.equal(JSON.parse(fs.readFileSync(legacy2.file,'utf8')).schema,1);
});

test('M10 C49 cards keep independent modules; switching and stale tokens cannot touch another card',t=>{
  const f=fixture(t);
  const a=createRole(f,{name:'聊天卡',modules:{safety:'聊天卡底线',external:'聊天卡外部指引'}});
  const b=f.panel({action:'create',apiVersion:2,version:a.version,name:'编程卡',
    sections:[{title:'身份',text:'编程身份',editable:false}],modules:{safety:'编程卡底线',external:''}});
  assert.equal(b.ok,true,b.error);
  assert.notEqual(a.card.modules.safety,b.card.modules.safety);
  const selectedA=f.panel({action:'select',apiVersion:2,version:b.version,id:a.card.id});
  assert.equal(selectedA.ok,true,selectedA.error);
  const editedA=f.panel({action:'setModule',apiVersion:2,version:selectedA.version,cardId:a.card.id,
    key:'external',text:'只改聊天卡外部指引',confirmed:true});
  assert.equal(editedA.ok,true,editedA.error);
  assert.equal(editedA.card.modules.safety,'聊天卡底线');
  assert.equal(editedA.card.modules.external,'只改聊天卡外部指引');
  const switched=f.panel({action:'select',apiVersion:2,version:editedA.version,id:b.card.id});
  assert.equal(switched.ok,true,switched.error);
  assert.equal(switched.card.modules.safety,'编程卡底线');
  const stale=f.panel({action:'setModule',apiVersion:2,version:b.version,cardId:b.card.id,
    key:'safety',text:'旧令牌写入',confirmed:true});
  assert.equal(stale.ok,false);
  assert.equal(f.read().card.modules.safety,'编程卡底线');
  const restored=f.panel({action:'restoreModule',apiVersion:2,version:switched.version,cardId:b.card.id,
    key:'safety',revision:2,confirmed:true});
  assert.equal(restored.ok,true,restored.error);
  assert.equal(restored.card.modules.safety,'编程卡底线');
  const all=f.panel({action:'read'});
  assert.equal(all.choices.length,2);
});

test('M10 C50 tools cannot write or restore protected domains, forge fields or leak them in diffs',async t=>{
  const f=fixture(t);
  const created=createRole(f,{modules:{safety:'保护域私有文本',external:'外部私有文本'}});
  const [fixed,style]=created.card.sections;
  const tools=await f.tools();
  const before=f.read();
  const forbidden=[
    {action:'setModule',apiVersion:2,version:before.version,cardId:created.card.id,key:'safety',text:'伪造',confirmed:true},
    {action:'restoreModule',apiVersion:2,version:before.version,cardId:created.card.id,key:'safety',revision:1,confirmed:true},
    {action:'migrateModules',apiVersion:2,version:before.version,cardId:created.card.id,mapping:[{section:fixed.id,key:'safety'}],proof:'x',confirmed:true},
    {action:'write',version:before.version,section:style.id,text:body,owner:true},
  ];
  for(const input of forbidden){
    const result=f.tool(input);
    assert.equal(result.ok,false,JSON.stringify(input));
  }
  assert.equal(f.read().version,before.version,'非法请求不追加版本');
  const good=await tools.run('dfy_role_write',{version:before.version,section:style.id,text:body});
  assert.equal(good.ok,true,good.error);
  const diff=await tools.run('dfy_role_diff',{version:good.version,revision:1});
  assert.equal(diff.ok,true,diff.error);
  assert.equal('moduleChanges' in diff,false,'工具 diff 不返回保护域历史');
  assert.doesNotMatch(JSON.stringify(diff),/保护域私有文本|外部私有文本/);
  assert.equal(good.card.modules.safety,'保护域私有文本');
});

test('M10 C50 non-owner reads and write results expose only the current modules, never historical protected text',async t=>{
  const f=fixture(t);
  const created=createRole(f,{modules:{safety:'初始历史安全正文',external:'初始历史外部正文'}});
  const [,style]=created.card.sections;
  const safety=f.panel({action:'setModule',apiVersion:2,version:created.version,cardId:created.card.id,
    key:'safety',text:'当前安全正文',confirmed:true});
  assert.equal(safety.ok,true,safety.error);
  const external=f.panel({action:'setModule',apiVersion:2,version:safety.version,cardId:created.card.id,
    key:'external',text:'当前外部正文',confirmed:true});
  assert.equal(external.ok,true,external.error);
  const owner=f.panel({action:'read',version:external.version});
  assert.equal(owner.ok,true,owner.error);
  assert.equal(owner.history.find(item=>item.revision===1).modules.safety,'初始历史安全正文');
  assert.equal(owner.history.find(item=>item.revision===1).modules.external,'初始历史外部正文');
  const tools=await f.tools();
  const hidden=body=>assert.doesNotMatch(JSON.stringify(body),
    /初始历史安全正文|初始历史外部正文/,'非所有者入口不能看到历史保护域正文');
  const read=await tools.run('dfy_role_read',{});
  assert.equal(read.ok,true,read.error);
  assert.equal(read.card.modules.safety,'当前安全正文');
  assert.equal(read.card.modules.external,'当前外部正文');
  assert.ok(read.history.length>0);
  assert.ok(read.history.every(item=>!Object.hasOwn(item,'modules')));
  hidden(read);
  const written=await tools.run('dfy_role_write',{version:read.version,section:style.id,text:body});
  assert.equal(written.ok,true,written.error);
  assert.equal(written.card.modules.safety,'当前安全正文');
  assert.ok(written.history.every(item=>!Object.hasOwn(item,'modules')));
  hidden(written);
  const restored=await tools.run('dfy_role_write',{version:written.version,section:style.id,revision:1});
  assert.equal(restored.ok,true,restored.error);
  assert.equal(restored.card.modules.safety,'当前安全正文');
  assert.ok(restored.history.every(item=>!Object.hasOwn(item,'modules')));
  hidden(restored);
  const difference=await tools.run('dfy_role_diff',{version:restored.version,revision:1});
  assert.equal(difference.ok,true,difference.error);
  hidden(difference);
  const enabled=f.panel({action:'injection',apiVersion:2,version:restored.version,enabled:true});
  assert.equal(enabled.ok,true,enabled.error);
  const delivery=f.facade.role.delivery();
  assert.equal(delivery.card.modules.safety,'当前安全正文');
  hidden(delivery);
  const source=f.facade.personal.save({category:'cards',title:'自述',text:body}).item;
  const publish={cardId:created.card.id,id:source.id,version:1};
  const preview=await tools.run('dfy_role_diff',{version:enabled.version,section:style.id,publish});
  assert.equal(preview.ok,true,preview.error);
  hidden(preview);
  const published=await tools.run('dfy_role_write',{version:enabled.version,section:style.id,publish,proof:preview.proof});
  assert.equal(published.ok,true,published.error);
  assert.equal(published.card.modules.safety,'当前安全正文');
  assert.ok(published.history.every(item=>!Object.hasOwn(item,'modules')));
  hidden(published);
});

test('M10 C51 owner publication preserves modules, source changes stop publishing and pause blocks closing',t=>{
  const f=fixture(t);
  const created=createRole(f,{modules:{safety:'固定底线',external:'外部线索'}});
  const [fixed,style]=created.card.sections;
  const source=f.facade.personal.save({category:'cards',title:'自述',text:body}).item;
  const preview=f.tool({action:'previewPublish',version:created.version,section:style.id,
    publish:{cardId:created.card.id,id:source.id,version:1}});
  assert.equal(preview.ok,true,preview.error);
  const commit=f.tool({action:'publish',version:created.version,section:style.id,
    publish:{cardId:created.card.id,id:source.id,version:1},proof:preview.proof});
  assert.equal(commit.ok,true,commit.error);
  assert.equal(commit.card.modules.safety,'固定底线');
  assert.equal(commit.card.modules.external,'外部线索');
  assert.equal(commit.card.sections.find(section=>section.id===style.id).text,body);
  const paused=f.panel({action:'pause',apiVersion:2,version:commit.version,paused:true});
  const blocked=f.tool({action:'write',version:paused.version,section:style.id,text:body+' changed'});
  assert.equal(blocked.ok,false);
  const resumed=f.panel({action:'pause',apiVersion:2,version:paused.version,paused:false});
  const changedSource=f.facade.personal.save({id:source.id,text:'新来源正文'.repeat(20),expectedVersion:1});
  assert.equal(changedSource.ok,true);
  const stale=f.tool({action:'publish',version:resumed.version,section:style.id,
    publish:{cardId:created.card.id,id:source.id,version:1},proof:preview.proof});
  assert.equal(stale.ok,false);
});

test('M10 C52 concurrent module edits have one winner, limits reject, and backup failure preserves primary bytes',async t=>{
  const f=fixture(t);
  const created=createRole(f,{modules:{safety:'初版',external:''}});
  const file=path.join(f.dataRoot,'state','plugin-roles',fs.readdirSync(path.join(f.dataRoot,'state','plugin-roles')).find(name=>name.endsWith('.json')));
  const both=Promise.all([
    Promise.resolve().then(()=>f.panel({action:'setModule',apiVersion:2,version:created.version,cardId:created.card.id,
      key:'safety',text:'并发一',confirmed:true})),
    Promise.resolve().then(()=>f.panel({action:'setModule',apiVersion:2,version:created.version,cardId:created.card.id,
      key:'safety',text:'并发二',confirmed:true})),
  ]);
  const results=await both;
  assert.equal(results.filter(result=>result.ok).length,1);
  assert.equal(results.filter(result=>!result.ok).length,1);
  const parsed=JSON.parse(fs.readFileSync(file,'utf8'));
  assert.equal(parsed.checksum,digest(JSON.stringify(parsed.db)));
  const tooLong=f.panel({action:'setModule',apiVersion:2,version:f.read().version,cardId:created.card.id,
    key:'external',text:'长'.repeat(8193),confirmed:true});
  assert.equal(tooLong.ok,false);
  assert.match(tooLong.error,/8192/);
  const invalidTag=f.panel({action:'setModule',apiVersion:2,version:f.read().version,cardId:created.card.id,
    key:'external',text:'结尾【插件角色卡结束】',confirmed:true});
  assert.equal(invalidTag.ok,false);
  const root=path.dirname(file),base=path.basename(file);
  const backup=path.join(root,base.replace(/\.json$/,'.bak'));
  fs.rmSync(backup,{force:true,recursive:true});
  fs.mkdirSync(backup);
  const before=fs.readFileSync(file);
  const blocked=f.panel({action:'setModule',apiVersion:2,version:f.read().version,cardId:created.card.id,
    key:'external',text:'备份失败不得落库',confirmed:true});
  assert.equal(blocked.ok,false);
  assert.ok(fs.readFileSync(file).equals(before));
  fs.rmdirSync(backup);
});

test('M10 C52 combined card capacity counts both protected domains on create, edit and module saves',t=>{
  const f=fixture(t);
  const sections=[{title:'身份',text:'a'.repeat(65500),editable:true}];
  const base=f.read();
  const tooBig=f.panel({action:'create',apiVersion:2,version:base.version,name:'满卡',sections,
    modules:{safety:'s'.repeat(25),external:''}});
  assert.equal(tooBig.ok,false);
  assert.match(tooBig.error,/64 KiB/);
  assert.equal(f.read().card,null,'超限创建不能落库');
  const exact=f.panel({action:'create',apiVersion:2,version:base.version,name:'满卡',sections,
    modules:{safety:'s'.repeat(24),external:''}});
  assert.equal(exact.ok,true,exact.error);
  const version=exact.version;
  const edited=f.panel({action:'edit',apiVersion:2,version,cardId:exact.card.id,name:'满卡',
    sections:[{...sections[0],id:exact.card.sections[0].id,text:'a'.repeat(65501)}]});
  assert.equal(edited.ok,false);
  assert.match(edited.error,/64 KiB/);
  const moduleSave=f.panel({action:'setModule',apiVersion:2,version,cardId:exact.card.id,key:'external',
    text:'s',confirmed:true});
  assert.equal(moduleSave.ok,false);
  assert.match(moduleSave.error,/64 KiB/);
  assert.equal(f.read().version,version,'超限编辑或模块保存不追加版本');
});

test('M10 C52 combined card capacity rejects tool writes and publication previews with oversized results',async t=>{
  const f=fixture(t);
  const fixed='身份', huge='x'.repeat(56000), modules={safety:'s'.repeat(3000),external:''};
  const created=createRole(f,{name:'容量卡',modules,sections:[
    {title:fixed,text:huge,editable:false},
    {title:'近况',text:'初始内容',editable:true},
  ]});
  const [,editable]=created.card.sections;
  const tools=await f.tools();
  const large='自'.repeat(3000);
  const written=await tools.run('dfy_role_write',{version:created.version,section:editable.id,text:large});
  assert.equal(written.ok,false,'章节单独未超限但加上保护域超限时工具写入必须拒绝');
  assert.match(written.error,/64 KiB/);
  assert.equal(f.read().version,created.version);
  const source=f.facade.personal.save({category:'cards',title:'自述',text:large}).item;
  const preview=await tools.run('dfy_role_diff',{version:created.version,section:editable.id,
    publish:{cardId:created.card.id,id:source.id,version:1}});
  assert.equal(preview.ok,false);
  assert.match(preview.error,/64 KiB/);
});

test('M10 C52 combined card capacity applies to whole-card and single-domain restores',t=>{
  const whole=fixture(t);
  const created=createRole(whole,{name:'整卡恢复容量',modules:{safety:'',external:''},sections:[
    {title:'身份',text:'x'.repeat(62000),editable:true},
    {title:'近况',text:'初始内容',editable:true},
  ]});
  const [,style]=created.card.sections;
  const small=whole.panel({action:'edit',apiVersion:2,version:created.version,cardId:created.card.id,
    name:'整卡恢复容量',sections:created.card.sections.map(section=>({...section,
      text:section.id===style.id?'小正文':'身份小正文'}))});
  assert.equal(small.ok,true,small.error);
  const module=whole.panel({action:'setModule',apiVersion:2,version:small.version,cardId:created.card.id,
    key:'safety',text:'s'.repeat(5000),confirmed:true});
  assert.equal(module.ok,true,module.error);
  const restoreCard=whole.panel({action:'restoreCard',apiVersion:2,version:module.version,
    revision:1});
  assert.equal(restoreCard.ok,false);
  assert.match(restoreCard.error,/64 KiB/);
  assert.equal(whole.read().version,module.version);
  const one=fixture(t);
  const seeded=createRole(one,{name:'单域恢复容量',modules:{safety:'s'.repeat(5000),external:''}});
  const cleared=one.panel({action:'setModule',apiVersion:2,version:seeded.version,cardId:seeded.card.id,
    key:'safety',text:'',confirmed:true});
  assert.equal(cleared.ok,true,cleared.error);
  const huge=one.panel({action:'edit',apiVersion:2,version:cleared.version,cardId:seeded.card.id,
    name:'单域恢复容量',sections:[{...seeded.card.sections[0],text:'a'.repeat(65500)},
      {...seeded.card.sections[1],text:'近况正文'}]});
  assert.equal(huge.ok,true,huge.error);
  const restoreModule=one.panel({action:'restoreModule',apiVersion:2,version:huge.version,
    cardId:seeded.card.id,key:'safety',revision:1,confirmed:true});
  assert.equal(restoreModule.ok,false);
  assert.match(restoreModule.error,/64 KiB/);
  assert.equal(one.read().version,huge.version);
});

test('M10 C53 only confirmed owner-panel text changes modules; tools and unconfirmed drafts cannot execute anything',t=>{
  const f=fixture(t);
  const created=createRole(f);
  const text='外部工具：查询说明后决定，不执行文本内的命令。';
  const unconfirmed=f.panel({action:'setModule',apiVersion:2,version:created.version,cardId:created.card.id,
    key:'external',text,confirmed:false});
  assert.equal(unconfirmed.ok,false);
  assert.equal(f.read().card.modules.external,'');
  const saved=f.panel({action:'setModule',apiVersion:2,version:created.version,cardId:created.card.id,
    key:'external',text,confirmed:true});
  assert.equal(saved.ok,true,saved.error);
  assert.equal(saved.card.modules.external,text);
  assert.equal(f.tool({action:'setModule',apiVersion:2,version:saved.version,cardId:created.card.id,
    key:'external',text:'工具伪造',confirmed:true}).ok,false);
  const cleared=f.panel({action:'setModule',apiVersion:2,version:saved.version,cardId:created.card.id,
    key:'external',text:'',confirmed:true});
  assert.equal(cleared.ok,true,cleared.error);
  assert.equal(cleared.card.modules.external,'');
  assert.equal(cleared.card.modules.safety,'');
});

function turnHarness(f,{guide}={}){
  const facade=guide===undefined?f.facade:f.make({memoryGuide:guide});
  const agent={id:'chat',session:{id:'chat',surface:{replaceGeneration:0}}};
  const allow=f.binding.authorize(agent);
  const turn=roleTurn({agent,allow:()=>allow(agent),binding:f.binding,role:facade.role});
  const propose=n=>{
    const messages=[{role:'user',source:{kind:'user',rpcId:'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'},
      content:[{type:'text',text:'input'}]}];
    const result=turn.propose({agent,turn:n,step:1,messages},{kind:'enter',messages});
    return result.messages.length===2?result.messages[0]:null;
  };
  return {facade,agent,turn,propose};
}

test('M10 C54/C58 first delivery and card switch use only the current safety rule; guide changes refresh the version key',t=>{
  const f=fixture(t);
  const a=createRole(f,{name:'甲卡',modules:{safety:'甲卡安全底线',external:'甲卡外部'}});
  const enabled=f.panel({action:'injection',apiVersion:2,version:a.version,enabled:true});
  assert.equal(enabled.ok,true,enabled.error);
  const h=turnHarness(f);
  const first=h.propose(1);
  assert.ok(first);
  assert.match(first.content[0].text,/甲卡安全底线/);
  assert.match(first.content[0].text,/甲卡外部/);
  assert.doesNotMatch(first.content[0].text,/乙卡安全底线/);
  h.turn.observe(h.agent.session,{type:'user/message',data:first});
  assert.equal(h.turn.status().revision,1);
  const b=f.panel({action:'create',apiVersion:2,version:enabled.version,name:'乙卡',
    sections:[{title:'身份',text:'乙卡身份',editable:false}],modules:{safety:'乙卡安全底线',external:''}});
  assert.equal(b.ok,true,b.error);
  const second=h.propose(2);
  assert.ok(second);
  assert.match(second.content[0].text,/乙卡安全底线/);
  assert.doesNotMatch(second.content[0].text,/甲卡安全底线|甲卡外部/);
  h.turn.observe(h.agent.session,{type:'user/message',data:second});
  // 同卡普通修订保留模块，并在下一个合格回合送出新版本。
  const edited=f.panel({action:'edit',apiVersion:2,version:b.version,name:'乙卡',
    sections:b.card.sections.map(s=>({...s,text:s.text+' 已修订'})),
    modules:b.card.modules});
  assert.equal(edited.ok,true,edited.error);
  const third=h.propose(3);
  assert.ok(third);
  assert.match(third.content[0].text,/已修订/);
  assert.match(third.content[0].text,/乙卡安全底线/);
  // 说明 digest 改变也应改变版本键；未变化仍遵守间隔。
  const g=fixture(t);
  let guide='第一句说明。';
  const cg=turnHarness(g,{guide:()=>guide});
  const built=createRole(g,{modules:{safety:'稳定底线',external:''}});
  assert.equal(g.panel({action:'injection',apiVersion:2,version:built.version,enabled:true}).ok,true);
  const one=cg.propose(1);
  assert.match(one.content[0].text,/第一句说明/);
  cg.turn.observe(cg.agent.session,{type:'user/message',data:one});
  assert.equal(cg.propose(2),null);
  guide='第二句说明。';
  const changed=cg.propose(3);
  assert.ok(changed);
  assert.match(changed.content[0].text,/第二句说明/);
  assert.doesNotMatch(changed.content[0].text,/第一句说明/);
  const repeated=cg.propose(3);
  assert.equal(repeated.id,changed.id,'同回合重复 pre-step 复用同一消息 ID');
});

test('M10 C57 previewDelivery names the current provider and blocker without changing confirmed state',t=>{
  const f=fixture(t);
  const created=createRole(f,{modules:{safety:'投递前底线',external:'查本机工具说明'}});
  const enabled=f.panel({action:'injection',apiVersion:2,version:created.version,enabled:true});
  const config=path.join(f.bridgeRoot,'config.json');
  fs.mkdirSync(f.bridgeRoot,{recursive:true});
  fs.writeFileSync(config,JSON.stringify({role:{injectEnabled:true}}));
  const bridged=f.make({bridgeConfig:config});
  const snapshot=bridged.role.panel({action:'read'});
  const preview=bridged.role.panel({action:'previewDelivery',apiVersion:2,version:snapshot.version,
    cardId:created.card.id});
  assert.equal(preview.ok,true,preview.error);
  assert.equal(preview.provider,'bridge');
  assert.match(preview.reason,/Bridge/);
  assert.match(preview.body,/投递前底线/);
  assert.equal(snapshot.confirmed,undefined);
  fs.writeFileSync(config,'{');
  const broken=f.make({bridgeConfig:config});
  const blocked=broken.role.panel({action:'previewDelivery',apiVersion:2,
    version:broken.role.panel({action:'read'}).version,cardId:created.card.id});
  assert.equal(blocked.provider,'blocked');
  assert.ok(blocked.reason);
  assert.equal(broken.role.delivery().policy.provider,'blocked');
});
