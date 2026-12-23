import fs from 'node:fs';
import path from 'node:path';

// 只读当前和上一份固定文件，各读末尾最多 64 KiB。请求不能指定文件名。
function tail(file){
  let fd;
  try{
    const stat=fs.lstatSync(file);
    if(!stat.isFile() || stat.nlink!==1) throw Error('unsafe');
    fd=fs.openSync(file,'r');
    const offset=Math.max(0,stat.size-65536);
    const buf=Buffer.alloc(stat.size-offset);
    const n=fs.readSync(fd,buf,0,buf.length,offset);
    return buf.subarray(0,n).toString('utf8').split('\n').slice(offset?1:0);
  }catch(e){
    if(e.code==='ENOENT') return [];
    throw e;
  }finally{if(fd!==undefined) fs.closeSync(fd);}
}
function recent(dir,component){
  if(!dir) return {status:'unconfigured',rows:[]};
  try{
    if(fs.lstatSync(dir).isSymbolicLink()) throw Error('unsafe');
    const rows=[];
    for(const suffix of ['','.1']){
      for(const line of tail(path.join(dir,component+suffix+'.jsonl')).reverse()){
        if(!line) continue;
        try{
          const r=JSON.parse(line);
          if(r.component!==component||!Number.isFinite(Date.parse(r.ts))) continue;
          const row={ts:new Date(r.ts).toISOString(),component};
          for(const key of ['event','route','result','tool','reason','plugin','mode','action','method','hook','variant','source']){
            if(typeof r[key]==='string' && /^[a-z][a-z_:/-]{0,48}$/i.test(r[key])) row[key]=r[key];
          }
          for(const key of ['status','durationMs','count','chars','fullChars','revision','events','blurred','archived','score','energyPct','affinity','idleMinutes','unread','inputTokens','outputTokens','cacheReadTokens','totalTokens','step','turn','candidates','maxBody','core','important','normal','summaries','delayMinutes','probability','refCount']){
            if(Number.isFinite(r[key])) row[key]=r[key];
          }
          for(const key of ['bound','eligible','paused','stale','readOnly','infinite','alarm','created','linked','interestCreated','hasPending']){
            if(typeof r[key]==='boolean')row[key]=r[key];
          }
          if(Array.isArray(r.feelings))row.feelings=r.feelings.slice(0,2)
            .filter(x=>typeof x?.type==='string'&&/^[a-z]{1,18}$/.test(x.type)&&Number.isFinite(x.weight))
            .map(x=>x.type+' '+Math.round(x.weight*100)+'%').join(', ');
          if(typeof r.traceId==='string' && /^[a-f0-9-]{36}$/.test(r.traceId)) row.traceId=r.traceId;
          if(row.event && row.result) rows.push(row);
        }catch{ /* 跳过崩溃或轮转时未完成的一行 */ }
        if(rows.length>=100) return {status:'ok',rows};
      }
    }
    return {status:rows.length?'ok':'empty',rows};
  }catch(e){ return {status:e.code==='ENOENT'?'empty':'unavailable',rows:[]}; }
}
export function readLogView(stateDir,bridgeConfig){
  const memory=recent(path.join(stateDir,'logs'),'memory');
  const bridge=recent(bridgeConfig?path.join(path.dirname(bridgeConfig),'state','logs'):null,'bridge');
  return {memory:memory.status,bridge:bridge.status,
    rows:[...memory.rows,...bridge.rows].sort((a,b)=>b.ts.localeCompare(a.ts))};
}
