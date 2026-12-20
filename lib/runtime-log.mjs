// 独立部署的桥接与记忆插件使用同一日志格式。每个组件一个写入进程。
import fs from 'node:fs';
import path from 'node:path';
import {randomUUID} from 'node:crypto';

const tracePattern=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
export const traceId=value=>typeof value==='string' && tracePattern.test(value)?value:randomUUID();
const routes=new Set(('binding self-inject state prompt-block config open paths fs tuning maintain archive window/roll '+
  'autonomy/status autonomy/claim autonomy/commit autonomy/abort autonomy/pause autonomy/entry').split(' '));
const reasons=new Set(('ready unbound paused disabled capacity busy daily-limit cooldown interrupted bad_output unavailable '+
  'ineligible observed claim-skipped not-idle-or-ineligible saved timeout offline expired stale invalid-request invalid-body '+
  'unauthorized rejected invalid conflict invalid-store no-base bad-body http-error running replayed invalid-binding missing-config '+
  'ENOENT EACCES EPERM ENOSPC EIO EBUSY EROFS ECONNRESET ECONNREFUSED ETIMEDOUT AbortError TimeoutError TypeError SyntaxError Error').split(' '));
const actions=new Set('propose progress finish rest defer drop aborted interrupted expired recall list'.split(' '));
const events=new Set('start stop mount tool http injection binding autonomy incoming reply prompt plugin self-inject mood affinity'.split(' '));
const results=new Set('ok error denied skipped started'.split(' '));
const clamp=(n,fallback,lo,hi)=>Number.isSafeInteger(n)?Math.min(hi,Math.max(lo,n)):fallback;
export function createRuntimeLog(dir,component,options={},warn=()=>{}){
  if(options?.enabled===false) return ()=>{};
  const limit=clamp(options?.maxBytes,4194304,1024,67108864);
  const keep=clamp(options?.backups,4,1,12);
  const filename=i=>path.join(dir,component+(i?'.'+i:'')+'.jsonl');
  const runId=randomUUID();
  let retryAt=0;
  function size(file){
    try{
      const s=fs.lstatSync(file);
      if(!s.isFile()||s.nlink!==1) throw Error('unsafe log target');
      return s.size;
    }catch(e){if(e.code==='ENOENT') return -1;throw e;}
  }
  return (event,fields={})=>{
    if(Date.now()<retryAt || !events.has(event)) return;
    try{
      // 绝不复制原始参数、异常文本、URL、正文、会话 ID 或凭据。
      const row={ts:new Date().toISOString(),component,runId,event,
        result:results.has(fields.result)?fields.result:'ok'};
      if(typeof fields.traceId==='string' && tracePattern.test(fields.traceId)) row.traceId=fields.traceId;
      if(['memory-injection','memory-maintenance','autonomy','emotion','commitments','awakening','voices','startup-greeting','time-sense','summary-nudge','bili-report','qzone-comments'].includes(fields.plugin)) row.plugin=fields.plugin;
      if(['inject','tick','message:incoming','reply:after','session:lifecycle','apply'].includes(fields.hook)) row.hook=fields.hook;
      if(routes.has(fields.route)) row.route=fields.route;
      if(reasons.has(fields.reason)) row.reason=fields.reason;
      if(actions.has(fields.action)) row.action=fields.action;
      if(['GET','POST'].includes(fields.method)) row.method=fields.method;
      if(['observe','run','cadence','every-turn','legacy','multi'].includes(fields.mode)) row.mode=fields.mode;
      if(event==='tool' && typeof fields.tool==='string' && /^dfy_[a-z_]{1,48}$/.test(fields.tool)) row.tool=fields.tool;
      for(const k of ['status','durationMs','revision','count','chars','fullChars','archived','blurred','events','energyPct','score','port']){
        const v=fields[k];
        if(Number.isFinite(v)&&v>=0&&v<=Number.MAX_SAFE_INTEGER) row[k]=v;
      }
      for(const k of ['bound','paused','eligible','readOnly','stale']) if(typeof fields[k]==='boolean') row[k]=fields[k];
      const line=JSON.stringify(row)+'\n';
      const file=filename(0);
      fs.mkdirSync(dir,{recursive:true,mode:0o700});
      if(fs.lstatSync(dir).isSymbolicLink()) throw Error('unsafe log directory');
      if(size(file)+Buffer.byteLength(line)>limit){
        for(let i=keep;i>0;i--){
          const src=filename(i-1),dst=filename(i);
          if(size(src)<0) continue;
          size(dst);
          fs.renameSync(src,dst);
        }
      }
      fs.appendFileSync(file,line,{encoding:'utf8',mode:0o600});
    }catch{
      retryAt=Date.now()+60000;
      try{warn('[runtime-log] 日志写入失败，60 秒后重试，请检查磁盘空间和目录权限。');}catch{}
    }
  };
}
