// Synthetic events only. Compare maximum synchronous pause and total catch-up time.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import {createBinding} from '../lib/session-binding.js';
import {openChatJournal} from '../lib/chat-journal.js';

const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'dfy-journal-bench-'));
const binding=createBinding({bindingFile:path.join(tmp,'binding.json')});
const mib=()=>process.memoryUsage().rss/1048576;
let journal;
try {
  binding.change('fixture',0);
  const {boundAt}=binding.read();
  const events=[];
  let reads=0;
  const session={id:'fixture',get seq(){return events.length;},snapshotEvents(from,to){
    const batch=events.slice(from,to);
    reads+=batch.length;
    return batch;
  }};
  journal=openChatJournal({binding,file:path.join(tmp,'chat.sqlite'),agent:{id:session.id,session}});
  function emit(type,data){
    events.push({seq:events.length,time:boundAt,type,data,surfaceOp:'append'});
  }
  function start(turn){
    emit('turn/start',{turn});
    emit('step/start',{turn,step:1});
    emit('user/message',{id:'u'+turn,source:{kind:'user',rpcId:'r'+turn},content:[]});
  }
  function end(turn){
    emit('step/end',{turn,step:1});
    emit('turn/end',{turn,reason:{kind:'completed'}});
  }
  async function measure(name,steps,append){
    const durations=[];
    reads=0;
    const rssStart=mib();
    const wallStart=performance.now();
    for(let i=0;i<steps;i++){
      append(i);
      let batch;
      do {
        const before=performance.now();
        batch=journal.flush();
        durations.push(performance.now()-before);
        assert.equal(batch.inserted,0);
        if(batch.more)await new Promise(resolve=>setImmediate(resolve));
      }while(batch.more);
    }
    const wallMs=performance.now()-wallStart;
    assert.ok(durations.length>0,'没有计时样本');
    const sorted=durations.slice().sort((a,b)=>a-b);
    const ms=n=>Number(n.toFixed(2));
    const at=p=>ms(sorted[Math.ceil(p*sorted.length)-1]);
    console.log(name,{reads,batches:durations.length,samples:durations.length,
      p50Ms:at(.5),p95Ms:at(.95),maxMs:ms(sorted.at(-1)),totalMs:ms(durations.reduce((a,b)=>a+b,0)),
      rssStartMiB:ms(rssStart),rssEndMiB:ms(mib()),wallMs:ms(wallMs),mode:'sync-flush',
      // Original fields kept for comparison with earlier reports.
      p95:at(.95),max:ms(sorted.at(-1)),total:ms(durations.reduce((a,b)=>a+b,0))});
  }
  await measure('backlog',1,()=>{for(let i=1;i<=10000;i++){start(i);end(i);}});
  await measure('long turn',100,i=>{
    if(!i)start(10001);
    for(let j=0;j<200;j++)emit('fixture',{});
    if(i===99)end(10001);
  });
}finally{
  journal?.close();
  fs.rmSync(tmp,{recursive:true,force:true});
}
