import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as w from '../lib/works.js';
import { sources } from '../lib/personal-import.js';
import { createMemoryFacade, registerTools } from '../index.js';

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'works-types-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return path.join(root, 'works');
}

const types = {
  text: 'md', image: 'png jpg jpeg webp', code: 'py js mjs cjs ts sh',
  audio: 'mp3 wav flac ogg m4a', video: 'mp4 mov webm mkv', data: 'json csv tsv yaml yml txt',
};

test('global views initialize only defaults, targeted calls create one registry and preserve it', t => {
  const dir = fixture(t);
  w.ensureDir(dir);
  const registry = c => JSON.parse(fs.readFileSync(path.join(dir, c, 'projects.json')));
  for (const c of ['text','image']) assert.deepEqual(registry(c), { version: 1, projects: [] });
  for (const view of [w.listProjects, w.statsWorks, w.overviewWorks, w.checkWorks, w.listDrafts]) view(dir);
  assert.deepEqual(fs.readdirSync(dir).sort(), ['image','text']);
  w.listWorks(dir, {category:'video'});
  assert.deepEqual(registry('video').projects, []);
  assert.deepEqual(fs.readdirSync(dir).sort(), ['image','text','video']);
  w.createProject(dir, {category:'code', name:'练习'});
  w.listProjects(dir, {category:'code'});
  assert.equal(registry('code').projects[0].name, '练习');
  w.saveWork(dir, {category:'data', title:'表.csv', text:'a,b'});
  assert.deepEqual(registry('data').projects, []);
  assert.equal(w.readWork(dir, {category:'data', title:'表.csv'}).text, 'a,b');
  const key = { category:'code', title:'main.py', project:'练习' };
  w.saveDraft(dir, {...key, text:'print(2)'});
  assert.equal(w.finalizeDraft(dir, key).work.file, '练习/main.py');
  assert.equal(fs.existsSync(path.join(dir, 'audio')), false);
  assert.equal(w.checkWorks(dir).ok, true);
});

test('project counts separate categories, missing files and unregistered folders', t => {
  const dir=fixture(t);
  for(const category of ['text','code'])w.createProject(dir,{category,name:'shared'});
  const first={category:'text',project:'shared',text:'fixture',title:'sample'};
  w.saveWork(dir,first);
  w.saveWork(dir,first);
  w.saveDraft(dir,{...first,category:'code',title:'sample.js'});
  const list=()=>w.listProjects(dir).map(({category,works,drafts,archives})=>[category,works,drafts,archives]);
  assert.deepEqual(list(),[['text',1,0,1],['code',0,1,0]]);
  fs.unlinkSync(path.join(dir,'text','shared','sample.md'));
  fs.writeFileSync(path.join(dir,'code','projects.json'),'{"version":1,"projects":[]}');
  assert.deepEqual(list(),[['text',0,0,1],['code',0,1,0]]);
  assert.ok(w.listProjects(dir,{category:'code'})[0].unregistered);
});

