// Copied only into the disposable profile. Never call a configured provider.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';

export function observeSolitude(host,config,binding){
  const root=config.dataRoot;
  const start=path.join(root,'solitude-start');
  const timer=setInterval(async()=>{
    if(!fs.existsSync(start))return;
    clearInterval(timer);
    const report={calls:0,registered:0,events:0,persisted:0,tools:0,archiveChanges:0};
    let db,stage='setup';
    try{
      const {requestReflection}=await import('./lib/reflection-request.js');
      const persistence=host.get('sessionPersistence');
      const {createSolitude}=await import('./lib/solitude.js');
      const {createAutonomy}=await import('./lib/autonomy.js');
      const {chatSessionId}=binding.read();
      assert.ok(await persistence.stat(chatSessionId));
      db=new DatabaseSync(path.join(root,'state','chat-journal.sqlite'),{readOnly:true});
      const version=()=>db.prepare('PRAGMA data_version').get().data_version;
      const before=version();
      assert.equal(db.prepare('SELECT count(*) n FROM messages').get().n,4);
      const privateId=id=>typeof id==='string' && id.startsWith('reflect-');
      host.on('session/event',session=>{if(privateId(session.id))report.events++;});
      host.on('session/created',session=>{if(privateId(session.id))report.registered++;});
      host.on('agent/created',({agent})=>{if(privateId(agent.id))report.registered++;});
      const ids=new Set();
      const sessions={prepare:host.sessions.prepare.bind(host.sessions),get(id){
        if(privateId(id))ids.add(id);
        return host.sessions.get(id);
      }};
      async function check(){
        for(const id of ids){
          if(host.sessions.get(id)||host.agents.get(id))report.registered++;
          if(await persistence.stat(id))report.persisted++;
        }
      }
      const llm={async *stream(options){
        report.calls++;
        assert.equal(ids.size,report.calls);
        assert.equal(options.messages.length,1);
        assert.equal(options.messages[0].role,'user');
        assert.deepEqual(options.tools,[]);
        report.tools+=options.tools.length;
        await check();
        if(report.calls===2){
          yield {type:'tool-call-delta'};
          return;
        }
        yield {type:'text-delta',index:0,text:'{"action":"rest"}'};
        yield {type:'finish',reason:{kind:'stop'}};
      }};
      stage='scheduler';
      const fixture={sessions,llm,get:key=>host.get(key),agents:host.agents};
      let now=new Date(2026,4,1,10).getTime();
      const clock=()=>now;
      const autonomy=createAutonomy({binding,stateDir:path.join(root,'fixture-solitude'),clock});
      const worker=createSolitude({host:fixture,binding,autonomy,clock});
      autonomy.executor({mode:'run',revision:autonomy.status().revision,bindingRevision:binding.read().revision,confirm:true});
      now+=31*60000;
      await worker.tick();
      stage=worker.info().detail??worker.info().reason;
      assert.equal(worker.info().reason,'saved');
      stage='tool-rejection';
      await assert.rejects(requestReflection(fixture,{provider:'fixture',model:'demo'},
        {candidates:[],maxBody:100},new AbortController().signal),/bad_output/);
      stage='isolation';
      await new Promise(resolve=>setTimeout(resolve,300));
      await check();
      report.archiveChanges=version()-before;
    }catch(error){
      report.failure=error.detail??stage;
    }finally{
      db?.close();
      const file=path.join(root,'solitude-result.json');
      fs.writeFileSync(file+'.tmp',JSON.stringify(report));
      fs.renameSync(file+'.tmp',file);
    }
  },50);
  host.effect(()=>()=>clearInterval(timer));
}
