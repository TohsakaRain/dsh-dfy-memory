// M10 E4：单一受保护的本地总览写入器。同步/定时/显式导出都经此锁与哈希校验。
import fs from 'node:fs';
import path from 'node:path';
import {createHash, randomUUID} from 'node:crypto';
import {acquire} from './checkpoint.js';

export const OVERVIEW_HEADER = '<!-- dfy-emotion-overview:v1 -->';
export const OVERVIEW_TRAILER = '<!-- dfy-emotion-sha256:';
export const OVERVIEW_FILE = 'emotion.md';
export const OVERVIEW_LOCK = 'emotion.md.lock';
export const BASE_MARKER = '<!-- dfy-emotion-base:v1 -->';
const MAX_TARGET = 256 * 1024;
const sha256 = value => createHash('sha256').update(value).digest('hex');
const canonical = markdown => markdown.replace(/^- 内容更新于（本地时间）：.*$/m, '');

export function ownOverviewMarkdown(bytes) {
  if (!bytes || bytes.length > MAX_TARGET) return null;
  const header = Buffer.from(OVERVIEW_HEADER + '\n');
  if (bytes.length < header.length || !bytes.subarray(0, header.length).equals(header)) return null;
  if (bytes[bytes.length - 1] !== 0x0a) return null;
  const trailerStart = bytes.lastIndexOf(Buffer.from('\n' + OVERVIEW_TRAILER));
  if (trailerStart <= 0) return null;
  const body = bytes.subarray(0, trailerStart + 1);
  const trailer = bytes.subarray(trailerStart + 1).toString('utf8');
  const match = /^<!-- dfy-emotion-sha256:([0-9a-f]{64}) -->\n$/.exec(trailer);
  if (!match || sha256(body) !== match[1]) return null;
  const text = body.toString('utf8');
  if (!Buffer.from(text, 'utf8').equals(body)) return null;
  return text;
}
export function composeOverview(markdown) {
  const body = Buffer.from(markdown, 'utf8');
  return Buffer.concat([body, Buffer.from(OVERVIEW_TRAILER + sha256(body) + ' -->\n', 'utf8')]);
}

const handlers = new Map();
let testHandler = null;
export function registerOverviewHandler(stateDir, fn) {
  if (typeof stateDir === 'function') {
    const previous = testHandler;
    testHandler = stateDir;
    return () => { if (testHandler === stateDir) testHandler = previous; };
  }
  const key = path.resolve(stateDir);
  handlers.set(key, fn);
  return () => { if (handlers.get(key) === fn) handlers.delete(key); };
}
export function setOverviewHandlerForTests(fn) { testHandler = typeof fn === 'function' ? fn : null; }

export function publishEmotionOverview({ stateDir, doc = null, fallbackRender = null, legacyReplay = null,
  clock = Date.now, guard = () => true, sourcePrints = () => '' } = {}) {
  const handler = (typeof stateDir === 'string' ? handlers.get(path.resolve(stateDir)) : null) || testHandler;
  if (typeof handler === 'function') {
    const result = handler({stateDir, doc, clock, guard, sourcePrints});
    if (result !== null && result !== undefined) return result;
  }
  if (typeof fallbackRender !== 'function') return 'error';
  return publishOverview({stateDir, clock, guard, sourcePrints, legacyReplay,
    render: () => fallbackRender().replace(/\n*$/, '\n') + BASE_MARKER + '\n',
    requireMarker: BASE_MARKER});
}

function statId(file) {
  try {
    const st = fs.lstatSync(file, {bigint: true});
    return [st.dev, st.ino, st.size, st.mtimeNs, st.nlink, st.isFile() ? 'f' : st.isDirectory() ? 'd' : 'o'].join(':');
  } catch (error) { return error.code === 'ENOENT' ? null : 'error'; }
}
function dirId(dir) {
  try {
    const st = fs.lstatSync(dir, {bigint: true});
    return st.isDirectory() && !st.isSymbolicLink() ? st.dev + ':' + st.ino : null;
  } catch { return null; }
}

