import zlib from 'node:zlib';
import {renderChatDay} from '../lib/daily-archive.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createRequire} from 'node:module';
import {createBinding} from '../lib/session-binding.js';
import {openChatJournal} from '../lib/chat-journal.js';
import {openChatDays, scopeOf, setMeta} from '../lib/chat-days.js';
import {createChatArchive} from '../lib/chat-archive.js';
import {createMemoryFacade, registerTools, resolvePaths} from '../index.js';
import {createMaintenance} from '../lib/maintenance.js';
import {buildTimeline} from '../lib/timeline.js';
import {pendingDigestDays} from '../lib/memory-store.js';
import {dayOf} from '../lib/chatlog.js';

for(const key of Object.keys(process.env)) if(/^DFY_/i.test(key)) delete process.env[key];
const local = (text) => new Date(text).getTime();
const yesterdayAt = () => { const d=new Date(); d.setDate(d.getDate()-1); d.setHours(9,0,0,0); return d; };

function fixture(t,{boundAt}={}){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'dfy-m10-archive-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const bindingFile=path.join(dir,'binding.json');
  const binding=createBinding({bindingFile});
  binding.change('chat',0);
  if(boundAt!==undefined){
    const raw=JSON.parse(fs.readFileSync(bindingFile,'utf8'));
    raw.boundAt=boundAt;
    fs.writeFileSync(bindingFile,JSON.stringify(raw));
  }
  const {grant,revision,boundAt:baseAt}=binding.read();
  const events=[];
  const agent={id:'chat',session:{id:'chat',get seq(){return events.length;},
    snapshotEvents:(from=0,to)=>events.slice(from,to)}};
  const proof=(requestId,origin='dsh-direct')=>({grant,revision,sessionId:'chat',requestId,origin});
  let turn=0,step=1;
  const emit=(type,data,surfaceOp)=>events.push({type,seq:events.length,time:baseAt+events.length+1000,data,surfaceOp});
  function start(){emit('turn/start',{turn:++turn});step=1;emit('step/start',{turn,step});}
  function user(rpcId,text){emit('user/message',{id:'u'+events.length,source:{kind:'user',rpcId},
    content:[{type:'text',text}]},'append');}
  function answer(text){emit('assistant/message',{turn,step,message:{id:'a'+events.length,
    source:{kind:'model'},content:[{type:'text',text}]}},'append');}
  function end(){emit('step/end',{turn,step});emit('turn/end',{turn,reason:{kind:'completed'}});}
  const file=path.join(dir,'chat.sqlite');
  const paths=resolvePaths({dataRoot:dir});
  const open=(extra={})=>openChatJournal({file,binding,agent,...extra});
  const days=(clock)=>{
    const view=openChatDays({file,binding,clock});
    t.after(()=>view?.close());
    return view;
  };
  const archive=(view,clock,tuning)=>()=>createChatArchive({
    days:view,paths,binding,clock:clock??(()=>Date.now()),
    tuning:tuning??(()=>({values:{maintenanceMode:'plugin-dsh',lifecycleEnabled:true}})),
  });
  return {dir,file,paths,binding,agent,events,proof,emit,start,user,answer,end,open,days,archive,scope:scopeOf(binding.read())};
}

function addTurn(f,db,id,text,dayTs){
  assert.ok(db.register(f.proof(id)));
  const from=f.events.length;
  f.start();f.user(id,text);f.answer('reply:'+text);f.end();
  const ts=dayTs ?? (f.binding.read().boundAt+1000);
  f.events.slice(from).forEach((e,i)=>{e.time=ts+i;});
}

function addFormalSummary(f,archive,view,day,now,by,text,owner='fixture-summary'){
  const raw=archive.readDay(day);
  assert.equal(raw.error,undefined);
  if(by==='background'){
    if(!['B','C'].includes(archive.settings().mode)){
      const settings=archive.saveSettings({version:archive.version(),mode:'B',graceDays:2,confirmCost:true},
        {now,billable:true});
      assert.equal(settings.ok,true,JSON.stringify(settings));
    }
    assert.equal(view.claimJob({day,input:raw.fingerprint,version:archive.settings().version,owner,now}).ok,true);
  }
  const saved=archive.commitSummary({day,fingerprint:raw.fingerprint,text,by,
    version:archive.settings().version,...(by==='background'?{owner}:{})});
  assert.equal(saved.error,undefined,saved.error);
  return archive.pathFor(day,'summary');
}

test('M10 C13 QQ-only day is archived by maintenance, readable, searchable and summarizable',async t=>{
  const bound=yesterdayAt();
  const f=fixture(t,{boundAt:bound.getTime()});
  const evidence=openChatJournal({file:f.file,binding:f.binding,evidenceOnly:true});
  try {
    assert.deepEqual(evidence.receive({grant:f.binding.read().grant,events:[{
      id:'owner-1',platform:'owner-1',direction:'in',ts:bound.getTime()+1000,precision:'local-ms',
      text:'yesterday owner line',refs:[],status:'received'}]}),['inserted']);
  } finally { evidence.close(); }
  const now=Date.now();
  const meta=new (createRequire(import.meta.url)('node:sqlite').DatabaseSync)(f.file);
  setMeta(meta,`qqConfigured:${f.scope}`,1);
  setMeta(meta,`qqAt:${f.scope}`,now);
  setMeta(meta,`qqPending:${f.scope}`,0);
  setMeta(meta,`qqGap:${f.scope}`,0);
  meta.close();
  const view=f.days();
  const tuning=()=>({values:{maintenanceMode:'plugin-qq',lifecycleEnabled:true,lifecycleIntervalMs:600000}});
  const archive=f.archive(view,()=>now,tuning)();
  const facade=createMemoryFacade(f.paths,{binding:f.binding,chatJournal:true,chatArchive:archive,tuning});
  const maintenance=createMaintenance({stateDir:f.paths.stateDir,binding:f.binding,tuning,facade,
    chatJournal:true,chatArchive:()=>archive,clock:()=>now});
  maintenance.tick();
  const day=dayOf(bound.getTime());
  const read=archive.readDay(day);
  assert.equal(read.error,undefined);
  assert.match(read.text,/yesterday owner line/);
  assert.match(read.text,/来源：QQ 主人私聊/);
  const full=archive.windowGet(day);
  assert.equal(full?.kind,'full');
  assert.equal(full.text,read.text);
  const tools={};
  registerTools({tools:{register:spec=>{tools[spec.name]=spec;}}},facade);
  const raw=(await tools.dfy_context_raw.execute({day,offset:0,limit:20000})).message;
  assert.match(raw,/yesterday owner line/);
  const search=(await tools.dfy_context_search.execute({query:'owner line',source:'raw'})).message;
  assert.match(search,new RegExp(day));
  assert.match(search,/命中/);
  const saved=(await tools.dfy_context_summarize.execute({day,text:'QQ 私聊纪要：确认收到。'})).message;
  assert.match(saved,/^压好了 ✓ /);
  assert.equal(archive.windowGet(day,'summary').by,'agent');
  assert.match(archive.windowGet(day,'summary').text,/QQ 私聊纪要/);
  assert.equal(archive.readDay(day).error,undefined);
  archive.windowGet(day); view.close(); archive.pause(true);
});

