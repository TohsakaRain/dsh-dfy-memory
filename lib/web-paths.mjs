import fs from 'node:fs';
import path from 'node:path';

import { isDir, patchBridgeConfig, probeDataRoot, relateDirs, openInFileManager, listDir, moveDataRoot } from './web-storage.mjs';
import { readBody } from './web-http.mjs';

export async function handlePostOpen({ req, res, sendJson, describe }) {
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
  const info = describe ? describe() : null;
  if (!info?.dataRoot) { sendJson(res, 503, { ok: false, error: '不知道数据根目录' }); return true; }
  const target = path.resolve(String(body?.path ?? info.dataRoot));
  const rel = relateDirs(info.dataRoot, target);
  if (rel !== 'same' && rel !== 'inside') {
    sendJson(res, 400, { ok: false, error: '只能打开数据目录里面的路径' });
    return true;
  }
  if (!isDir(target)) { sendJson(res, 400, { ok: false, error: `${target} 不是目录` }); return true; }
  try {
    openInFileManager(target);
    sendJson(res, 200, { ok: true, path: target });
  } catch (e) {
    sendJson(res, 500, { ok: false, error: String(e?.message ?? e) });
  }
  return true;
}

export async function handleGetPaths({ res, url, hub, sendJson, describe, bridgeConfig }) {
  if (!describe) {
    sendJson(res, 503, { ok: false, error: '插件没提供路径信息（describe 缺失）' });
    return true;
  }
  try {
    const info = describe();
    const probeQ = url.searchParams.get('probe');
    const out = {
      ok: true,
      ...info,
      canSave: typeof hub.saveDataRoot === 'function',
      bridgeConfig: bridgeConfig || null,
      bridgeConfigFound: Boolean(bridgeConfig),
      probe: {},
    };
    const targets = [];
    if (probeQ) targets.push(['candidate', probeQ]);
    targets.push(['current', info.dataRoot]);
    if (info.defaultDataRoot && info.defaultDataRoot !== info.dataRoot) targets.push(['default', info.defaultDataRoot]);
    for (const [k, dir] of targets) {
      out.probe[k] = { ...probeDataRoot(dir), relation: relateDirs(info.dataRoot, dir) };
    }
    sendJson(res, 200, out);
  } catch (e) {
    sendJson(res, 500, { ok: false, error: String(e?.message ?? e) });
  }
  return true;
}