export function publishOverview({ stateDir, render, clock = Date.now, guard = () => true,
  sourcePrints = () => '', legacyReplay = null, requireMarker = null } = {}) {
  if (typeof stateDir !== 'string' || !path.isAbsolute(stateDir)) return 'error';
  if (typeof render !== 'function') return 'error';
  const dirBefore = dirId(stateDir);
  if (!dirBefore) return 'skipped';
  const target = path.join(stateDir, OVERVIEW_FILE), lock = path.join(stateDir, OVERVIEW_LOCK);
  let lockStat = null;
  try { lockStat = fs.lstatSync(lock); } catch (error) { if (error.code !== 'ENOENT') return 'skipped'; }
  if (lockStat && (!lockStat.isFile() || lockStat.isSymbolicLink() || lockStat.nlink !== 1)) return 'skipped';
  let held = false, tmp = null, placeholder = null;
  try {
    try { held = acquire(lock); } catch { return 'skipped'; }
    if (!held) return 'skipped';
    const canWrite = () => { try { return guard() !== false; } catch { return false; } };
    if (!canWrite() || dirId(stateDir) !== dirBefore) return 'skipped';
    const targetBefore = statId(target), printsBefore = sourcePrints();
    let previous = null;
    if (targetBefore !== null) {
      if (targetBefore === 'error') return 'skipped';
      let stat;
      try { stat = fs.lstatSync(target); } catch { return 'error'; }
      if (!stat.isFile() || stat.isSymbolicLink() || stat.nlink !== 1 || stat.size > MAX_TARGET) return 'skipped';
      let bytes;
      try { bytes = fs.readFileSync(target); } catch { return 'error'; }
      previous = ownOverviewMarkdown(bytes);
      if (previous === null) {
        let replay = false;
        try { replay = typeof legacyReplay === 'function' && legacyReplay(bytes) === true; } catch { replay = false; }
        if (!replay) return 'skipped';
        const backup = target + '.before-m10';
        try {
          const existing = fs.lstatSync(backup);
          if (!existing.isFile() || existing.isSymbolicLink() || existing.nlink !== 1 ||
              !fs.readFileSync(backup).equals(bytes)) return 'skipped';
        } catch (error) {
          if (error.code !== 'ENOENT') return 'skipped';
          try { fs.writeFileSync(backup, bytes, {flag: 'wx', mode: 0o600}); }
          catch { return 'skipped'; }
          if (!fs.readFileSync(backup).equals(bytes)) return 'skipped';
        }
        previous = null;
      }
    }
    if (!canWrite()) return 'skipped';
    let markdown;
    try { markdown = render(); } catch { return 'error'; }
    if (typeof markdown !== 'string' || !markdown.trim()) return 'error';
    const text = markdown.endsWith('\n') ? markdown : markdown + '\n';
    const content = composeOverview(OVERVIEW_HEADER + '\n' + text);
    if (content.length > MAX_TARGET) return 'error';
    if (previous !== null && requireMarker && !previous.includes(requireMarker)) return 'skipped';
    if (previous !== null && canonical(previous) === canonical(OVERVIEW_HEADER + '\n' + text)) return 'unchanged';
    if (!canWrite() || dirId(stateDir) !== dirBefore || sourcePrints() !== printsBefore ||
        statId(target) !== targetBefore) return 'skipped';
    tmp = path.join(stateDir, OVERVIEW_FILE + '.' + randomUUID() + '.tmp');
    fs.writeFileSync(tmp, content, {flag: 'wx', mode: 0o600});
    const readBack = fs.readFileSync(tmp);
    if (!readBack.equals(content)) return 'error';
    if (!canWrite() || dirId(stateDir) !== dirBefore || sourcePrints() !== printsBefore ||
        statId(target) !== targetBefore) return 'skipped';
    if (targetBefore === null) {
      try { fs.linkSync(tmp, target); fs.unlinkSync(tmp); tmp = null; return 'written'; }
      catch (error) { if (error.code === 'EEXIST') return 'skipped'; }
      let fd = null;
      try {
        fd = fs.openSync(target, 'wx', 0o600);
        fs.closeSync(fd); fd = null;
        const created = fs.lstatSync(target, {bigint: true});
        if (!created.isFile() || created.size !== 0n || created.nlink !== 1n) return 'skipped';
        placeholder = {dev: created.dev, ino: created.ino};
        if (!canWrite() || dirId(stateDir) !== dirBefore || sourcePrints() !== printsBefore ||
            !fs.lstatSync(target, {bigint: true}).isFile()) return 'skipped';
        const current = fs.lstatSync(target, {bigint: true});
        if (current.dev !== placeholder.dev || current.ino !== placeholder.ino || current.size !== 0n) return 'skipped';
        fs.renameSync(tmp, target);
        tmp = null; placeholder = null;
        return 'written';
      } catch (error) {
        if (fd !== null) { try { fs.closeSync(fd); } catch {} }
        if (error.code === 'EEXIST') return 'skipped';
        return 'error';
      }
    }
    try { fs.renameSync(tmp, target); tmp = null; return 'written'; }
    catch { return 'error'; }
  } catch { return 'error'; }
  finally {
    if (tmp) { try { fs.unlinkSync(tmp); } catch {} }
    if (placeholder) {
      try {
        const st = fs.lstatSync(target, {bigint: true});
        if (st.isFile() && st.nlink === 1n && st.dev === placeholder.dev && st.ino === placeholder.ino && st.size === 0n)
          fs.unlinkSync(target);
      } catch {}
    }
    if (held) { try { fs.unlinkSync(lock); } catch {} }
  }
}
