import fs from 'node:fs';
import path from 'node:path';
import {randomUUID} from 'node:crypto';

// Only imported by the temporary web profile. Never dispatch a model request.
export function probe(ctx,config){
  ctx.inject(['sessionController','workspaceRegistry','agents','sessions'],host=>{
    setTimeout(async()=>{
      const report={};
      const sessionId='reflect-'+randomUUID(),req={sessionId};
      const controller=host.sessionController;
      try{
        const start=performance.now();
        await controller.create({...req,cwd:config.dataRoot,agentPreset:'dfy-reflect'});
        report.createMs=performance.now()-start;
        const agent=host.agents.get(sessionId);
        report.attached=!!agent;
        report.preset=agent?.session.header.agentPreset;
        const assembly=await host.systemPrompt.assemble({scope:agent});
        report.tools=assembly.tools.length;
        report.memory=assembly.sections.some(s=>s.name==='dfy:memory');
        report.cancel=(await controller.cancel(req)).accepted;
        await host.workspaceRegistry.archiveSession(sessionId,{stopActivity:true});
        await new Promise(r=>setTimeout(r,500));
        report.archived=host.workspaceRegistry.archivedSessionIds.includes(sessionId);
        report.attachedAfterArchive=!!host.agents.get(sessionId);
        const guard=await import('../qq-agent-presets/reflect-tool-restrict.mjs');
        report.owned=[];
        for(let i=0;i<5;i++){
          const key='reflect-'+randomUUID();
          const handle=await host.agents.create({sessionId:key,meta:{cwd:config.dataRoot,agentPreset:'dfy-reflect'},
            setup:async local=>{await local.plugin(guard)}});
          const item={};
          try{
            item.tools=(await host.systemPrompt.assemble({scope:handle.agent})).tools.length;
            item.cancel=(await controller.cancel({sessionId:key})).accepted;
          }finally{await handle.dispose()}
          item.attached=!!host.agents.get(key);
          item.session=!!host.sessions.get(key);
          report.owned.push(item);
        }
      }catch(e){report.error=e.code||e.name;report.line=e.stack?.match(/m0-session.mjs:(\d+)/)?.[1]}
      fs.writeFileSync(path.join(config.dataRoot,'probe.json'),JSON.stringify(report));
    },1000);
  });
}