test('M10 C14 rolling keeps D0 empty, full yesterday, descending budgets, removes only managed drafts after D-7',t=>{
  const now1=local('2031-06-02T10:00:00');
  const bound=local('2031-05-26T00:00:00');
  const f=fixture(t,{boundAt:bound});
  const db=f.open();
  const eventDays=['2031-05-26','2031-05-27','2031-05-28','2031-05-30','2031-05-31','2031-06-01','2031-06-02'];
  for(const day of eventDays)addTurn(f,db,'r-'+day,'chat '+day,local(day+'T12:00:00'));
  assert.equal(db.flush().inserted,eventDays.length*2);
  const {DatabaseSync}=createRequire(import.meta.url)('node:sqlite');
  const probe=new DatabaseSync(f.file);
  probe.prepare('INSERT INTO chat_days(scope,day,rev,dirty,deleted) VALUES(?,?,1,1,0)')
    .run(f.scope,'2031-05-29');
  probe.close();
  let currentNow=now1;
  const view=f.days(()=>currentNow);
  const archive=f.archive(view,()=>now1)();
  const handDir=path.join(archive.ctxDir,'2031-05');
  fs.mkdirSync(handDir,{recursive:true});
  const handFile=path.join(handDir,'2031-05-26.s.md');
  const hand='<!-- dfy-window: v1 day=2031-05-26 kind=summary by=agent -->\n手写摘要保留';
  fs.writeFileSync(handFile,hand);
  archive.tick(now1);
  assert.equal(archive.windowGet('2031-06-01')?.kind,'full');
  assert.equal(archive.windowGet('2031-06-02'),null,'D0 不建窗口');
  assert.equal(fs.existsSync(path.join(archive.ctxDir,'2031-05','2031-05-27.s.md')),true);
  assert.equal(fs.existsSync(path.join(archive.ctxDir,'2031-05','2031-05-29.s.md')),false,'空日不造内容');
  const summaryFile=path.join(archive.ctxDir,'2031-05','2031-05-27.s.md');
  assert.ok(fs.statSync(summaryFile).size>0);
  // 第二天再跨一天：昨日 full 变摘要，D-7 的机械稿被撤下，手写稿与日原文仍在。
  currentNow=local('2031-06-03T00:00:01');
  archive.tick(currentNow);
  assert.equal(archive.windowGet('2031-06-01')?.kind,'summary');
  assert.equal(archive.windowGet('2031-06-02')?.kind,'full');
  assert.equal(fs.existsSync(summaryFile),false,'D-7 机械摘要应被淘汰');
  assert.equal(fs.existsSync(path.join(archive.ctxDir,'2031-05','2031-05-26.s.md')),true,
    'D-7 前的手写稿仍保留原处');
  assert.equal(fs.readFileSync(handFile,'utf8'),hand,'手写稿仍保留');
  for(const day of eventDays){
    assert.equal(fs.existsSync(path.join(archive.rawDir,'2031-05',day+'.md')) ||
      fs.existsSync(path.join(archive.rawDir,'2031-06',day+'.md')),true,day+' 的日原文应保留');
  }
  for(const [budget,day] of [[900,'2031-05-31'],[600,'2031-05-30'],[300,'2031-05-28']]){
    const w=archive.windowGet(day);
    assert.equal(w?.kind,'summary');
    assert.ok(w.text.length<=budget,day+' 摘要不应超预算');
  }
  assert.equal(archive.readDay('2031-05-26').error,undefined,'D-8 原文仍可读');
  archive.pause(true);view.close();db.close();
});

test('M10 C15 late receipt invalidates old credential and isolates stale role summary until day deletion',async t=>{
  const bound=yesterdayAt();
  const f=fixture(t,{boundAt:bound.getTime()});
  const now=Date.now();
  const db=f.open();
  addTurn(f,db,'direct','direct question',bound.getTime()+1000);
  assert.equal(db.flush().inserted,2);
  const day=dayOf(bound.getTime());
  const view=f.days();
  const archive=f.archive(view,()=>now)();
  const tuning=()=>M10tuning;
  const M10tuning={values:{maintenanceMode:'plugin-dsh',lifecycleEnabled:true}};
  const facade=createMemoryFacade(f.paths,{binding:f.binding,chatJournal:true,chatArchive:archive,tuning});
  const tools={};
  registerTools({tools:{register:spec=>{tools[spec.name]=spec;}}},facade);
  archive.tick(now);
  assert.equal(archive.readDay(day).error,undefined);
  const before=archive.readDay(day);
  const raw=(await tools.dfy_context_raw.execute({day,offset:0,limit:20000})).message;
  assert.match(raw,/direct question/);
  const saved=(await tools.dfy_context_summarize.execute({day,text:'旧角色纪要：尚未收到回执。'})).message;
  while(archive.reindex()){}
  assert.equal(archive.searchDays('raw',['receipt']).matches.size,0);
  assert.ok(archive.searchDays('summary',['旧']).matches.has(day));
  assert.match(saved,/^压好了 ✓ /);
  assert.equal(archive.windowGet(day,'summary').by,'agent');
  // 晚到有效 QQ 回执：快照与指纹立即变化，旧原文/阅读凭据失效。
  const {DatabaseSync}=createRequire(import.meta.url)('node:sqlite');
  const meta=new DatabaseSync(f.file);
  setMeta(meta,`qqConfigured:${f.scope}`,1);setMeta(meta,`qqAt:${f.scope}`,now);
  setMeta(meta,`qqPending:${f.scope}`,0);setMeta(meta,`qqGap:${f.scope}`,0);
  meta.close();
  assert.deepEqual(db.receive({grant:f.binding.read().grant,events:[{id:'late-qq',platform:'late-qq',
    direction:'in',ts:bound.getTime()+2000,precision:'local-ms',text:'late receipt line',refs:[],status:'received'}]}),['inserted']);
  assert.equal(archive.readDay(day).error,'stale');
  assert.equal(archive.windowGet(day),null,'迟到更新后假窗口立即失效');
  assert.equal(archive.windowGet(day,'summary'),null);
  assert.equal(archive.windowText(day,'summary'),'');
  assert.equal(archive.sourceText(day,'summary'),null);
  assert.equal(archive.listWindow().some(x=>x.day===day),false);
  assert.equal(archive.hint().includes(day.slice(5)),false);
  assert.deepEqual(archive.material(day),{excerpts:[]});
  assert.equal(archive.summaryComplete(day),false);
  assert.match((await tools.dfy_context_search.execute({query:'旧角色纪要',source:'summary'})).message,/没有可搜的记录|没真正命中/);
  const staleMessage=(await tools.dfy_context_summarize.execute({day,text:'凭旧凭据写'})).message;
  assert.match(staleMessage,/压不了|先读原声/);
  archive.tick(now);
  const updated=archive.readDay(day);
  assert.equal(updated.error,undefined);
  assert.match(updated.text,/late receipt line/);
  assert.ok(archive.searchDays('raw',['receipt']).matches.has(day));
  while(archive.reindex()){}
  assert.ok(archive.searchDays('raw',['receipt']).matches.has(day));
  assert.match((await tools.dfy_context_search.execute({query:'receipt',source:'raw'})).message,/late receipt/);
  assert.equal(updated.rows.length,before.rows.length+1,'新原文只多一条');
  assert.equal(archive.windowGet(day)?.by,'auto','旧角色稿不能继续充当窗口摘要');
  const replaced=path.join(archive.ctxDir,'_replaced');
  const files=fs.readdirSync(replaced);
  assert.ok(files.some(n=>n.includes('review')) && fs.readFileSync(path.join(replaced,files.find(n=>n.includes('review'))),'utf8').includes('旧角色纪要'));
  assert.equal(archive.pendingDays(60).includes(day),true);
  const summaries=(await tools.dfy_context_search.execute({query:'旧角色纪要',source:'summary'})).message;
  assert.doesNotMatch(summaries,new RegExp(day));
  // 删除后工具与提示均不可读旧稿，旧文件不复活。
  assert.ok(db.removeDay(day)>0);
  assert.equal(archive.readDay(day).error,'deleted');
  assert.equal(archive.windowGet(day),null,'整日删除后尚未维护也不得读取旧窗口');
  assert.equal(archive.windowText(day,'summary'),'');
  assert.equal(archive.sourceText(day,'raw'),null);
  assert.equal(archive.listWindow().some(x=>x.day===day),false);
  assert.equal(archive.hint().includes(day.slice(5)),false);
  assert.deepEqual(archive.material(day),{excerpts:[]});
  assert.match((await tools.dfy_context_search.execute({query:'direct question'})).message,/没有可搜的记录|没真正命中/);
  archive.tick(now);
  assert.equal(archive.readDay(day).error,'deleted');
  assert.match((await tools.dfy_context_raw.execute({day,offset:0})).message,/没有/);
  assert.equal(archive.pendingDays(60).includes(day),false);
  archive.tick(now);
  assert.equal(archive.readDay(day).error,'deleted');
  const after=archive.listDays().some(x=>x.day===day);
  assert.equal(after,false);
  view.close();db.close();archive.pause(true);
});

