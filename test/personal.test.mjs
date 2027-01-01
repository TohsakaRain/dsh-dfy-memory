import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { spawnSync } from 'node:child_process';
import { createMemoryFacade, resolvePaths, registerTools, describePaths } from '../index.js';
import { createBinding } from '../lib/session-binding.js';
import { handleApi, moveDataRoot, probeDataRoot } from '../lib/webapi.mjs';
import { auditPersonal, purgeExpired } from '../lib/personal-store.js';
import { digest } from '../lib/personal-files.js';
import { buildTimeline } from '../lib/timeline.js';

for(const name of Object.keys(process.env)) if (/^DFY_/i.test(name)) delete process.env[name];
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64');
const ok=r=>{assert.equal(r.ok,true,r.error);return r;};
function fixture(t){
  const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'p1-'));
  t.after(()=>fs.rmSync(tmp,{recursive:true,force:true}));
  const options={memoryDir:path.join(tmp,'data','memory'),worksDir:path.join(tmp,'other')};
  const paths=resolvePaths(options);
  assert.equal(describePaths(options).derived.personal,path.join(tmp,'data','persona'));
  const binding=createBinding({bindingFile:path.join(tmp,'binding.json'),personaId:'demo'});
  binding.change('a',0);
  const facade=createMemoryFacade(paths,{binding});
  return {tmp,paths,binding,facade,p:facade.personal,root:paths.personalDir};
}

test('personal deleteVersion is sparse, respects shared blobs and expires backups at 30 days',t=>{
  const {p,root,paths,binding}=fixture(t);
  const {id}=ok(p.save({category:'identity',title:'A',text:'one'})).item;
  ok(p.save({id,expectedVersion:1,text:'two'}));
  ok(p.save({id,expectedVersion:2,text:'one'}));
  const cmd={action:'deleteVersion',id,expectedVersion:3,version:1,confirmed:true};
  const ro=createMemoryFacade(paths,{binding,readOnlyTools:true}).personal;
  assert.equal(ro.manage(cmd).ok,false);
  for(const fields of [{expectedVersion:2},{version:3},{confirmed:false},{version:undefined},{action:'delete'}])
    assert.equal(p.manage({...cmd,...fields}).ok,false);
  ok(p.manage(cmd));
  assert.equal(p.read({id,version:1}).ok,false);
  assert.deepEqual(ok(p.list({id})).items.map(v=>v.version),[3,2]);
  assert.equal(ok(p.read({id})).text,'one');
  assert.equal(ok(p.manage({...cmd,action:'restore',version:2})).item.version,4);
  ok(p.manage({action:'delete',id,expectedVersion:4,confirmed:true}));
  assert.equal(p.read({id}).ok,false);
  assert.equal(ok(p.list({})).total,0);
  const dir=path.join(root,'versions','recovery');
  const names=fs.readdirSync(dir);
  assert.equal(names.length,2);
  const times=names.map(n=>Number(n.slice(0,13)));
  const sweep=now=>purgeExpired(root,digest('demo'),()=>{},now);
  assert.equal(sweep(Math.min(...times)+30*86400000-1),0);
  assert.ok(names.some(n=>fs.readFileSync(path.join(dir,n,digest('one')+'.md'),'utf8')==='one'));
  assert.equal(sweep(Math.max(...times)+30*86400000),2);
  assert.equal(ok(auditPersonal(root,'demo')).untracked,0);
});

test('personal deletion replays after interruption, preserves linked image and removes preference',t=>{
  const {p,root,tmp,facade}=fixture(t);
  const {id}=ok(p.save({category:'cards',title:'A',text:'draft'})).item;
  ok(p.manage({action:'prefer',id,expectedVersion:1}));
  const source=path.join(tmp,'source.png');
  fs.writeFileSync(source,png);
  const {file}=facade.works.saveImage({source,title:'fixture',project:'images'});
  const picture=ok(p.save({category:'appearance',title:'keep',workFile:file,link:{id}})).item;
  const rename=fs.renameSync;
  try{
    fs.renameSync=(a,b)=>{if(b===path.join(root,'index.json'))throw Error('interrupted');return rename(a,b);};
    assert.equal(p.manage({action:'delete',id,expectedVersion:1,confirmed:true}).ok,false);
  }finally{fs.renameSync=rename;}
  assert.equal(ok(auditPersonal(root,'demo')).action,'resume');
  ok(auditPersonal(root,'demo',{repair:true}));
  assert.equal(p.read({id}).ok,false);
  assert.equal(ok(p.read({id:picture.id})).item.link,undefined);
  assert.equal(JSON.parse(fs.readFileSync(path.join(root,'index.json'))).preferred,null);
});

