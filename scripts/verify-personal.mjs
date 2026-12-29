// Only synthetic files in the caller's disposable data root. No QQ presets or transport.
import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs';
import { saveTextWork } from '../lib/works.js';

const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64');

export async function exercisePersonalTools({call,a,office,reflect,dir,ctx}){
  const run=async (name,args)=>{
    const result=await call(a,'dfy_personal_'+name,args);
    assert.equal(result.isError,false,name);
    assert.equal(result.value.ok,true,result.value.error);
    return result.value;
  };
  const root=path.join(dir,'data','persona');
  for(const agent of [office,reflect]) {
    for(const name of ['list','read','save','manage']){
      assert.equal((await call(agent,'dfy_personal_'+name,{})).isError,true);
    }
  }
  assert.deepEqual((await run('list',{})).folders,['identity','appearance','cards','notes']);
  assert.equal(fs.existsSync(root),false);
  const identity=(await run('save',{category:'identity',title:'fixture-self',text:'fixture-private-1'})).item;
  const id=identity.id;
  await run('save',{id,expectedVersion:1,text:'fixture-private-2'});
  assert.equal((await call(a,'dfy_personal_save',{id,expectedVersion:1,text:'conflict'})).value.ok,false);
  await run('manage',{id,expectedVersion:2,action:'restore',version:1});
  assert.equal((await run('read',{id,version:2})).text,'fixture-private-2');
  assert.equal((await run('read',{id})).text,'fixture-private-1');
  await run('manage',{action:'mkdir',category:'notes',sub:'one/two'});
  const note=(await run('save',{category:'notes',title:'fixture-note',text:'fixture-private-3'})).item;
  await run('manage',{action:'move',id:note.id,expectedVersion:1,sub:'one/two'});
  await run('manage',{action:'rename',id:note.id,expectedVersion:2,title:'fixture-renamed'});
  assert.equal((await run('list',{category:'notes',sub:'one',query:'renamed'})).items[0].id,note.id);
  const card=(await run('save',{category:'cards',title:'fixture-card',text:'fixture-private-4'})).item;
  await run('manage',{action:'prefer',id:card.id,expectedVersion:1});
  assert.equal((await run('read',{id:card.id})).item.preferred,true);
  assert.equal(fs.existsSync(path.join(dir,'roles')),false);
  const source=path.join(dir,'test.png');
  fs.writeFileSync(source,png);
  await call(a,'dfy_work_project',{action:'create',name:'fixture',category:'image'});
  await call(a,'dfy_work_image',{project:'fixture',title:'drawing',path:source});
  const image=(await run('save',{category:'appearance',title:'fixture-portrait',workFile:'fixture/drawing.png',
    status:'reference',description:'fixture-private-5',link:{id:card.id,version:1}})).item;
  await run('manage',{action:'status',id:image.id,expectedVersion:1,status:'standard'});
  const selected=(await run('list',{status:'standard'})).items[0];
  assert.deepEqual(selected.link,{id:card.id,version:1});
  assert.deepEqual((await run('read',{id:image.id})).imageRef,{id:image.id,version:2});
  assert.deepEqual(fs.readFileSync(path.join(root,selected.file)),png);
  assert.equal((await run('list',{limit:2})).next,2);
  assert.equal((await run('list',{})).total,4);
  const prompt=await ctx.systemPrompt.assemble({scope:a});
  assert.doesNotMatch(JSON.stringify(prompt.sections),/fixture-private|fixture-portrait|fixture-renamed|fixture-card/);
  assert.doesNotMatch(fs.readFileSync(path.join(dir,'data','state','logs','memory.jsonl'),'utf8'),/fixture-private|fixture-portrait|fixture-renamed|fixture-card/);
  return id;
}

export async function exercisePersonalPanel({page,origin,settingsToken,config,button,tmp}){
  const api=async(route,data)=>{
    const response=await page.request.fetch(origin+'/api/dfy-memory/'+route,{
      method:data?'POST':'GET',headers:{'x-dfy-settings':settingsToken},data});
    assert.equal(response.status(),200,route);
    return response.json();
  };
  assert.equal((await api('config')).bridgeConfigFound,false);
  const paths=await api('paths');
  assert.equal(paths.bridgeConfig,null);
  assert.equal(paths.derived.personal,path.join(config.dataRoot,'persona'));
  const bind=async chatSessionId=>api('binding',{chatSessionId,revision:(await api('binding')).revision});
  await bind('standalone-fixture');
  const works=path.join(config.dataRoot,'works');
  const saved=saveTextWork(works,{project:'demo',title:'sample',text:'synthetic note'});
  const original=fs.readFileSync(saved.path);
  const root=paths.derived.personal;
  const panel=page.getByRole('button',{name:'从作品库导入',exact:true}).first();
  await button('数据目录').click();
  await page.getByText(root,{exact:true}).waitFor();
  await panel.click();
  await page.getByLabel('demo/sample.md').check();
  await page.getByLabel('目标分类').selectOption('notes');
  await button('预览导入').click();
  await button('确认复制 1 项').waitFor();
  assert.equal(fs.existsSync(root),false);
  await button('确认复制 1 项').click();
  await page.getByText('已保存 1',{exact:true}).waitFor();
  await button('完成').click();
  assert.equal(fs.readFileSync(path.join(root,'notes','sample.md'),'utf8'),'synthetic note');
  assert.deepEqual(fs.readFileSync(saved.path),original);
  await panel.click();
  await page.getByLabel('demo/sample.md').check();
  await page.getByLabel('目标分类').selectOption('notes');
  await button('预览导入').click();
  await page.getByText('已跳过 1',{exact:true}).waitFor();
  await button('完成').click();
  await panel.click();
  await page.locator('input[type=file][accept*="image/png"]').setInputFiles({name:'portrait.png',mimeType:'image/png',buffer:png});
  await page.getByLabel('档案标题').waitFor();
  await button('预览导入').click();
  await button('确认复制 1 项').click();
  await page.getByText('已保存 1',{exact:true}).waitFor();
  await button('完成').click();
  assert.deepEqual(fs.readFileSync(path.join(root,'appearance','portrait.png')),png);
  assert.equal(JSON.parse(fs.readFileSync(path.join(root,'index.json'))).entries.length,2);
  await button('刷新').click();
  await button('打开档案目录').waitFor();
  await bind(null);
  assert.equal(fs.existsSync(path.join(tmp,'config.json')),false);
  console.log('P1 standalone Web profile OK: native binding, no Bridge config, preview, import, duplicate and local picture');
}
