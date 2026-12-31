// M10 A4：面板读取/保存摘要模式与健康摘要。只接受真实 /panel/ 前缀和有效绑定。
import path from 'node:path';
import {createHash} from 'node:crypto';
import {readBody} from './web-http.mjs';
import {dayOf} from './chatlog.js';

function valuesOf(tuning){
  try {
    const value = typeof tuning === 'function' ? tuning() : tuning;
    return value?.values ?? value ?? {};
  } catch { return {}; }
}
function fallbackVersion(current, root){
  return createHash('sha256').update(JSON.stringify([
    current?.grant ?? null, current?.revision ?? null, current?.chatSessionId ?? null,
    path.resolve(String(root ?? '')), 0,
  ])).digest('hex');
}

export function chatSettingsView({state, current, facade, hub, readOnly}){
  const root = hub.describe?.().dataRoot ?? facade.paths?.dataRoot ?? '';
  if(!state.enabled){
    return {
      ok: true,
      version: fallbackVersion(current, root),
      readOnly,
      mode: 'A', graceDays: 2, eligibleFrom: null,
      health: {capture: 'off', maintenance: valuesOf(state.tuning).maintenanceMode ?? 'off',
        lastDay: null, pending: null, queue: null, queueAt: null, issue: null},
    };
  }
  const archive = state.archive;
  if(!archive) return null;
  const settings = archive.settings();
  return {
    ok: true,
    version: archive.version(),
    readOnly,
    mode: settings.mode,
    graceDays: settings.graceDays,
    eligibleFrom: settings.eligibleFrom,
    health: archive.health(),
  };
}

export async function handleChatSettings({req,res,url,panelPath,current,binding,hub,facade,sendJson}){
  const fail = (status, error, code) => {
    sendJson(res, status, {ok: false, error, ...(code ? {code} : {})});
    return true;
  };
  const provided = () => (typeof hub.chatSettings === 'function' ? hub.chatSettings() : null);
  const state = () => {
    const given = provided();
    const enabled = given ? given.enabled === true : hub.chatJournal === true;
    const archive = given ? (given.archive ?? null) : (facade.chatArchive ?? null);
    const tuning = given?.tuning ?? hub.tuning ?? (() => ({values: {maintenanceMode: 'off'}}));
    const readOnly = given ? given.readOnly === true : hub.readOnly === true;
    return {enabled, archive, tuning, readOnly};
  };
  const allowed = () => {
    const latest = binding?.read();
    return !!(current?.chatSessionId && current?.grant && latest &&
      latest.grant === current.grant && latest.revision === current.revision &&
      latest.personaId === current.personaId && latest.chatSessionId === current.chatSessionId);
  };
  if(!panelPath || !current?.chatSessionId || !current?.grant || !allowed())
    return fail(403, '请使用已绑定且可写的设置面板');
  res.setHeader('Cache-Control', 'no-store');
  if(req.method === 'GET'){
    const view = chatSettingsView({state: state(), current, facade, hub, readOnly: state().readOnly});
    if(!view) return fail(503, '归档配置暂不可用', 'unavailable');
    sendJson(res, 200, view);
    return true;
  }
  if(req.method !== 'POST') return fail(400, '不支持的请求方法');
  const st = state();
  if(st.readOnly) return fail(403, '只读模式不可修改归档设置');
  let body;
  try { body = await readBody(req, 4096); }
  catch { return fail(400, '请求过大或格式错误', 'invalid'); }
  if(!allowed()) return fail(403, '绑定已变更');
  if(!body || typeof body !== 'object' || Array.isArray(body)) return fail(400, '设置无效', 'invalid');
  const keys = Object.keys(body);
  if(keys.some(key => !['version', 'mode', 'graceDays', 'confirmCost'].includes(key)))
    return fail(400, '设置无效', 'invalid');
  if(typeof body.version !== 'string' || !['A', 'B', 'C'].includes(body.mode) ||
      !Number.isSafeInteger(body.graceDays) || body.graceDays < 1 || body.graceDays > 30 ||
      typeof body.confirmCost !== 'boolean')
    return fail(400, '设置无效', 'invalid');
  if((body.confirmCost === true) !== (body.mode !== 'A'))
    return fail(400, '费用确认与所选模式不匹配', 'invalid');
  const values = valuesOf(st.tuning);
  const local = ['plugin-dsh', 'plugin-qq'].includes(values.maintenanceMode) && values.lifecycleEnabled !== false;
  if(!st.enabled){
    if(body.mode !== 'A') return fail(409, '采集或维护未启用，不能开启后台费用', 'inactive');
    const view = chatSettingsView({state: st, current, facade, hub, readOnly: st.readOnly});
    if(body.version !== view.version) return fail(409, '设置已变更，请重新读取', 'stale');
    sendJson(res, 200, view);
    return true;
  }
  if(!st.archive) return fail(503, '归档配置暂不可用', 'unavailable');
  if(body.mode !== 'A' && !local)
    return fail(409, '当前执行方不支持后台整理', 'inactive');
  const saved = st.archive.saveSettings(body, {billable: local});
  if(saved.error){
    if(saved.error === 'invalid') return fail(400, '设置无效', 'invalid');
    if(saved.error === 'unavailable') return fail(503, '归档配置暂不可用', 'unavailable');
    return fail(409, '设置已变更或当前执行方不支持', saved.error);
  }
  if(saved.ok && !saved.unchanged){
    try { hub.cancelChatSummary?.(); } catch {}
  }
  const view = chatSettingsView({state: state(), current, facade, hub, readOnly: st.readOnly});
  if(!view) return fail(503, '归档配置暂不可用', 'unavailable');
  sendJson(res, 200, view);
  return true;
}
