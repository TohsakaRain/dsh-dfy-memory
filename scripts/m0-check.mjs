import fs from 'node:fs';
import assert from 'node:assert/strict';

for(const mode of ['active','idle']){
  const file='m0-'+mode+'.json';
  if(!fs.existsSync(file)){
    console.log(mode,'暂无样本');
    process.exitCode=2;
    continue;
  }
  const {sets,end}=JSON.parse(fs.readFileSync(file,'utf8'));
  const rows=sets[0].observations;
  const last=rows.at(-1);
  const target=(mode==='active'?1800:28800)*1000;
  const gaps=rows.slice(1).map((x,i)=>x.ms-rows[i].ms);
  assert(rows.every((x,i)=>mode==='idle'?x.op===0:i===0||x.op>=rows[i-1].op));
  const stale=Date.now()-fs.statSync(file).mtimeMs>150000;
  const complete=end && last.ms>=target;
  const status=complete?'已结束':stale?'采样停滞，检查进程或系统休眠':'近期有采样，尚未结束';
  const tail=rows.slice(2);
  const delta=k=>tail.length>1?last[k]-tail[0][k]:null;
  const maxGap=Math.max(0,...gaps);
  const missed=mode==='active' && gaps.some((gap,i)=>gap>30000&&rows[i+1].op===rows[i].op);
  console.log(mode,status,{minutes:Math.floor(last.ms/60000),samples:rows.length,op:last.op,maxGapMs:maxGap,
    rssDeltaBytes:delta('rss'),heapDeltaBytes:delta('heapUsed'),diskDeltaBytes:delta('disk'),resources:last.resources});
  if(maxGap>150000||missed||stale&&!complete||end&&!complete){
    console.error(mode,'采样间隔或进度异常，需核查原始时间线');
    process.exitCode=1;
  }else if(!complete)process.exitCode??=2;
}
