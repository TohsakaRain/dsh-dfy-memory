// Explicitly opt in. Use only a new fictional role, local test ledger and fresh DSH sessions.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import {randomUUID} from 'node:crypto';
import {createAutonomy} from '../lib/autonomy.js';
import {createBinding} from '../lib/session-binding.js';

const root=process.env.TEST_QQ_BRIDGE;
const dir=process.env.DFY_TEST_RUN;
const target=Number(process.argv[2]);
assert.ok(root && dir && path.dirname(path.resolve(dir))===path.resolve(os.tmpdir()) &&
  /^dfy-r4-[a-f0-9-]+$/.test(path.basename(dir)) && Number.isInteger(target) && target>=1 && target<=3);
assert.ok(fs.lstatSync(dir).isDirectory());
const load=file=>import(pathToFileURL(path.join(root,file)));
const {NodeApiClient,unwrap}=await load('src/dsh-client.js');
const {discoverDshBaseUrl}=await load('src/dsh-endpoint.js');
const {createRunner}=await load('src/core/autonomy-runner.mjs');
const base=await discoverDshBaseUrl();
assert.match(base,/^http:\/\/127\.0\.0\.1:\d+$/);
const api=new NodeApiClient(base,15000);
const preset='dfy-reflect';
assert.ok(unwrap(await api.agentPresets.list({}),'presets').presets.some(p=>p.id===preset));
const binding=createBinding({bindingFile:path.join(dir,'binding.json')});
if(!binding.read().chatSessionId)binding.change('fixture-r4',0);
assert.equal(binding.read().chatSessionId,'fixture-r4');
let now;
const local=createAutonomy({binding,stateDir:dir,clock:()=>now});
if(process.argv.includes('--seed') && local.overview().history.length===0){
  // Synthetic setup only. This creates a candidate without calling a model.
  now=new Date(2025,11,31,10).getTime();
  const c=local.claim({requestId:randomUUID(),personaId:'default'});
  local.commit({attemptId:c.attemptId,personaId:'default',revision:c.revision,
    decision:{action:'propose',title:'会移动的灯塔',purpose:'试写微型童话',nextStep:'想想灯塔为什么要离开海岸'}});
}
const cwd=path.join(dir,'fiction');
fs.mkdirSync(cwd,{recursive:true});
const workspaceId=unwrap(await api.workspace.create({path:cwd}),'workspace').workspace.workspaceId;
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
let active,runner,controller,ready,usage;
const pump=(async()=>{
  for await(const {payload:f} of api.events.mux({})){
    if(!active||f.sessionId!==active)continue;
    if(f.type==='session/snapshot')ready=true;
    if(f.type==='session/event'){
      const e=f.event;
      if(e.type.startsWith('tool/'))controller.abort();
      if(e.data?.usage)usage.push(Object.fromEntries(Object.entries(e.data.usage).filter(([k,v])=>typeof v==='number'||k==='model')));
      if(e.type==='turn/end')console.log('turn',e.data.reason?.kind);
    }
    runner.accept(f);
  }
})().catch(()=>controller?.abort());
async function run(i){
  now=new Date(2026,0,i===3?2:1,i===2?15:9).getTime();
  const marker=path.join(dir,'round-'+i);
  if(fs.existsSync(marker))return;
  const sessionId='reflect-'+randomUUID();
  const claim=local.claim({requestId:randomUUID(),personaId:'default'});
  assert.ok(claim.eligible);
  const attempt={attemptId:claim.attemptId,personaId:'default',revision:claim.revision};
  controller=new AbortController();
  ready=false;usage=[];
  const timeout=setTimeout(()=>controller.abort(),90000);
  let created=false;
  try{
    runner=createRunner({
      async create(){
        const s=unwrap(await api.sessions.create({workspaceId,sessionId,agentPreset:preset}),'create');
        assert.equal(s.sessionId,sessionId);
        created=true;
        active=sessionId;
        unwrap(await api.sessions.selectModel({sessionId,provider:'deepseek-account',model:'deepseek-flash'}),'model');
        return sessionId;
      },
      async follow(id){
        api.events.follow(id);
        for(let j=0;j<100&&!ready;j++)await sleep(100);
        assert.ok(ready,'snapshot timeout');
      },
      prompt(id,text){
        fs.writeFileSync(marker,id,{flag:'wx'});
        console.log('prompt',i,'candidates',claim.candidates.length);
        return api.sessions.prompt({sessionId:id,mode:'queue',content:[{type:'text',text}]});
      },
      close:id=>api.events.forget(id)
    });
    const decision=await runner.run({
      role:'虚构角色小岚，爱写微型童话，最近对一座会移动的灯塔有点好奇。凭自己的兴趣选择，不必取悦任何人。',
      interests:claim.interests,candidates:claim.candidates,maxBody:claim.maxBody,
      feelings:['好奇，精力充足','平静，想安静地写一会儿','今天有点疲惫，可以休息'][i-1]
    },controller.signal);
    console.log('usage',JSON.stringify(usage));
    const receipt=local.commit({...attempt,decision});
    assert.deepEqual(local.commit({...attempt,decision}),receipt);
    console.log('saved',receipt.outcome,'entries',local.overview().recent.length);
  }catch(e){
    local.abort({...attempt,reasonCode:e.code==='invalid'||e.message==='bad_output'?'bad_output':'unavailable'});
    throw e;
  }finally{
    clearTimeout(timeout);
    active=null;
    if(created){
      try{await api.stopSessionWork(sessionId);}finally{
        unwrap(await api.workspace.archiveSession({sessionId}),'archive');
        console.log('archived',i);
      }
    }
  }
}
try{
  for(let i=1;i<=target;i++)await run(i);
  process.exit(0);
}catch(e){
  console.error(e.name,e.code,String(e.message).split('\n')[0].slice(0,125));
  process.exit(1);
}
