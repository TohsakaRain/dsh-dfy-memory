import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createMemoryFacade,registerTools,resolvePaths} from '../index.js';
import {exportDaily,archiveLogDir} from '../lib/daily-archive.js';
import {dayFilePath} from '../lib/day-paths.js';
import {writeWindowFile} from '../lib/window.js';

for(const key of Object.keys(process.env)) if(/^DFY_/i.test(key)) delete process.env[key];

function mount(t,{readOnly=false}={}){
  const dataRoot=fs.mkdtempSync(path.join(os.tmpdir(),'dfy-m9-summary-'));
  t.after(()=>fs.rmSync(dataRoot,{recursive:true,force:true}));
  const paths=resolvePaths({dataRoot});
  const facade=createMemoryFacade(paths);
  const tools={};
  registerTools({tools:{register:spec=>{tools[spec.name]=spec;}}},facade,undefined,{readOnlyTools:readOnly});
  return {dataRoot,paths,facade,tools};
}
const message=async(spec,args)=>(await spec.execute(args)).message;

test('C10 summarizers share a material-based address rule and leave tool structure intact',t=>{
  const normal=mount(t);
  const readOnly=mount(t,{readOnly:true});
  assert.equal(Object.keys(normal.tools).length,53);
  assert.equal(Object.keys(readOnly.tools).length,19);
  for(const name of ['dfy_context_summarize','dfy_context_digest']){
    const spec=normal.tools[name];
    const description=spec.description;
    for(const rule of ['用第一人称「我」写自己的行动','对话对象沿用本次材料明确使用的称呼','未明确时写「对方」',
      '其他人按原文区分，无法确认时保留不确定性','引语按原话',
      '遇到改称呼，按发生时的材料写清变化，不将过去称呼推为当前首选'])
      assert.ok(description.includes(rule),name+' 缺少规则：'+rule);
    assert.doesNotMatch(description,/老大|圆子|性别|他\s*=\s*「/);
    const textDescription=spec.parameters.properties.text.description;
    assert.doesNotMatch(textDescription,/老大|圆子/);
    assert.match(textDescription,/称呼|规则/);
    assert.equal(readOnly.tools[name],undefined);
  }
  // 工具说明是静态文案，不随挂载差异变化；再挂一次并换一套目录也一致。
  const again=mount(t);
  for(const name of ['dfy_context_summarize','dfy_context_digest'])
    assert.equal(again.tools[name].description,normal.tools[name].description);
  assert.deepEqual(Object.keys(normal.tools),Object.keys(again.tools));
});

test('C11 saving keeps the material address and third-person words without tone reminders',async t=>{
  const {dataRoot,paths,facade,tools}=mount(t);
  const day='2031-05-04';
  const archiveFile=dayFilePath(archiveLogDir(dataRoot),day);
  exportDaily({dataRoot,events:[{ts:Date.parse(day+'T09:00:00'),who:'me',session:'a',
    text:'阿岚叫我阿岚。小林说他下周带来工具。'}],now:Date.parse(day+'T23:00:00')+86400000});
  const rawBefore=fs.readFileSync(archiveFile);
  await tools.dfy_context_raw.execute({day});
  const samples=[
    '我和阿岚决定借工具。小林说他下周带来，他会先检查，他还要确认时间。',
    '我写了一段。他看了我的稿，他说可以。我也觉得他能看懂。我记下了。',
    '她来了。她说要改稿。她又提醒我。她还在等。',
  ];
  for(const sample of samples){
    const result=await message(tools.dfy_context_summarize,{day,text:sample});
    assert.match(result,/^压好了 ✓ /);
    assert.match(result,new RegExp(day));
    assert.doesNotMatch(result,/提醒|改称|这个词一次都没出现|写成了「她」|老大/);
    assert.equal(facade.window.get(day).text.trim(),sample);
  }
  assert.ok(fs.readFileSync(archiveFile).equals(rawBefore),'原始归档不应被改写');
  assert.equal(fs.existsSync(path.join(paths.stateDir,'commitments.json')),false);
  assert.equal(fs.existsSync(path.join(paths.stateDir,'diary.json')),false);
  assert.equal(fs.existsSync(facade.diary.dir)?fs.readdirSync(facade.diary.dir,{recursive:true}).length:0,0);
});

