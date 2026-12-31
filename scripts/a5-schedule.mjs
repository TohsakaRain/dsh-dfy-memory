// Only the disposable rehearsal composes the host maintenance tick with A5.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {createHash} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {dayOf} from '../lib/chatlog.js';
import {createMaintenance} from '../lib/maintenance.js';
import {resolvePaths} from '../lib/data-paths.js';
import {createMemoryFacade} from '../lib/memory-facade.js';
import {read,save} from '../lib/checkpoint.js';
import {readWindowFile,summarizeDay} from '../lib/window.js';

export function rehearsalSchedule({dir,binding,clock=Date.now,tuning,cut,retireWhenDue=false,
  draft,observe=()=>{},trace,readOnly=false}){
  const root=fs.realpathSync(dir);
  if(path.dirname(root)!==fs.realpathSync(os.tmpdir()) || !/^dfy-a5-(cut-)?[\w-]+$/.test(path.basename(root)))
    throw Error('Expected A5 fixture');
  const dataRoot=path.join(root,'scheduled');
  const paths=resolvePaths({dataRoot});
  if(Object.values(paths).some(p=>typeof p==='string' && p!==dataRoot && !p.startsWith(dataRoot+path.sep)))
    throw Error('External path in fixture');
  const facade=createMemoryFacade(paths,{binding,chatJournal:true});
  const {grant,revision,chatSessionId}=binding.read();
  const scope=createHash('sha256').update(JSON.stringify([grant,revision,chatSessionId])).digest('hex');
  let stop;
  const active=()=>grant && binding.read().grant===grant && tuning().values.lifecycleEnabled &&
    ['plugin-dsh','plugin-qq'].includes(tuning().values.maintenanceMode);
  const task=createMaintenance({stateDir:paths.stateDir,binding,clock,tuning,trace,readOnly,
    chatJournal:true,facade:{window:facade.window,memory:{maintain(now){
      if(!active())return {disabled:true};
      const result=facade.memory.maintain(now);
      if(result.disabled || !active())return {disabled:true};
      const deleted=[];
      if(draft)for(const date of closedDays(now)){
        if(writeDraft(date,now)==='review-deletion')deleted.push(date);
      }
      if(!active())return {disabled:true};
      const status=cut?.maintain({retireWhenDue})??{action:'preview'};
      if(status.action==='retired')stop?.();
      observe(deleted.length?{...status,deleted}:status);
      return result;
    }}}});

  function closedDays(now){
    const file=path.join(root,'journal.sqlite');
    const stat=fs.lstatSync(file);
    if(!stat.isFile() || stat.nlink!==1)throw Error('Unsafe fixture journal');
    const db=new DatabaseSync(file,{readOnly:true});
    try{
      const today=dayOf(now);
      const dates=db.prepare(`SELECT day FROM messages WHERE scope=? AND day<?
        UNION SELECT day FROM qq WHERE scope=? AND day<? ORDER BY day`).all(scope,today,scope,today);
      // A day can disappear from both tables after explicit deletion.
      const days=new Set(dates.map(row=>row.day));
      for(const file of fs.readdirSync(paths.stateDir)){
        if(/^\d{4}-\d{2}-\d{2}\.json$/.test(file) && file.slice(0,10)<today)
          days.add(file.slice(0,10));
      }
      return [...days].sort();
    }finally{db.close();}
  }
  function writeDraft(date,now){
    if(!/^\d{4}-\d{2}-\d{2}$/.test(date))throw Error('Invalid fixture date');
    const file=path.join(paths.stateDir,date+'.json');
    const previous=read(file);
    const view=draft.preview(previous.fingerprint?previous:undefined,{date,now});
    if(!view || !active())throw Error('Inactive fixture');
    if(!['initial','pending-update'].includes(view.summary))return view.summary;
    const {checkpoint,input}=view;
    if(!/^[0-9a-f]{64}$/.test(checkpoint.fingerprint))throw Error('Invalid fixture fingerprint');
    const ctxDir=path.join(paths.stateDir,'drafts',checkpoint.fingerprint);
    // A committed draft survives an interrupted checkpoint. Never overwrite
    // an earlier version, and never advance the cursor on a failed readback.
    const digest=text=>createHash('sha256').update(text).digest('hex');
    const intent=path.join(ctxDir,'intent.json');
    const stored=readWindowFile(ctxDir,date,'summary');
    if(!stored){
      const text=draft.model(input)?.trim();
      if(!text || text.length>6000 || !active())throw Error('Invalid fixture draft');
      fs.mkdirSync(ctxDir,{recursive:true});
      save(intent,{version:1,digest:digest(text)});
      summarizeDay({ctxDir,day:date,text});
    }
    const body=readWindowFile(ctxDir,date,'summary')?.text?.trim();
    if(!body || digest(body)!==read(intent).digest || !active())
      throw Error('Unverified fixture draft');
    save(file,checkpoint);
  }
  return {stateDir:paths.stateDir,start(){
    if(!stop)stop=task.start();
    return ()=>{stop?.();stop=null;};
  }};
}