test('project counts keep per-row path semantics, disk recheck, field order, subdirs and missing projects', t => {
  const dir=fixture(t);
  for(const category of ['text','code'])w.createProject(dir,{category,name:'shared'});
  w.createProject(dir,{category:'text',name:'missing-dir'});
  fs.rmSync(path.join(dir,'text','missing-dir'),{recursive:true,force:true});
  const text={category:'text',project:'shared',title:'same',text:'same body'};
  w.saveWork(dir,text);
  w.saveWork(dir,{...text,text:'same body revised'});
  w.saveWork(dir,{category:'text',project:'shared',sub:'sub/leaf',title:'nested',text:'nested body'});
  w.saveDraft(dir,{category:'code',project:'shared',title:'same.js',text:'same body'});
  fs.mkdirSync(path.join(dir,'text','manual','deep'),{recursive:true});
  fs.writeFileSync(path.join(dir,'text','manual','deep','x.md'),'manual');
  const index=path.join(dir,'index.jsonl');
  const rows=fs.readFileSync(index,'utf8').split('\n').filter(Boolean).map(line=>JSON.parse(line));
  const nested=rows.find(row=>row.title==='nested');
  // 同一现存文件多一条合法索引行，且标记写歪：仍按 file 路径逐行计数。
  fs.appendFileSync(index,JSON.stringify({...nested,draft:true,archived:true})+'\n');
  const counts=(category,name)=>{
    const row=w.listProjects(dir,{category}).find(project=>project.name===name);
    return row&&[row.works,row.drafts,row.archives];
  };
  assert.deepEqual(counts('text','shared'),[3,0,1]);
  assert.deepEqual(counts('code','shared'),[0,1,0]);
  const textRows=w.listProjects(dir,{category:'text'});
  assert.deepEqual(textRows.map(row=>row.name),['shared','missing-dir','manual']);
  assert.deepEqual(Object.keys(textRows[0]),
    ['name','category','description','createdAt','exists','unregistered','works','drafts','archives','subdirs']);
  assert.deepEqual(textRows[0].subdirs,['sub']);
  assert.deepEqual([textRows[1].exists,textRows[1].works,textRows[1].drafts,textRows[1].archives,textRows[1].subdirs],
    [false,0,0,0,[]]);
  assert.deepEqual([textRows[2].unregistered,textRows[2].works,textRows[2].subdirs],[true,0,['deep']]);
  // 每次调用重新读索引并查磁盘；不补写注册表，不丢历史。
  fs.unlinkSync(path.join(dir,'text','shared','same.md'));
  assert.deepEqual(counts('text','shared'),[2,0,1]);
  fs.writeFileSync(path.join(dir,'code','projects.json'),'{"version":1,"projects":[]}');
  const codeRow=w.listProjects(dir,{category:'code'})[0];
  assert.deepEqual([codeRow.name,codeRow.unregistered,codeRow.works,codeRow.drafts,codeRow.archives],['shared',true,0,1,0]);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir,'code','projects.json'),'utf8')),{version:1,projects:[]});
});

test('all allowed extensions survive draft, publish, read and archive without media or whitespace loss', t => {
  const dir = fixture(t);
  assert.deepEqual(w.CATEGORIES, Object.keys(types));
  const bytes = Buffer.from([0, 255, 128, 12]);
  for (const [category, extensions] of Object.entries(types)) {
    w.createProject(dir, { category, name:'项目' });
    for (const suffix of extensions.split(' ')) {
      const key = { category, title:'样例-' + suffix, project:'项目' };
      const ext = '.' + suffix;
      const source = path.join(path.dirname(dir), 'sample' + ext.toUpperCase());
      const media = ['image','audio','video'].includes(category);
      const text = category === 'text' ? '正文' : '---\r\n  key: 1\r\n---\r\n  尾行  \n';
      if (media) fs.writeFileSync(source, bytes);
      const input = media ? { ...key, source } : { ...key, text, ext };
      w.saveDraft(dir, input);
      assert.equal(w.readDraft(dir, key).text, media ? undefined : text);
      const {work} = w.finalizeDraft(dir, key);
      assert.equal(work.file, '项目/' + key.title + ext);
      const saved = w.readWork(dir, key);
      if (media) {
        assert.deepEqual(fs.readFileSync(saved.path), bytes);
        assert.deepEqual(fs.readFileSync(source), bytes);
        assert.equal(saved.text, undefined);
      } else assert.equal(saved.text, text);
      w.saveWork(dir, input);
      assert.equal(w.listVersions(dir, key).length, 1);
      assert.equal(w.restoreWork(dir, key).restored, 1);
    }
    assert.equal(w.statsWorks(dir)[category], extensions.split(' ').length);
  }
  assert.equal(w.checkWorks(dir).ok, true);
  assert.equal(w.statsWorks(dir).total, 26);
  assert.ok([...sources(dir).values()].every(r => ['text','image'].includes(r.type)));
});

test('reject unknown categories, cross-type extensions and root registry collisions', t => {
  const dir = fixture(t);
  for (const category of ['other','../code','audio/video','..','a\\b','D:','__proto__',['data']]) {
    assert.throws(() => w.createProject(dir, { category, name:'x' }), /分类/);
    assert.throws(() => w.listWorks(dir, { category }), /分类/);
    assert.throws(() => w.saveWork(dir, { category, title:'x', text:'test' }), /分类/);
  }
  for (const category of w.CATEGORIES) {
    const bad = {category, title:'x', text:'bad', ext:'.exe', source:'x.exe'};
    assert.throws(() => w.saveDraft(dir, bad), /只支持/);
    assert.throws(() => w.saveWork(dir, bad), /只支持/);
  }
  assert.throws(() => w.saveWork(dir, { category:'code', title:'x', text:'x', ext:'.json' }));
  const input = { category:'data', title:'projects', ext:'.json', text:'{}' };
  assert.throws(() => w.saveWork(dir, input), /保留/);
  w.createProject(dir, {category:'data', name:'p'});
  w.saveWork(dir, {...input, project:'p'});
  const move = w.moveWork(dir, {category:'data', items:['projects'], from:'project', project:'p', to:'root', onConflict:'overwrite'});
  assert.equal(move.skipped, 1);
  assert.equal(w.listProjects(dir)[0].name, 'p');
  fs.writeFileSync(path.join(dir,'data','p','manual.yaml'), 'a: b');
  assert.equal(w.checkWorks(dir).orphans, 1);
  w.repairWorks(dir);
  assert.equal(w.listWorks(dir).total, 2);
});