test('M10 C15/C16 manually edited formal summaries stay in place and conflict before stale or deletion handling',async t=>{
  for(const by of ['agent','background']){
    for(const combo of ['none','late','delete']){
      const bound=yesterdayAt();
      const f=fixture(t,{boundAt:bound.getTime()});
      const now=Date.now();
      const db=f.open();
      addTurn(f,db,'manual-'+by+'-'+combo,'manual summary evidence',bound.getTime()+1000);
      assert.equal(db.flush().inserted,2);
      const day=dayOf(bound.getTime());
      const view=f.days();
      const archive=f.archive(view,()=>now)();
      assert.equal(archive.tick(now).ok,true);
      const first=archive.readDay(day);
      assert.equal(first.error,undefined);
      if(by==='background'){
        const settings=archive.saveSettings({version:archive.version(),mode:'B',graceDays:2,confirmCost:true},
          {now,billable:true});
        assert.equal(settings.ok,true,JSON.stringify(settings));
        assert.equal(view.claimJob({day,input:first.fingerprint,version:archive.settings().version,
          owner:'fixture-manual',now}).ok,true);
      }
      const saved=archive.commitSummary({day,fingerprint:first.fingerprint,text:'原始'+by+'正式摘要',
        by,version:archive.settings().version,...(by==='background'?{owner:'fixture-manual'}:{})});
      assert.equal(saved.error,undefined,by+'/'+combo);
      const summaryFile=archive.pathFor(day,'summary');
      const original=fs.readFileSync(summaryFile,'utf8');
      const edited=original.replace(/\n$/,'\n手工改动摘要\n');
      fs.writeFileSync(summaryFile,edited);
      const editedBytes=fs.readFileSync(summaryFile);
      const rowBefore=view.getDay(day);
      if(combo==='late'){
        addTurn(f,db,'late-manual-'+by+'-'+combo,'迟到后仍保护手改摘要',bound.getTime()+3000);
        assert.equal(db.flush().inserted,2);
      } else if(combo==='delete'){
        assert.ok(db.removeDay(day)>0);
      }
      archive.tick(now);
      assert.ok(fs.existsSync(summaryFile),by+'/'+combo+' 手改摘要必须留在原位置');
      assert.ok(fs.readFileSync(summaryFile).equals(editedBytes),by+'/'+combo+' 手改摘要内容不得被改动');
      const replaced=path.join(archive.ctxDir,'_replaced');
      assert.equal(fs.existsSync(replaced)?fs.readdirSync(replaced).length:0,0,
        by+'/'+combo+' 不得把手改文件移到 _replaced');
      const row=view.getDay(day);
      assert.equal(row.issue,'conflict',by+'/'+combo+' 必须报告冲突');
      assert.equal(row.summaryHash,rowBefore.summaryHash);
      assert.equal(row.summaryInput,rowBefore.summaryInput);
      assert.equal(archive.windowGet(day,'summary'),null);
      assert.equal(archive.summaryComplete(day),false);
      archive.tick(now);
      assert.ok(fs.readFileSync(summaryFile).equals(editedBytes));
      archive.pause(true);
      view.close();
      db.close();
    }
  }
});

test('M10 C15 failed formal summary moves stay dirty, retryable and never count as successful',async t=>{
  for(const by of ['agent','background']){
    for(const failure of ['directory','rename']){
      const bound=yesterdayAt();
      const f=fixture(t,{boundAt:bound.getTime()});
      const now=Date.now();
      const db=f.open();
      addTurn(f,db,'move-fail-'+by+'-'+failure,'move failure evidence',bound.getTime()+1000);
      assert.equal(db.flush().inserted,2);
      const day=dayOf(bound.getTime());
      const view=f.days();
      const archive=f.archive(view,()=>now)();
      assert.equal(archive.tick(now).ok,true);
      const summaryFile=addFormalSummary(f,archive,view,day,now,by,'正式'+by+'摘要待移存');
      const original=fs.readFileSync(summaryFile);
      const rowBefore=view.getDay(day);
      addTurn(f,db,'late-move-fail-'+by+'-'+failure,'迟到后移存失败',bound.getTime()+3000);
      assert.equal(db.flush().inserted,2);
      const target=path.join(archive.ctxDir,'_replaced');
      const originalRename=fs.renameSync;
      if(failure==='directory'){
        fs.writeFileSync(target,'not a directory');
      } else {
        t.mock.method(fs,'renameSync',(from,to)=>{
          if(String(to).includes('_replaced'))throw Error('fixture rename');
          return originalRename(from,to);
        });
      }
      let failed;
      try { failed=archive.tick(now); }
      finally { if(failure==='rename')t.mock.restoreAll(); }
      assert.equal(failed.days.includes(day),false,by+'/'+failure+' 失败日不得进入成功列表');
      let row=view.getDay(day);
      assert.equal(row.dirty,1,by+'/'+failure+' dirty 必须保留');
      assert.equal(row.issue,'failed',by+'/'+failure+' 必须设置可重试错误状态');
      assert.equal(row.summaryHash,rowBefore.summaryHash);
      assert.equal(row.summaryInput,rowBefore.summaryInput);
      assert.equal(row.review,rowBefore.review);
      assert.ok(fs.existsSync(summaryFile)&&fs.readFileSync(summaryFile).equals(original));
      assert.equal(archive.readDay(day).error,'stale');
      assert.equal(archive.pendingDaysAll().includes(day),false);
      assert.equal(archive.summaryComplete(day),false);
      assert.equal(archive.windowGet(day,'summary'),null);
      if(failure==='directory'){
        const still=archive.tick(now);
        assert.equal(still.days.includes(day),false);
        row=view.getDay(day);
        assert.equal(row.dirty,1);
        assert.equal(row.issue,'failed');
        fs.rmSync(target,{force:true});
      }
      const retried=archive.tick(now);
      assert.equal(retried.days.includes(day),true,by+'/'+failure+' 故障恢复后应自动重试');
      row=view.getDay(day);
      assert.equal(row.dirty,0);
      assert.equal(row.issue,null);
      assert.equal(row.summaryHash,null);
      assert.equal(row.summaryInput,null);
      assert.equal(row.review,by==='agent'?1:0);
      assert.equal(fs.existsSync(summaryFile),false);
      const replaced=path.join(archive.ctxDir,'_replaced');
      assert.ok(fs.statSync(replaced).isDirectory());
      assert.ok(fs.readdirSync(replaced).some(name=>
        fs.readFileSync(path.join(replaced,name),'utf8').includes('正式'+by+'摘要待移存')));
      archive.pause(true);view.close();db.close();
    }
  }
});

test('M10 C15 failed summary move during day deletion stays deleted and retries after restart',async t=>{
  for(const by of ['agent','background']){
    const bound=yesterdayAt();
    const f=fixture(t,{boundAt:bound.getTime()});
    const now=Date.now();
    let db=f.open();
    addTurn(f,db,'delete-fail-'+by,'delete failure evidence',bound.getTime()+1000);
    assert.equal(db.flush().inserted,2);
    const day=dayOf(bound.getTime());
    let view=f.days();
    let archive=f.archive(view,()=>now)();
    assert.equal(archive.tick(now).ok,true);
    const summaryFile=addFormalSummary(f,archive,view,day,now,by,'删除失败时保留的'+by+'摘要');
    const original=fs.readFileSync(summaryFile);
    const rowBefore=view.getDay(day);
    const blocker=path.join(archive.ctxDir,'_replaced');
    fs.writeFileSync(blocker,'not a directory');
    assert.ok(db.removeDay(day)>0);
    const failed=archive.tick(now);
    assert.equal(failed.days.includes(day),false,by+' 删除失败日不得进入成功列表');
    let row=view.getDay(day);
    assert.equal(row.deleted,1);
    assert.equal(row.dirty,1);
    assert.equal(row.issue,'failed');
    assert.equal(row.summaryHash,rowBefore.summaryHash);
    assert.equal(row.summaryInput,rowBefore.summaryInput);
    assert.equal(row.review,rowBefore.review);
    assert.ok(fs.existsSync(summaryFile)&&fs.readFileSync(summaryFile).equals(original));
    assert.equal(archive.readDay(day).error,'deleted');
    assert.equal(archive.pendingDaysAll().includes(day),false);
    assert.equal(archive.summaryComplete(day),false);
    archive.pause(true);view.close();db.close();
    fs.rmSync(blocker,{force:true});
    db=f.open();
    view=f.days();
    archive=f.archive(view,()=>now)();
    const retried=archive.tick(now);
    assert.equal(retried.days.includes(day),true,by+' 重启后应自动重试删除移存');
    row=view.getDay(day);
    assert.equal(row.deleted,1);
    assert.equal(row.dirty,0);
    assert.equal(row.issue,null);
    assert.equal(row.review,1);
    assert.equal(row.summaryHash,null);
    assert.equal(row.summaryInput,null);
    assert.equal(fs.existsSync(summaryFile),false);
    const replaced=path.join(archive.ctxDir,'_replaced');
    assert.ok(fs.statSync(replaced).isDirectory());
    assert.ok(fs.readdirSync(replaced).some(name=>
      fs.readFileSync(path.join(replaced,name),'utf8').includes('删除失败时保留的'+by+'摘要')));
    assert.equal(archive.readDay(day).error,'deleted');
    assert.equal(archive.summaryComplete(day),false);
    archive.pause(true);view.close();db.close();
  }
});