test('C12 old summaries keep original address, new quotations stay searchable in both sources',async t=>{
  const {dataRoot,paths,facade,tools}=mount(t);
  const oldDay='2031-05-01',newDay='2031-05-03';
  writeWindowFile(facade.window.dir,oldDay,'summary','旧稿：老大和圆子一起整理车站。',{by:'agent'});
  const oldFile=path.join(facade.window.dir,...facade.window.get(oldDay).file.split(/[\\/]/));
  const oldBefore=fs.readFileSync(oldFile);
  const archiveFile=dayFilePath(archiveLogDir(dataRoot),newDay);
  exportDaily({dataRoot,events:[{ts:Date.parse(newDay+'T10:00:00'),who:'me',session:'a',
    text:'老大说「今天叫我老大，别客气」。阿岚和小林都在。'}],now:Date.parse(newDay+'T23:00:00')+86400000});
  const rawBefore=fs.readFileSync(archiveFile);
  await tools.dfy_context_raw.execute({day:newDay});
  const quoted='【纪要】老大说「今天叫我老大，别客气」。阿岚和小林都在。';
  const saved=await message(tools.dfy_context_summarize,{day:newDay,text:quoted});
  assert.match(saved,/^压好了 ✓ /);
  assert.doesNotMatch(saved,/提醒|老大.*没出现/);
  assert.equal(facade.window.get(newDay).text.trim(),quoted);
  assert.ok(fs.readFileSync(oldFile).equals(oldBefore),'旧人工稿不被覆盖');
  assert.ok(fs.readFileSync(archiveFile).equals(rawBefore),'原文不被替换');
  const summaries=await message(tools.dfy_context_search,{query:'老大',source:'summary'});
  assert.match(summaries,new RegExp(newDay));
  assert.match(summaries,/旧稿/);
  const rawHits=await message(tools.dfy_context_search,{query:'叫我老大',source:'raw'});
  assert.match(rawHits,new RegExp(newDay));
  assert.match(rawHits,/叫我老大/);
  // 列表只读展示，旧称呼仍是合法检索词。
  const list=await message(tools.dfy_context_list,{});
  assert.match(list,new RegExp(oldDay));
});

