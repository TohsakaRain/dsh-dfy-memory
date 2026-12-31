import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {pathToFileURL} from 'node:url';
import {setTimeout as wait} from 'node:timers/promises';

const digest=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const scope=b=>digest([b.grant,b.revision,b.chatSessionId]);

// Only called by isolated fixtures. The VM's OneBot and media download never use the network.
export async function verifyMedia({bridge,host,config,journal,rebind}){
  const {bridgeHarness}=await import(pathToFileURL(path.join(bridge,'scripts/audit-bridge-harness.mjs')));
  const key='private:123',wire=[];
  const image=Buffer.from('89504e470d0a1a0a00000000','hex');
  let outcome,offline=true,previous,drop=true;
  let gate;
  const h=await bridgeHarness({config:{plugins:{'memory-link':{enabled:true,chatJournal:true}}},
    globals:{safeFetchBuffer:async()=>({buffer:image}),fetch:async(url,init)=>{
      assert.ok(url.endsWith('/send_private_msg'));
      const {message,user_id}=JSON.parse(init.body);
      assert.equal(user_id,123);
      const id=100+wire.push(message);
      if(gate){gate.started.resolve();await gate.release.promise;}
      if(outcome==='unknown')throw Error('fixture timeout');
      return {ok:true,json:async()=>outcome==='failed'?{status:'failed',retcode:1}:
        {status:'ok',retcode:0,data:{message_id:id}}};
    }}});
  const read=()=>{
    const db=new DatabaseSync(journal,{readOnly:true});
    try{
      assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check,'ok');
      return db.prepare("SELECT rowid,id,scope,status,platform,refs FROM qq WHERE direction='out' AND text='' ORDER BY rowid")
        .all().map(r=>({...r}));
    }finally{db.close();}
  };
  try{
    const dir=path.join(h.temp,'state','dfy-private');
    fs.mkdirSync(dir,{recursive:true});
    h.setMode('reserved2');
    function sync(){
      const b=JSON.parse(fs.readFileSync(config.bindingFile));
      h.state.sessions[key]=b.chatSessionId;
      h.state.sessionPolicies[key]=h.sessionPolicy(key);
      fs.writeFileSync(path.join(dir,'binding.json'),JSON.stringify(b));
      return scope(b);
    }
    const old=sync();
    h.getSocialV2State(key);
    h.api.resolveBase=()=>host.resolveBase();
    h.api.doFetch=async(url,init)=>{
      if(offline || !url.endsWith('/chat-qq'))throw Error('fixture offline');
      const res=await host.doFetch(url,init);
      if(res.ok && drop){
        previous={url,init};
        drop=false;
        throw Error('lost media acknowledgement');
      }
      return res;
    };
    async function drain(){
      offline=false;
      for(let i=0;i<100 && h.chatOutbox.count();i++){
        await h.chatOutbox.flush();
        await wait(10);
      }
      assert.equal(h.chatOutbox.count(),0);
    }
    const png=path.join(h.temp,'fixture.png'),voice=path.join(h.temp,'fixture.mp3');
    fs.writeFileSync(png,Buffer.concat([image,Buffer.of(1)]));
    fs.writeFileSync(voice,Buffer.alloc(512,1));
    const sticker=()=>h.sendStickerV2(key,'fixture-sticker',{replyToMessageId:-22});
    const picture=()=>h.sendGeneratedImageV2(key,png);
    const audio=()=>h.sendVoiceV2(key,voice,{guard:true});
    const expected=[];
    await assert.rejects(h.sendGeneratedImageV2(key,voice));
    assert.equal(h.chatOutbox.count(),0);
    for(const [send,types] of [[sticker,['reply','image']],[picture,['image']],[audio,['record']]]){
      for(outcome of ['sent','failed','unknown']){
        if(outcome==='sent')await send();
        else await assert.rejects(send());
        assert.equal(wire.length,expected.length+1);
        assert.deepEqual(wire.at(-1).map(p=>p.type),types);
        expected.push(outcome);
      }
    }
    assert.equal(h.chatOutbox.count(),9);
    await drain();
    assert.ok(previous);
    const rows=read();
    assert.deepEqual(rows.map(r=>r.status),expected);
    for(const [i,r] of rows.entries()){
      assert.equal(r.scope,old);
      assert.equal(r.platform,r.status==='sent'?digest(['platform',old,'out',String(i+101)]):null);
      assert.deepEqual(JSON.parse(r.refs),wire[i].map(p=>p.type+':'+digest(p.data)));
    }
    console.log('A3 media: 9 attempts, 3 sent, 3 failed, 3 unknown, exact references after lost ACK');
    async function holdPicture(){
      gate={started:Promise.withResolvers(),release:Promise.withResolvers()};
      outcome='sent';
      const pending=picture();
      await Promise.race([gate.started.promise,pending.then(()=>assert.fail('missing in-flight send'))]);
      return async()=>{
        gate.release.resolve();
        await pending;
        gate=null;
      };
    }
    const confirm=await holdPicture();
    await drain();
    const unknown=read();
    assert.deepEqual(unknown.slice(0,-1),rows);
    assert.equal(unknown.at(-1).status,'unknown');
    assert.equal(unknown.at(-1).platform,null);
    await confirm();
    await drain();
    const confirmed=read();
    assert.deepEqual(confirmed,[...rows,{...unknown.at(-1),status:'sent',
      platform:digest(['platform',old,'out','110'])}]);
    console.log('A3 late receipt: persisted unknown updated once, no additional row');
    offline=true;
    const retire=await holdPicture();
    assert.equal(h.chatOutbox.count(),1);
    await rebind();
    const next=sync();
    assert.notEqual(next,old);
    assert.equal((await host.doFetch(previous.url,previous.init)).status,403);
    await retire();
    await drain();
    assert.deepEqual(read(),confirmed);
    await picture();
    await drain();
    const after=read();
    assert.deepEqual(after.slice(0,-1),confirmed);
    assert.equal(after.at(-1).scope,next);
    assert.equal(after.at(-1).platform,digest(['platform',next,'out','112']));
    assert.equal(after.at(-1).status,'sent');
    assert.equal(wire.length,12);
    console.log('A3 rebind: old replay 403, retired attempt and late receipt isolated, new scope 1 sent');
  }finally{gate?.release.resolve();await h.close();}
}