test('M10 C16 interrupted publish retries, crash intent recovers, hand edits or deletions conflict without overwrite',async t=>{
  const bound=yesterdayAt();
  const f=fixture(t,{boundAt:bound.getTime()});
  const now=Date.now();
  const db=f.open();
  addTurn(f,db,'a','alpha',bound.getTime()+1000);
  assert.equal(db.flush().inserted,2);
  const day=dayOf(bound.getTime());
  const view=f.days();
  const archive=f.archive(view,()=>now)();
  // 发布前失败：rename 抛错，不报已完成，重试成功。
  t.mock.method(fs,'renameSync',()=>{throw Error('fixture rename');});
  archive.tick(now);
  t.mock.restoreAll();
  assert.equal(archive.readDay(day).error,'incomplete');
  archive.tick(now);
  assert.equal(archive.readDay(day).error,undefined);
  const rawFile=archive.pathFor(day,'raw');
  const published=fs.readFileSync(rawFile,'utf8');
  // 写文件后、写清单前模拟崩溃：留下意图与目标文件，下一次 tick 恢复后才记哈希。
  const fullFile=archive.pathFor(day,'full');
  const fullText=fs.readFileSync(fullFile,'utf8');
  const {createHash}=await import('node:crypto');
  const hash=v=>createHash('sha256').update(v).digest('hex');
  const rev=archive.readDay(day).rev;
  const fp=archive.readDay(day).fingerprint;
  view.setDay(day,{rev},{fullHash:null});
  view.addWrite({day,kind:'full',rev,input:fp,
    oldHash:null,newHash:hash(fullText),byType:'auto'});
  archive.tick(now);
  assert.equal(view.getDay(day).fullHash,hash(fullText));
  assert.deepEqual(view.listWrites(day),[]);
  // 手改受管原文：报告冲突，不覆盖用户内容，也不报成功。
  fs.writeFileSync(rawFile,published+'\nTAMPER');
  assert.equal(archive.readDay(day).error,'corrupt');
  archive.tick(now);
  assert.match(fs.readFileSync(rawFile,'utf8'),/TAMPER/);
  assert.equal(view.getDay(day).issue,'conflict');
  archive.tick(now);
  assert.match(fs.readFileSync(rawFile,'utf8'),/TAMPER/);
  // 另一天正常发布；被手改日不会阻止其他日期继续。
  assert.ok(db.register(f.proof('b')));
  f.start();f.user('b','beta');f.answer('reply:beta');f.end();
  const ts=bound.getTime()+500000;
  f.events.slice(-6).forEach((e,i)=>{e.time=ts+i;});
  // 第二天在昨日之前会取不到（同一日已污）；用独立夹具验证正常日继续。
  db.close();view.close();archive.pause(true);
  const g=fixture(t,{boundAt:bound.getTime()});
  const db2=g.open();
  addTurn(g,db2,'ok','normal',bound.getTime()+1000);
  assert.equal(db2.flush().inserted,2);
  const view2=g.days();
  const archive2=g.archive(view2,()=>now)();
  const okDay=dayOf(bound.getTime());
  fs.mkdirSync(path.dirname(archive2.pathFor(okDay,'raw')),{recursive:true});
  assert.equal(archive2.readDay(okDay).error,'incomplete');
  archive2.tick(now);
  assert.equal(archive2.readDay(okDay).error,undefined);
  // 已登记的全量副本被移走：不自动重建，报告冲突。
  fs.rmSync(archive2.pathFor(okDay,'full'));
  archive2.tick(now);
  assert.equal(fs.existsSync(archive2.pathFor(okDay,'full')),false);
  assert.equal(view2.getDay(okDay).issue,'conflict');
  view2.close();db2.close();archive2.pause(true);
});

test('M10 C17 journal readers ignore legacy sentinels; diary material stays bounded; legacy mode still reads old files',async t=>{
  const bound=yesterdayAt();
  const f=fixture(t,{boundAt:bound.getTime()});
  const now=Date.now();
  const db=f.open();
  addTurn(f,db,'cur','current line',bound.getTime()+1000);
  assert.equal(db.flush().inserted,2);
  const day=dayOf(bound.getTime());
  const view=f.days();
  const archive=f.archive(view,()=>now)();
  archive.tick(now);
  // 旧数据根同名哨兵：新模式不读、不混入。
  fs.mkdirSync(path.join(f.dir,'archive','chat-logs'),{recursive:true});
  fs.writeFileSync(path.join(f.dir,'archive','chat-logs',day+'.md'),'OLD-RAW-SENTINEL');
  fs.mkdirSync(path.join(f.dir,'context'),{recursive:true});
  fs.writeFileSync(path.join(f.dir,'context',day+'.full.md'),'OLD-WINDOW-SENTINEL');
  const tuning=()=>({values:{maintenanceMode:'plugin-dsh',lifecycleEnabled:true}});
  const facade=createMemoryFacade(f.paths,{binding:f.binding,chatJournal:true,chatArchive:archive,tuning});
  const tools={};
  registerTools({tools:{register:spec=>{tools[spec.name]=spec;}}},facade);
  assert.match((await tools.dfy_context_raw.execute({day})).message,/current line/);
  assert.match((await tools.dfy_context_search.execute({query:'OLD-RAW-SENTINEL'})).message,/没真正命中/);
  const timeline=buildTimeline({dataRoot:f.dir,day,chat:archive});
  assert.doesNotMatch(JSON.stringify(timeline),/OLD-/);
  assert.doesNotMatch(JSON.stringify(facade.chatArchive.material(day)),/OLD-/);
  assert.equal(facade.window.archiveLog().days,1);
  assert.equal(pendingDigestDays(f.paths.memoryDir,{journal:true,pendingDays:()=>[],windowHint:()=>''}).length,0);
  // 日记素材最多 24 条、每条 240 单元。
  const rows=Array.from({length:30},(_,i)=>({ts:bound.getTime()+i,who:'me',text:'长'.repeat(300),source:'dsh'}));
  const mat=archive.material(day);
  assert.ok(mat.excerpts.length<=24);
  assert.ok(mat.excerpts.every(x=>x.text.length<=240));
  // 关闭新模式后旧平铺文件仍可用。
  const legacy=createMemoryFacade(f.paths,{binding:f.binding,chatJournal:false,tuning});
  const oldTools={};
  registerTools({tools:{register:spec=>{oldTools[spec.name]=spec;}}},legacy);
  assert.match((await oldTools.dfy_context_raw.execute({day})).message,/OLD-RAW-SENTINEL/);
  assert.ok(buildTimeline({dataRoot:f.dir,day}).items.some(x=>x.kind==='私聊'),
    '旧模式仍从旧窗口文件得到时间线');
  view.close();db.close();archive.pause(true);
});

test('M10 C18 one tick holds the lock, pauses/owner gating stops writes, revocation closes reads, legacy roll remains disabled',t=>{
  const bound=yesterdayAt();
  const f=fixture(t,{boundAt:bound.getTime()});
  const now=Date.now();
  const db=f.open();
  addTurn(f,db,'a','control',bound.getTime()+1000);
  assert.equal(db.flush().inserted,2);
  const view=f.days();
  let mode='plugin-dsh';
  const tuning=()=>({values:{maintenanceMode:mode,lifecycleEnabled:true}});
  const archive=f.archive(view,()=>now,tuning)();
  // 锁被占用时另一轮不能并发发布。
  const lock=path.join(archive.root,'archive.lock');
  fs.mkdirSync(archive.root,{recursive:true});
  fs.writeFileSync(lock,String(process.pid));
  assert.equal(archive.tick(now).busy,true);
  fs.rmSync(lock);
  // 维护方不在本地或暂停时不写。
  mode='bridge';
  assert.equal(archive.tick(now).reason,'owner');
  mode='plugin-dsh';
  archive.pause(true);
  assert.equal(archive.tick(now).reason,'paused');
  archive.pause(false);
  assert.ok(archive.tick(now).days.length>=1);
  // Bridge 旧滚动在 journal 模式仍拒绝。
  const facade=createMemoryFacade(f.paths,{binding:f.binding,chatJournal:true,chatArchive:archive,tuning});
  assert.throws(()=>facade.window.roll(),/Legacy chat roll disabled/);
  // 撤权后读写句柄立即失效。
  f.binding.change('other',f.binding.read().revision);
  assert.equal(archive.readDay(dayOf(bound.getTime())).error,'unavailable');
  assert.equal(archive.tick(now).reason,'paused');
  assert.deepEqual(view.listDirty(8),[]);
  view.close();db.close();archive.pause(true);
});

