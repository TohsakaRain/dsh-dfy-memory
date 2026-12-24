import path from 'node:path';
import { SETTINGS_REL, resolveSelfInject, writeSelfInjectFile } from './inject-self.js';
import { readLogView } from './log-view.js';

import { readBridgeConfig } from './web-storage.mjs';
import { collectState } from './web-state.mjs';
import { replyJson, readBody } from './web-http.mjs';

export async function handleGetLogs({ res, paths, bridgeConfig }) {
  // 管理员查看日志不制造新的成功请求记录，避免刷新挤走故障现场。
  replyJson(res,200,{ok:true,...readLogView(paths.stateDir,bridgeConfig)});
  return true;
}

export async function handleSelfInject({ req, res, paths, hub, sendJson }) {
  const file = path.join(paths.dataRoot, SETTINGS_REL);
  const cfgFallback = (hub?.selfInjectConfig && typeof hub.selfInjectConfig === 'object')
    ? hub.selfInjectConfig
    : {};
  if (req.method === 'GET') {
    const resolved = resolveSelfInject({ file, config: cfgFallback });
    const wire = typeof hub?.selfInject === 'function' ? hub.selfInject() : null;
    const runtime = wire && typeof wire.status === 'function' ? wire.status() : null;
    sendJson(res, 200, {
      ok: true,
      settings: resolved.settings,
      source: resolved.source,
      file,
      runtime,
    });
    return true;
  }
  if (req.method === 'POST') {
    const ctype = String(req.headers['content-type'] || '').toLowerCase();
    if (!ctype.includes('application/json')) {
      sendJson(res, 415, { ok: false, error: '请求必须是 application/json' });
      return true;
    }
    let body;
    try { body = await readBody(req); } catch (e) {
      sendJson(res, 400, { ok: false, error: String(e?.message ?? e) });
      return true;
    }
    try {
      const saved = writeSelfInjectFile(file, body?.patch ?? body ?? {}, cfgFallback);
      const wire = typeof hub?.selfInject === 'function' ? hub.selfInject() : null;
      const runtime = wire && typeof wire.status === 'function' ? wire.status() : null;
      sendJson(res, 200, { ok: true, settings: saved, source: 'file', file, runtime, note: '全部立刻生效：开关、refreshMs、presets/cwdContains 的匹配' });
    } catch (e) {
      sendJson(res, 500, { ok: false, error: String(e?.message ?? e) });
    }
    return true;
  }
}

export async function handleGetState({ res, facade, sendJson, describe }) {
  try { sendJson(res, 200, collectState(facade, describe)); }
  catch (e) { sendJson(res, 500, { ok: false, error: String(e?.message ?? e) }); }
  return true;
}

export async function handleGetConfig({ res, sendJson, bridgeConfig }) {
  const cfg = readBridgeConfig(bridgeConfig);
  sendJson(res, 200, {
    ok: true,
    // null = 没找到桥接配置，别把默认值当事实报
    bridgeConfig: bridgeConfig || null,
    bridgeConfigFound: Boolean(bridgeConfig),
    configPath: bridgeConfig || null,
    memorySource: bridgeConfig ? String(cfg?.security?.toolAllow?.memorySource ?? 'both') : null,
  });
  return true;
}

export async function handleGetTuning({ res, hub, sendJson }) {
  if (typeof hub.tuning !== 'function') {
    sendJson(res, 503, { ok: false, error: '插件没提供调参入口' });
    return true;
  }
  try {
    const t = hub.tuning();
    sendJson(res, 200, {
      ok: true,
      found: t.found,
      source: t.source,
      file: t.file,
      values: t.values,
      fromFile: t.fromFile,
      spec: typeof hub.spec === 'function' ? hub.spec() : [],
      defaults: typeof hub.defaults === 'function' ? hub.defaults() : {},
    });
  } catch (e) {
    sendJson(res, 500, { ok: false, error: String(e?.message ?? e) });
  }
  return true;
}

export async function handlePostTuning({ req, res, facade, hub, sendJson }) {
  const ctype = String(req.headers['content-type'] || '').toLowerCase();
  if (!ctype.includes('application/json')) {
    sendJson(res, 415, { ok: false, error: '请求必须是 application/json' });
    return true;
  }
  if (typeof hub.saveTuning !== 'function') {
    sendJson(res, 500, {
      ok: false,
      error: '插件未提供参数保存入口。',
    });
    return true;
  }
  let body;
  try { body = await readBody(req); } catch (e) {
    sendJson(res, 400, { ok: false, error: String(e?.message ?? e) });
    return true;
  }
  const importLegacy=body?.importLegacy===true;
  const patch = importLegacy ? {} : body?.patch && typeof body.patch === 'object' ? body.patch : body;
  if (!patch || typeof patch !== 'object' || Array.isArray(patch) || (!importLegacy && !Object.keys(patch).length)) {
    sendJson(res, 400, { ok: false, error: '没有要改的字段' });
    return true;
  }
  try {
    const r = hub.saveTuning(patch,{importLegacy});
    const t = hub.tuning();
    // 改完调参立刻把导出文件重写一遍：memory.md 的头里印着"当前节奏"，
    // 不同步的话它会一直说旧天数，直到下次写记忆。
    let syncExport = { ok: false, reason: '没有导出入口' };
    try {
      const fn = facade?.memory?.syncExport;
      if (typeof fn === 'function') syncExport = fn();
    } catch (e) {
      syncExport = { ok: false, error: String(e?.message ?? e) };
    }
    sendJson(res, 200, {
      ok: true,
      file: r.file,
      source: t.source,
      changed: r.changed,
      values: t.values,
      fromFile: t.fromFile,
      syncExport,
      note: '已保存插件记忆参数，下一次读取生效。',
    });
  } catch (e) {
    sendJson(res, 400, { ok: false, error: String(e?.message ?? e) });
  }
  return true;
}