test('registered tools use the six types and require a project in the selected category', async t => {
  const worksDir = fixture(t);
  const dataRoot = path.dirname(worksDir);
  const facade = createMemoryFacade({dataRoot, worksDir, memoryDir:path.join(dataRoot,'memory'), stateDir:path.join(dataRoot,'state')});
  const tools = {};
  registerTools({tools:{register: spec => { tools[spec.name] = spec; }}}, facade);
  const call = async (name,args) => (await tools[name].execute(args)).message;
  for (const name of ['dfy_work_save','dfy_work_project','dfy_work_draft','dfy_works','dfy_work_read']) {
    assert.deepEqual(tools[name].parameters.properties.category.enum, w.CATEGORIES);
  }
  const key = {category:'code', title:'例子', project:'同名'};
  await call('dfy_work_project', {action:'create', category:'text', name:key.project});
  assert.match(await call('dfy_work_save', key), /还没注册/);
  await call('dfy_work_project', {action:'create', category:'code', name:key.project});
  assert.match(await call('dfy_work_save', {...key, text:'print(1)', ext:'.py'}), /存好了/);
  assert.match(await call('dfy_works', {}), /代码 1/);
  assert.match(await call('dfy_work_read', key), /print\(1\)/);
});

// 冻结的基线实现（T07 工作树中的 listProjects，逐字复制，仅补本地私有辅助函数）。
// C20 用它和新实现各自处理同构夹具，逐项比较完整对象数组（含顺序）。
function baselineListProjects(dir,{category}={}){
  w.ensureDir(dir,category);
  const normalize=(raw,fallback)=>{
    if(raw!=null&&typeof raw!=='string')throw new Error('分类必须是字符串');
    const c=String(raw??'').trim().toLowerCase();
    if(!c)return fallback;
    if(!w.CATEGORIES.includes(c))throw new Error('分类只能是 '+w.CATEGORIES.join(' / '));
    return c;
  };
  const rows=(()=>{
    try{return fs.readFileSync(path.join(dir,'index.jsonl'),'utf8').split('\n').filter(Boolean)
      .map(line=>{try{return JSON.parse(line);}catch{return null;}}).filter(Boolean);}catch{return [];}
  })();
  const filter=normalize(category,null);
  const cats=filter?[filter]:w.CATEGORIES;
  const registry=cat=>{
    try{const j=JSON.parse(fs.readFileSync(path.join(dir,cat,'projects.json'),'utf8'));
      if(j&&Array.isArray(j.projects))return j;}catch{}
    return {version:1,projects:[]};
  };
  const subdirs=d=>{
    try{return fs.readdirSync(d,{withFileTypes:true})
      .filter(e=>e.isDirectory()&&e.name!==w.ARCHIVE_DIR&&e.name!==w.DRAFTS_DIR).map(e=>e.name);}catch{return [];}
  };
  const out=[];
  for(const cat of cats){
    const reg=registry(cat);
    const seen=new Set();
    const count=projName=>{
      const mine=rows.filter(e=>e.category===cat&&(e.project||'')===projName&&w.hasFile(dir,e));
      return {
        works:mine.filter(e=>w.rowKind(e)==='work').length,
        drafts:mine.filter(e=>w.rowKind(e)==='draft').length,
        archives:mine.filter(e=>w.rowKind(e)==='archive').length,
      };
    };
    for(const p of reg.projects){
      const d=path.join(dir,cat,p.name);
      const exists=fs.existsSync(d);
      seen.add(p.name);
      out.push({
        name:p.name,category:cat,description:p.description||'',createdAt:p.createdAt||'',
        exists,unregistered:false,...count(p.name),subdirs:exists?subdirs(d):[],
      });
    }
    let entries=[];
    try{entries=fs.readdirSync(path.join(dir,cat),{withFileTypes:true});}catch{}
    for(const ent of entries){
      if(!ent.isDirectory()||ent.name===w.ARCHIVE_DIR||ent.name===w.DRAFTS_DIR||seen.has(ent.name))continue;
      const d=path.join(dir,cat,ent.name);
      out.push({
        name:ent.name,category:cat,description:'',createdAt:'',exists:true,unregistered:true,
        ...count(ent.name),subdirs:subdirs(d),
      });
    }
  }
  return out;
}

