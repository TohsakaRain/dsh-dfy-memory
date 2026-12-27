/**
 * lib/inject-parts.js —— 自注入的内容块
 * ============================================================================
 * 插件自己往 system prompt 里拼的几段，全部来自**插件自己的数据根**：
 *
 *   diary      今天日记写没写       <dataRoot>/diary/
 *   memory     长期记忆             <dataRoot>/memory/memory.json
 *   mood       心情 + 好感度        <dataRoot>/state/emotion.json
 *   promises   答应过的事           <dataRoot>/state/commitments.json
 *   time       时间感（星期/节假日） <dataRoot>/state/holidays.json
 *
 * 措辞对齐 QQ 桥接里那几段（同一批数据、同一套话说），这样切过来读起来没差别。
 *
 * ⚠️ 桥接的时间感还多一句「最新一条消息是多久以前发的」——那需要消息状态，
 *    属于宿主，不在插件里；这里只给「现在几点、星期几、是不是工作日」。
 */
import { isCurrentPromise } from './commitments.js';
import fs from 'node:fs';
import path from 'node:path';

/** 可选的块（顺序 = 拼进提示词的顺序，跟桥接那边一致：日记 → 记忆 → 心情 → 承诺 → 时间感）。 */
export const SELF_INJECT_PARTS = Object.freeze(['diary', 'memory', 'mood', 'promises', 'time']);

/** 给设置页用的中文名。 */
export const PART_LABELS = Object.freeze({
  diary: '今天日记',
  memory: '长期记忆',
  mood: '心情 + 好感度',
  promises: '答应过的事',
  time: '时间感',
});

/** 归一化 parts：去重、只认已知名字、空 → 全开。 */
export function normalizeParts(input, fallback = SELF_INJECT_PARTS) {
  const list = (Array.isArray(input) ? input : typeof input === 'string' ? input.split(',') : [])
    .map((s) => String(s ?? '').trim())
    .filter(Boolean);
  if (!list.length) return [...fallback];
  const valid = [...new Set(list.filter((n) => SELF_INJECT_PARTS.includes(n)))];
  return valid.length ? valid : [...fallback];
}

/* ── 时间感（数据：<dataRoot>/state/holidays.json）────────────────────── */

const WEEK = ['日', '一', '二', '三', '四', '五', '六'];
const pad2 = (n) => String(n).padStart(2, '0');

export function loadHolidays(file) {
  try {
    const raw = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
    return { years: raw && typeof raw.years === 'object' ? raw.years : {}, ok: true };
  } catch {
    return { years: {}, ok: false };
  }
}

