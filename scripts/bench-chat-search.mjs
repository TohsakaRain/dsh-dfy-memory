// Five calendar years of synthetic transcripts. No desktop profile or network.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {createBinding} from '../lib/session-binding.js';
import {openChatJournal} from '../lib/chat-journal.js';
import {openChatDays,digest} from '../lib/chat-days.js';
import {createChatArchive} from '../lib/chat-archive.js';
import {registerSearchTool} from '../lib/tools-search.js';

const root=fs.mkdtempSync(path.join(os.tmpdir(),'dfy-search-'));
const file=path.join(root,'journal.sqlite');
const binding=createBinding({bindingFile:path.join(root,'binding.json')});
binding.change('fixture',0);
const journal=openChatJournal({file,binding,agent:{id:'fixture',session:{id:'fixture',seq:0,snapshotEvents:()=>[]}}});
const days=openChatDays({file,binding});
const archive=createChatArchive({days,binding,dataRoot:root});
const size=()=>fs.readdirSync(root).filter(x=>x.startsWith('journal.sqlite')&&!x.endsWith('-shm'))
  .reduce((sum,x)=>sum+fs.statSync(path.join(root,x)).size,0);
const queries=[['raw','鲸'],['raw','晚霞'],['raw','玻璃温室'],['raw','散步'],['raw','海底飞船'],
  ['summary','鲸'],['summary','晚霞'],['summary','玻璃温室'],['auto','深海观测站']];
async function measure(indexed){
  let search;
  const view=indexed?archive:{...archive,searchDays:undefined};
  registerSearchTool(spec=>{search=spec.execute;},{paths:{dataRoot:root},chatJournal:true,chatArchive:view});
  const result=[];
  for(const [source,query] of queries){
    const times=[];
    let hash;
    for(let i=0;i<4;i++){
      const start=performance.now();
      const output=await search({source,query});
      if(i) times.push(performance.now()-start);
      const value=createHash('sha256').update(output).digest('hex');
      if(hash) assert.equal(value,hash);
      hash=value;
    }
    const ms=times.sort((a,b)=>a-b)[1];
    console.log(indexed?'FTS5':'scan',source,query,ms.toFixed(2),hash.slice(0,12));
    result.push({ms,hash});
  }
  return result;
}
try{
  let count=0,bytes=0;
  let seed;
  for(let t=Date.UTC(2020,0,1);t<Date.UTC(2025,0,1);t+=86400000){
    const day=new Date(t).toISOString().slice(0,10);
    const topic=(count%97===0?'看鲸鱼':'')+(count%31===0?'欣赏晚霞':'')+(count%183===0?'参观玻璃温室':'');
    const text=Array.from({length:100},(_,i)=>day+' '+(i%2?'甲':'乙')+'：第'+i+'条消息，'+
      ['今天去河边散步，拍了一组照片。','把会议笔记整理好，周末再讨论。','午饭吃了番茄鸡蛋面，味道很好。'][(count+i)%3]).join('\n')+'\n'+topic;
    const summary='今天记录了天气和日程安排。'.repeat(15)+'下午一起出门'+topic+'。';
    bytes+=Buffer.byteLength(text+summary);
    if(!seed){
      assert.equal(archive.importDay({day,text,format:'txt'},true).status,'imported');
      assert.ok(days.imports.summarize(day,digest(text),summary));
      seed=new DatabaseSync(file);
      seed.exec('BEGIN');
    }else{
      seed.prepare('INSERT INTO chat_imports(scope,day,format,body,hash,chars,summary,summaryChars) VALUES(?,?,?,?,?,?,?,?)')
        .run(days.scope,day,'txt',text,digest(text),text.length,summary,summary.length);
    }
    count++;
  }
  seed.exec('COMMIT');
  seed.close();
  console.log({count,bytes});
  const scan=await measure(false);
  if(archive.reindex && !process.argv.includes('--baseline')){
    const before=size(), start=performance.now();
    let indexed=0;
    while(true){
      const n=archive.reindex();
      if(!n) break;
      indexed+=n;
    }
    assert.equal(indexed,2*count);
    console.log({indexed,buildMs:performance.now()-start,extraBytes:size()-before});
    const fast=await measure(true);
    assert.deepEqual(fast.map(x=>x.hash),scan.map(x=>x.hash));
    console.log('Identical outputs. Total ms',...[scan,fast].map(rows=>rows.reduce((n,r)=>n+r.ms,0).toFixed(2)));
  }
}finally{
  days.close();
  journal.close();
  fs.rmSync(root,{force:true,recursive:true});
}
