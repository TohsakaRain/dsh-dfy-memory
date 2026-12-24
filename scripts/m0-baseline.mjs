import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {monitorEventLoopDelay} from 'node:perf_hooks';
import {setTimeout as sleep} from 'node:timers/promises';

for(const key of Object.keys(process.env)) if(/^DFY_/i.test(key)) delete process.env[key];
const {createMemoryFacade,resolvePaths}=await import('../index.js');
const {createBinding}=await import('../lib/session-binding.js');
const {handleApi}=await import('../lib/webapi.mjs');
const {composeSelfInject}=await import('../lib/inject-parts.js');
const {createSnapshotProvider}=await import('../lib/inject-self.js');
const {buildInjectionPlan,recentContext}=await import('../lib/injection-plan.js');
const {selectDelivery}=await import('../lib/turn-injection.js');
const {default:bridge}=await import(pathToFileURL(path.resolve(process.env.TEST_QQ_BRIDGE||'../qq-bridge','bridge-plugins/memory-injection/plugin.mjs')));
const smoke=process.argv.includes('--smoke');
const soak=process.argv.find(x=>x.startsWith('--soak='))?.split('=')[1];
if(soak) assert(['active','idle'].includes(soak));
const contracts=JSON.parse(fs.readFileSync(new URL('../docs/m0/m0-backend.json',import.meta.url))).sets[0].contracts;
const seed=20261221;
const report={start:new Date(),node:process.version,zone:Intl.DateTimeFormat().resolvedOptions().timeZone,seed,sets:[]};
const out='m0-'+(soak|| (smoke?'smoke':'backend'))+'.json';
const save=()=>fs.writeFileSync(out,JSON.stringify(report));
const sizes=[10,12,13,13,13,14,15,15,15,15,15,15,16,16,17,17,18,18,18,18,18,20,22,23,23,33,47,53,75,76,84,95,104,110,129,131,137,138,146,153,158,160,182,205,207,228,270];
const root=fs.mkdtempSync(path.join(os.tmpdir(),'dfy-m0-'));
const token=process.env.DFY_SETTINGS_TOKEN=randomUUID();
let io;
for(const name of ['readFileSync','writeFileSync','statSync']){
  const orig=fs[name];
  fs[name]=function(...args){
    if(io) io[name]++;
    const r=orig.apply(this,args);
    if(io && name!=='statSync') io[name==='readFileSync'?'readBytes':'writeBytes']+=Buffer.byteLength(name==='readFileSync'?r:args[1]);
    return r;
  };
}
const round=x=>Math.round(x*1000)/1000;
const p=(a,q)=>[...a].sort((x,y)=>x-y)[Math.ceil(a.length*q)-1];
async function run(scale){
  let now=Date.now(),rand=seed;
  const dir=path.join(root,String(scale));
  const cfg={dataRoot:path.join(dir,'data'),bindingFile:path.join(dir,'binding.json'),bridgeConfig:path.join(dir,'config.json')};
  const paths=resolvePaths(cfg);
  assert.equal(path.resolve(paths.memoryDir),path.join(dir,'data','memory'));
  fs.mkdirSync(paths.memoryDir,{recursive:true});
  fs.writeFileSync(cfg.bridgeConfig,JSON.stringify({role:{},memory:{dir:paths.memoryDir,injectMode:'cadence',injectEveryNWakes:4}}));
  const binding=createBinding(cfg);
  binding.change('fixture-chat',0);
  const f=createMemoryFacade(paths,{binding,clock:()=>now,emotionMode:'multi'});
  const entries=Array.from({length:sizes.length*scale},(_,i)=>{
    const size=sizes[i%sizes.length],stamp=now-i*60000;
    const text=('车站'+i+Array.from({length:size},()=>String.fromCharCode(0x4e00+((rand=Math.imul(rand,1664525)+1013904223>>>0)%3000))).join('')).slice(0,size);
    return {id:'m'+i,text,tier:i%47<14?'core':'important',tags:['虚构','车站'],who:['fixture'],source:'test',createdAt:stamp,updatedAt:stamp,lastRecalledAt:stamp,recallCount:1,strength:1,hook:text.slice(0,20),blurStage:0,restoredAt:0,revisedAt:0,quote:'虚构数据用于离线测量。'.repeat(5)+text.slice(0,60)};
  });
  const file=path.join(paths.memoryDir,'memory.json');
  fs.writeFileSync(file,JSON.stringify({version:1,entries},null,2));
  const a=f.autonomy;
  const claim=requestId=>a.claim({requestId,personaId:'default'});
  const commit=({attemptId,revision},decision)=>a.commit({attemptId,revision,personaId:'default',decision});
  let id;
  if(scale){
    id=a.chat({action:'propose',interest:'虚构交通',title:'车站',purpose:'写故事',nextStep:'想站名'}).intentionId;
    commit(claim('initial'),{action:'progress',id,kind:'fragment',body:'旧邮局站',nextStep:'补描述',selfSummary:'我写了一个站名'});
    now+=86400000;
  }
  const set={scale,count:entries.length,bytes:fs.statSync(file).size,batches:[],contracts:{},sequence:[]};
  report.sets.push(set);
  let serverMs;
  const server=http.createServer(async(req,res)=>{
    const start=performance.now();
    await handleApi(req,res,new URL(req.url,'http://127.0.0.1'),f,paths,{binding,bridgeConfig:cfg.bridgeConfig});
    serverMs=round(performance.now()-start);
  });
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  try{
    const base='http://127.0.0.1:'+server.address().port;
    const {grant,revision}=binding.read();
    const memory={sessionId:'fixture-chat',grant,revision};
    async function api(route,post){
      const headers=route.startsWith('prompt-block')?{'x-dfy-session':memory.sessionId,'x-dfy-grant':grant,'x-dfy-revision':String(revision)}:{'x-dfy-settings':token};
      const res=await fetch(base+'/api/dfy-memory/'+route,{headers:{...headers,'content-type':'application/json'},method:post?'POST':'GET',body:post&&JSON.stringify(post),signal:AbortSignal.timeout(5000)});
      const buf=await res.arrayBuffer(),data=JSON.parse(Buffer.from(buf));
      assert(res.ok&&data.ok!==false,route+' '+res.status+' '+data.error);
      const key=(post?'POST ':'GET ')+route,keys=Object.keys(data).sort();
      if(set.contracts[key]) assert.deepEqual(keys,set.contracts[key]);
      if(!soak)assert.deepEqual(keys,contracts[key],key+' response keys changed');
      set.contracts[key]=keys;
      return {bytes:buf.byteLength,serverMs};
    }
    const hooks={},svc={};
    bridge.apply({config:{...bridge.config,dshBase:base,parts:'all'},log(){},provide:(k,v)=>svc[k]=v,on:(k,v)=>hooks[k]=v});
    const provider=createSnapshotProvider({now:()=>now,getBlock:()=>composeSelfInject({facade:f,now,parts:'all'})});
    const plan='prompt-block?parts=all&plan=1';
    let op=0;
    const rest=()=>{now+=86400000;commit(claim('rest-'+(++op)),{action:'rest'});};
    if(soak){
      const active=soak==='active',start=performance.now(),duration=(active?1800:28800)*1000;
      set.observations=[];
      let last=-Infinity;
      while(true){
        const t=performance.now()-start;
        if(t-last>=60000||t>=duration){
          global.gc?.();
          set.observations.push({ms:round(t),op,...process.memoryUsage(),resources:process.getActiveResourcesInfo(),disk:fs.readdirSync(dir,{recursive:true}).reduce((n,x)=>{const st=fs.statSync(path.join(dir,x));return n+(st.isFile()?st.size:0)},0)});
          save();last=t;
        }
        if(t>=duration)break;
        if(active){await api('state');await api(plan);rest();}
        await sleep(Math.min(duration-t,active?1000:60000));
      }
      return;
    }
    const cases={recall:()=>f.memory.recall({query:'车站',limit:10}),self:()=>{provider.markDirty();provider.text()},step:()=>provider.text()};
    for(const route of ['state','binding','logs','autonomy/status',plan,'self-inject']) cases[route]=()=>api(route);
    cases.settingsWrite=i=>api('self-inject',{patch:{enabled:!!(i%2)}});
    if(scale) cases.update=i=>f.memory.update('m0',{text:'虚构车站的第'+i+'班列车'});
    cases.maintain=()=>f.memory.maintain(Date.now());
    const events=Array.from({length:47*scale},(_,i)=>({ts:Date.now()-60000*i,role:i%2?'user':'assistant',text:'虚构车站'+i}));
    cases.roll=()=>f.window.roll(events);
    const nativePlan=()=>({...buildInjectionPlan({facade:f,paths,who:'',now:Date.now(),partsParam:'all',
      native:true,values:{injectMode:'cadence',injectEveryNWakes:4}}),selfContext:recentContext(f,'all',false)});
    cases.turnPlan=nativePlan;
    let previous='', receipt;
    for(const [i,label] of ['first','period','plain','plain','change','retry','context','reset'].entries()){
      if(scale&&label==='change')f.memory.update('m0',{text:'改名后的虚构车站'});
      if(scale&&label==='context')commit(claim('more'),{action:'progress',id,kind:'fragment',body:'薄雾巷站',nextStep:'再想一个',selfSummary:'我又写了一个站名'});
      if(label==='reset')hooks['session:lifecycle']({});
      const start=performance.now();
      const ack=await svc['memory.prepare']({memory,dshBase:base});
      const text=hooks.inject({memory,wakeNumber:label==='retry'?i:i+1})||'';
      if(label!=='change')ack?.();
      const ms=round(performance.now()-start);
      const delivery=selectDelivery(nativePlan(),label==='retry'?i:i+1,label==='reset'?undefined:receipt);
      assert.ok(delivery.text===text,'Bridge and turn differ at '+label);
      if(label!=='change' && delivery.text)receipt=delivery.receipt;
      provider.markDirty();
      const before=provider.peek().computes,local=provider.text();
      for(let j=0;j<5;j++)assert.equal(provider.text(),local);
      let prefix=0;
      while(prefix<local.length&&previous[prefix]===local[prefix])prefix++;
      set.sequence.push({label,bridgeChars:text.length,turnChars:delivery.text.length,ms,localChars:local.length,prefix,computes:provider.peek().computes-before});
      previous=local;
    }
    if(scale){
      const [first,period,plain,plain2,change,retry,context,reset]=set.sequence;
      assert(first.bridgeChars>0 && period.bridgeChars>0 && !plain.bridgeChars && !plain2.bridgeChars);
      assert(change.bridgeChars>0 && change.bridgeChars===retry.bridgeChars);
      assert(context.bridgeChars>0 && context.bridgeChars<reset.bridgeChars);
      assert(set.sequence.every(x=>x.computes===1));
    }
    for(const [name,fn] of Object.entries({...cases,claimCommit:rest})){
      const batches=[];
      for(let b=0;b<(smoke?1:3);b++){
        for(let i=0;i<(smoke?1:10);i++)await fn(i);
        const samples=[],server=[],bytes=[];
        const delay=monitorEventLoopDelay({resolution:1});
        delay.enable();await sleep(3);
        const cpu=process.cpuUsage();
        let peak=0;
        io={readFileSync:0,writeFileSync:0,statSync:0,readBytes:0,writeBytes:0};
        for(let i=0;i<(smoke?3:100);i++){
          const start=performance.now();
          const v=await fn(i);
          samples.push(round(performance.now()-start));
          if(v?.serverMs!=null){server.push(v.serverMs);bytes.push(v.bytes)}
          peak=Math.max(peak,process.memoryUsage.rss());
          await new Promise(r=>setImmediate(r));
        }
        const usage=process.cpuUsage(cpu);
        const batch={name,b,samples,server,bytes,io,peak,cpuUs:usage.user+usage.system,p50:p(samples,.5),p95:p(samples,.95)};
        io=null;await sleep(3);delay.disable();
        batch.maxDelayMs=round(delay.max/1e6);
        batches.push(batch);set.batches.push(batch);
      }
      console.log(scale,name,batches.map(x=>x.p95).join('/'));
    }
  }finally{server.closeAllConnections();server.close()}
}
try{
  for(const scale of soak?[1]:[0,1,5])await run(scale);
  report.end=new Date();save();
}finally{fs.rmSync(root,{recursive:true,force:true})}