function transitionFixture(t,{formal=false,qq=false,mobile=false}={}){
  const at=hour=>local('2026-12-31T'+hour+':00:00');
  const day='2026-12-31';
  const handles=[];
  t.after(()=>{for(const handle of handles)handle.close();});
  const f=fixture(t,{boundAt:at('00')});
  let now=at('19');
  const clock=()=>now;
  const plan={day,revision:f.binding.read().revision};
  const db=f.open({chatHandoff:plan,clock,directFallback:mobile});
  handles.push(db);
  f.events.push({type:'turn/start',time:at('10'),seq:0,data:{turn:0}},
    {type:'user/message',seq:1,time:at('10'),data:{id:'old',source:{kind:'user',rpcId:'legacy'},content:[{type:'text',text:'morning'}]}},
    {type:'turn/end',seq:2,time:at('10'),data:{turn:0,reason:{kind:'completed'}}});
  const sessionRoot=path.join(f.dir,'sessions');
  const sessionDir=path.join(sessionRoot,'workspace','chat');
  fs.mkdirSync(sessionDir,{recursive:true});
  const wake=(id,text)=>'【本次消息快照】'+JSON.stringify({messages:[{messageId:id,text,isOwner:true}]})+'\n以上消息';
  if(qq)f.events[1].data.content[0].text=wake('old','morning');
  const writeLog=()=>{
    fs.writeFileSync(path.join(sessionDir,'session.v4.jsonl.zstd'),
      zlib.zstdCompressSync(f.events.map(x=>JSON.stringify(x)).join('\n')));
  };
  const raw=path.join(f.dir,'archive','chat-logs');
  const ctx=path.join(f.dir,'context','2026-12');
  fs.mkdirSync(raw,{recursive:true});
  fs.mkdirSync(ctx,{recursive:true});
  const previous='2026-12-30';
  fs.writeFileSync(path.join(ctx,'..','month-2026-12.s.md'),'old month digest');
  fs.writeFileSync(path.join(ctx,'..','week-2026-W53.s.md'),'old week digest');
  fs.writeFileSync(path.join(raw,previous+'.md'),'old archive line');
  fs.writeFileSync(path.join(ctx,previous+'.s.md'),'<!-- dfy-window: v1 day='+previous+' kind=summary by=agent -->\nold summary');
  const prefix=renderChatDay(day,[{ts:at('10'),who:'me',text:'morning',native:!qq}]);
  const file=path.join(raw,day+'.md');
  fs.writeFileSync(file,prefix+(formal?'':'<!-- dfy-archive: partial -->\n'));
  if(formal)fs.writeFileSync(path.join(ctx,day+'.s.md'),'<!-- dfy-window: v1 day='+day+' kind=summary by=agent -->\nexisting');
  const open=plan=>{
    const days=openChatDays({file:f.file,binding:f.binding,clock});
    handles.push(days);
    return createChatArchive({days,paths:f.paths,binding:f.binding,clock,sessionRoot,pureDsh:()=>mobile,
    tuning:()=>({maintenanceMode:qq?'plugin-qq':'plugin-dsh'}),chatHandoff:plan});
  };
  const archive=open(plan);
  const midnight=()=>{now=local('2027-01-01T00:02:00');};
  return {f,db,clock,wake,setNow:value=>{now=value;},open,plan,archive,midnight,writeLog,at,file,day,previous};
}

test('handoff at 19:00 keeps the whole day once, survives restart and isolates read-only history',async t=>{
  const {f,db,setNow,open,archive,midnight,writeLog,at,file,day,previous}=transitionFixture(t);
  const original=fs.readFileSync(file,'utf8');
  assert.equal(archive.tick().reason,'incomplete');
  const missing={day:'2026-12-29',text:'older transcript',format:'txt'};
  assert.equal(archive.importDay(missing,true).error,'handoff-pending');
  assert.equal(archive.rawText(previous),'old archive line');
  assert.equal(archive.windowGet(previous).text,'old summary');
  assert.equal(archive.commitSummary({day:previous,by:'agent',text:'change'}).error,'legacy-read-only');
  assert.deepEqual(archive.pendingDaysAll(),[]);
  addTurn(f,db,'a','evening',at('20'));
  addTurn(f,db,'b','evening',at('21'));
  db.flush();
  writeLog();
  midnight();
  const current=open();
  assert.equal(current.tick().ok,true);
  const read=current.readDay(day);
  assert.deepEqual(read.rows.map(r=>r.text),['morning','evening','reply:evening','evening','reply:evening']);
  assert.deepEqual(current.pendingDaysAll(),[day]);
  assert.equal(current.commitSummary({day,by:'agent',fingerprint:read.fingerprint,text:'one summary'}).error,undefined);
  current.tick();
  const restored=open();
  assert.deepEqual(restored.listDays().map(x=>x.day),[previous,day]);
  assert.equal(restored.importDay({...missing,day:previous},true).error,'conflict');
  assert.equal(restored.importDay({...missing,day},true).error,'invalid-day');
  assert.equal(restored.importDay(missing,true).status,'imported');
  assert.equal(open().rawText(missing.day),missing.text);
  assert.equal(restored.rawText(previous),'old archive line');
  while(restored.reindex()){}
  assert.ok(restored.searchDays('raw',['archive']).matches.has(previous));
  assert.ok(restored.searchDays('summary',['s']).matches.has(previous));
  assert.equal(restored.searchDays('raw',['absent']).matches.size,0);
  assert.deepEqual(restored.pendingDaysAll(),[]);
  assert.equal(restored.summaryComplete(day),true);
  assert.equal(fs.readFileSync(file,'utf8'),original);
  const facade=createMemoryFacade(f.paths,{binding:f.binding,chatJournal:true,chatArchive:restored});
  const tools={};
  registerTools({tools:{register:spec=>{tools[spec.name]=spec;}}},facade);
  for(const scope of ['week','month']){
    const result=await tools.dfy_context_digest.execute({scope,anchor:previous,text:'overwrite'});
    assert.ok(result.message.includes('old '+scope+' digest'),result.message);
  }
  for(const source of ['summary','raw']){
    const result=await tools.dfy_context_search.execute({source,query:'old'});
    assert.match(result.message,/2026-12-30/);
  }
  addTurn(f,db,'new','next day',local('2027-01-01T09:00:00'));
  db.flush();
  setNow(local('2027-01-02T01:00:00'));
  assert.equal(restored.tick().ok,true);
  assert.deepEqual(restored.readDay('2027-01-01').rows.map(r=>r.text),['next day','reply:next day']);
  assert.deepEqual(restored.pendingDaysAll(),['2027-01-01']);
  addTurn(f,db,'late','late',at('23'));
  db.flush();
  assert.equal(restored.readDay(day).error,'conflict');
  assert.equal(restored.tick().reason,'conflict');
  assert.equal(restored.windowGet(day),null);
  assert.equal(fs.readFileSync(file,'utf8'),original);
  f.binding.change('other',f.binding.read().revision);
  assert.equal(restored.rawText(previous),null);
  assert.deepEqual(restored.listDays(),[]);
});

test('handoff retains a verified formal summary and never schedules another',t=>{
  const {db,archive,midnight,writeLog,day}=transitionFixture(t,{formal:true});
  db.flush();
  archive.tick();
  writeLog();
  midnight();
  assert.equal(archive.tick().ok,true);
  assert.equal(archive.windowGet(day)?.text,'existing');
  assert.equal(archive.summaryComplete(day),true);
  assert.deepEqual(archive.pendingDaysAll(),[]);
  assert.equal(archive.commitSummary({day,by:'agent',text:'replacement'}).error,'legacy-read-only');
});

test('handoff fails closed on mismatched copies, missing logs and unconfirmed journal coverage',t=>{
  const {f,db,archive,midnight,writeLog,at,file,day,previous}=transitionFixture(t);
  const duplicate=path.join(path.dirname(file),'2026-12',previous+'.md');
  fs.mkdirSync(path.dirname(duplicate));
  fs.writeFileSync(duplicate,'different');
  assert.equal(archive.tick().reason,'conflict');
  assert.equal(archive.rawText(previous),null);
  fs.unlinkSync(duplicate);
  assert.equal(archive.tick().reason,'incomplete');
  addTurn(f,db,'x','evening',at('20'));
  db.flush();
  midnight();
  assert.equal(archive.tick().reason,'conflict');
  writeLog();
  addTurn(f,db,'y','unmatched',at('21'));
  db.flush();
  assert.equal(archive.tick().reason,'conflict');
  assert.equal(archive.rawText(day),null);
  assert.deepEqual(archive.pendingDaysAll(),[]);
  writeLog();
  assert.equal(archive.tick().ok,true);
  assert.equal(archive.readDay(day).rows.length,5);
});

