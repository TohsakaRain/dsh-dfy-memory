// M10 E4：emotion.md 的单一受保护写入器。定时、保存回调与显式导出共用发布原语。
import fs from 'node:fs';
import path from 'node:path';
import {collectStateOverview, renderStateOverview} from './state-overview.js';
import {publishOverview, registerOverviewHandler} from './overview-publish.js';
import {loadEmotion, renderEmotionMarkdown} from './emotion.js';

const SOURCES = ['emotion.json', 'commitments.json', 'unfinished.json', 'autonomy.json',
  'daily-diary.json', 'maintenance.json'];
function printOf(file) {
  try {
    const st = fs.lstatSync(file, {bigint: true});
    return [st.dev, st.ino, st.size, st.mtimeNs, st.nlink, st.isFile() ? 'f' : 'd'].join(':');
  } catch (error) { return error.code === 'ENOENT' ? 'missing' : 'error'; }
}
function legacyReplay(stateDir, bytes) {
  try {
    const text = bytes.toString('utf8');
    const match = /> 由 emotion\.js 生成，别手改（改 tools 那边）。更新于 (\d{4}-\d{2}-\d{2} \d{2}:\d{2})/.exec(text);
    if (!match) return false;
    const now = Date.parse(match[1].replace(' ', 'T') + ':00');
    if (!Number.isFinite(now)) return false;
    const doc = loadEmotion(path.join(stateDir, 'emotion.json'));
    const current = renderEmotionMarkdown(doc, {now});
    const legacy = current.replace(/^- 内容更新于（本地时间）：.*$/m,
      '> 由 emotion.js 生成，别手改（改 tools 那边）。更新于 ' + match[1]);
    return Buffer.from(legacy, 'utf8').equals(bytes);
  } catch { return false; }
}

export function createStateOverviewWriter({stateDir, binding, emotionMode = 'legacy', readOnly = false,
  clock = Date.now, paths = null, readHealth = null, log = () => {}} = {}) {
  const usable = typeof stateDir === 'string' && path.isAbsolute(stateDir);
  let stopped = false, paused = false, started = false, timer = null, unsubscribe = null;
  let warnedAt = 0;
  const warn = message => {
    const now = clock();
    if (warnedAt + 60000 > now) return;
    warnedAt = now;
    try { log(message); } catch {}
  };
  const sourcePrints = () => SOURCES.map(name => printOf(path.join(stateDir, name))).join(';') + '|' +
    (() => {
      try {
        const current = binding?.read?.();
        return JSON.stringify([current?.error ?? null, current?.grant ?? null,
          current?.revision ?? null, current?.chatSessionId ?? null, current?.personaId ?? null]);
      } catch { return 'error'; }
    })();
  const guard = () => {
    if (!usable || stopped || paused || readOnly) return false;
    try {
      const current = binding?.read?.();
      // Revoked or unbound sessions are not authorized to refresh a shared
      // overview, even if old files remain on disk.
      if (!current || current.error || !current.chatSessionId || !current.grant) return false;
    } catch { return false; }
    return true;
  };
  function renderFull() {
    try {
      const snapshot = collectStateOverview({stateDir, binding, emotionMode, now: clock(), paths, readHealth});
      let markdown = renderStateOverview(snapshot);
      if (markdown.startsWith('<!-- dfy-state-overview:v1 -->\n')) markdown = markdown.slice('<!-- dfy-state-overview:v1 -->\n'.length);
      return markdown;
    } catch { return null; }
  }
  function tick() {
    if (!usable || stopped || paused || readOnly) return 'skipped';
    const markdown = renderFull();
    if (!markdown) { warn('[state-overview] 生成总览失败，保留原版本'); return 'error'; }
    return publishOverview({stateDir, render: () => markdown, clock, guard, sourcePrints,
      legacyReplay: bytes => legacyReplay(stateDir, bytes)});
  }
  const unregister = registerOverviewHandler(stateDir, ({stateDir: dir, doc}) => {
    if (!usable || dir !== path.resolve(stateDir)) return null;
    if (stopped || paused || readOnly || !doc) return 'skipped';
    const markdown = renderFull();
    if (!markdown) return 'error';
    return publishOverview({stateDir, render: () => markdown, clock, guard, sourcePrints,
      legacyReplay: bytes => legacyReplay(stateDir, bytes)});
  });
  function stop() {
    stopped = true;
    if (timer) { clearInterval(timer); timer = null; }
    if (typeof unsubscribe === 'function') { try { unsubscribe(); } catch {} unsubscribe = null; }
    unregister();
  }
  function start() {
    if (!usable || stopped || started) return stop;
    started = true;
    tick();
    timer = setInterval(tick, 30000);
    timer.unref?.();
    if (typeof binding?.subscribe === 'function') {
      try { unsubscribe = binding.subscribe(() => { tick(); }); } catch { unsubscribe = null; }
    }
    return stop;
  }
  function pause(value) { paused = value === true; }
  return {start, tick, pause, stop};
}
