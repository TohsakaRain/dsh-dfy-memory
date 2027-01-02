/**
 * lib/chatlog.js —— 从 DSH 会话日志里抽取「人和她的对话」
 * ============================================================================
 * 数据源：~/.dsh/sessions/<工作区哈希>/session-<id>/session.v4.jsonl.zstd
 *   · 你说的    <- user/message 里【本次消息快照】的 JSON（时间 = 唤醒时间 - ago）
 *   · 她说的    <- 旧路径用 qq_send_* 的参数估算，不能证明平台逐条发送成功
 *   · 去重      <- 你用 messageId，她用 callId
 *
 * 这个模块同时服务两件事：
 *   (5) 聊天记录归档（tools/export-daily-logs.mjs 的逻辑搬进来）
 *   (7) 7 天滑动窗口（context/）
 *
 * 注意：本文件刻意不用模板字符串 —— 之前版本在某个中文模板里踩过
 *      "Unexpected identifier '$'"，改成拼接后一切正常。
 * ============================================================================
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import z from 'node:zlib';
import { decompressAll } from './zstd-multi.js';
import { validId } from './session-binding.js';

const SEND_TOOLS = {
  qq_send_message: function (a) { return toList(a.messages === undefined ? a.message : a.messages); },
  qq_send_burst: function (a) { return toList(a.messages); },
  qq_reply: function (a) { return toList(a.message); },
  qq_send_group_message: function (a) { return toList(a.message); },
  qq_send_private_message: function (a) { return toList(a.message); },
  qq_send_sticker: function () { return ['[表情]']; },
  qq_send_voice: function (a) { return [a.text ? '[语音] ' + String(a.text) : '[语音]']; },
  qq_send_poke: function () { return ['[戳一戳]']; },
};

function toList(v) {
  if (v === undefined || v === null) return [];
  if (Array.isArray(v)) return v.map(function (x) { return String(x).trim(); }).filter(Boolean);
  const s = String(v).trim();
  if (s.startsWith('[') && s.endsWith(']')) {
    try {
      const arr = JSON.parse(s);
      if (Array.isArray(arr)) return arr.map(function (x) { return String(x).trim(); }).filter(Boolean);
    } catch (e) { /* 不是 JSON 就当普通文本 */ }
  }
  return s ? [s] : [];
}

function agoToMs(ago) {
  const m = String(ago === undefined || ago === null ? '' : ago).trim().match(/^(\d+(?:\.\d+)?)\s*([smhd])$/i);
  if (!m) return 0;
  const unit = { s: 1000, m: 60000, h: 3600000, d: 86400000 }[m[2].toLowerCase()];
  return Math.round(Number(m[1]) * unit);
}

function snapshotOf(text) {
  const m = text.match(/【本次消息快照】\s*(\{[\s\S]*?\})\s*\n\s*以上消息/);
  if (!m) return null;
  try { return JSON.parse(m[1]); } catch (e) { return null; }
}

function pad2(n) { return String(n).padStart(2, '0'); }

export function dayOf(ts) {
  const d = new Date(ts);
  return String(d.getFullYear()) + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
}

export function clockOf(ts) {
  const d = new Date(ts);
  return pad2(d.getHours()) + ':' + pad2(d.getMinutes()) + ':' + pad2(d.getSeconds());
}

/** zstd 解压是否可用（Electron/Node 版本差异会导致没有） */
export function zstdAvailable() {
  return typeof z.zstdDecompressSync === 'function';
}

export function sessionsRoot() {
  // Electron 里 os.homedir() 偶尔不等于用户目录，USERPROFILE 优先
  const home = process.env.USERPROFILE || os.homedir();
  return path.join(process.env.DSH_HOME || path.join(home,'.dsh'), 'sessions');
}