test('role reader tracks authorized updates without indexing or overwriting user edits',t=>{
  const {facade,p,root}=fixture(t);
  const role=facade.role;
  const start=ok(role.panel({action:'read'}));
  const card=ok(role.panel({action:'create',version:start.version,name:'demo',
    sections:[{title:'about',text:'initial',editable:true}]}));
  const file=path.join(root,'cards','当前人格卡.md');
  assert.match(fs.readFileSync(file,'utf8'),/initial/);
  const write=(r,text)=>ok(role.tool({action:'write',section:r.card.sections[0].id,version:r.version,text:text.repeat(60)}));
  const second=write(card,'updated');
  assert.match(fs.readFileSync(file,'utf8'),/updated/);
  assert.equal(ok(p.list({category:'cards'})).total,0);
  assert.equal(ok(auditPersonal(root,'demo')).untracked,0);
  assert.equal(p.save({category:'cards',title:'当前人格卡',text:'x'}).ok,false);
  fs.writeFileSync(file,'hand edit');
  assert.equal(write(second,'next').viewPending,true);
  assert.equal(fs.readFileSync(file,'utf8'),'hand edit');
});

test('P1 four categories, versions, constrained paths, preferred card, restore and isolation',t=>{
  const {tmp,p,root,paths,binding,facade}=fixture(t);
  assert.deepEqual(ok(p.list({})).folders,['identity','appearance','cards','notes']);
  assert.equal(fs.existsSync(root),false);
  const save={category:'notes',title:'fixture-private-title',text:'fixture-private-text🌟'};
  for(const sub of ['../other','C:/abc','COM1/x','a\\b','~/.hidden','a//b','/','x.','x:y']){
    assert.equal(p.save({...save,sub}).ok,false);
  }
  assert.equal(p.save({...save,category:'collections'}).ok,false);
  assert.equal(p.save({...save,text:'x'.repeat(1024*1024+1)}).ok,false);
  assert.equal(fs.existsSync(root),false);
  const {id}=ok(p.save(save)).item;
  assert.equal(p.save({...save,title:save.title.toUpperCase()}).ok,false);
  assert.equal(ok(p.save({id,expectedVersion:1,text:save.text})).unchanged,true);
  assert.equal(ok(p.read({id,offset:save.text.length-2,limit:1})).text,'🌟');
  ok(p.save({id,expectedVersion:1,text:'new'}));
  assert.equal(p.save({id,expectedVersion:1,text:'stale'}).ok,false);
  ok(p.manage({action:'mkdir',category:'identity',sub:'a/b'}));
  ok(p.manage({action:'move',id,category:'identity',sub:'a/b',expectedVersion:2}));
  ok(p.manage({action:'rename',id,title:'renamed',expectedVersion:3}));
  assert.equal(ok(p.list({category:'identity',query:'name'})).items[0].id,id);
  assert.equal(ok(p.manage({action:'restore',id,expectedVersion:4,version:1})).item.version,5);
  assert.equal(ok(p.read({id})).text,save.text);
  assert.equal(ok(p.read({id,version:4})).text,'new');
  assert.equal(ok(p.list({id,limit:2})).next,2);
  assert.equal(ok(p.list({id})).total,5);
  for (const title of ['one','two']) {
    const card=ok(p.save({category:'cards',title,text:'fixture'})).item;
    ok(p.manage({action:'prefer',id:card.id,expectedVersion:1}));
  }
  assert.deepEqual(ok(p.list({category:'cards'})).items.filter(x=>x.preferred).map(x=>x.title),['two']);
  const auto=JSON.stringify([facade.memory.forPrompt(),facade.memory.forPromptFull(),facade.memory.recall({query:save.title}),
    buildTimeline({dataRoot:paths.dataRoot,biliDutyDir:path.join(tmp,'dummy')})]);
  assert.doesNotMatch(auto,/fixture-private/);
  const restart=createMemoryFacade(paths,{binding}).personal;
  assert.equal(ok(restart.read({id})).text,save.text);
  binding.change(null,1);
  assert.equal(restart.read({id}).ok,false);
  binding.change('b',2);
  assert.equal(ok(restart.read({id})).text,save.text);
  const other=createBinding({bindingFile:path.join(tmp,'other.json'),personaId:'other'});
  other.change('c',0);
  assert.equal(createMemoryFacade(paths,{binding:other}).personal.list({}).ok,false);
  const outside=path.join(tmp,'escape');
  fs.mkdirSync(outside);
  fs.symlinkSync(outside,path.join(root,'notes','jump'),'junction');
  assert.equal(p.save({...save,sub:'jump'}).ok,false);
  assert.deepEqual(fs.readdirSync(outside),[]);
});