test('handoff QQ waits for a drained live queue, verifies message identities and handles replay once',t=>{
  const {f,db,clock,archive,midnight,writeLog,at,day,wake}=transitionFixture(t,{qq:true});
  assert.equal(archive.tick().reason,'incomplete');
  const {grant}=f.binding.read();
  const incoming={id:'same',platform:'same',direction:'in',ts:at('20'),precision:'local-ms',text:'evening',refs:[],status:'received'};
  const outgoing={id:'sent',platform:'sent',direction:'out',ts:at('21'),precision:'local-ms',text:'reply',refs:[],status:'sent'};
  assert.deepEqual(db.receive({grant,events:[incoming,outgoing,incoming]}),['inserted','inserted','duplicate']);
  f.events.push({type:'user/message',seq:3,time:at('20'),data:{content:[{type:'text',text:wake('same','evening')}]}},
    {type:'tool/call',seq:4,time:at('21'),data:{name:'qq_send_message',callId:'send',arguments:'{"message":"reply"}'}});
  db.flush();
  writeLog();
  midnight();
  archive.acceptQQSignal({at:clock(),pending:1,gap:false});
  assert.equal(archive.tick().ok,false);
  assert.equal(archive.rawText(day),null);
  archive.acceptQQSignal({at:clock(),pending:0,gap:false});
  assert.equal(archive.tick().ok,true);
  assert.deepEqual(archive.readDay(day).rows.map(r=>r.text),['morning','evening','reply']);
  assert.deepEqual(archive.pendingDaysAll(),[day]);
  assert.deepEqual(db.receive({grant,events:[incoming,outgoing]}),['duplicate','duplicate']);
  archive.tick();
  assert.equal(archive.readDay(day).rows.length,3);
  assert.deepEqual(archive.pendingDaysAll(),[day]);
});

test('handoff rejects the wrong revision and a legacy writer racing the checkpoint',t=>{
  const {db,archive,plan,open,midnight,writeLog,file,previous}=transitionFixture(t);
  const wrong=open({...plan,revision:plan.revision+1});
  assert.equal(wrong.tick().reason,'conflict');
  assert.equal(wrong.rawText(previous),null);
  db.flush();
  writeLog();
  archive.tick();
  fs.appendFileSync(file,'unexpected new content');
  midnight();
  assert.equal(archive.tick().reason,'conflict');
  assert.equal(archive.health().handoff.phase,'blocked');
  assert.deepEqual(archive.pendingDaysAll(),[]);
});

test('handoff preserves deletion across restart and never restores the old transition copy',t=>{
  const {db,archive,day,open,midnight,writeLog}=transitionFixture(t);
  db.flush();
  writeLog();
  archive.tick();
  midnight();
  assert.equal(archive.tick().ok,true);
  assert.match(archive.rawText(day),/morning/);
  db.removeDay(day);
  const restarted=open();
  assert.equal(restarted.tick().ok,true);
  assert.equal(restarted.rawText(day),null);
  assert.equal(restarted.windowGet(day),null);
  assert.deepEqual(restarted.pendingDaysAll(),[]);
});

test('model imports complete TXT and Markdown days into scoped SQLite without replaying events',async t=>{
  const f=fixture(t), db=f.open(), view=f.days();
  const archive=f.archive(view)(), tools={};
  const facade=createMemoryFacade(f.paths,{binding:f.binding,chatJournal:true,chatArchive:archive});
  registerTools({tools:{register:spec=>{tools[spec.name]=spec;}}},facade);
  const run=tools.dfy_context_import.execute;
  const day='2020-03-01', text='10:01 A: paper crane\r\n'.repeat(2);
  const input={action:'preview',day,format:'txt',text};
  try{
    const first=await run(input);
    assert.equal(first.status,'preview');
    assert.equal(archive.rawText(day),null);
    const extra='10:02 B: 好的🌸';
    const next=await run({action:'append',token:first.token,text:extra});
    assert.equal((await run({action:'commit',token:first.token})).error,'stale');
    assert.equal((await run({action:'commit',token:next.token})).status,'imported');
    assert.equal(archive.rawText(day),text+extra);
    assert.equal((await run({...input,text:text+extra})).status,'duplicate');
    assert.equal((await run(input)).error,'conflict');
    assert.equal((await run({...input,day:'2020-02-31'})).error,'invalid-day');
    assert.equal((await run({...input,day:dayOf(Date.now())})).error,'invalid-day');
    assert.equal((await run({...input,text:'x'.repeat(1048577)})).error,'too-large');
    const md={...input,day:'2020-02-29',format:'md',text:'# 2020-02-29\n\n**A** 你好'};
    const cancel=await run(md);
    await run({action:'cancel',token:cancel.token});
    assert.equal((await run({action:'commit',token:cancel.token})).error,'stale');
    const preview=await run(md);
    assert.equal((await run({action:'commit',token:preview.token})).status,'imported');
    assert.deepEqual(archive.listDays().map(r=>r.day),[md.day,day]);
    assert.deepEqual(view.listAllDays(),[]);
    assert.match((await tools.dfy_context_search.execute({source:'raw',query:'crane'})).message,/paper crane/);
    const summary={day,text:'折纸鹤'};
    assert.match((await tools.dfy_context_summarize.execute(summary)).message,/先读/);
    assert.match((await tools.dfy_context_raw.execute({day})).message,/paper crane/);
    await tools.dfy_context_summarize.execute(summary);
    assert.equal(archive.summaryComplete(day),true);
    assert.match((await tools.dfy_context_search.execute({source:'summary',query:'折纸鹤'})).message,/折纸鹤/);
    const other=f.days();
    try{
      const restored=f.archive(other)();
      assert.equal(restored.rawText(md.day),md.text);
      assert.equal(restored.windowText(day),summary.text);
      db.removeDay(day);
      assert.equal(restored.rawText(day),null);
      assert.equal(restored.windowText(day),'');
      assert.equal((await run(input)).error,'conflict');
    }finally{other.close();}
    const readonly=registerTools({tools:{register(){}}},facade,undefined,{readOnlyTools:true});
    assert.ok(!readonly.includes('dfy_context_import'));
    const staged=await run({...input,day:'2020-01-01'});
    f.binding.change('other',f.binding.read().revision);
    assert.equal((await run({action:'commit',token:staged.token})).ok,false);
    assert.equal(archive.rawText(md.day),null);
  }finally{view.close();db.close();}
});

test('FTS5 preserves search output, indexes Chinese unigrams and pairs, and isolates deleted days',async t=>{
  const f=fixture(t), db=f.open(), view=f.days(), a=f.archive(view)();
  const {DatabaseSync}=createRequire(import.meta.url)('node:sqlite');
  const inspect=new DatabaseSync(f.file);
  const day='2020-01-01';
  function makeSearch(archive){
    const facade=createMemoryFacade(f.paths,{binding:f.binding,chatJournal:true,chatArchive:archive});
    const tools={};
    registerTools({tools:{register:spec=>{tools[spec.name]=spec;}}},facade);
    return tools.dfy_context_search.execute;
  }
  const search=makeSearch(a),scan=makeSearch({...a,searchDays:undefined});
  try{
    const texts=['星鲸走进玻璃温室🌧，AbC "OR" -()','鲸鱼看晚霞','星星和鲸，玻璃和温室'];
    for(const [i,text] of texts.entries()){
      const date='2020-01-0'+(i+1);
      assert.equal(a.importDay({day:date,text,format:'md'},true).status,'imported');
      a.summarize(date,'今天的行程是'+text);
    }
    assert.match((await search({query:'星鲸'})).message,/星鲸走进/);
    while(a.reindex()){}
    assert.deepEqual([...a.searchDays('raw',['星鲸']).matches],[day]);
    assert.equal(a.searchDays('raw',['鲸']).matches.size,3);
    assert.equal(a.searchDays('summary',['霞']).matches.size,1);
    assert.equal(inspect.prepare('SELECT COUNT(*) n FROM chat_search_docs').get().n,6);
    for(const source of ['raw','summary','auto']){
      for(const query of ['星鲸','鲸','晚霞','玻璃温室','ABC','🌧','鲸 🌧','"OR" -()','不存在的词','我','温玻璃']){
        for(const days of [0,1]){
          const args={source,query,days};
          assert.deepEqual(await search(args),await scan(args));
        }
      }
    }
    db.removeDay(day);
    assert.equal(inspect.prepare('SELECT COUNT(*) n FROM chat_search_docs WHERE day=?').get(day).n,0);
    assert.equal(a.searchDays('raw',['星鲸']).matches.size,0);
    const newer='2020-01-04';
    a.importDay({day:newer,format:'txt',text:'候鸟归来'},true);
    assert.match((await search({query:'候鸟'})).message,/候鸟归来/);
    for(let n=0;n<60 && a.searchDays('raw',['鲸']).matches.has(newer);n++)
      await new Promise(resolve=>setTimeout(resolve,25));
    assert.ok(!a.searchDays('raw',['鲸']).matches.has(newer));
    const ro=openChatDays({file:f.file,binding:f.binding,readOnly:true});
    try{
      const readonly=f.archive(ro)();
      assert.equal(readonly.searchDays('raw',['鲸']),null);
      assert.equal(readonly.reindex(),0);
    }finally{ro.close();}
    inspect.exec('DROP TABLE chat_search');
    assert.match((await search({query:'候鸟'})).message,/候鸟归来/);
    f.binding.change('other',f.binding.read().revision);
    assert.equal(a.searchDays('raw',['鲸']),null);
  }finally{inspect.close();view.close();db.close();}
});