test('C13 week and month drafts follow daily summaries, save explicitly, and never guess empty periods',async t=>{
  const {facade,tools}=mount(t);
  const first='2031-05-05',changed='2031-05-07',full='2031-05-06';
  writeWindowFile(facade.window.dir,first,'summary','我那天叫阿岚；小林提到借工具。',{by:'agent'});
  writeWindowFile(facade.window.dir,changed,'summary','我后来改称她岚姐；小林还在等工具。',{by:'agent'});
  writeWindowFile(facade.window.dir,full,'full','这一天的全量记录，不应当作摘要素材。',{by:'auto'});
  const digestDir=facade.window.dir;
  const dayBytes={
    [first]:fs.readFileSync(path.join(digestDir,...facade.window.get(first).file.split(/[\\/]/))),
    [changed]:fs.readFileSync(path.join(digestDir,...facade.window.get(changed).file.split(/[\\/]/))),
  };
  const weekFile=path.join(digestDir,'week-2031-W19.s.md');
  const monthFile=path.join(digestDir,'month-2031-05.s.md');
  const weekDraft=await message(tools.dfy_context_digest,{scope:'week',anchor:changed});
  assert.match(weekDraft,/周摘要 2031-W19 草稿/);
  assert.match(weekDraft,/阿岚/);
  assert.match(weekDraft,/岚姐/);
  assert.doesNotMatch(weekDraft,/全量记录/);
  assert.doesNotMatch(weekDraft,/老大|圆子|提醒/);
  assert.equal(fs.existsSync(weekFile),false,'草稿不写文件');
  const monthDraft=await message(tools.dfy_context_digest,{scope:'month',anchor:'2031-05-15'});
  assert.match(monthDraft,/月摘要 2031-05 草稿/);
  assert.doesNotMatch(monthDraft,/全量记录|老大/);
  assert.equal(fs.existsSync(monthFile),false);
  const weekText='我这一周先叫阿岚，后来改称岚姐；小林说他下次带工具。';
  const saved=await message(tools.dfy_context_digest,{scope:'week',anchor:changed,text:weekText});
  assert.match(saved,/存好了 ✓ 周摘要 2031-W19/);
  assert.ok(fs.readFileSync(weekFile,'utf8').includes(weekText));
  const reread=await message(tools.dfy_context_digest,{scope:'week',anchor:changed});
  assert.match(reread,/已经写过/);
  assert.match(reread,new RegExp(weekText));
  const monthText='这个月我经历了称呼变化，小林仍在准备工具。';
  await message(tools.dfy_context_digest,{scope:'month',anchor:'2031-05-15',text:monthText});
  assert.ok(fs.readFileSync(monthFile,'utf8').includes(monthText));
  assert.ok(!fs.readFileSync(weekFile,'utf8').includes(monthText),'修订只影响目标周期');
  assert.equal(await message(tools.dfy_context_digest,{scope:'week',anchor:'2031-06-10'}),
    '这段时间（2031-06-09 ~ 2031-06-15）还没有每日摘要，先写那几天再来。');
  for(const [day,bytes] of Object.entries(dayBytes))
    assert.ok(fs.readFileSync(path.join(digestDir,...facade.window.get(day).file.split(/[\\/]/))).equals(bytes),
      '日摘要不应被周期修订改写');
});

test('C14 reread progress, force, old mounts, read-only and 6000-character clipping',async t=>{
  const {dataRoot,facade,tools}=mount(t);
  const day='2031-05-04';
  const archiveFile=dayFilePath(archiveLogDir(dataRoot),day);
  fs.mkdirSync(path.dirname(archiveFile),{recursive:true});
  const text='甲乙丙丁'.repeat(187)+'戊己'; // 750 字符
  assert.equal(text.length,750);
  fs.writeFileSync(archiveFile,text);
  const rawBefore=fs.readFileSync(archiveFile);
  // 从 500 开始不算读过；漏尾页也不算读完。
  await tools.dfy_context_raw.execute({day,offset:500,limit:500});
  assert.match(await message(tools.dfy_context_summarize,{day,text:'未读先写'}),
    /先读原声再压/);
  await tools.dfy_context_raw.execute({day,offset:0,limit:500});
  assert.match(await message(tools.dfy_context_summarize,{day,text:'漏尾页'}),
    /原文尚未读完/);
  assert.match(await message(tools.dfy_context_summarize,{day,text:'漏尾页',force:true}),
    /原文尚未读完/,'force 不越过原文进度');
  assert.equal(facade.window.get(day),null);
  // 原文改变后旧进度失效。
  await tools.dfy_context_raw.execute({day,offset:500,limit:500});
  fs.writeFileSync(archiveFile,text+'变');
  assert.match(await message(tools.dfy_context_summarize,{day,text:'改后强行写',force:true}),
    /先读原声再压/);
  assert.equal(facade.window.get(day),null);
  // 旧挂载的读取进度不能用于新挂载；只读模式看不到写工具。
  const readOnly=mount(t,{readOnly:true});
  assert.equal(readOnly.tools.dfy_context_summarize,undefined);
  assert.equal(readOnly.tools.dfy_context_digest,undefined);
  const fresh={};
  registerTools({tools:{register:spec=>{fresh[spec.name]=spec;}}},facade);
  assert.match(await message(fresh.dfy_context_summarize,{day,text:'旧进度不可复用',force:true}),
    /先读原声再压/);
  // 新挂载完整重读后提交 6001 字：保留前 6000 字符并给出截断提示与下一步。
  const read=await message(fresh.dfy_context_raw,{day,offset:0,limit:20000});
  assert.ok(read.includes(text+'变'));
  const long='甲'.repeat(6001);
  const saved=await message(fresh.dfy_context_summarize,{day,text:long});
  assert.match(saved,/^压好了 ✓ /);
  assert.match(saved,/摘要 6000 字/);
  assert.match(saved,/超过 6000 字符/);
  assert.match(saved,/下一天：|全部重摘完了/);
  const stored=facade.window.get(day);
  assert.equal(stored.text.trim(),long.slice(0,6000));
  assert.ok(fs.readFileSync(archiveFile).equals(Buffer.from(text+'变')),'成功提交不修改原文');
  assert.ok(rawBefore.length===Buffer.byteLength(text));
});

