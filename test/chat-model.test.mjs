import test from 'node:test';
import assert from 'node:assert/strict';
import {Readable} from 'node:stream';
import {handleApi} from '../lib/webapi.mjs';

test('retired model endpoints cannot read or change DSH selections',async()=>{
  const hub={binding:{read:()=>({chatSessionId:'fixture',revision:1,grant:'temporary'})},
    panelAdmission:()=>'accepted',modelHost:()=>assert.fail('unexpected model access')};
  for(const method of ['GET','POST'])for(const prefix of ['panel/','']){
    const req=Object.assign(Readable.from([]),{method,socket:{remoteAddress:'127.0.0.1'},
      headers:{'content-type':'application/json','x-dfy-session':'fixture','x-dfy-revision':'1','x-dfy-grant':'temporary'}});
    const res={setHeader(){},end(){}};
    await handleApi(req,res,new URL('http://localhost/api/dfy-memory/'+prefix+'chat-model'),{},{},hub);
    assert.equal(res.statusCode,prefix?404:403);
  }
});