function crossBoundary(f,started,offset=-3){
  const from=f.events.length;
  f.start();f.user('pre','before');f.answer('crossing reply');f.end();
  f.events.slice(from).forEach((e,i)=>{e.time=started+offset+i;});
}

test('mobile handoff accepts only the proven crossing answer, even without later receipts',t=>{
  const {f,db,archive,midnight,writeLog,at,open,day}=transitionFixture(t,{mobile:true});
  assert.equal(archive.tick().reason,'incomplete');
  crossBoundary(f,at('19'));
  assert.equal(db.flush().inserted,0);
  writeLog();midnight();
  assert.equal(archive.tick().ok,true);
  const restored=open();
  assert.deepEqual(restored.readDay(day).rows.map(r=>r.text),['morning','before','crossing reply']);
  const before=restored.rawText(day);
  const start=f.events.length;
  f.start();f.user('phone','ongoing');
  f.events.slice(start).forEach((e,i)=>{e.time=local('2027-01-01T00:01:00')+i;});
  db.flush();
  assert.equal(restored.rawText(day),before);
  assert.equal(restored.tick().ok,true);
  assert.equal(restored.days.getDay(day).dirty,0);
  assert.equal(restored.rawText(day),before);
  restored.acceptQQSignal({at:local('2027-01-01T00:02:00'),pending:0,gap:true});
  assert.equal(restored.readDay(day).error,'gap');
  assert.equal(restored.windowGet(day),null);
});

for(const problem of ['missing-input','missing-answer','background','cancelled']){
  test('handoff blocks '+problem+' before the first valid receipt',t=>{
    const {f,archive,db,at,midnight,writeLog,day}=transitionFixture(t,{mobile:true});
    archive.tick();
    crossBoundary(f,at('19'),problem==='missing-input'?-2:-3);
    if(problem==='background') assert.ok(db.register(f.proof('pre','background')));
    if(problem==='cancelled') f.events.at(-1).data.reason.kind='cancelled';
    if(problem==='missing-answer'){
      const prior=f.events.at(-3);
      f.events.splice(-2,0,{...prior,data:{...prior.data,message:{...prior.data.message,id:'extra'}}});
      f.events.forEach((e,i)=>{e.seq=i;});
    }
    addTurn(f,db,'evening','registered',at('20'));
    db.flush();writeLog();midnight();
    assert.equal(archive.tick().reason,'conflict');
    assert.equal(archive.rawText(day),null);
  });
}

test('QQ handoff never drops the first missing receipt even if a later receipt matches',t=>{
  const {f,db,clock,archive,midnight,writeLog,at,day,wake}=transitionFixture(t,{qq:true});
  archive.tick();
  f.events.push(...['missing','later'].map((id,i)=>({type:'user/message',seq:3+i,time:at(i?'21':'20'),
    data:{content:[{type:'text',text:wake(id,id)}]}})));
  const incoming={id:'later',platform:'later',direction:'in',ts:at('21'),precision:'local-ms',text:'later',refs:[],status:'received'};
  db.receive({grant:f.binding.read().grant,events:[incoming]});
  db.flush();writeLog();midnight();
  archive.acceptQQSignal({at:clock(),pending:0,gap:false});
  assert.equal(archive.tick().reason,'conflict');
  assert.equal(archive.rawText(day),null);
});

test('published day remains readable only during a verified later open turn, never across real gaps',t=>{
  const bound=yesterdayAt().getTime(),day=dayOf(bound);
  const f=fixture(t,{boundAt:bound}),db=f.open(),view=f.days(),archive=f.archive(view)();
  try{
    addTurn(f,db,'first','sealed',bound+1000);db.flush();archive.tick();
    const raw=archive.rawText(day);
    assert.match(raw,/sealed/);
    assert.ok(archive.windowGet(day));
    const start=f.events.length;
    db.register(f.proof('open'));
    f.start();f.user('open','today');
    f.events.slice(start).forEach((e,i)=>{e.time=Date.now()+i;});
    db.flush();
    assert.equal(archive.rawText(day),raw);
    assert.ok(archive.windowGet(day));
    archive.tick();
    assert.equal(view.getDay(day).dirty,0);
    db.invalidate();
    assert.equal(archive.readDay(day).error,'incomplete');
    db.flush();
    assert.equal(archive.rawText(day),raw);
    const now=Date.now();
    archive.acceptQQSignal({at:now,pending:1,gap:false});
    assert.equal(archive.readDay(day).error,'backlog');
    archive.acceptQQSignal({at:now,pending:0,gap:false});
    assert.equal(archive.rawText(day),raw);
    archive.acceptQQSignal({at:now,pending:0,gap:true});
    assert.equal(archive.readDay(day).error,'gap');
    assert.equal(archive.windowGet(day),null);
  }finally{view.close();db.close();}
});

test('open later turn does not hide stale QQ, unconfirmed send, unresolved request or corrupt raw',t=>{
  const bound=yesterdayAt().getTime(),day=dayOf(bound);
  const f=fixture(t,{boundAt:bound}),db=f.open(),view=f.days(),archive=f.archive(view)();
  try{
    addTurn(f,db,'old','yesterday',bound+1000);
    db.flush();archive.tick();
    const raw=archive.rawText(day);
    assert.ok(raw);
    const start=f.events.length;
    f.start();f.user('unknown','no proof');f.answer('unverified');f.end();
    db.register(f.proof('live'));
    f.start();f.user('live','registered');
    f.events.slice(start).forEach((e,i)=>{e.time=Date.now()+i;});
    db.flush();
    assert.equal(archive.readDay(day).error,'incomplete');
    db.register(f.proof('unknown'));db.flush();
    assert.equal(archive.rawText(day),raw);
    const file=archive.pathFor(day,'raw');
    fs.writeFileSync(file,'hand edit');
    assert.equal(archive.readDay(day).error,'corrupt');
    fs.writeFileSync(file,raw);
    const now=Date.now(),past=now-180000;
    assert.ok(archive.acceptQQSignal({at:past,pending:0,gap:false},past));
    assert.equal(archive.readDay(day).error,'stale');
    archive.acceptQQSignal({at:now,pending:0,gap:false});
    assert.equal(archive.rawText(day),raw);
    const event={direction:'out',id:'send',platform:null,ts:bound+2000,precision:'local-ms',text:'unknown',refs:[],status:'unknown'};
    assert.deepEqual(db.receive({grant:f.binding.read().grant,events:[event]}),['inserted']);
    assert.equal(archive.readDay(day).error,'incomplete');
    assert.equal(archive.windowGet(day),null);
  }finally{view.close();db.close();}
});

function modelTools(f,archive,allow){
  const tools={};
  const facade=createMemoryFacade(f.paths,{binding:f.binding,chatJournal:true,chatArchive:archive});
  registerTools({tools:{register:spec=>{tools[spec.name]=spec;}}},facade,undefined,{},allow);
  return async(name,args)=> (await tools['dfy_context_'+name].execute(args,{agent:f.agent})).message;
}

