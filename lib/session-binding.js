import fs from 'node:fs';
import path from 'node:path';
import {randomUUID} from 'node:crypto';

export const validId = id => typeof id === 'string' && /^[A-Za-z0-9_-]{1,180}$/.test(id);

// Plugin reload can leave a live agent in the registry without replaying agent/created.
// Subscribe first and share the in-flight mount if startup announces the same agent.
export function watchBoundAgent(ctx,binding,attach){
  const seen=new WeakMap();
  async function onCreated({agent}={}){
    if(!agent?.ctx || agent.ctx===ctx) return;
    const {chatSessionId,grant}=binding?.read?.()??{};
    if(!grant || agent.id!==chatSessionId) return;
    const previous=seen.get(agent);
    if(previous?.grant===grant) return previous.task;
    const entry={grant};
    seen.set(agent,entry);
    try {
      entry.task=attach({agent});
      await entry.task;
    } catch(error){
      if(seen.get(agent)===entry) seen.delete(agent);
      throw error;
    }
  }
  ctx.on?.('agent/created',onCreated);
  ctx.inject?.(['agents'],async host=>{
    // A session selected in the panel can already have a live agent. DSH
    // won't emit agent/created again when just the binding changes.
    const attachCurrent=async()=>{
      const id=binding?.read?.().chatSessionId;
      if(id)await onCreated({agent:host.agents.get(id)});
    };
    const stop=binding?.subscribe?.(()=>void attachCurrent().catch(()=>{
      ctx.logger?.warn?.('[dfy-memory] 绑定后挂载失败，请重新加载聊天会话');
    }));
    if(stop)host.effect?.(()=>stop);
    await attachCurrent();
  });
}

export function createBinding({bindingFile,personaId='default'}={}){
  const mounts=new Set();
  const listeners=new Set();
  function subscribe(listener){
    listeners.add(listener);
    return ()=>listeners.delete(listener);
  }
  function detachAll(){
    for(const remove of [...mounts]) remove();
  }
  // Cordis 将工具和提示词登记在 agent 的 scope。换绑时同时撤销可见清单和实际调用。
  async function mount(local,service,attach){
    if(typeof local.inject!=='function') return attach(local);
    const fiber=local.inject([service],scoped=>{
      scoped.effect(()=>()=>{
        mounts.delete(remove);
      });
      attach(scoped);
    });
    function remove(){
      if(!mounts.delete(remove)) return;
      fiber.dispose();
    }
    mounts.add(remove);
    try { await fiber; } catch(error){ remove(); throw error; }
  }
  const empty = {chatSessionId:null,revision:0,personaId,boundAt:0};
  const read = ()=>{
    if(!path.isAbsolute(bindingFile || '') || !validId(personaId)) return {...empty,error:'missing-config'};
    try{
      const s=JSON.parse(fs.readFileSync(bindingFile,'utf8'));
      if(s.version===1 && s.personaId===personaId && (s.chatSessionId===null || validId(s.chatSessionId))
        && Number.isSafeInteger(s.revision) && s.revision>0 && Number.isSafeInteger(s.boundAt) && s.boundAt>0
        && typeof s.grant==='string' && /^[a-f0-9-]{36}$/.test(s.grant)) {
        // 不透传 sessionFile、root 等日志扫描参数。
        const {version,chatSessionId,revision,boundAt,grant}=s;
        return {version,personaId,chatSessionId,revision,boundAt,grant};
      }
    }catch(e){ if(e.code==='ENOENT') return {...empty}; }
    return {...empty,error:'invalid-binding'};
  };
  function change(chatSessionId,revision){
    const s=read();
    if(s.error || revision!==s.revision || (chatSessionId!==null && !validId(chatSessionId))) throw Error('绑定不可用，请核对配置和当前版本');
    const next={version:1,personaId,chatSessionId,revision:revision+1,boundAt:Date.now(),grant:randomUUID()};
    fs.mkdirSync(path.dirname(bindingFile),{recursive:true});
    const tmp=bindingFile+'.'+randomUUID()+'.tmp';
    try{
      fs.writeFileSync(tmp,JSON.stringify(next),{flag:'wx',mode:0o600});
      fs.renameSync(tmp,bindingFile);
      detachAll();
      for(const listener of listeners){
        try{listener();}catch{ /* An observer cannot undo a committed binding change. */ }
      }
    }finally{fs.rmSync(tmp,{force:true});}
  }
  function authorize(agent){
    const id=agent?.id;
    const s=read();
    if(!validId(id) || s.chatSessionId!==id) return null;
    const allowed = a => a?.id===id && [a.session?.id,a.session?.sessionId,a.session?.header?.sessionId].every(v=>v==null||v===id)
      && ![a.session?.header?.agentPreset,a.session?.meta?.agentPreset].includes('dfy-reflect');
    if(!allowed(agent)) return null;
    return a=>{
      const current=read();
      return allowed(a) && current.chatSessionId===id && current.revision===s.revision && current.grant===s.grant;
    };
  }
  function status(){
    const {chatSessionId,revision,error}=read();
    return {revision,error,bound:!!chatSessionId,hint:chatSessionId?'…'+chatSessionId.slice(-5):''};
  }
  return {read,change,authorize,status,mount,detachAll,subscribe};
}
