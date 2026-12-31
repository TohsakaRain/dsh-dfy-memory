import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {pathToFileURL} from 'node:url';
import {createBinding} from '../lib/session-binding.js';
import {createMemoryFacade,resolvePaths,registerTools} from '../index.js';
import {moveDataRoot} from '../lib/web-storage.mjs';
import {renderRoleBody} from '../lib/role-injection.js';

function fixture(t){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'dfy-role-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const binding=createBinding({bindingFile:path.join(dir,'binding.json')});
  binding.change('chat',0);
  const dataRoot=path.join(dir,'data');
  const bridgeRoot=path.join(dir,'bridge');
  const make=(readOnlyTools=false,root=dataRoot)=>createMemoryFacade(resolvePaths({dataRoot:root}),
    {binding,bridgeRoot,readOnlyTools});
  const f=make();
  const panel=f.role.panel,tool=f.role.tool;
  const create=()=>panel({action:'create',name:'sample',version:panel({action:'read'}).version,
    sections:[{title:'fixed',text:'owner',editable:false},{title:'style',text:'first',editable:true}]});
  return {binding,dir,dataRoot,bridgeRoot,f,create,panel,tool,make};
}
const body='new text '.repeat(8).trim();

test('P6 second section requires a current explicit grant and re-read without restart',t=>{
  const {panel,tool,f}=fixture(t);
  const name='fixture';
  const initial=panel({action:'create',version:panel({action:'read'}).version,name,
    sections:['one','two'].map(title=>({title,text:'original',editable:false}))});
  const read=()=>tool({action:'read'});
  const first=read();
  assert.equal(first.card.id,initial.card.id);
  assert.ok(first.card.sections.every(s=>!s.editable));
  const write=(snapshot,n=1)=>tool({action:'write',version:snapshot.version,
    section:snapshot.card.sections[n].id,text:body});
  assert.match(write(first).error,/章节未授权/);
  const draft=f.personal.save({category:'cards',title:name,text:body}).item;
  assert.ok(f.personal.manage({action:'prefer',id:draft.id,expectedVersion:1}).ok);
  assert.equal(read().version,first.version);
  const edit=editable=>{
    const {version,card}=read();
    const sections=card.sections.map((s,i)=>({...s,editable:i===1 && editable}));
    assert.ok(panel({action:'edit',version,name,sections}).ok);
  };
  edit(true);
  assert.match(write(first).error,/重新读取/);
  const allowed=read();
  assert.deepEqual(allowed.card.sections.map(s=>s.editable),[false,true]);
  assert.match(write(allowed,0).error,/章节未授权/);
  assert.ok(write(allowed).ok);
  const saved=read();
  assert.equal(saved.card.sections[1].text,body);
  edit(false);
  assert.match(write(saved).error,/重新读取/);
  assert.match(write(read()).error,/章节未授权/);
});

test('P5 explicit Markdown mapping round-trips grouped headings without granting edits',t=>{
  const {panel,tool}=fixture(t);
  const sections=[[1,'title','intro'],[2,'group',''],[3,'detail','text'],[2,'last','end']]
    .map(([level,title,text])=>({level,title,text,editable:false}));
  const args={action:'create',name:'mapped',sections,version:panel({action:'read'}).version};
  assert.equal(panel({...args,sections:sections.slice(0,2)}).ok,false);
  assert.equal(panel({...args,sections:sections.slice(2)}).ok,false);
  const saved=panel(args);
  assert.ok(saved.ok,saved.error);
  const {card}=tool({action:'read'});
  assert.equal(renderRoleBody(card.sections),'# title\n\nintro\n\n## group\n\n### detail\n\ntext\n\n## last\n\nend');
  assert.ok(card.sections.every(s=>!s.editable));
  assert.equal(tool({action:'write',version:saved.version,section:card.sections[2].id,text:body}).ok,false);
});

