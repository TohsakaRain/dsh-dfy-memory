import {randomUUID} from 'node:crypto';

const form = 'context-warning';
const reminder = '【上下文预警】上下文即将自动压缩。请及时检查当前记忆、情绪和日记，避免重要上下文丢失。仅在有真实新增或变化时，按需使用 dfy_memory_save 或 dfy_memory_update、dfy_mood、dfy_diary_write。先核对已有记录，不重复写入，不编造，不覆盖原有日记。无需向用户复述此提醒。';

// Only admitted messages count. A retained tail may contain a warning that
// predates the checkpoint, even though it appears AFTER it in surface order.
function alreadyWarned(session) {
  let checkpoint = session.inheritedEventCount ?? 0;
  let warning = -1;
  for (const seq of session.surface.nodes) {
    if (seq < checkpoint) continue;
    const event = session.eventAt(seq);
    if (!event) return null;
    if (event.type !== 'user/message') continue;
    const source = event.data.source;
    if (source?.kind === 'compact-checkpoint') checkpoint = seq + 1;
    if (source?.kind === 'dfy-memory' && source.form === form) warning = seq;
  }
  return warning >= checkpoint;
}

export function contextWarning({agent, allow, tuning, meter}) {
  let confirmedSession, confirmedGeneration;
  return async (payload, next) => {
    const decision = await next();
    if (payload.agent !== agent || payload.signal?.aborted || decision.kind !== 'enter') return decision;
    try {
      if (!allow(agent)) return decision;
      const session = agent.session;
      const generation = session.surface?.replaceGeneration;
      if (session === confirmedSession && generation === confirmedGeneration) return decision;
      // Never turn an empty stop decision into another model call.
      if (!decision.messages.length && !(payload.step > 1 &&
          session.eventAt(session.surface.nodes.at(-1))?.type === 'tool/result')) return decision;
      const context = session.requestContext?.();
      const capacity = context?.contextWindow;
      if (!Number.isSafeInteger(capacity) || capacity <= 0) return decision;
      const route = session.requestHeader()?.config;
      if (!context.provider || !context.model || route?.provider !== context.provider ||
          route.model !== context.model || (agent.options?.model && agent.options.model !== context.model) ||
          (agent.options?.provider && agent.options.provider !== context.provider)) return decision;
      const percent = tuning().values.contextWarningPercent;
      if (!Number.isInteger(percent) || percent <= 0 || percent >= 100) return decision;
      const used = meter()?.measure(session)?.totalTokens;
      if (!Number.isFinite(used) || used * 100 < capacity * percent) return decision;
      const confirmed = alreadyWarned(session);
      if (confirmed !== false) {
        if (confirmed && Number.isSafeInteger(generation)) {
          confirmedSession = session;
          confirmedGeneration = generation;
        }
        return decision;
      }
      const warning = {id:randomUUID(), role:'user', source:{kind:'dfy-memory',form},
        content:[{type:'text',text:reminder}]};
      return {...decision, messages:[warning, ...decision.messages]};
    } catch {
      // Older hosts and incomplete telemetry must not interrupt a chat.
      return decision;
    }
  };
}
