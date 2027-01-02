import fs from 'node:fs';
import path from 'node:path';
import {openChatJournal} from './chat-journal.js';

export function listenChat({host,binding,file,trace,chatQQOwner,chatHandoff,directFallback=false,pureDsh}) {
  let live=true, paused=false, current, timer, floor, delay=250;
  function close(finish=false){
    const old=current;
    current=undefined;
    if(!old)return;
    try {
      // Disposal can race the deferred turn/end flush. The journal rechecks authorization.
      if(finish)old.journal.flush?.();
    } catch {trace?.('chat-journal',{result:'error',reason:'resume-on-load'});}
    try {old.journal.close();} catch {trace?.('chat-journal',{result:'error',reason:'close'});}
  }
  function schedule(ms=0){
    if(!live || timer)return;
    timer=setTimeout(()=>{
      timer=undefined;
      sync();
    },ms);
    timer.unref?.();
  }
  function acquire(write=false){
    const bound=binding.read();
    const id=bound.chatSessionId;
    const agent=id && host.agents.get(id);
    const session=agent?.session;
    if(current && (current.grant!==bound.grant || current.agent!==agent || current.session!==session))close();
    if(!id || !bound.grant || (agent && !binding.authorize(agent)))return;
    if(!current && (agent || write || chatHandoff?.revision===bound.revision)){
      fs.mkdirSync(path.dirname(file),{recursive:true,mode:0o700});
      // Bridge may register before the first prompt creates an agent.
      const journal=openChatJournal({binding,file,agent,chatQQOwner,chatHandoff,directFallback,pureDsh,evidenceOnly:!agent,
        initialSeq:floor?.grant===bound.grant?floor.seq:0});
      if(journal)current={grant:bound.grant,agent,session,journal};
    }
    return current;
  }
  function sync(){
    if(!live || paused)return;
    try {
      const entry=acquire();
      if(entry?.session && entry.seq!==entry.session.seq){
        const seq=entry.session.seq;
        const batch=entry.journal.flush();
        if(batch?.more)schedule();
        else if(batch)entry.seq=seq;
      }
      delay=250;
    } catch {
      trace?.('chat-journal',{result:'error',reason:'retry'});
      schedule(delay);
      delay=Math.min(delay*2,30000);
    }
  }
  const unsubscribe=binding.subscribe(()=>{
    clearTimeout(timer);
    timer=undefined;
    floor=undefined;
    try {
      close();
      const {chatSessionId:id,grant}=binding.read();
      const agent=id && host.agents.get(id);
      if(agent && binding.authorize(agent))floor={grant,seq:agent.session.seq};
    } catch {trace?.('chat-journal',{result:'error',reason:'detach'});}
    sync();
  });
  host.on('agent/created',({agent})=>{
    if(agent.id===binding.read().chatSessionId)schedule();
  });
  host.on('agent/disposed',({agent})=>{
    if(agent && agent===current?.agent)close(true);
  });
  host.on('session/event',(session,event)=>{
    if(event.type!=='user/message' && event.type!=='turn/end')return;
    if(session===current?.session){
      try{current.journal.invalidate?.();}catch{}
    }
    if(session===current?.session || session.id===binding.read().chatSessionId)schedule();
  });
  // Recover missed announcements and external binding changes without opening a session.
  const check=setInterval(()=>{
    if(!timer)sync();
  },30000);
  check.unref?.();
  sync();
  return {
    preview(options){
      if(!live)return null;
      return acquire()?.journal.preview?.(options)??null;
    },
    reconcile(date){
      if(!live)return null;
      return acquire()?.journal.reconcile?.(date)??null;
    },
    receive(batch){
      if(!live || binding.read().grant!==batch.grant)return null;
      return acquire(true)?.journal.receive(batch);
    },
    register(evidence){
      if(!live || binding.read().grant!==evidence.grant)return false;
      const entry=acquire(true);
      const saved=entry?.journal.register(evidence);
      if(saved){
        // Late registration can rewind the checkpoint even with no new host events.
        entry.seq=undefined;
        schedule();
      }
      return !!saved;
    },
    pause(value=true){
      paused=!!value;
      if(paused){
        clearTimeout(timer);
        timer=undefined;
        try{close(true);}catch{}
      }else{
        floor=undefined;
        sync();
      }
    },
    stop(){
      live=false;
      unsubscribe();
      clearInterval(check);
      clearTimeout(timer);
      close(true);
    }
  };
}