test('P1 interruption, external changes, index repair preview and migration verification',t=>{
  const {tmp,p,root,paths}=fixture(t);
  const {id}=ok(p.save({category:'notes',title:'x',text:'old'})).item;
  const index=path.join(root,'index.json');
  const rename=fs.renameSync;
  try {
    fs.renameSync=(a,b)=>{if(b===index) throw Error('simulated interruption');return rename(a,b);};
    assert.equal(p.save({id,expectedVersion:1,text:'next'}).ok,false);
  } finally {fs.renameSync=rename;}
  assert.equal(p.list({}).ok,false);
  assert.equal(ok(auditPersonal(root,'demo')).action,'resume');
  ok(auditPersonal(root,'demo',{repair:true}));
  assert.equal(ok(p.read({id})).text,'next');
  fs.writeFileSync(index,'{');
  assert.equal(ok(auditPersonal(root,'demo')).action,'rebuild');
  assert.equal(fs.readFileSync(index,'utf8'),'{');
  const cli=(...args)=>spawnSync(process.execPath,['scripts/check-personal.mjs',root,...args],{
    env:{...process.env,DFY_AUDIT_PERSONA:'demo'},encoding:'utf8',windowsHide:true
  });
  assert.equal(cli().status,1);
  assert.equal(cli('--repair').status,0);
  assert.equal(cli().status,0);
  fs.unlinkSync(index);
  assert.equal(p.read({id}).ok,false);
  ok(auditPersonal(root,'demo',{repair:true}));
  assert.equal(ok(p.read({id,version:1})).text,'old');
  const file=path.join(root,'notes','x.md');
  fs.writeFileSync(file,'manual');
  assert.equal(p.save({id,expectedVersion:2,text:'overwritten'}).ok,false);
  assert.equal(fs.readFileSync(file,'utf8'),'manual');
  assert.throws(()=>moveDataRoot(paths.dataRoot,path.join(tmp,'bad')));
  fs.writeFileSync(file,'next');
  fs.mkdirSync(path.join(tmp,'used','persona'),{recursive:true});
  assert.throws(()=>moveDataRoot(paths.dataRoot,path.join(tmp,'used')));
  assert.equal(probeDataRoot(paths.dataRoot).subdirs.persona,true);
  const result=moveDataRoot(paths.dataRoot,path.join(tmp,'next'));
  for(const base of [result.backup,result.to]) assert.equal(ok(auditPersonal(path.join(base,'persona'),'demo')).entries,1);
});

test('P1 interruption before replacing current image or text never overwrites external changes',t=>{
  const {p,root}=fixture(t);
  const v=ok(p.save({category:'identity',title:'test',text:'start'})).item;
  const file=path.join(root,v.file);
  const rename=fs.renameSync;
  try {
    fs.renameSync=(a,b)=>{if(b===file) throw Object.assign(Error('full'),{code:'ENOSPC'});return rename(a,b);};
    assert.equal(p.save({id:v.id,expectedVersion:1,text:'saved'}).ok,false);
  } finally {fs.renameSync=rename;}
  assert.equal(fs.readFileSync(file,'utf8'),'start');
  fs.writeFileSync(file,'external');
  assert.equal(auditPersonal(root,'demo',{repair:true}).ok,false);
  assert.equal(fs.readFileSync(file,'utf8'),'external');
  fs.writeFileSync(file,'start');
  ok(auditPersonal(root,'demo',{repair:true}));
  assert.equal(ok(p.read({id:v.id})).text,'saved');
});