/** 只接受唯一的、大小写完全一致的会话目录，不跟随链接。 */
export function findSessions({root=sessionsRoot(),chatSessionId:sid}={}) {
  if (!validId(sid)) return [];
  const out = [];
  try {
    for (const ws of fs.readdirSync(root,{withFileTypes:true})) {
      if (!ws.isDirectory()) continue;
      const dir = path.join(root,ws.name);
      if (!fs.readdirSync(dir,{withFileTypes:true}).some(e=>e.name===sid && e.isDirectory())) continue;
      const file=path.join(dir,sid,'session.v4.jsonl.zstd');
      const st=fs.lstatSync(file);
      if (!st.isFile() || st.nlink!==1) return [];
      out.push({sessionId:sid,file,mtime:st.mtimeMs,ws:ws.name});
    }
  } catch { return []; }
  return out.length===1 ? out : [];
}

/* ── 最近一次上下文压缩（1129 改造计划 第 2 项）──────────────────────── */

const ZSTD_MAGIC = Buffer.from([0x28, 0xb5, 0x2f, 0xfd]);
/** 首次扫描只读尾部这么多字节：压缩事件几乎总在最近，不必整份解压。 */
const TAIL_BYTES = 4 * 1024 * 1024;
/** 文件路径 → { size, scannedUpTo, best, count } */
const scanCache = new Map();

/** 找出缓冲里所有 zstd 帧起点（与 zstd-multi 同逻辑，但这里只认本地常量）。 */
function magicOffsets(buf) {
  const out = [];
  let i = 0;
  while (i < buf.length - 4) {
    const at = buf.indexOf(ZSTD_MAGIC, i);
    if (at < 0) break;
    out.push(at);
    i = at + 1;
  }
  return out;
}

/**
 * 解一段缓冲里的帧，抽 compaction/end。
 * @returns {{best:{at:number,turn?:number}|null, count:number, lastGoodEnd:number}}
 *   lastGoodEnd = 最后一个**成功解开**的帧在 buf 里的结束偏移。
 *   用它（而不是 buf.length）作为扫描水位的推进点 —— 会话文件可能在
 *   写到一半时被读到，末尾那帧是残缺的；水位推到残缺帧之后，
 *   下一轮就再也读不到它了，那一帧里的压缩事件会永久丢失。
 */
function scanCompactionFrames(buf, skipFirst = false) {
  const starts = magicOffsets(buf);
  let best = null;
  let count = 0;
  let lastGoodEnd = 0;
  for (let k = skipFirst ? 1 : 0; k < starts.length; k++) {
    const s = starts[k];
    const e = k + 1 < starts.length ? starts[k + 1] : buf.length;
    let text;
    try { text = z.zstdDecompressSync(buf.subarray(s, e)).toString('utf8'); } catch { continue; }
    lastGoodEnd = e;
    if (text.indexOf('compaction/end') < 0) continue;
    for (const line of text.split('\n')) {
      if (!line || line.indexOf('compaction/end') < 0) continue;
      let ev; try { ev = JSON.parse(line); } catch { continue; }
      if (ev.type !== 'compaction/end') continue;
      count += 1;
      const at = Number(ev.time) || 0;
      if (at && (!best || at > best.at)) best = { at, turn: ev.data && ev.data.turn };
    }
  }
  return { best, count, lastGoodEnd };
}

/**
 * 扫一个会话文件，返回它最近一次压缩。带增量缓存。
 *
 * ⚠️ 2026-11-30 修的性能事故（必须记住）：
 *   原来这里**每次调用都整份读取 + 逐帧解压**。她的会话文件到 31.6 MB / 34020 帧时，
 *   单次 ≈ 1.1 秒；而这个函数挂在 /api/dfy-memory/prompt-block 的热路径上
 *   （桥接每 30 秒来取一次注入块，只等 600 ms）。结果是 20:46 之后**每次取注入块都超时**，
 *   桥接退回空串 —— 她的长期记忆整晚是空的，日志里 93 条「取注入块失败（timeout）」。
 *   教训：往「每轮/每分钟都跑」的路径上加东西，先量耗时，别只看功能对不对。
 *
 * 现在的做法（两级）：
 *   1. 文件没长 → 直接给上次结果，零 IO（绝大多数调用走这条）；
 *   2. 文件长了 → 只读**新增那段**；没有缓存（首次 / 换文件）时只读尾部 4 MB 再倒着找，
 *      尾部找不到才退回整份扫（罕见，一个文件最多一次）。
 */