test('M10 C01 raw pages keep surrogate pairs and reject a split starting point without advancing',async t=>{
  const {dataRoot,tools}=mount(t);
  const day='2031-06-01';
  const archiveFile=dayFilePath(archiveLogDir(dataRoot),day);
  fs.mkdirSync(path.dirname(archiveFile),{recursive:true});
  const text='a'.repeat(499)+'🐋'+'末句';
  fs.writeFileSync(archiveFile,text);
  const first=await message(tools.dfy_context_raw,{day,offset:0,limit:500});
  assert.ok(first.includes('a'.repeat(499)));
  assert.doesNotMatch(first,/[\uD800-\uDFFF]/,'首页不能留孤立代理');
  assert.match(first,/offset=499 继续读/);
  const wrong=await message(tools.dfy_context_raw,{day,offset:500,limit:500});
  assert.match(wrong,/offset=499/);
  const second=await message(tools.dfy_context_raw,{day,offset:499,limit:500});
  assert.match(second,/🐋/);
  assert.match(second,/末句/);
  const joined=first.split('\n\n')[1].split('\n…还有')[0]+second.split('\n\n')[1];
  assert.equal(joined,text);
  const done=await message(tools.dfy_context_summarize,{day,text:'核对'});
  assert.match(done,/^压好了 ✓ /);
  assert.match(done,new RegExp(day));
});

test('M10 C02 clipping backs off a surrogate pair, version and gaps still reject saved summaries',async t=>{
  const {dataRoot,facade,tools}=mount(t);
  const day='2031-06-02';
  const archiveFile=dayFilePath(archiveLogDir(dataRoot),day);
  fs.mkdirSync(path.dirname(archiveFile),{recursive:true});
  const text='a'.repeat(5999)+'🐋';
  fs.writeFileSync(archiveFile,text);
  await tools.dfy_context_raw.execute({day,offset:0,limit:20000});
  const saved=await message(tools.dfy_context_summarize,{day,text});
  assert.match(saved,/摘要 5999 字/);
  assert.match(saved,/超过 6000 字符/);
  assert.equal(facade.window.get(day).text.trim(),'a'.repeat(5999));
  assert.doesNotMatch(facade.window.get(day).text,/[\uD800-\uDFFF]/);
  fs.writeFileSync(archiveFile,text+'改');
  assert.match(await message(tools.dfy_context_summarize,{day,text:'改版',force:true}),/先读原声再压/);
  // 跳页尝试不能把阅读进度补上去。
  const fresh={};
  registerTools({tools:{register:spec=>{fresh[spec.name]=spec;}}},facade);
  assert.match(await message(fresh.dfy_context_raw,{day,offset:500,limit:500}),/还没连续读到/);
  assert.match(await message(fresh.dfy_context_summarize,{day,text:'跳页',force:true}),/先读原声再压/);
});

