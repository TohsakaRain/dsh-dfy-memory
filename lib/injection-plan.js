import path from 'node:path';
import { createHash } from 'node:crypto';
import { composeSelfInject, currentStateBlock, normalizeParts } from './inject-parts.js';

export function recentContext(facade, partsParam, readOnly) {
  if (partsParam !== 'all' || readOnly) return '';
  try { return facade.autonomy.selfContext() || ''; }
  catch { return ''; }
}

// HTTP returns both variants. Native delivery only needs the configured one.
export function buildInjectionPlan({facade, paths, who, values, now, partsParam, readOnly, native=false, messages}) {
  const compose = !!partsParam && partsParam !== 'memory';
  const mode = String(values.injectMode || 'cadence');
  const every = mode === 'every-turn' ? 0 : Math.max(2, Number(values.injectEveryNWakes) || 4);
  const phase = 2; // 与旧计划相同。DSH 回合与 QQ 唤醒各自计数。
  const parts = normalizeParts(partsParam === 'all' ? [] : partsParam || 'memory');
  const ctx = {parts, now, facade, who, readOnly, promiseMode:values.promiseMode, messages,
    holidaysFile:path.join(paths.stateDir, 'holidays.json')};
  // Keep only fingerprints of the rows that fit the prompt budget.
  const selection={};
  const collect=variant=>native ? undefined : rows=>{
    const stats={core:0,important:0,normal:0,summaries:0,refs:[]};
    for(const row of rows){
      stats[row.tier]++;
      if(row.summary)stats.summaries++;
      if(stats.refs.length<128)stats.refs.push(row.tier[0]+(row.summary?'s':'b')+'-'+
        createHash('sha256').update(String(row.id)).digest('hex').slice(0,12));
    }
    selection[variant]=stats;
  };
  const buildSmall = () => compose
    ? composeSelfInject({...ctx,capture:collect('small')})
    : String(facade.memory.forPrompt(now,collect('small')) ?? '');
  const small = native && every ? '' : buildSmall();
  const priority = native && !every ? '' : currentStateBlock(ctx);
  const longTerm = (!native || every) && parts.includes('memory') ? String(facade.memory.forPromptFull?.(now,collect('full')) ?? '') : '';
  // 只对长期记忆求版本。动态心情、时间和提醒不应触发整库重发。
  const memoryVersion = parts.includes('memory')
    ? createHash('sha256').update(longTerm).digest('hex') : '';
  // The cue and the bounded selfContext have separate delivery schedules.
  let cue='';
  if(partsParam==='all' && mode!=='every-turn' && !readOnly){
    try{
      const budget=facade.autonomy.status();
      if(!budget.paused && budget.open<5)cue='【自己的念头】聊到自己还想琢磨的事，可用 dfy_intention(action="spark", title="…") 留到独处时再想。没兴趣就略过。';
    }catch{/* Chat remains available without the autonomy store. */}
  }
  const full = [priority, longTerm, cue].filter(Boolean).join('\n\n');
  // Bridge uses full || small when all full sections are empty.
  const fallback = native && every && !full ? buildSmall() : small;
  return {parts, selection, mode, every, phase, small:fallback, full, priority, memoryVersion};
}
