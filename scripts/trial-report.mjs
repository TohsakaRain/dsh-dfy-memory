// Offline counts from both rotated JSONL streams. No message content or identifiers in output.
import fs from 'node:fs';
import path from 'node:path';

const [memory,bridge,period='7']=process.argv.slice(2);
const days=Number(period);
if(!memory||!bridge||!Number.isInteger(days)||days<1||days>90)
  throw Error('node scripts/trial-report.mjs <memory data root> <bridge root> [days 1..90]');
const since=Date.now()-days*86400000;
const accepted=new Set(),injected=new Set(),memoryOK=new Set(),saved=new Set();
const stats={since:new Date(since).toISOString(),files:0,malformed:0,starts:{memory:0,bridge:0},
  replies:0,turns:0,failedTurns:0,sampledTokens:{reflect:0,chat:0},actions:{},skipReports:{}};
function inc(obj,key){obj[key]=(obj[key]??0)+1;}
for(const [root,component] of [[memory,'memory'],[bridge,'bridge']]){
  const dir=path.join(root,'state','logs');
  const files=fs.readdirSync(dir,{withFileTypes:true}).filter(f=>f.isFile()&&
    new RegExp('^'+component+'(?:[.][0-9]+)?[.]jsonl$').test(f.name));
  if(!files.length)throw Error('Missing '+component+' logs');
  for(const file of files){
    stats.files++;
    for(const line of fs.readFileSync(path.join(dir,file.name),'utf8').split('\n')){
      if(!line.trim())continue;
      let r;
      try{r=JSON.parse(line);}catch{stats.malformed++;continue;}
      if(r?.component!==component||!(Date.parse(r.ts)>=since))continue;
      const {event,result,traceId:id}=r;
      if(event==='start')stats.starts[component]++;
      if(component==='memory'){
        if(id&&event==='http'&&r.route==='prompt-block'&&r.status===200)memoryOK.add(id);
        continue;
      }
      if(event==='reply'&&result==='ok')stats.replies++;
      if(id&&event==='prompt'&&result==='ok')accepted.add(id);
      if(id&&event==='injection'&&result==='ok')injected.add(id);
      if(event==='turn'){stats.turns++;if(result==='error')stats.failedTurns++;}
      if(event==='usage'&&Number.isSafeInteger(r.totalTokens))
        stats.sampledTokens[r.source==='reflect'?'reflect':'chat']+=r.totalTokens;
      if(event==='autonomy'&&result==='skipped'&&/^[a-z-]{1,32}$/.test(r.reason||''))inc(stats.skipReports,r.reason);
      if(event==='autonomy'&&result==='ok'&&r.reason==='saved'&&id&&!saved.has(id)){
        saved.add(id);
        inc(stats.actions,['propose','progress','finish','drop','defer','rest'].includes(r.action)?r.action:'unknown');
      }
    }
  }
}
stats.acceptedWithInjection=[...injected].filter(id=>accepted.has(id)&&memoryOK.has(id)).length;
console.log(JSON.stringify(stats,null,2));
