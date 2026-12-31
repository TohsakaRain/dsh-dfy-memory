// Loaded only from the disposable plugin copy made by verify-dsh-profile.
import fs from 'node:fs';
import path from 'node:path';
import {randomUUID} from 'node:crypto';

export function probe(ctx,config) {
  ctx.inject(['sessionController','workspaceRegistry','sessionPersistence','agents','sessions'],host=>{
    setTimeout(async()=>{
      const report={};
      try {
        const load=name=>import(new URL('./lib/'+name+'.js',import.meta.url));
        const {createBinding}=await load('session-binding');
        const {createAutonomy}=await load('autonomy');
        const {createSolitude}=await load('solitude');
        const id='fixture-'+randomUUID();
        // Only the synthetic bound chat needs a writer. Private requests below
        // use the plugin's normal, detached session constructor.
        const meta={cwd:config.dataRoot};
        const data=await host.get('sessionData')?.create(id,meta);
        const session=data?host.sessions.prepare(data,{mode:'create'}):host.sessions.prepare(id,{meta});
        const writer=data??await host.sessionPersistence.create(session.header);
        const detach=host.sessions.enter(session);
        try {
          host.sessions.announce(session);
          session.append('turn/start',{turn:1});
          session.append('step/start',{turn:1,step:1});
          session.append('request/header',{reason:'initial',header:{config:{provider:'fixture',model:'previous'}}});
          session.append('step/end',{turn:1,step:1});
          session.append('turn/end',{turn:1,reason:{kind:'completed'}});
          session.append('model/selection',{provider:'fixture',model:'pending'});
          // Live events already flow through the 0.4 persistence listener.
          // SessionData.flush is only for the prefix buffered before entry.
          if(!data)await writer.flush();
        } finally {detach();await writer.close();}
        report.unloaded=!host.sessions.get(id) && !host.agents.get(id);
        report.persisted=!!(await host.sessionPersistence.stat(id));
        const stateDir=path.join(config.dataRoot,'stored-fixture');
        const binding=createBinding({bindingFile:path.join(stateDir,'binding.json')});
        binding.change(id,0);
        let now=new Date(2026,1,1,10).getTime();
        const clock=()=>now;
        const autonomy=createAutonomy({stateDir,binding,clock});
        autonomy.executor({mode:'run',confirm:true,bindingRevision:1,revision:0});
        const llm={async *stream(route){
          report.selected=route.provider==='fixture' && route.model==='previous' && route.tools?.length===0;
          yield {type:'text-delta',index:0,text:'{"action":"rest"}'};
          yield {type:'finish',reason:{kind:'stop'}};
        }};
        const worker=createSolitude({host:{sessions:host.sessions,agents:host.agents,get:key=>host.get(key),llm},
          stored:()=>host,binding,clock,autonomy});
        now+=31*60000;
        await worker.tick();
        report.saved=worker.info().reason==='saved' && autonomy.status().last==='rest';
        if(!report.saved)report.failure=worker.info().detail??worker.info().reason;
        report.stillUnloaded=!host.sessions.get(id) && !host.agents.get(id);
      } catch(error) {
        report.error=error.code||error.name;
        report.cause=error.cause?.code;
        report.line=error.stack?.match(/verify-stored-route.mjs:(\d+)/)?.[1];
      }
      fs.writeFileSync(path.join(config.dataRoot,'stored-check.json'),JSON.stringify(report));
    },1000);
  });
}
