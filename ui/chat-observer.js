import {chatOrigin} from './api/settings.js';

// Track local echoes only. Never retain a DSH session or inspect transcript text.
export function observeChat(ctx,request=chatOrigin,win=window){
  let active, stopped=false, refreshTimer, refreshing, delay=500;
  const key='dfy.pendingOrigins.v1';
  function save(){
    try {
      if(active?.queue.size)win.sessionStorage.setItem(key,JSON.stringify({
        scope:active.scope,ids:[...active.queue]
      }));
      else win.sessionStorage.removeItem(key);
    } catch { /* Memory queue remains usable without browser storage. */ }
  }
  function detach(){
    const old=active;
    active=undefined;
    old?.sending?.abort();
    old?.offSession?.();
    old?.offRetention?.();
  }
  function later(ms){
    clearTimeout(refreshTimer);
    refreshTimer=setTimeout(refresh,ms);
  }
  function retry(){
    later(delay);
    delay=Math.min(30000,delay*2);
  }
  async function drain(a){
    if(active!==a || a.sending || a.waiting)return;
    const controller=a.sending=new AbortController();
    try {
      for(const requestId of a.queue){
        const timeout=setTimeout(()=>controller.abort(),8000);
        try {
          const {sessionId,revision,scope}=a;
          const res=await request({sessionId,revision,scope,requestId},controller.signal);
          if(active!==a)return;
          // Invalid IDs and conflicting evidence cannot be repaired by replay.
          if(![200,400,409].includes(res.status))throw Error();
          a.queue.delete(requestId);
          save();
          delay=500;
        } finally {clearTimeout(timeout);}
      }
    } catch {
      if(active===a){a.waiting=true;retry();}
    } finally {a.sending=null;}
  }
  function connect(a){
    if(active!==a)return;
    const sessions=ctx.get('sessions');
    if(sessions!==a.sessions){
      a.offRetention?.();
      a.sessions=sessions;
      a.offRetention=sessions?.retainInfo?.(a.sessionId)?.subscribe(()=>connect(a));
    }
    const session=sessions?.binding?.(a.sessionId)?.session;
    if(session===a.session)return;
    a.offSession?.();
    a.session=session;
    a.offSession=undefined;
    if(!session)return;
    let seen=new Set();
    function capture(){
      if(active!==a || session!==a.session)return;
      const next=new Set();
      for(const {requestId,time} of session.getSnapshot().pendingSubmissions??[]){
        if(!Number.isSafeInteger(time) || time<a.boundAt || !requestId)continue;
        next.add(requestId);
        if(!seen.has(requestId))a.queue.add(requestId);
      }
      seen=next;
      if(a.queue.size){save();drain(a);}
    }
    a.offSession=session.subscribe(capture);
    capture();
  }
  async function refresh(){
    if(stopped)return;
    clearTimeout(refreshTimer);
    refreshing?.abort();
    const controller=refreshing=new AbortController();
    const timeout=setTimeout(()=>controller.abort(),8000);
    try {
      const res=await request(undefined,controller.signal);
      if(!res.ok)throw Error();
      const info=await res.json();
      if(stopped || refreshing!==controller)return;
      if(!info.enabled || !info.scope){
        detach();
        save();
        if(info.enabled)later(30000);
        return;
      }
      if(active?.scope!==info.scope){
        detach();
        const queue=new Set();
        try {
          const stored=JSON.parse(win.sessionStorage.getItem(key));
          if(stored?.scope===info.scope)for(const id of stored.ids)queue.add(id);
        } catch { /* No persisted queue. */ }
        active={...info,queue};
        save();
      }
      active.waiting=false;
      later(30000);
      connect(active);
      drain(active);
    } catch {
      if(!stopped && refreshing===controller)retry();
    } finally {clearTimeout(timeout);}
  }
  function changed(){detach();refresh();}
  win.addEventListener('dfy-binding-change',changed);
  win.addEventListener('online',refresh);
  win.addEventListener('pageshow',refresh);
  refresh();
  return ()=>{
    stopped=true;
    win.removeEventListener('dfy-binding-change',changed);
    win.removeEventListener('online',refresh);
    win.removeEventListener('pageshow',refresh);
    clearTimeout(refreshTimer);
    refreshing?.abort();
    detach();
  };
}