export async function handlePostPaths({ req, res, hub, sendJson, describe, bridgeConfig, personal }) {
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
  const raw = body?.dataRoot;
  // 空 = 用默认位置（用户目录下），不是"清掉覆盖"。
  // 清掉覆盖会退回 bundle patch 里写死的 D:\dfy，那不是使用者心里的"默认"。
  const fallback = hub.defaultDataRoot ? path.resolve(hub.defaultDataRoot) : null;
  const next = (raw === null || raw === undefined || String(raw).trim() === '')
    ? fallback
    : path.resolve(String(raw).trim());
  if (!next) { sendJson(res, 400, { ok: false, error: 'dataRoot 不能为空' }); return true; }

  {
    if (!path.isAbsolute(next)) { sendJson(res, 400, { ok: false, error: `要绝对路径（收到 ${next}）` }); return true; }
    const info = describe ? describe() : null;
    if (info && relateDirs(info.dataRoot, next) === 'inside') {
      sendJson(res, 400, {
        ok: false,
        error: `新目录不能是当前目录的子目录（${next} 在 ${info.dataRoot} 里面）—— 那样两边的数据会串在一起。`,
      });
      return true;
    }
    const pr = probeDataRoot(next);
    if (pr.exists && !pr.isDir) { sendJson(res, 400, { ok: false, error: `${next} 是个文件，不是目录` }); return true; }
    if (pr.exists && !pr.writable) { sendJson(res, 400, { ok: false, error: `${next} 不可写` }); return true; }
  }

  // 先校验目标、再报「存不了」—— 校验错是使用者当下就能改的，存不了不是
  if (typeof hub.saveDataRoot !== 'function') {
    sendJson(res, 501, { ok: false, error: '这个 profile 里存不了配置（没有 configEditor）' });
    return true;
  }

  // 换目录 = 搬数据。搬不动就别改配置（配置一改、数据没搬过来，她当场失忆）。
  const infoNow = describe ? describe() : null;
  let move = null;
  if (infoNow && relateDirs(infoNow.dataRoot, next) !== 'same') {
    try {
      personal?.pause(true);
      hub.pauseStateOverview?.(true);
      hub.pauseChat?.(true);
      move = moveDataRoot(infoNow.dataRoot, next);
    } catch (e) {
      personal?.pause(false);
      hub.pauseStateOverview?.(false);
      hub.pauseChat?.(false);
      sendJson(res, 400, { ok: false, error: `搬数据失败，配置没改：${e?.message ?? e}` });
      return true;
    }
  }

  try {
    await hub.saveDataRoot(next);
  } catch (e) {
    // 配置没存上 → 把旧目录名字改回去，别留下"数据搬走了但插件还指着旧路径"的局面
    let undo = '';
    if (move?.moved && move.backup) {
      try {
        fs.renameSync(move.backup, move.from);
        undo = '；数据已搬回原位';
      } catch {
        undo = `；数据搬不回来了，在 ${move.backup}`;
      }
    }
    if (!move?.backup || fs.existsSync(move.from)) {
      personal?.pause(false);
      hub.pauseStateOverview?.(false);
      hub.pauseChat?.(false);
    }
    sendJson(res, 400, { ok: false, error: `${String(e?.message ?? e)}${undo}` });
    return true;
  }

  // 桥接那边也跟上（它是独立进程，重启才读新值）
  const notes = [];
  let bridge = {ok:false,skipped:true,reason:'未配置桥接，已跳过目录同步'};
  if (bridgeConfig) {
    try {
      patchBridgeConfig(bridgeConfig, (doc) => {
        doc.memory = (doc.memory && typeof doc.memory === 'object') ? doc.memory : {};
        doc.memory.dir = path.join(next, 'memory');
        doc.diary = (doc.diary && typeof doc.diary === 'object') ? doc.diary : {};
        doc.diary.dir = path.join(next, 'diary');
        return doc;
      });
      bridge = { ok: true, path: bridgeConfig, root: next };
      notes.push('桥接配置里的 memory.dir / diary.dir 也改了 —— 桥接要重启才读新值');
    } catch (e) {
      bridge = { ok: false, reason: String(e?.message ?? e) };
    }
  }
  // 搬数据的结果（2026-11-22 起：换目录自动搬，不用使用者自己拷）
  if (move?.moved) {
    notes.push(`已搬 ${move.files} 个文件到新目录`
      + (move.links ? `（跳过 ${move.links} 个符号链接）` : ''));
    if (move.backup) notes.push(`旧目录改名留底：${move.backup}（确认没问题再删）`);
    else notes.push(`旧目录没删成（可能有文件被占用），还在 ${move.leftInPlace}`);
  } else if (move?.reason === 'missing') {
    notes.push('旧目录本来就不存在，没有什么要搬的');
  }

  notes.push('插件会自己重启一次并改用新目录（不用重启 DSH）');

  // 重启之后才真正生效，所以这里报的是"将要生效"的值
  let effective = null;
  if (typeof hub.previewPaths === 'function') {
    try { effective = hub.previewPaths(next); } catch { /* 预览失败就算了 */ }
  }

  sendJson(res, 200, {
    ok: true,
    dataRoot: next,
    effective,
    move,
    bridge,
    notes,
  });
  return true;
}

export async function handleGetFs({ res, url, sendJson, describe }) {
  try {
    const q = url.searchParams.get('path');
    const out = listDir(q);
    const info = describe ? describe() : null;
    out.currentDataRoot = info?.dataRoot ?? null;
    out.probe = {};
    if (out.path) out.probe = { ...probeDataRoot(out.path), relation: info ? relateDirs(info.dataRoot, out.path) : 'other' };
    sendJson(res, 200, { ok: true, ...out });
  } catch (e) {
    sendJson(res, 400, { ok: false, error: String(e?.message ?? e) });
  }
  return true;
}