test('P4 pinned self description, legacy image, multiple images, retries and separate rollbacks',t=>{
  const {create,tool,panel,f,dir}=fixture(t);
  const first=create(),[fixed,style]=first.card.sections;
  const source=path.join(dir,'example.png');
  fs.writeFileSync(source,Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64'));
  const {file}=f.works.saveImage({source,title:'example',project:'images'});
  const p=f.personal;
  const images=['one','two'].map(title=>{
    const {id,version}=p.save({category:'appearance',title,description:'private-caption',workFile:file}).item;
    return {id,version};
  });
  const {id}=p.save({category:'cards',title:'self',text:'unselected\n'+body,link:images[0]}).item;
  const second=p.save({id,expectedVersion:1,text:'new-draft'}).item;
  assert.ok(p.manage({action:'prefer',id,expectedVersion:second.version}).ok);
  assert.equal(tool({action:'read'}).version,first.version);
  const args={version:first.version,section:style.id,publish:{cardId:first.card.id,id,version:1,excerpt:body}};
  const preview=()=>tool({action:'previewPublish',...args});
  assert.equal(preview().published.images.length,1);
  args.publish.images=images;
  const change=preview();
  assert.equal(change.before,'first');
  assert.equal(change.after,body);
  const commit={action:'publish',...args,proof:change.proof};
  assert.equal(tool({...commit,publish:{...args.publish,images:[]}}).ok,false);
  const published=tool(commit);
  assert.ok(published.ok,published.error);
  assert.equal(f.role.delivery().policy.provider,'none');
  assert.deepEqual(published.card.sections[0],fixed);
  const pinned=published.card.sections[1].published;
  assert.equal(pinned.source.version,1);
  assert.deepEqual(pinned.images.map(x=>x.version),[1,1]);
  assert.doesNotMatch(JSON.stringify(published),/private-caption|new-draft|unselected/);
  assert.equal(tool(commit).unchanged,true);
  assert.ok(p.manage({action:'rename',id:images[0].id,title:'renamed',expectedVersion:1}).ok);
  assert.ok(p.save({id:images[1].id,description:'revised-caption',expectedVersion:1}).ok);
  assert.ok(p.manage({action:'restore',id,expectedVersion:2,version:1}).ok);
  const active=tool({action:'read'});
  assert.equal(active.version,published.version);
  assert.deepEqual(active.card.sections[1].published,pinned);
  const edited=panel({action:'edit',version:active.version,name:'sample',sections:[
    {...fixed,text:'owner-later'},active.card.sections[1]]});
  assert.deepEqual(edited.card.sections[1].published,pinned);
  const cleared=tool({action:'write',version:edited.version,section:style.id,text:body+' changed'});
  assert.equal(cleared.card.sections[1].published,undefined);
  const restored=tool({action:'restore',version:cleared.version,section:style.id,revision:published.card.revision});
  assert.deepEqual(restored.card.sections[1].published,pinned);
  assert.equal(restored.card.sections[0].text,'owner-later');
  const reverted=panel({action:'restoreCard',revision:1,version:restored.version});
  assert.deepEqual(reverted.card.sections,first.card.sections);
  assert.equal(p.read({id}).item.version,3);
  assert.equal(tool(commit).ok,false);
});

test('P4 reject private sources, stale proof, pause and source tampering during final replacement',t=>{
  const {create,panel,f,tool,dataRoot,make}=fixture(t);
  const first=create(),[fixed,style]=first.card.sections;
  const note=f.personal.save({category:'notes',title:'private',text:body}).item;
  const card=f.personal.save({category:'cards',title:'draft',text:body}).item;
  const publish={cardId:first.card.id,id:card.id,version:1};
  const args={action:'previewPublish',version:first.version,section:style.id,publish};
  for(const patch of [{id:note.id},{cardId:'other'},{version:undefined},{excerpt:'invalid '.repeat(10)},
    {images:[{id:note.id,version:1}]}])assert.equal(tool({...args,publish:{...publish,...patch}}).ok,false);
  assert.equal(tool({...args,section:fixed.id}).ok,false);
  const commit={...args,action:'publish',proof:tool(args).proof};
  assert.equal(make(true).role.tool(commit).ok,false);
  const file=path.join(dataRoot,'persona',card.file);
  const write=fs.writeFileSync;
  const hook=t.mock.method(fs,'writeFileSync',(dest,value,...rest)=>{
    write(dest,value,...rest);
    if(dest.endsWith('.tmp')&&typeof value==='string')write(file,'tamper');
  });
  assert.equal(tool(commit).ok,false);
  hook.mock.restore();
  write(file,body);
  assert.equal(tool({action:'read'}).version,first.version);
  const paused=panel({action:'pause',version:first.version,paused:true});
  assert.equal(tool(commit).ok,false);
  assert.equal(tool({...args,version:paused.version}).ok,false);
  const resumed=panel({action:'pause',version:paused.version,paused:false});
  assert.equal(tool(commit).ok,false);
  assert.equal(tool({...commit,version:resumed.version}).ok,false);
  assert.equal(tool({action:'read'}).card.revision,1);
});

test('P2 standalone active card, scoped tools, concurrent revisions, pause and selective restore',async t=>{
  const {f,create,panel,tool,binding,make}=fixture(t);
  assert.equal(tool({action:'read'}).ok,false);
  const first=create();
  assert.ok(first.ok,first.error);
  const [fixed,style]=first.card.sections;
  const specs=new Map();
  registerTools({tools:{register:s=>specs.set(s.name,s)}},f);
  const write=args=>specs.get('dfy_role_write').execute(args);
  assert.equal((await write({text:body})).ok,false);
  const args={text:body,section:style.id,version:first.version};
  assert.equal((await write({...args,section:fixed.id})).ok,false);
  assert.equal((await write({...args,text:body+'\n### sample [v2]'})).ok,false);
  const second=await write(args);
  assert.equal(second.card.sections[1].text,body);
  assert.equal((await write(args)).ok,false);
  assert.equal(second.choices,undefined);
  const changes=tool({action:'diff',version:second.version,revision:1}).changes;
  assert.equal(changes.length,1);
  const edit=panel({action:'edit',version:second.version,name:'sample',
    sections:[{...fixed,text:'updated by owner'},second.card.sections[1]]});
  const restore={action:'restore',section:style.id,version:edit.version,revision:1};
  assert.equal(make(true).role.tool(restore).ok,false);
  const restored=tool(restore);
  assert.deepEqual(restored.card.sections.map(s=>s.text),['updated by owner','first']);
  const paused=panel({action:'pause',version:restored.version,paused:true});
  assert.equal(tool({...restore,revision:2,version:paused.version}).ok,false);
  assert.equal(tool({action:'pause',version:paused.version,paused:false}).ok,false);
  binding.change(null,1);
  assert.equal(tool({action:'read'}).ok,false);
  binding.change('chat',2);
  assert.equal(panel({action:'pause',version:paused.version,paused:false}).ok,false);
});

test('P2 revocation before final rename, corrupt current and owner-only full restore',t=>{
  const {create,panel,tool,binding,dataRoot}=fixture(t);
  const first=create();
  const edited=panel({action:'edit',name:'sample',version:first.version,sections:[first.card.sections[0]]});
  const restore={action:'restoreCard',revision:1,version:edited.version};
  assert.equal(tool(restore).ok,false);
  const recovered=panel(restore);
  assert.deepEqual(recovered.card.sections,first.card.sections);
  const root=path.join(dataRoot,'state','plugin-roles');
  const file=path.join(root,fs.readdirSync(root).find(s=>s.endsWith('.json')));
  const before=fs.readFileSync(file);
  const write=fs.writeFileSync;
  const hook=t.mock.method(fs,'writeFileSync',(dest,value,...args)=>{
    write(dest,value,...args);
    if(path.dirname(dest)===root && dest.endsWith('.tmp') && typeof value==='string')
      binding.change(null,1);
  });
  assert.equal(tool({action:'write',section:first.card.sections[1].id,version:recovered.version,text:body}).ok,false);
  hook.mock.restore();
  assert.equal(binding.read().chatSessionId,null);
  assert.ok(fs.readFileSync(file).equals(before));
  binding.change('chat',2);
  fs.writeFileSync(file,before.toString().replace('protected','broken').replace('owner','invalid'));
  assert.equal(tool({action:'read'}).ok,false);
});

test('P2 explicit copy validates Bridge source and never writes back or lists inactive cards',t=>{
  const {panel,bridgeRoot,tool}=fixture(t);
  const roles=path.join(bridgeRoot,'roles');
  fs.mkdirSync(roles,{recursive:true});
  fs.mkdirSync(path.join(bridgeRoot,'state'));
  fs.writeFileSync(path.join(bridgeRoot,'state','current-role.json'),JSON.stringify({role:'test'}));
  const file=path.join(roles,'test.md');
  const raw='## fixed\nbase\n## 二、我现在的样子\nexample';
  const preview=()=>panel({action:'preview'});
  for(const invalid of ['## only\nx',raw+'\n### nested',raw+'\n## mode [v2]\nx',raw+'\n## fixed\ny']){
    fs.writeFileSync(file,invalid);
    assert.equal(preview().ok,false);
  }
  fs.writeFileSync(file,raw);
  const {draft,version}=preview();
  const copy={action:'create',version,...draft};
  fs.writeFileSync(file,raw+' changed');
  assert.equal(panel(copy).ok,false);
  fs.writeFileSync(file,raw);
  draft.sections[1].editable=true;
  const active=panel(copy);
  const edited=tool({action:'write',version:active.version,section:active.card.sections[1].id,text:body});
  assert.ok(edited.ok);
  assert.equal(fs.readFileSync(file,'utf8'),raw);
  const other=panel({action:'create',version:edited.version,name:'other',sections:[{title:'x',text:'y',editable:false}]});
  assert.ok(other.ok);
  assert.ok(!JSON.stringify(tool({action:'read'})).includes(body));
  assert.equal(panel({action:'select',version:other.version,id:edited.card.id}).card.sections[1].text,body);
});

test('P2 backup failure, P1 isolation, shape restrictions and data migration',t=>{
  const {dir,dataRoot,make,f,create,tool}=fixture(t);
  const first=create();
  const root=path.join(dataRoot,'state','plugin-roles');
  const backup=path.join(root,fs.readdirSync(root).find(x=>x.endsWith('.json')).replace('.json','.bak'));
  fs.mkdirSync(backup);
  assert.equal(tool({action:'write',version:first.version,section:first.card.sections[1].id,text:body}).ok,false);
  assert.equal(tool({action:'read'}).version,first.version);
  fs.rmdirSync(backup);
  assert.equal(f.personal.save({category:'appearance',title:'x',text:'x'}).ok,false);
  const item=f.personal.save({category:'cards',sub:'base',title:'sample',text:'x'}).item;
  assert.ok(item);
  assert.equal(f.personal.manage({action:'move',id:item.id,expectedVersion:1,category:'appearance'}).ok,false);
  assert.equal(tool({action:'read'}).version,first.version);
  const dest=path.join(dir,'dest');
  assert.ok(moveDataRoot(dataRoot,dest).moved);
  const after=make(false,dest).role.tool({action:'read'});
  assert.deepEqual(after.card,first.card);
  assert.notEqual(after.version,first.version);
});

test('P2 Bridge restricts edits to the current second section with backup and auth recheck',
  {skip:!process.env.TEST_QQ_BRIDGE},async t=>{
    const {editBridgeRole}=await import(pathToFileURL(path.join(process.env.TEST_QQ_BRIDGE,'src/role-self.js')));
    const {dir}=fixture(t);
    const roles=path.join(dir,'roles'),state=path.join(dir,'state');
    fs.mkdirSync(roles);fs.mkdirSync(state);
    const file=path.join(roles,'sample.md');
    const raw='## fixed\r\nfirst\r\n## 二、我现在的样子\r\nold\r\n## last\r\nend';
    fs.writeFileSync(file,raw);
    const call=(body,authorized=()=>true)=>editBridgeRole({roles,state,current:()=>'sample',authorized,body});
    const {version}=call({action:'read'});
    const args={action:'write',version,text:body};
    assert.throws(()=>call({...args,text:body+'\n### nested'}));
    let active=true;
    assert.throws(()=>call(args,()=>{const old=active;active=false;return old;}));
    assert.equal(fs.readFileSync(file,'utf8'),raw);
    assert.ok(call(args).ok);
    assert.equal(fs.readFileSync(file,'utf8'),raw.replace('old','\r\n'+body+'\r\n'));
    assert.throws(()=>call(args));
    assert.equal(call({action:'diff',version}).changed,true);
    const backups=path.join(state,'role-backups');
    assert.ok(fs.readdirSync(backups).some(name=>fs.readFileSync(path.join(backups,name),'utf8')===raw));
  });