function scanSessionFile(file) {
  let st;
  try { st = fs.statSync(file); } catch { return null; }
  const size = st.size;
  if (!size) { scanCache.set(file, { size: 0, scannedUpTo: 0, best: null, count: 0 }); return scanCache.get(file); }

  const cached = scanCache.get(file);
  // ① 一个字节都没长 → 上次的结论仍然成立
  if (cached && cached.scannedUpTo === size) return cached;

  // ② 被截断/换掉（比上次短）→ 缓存作废
  const base = cached && size > cached.scannedUpTo ? cached : null;

  // ③ 增量：只读水位之后的那一段
  if (base) {
    let buf;
    try {
      const fd = fs.openSync(file, 'r');
      try {
        buf = Buffer.allocUnsafe(size - base.scannedUpTo);
        const read = fs.readSync(fd, buf, 0, buf.length, base.scannedUpTo);
        buf = buf.subarray(0, read);
      } finally { fs.closeSync(fd); }
    } catch { return base; }
    const r = scanCompactionFrames(buf);
    const next = {
      size,
      scannedUpTo: base.scannedUpTo + (r.lastGoodEnd || 0),
      best: r.best && (!base.best || r.best.at > base.best.at) ? r.best : base.best,
      count: base.count + r.count,
    };
    scanCache.set(file, next);
    return next;
  }

  // ④ 首次（或换文件）：先读尾部种子
  const tailStart = Math.max(0, size - TAIL_BYTES);
  let seedBuf;
  try {
    const fd = fs.openSync(file, 'r');
    try {
      seedBuf = Buffer.allocUnsafe(size - tailStart);
      const read = fs.readSync(fd, seedBuf, 0, seedBuf.length, tailStart);
      seedBuf = seedBuf.subarray(0, read);
    } finally { fs.closeSync(fd); }
  } catch { return null; }

  const tail = scanCompactionFrames(seedBuf, tailStart > 0);   // 首帧可能是被截断的半帧
  if (tail.best) {
    const rec = { size, scannedUpTo: tailStart + (tail.lastGoodEnd || 0), best: tail.best, count: tail.count };
    scanCache.set(file, rec);
    return rec;
  }

  // ⑤ 尾部没有 → 只能整份扫（一个文件一辈子最多一次）
  let whole;
  try { whole = fs.readFileSync(file); } catch { return null; }
  const full = scanCompactionFrames(whole);
  const rec = { size, scannedUpTo: full.lastGoodEnd || 0, best: full.best, count: full.count };
  scanCache.set(file, rec);
  return rec;
}

/**
 * 查最近一次上下文压缩的时间（1129 改造计划 第 2 项用）。
 *
 * 为什么需要：她说的「机器压完我再看，那时候已经晚了」——DSH 没有 beforeCompaction 钩子，
 * 做不了事前干预；但压缩**后**能在注入里提醒她「漏了什么去补」，这就够用了。
 *
 * 事件形态（实测 11-29 那份会话文件）：
 *   {"type":"compaction/end","time":...,"data":{"compactionId":"...","turn":491}}
 *
 * @param {{root?:string, limitSessions?:number, sessionFile?:string}} [opts]
 * @returns {{at:number, turn?:number, count:number}|null} 没压过返回 null
 *   count = 统计到的压缩条数（增量累计；首次用尾部种子时可能偏小，没人拿它做判断）
 */