export function ymd(ms) {
  const d = new Date(Number(ms));
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

export function dayInfo(ms, table) {
  const d = new Date(Number(ms));
  const date = ymd(ms);
  const weekday = WEEK[d.getDay()];
  const year = table?.years?.[String(d.getFullYear())];
  if (!year) {
    const off = d.getDay() === 0 || d.getDay() === 6;
    return { date, weekday, kind: off ? 'weekend' : 'workday', label: '', off, knownYear: false };
  }
  const holiday = year.holidays?.[date];
  if (holiday) return { date, weekday, kind: 'holiday', label: holiday, off: true, knownYear: true };
  const makeup = year.workdays?.[date];
  if (makeup) return { date, weekday, kind: 'makeup', label: makeup, off: false, knownYear: true };
  const weekend = d.getDay() === 0 || d.getDay() === 6;
  return { date, weekday, kind: weekend ? 'weekend' : 'workday', label: '', off: weekend, knownYear: true };
}

export function statusText(info, { short = false } = {}) {
  switch (info?.kind) {
    case 'holiday': return short ? `${info.label}·假` : `${info.label}·放假`;
    case 'makeup': return short ? `${info.label}·班` : `${info.label}·调休上班`;
    case 'weekend': return '周末';
    default: return '工作日';
  }
}

export function formatNow(ms = Date.now(), table = null) {
  const d = new Date(Number(ms));
  const info = dayInfo(ms, table);
  return `${info.date} 星期${info.weekday} ${pad2(d.getHours())}:${pad2(d.getMinutes())}（${statusText(info)}）`;
}

export function timeLine(now = Date.now(), table = null) {
  return `【时间感】现在 ${formatNow(now, table)}`;
}

/* ── 今天日记 ─────────────────────────────────────────────────────── */

export function diaryLine(snap = {}) {
  const n = Number(snap?.todaySections) || 0;
  if (n > 0) return `【今天日记】已写 ${n} 段`;
  return snap?.lastDate ? `【今天日记】还没写（上次 ${snap.lastDate}）` : '【今天日记】还没写';
}

/* ── 答应过的事 ───────────────────────────────────────────────────── */

export function promisesLine(items, format, now = Date.now(), {max=3, readOnly=false}={}) {
  if (!Array.isArray(items) || !items.length) return '';
  // 未提醒且有明确时间的承诺排在前面，再用最近记录补足。
  const ordered = [...items].sort((a,b) =>
    Number(!!a.notifiedAt) - Number(!!b.notifiedAt)
    || (Number(a.dueAt) || Infinity) - (Number(b.dueAt) || Infinity)
    || (Number(b.createdAt) || 0) - (Number(a.createdAt) || 0));
  const txt = typeof format === 'function' ? format(ordered.slice(0,max), { max, now }) : '';
  if (!txt) return '';
  const hint = readOnly ? '' : '\n（兑现不勉强。每日或每周计划做完本次用 dfy_promise 的 today，整件完成用 finish，取消用 dfy_promise_drop。）';
  return '【你答应过的事】\n' + txt + hint;
}

/** 每次桥接唤醒需要的当前状态。不要在这里读取或消费一次性提醒。 */
function promiseBlock({facade, now, promiseMode, messages, readOnly}, priority) {
  const legacy = promiseMode === 'legacy';
  // 仅匹配当前回合的用户文本，不保存消息。快照和桥接没有当轮消息时持续展示。
  const inputs = promiseMode === 'keyword' && Array.isArray(messages)
    ? messages.filter(m => m.role === 'user' && m.source?.kind !== 'dfy-memory')
      .flatMap(m => typeof m.content === 'string' ? [m.content] :
        (m.content ?? []).filter(p => p.type === 'text').map(p => p.text))
    : null;
  const items = (facade.promises?.list?.() ?? []).filter(x => {
    if (!x?.text || !isCurrentPromise(x, now)) return false;
    const urgent = !x.notifiedAt && x.dueAt && Number(x.dueAt) <= now + 3600000;
    if (legacy && priority) return urgent;
    if (!urgent && inputs?.length && x.kind === 'standing' && x.trigger) {
      return inputs.some(text => text.includes(x.trigger));
    }
    return true;
  });
  return promisesLine(items, facade.promises?.format?.bind(facade.promises), now,
    {max:legacy ? 3 : items.length, readOnly});
}

export function currentStateBlock(options) {
  const {parts, facade, who, now} = options;
  const want = new Set(normalizeParts(parts));
  const lines = [];
  if (want.has('promises')) {
    try { lines.push(promiseBlock(options, true)); }
    catch { /* 承诺文件异常时仍投递心情和长期记忆。 */ }
  }
  if (want.has('mood')) lines.push(facade.emotion?.format?.({who, now, nudge:false}));
  return lines.filter(Boolean).join('\n\n');
}

/* ── 拼装 ─────────────────────────────────────────────────────────── */

/**
 * 把选中的块拼成一段文本（顺序固定：日记 → 记忆 → 心情 → 承诺 → 时间感）。
 * 任何一块出错都跳过它，不影响别的块。
 *
 * @param {object} opts
 * @param {string[]} opts.parts        要哪些块（空 = 全开）
 * @param {number}   opts.now
 * @param {object}   opts.facade       插件的门面（memory/emotion/promises/diary）
 * @param {string}   opts.who          好感度用谁（一般是桥接 config 的 ownerQQ）
 * @param {string}   opts.holidaysFile <dataRoot>/state/holidays.json
 * @param {Function} [opts.log]
 */
export function composeSelfInject({ parts, now = Date.now(), facade, who = '', holidaysFile = '', log = () => {}, variant = 'small', capture, promiseMode, messages, readOnly } = {}) {
  const want = new Set(normalizeParts(parts));
  const segs = [];

  if (want.has('diary')) {
    try { const t = diaryLine(facade?.diary?.status?.(new Date(now))); if (t) segs.push(t); }
    catch (e) { log('[dfy-memory] 日记块跳过：' + (e?.message ?? e)); }
  }
  if (want.has('memory')) {
    try {
      // variant === 'full' → 要"每 N 轮那份完整回忆"（2026-11-29）
      const get = variant === 'full' ? (facade?.memory?.forPromptFull || facade?.memory?.forPrompt) : facade?.memory?.forPrompt;
      const t = String(get?.call(facade?.memory, now, capture) ?? '').trim();
      if (t) segs.push(t);
    }
    catch (e) { log('[dfy-memory] 记忆块跳过：' + (e?.message ?? e)); }
  }
  if (want.has('mood')) {
    try {
      const t = String(facade?.emotion?.format?.({ who, now, nudge:false }) ?? '').trim();
      if (t) segs.push(t);
    } catch (e) { log('[dfy-memory] 心情块跳过：' + (e?.message ?? e)); }
  }
  if (want.has('promises')) {
    try {
      const t = promiseBlock({facade, now, promiseMode, messages, readOnly}, false);
      if (t) segs.push(t);
    } catch (e) { log('[dfy-memory] 承诺块跳过：' + (e?.message ?? e)); }
  }
  if (want.has('time')) {
    try {
      const table = holidaysFile ? loadHolidays(holidaysFile) : null;
      const t = timeLine(now, table);
      if (t) segs.push(t);
    } catch (e) { log('[dfy-memory] 时间感块跳过：' + (e?.message ?? e)); }
  }

  // ⭐ 2026-11-30（1129 改造计划 第 1b 项）：角色卡变更通知。
  //    她要的是"知情权"：老大改卡她不觉得被侵犯，但得能看到改了什么。
  //    这里只在"变了且她还没看过"时插一行——不是每轮都念，免得变成噪声。
  try {
    const t = roleNoticeLine(facade, now);
    if (t) segs.push(t);
  } catch (e) { log('[dfy-memory] 角色卡提醒跳过：' + (e?.message ?? e)); }

  // ⭐ 2026-11-30（第 4 项）：没干完的事提一句（挂满 3 小时、当天没提过才提）
  try {
    const t = String(facade?.unfinished?.notice?.(now) ?? '').trim();
    if (t) segs.push(t);
  } catch (e) { log('[dfy-memory] 未完成提醒跳过：' + (e?.message ?? e)); }
  // ⭐ 2026-11-30（第 2 项）：压缩后自检提醒。
  //    她说的「机器压完我再看，那时候已经晚了」——压不了前置干预（DSH 没有 beforeCompaction 钩子），
  //    但能让"压缩后补漏"变成一条明确动作：按回忆目的选择来源。
  try {
    const t = compactionNoticeLine(facade, now);
    if (t) segs.push(t);
  } catch (e) { log('[dfy-memory] 压缩提醒跳过：' + (e?.message ?? e)); }

  return segs.join('\n\n');
}

/** 角色卡变了就说一行；她 dfy_role_read/diff 过后自动消失。 */
export function roleNoticeLine(facade, now = Date.now()) {
  const role = facade?.role;
  if (!role || typeof role.check !== 'function') return '';
  let r;
  try { r = role.check(); } catch { return ''; }
  if (!r || !r.changed) return '';
  if (r.first) {
    // 第一次只默默记录指纹，不打扰
    try { role.markSeen?.(); } catch { /* 忽略 */ }
    return '';
  }
  const d = Number(r.delta) || 0;
  return `【角色卡变了】${r.name}　${d >= 0 ? '+' : ''}${d} 字节（${new Date(r.to.mtimeMs).toLocaleString('zh-CN', { hour12: false })}）。`
    + '想核对：dfy_role_read()（读全文）或 dfy_role_diff()（看变没变）。改的人是老大，你只有知情权。';
}

/** 压缩发生过就说一行，提示她补漏。 */
export function compactionNoticeLine(facade, now = Date.now()) {
  const ctx = facade?.window;
  if (!ctx || typeof ctx.lastCompaction !== 'function') return '';
  let c;
  try { c = ctx.lastCompaction(); } catch { return ''; }
  if (!c || !c.at) return '';
  // 只在"压缩之后还没补过"的时间窗内提醒（默认 6 小时），免得一直挂在那儿
  const quietMs = 6 * 60 * 60 * 1000;
  if (now - Number(c.at) > quietMs) return '';
  if (c.acknowledgedAt && Number(c.acknowledgedAt) >= Number(c.at)) return '';
  const hours = Math.max(1, Math.round((now - Number(c.at)) / 3600000));
  return `【你刚被压过】${hours} 小时前上下文压缩过一次（只剩摘要）。`
    + '回顾经过看 dfy_context_get，原话查 dfy_context_raw，感受看日记。仅在有长期价值的新认识时保存记忆。';
}
