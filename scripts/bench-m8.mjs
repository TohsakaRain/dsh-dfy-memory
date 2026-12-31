// Fixture-only synchronous latency. No installed DSH or platform transport.
// Timings are either synchronous calls (mode=sync) or awaited calls (mode=awaited);
// RSS is the value at the end of the measured round, never a claimed peak.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {listProjects,ensureDir,hasFile,rowKind} from '../lib/works.js';
import {openChatJournal} from '../lib/chat-journal.js';
import {dayOf} from '../lib/chatlog.js';

const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'m8-fixture-'));
const mib=()=>process.memoryUsage().rss/1048576;
const ms=n=>Number(n.toFixed(2));
// p50/p95 use index ceil(p*n)-1 on a sorted copy; an empty sample set is an error.
function summarize(times,mode,rssStart){
  assert.ok(times.length>0,'没有计时样本');
  const sorted=times.slice().sort((a,b)=>a-b);
  const at=p=>ms(sorted[Math.ceil(p*sorted.length)-1]);
  return {calls:times.length,samples:times.length,p50Ms:at(.5),p95Ms:at(.95),maxMs:ms(sorted.at(-1)),
    totalMs:ms(times.reduce((a,b)=>a+b,0)),rssStartMiB:ms(rssStart),rssEndMiB:ms(mib()),mode,
    p95:at(.95),max:ms(sorted.at(-1)),total:ms(times.reduce((a,b)=>a+b,0)),rssMiB:ms(mib())};
}
const report=(name,times,{mode='sync',rssStart=mib()}={})=>console.log(name,summarize(times,mode,rssStart));
let queue,db;
try {
  if(process.argv.includes('--a4')){
    const grant=randomUUID(),boundAt=Date.now(),events=[];
    const session={id:'fixture',get seq(){return events.length;},snapshotEvents:(a,b)=>events.slice(a,b)};
    const binding={read:()=>({chatSessionId:session.id,revision:1,grant,boundAt}),authorize:()=>()=>true};
    db=openChatJournal({file:path.join(tmp,'journal.sqlite'),agent:{id:session.id,session},binding});
    const emit=(type,data)=>events.push({type,data,time:boundAt,seq:events.length,surfaceOp:'append'});
    for(let turn=1;turn<=1000;turn++){
      const requestId=randomUUID();
      assert.ok(db.register({grant,sessionId:session.id,revision:1,origin:'qq-wake',requestId}));
      const messages=Array.from({length:50},(_,i)=>({isOwner:true,messageId:String((turn-1)*50+i+1),text:'same'}));
      const results=db.receive({grant,events:messages.map(({messageId:id})=>({direction:'in',id,platform:id,
        ts:boundAt,precision:'local-ms',text:'same',refs:[],status:'received'}))});
      assert.ok(results.every(r=>r==='inserted'));
      emit('turn/start',{turn});
      emit('step/start',{turn,step:1});
      emit('user/message',{source:{kind:'user',rpcId:requestId},content:[{type:'text',
        text:'【本次消息快照】\n'+JSON.stringify({messages})+'\n以上消息'}]});
      emit('step/end',{turn,step:1});
      emit('turn/end',{turn,reason:{kind:'completed'}});
    }
    while(db.flush().more){}
    const times=[],rssStart=mib();
    for(let i=0;i<3;i++){
      const start=performance.now();
      const {rows,links,gaps}=db.reconcile(dayOf(boundAt));
      times.push(performance.now()-start);
      assert.equal(rows.length,50000);
      assert.equal(new Set(links.map(l=>l.id)).size,50000);
      assert.equal(links.length,50000);
      assert.equal(gaps.length,0);
    }
    console.log('A4 50k rows and links, ms',times.map(Math.round));
    report('a4-reconcile',times,{mode:'sync',rssStart});
  } else if(process.argv.includes('--qq')){
    const {openOutbox}=await import(pathToFileURL(path.resolve(process.env.TEST_QQ_BRIDGE,'src/chat-outbox.js')));
    const grant=randomUUID(),session={id:'fixture'},agent={id:session.id,session};
    const memory={sessionId:session.id,revision:1,grant};
    const boundAt=Date.now();
    const binding={read:()=>({chatSessionId:session.id,revision:1,grant,boundAt}),authorize:()=>()=>true};
    db=openChatJournal({file:path.join(tmp,'journal.sqlite'),agent,binding});
    queue=openOutbox({file:path.join(tmp,'queue.sqlite'),current:()=>memory,owner:()=>123,now:()=>boundAt,
      gap:r=>assert.fail(r),submit:async(m,{batch,events})=>({batch,results:db.receive({grant:m.grant,events})})});
    const enqueue=[],flush=[];
    const enqueueRss=mib();
    for(let i=1;i<=1024;i++){
      const start=performance.now();
      queue.incoming('private:123',memory,{user_id:123,message_id:i,message:'fixture'});
      enqueue.push(performance.now()-start);
    }
    assert.equal(queue.count(),1024);
    const flushRss=mib();
    for(let i=0;i<16;i++){
      const start=performance.now();
      await queue.flush();
      flush.push(performance.now()-start);
    }
    assert.equal(queue.count(),0);
    assert.equal(db.day(dayOf(boundAt)).length,1024);
    report('enqueue',enqueue,{mode:'sync',rssStart:enqueueRss});
    report('recover',flush,{mode:'awaited',rssStart:flushRss});
  } else {
    ensureDir(tmp);
    const large=process.argv.includes('--large-projects');
    const projectCount=large?500:100;
    const setupStart=performance.now();
    const projects=Array.from({length:projectCount},(_,i)=>({name:'fixture'+i}));
    const rows=[];
    for(const {name} of projects){
      fs.mkdirSync(path.join(tmp,'text',name));
      fs.writeFileSync(path.join(tmp,'text',name,'work.md'),'fixture');
      for(let i=0;i<20;i++)rows.push(JSON.stringify({category:'text',project:name,file:name+'/'+(i||'work')+'.md'}));
    }
    fs.writeFileSync(path.join(tmp,'text','projects.json'),JSON.stringify({version:1,projects}));
    fs.writeFileSync(path.join(tmp,'index.jsonl'),rows.join('\n'));
    // Fixture construction is reported on its own and never included in query timings.
    console.log('setup',{projects:projectCount,rows:rows.length,generationMs:ms(performance.now()-setupStart)});

    // Diagnostic round: count file queries (fs.lstatSync) and compare index read,
    // per-project row filtering and hasFile cost. Restore the function in finally.
    const parsed=rows.map(line=>JSON.parse(line));
    let parseMs,filterMs,hasMs,hits=0,matches=0,listMs,lstatCalls=0,sample;
    {
      const readIndexLike=()=>parsed.forEach(row=>row.file);
      const start=performance.now();readIndexLike();parseMs=performance.now()-start;
      const startFilter=performance.now();
      for(const {name} of projects)matches+=parsed.filter(e=>e.category==='text'&&(e.project||'')===name).length;
      filterMs=performance.now()-startFilter;
      const startHas=performance.now();
      for(const e of parsed)if(e.category==='text'&&(e.project||'')!==''&&hasFile(tmp,e))hits++;
      hasMs=performance.now()-startHas;
      const original=fs.lstatSync;
      fs.lstatSync=function(...args){lstatCalls++;return original.apply(this,args);};
      try{
        const startList=performance.now();
        sample=listProjects(tmp);
        listMs=performance.now()-startList;
      }finally{
        fs.lstatSync=original;
      }
    }
    assert.equal(matches,rows.length);
    assert.equal(hits,projectCount);
    assert.equal(sample.length,projectCount);
    console.log('diagnostic',{rows:rows.length,parseIndexMs:ms(parseMs),filterRowsMs:ms(filterMs),
      hasFileMs:ms(hasMs),listProjectsMs:ms(listMs),lstatCalls,mode:'diagnostic-single-round'});

    // Formal measurement is a separate round with the unmodified fs functions:
    // 3 batches, 10 warm-up calls and 100 measured calls per batch.
    for(let i=0;i<3;i++){
      const durations=[],rssStart=mib();
      for(let n=-10;n<100;n++){
        const start=performance.now();
        const items=listProjects(tmp);
        if(n>=0)durations.push(performance.now()-start);
        assert.equal(items.length,projectCount);
        assert.ok(items.every(r=>r.works===1 && !r.unregistered));
      }
      report('projects',durations,{mode:'sync',rssStart});
    }

    // In-memory classification + project-name matching only (same project names and
    // rows, no file access). This is the separate round used by T08 to decide whether
    // the repeated per-project scanning itself is measurable. It returns per-project
    // hit counts so the caller can assert semantics.
    const memoryCounts=()=>projects.map(({name})=>{
      const mine=parsed.filter(e=>e.category==='text'&&(e.project||'')===name);
      return {name,works:mine.filter(e=>rowKind(e)==='work').length,
        drafts:mine.filter(e=>rowKind(e)==='draft').length,archives:mine.filter(e=>rowKind(e)==='archive').length};
    });
    for(let i=0;i<3;i++){
      const durations=[],rssStart=mib();
      for(let n=-10;n<100;n++){
        const start=performance.now();
        const counts=memoryCounts();
        if(n>=0)durations.push(performance.now()-start);
        assert.equal(counts.reduce((sum,c)=>sum+c.works+c.drafts+c.archives,0),rows.length);
        assert.ok(counts.every(c=>c.works===20 && c.drafts===0 && c.archives===0));
      }
      report('projects-memory',durations,{mode:'memory-only',rssStart});
    }
  }
} finally {
  queue?.close();
  db?.close();
  fs.rmSync(tmp,{recursive:true,force:true});
}
