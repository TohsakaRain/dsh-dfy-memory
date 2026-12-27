import path from 'node:path';
import { composeSelfInject } from './inject-parts.js';
import { buildInjectionPlan, recentContext } from './injection-plan.js';
import { readTuning } from './tuning.js';

import { readBridgeConfig } from './web-storage.mjs';

export async function handleGetPromptBlock({ res, url, facade, paths, hub, sendJson, bridgeConfig }) {
  const tuning=hub.tuning??(()=>readTuning(bridgeConfig));
  const owner=hub.owner??(()=>String(readBridgeConfig(bridgeConfig)?.ownerQQ??'').trim());
  let stateMetrics;
  try {
    // ?parts=all（或不传但 parts=memory,mood…）→ 走 composeSelfInject 拼整块；
    // 不传 → 只给记忆（向后兼容）。
    const partsParam = String(url.searchParams.get('parts') || '').trim();
    if(partsParam && partsParam!=='all' && partsParam.split(',').some(k=>!['memory','diary','time','mood','promises'].includes(k.trim()))){
      sendJson(res,400,{ok:false,code:'invalid-parts'});return true;
    }
    const compose = !!partsParam && partsParam!=='memory';
    const wire = hub.selfInject?.();
    const native = wire?.ownsTurn?.() === true;
    const selfContext = native ? '' : recentContext(facade, partsParam, hub.readOnly);
    const opportunity=()=>{
      if(partsParam!=='all' || hub.readOnly || url.searchParams.get('proactive')!=='1') return {};
      try {
        const shareTicket=facade.autonomy.shareTicket();
        return shareTicket?{shareTicket}:{};
      } catch {return {};}
    };


    // Keep the Bridge contact, emotion and proactive contracts even when it has no text to paste.
    if (native) {
      const snapshot = partsParam === 'all' ? facade.emotion.snapshot() : undefined;
      sendJson(res, 200, {ok:true, ...opportunity(), snapshot, text:'', chars:0,
        small:'', full:'', priority:'', selfContext:'', memoryVersion:'', fullChars:0,
        mode:'every-turn', every:0, phase:2, selection:{}});
      return true;
    }

    if (url.searchParams.get('plan') === '1') {
      const now = Date.now(), who = owner();
      const {parts, selection, mode, every, phase, small, full, priority, memoryVersion} =
        buildInjectionPlan({facade, paths, who, values:tuning().values || {}, now, partsParam, readOnly:hub.readOnly});
      wire?.rememberBridge?.([small, full, priority, selfContext]);
      const snapshot=partsParam==='all'?facade.emotion.snapshot():undefined;
      if(parts.includes('mood')){
        try{
          stateMetrics={score:facade.emotion.current?.(now)?.score,affinity:facade.emotion.getAffinity?.(who)?.score,
            ...(snapshot?.multi?{energyPct:Math.round(snapshot.energy*100),feelings:snapshot.feelings?.slice(0,2).map(({type,weight})=>({type,weight}))}:{})};
        }catch{/* Diagnostics must not block chat. */}
      }
      sendJson(res, 200, { ok: true, ...opportunity(), selection, stateMetrics, snapshot, mode: mode === 'every-turn' ? 'every-turn' : 'cadence', every, phase, small, full, priority, memoryVersion, selfContext, chars: small.length, fullChars: full.length }, stateMetrics);
      return true;
    }

    let text;
    if (compose) {
      const who = owner();
      const parts = partsParam === 'all' ? [] : partsParam.split(',').map((s) => s.trim()).filter(Boolean);
      text = composeSelfInject({
        promiseMode: tuning().values?.promiseMode, readOnly: hub.readOnly,
        parts,
        now: Date.now(),
        facade,
        who,
        holidaysFile: path.join(paths.stateDir, 'holidays.json'),
      });
    } else {
      // 兼容老调用方：不带 plan 时给"每轮那份"；如果当前配的是定期全量，
      // 顺手按 ?n= 给的唤醒计数挑一次（给了才算，不给就还是 small）。
      const nParam = url.searchParams.has('n') ? Number(url.searchParams.get('n')) : NaN;
      const values = tuning().values || {};
      const mode = String(values.injectMode || 'cadence');
      const every = mode === 'every-turn' ? 0 : Math.max(2, Number(values.injectEveryNWakes) || 4);
      const isFull = every > 0 && Number.isFinite(nParam) && ((nParam % every) === 2 % every);
      text = isFull
        ? String(facade.memory.forPromptFull?.() ?? '')
        : String(facade.memory.forPrompt() ?? '');
    }
    if(selfContext) text=[text,selfContext].filter(Boolean).join('\n\n');
    wire?.rememberBridge?.([text]);
    sendJson(res, 200, { ok: true, ...opportunity(), text, chars: text.length, mode: compose ? 'compose' : 'memory', parts: compose ? partsParam : 'memory',
      ...(partsParam==='all'?{snapshot:facade.emotion.snapshot()}:{} ) });
  } catch (e) { sendJson(res, 500, { ok: false, error: String(e?.message ?? e) }, stateMetrics); }
  return true;
}