export function lastCompactionAt(opts) {
  const o = opts || {};
  const files = [];
  if (o.sessionFile) {
    files.push({ file: o.sessionFile });
  } else {
    const root = o.root || sessionsRoot();
    const limit = Number(o.limitSessions) > 0 ? Number(o.limitSessions) : 2;
    for (const s of findSessions({ root, chatSessionId:o.chatSessionId }).slice(0, limit)) files.push(s);
  }
  let best = null;
  let count = 0;
  for (const f of files) {
    const r = scanSessionFile(f.file);
    if (!r) continue;
    count += r.count;
    if (r.best && (!best || r.best.at > best.at)) best = r.best;
  }
  if (!best || !best.at || best.at < (o.boundAt||0)) return null;
  return { at: best.at, turn: best.turn, count };
}

/** 只给测试用：清掉增量缓存（否则同一进程里改了文件也看不到变化）。 */
export function resetCompactionCache() {
  scanCache.clear();
}

/** 从若干会话文件里抽事件（已去重、已排序） */
export function extractEvents(opts) {
  const o = opts || {};
  const root = o.root || sessionsRoot();
  const limit = Number(o.limitSessions) > 0 ? Number(o.limitSessions) : 4;
  if (!Number.isSafeInteger(o.boundAt) || o.boundAt<=0) return [];
  const sessions = findSessions({ root, chatSessionId:o.chatSessionId }).slice(0, limit);
  if (o.strict && !sessions.length) throw Error('No unique session log');
  const events = [];
  const perSession = [];
  const debugArr = o.debugArr || null;

  for (const sess of sessions) {
    let lines;
    const rec = { sid: String(sess.sessionId).slice(0, 20), bytes: 0, error: null, lines: 0, frames: 0 };
    try {
      const buf = fs.readFileSync(sess.file);
      rec.bytes = buf.length;
      // ⚠️ DSH 宿主的 zstd 只解第一帧，必须逐帧解
      const dec = decompressAll(buf);
      rec.frames = dec.frames;
      if (dec.failed) rec.error = 'bad-frames:' + dec.failed;
      lines = dec.text.split('\n').filter(Boolean);
      rec.lines = lines.length;
    } catch (e) {
      if (o.strict) throw e;
      rec.error = String((e && e.message) || e).slice(0, 120);
      perSession.push(rec);
      continue;
    }
    perSession.push(rec);

    const parsed = [];
    for (const line of lines) {
      try { parsed.push(JSON.parse(line)); } catch (e) { /* 跳过坏行 */ }
    }

    if (o.strict && (rec.error || parsed.length!==lines.length)) throw Error('Incomplete session log');
    if(o.comparison){
      // DSH V4 may prefix the event stream with one unnumbered header.
      if(parsed.length && parsed[0]?.seq===undefined)parsed.shift();
      if(parsed.length!==o.comparison.end || parsed.some((event,i)=>event?.seq!==i))
        throw Error('Incomplete comparison range');
      if(o.nativeChat) o.comparison.inspectBoundary?.(parsed);
    }
    if (o.nativeChat) {
      let direct=false;
      for (const j of parsed) {
        const ts=Number(j.time);
        if (!Number.isFinite(ts) || ts<o.boundAt) continue;
        const user=j.type==='user/message';
        if (!user && j.type!=='assistant/message') continue;
        const msg=user ? j.data : j.data?.message;
        if (msg?.source?.kind!==(user?'user':'model') || !Array.isArray(msg.content)) continue;
        const text=msg.content.filter(c=>c.type==='text' && typeof c.text==='string').map(c=>c.text).join('\n').trim();
        // Bridge prompts may contain the entire role card. Never archive one as a user message.
        if (user && text.includes('【本次消息快照】')) throw Error('QQ source requires QQ mode');
        if (user) direct=true;
        if (!direct || !text || msg.content.some(c=>c.type==='tool-call')) continue;
        events.push({key:'dsh:'+(msg.id ?? j.seq ?? events.length),who:user?'me':'her',text,ts,session:sess.sessionId,native:true,
          ...(o.comparison?{stable:typeof msg.id==='string' && !!msg.id.trim(),seq:j.seq}:{})});
      }
      continue;
    }

    const failed = new Set();
    for (const j of parsed) {
      if (j.type === 'tool/result' && j.data && (j.data.ok === false || j.data.error)) {
        if (j.data.callId) failed.add(j.data.callId);
      }
    }

    for (const j of parsed) {
      if (!Number.isFinite(Number(j.time)) || Number(j.time)<o.boundAt) continue;
      if (j.type === 'user/message') {
        const content = j.data && j.data.content;
        const text = (content && content.find(function (c) { return c.type === 'text'; }) || {}).text || '';
        const snap = snapshotOf(text);
        if (!snap) continue;
        const wakeAt = Number(j.time) || 0;
        const all = [].concat(snap.messages || [], snap.recent || []);
        for (const x of all) {
          const body = String(x.text === undefined || x.text === null ? '' : x.text).trim();
          if (!body || x.isOwner === false) continue;
          events.push({
            key: 'm:' + x.messageId,
            ...(o.comparison?{seq:j.seq,stable:typeof x.messageId==='string' || Number.isSafeInteger(x.messageId)}:{}),
            who: 'me',
            text: body,
            ts: wakeAt - agoToMs(x.ago),
            session: sess.sessionId,
          });
        }
      }
      if (j.type === 'tool/call') {
        const fullName = String((j.data && j.data.name) || '');
        const short = fullName.split('__').pop();
        const pick = SEND_TOOLS[short];
        if (!pick) continue;
        const callId = String((j.data && j.data.callId) || '');
        if (callId && failed.has(callId)) continue;
        let args = {};
        try { args = JSON.parse(String((j.data && j.data.arguments) || '{}')); } catch (e) { continue; }
        const parts = pick(args);
        if (!parts.length) continue;
        const ts = Number(j.time) || 0;
        for (let i = 0; i < parts.length; i++) {
          events.push({ key: 'c:' + callId + ':' + i, who: 'her', text: parts[i], ts: ts + i * 1000, session: sess.sessionId,
            ...(o.comparison?{seq:j.seq,stable:typeof j.data.callId==='string' && !!callId}: {}) });
        }
      }
    }
  }

  const seen = new Set();
  const dedup = [];
  for (const e of events) {
    if (e.ts<o.boundAt) continue;
    if (seen.has(e.key)) {
      if(o.comparison && dayOf(e.ts)===o.comparison.date)o.comparison.duplicates++;
      continue;
    }
    seen.add(e.key);
    dedup.push(e);
  }
  if (debugArr) debugArr.push({ zstd: zstdAvailable(), perSession: perSession });
  return dedup.sort(function (a, b) { return a.ts - b.ts; });
}

/** 按天分组 */
export function groupByDay(events) {
  const map = new Map();
  for (const e of events) {
    const d = dayOf(e.ts);
    if (!map.has(d)) map.set(d, []);
    map.get(d).push(e);
  }
  return map;
}

/** 把一天的事件渲染成人读文本（窗口/归档都用它） */
export function renderDay(day, events) {
  const me = events.filter(function (e) { return e.who === 'me'; }).length;
  const her = events.filter(function (e) { return e.who === 'her'; }).length;
  const lines = ['# ' + day, '', '- 共 ' + events.length + ' 条（你 ' + me + ' / 她 ' + her + '）', ''];
  for (const e of events) {
    lines.push('**' + clockOf(e.ts) + '** ' + (e.who === 'me' ? '你' : '她'), '');
    for (const l of e.text.split('\n')) lines.push('  ' + l);
    lines.push('');
  }
  return lines.join('\n');
}
