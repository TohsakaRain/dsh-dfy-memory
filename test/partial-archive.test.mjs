import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {archiveLogDir,exportDaily} from '../lib/daily-archive.js';
import {dayFilePath} from '../lib/day-paths.js';
import {createMemoryFacade,registerTools,resolvePaths} from '../index.js';
import {rollWindow} from '../lib/window.js';

for(const k of Object.keys(process.env)) if(/^DFY_/i.test(k)) delete process.env[k];
const day='2031-12-31',now=Date.parse(day+'T12:00:00'),next=now+86400000;
const events=[2,3,16,23].map((h,i)=>({ts:now+(h-12)*3600000,who:i%2?'her':'me',session:i<3?'a':'b',text:'虚构记录\n序号'+i}));
function fixture(t) {
  const dataRoot=fs.mkdtempSync(path.join(os.tmpdir(),'daily-prefix-'));
  t.after(()=>fs.rmSync(dataRoot,{recursive:true,force:true}));
  const file=dayFilePath(archiveLogDir(dataRoot),day);
  const save=(events,now)=>exportDaily({dataRoot,events,now});
  const read=()=>fs.readFileSync(file,'utf8');
  save(events.slice(0,2),now);
  return {file,read,save,dataRoot};
}

test('partial day extends after midnight, forces reread and preserves the original prefix',async t=>{
  const {read,save,dataRoot}=fixture(t);
  const facade=createMemoryFacade(resolvePaths({dataRoot}));
  const tools={};
  registerTools({tools:{register:s=>tools[s.name]=s}},facade);
  const raw=()=>tools.dfy_context_raw.execute({day});
  const summarize=async()=> (await tools.dfy_context_summarize.execute({day,text:'全天纪要'})).message;
  await raw();
  assert.match(await summarize(),/未保存/);
  save(events,next);
  assert.match(read(),/共 4 条[\s\S]*序号0[\s\S]*序号3/);
  assert.doesNotMatch(read(),/partial/);
  assert.match(await summarize(),/先读原声/);
  await raw();
  assert.match(await summarize(),/压好了/);
  assert.deepEqual(save(events,next).skipped,[day]);
});

test('legacy partial snapshots block summaries until the longer window is archived',async t=>{
  const {read,save,file,dataRoot}=fixture(t);
  fs.writeFileSync(file,read().split('<!-- dfy-archive:')[0]);
  const facade=createMemoryFacade(resolvePaths({dataRoot}));
  rollWindow({ctxDir:facade.window.dir,events,now:next});
  const tools={};
  registerTools({tools:{register:s=>tools[s.name]=s}},facade);
  await tools.dfy_context_raw.execute({day});
  assert.match((await tools.dfy_context_summarize.execute({day,text:'局部'})).message,/少于全量/);
  assert.deepEqual(save(events,next).written,[day]);
  assert.match(read(),/23:00:00/);
});

test('never replace manual changes, shorter sources or diverging prefixes',t=>{
  const {read,save,file}=fixture(t);
  const original=read();
  for(const list of [events.slice(1),events.slice(0,1),events.map(e=>({...e,native:true}))]){
    save(list,next);
    assert.equal(read(),original);
  }
  fs.appendFileSync(file,'手工记录');
  save(events,next);
  assert.equal(read(),original+'手工记录');
});
