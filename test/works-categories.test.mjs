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
