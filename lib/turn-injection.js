import { createHash, randomUUID } from 'node:crypto';

const digest = text => createHash('sha256').update(text).digest('hex');
const join = (...blocks) => blocks.filter(Boolean).join('\n\n');

// A cold Bridge wake may have been composed before DSH announced the agent.
// Match the whole block, not just a common heading. Keep only bounded fingerprints.
export function bridgeOverlap() {
  const blocksByHash = new Map();
  let expires = 0;
  return {
    remember(blocks) {
      expires = Date.now() + 120_000;
      for (const block of blocks) {
        const text = block?.trim().replaceAll('\r\n', '\n');
        if (text) blocksByHash.set(digest(text), text.length);
      }
      while (blocksByHash.size > 32) blocksByHash.delete(blocksByHash.keys().next().value);
    },
    contains(messages) {
      if (!blocksByHash.size || Date.now() > expires) return false;
      const lengths = new Set(blocksByHash.values());
      return messages.some(m => m.content?.some?.(part => {
        if (part.type !== 'text') return false;
        const text = part.text.replaceAll('\r\n', '\n');
        for (let start = 0; start < text.length; ) {
          for (const len of lengths) {
            const end = start + len;
            if ((end === text.length || text[end] === '\n') &&
                blocksByHash.has(digest(text.slice(start, end)))) return true;
          }
          const nl = text.indexOf('\n', start);
          if (nl < 0) break;
          start = nl + 1;
        }
        return false;
      }));
    }
  };
}

export function selectDelivery(plan, turn, last) {
  const {mode, every, phase, small, full, priority, memoryVersion, selfContext} = plan;
  const recent = digest(selfContext || '');
  if (mode === 'every-turn') return {text:join(small, selfContext), receipt:{recent}};
  const changed = !!memoryVersion && last?.memoryVersion !== memoryVersion;
  const sendFull = changed || turn % every === phase % every;
  const text = join(sendFull ? full || small : priority,
    sendFull || recent !== last?.recent ? selfContext : '');
  return {text, sendFull, receipt:{memoryVersion, recent}};
}

// Wire once per authorized agent. A proposal isn't a delivery until the host
// appends that precise message. Never alter claimed user input or wake an idle agent.
export function turnInjection({agent, enabled, build, overlap, trace}) {
  let last, pending, attempted, generation;
  function reset() {
    last = pending = attempted = generation = undefined;
  }
  function observe(session, event) {
    if (session !== agent.session || !pending) return;
    if (event.type === 'turn/end') pending = undefined;
    else if (event.type === 'user/message' && event.data?.id === pending.id) {
      if (enabled()) {
        last = pending.receipt;
        trace?.('self-inject', {chars:pending.chars});
      }
      pending = undefined;
    }
  }
  async function preStep(payload, next) {
    const decision = await next();
    const {turn, step, signal} = payload;
    if (payload.agent !== agent || decision.kind !== 'enter' || step !== 1 ||
        !Number.isSafeInteger(turn) || !payload.messages?.length || !decision.messages.length || signal?.aborted) return decision;
    try {
      const settings = enabled();
      if (!settings) { reset(); return decision; }
      if (attempted === turn) return decision;
      attempted = turn;
      pending = undefined;
      const surface = agent.session.surface;
      const current = surface?.replaceGeneration ?? surface?.contentGeneration;
      if (generation !== current) { last = undefined; generation = current; }
      if (overlap.contains(decision.messages)) return decision;
      const {text, receipt, sendFull} = selectDelivery(build(settings, payload.messages), turn, last);
      if (sendFull) last = undefined; // Retry even a periodic resend if admission fails.
      if (!text || signal?.aborted || !enabled()) return decision;
      const id = randomUUID();
      const message = {id, role:'user', content:[{type:'text', text}],
        source:{kind:'dfy-memory', form:'snapshot'}};
      pending = {id, receipt, chars:text.length};
      return {...decision, messages:[message, ...decision.messages]};
    } catch {
      trace?.('self-inject', {result:'error'});
      return decision;
    }
  }
  return {preStep, observe, reset};
}
