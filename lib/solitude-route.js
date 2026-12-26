// Resolve only the existing binding. Never reopen the chat, enumerate messages,
// use a pending selection or borrow the desktop's default model.
export function canUseStoredSession(host,id) {
  return !!host?.workspaceRegistry?.archivedSessionIds &&
    !new Set(host.workspaceRegistry.archivedSessionIds).has(id);
}

export async function storedRoute(host,id,signal) {
  if(!canUseStoredSession(host,id)) return;
  const stored=await host.sessionPersistence.stat(id,{signal});
  signal.throwIfAborted();
  const header=stored?.header;
  if(header?.id!==id || header.agentPreset==='dfy-reflect' ||
      header.origin?.kind==='subagent' || stored.formatStatus==='migration-required') return;
  const view=await host.sessionController.projections({sessionId:id},signal);
  signal.throwIfAborted();
  if(!canUseStoredSession(host,id) || view?.kind!=='sequenced') return;
  const route=view.values?.modelSelection?.lastUsed;
  if(typeof route?.provider!=='string' || !route.provider.trim() ||
     typeof route.model!=='string' || !route.model.trim()) return;
  return {provider:route.provider,model:route.model};
}
