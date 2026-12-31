// Called only inside the disposable desktop rehearsal after the A5 comparison.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {createHash,randomUUID} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {setTimeout as wait} from 'node:timers/promises';
import {createBinding} from '../lib/session-binding.js';
import {openChatJournal} from '../lib/chat-journal.js';
import {openCutover} from './a5-cutover.mjs';
import {mockIssuer} from './a5-evidence.mjs';

const digest=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
function rows(file){
  const db=new DatabaseSync(file,{readOnly:true});
  try{
    assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check,'ok');
    return db.prepare('SELECT id,platform,status FROM qq ORDER BY rowid').all();
  }finally{db.close();}
}

export async function verifyStream({lib,config,journal,active}){
  const {bridgeHarness}=await lib('scripts/audit-bridge-harness.mjs');
  const {openOutbox}=await lib('src/chat-outbox.js');
  const binding=createBinding(config),memory=active.memory,key='private:123';
  const scope=digest([memory.grant,memory.revision,memory.sessionId]);
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'dfy-a5-cut-'));
  const file=path.join(dir,'legacy.sqlite'),before=rows(journal);
  const paused=Promise.withResolvers(),gaps=[];
  let h,legacy,cut,gate,sends=0,lost=false;
  try{
    h=await bridgeHarness({config:{plugins:{'memory-link':{enabled:true,chatJournal:true}}},
      globals:{
        openOutbox:args=>openOutbox({...args,file:path.join(dir,'pending.sqlite'),captureOrder:true,
          gap:r=>gaps.push(r),submit:async(...batch)=>{
            await paused.promise;
            const result=await cut.submit(...batch);
            if(!lost){lost=true;throw Error('fixture ACK loss');}
            return result;
          }}),
        fetch:async url=>{
          assert.ok(url.endsWith('/send_private_msg'));
          const message_id=++sends===3?8002:8000+sends;
          gate.started.resolve();
          await gate.release.promise;
          return {ok:true,json:async()=>({status:'ok',retcode:0,data:{message_id}})};
        }
      }});
    legacy=openChatJournal({binding,file,evidenceOnly:true});
    const issuer=mockIssuer();
    cut=openCutover({dir,binding,authority:issuer.publicKey,legacy:legacy.receive,journal:async({events})=>{
      const batch=randomUUID(),peer=createHash('sha256').update(key).digest('hex');
      const ack=await active.link.submitChat(memory,{batch,peer,events});
      assert.equal(ack.batch,batch);
      return ack.results;
    }});
    h.setMode('reserved2');
    h.state.sessions[key]=memory.sessionId;
    h.state.sessionPolicies[key]=h.sessionPolicy(key);
    const state=path.join(h.temp,'state','dfy-private');
    fs.mkdirSync(state,{recursive:true});
    fs.copyFileSync(config.bindingFile,path.join(state,'binding.json'));
    h.getSocialV2State(key);
    h.socialV2.paused=true;
    async function incoming(first,last){
      for(let i=first;i<=last;i++)await h.handleIncoming('private',123,{
        user_id:123,message_id:9000+i,message:[{type:'text',data:{text:'same'}}]
      },h.cfg);
    }
    async function cross(phase){
      gate={started:Promise.withResolvers(),release:Promise.withResolvers()};
      h.socialV2.paused=false;
      const pending=h.sendMessagesV2(key,['same'],[]);
      await Promise.race([gate.started.promise,pending.then(()=>assert.fail('send not started'))]);
      h.socialV2.paused=true;
      cut.advance(phase);
      await incoming(phase*24+1,(phase+1)*24);
      gate.release.resolve();
      await pending;
    }
    await incoming(1,24);
    await cross(1);
    await cross(2);
    h.socialV2.paused=false;
    await h.sendMessagesV2(key,['same'],[]);
    h.socialV2.paused=true;
    await incoming(20,52);
    paused.resolve();
    await incoming(73,96);
    for(let i=0;i<100 && h.chatOutbox.count();i++){
      await h.chatOutbox.flush();
      await wait(10);
    }
    assert.equal(h.chatOutbox.count(),0);
    assert.equal(sends,3);
    assert.equal(h.calls.prompts.length,0);
    assert.deepEqual(gaps,['unavailable','conflict']);
    assert.equal(cut.conflicts().length,1);
    const [{ticket}]=cut.conflicts();
    assert.equal(rows(file).length,73);
    const proof=issuer.issue(ticket,8003,Date.now());
    await assert.rejects(cut.recover(ticket,{...proof,platform:'8004'}),/evidence/);
    assert.equal(await cut.recover(ticket,proof),'inserted');
    assert.equal(sends,3);
    const after=rows(journal),old=rows(file),fresh=after.slice(before.length);
    assert.deepEqual(after.slice(0,before.length),before);
    assert.equal(old.length,74);
    assert.equal(fresh.length,25);
    assert.equal(new Set([...old,...fresh].map(r=>r.id)).size,99);
    for(let i=1;i<=96;i++){
      const expected=i>24 && i<=48?fresh:old;
      assert.ok(expected.some(r=>r.status==='received' && r.platform===digest(['platform',scope,'in',String(9000+i)])));
    }
    for(const [set,id] of [[old,'8001'],[fresh,'8002'],[old,'8003']])
      assert.ok(set.some(r=>r.status==='sent' && r.platform===digest(['platform',scope,'out',id])));
    console.log('A5 desktop cutover: 96 inbound, 33 replays, 2 delayed receipts, 1 repaired, 74 legacy / 25 journal, queue empty');
  }finally{
    paused.resolve();gate?.release.resolve();
    await h?.close();
    cut?.close();legacy?.close();
    fs.rmSync(dir,{recursive:true,force:true});
  }
}