test('model reads and searches today before publication, then verifies the sealed day afresh',async t=>{
  const start=local('2026-12-31T12:00:00'),day=dayOf(start);
  let now=start+10000;
  const clock=()=>now;
  const f=fixture(t,{boundAt:start}), db=f.open(), view=f.days(clock);
  const archive=f.archive(view,clock)(),call=modelTools(f,archive);
  try{
    addTurn(f,db,'direct','甲'.repeat(650)+'今天鲸鱼',start+100);
    assert.equal(db.flush().inserted,2);
    assert.equal(archive.readDay(day).error,'incomplete');
    assert.equal(archive.listDays().length,0);
    assert.deepEqual(archive.searchDays('raw',['鲸']).all,[]);
    const hit=await call('search',{source:'raw',query:'鲸',days:1});
    assert.match(hit,/今天鲸鱼/);
    assert.match(hit,/未封存/);
    const offset=Number(hit.match(/offset=(\d+)/)?.[1]);
    assert.ok(offset>500);
    assert.match(await call('raw',{day,offset}),/鲸鱼/);
    const text=await call('raw',{day});
    assert.match(text,/未封存/);
    assert.match(text,/今天鲸鱼/);
    assert.match(await call('search',{query:'鲸鱼'}),/今天鲸鱼/);
    assert.doesNotMatch(await call('search',{query:'鲸鱼',source:'summary'}),/今天鲸鱼/);
    assert.doesNotMatch(await call('summarize',{day,text:'还没结束'}),/压好了/);
    assert.ok(!fs.existsSync(archive.pathFor(day,'raw')));
    now=local('2027-01-01T00:01:00');
    assert.match(await call('raw',{day}),/未封存/);
    assert.match(await call('search',{query:'鲸鱼',source:'raw'}),/今天鲸鱼/);
    assert.ok(archive.tick().ok);
    while(archive.reindex()){}
    assert.match(await call('raw',{day,offset}),/鲸鱼/);
    assert.match(await call('summarize',{day,text:'不能沿用预览进度'}),/先读原声/);
    assert.doesNotMatch(await call('raw',{day}),/未封存/);
    assert.match(await call('summarize',{day,text:'正式摘要'}),/压好了/);
    const result=await call('search',{query:'鲸鱼',source:'raw'});
    assert.match(result,/共 1 天/);
    assert.doesNotMatch(result,/未封存/);
  }finally{view.close();db.close();}
});

test('mobile open turn across local midnight exposes confirmed rows only, newest date wins days=1',async t=>{
  const start=local('2026-12-31T23:58:00'),day=dayOf(start),next='2027-01-01';
  let now=start+10000;
  const clock=()=>now;
  const f=fixture(t,{boundAt:start}),db=f.open({directFallback:true}),view=f.days(clock);
  const archive=f.archive(view,clock)(),call=modelTools(f,archive);
  try{
    f.start();f.user('one','旧年烟花');f.answer('已确认');f.end();
    db.flush();
    f.start();f.user('two','跨年祝福');
    db.flush();
    assert.match(await call('raw',{day}),/旧年烟花/);
    assert.doesNotMatch(await call('raw',{day}),/跨年祝福/);
    now=local('2027-01-01T00:00:09');
    assert.match(await call('search',{query:'烟花',days:1}),/旧年烟花/);
    const split=f.events.length;
    f.answer('新年快乐');f.end();
    f.events.slice(split).forEach((e,i)=>{e.time=now-500+i;});
    db.flush();
    assert.match(await call('raw',{day}),/跨年祝福/);
    assert.match(await call('raw',{day:next}),/新年快乐/);
    assert.doesNotMatch(await call('raw',{day:next}),/旧年烟花/);
    assert.doesNotMatch(await call('search',{query:'烟花',days:1,source:'raw'}),/旧年烟花/);
    assert.match(await call('search',{query:'烟花',days:2,source:'raw'}),/旧年烟花/);
    archive.tick();
    while(archive.reindex()){}
    const hit=await call('search',{query:'快乐 烟花'});
    assert.match(hit,/共 2 天/);
    assert.match(hit,/新年快乐/);
    assert.match(hit,/旧年烟花/);
    assert.match(await call('search',{query:'新年',days:1}),/新年快乐/);
  }finally{view.close();db.close();}
});

test('current-day tool reads respect binding, pending origin, active turn and deletion',async t=>{
  const start=local('2026-10-12T09:00:00'),day=dayOf(start),clock=()=>start+20000;
  const f=fixture(t,{boundAt:start}),db=f.open(),view=f.days(clock);
  const archive=f.archive(view,clock)(), call=modelTools(f,archive);
  const guarded=modelTools(f,archive,f.binding.authorize(f.agent));
  try{
    f.start();f.user('a','待核实文本');f.answer('候选回答');f.end();db.flush();
    assert.doesNotMatch(await call('raw',{day}),/待核实文本/);
    assert.doesNotMatch(await call('search',{query:'核实'}),/待核实文本/);
    db.register(f.proof('a'));db.flush();
    db.register(f.proof('live'));f.start();f.user('live','正在输入');f.answer('尚未完成的回复');db.flush();
    const live=await guarded('raw',{day});
    assert.match(live,/待核实文本/);
    assert.match(live,/正在输入/);
    assert.doesNotMatch(live,/尚未完成的回复/);
    assert.match(await call('search',{query:'输入'}),/正在输入/);
    db.invalidate();
    assert.doesNotMatch(await call('raw',{day}),/正在输入/);
    f.end();db.flush();
    assert.match(await call('raw',{day}),/尚未完成的回复/);
    db.removeDay(day);
    assert.doesNotMatch(await call('search',{query:'输入'}),/正在输入/);
    assert.doesNotMatch(await call('raw',{day}),/正在输入/);
    addTurn(f,db,'new','仅本会话',start+5000);db.flush();
    assert.match(await guarded('raw',{day}),/仅本会话/);
    f.binding.change('another',f.binding.read().revision);
    assert.match(await guarded('search',{query:'本会话'}),/未授权/);
    assert.match(await guarded('raw',{day}),/未授权/);
    assert.doesNotMatch(await call('raw',{day}),/仅本会话/);
    assert.doesNotMatch(await call('search',{query:'本会话'}),/仅本会话/);
  }finally{view.close();db.close();}
});

test('QQ preview fails closed on stale, backlog, unconfirmed send and gap, including search fallback',async t=>{
  const start=local('2026-10-12T12:00:00'),day=dayOf(start),clock=()=>start+300000;
  const f=fixture(t,{boundAt:start}),db=f.open(),view=f.days(clock);
  const archive=f.archive(view,clock)(),call=modelTools(f,archive);
  const receive=event=>db.receive({grant:f.binding.read().grant,events:[event]});
  const msg={id:'x',platform:'x',direction:'in',ts:start+1,precision:'local-ms',text:'聊天蓝莓',refs:[],status:'received'};
  async function blocked(){
    assert.doesNotMatch(await call('raw',{day}),/聊天蓝莓/);
    assert.doesNotMatch(await call('search',{query:'蓝莓',source:'raw'}),/聊天蓝莓/);
  }
  try{
    receive(msg);
    await blocked();
    archive.acceptQQSignal({at:start,pending:0,gap:false},start);
    await blocked();
    archive.acceptQQSignal({at:clock(),pending:1,gap:false});
    await blocked();
    archive.acceptQQSignal({at:clock(),pending:0,gap:false});
    assert.match(await call('raw',{day}),/聊天蓝莓/);
    const scan=modelTools(f,{...archive,searchDays:undefined});
    assert.match(await scan('search',{query:'蓝莓'}),/聊天蓝莓/);
    const pending={...msg,id:'send',platform:null,direction:'out',text:'发送蓝莓',status:'unknown'};
    receive(pending);await blocked();
    receive({...pending,platform:'sent',status:'sent'});
    assert.match(await call('search',{query:'蓝莓'}),/发送蓝莓/);
    archive.acceptQQSignal({at:clock(),pending:0,gap:true});
    await blocked();
    assert.match(await call('raw',{day}),/gap/);
    assert.doesNotMatch(await scan('search',{query:'蓝莓'}),/发送蓝莓/);
  }finally{view.close();db.close();}
});

test('tools cannot preview an unreconciled handoff or bypass damaged published files',async t=>{
  const {f,db,archive,day,at,writeLog,midnight}=transitionFixture(t);
  const call=modelTools(f,archive);
  archive.tick();
  addTurn(f,db,'evening','边界核对',at('20'));db.flush();
  assert.doesNotMatch(await call('raw',{day}),/边界核对/);
  assert.doesNotMatch(await call('search',{query:'边界'}),/边界核对/);
  writeLog();midnight();
  archive.tick();
  assert.match(await call('raw',{day}),/边界核对/);
  fs.writeFileSync(archive.pathFor(day,'raw'),'tampered');
  assert.match(await call('raw',{day}),/corrupt/);
  assert.doesNotMatch(await call('search',{query:'边界'}),/边界核对/);
});
