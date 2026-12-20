import assert from 'node:assert/strict';
import {Readable} from 'node:stream';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createMemoryFacade,resolvePaths} from '../index.js';
import {createBinding} from '../lib/session-binding.js';
import {handleApi} from '../lib/webapi.mjs';

const dir=fs.mkdtempSync(path.join(os.tmpdir(),'dfy-demo-'));
try{
  for(const key of Object.keys(process.env)) if(key.startsWith('DFY_')) delete process.env[key];
  const binding=createBinding({bindingFile:path.join(dir,'binding.json')});
  binding.change('demo',0);
  const paths=resolvePaths({dataRoot:dir});
  let time=new Date(2026,0,1,9).getTime();
  const start=()=>createMemoryFacade(paths,{binding,clock:()=>time});
  let f=start();
  const call=async(action,body)=>{
    const req=Readable.from([Buffer.from(JSON.stringify({personaId:'default',...body}))]);
    req.method='POST';req.socket={remoteAddress:'127.0.0.1'};
    req.headers={'content-type':'application/json','x-dfy-session':'demo','x-dfy-revision':'1','x-dfy-grant':binding.read().grant};
    let response;
    const res={setHeader(){},end(raw){response=JSON.parse(raw)}};
    await handleApi(req,res,new URL('http://localhost/api/dfy-memory/autonomy/'+action),f,paths,{binding});
    assert.equal(res.statusCode,200,JSON.stringify(response));
    return response;
  };
  const run=async (hours,decision)=>{
    time+=hours*3600000;
    const c=await call('claim',{requestId:'demo-'+time});
    if(!c.eligible){console.log(c.reason);return c;}
    const body={attemptId:c.attemptId,revision:c.revision,decision};
    const result=await call('commit',body);
    assert.deepEqual(await call('commit',body),result);
    console.log(result.outcome,result.entryId?f.autonomy.entry(result.entryId).body:'');
    return result;
  };
  const {intentionId:id}=await run(0,{action:'propose',title:'夜班车站',interest:'虚构交通',purpose:'用地名写一段故事',nextStep:'想三个站名'});
  await run(4,{action:'progress',id,kind:'fragment',body:'旧邮局、薄雾巷、末班桥。',nextStep:'补写末班桥'});
  assert.equal((await run(4,{action:'rest'})).reason,'daily-limit');
  f=start();
  await run(16,{action:'finish',id,kind:'fragment',body:'末班桥，过桥以后只停两站。'});
  await run(4,{action:'rest'});
  const {entries,attempts,open}=f.autonomy.status();
  assert.deepEqual([entries,attempts,open],[2,4,0]);
  console.log({entries,attempts,open});
}finally{fs.rmSync(dir,{recursive:true,force:true});}