test('C20 optimized project counts match the frozen baseline across fixtures and disk changes', t => {
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'works-c20-'));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  const a=path.join(root,'a'),b=path.join(root,'b');
  const sources={image:path.join(root,'source.png'),audio:path.join(root,'source.mp3'),video:path.join(root,'source.mp4')};
  for(const file of Object.values(sources))fs.writeFileSync(file,Buffer.from([0,255,128,12]));
  const both=fn=>{fn(a);fn(b);};
  const listing=dir=>fs.existsSync(dir)?fs.readdirSync(dir,{recursive:true}).map(String).sort():[];
  const check=()=>{
    for(const options of [undefined,{category:'text'},{category:'code'},{category:'audio'},{category:'video'}]){
      assert.deepEqual(w.listProjects(b,options),baselineListProjects(a,options),
        (options?.category??'all')+' 分类结果不同');
    }
    assert.deepEqual(listing(b),listing(a),'列项目不应新增或删除文件');
  };
  // 空库：只初始化默认分类。
  assert.deepEqual(w.listProjects(b),baselineListProjects(a));
  assert.deepEqual(fs.readdirSync(b).sort(),['image','text']);
  check();
  // 仅默认分类：同名同文两版，得到当前稿与归档。
  both(dir=>{
    w.createProject(dir,{category:'text',name:'shared',now:1700000000000});
    w.saveWork(dir,{category:'text',project:'shared',title:'shared',text:'same body',now:1700000001000});
    w.saveWork(dir,{category:'text',project:'shared',title:'shared',text:'same body',now:1700000002000});
  });
  check();
  // 六类都有同名同文项目与同标题文件。
  const media=['image','audio','video'];
  const ext={text:'.md',code:'.js',data:'.txt'};
  for(const category of w.CATEGORIES){
    both(dir=>{
      w.createProject(dir,{category,name:'shared',now:1700000000000});
      const key={category,project:'shared',title:'shared',now:1700000003000};
      if(media.includes(category))w.saveDraft(dir,{...key,source:sources[category]});
      else w.saveDraft(dir,{...key,text:'same body',ext:ext[category]});
      w.finalizeDraft(dir,key);
    });
  }
  check();
  // 子目录、错误 flags、同一现存文件的重复索引行、坏行。
  both(dir=>{
    w.saveWork(dir,{category:'text',project:'shared',sub:'sub/leaf',title:'nested',text:'nested body',now:1700000004000});
    const index=path.join(dir,'index.jsonl');
    const rows=fs.readFileSync(index,'utf8').split('\n').filter(Boolean).map(line=>JSON.parse(line));
    const target=rows.find(row=>row.category==='text'&&row.title==='nested');
    fs.appendFileSync(index,JSON.stringify({...target,draft:true,archived:true})+'\n');
    fs.appendFileSync(index,'{"category":"text","broken"\n');
  });
  check();
  // 未登记目录、缺失文件、已登记但目录缺失的项目、损坏注册表。
  both(dir=>{
    fs.mkdirSync(path.join(dir,'text','manual','deep'),{recursive:true});
    fs.writeFileSync(path.join(dir,'text','manual','deep','x.md'),'manual');
    fs.rmSync(path.join(dir,'code','shared'),{recursive:true,force:true});
    w.createProject(dir,{category:'data',name:'gone',now:1700000000000});
    fs.rmSync(path.join(dir,'data','gone'),{recursive:true,force:true});
    fs.writeFileSync(path.join(dir,'video','projects.json'),'{broken');
  });
  check();
  // 磁盘变更：删除一份现存作品后再次查询立刻反映。
  both(dir=>{fs.rmSync(path.join(dir,'text','shared','shared.md'),{force:true});});
  check();
});
