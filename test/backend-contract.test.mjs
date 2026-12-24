import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {Readable} from 'node:stream';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as plugin from '../index.js';
import * as web from '../lib/webapi.mjs';

test('M2 preserves both public ESM entry points',()=>{
  assert.deepEqual(Object.keys(plugin).sort(),[
    'DEFAULT_DATA_ROOT','apply','createMemoryFacade','describePaths','inject','name',
    'registerTools','resolvePaths','wireSelfInject',
  ]);
  assert.deepEqual(Object.keys(web).sort(),[
    'SUBDIRS','collectState','handleApi','listDir','listDrives','looksLikeBridgeConfig',
    'moveDataRoot','openInFileManager','patchBridgeConfig','probeDataRoot','readBridgeConfig','relateDirs',
  ]);
});

function tools(readOnlyTools,facade={},trace){
  const specs=[];
  const names=plugin.registerTools({tools:{register:spec=>specs.push(spec)}},facade,undefined,{readOnlyTools},null,trace);
  assert.deepEqual(names,specs.map(s=>s.name));
  return specs;
}

// 76d2cfc 的 DSH 可见定义，包含顺序、描述、参数和输出 schema，不含执行函数。
for(const [readOnly,count,sha] of [
  [false,49,'9ed874339be0e835e113d8b03ec891ce694c9dd480df3ece9b38d4d869fecded'],
  [true,17,'97ec44c80f933fdbe79257b1254589eb28eb5591750b015ba70bc22bbfd5ba9e'],
]){
  test('unchanged tool definitions, readOnly='+readOnly,()=>{
    const specs=tools(readOnly);
    assert.equal(specs.length,count);
    assert.equal(new Set(specs.map(s=>s.name)).size,count);
    assert.equal(createHash('sha256').update(JSON.stringify(specs)).digest('hex'),sha);
  });
}

test('intention still reports the decision without recording the input',async()=>{
  const logs=[];
  const specs=tools(false,{autonomy:{chat:()=>({created:true})}},(event,data)=>logs.push({event,data}));
  const result=await specs.find(t=>t.name==='dfy_intention').execute({action:'spark',title:'fixture-only'});
  assert.equal(JSON.parse(result.message).created,true);
  assert.equal(logs.filter(x=>x.event==='decision'&&x.data.created).length,1);
  assert.ok(!JSON.stringify(logs).includes('fixture-only'));
});

test('panel admission precedes dispatch, invalid directories never reach the shell',async t=>{
  const dataRoot=fs.mkdtempSync(path.join(os.tmpdir(),'dfy-contract-'));
  t.after(()=>fs.rmSync(dataRoot,{recursive:true,force:true}));
  let reads=0;
  async function request(route,admission,body){
    const req=Readable.from(body?[Buffer.from(JSON.stringify(body))]:[]);
    Object.assign(req,{socket:{remoteAddress:'127.0.0.1'},headers:{'content-type':'application/json'},method:body?'POST':'GET'});
    const res={setHeader(){},end(text){this.body=JSON.parse(text)}};
    const hub={panelAdmission:()=>admission,describe:()=>({dataRoot}),
      binding:{read:()=>({chatSessionId:null}),status:()=>({bound:false})},
      listSessions:async()=>{reads++;return []}};
    const url=new URL('/api/dfy-memory/panel/'+route,'http://localhost');
    assert.equal(await web.handleApi(req,res,url,{}, {},hub),true);
    return res;
  }
  assert.equal((await request('binding',403)).statusCode,403);
  assert.equal(reads,0);
  assert.equal((await request('binding','accepted')).body.available,true);
  assert.equal(reads,1);
  assert.equal((await request('open','accepted',{path:path.join(dataRoot,'missing')})).statusCode,400);
  assert.equal((await request('unknown','accepted')).statusCode,404);
});