test('P1 partial batch retry, missing file, archived image, changed target and independent draft',t=>{
  const {p,root,paths,facade,tmp}=fixture(t);
  const source=path.join(tmp,'image.png');
  fs.writeFileSync(source,png);
  for (const now of [1000000,2000000]) facade.works.saveImage({source,title:'drawing',project:'a',now});
  const draft=facade.works.saveDraft({category:'text',project:'a',title:'memo',text:'test'});
  const {scope,rows}=ok(p.panel({action:'sources'}));
  const items=[
    {keys:rows.filter(r=>r.type==='image').map(r=>r.key),title:'image',category:'appearance'},
    {keys:[rows.find(r=>r.kind==='draft').key],title:'memo',category:'notes'}
  ];
  const preview=()=>ok(p.panel({scope,action:'preview',items})).results;
  const results=preview();
  assert.deepEqual(results.map(r=>r.count),[2,1]);
  const pathToDraft=path.join(paths.worksDir,'text',draft.file);
  const raw=fs.readFileSync(pathToDraft);
  fs.unlinkSync(pathToDraft);
  const apply=()=>ok(p.panel({scope,action:'apply',items:items.map((item,i)=>({...item,stamp:results[i].stamp}))})).results;
  assert.deepEqual(apply().map(r=>r.status),['saved','failed']);
  fs.writeFileSync(pathToDraft,raw);
  assert.deepEqual(apply().map(r=>r.status),['skip','saved']);
  const image=ok(p.list({category:'appearance'})).items[0];
  assert.equal(ok(p.read({id:image.id,version:1})).item.version,1);
  assert.deepEqual(fs.readFileSync(path.join(root,image.file)),png);
  assert.equal(ok(auditPersonal(root,'demo')).entries,2);
});

test('P1 tool scope, readonly, revocation, no private text in traces',async t=>{
  const {facade,binding}=fixture(t);
  const logs=[];
  const agent={id:'a'};
  function mount(readOnlyTools){
    const map={};
    registerTools({tools:{register:s=>{map[s.name]=s;}}},facade,undefined,{readOnlyTools},
      binding.authorize(agent),(...a)=>logs.push(a));
    return map;
  }
  const tools=mount(false),ro=mount(true);
  assert.deepEqual(Object.keys(ro).filter(n=>n.startsWith('dfy_personal_')),['dfy_personal_list','dfy_personal_read']);
  const args={category:'identity',text:'private-marker',title:'private-marker'};
  const save=tools.dfy_personal_save;
  assert.equal((await save.execute(args,{agent:{id:'office'}})).ok,false);
  const {id}=ok(await save.execute(args,{agent})).item;
  assert.equal(ok(await ro.dfy_personal_read.execute({id},{agent})).text,args.text);
  binding.change('b',1);
  binding.change('a',2);
  assert.equal((await ro.dfy_personal_read.execute({id},{agent})).ok,false);
  assert.equal((await save.execute(args,{agent})).ok,false);
  assert.doesNotMatch(JSON.stringify(logs),/private-marker/);
});