test('M10 C03 get prefers the full window while weekly and monthly drafts only use summaries',async t=>{
  const {facade,tools}=mount(t);
  const day='2031-06-03';
  writeWindowFile(facade.window.dir,day,'full','FULL-MARKER 原始全量内容。',{by:'auto'});
  writeWindowFile(facade.window.dir,day,'summary','SUMMARY-MARKER 摘要素材内容。',{by:'agent'});
  const ctxFile=facade.window.dir;
  const before=fs.readdirSync(ctxFile,{recursive:true}).sort();
  const got=await message(tools.dfy_context_get,{day});
  assert.match(got,/FULL-MARKER/);
  assert.doesNotMatch(got,/SUMMARY-MARKER/);
  const week=await message(tools.dfy_context_digest,{scope:'week',anchor:day});
  assert.match(week,/SUMMARY-MARKER/);
  assert.doesNotMatch(week,/FULL-MARKER/);
  const month=await message(tools.dfy_context_digest,{scope:'month',anchor:day});
  assert.match(month,/SUMMARY-MARKER/);
  assert.doesNotMatch(month,/FULL-MARKER/);
  assert.deepEqual(fs.readdirSync(ctxFile,{recursive:true}).sort(),before,'草稿不应写任何文件');
});

test('M10 C04 weekly/monthly drafts list whole lines and report exact omitted counts',async t=>{
  const {facade,tools}=mount(t);
  const weekDays=['2031-06-02','2031-06-03','2031-06-04','2031-06-05','2031-06-06','2031-06-07','2031-06-08'];
  for(const [i,day] of weekDays.entries())
    writeWindowFile(facade.window.dir,day,'summary',`第${i+1}天标记，${'长'.repeat(48)}`,{by:'agent'});
  const week=await message(tools.dfy_context_digest,{scope:'week',anchor:'2031-06-04'});
  const shown=[...week.matchAll(/^- (\d{2}-\d{2})｜(.*)$/gm)];
  assert.ok(shown.length>0&&shown.length<weekDays.length,'周草稿应只放得下部分完整行');
  for(const m of shown) assert.match(m[2],/^第\d天标记/,'每条都是完整行');
  assert.match(week,new RegExp('还有 '+(weekDays.length-shown.length)+' 天没列'));
  const monthDays=Array.from({length:31},(_,i)=>`2031-07-${String(i+1).padStart(2,'0')}`);
  for(const [i,day] of monthDays.entries())
    writeWindowFile(facade.window.dir,day,'summary',`月${i+1}标记，${'长'.repeat(48)}`,{by:'agent'});
  const month=await message(tools.dfy_context_digest,{scope:'month',anchor:'2031-07-15'});
  const mShown=[...month.matchAll(/^- (\d{2}-\d{2})｜(.*)$/gm)];
  assert.ok(mShown.length>0&&mShown.length<monthDays.length);
  for(const m of mShown) assert.match(m[2],/^月\d+标记/);
  assert.match(month,new RegExp('还有 '+(monthDays.length-mShown.length)+' 天没列'));
  assert.doesNotMatch(month,/还有 -\d+/);
  const empty=await message(tools.dfy_context_digest,{scope:'month',anchor:'2031-08-15'});
  assert.equal(empty,'这段时间（2031-08-01 ~ 2031-08-31）还没有每日摘要，先写那几天再来。');
  const handwritten='== 手写月稿 ==\n保留原文';
  const monthFile=path.join(facade.window.dir,'month-2031-07.s.md');
  fs.writeFileSync(monthFile,handwritten);
  const reread=await message(tools.dfy_context_digest,{scope:'month',anchor:'2031-07-15'});
  assert.match(reread,/已经写过/);
  assert.match(reread,/手写月稿/);
  assert.equal(fs.readFileSync(monthFile,'utf8'),handwritten);
});