test('P1 panel-only import, preview, full Markdown and history, retry, moved sources, stale grants',async t=>{
  const {facade,binding,root,paths,p}=fixture(t);
  const call=async(body,{panel=true,readOnly=false,change=false}={})=>{
    const s=binding.read();
    const req=Readable.from([Buffer.from(JSON.stringify(body))]);
    Object.assign(req,{method:'POST',socket:{remoteAddress:'127.0.0.1'},headers:{'content-type':'application/json',
      'x-dfy-session':s.chatSessionId,'x-dfy-grant':s.grant,'x-dfy-revision':String(s.revision)}});
    const res={setHeader(){},end(text){this.body=JSON.parse(text);}};
    const url=new URL('/api/dfy-memory/'+(panel?'panel/':'')+'personal/import','http://localhost');
    const result=handleApi(req,res,url,facade,paths,{binding,readOnly,panelAdmission:()=> 'accepted'});
    if (change) binding.change('b',s.revision);
    await result;
    return res;
  };
  const action={action:'sources'};
  assert.equal((await call(action,{panel:false})).statusCode,403);
  assert.equal((await call(action,{readOnly:true})).statusCode,403);
  const long='虚'.repeat(18000);
  for(const [project,text,now] of [['a','first',1000000],['a',long,2000000],['b','different',3000000]]){
    facade.works.saveText({project,title:'sample',text,now});
  }
  const idx=path.join(paths.worksDir,'index.jsonl');
  const before=fs.readFileSync(idx);
  const {scope,rows}=ok((await call(action)).body);
  const a=rows.filter(r=>r.project==='a'), b=rows.find(r=>r.project==='b');
  assert.equal(a.length,2);
  const item={category:'notes',title:'sample',keys:a.map(r=>r.key)};
  const request={scope,action:'preview',items:[item,{...item,keys:[b.key]}]};
  const result=ok((await call(request)).body).results;
  assert.deepEqual(result.map(r=>r.status),['ready','conflict']);
  assert.equal(fs.existsSync(root),false);
  const apply={scope,action:'apply',items:[{...item,stamp:result[0].stamp}]};
  assert.equal(ok((await call(apply)).body).results[0].status,'saved');
  assert.equal(ok((await call(apply)).body).results[0].status,'skip');
  const [v]=ok(p.list({})).items;
  assert.equal(v.version,2);
  assert.equal(ok(p.read({id:v.id,version:1})).text,'first');
  assert.equal(ok(p.read({id:v.id,offset:12000,limit:9000})).text,long.slice(12000));
  ok(p.save({id:v.id,expectedVersion:2,text:'independent'}));
  assert.equal(ok((await call(apply)).body).results[0].status,'conflict');
  assert.deepEqual(fs.readFileSync(idx),before);
  const other={...item,title:'other',keys:[b.key]};
  const pre=ok((await call({scope,action:'preview',items:[other]})).body).results[0];
  fs.writeFileSync(path.join(paths.worksDir,'text',b.file),'changed');
  assert.equal(ok((await call({scope,action:'apply',items:[{...other,stamp:pre.stamp}]})).body).results[0].status,'conflict');
  assert.equal((await call(apply,{change:true})).statusCode,403);
  assert.equal((await call(apply)).statusCode,400);
});

test('P1 controlled work images, local upload, tags and references',t=>{
  const {tmp,facade,p,root}=fixture(t);
  const source=path.join(tmp,'source.png');
  fs.writeFileSync(source,png);
  const {file}=facade.works.saveImage({source,title:'fixture',project:'images'});
  const card=ok(p.save({category:'cards',title:'example',text:'sample'})).item;
  const image={category:'appearance',title:'example',workFile:file,status:'standard',
    description:'example',link:{id:card.id}};
  assert.equal(p.save({...image,workFile:source}).ok,false);
  assert.equal(p.save({...image,category:'cards'}).ok,false);
  const v=ok(p.save(image)).item;
  assert.deepEqual(v.link,{id:card.id,version:1});
  assert.deepEqual(fs.readFileSync(path.join(root,v.file)),png);
  assert.deepEqual(ok(p.read({id:v.id})).imageRef,{id:v.id,version:1});
  ok(p.manage({id:v.id,expectedVersion:1,action:'status',status:'old'}));
  ok(p.save({id:v.id,expectedVersion:2,description:'updated'}));
  assert.equal(ok(p.read({id:v.id})).item.description,'updated');
  assert.equal(ok(p.read({id:v.id,version:2})).item.description,'example');
  assert.deepEqual(fs.readFileSync(path.join(root,v.file)),png);
  assert.equal(ok(p.list({status:'old'})).total,1);
  const {scope}=ok(p.panel({action:'sources'}));
  const upload={title:'local',category:'appearance',local:png.toString('base64')};
  const {results}=ok(p.panel({scope,action:'preview',items:[upload,{...upload,local:'ZmFrZQ=='}]}));
  assert.deepEqual(results.map(r=>r.status),['ready','failed']);
  const imported=ok(p.panel({scope,action:'apply',items:[{...upload,stamp:results[0].stamp}]}));
  assert.equal(imported.results[0].status,'saved');
  assert.equal(fs.readFileSync(path.join(root,'index.json'),'utf8').includes(tmp),false);
});
