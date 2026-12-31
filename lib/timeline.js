/**
 * 跨会话时间线（1129 改造计划 第 5 项）
 * ============================================================================
 * 她说的：「我这边有私聊，B 站另开一个窗口的话，两边互相不知道对方干了什么。
 *           同一天里发生的事，散成几段，我自己拼不回来。」
 *
 * 现状核过：数据**已经共享**（memory/diary/works/context/mailbox 都在同一个 dataRoot），
 * 缺的只是「一个能一次读全的入口」。所以这里不新建数据，只做**只读聚合**：
 *
 *   私聊对话   <dataRoot>/context/<日期>/*.md   （窗口滚动产出的当天记录）
 *   日记       <dataRoot>/diary/<日期>.md
 *   作品        <dataRoot>/works/                 （当天新建/改过的）
 *   信箱       <dataRoot>/mailbox/               （当天收发的）
 *   值班日报   ~/.dsh/bili-duty/out/<日期>.md    （只读，不归插件管）
 *
 * 关键取舍：**只读、按需查、不注入**。别把它塞进每轮 prompt —— 那是上下文预算杀手。
 */
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { validFile } from './works.js';

const ymd = (d) => {
  const x = d instanceof Date ? d : new Date(d);
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
};

const hhmm = (ms) => {
  const d = new Date(ms);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};

const readSafe = (file, max = 200000) => {
  try {
    const st = fs.statSync(file);
    if (!st.isFile()) return '';
    const buf = fs.readFileSync(file);
    return buf.slice(0, max).toString('utf8');
  } catch { return ''; }
};

/** 递归找某一天改动过的文件（只看 mtime，不读内容）。 */
function filesTouchedOn(dir, day, { maxDepth = 3 } = {}) {
  const out = [];
  const walk = (d, depth) => {
    if (depth > maxDepth) return;
    let entries = [];
    try { entries = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      const full = path.join(d, e.name);
      if (e.isDirectory()) { walk(full, depth + 1); continue; }
      if (!e.isFile()) continue;
      try {
        const st = fs.statSync(full);
        if (ymd(st.mtimeMs) === day) out.push({ file: full, at: st.mtimeMs, size: st.size });
      } catch { /* 忽略 */ }
    }
  };
  walk(dir, 0);
  return out.sort((a, b) => a.at - b.at);
}

/**
 * 从当天的原始聊天记录里，抓某一段区间内**最早的精确时刻**。
 *
 * 为什么要这个（2026-12-01 老大指出来的）：她当天的日记把「上午写完第八回」
 * 写成了上午，实际是 19:01。查下来时间线对「私聊」只给区间（「17:00～22:00」），
 * 她看到区间就按"一天该有的样子"顺下来了。
 * 作品/信箱/日记三路本来就精确到分，只有私聊这一路是区间 —— 补齐它。
 *
 * ⚠️ 刻意把 root 当参数传，不用模块级变量：
 *    这个模块可能被并发调用（她一边写日记、值守窗口一边跑），
 *    共享可变状态会让两个日子互相串。
 *
 * @returns {string} 'HH:MM' 或 ''（找不到就退回区间显示）
 */
function firstClockInRange(root, day, rangeRaw, chat) {
  const d = String(day ?? '');
  const file = path.join(root, 'archive', 'chat-logs', d.slice(0, 7), `${d}.md`);
  const raw = chat?.journal ? (chat.rawText?.(d) ?? '') : readSafe(file, 400000);
  if (!raw) return '';

  const zh = { 零: 0, 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };
  const toHour = (s) => {
    const t = String(s ?? '').trim();
    if (/^\d{1,2}$/.test(t)) return Number(t);
    // 中文数字：十七 → 17，二十三 → 23，十 → 10
    const m = /^([一二三四五六七八九]?)(十?)([一二三四五六七八九]?)$/.exec(t);
    if (!m) return null;
    const [, a, ten, b] = m;
    if (!ten) return a ? zh[a] : null;
    const head = a ? zh[a] * 10 : 10;
    return head + (b ? zh[b] : 0);
  };

  const range = String(rangeRaw ?? '');
  let startMin = null;
  const num = /(\d{1,2}):(\d{2})\s*[～~\-–—]\s*(\d{1,2}):(\d{2})/.exec(range);
  if (num) {
    startMin = Number(num[1]) * 60 + Number(num[2]);
  } else {
    const cn = /^([一二三四五六七八九十]+)点(?:\S*?)\s*到\s*([一二三四五六七八九十]+)点/.exec(range);
    if (cn) {
      const h = toHour(cn[1]);
      if (h != null) startMin = h * 60;
    }
  }
  if (startMin == null) return '';

  // 原始记录里每条是 `**HH:MM:SS** Her/You`；取 >= 起点的第一条
  for (const line of raw.split('\n')) {
    const m = /^\*\*(\d{2}):(\d{2}):(\d{2})\*\*/.exec(line);
    if (!m) continue;
    if (Number(m[1]) * 60 + Number(m[2]) >= startMin) return `${m[1]}:${m[2]}`;
  }
  return '';
}

/**
 * 当天时间线。
 *
 * @param {object} opts
 * @param {string} opts.dataRoot 数据根目录
 * @param {string} [opts.day] YYYY-MM-DD，默认今天
 * @param {string} [opts.biliDutyDir] B站值班目录（默认 ~/.dsh/bili-duty）
 * @returns {{ok:boolean, day:string, items:Array<{at:number,time:string,kind:string,text:string}>, summary:string}}
 */
export function buildTimeline({ dataRoot, day, biliDutyDir, chat } = {}) {
  const target = day || ymd(new Date());
  const root = String(dataRoot || '');
  if (!root) return { ok: false, day: target, items: [], summary: '没有 dataRoot，读不到任何东西' };
  const items = [];

  // ① 私聊对话窗口（context/<day>.md 或 context/<YYYY-MM>/<day>.md）
  const ctxCandidates = [
    path.join(root, 'context', `${target}.md`),
    path.join(root, 'context', `${target}.s.md`),
    path.join(root, 'context', `${target}.full.md`),
    path.join(root, 'context', target.slice(0, 7), `${target}.md`),
    path.join(root, 'context', target.slice(0, 7), `${target}.s.md`),
  ];
  let ctxText = '';
  if (chat?.journal) {
    try { ctxText = chat.windowText?.(target) || ''; } catch { ctxText = ''; }
  } else {
    for (const f of ctxCandidates) {
      const t = readSafe(f);
      if (t) { ctxText = t; break; }
    }
  }
  if (ctxText) {
    // 窗口文件的真实格式（实测 2026-11-29.s.md）：
    //   <!-- dfy-window: ... -->
    //   【2026-11-29 纪要】
    //
    //   一、凌晨（零点到两点四十五）
    //   ...正文...
    //
    //   二、中午到傍晚（十二点到十七点）
    //   · 第七回《等》写完：…
    //
    // 所以按「一、时间段（…）」切段，每段取第一条要点当代表。
    // 没有这种结构的老文件退回"整篇给个字数"。
    // ⚠️ 2026-12-01：原来这个正则要求「）」在行尾（`\s*$`），
    //    所以「## 一、下午（13:49～17:00）· 我的第一天」这种带了尾巴的标题匹配不上，
    //    整段直接掉进下面的 fallback 分支 —— 那分支虽然也是按时刻走的，但没有 clockExact 标记。
    //    现在放开：括号后面允许还有别的字。
    const segRe = /^[一二三四五六七八九十]+、\s*(.+?)（([^）]+)）(.*)$/gm;
    const segs = [];
    let m;
    while ((m = segRe.exec(ctxText))) {
      segs.push({ title: m[1].trim(), range: m[2].trim(), index: m.index });
    }
    if (segs.length) {
      for (let i = 0; i < segs.length; i += 1) {
        const start = segs[i].index;
        const end = i + 1 < segs.length ? segs[i + 1].index : ctxText.length;
        const block = ctxText.slice(start, end);
        // 取第一条「·」或第一句非空正文当代表
        const bullet = block.split('\n').find((l) => /^\s*[·\-*]\s+/.test(l));
        const firstPara = block.split('\n').slice(1).map((l) => l.trim()).find((l) => l && !/^[一二三四五六七八九十]+、/.test(l));
        const pick = (bullet || firstPara || '').replace(/^\s*[·\-*]\s+/, '').trim();
        // ⭐ 2026-12-01：区间 → 精确时刻。抓不到就老实退回区间，别编。
        //
        // 三种情况都要认（这里踩过一次）：
        //   · 新纪要按「一、白天（19:37 前，记录从聊天开始）」写 → range 是文字，要去原文抓首条时刻
        //   · 更早的纪要按「一、凌晨（零点到两点四十五）」写   → range 是中文时段，同样要去原文抓
        //   · 已经写成「19:37」的（我 2026-12-01 重写那批）  → 本身就已经是精确时刻，别再当区间处理
        const rangeStr = String(segs[i].range ?? '').trim();
        // 「19:37」或「19:37 前，记录从聊天开始」都算已经给了精确时刻
        const headClock = /^(\d{1,2}:\d{2})/.exec(rangeStr);
        const exact = headClock ? headClock[1] : firstClockInRange(root, target, rangeStr, chat);
        const clock = exact || rangeStr;
        items.push({
          at: 0,
          time: clock,
          clockExact: Boolean(exact),
          kind: '私聊',
          text: `${segs[i].title}${pick ? '：' + pick.slice(0, 90) : ''}`,
        });
      }
    } else {
      // 退回：按 HH:MM 行抽
      let n = 0;
      for (const line of ctxText.split('\n')) {
        const mm = /^\s*[*\-#]*\s*(\d{2}:\d{2})\s*[·:：]?\s*(.{0,80})/.exec(line);
        if (!mm) continue;
        items.push({ at: 0, time: mm[1], kind: '私聊', text: mm[2].trim() || '（有记录）' });
        if (++n >= 40) break;
      }
      if (!n) items.push({ at: 0, time: '—', kind: '私聊', text: `当天有对话记录（${ctxText.length} 字）` });
    }
  }

  // ② 日记
  const diaryCandidates = [
    path.join(root, 'diary', `${target}.md`),
    path.join(root, 'diary', target.slice(0, 7), `${target}.md`),
  ];
  let diaryText = '';
  for (const f of diaryCandidates) {
    const t = readSafe(f);
    if (t) { diaryText = t; break; }
  }
  if (diaryText) {
    const segs = diaryText.split(/^##\s+/m).slice(1);
    if (!segs.length) {
      items.push({ at: 0, time: '—', kind: '日记', text: `写了 ${diaryText.length} 字` });
    } else {
      for (const s of segs.slice(0, 12)) {
        const head = s.split('\n')[0].trim().slice(0, 60);
        const m = /^(\d{2}:\d{2})/.exec(head);
        items.push({ at: 0, time: m ? m[1] : '—', kind: '日记', text: head.replace(/^\d{2}:\d{2}\s*[·:：]?\s*/, '') });
      }
    }
  }

  // ③ 作品（当天新建/改过的）
  const worksDir = path.join(root, 'works');
  const works = filesTouchedOn(worksDir, target, { maxDepth: 3 }).filter(x => {
    const [category, ...parts] = path.relative(worksDir, x.file).split(path.sep);
    // 早期未分类作品直接放在 works/ 根目录。
    if (!parts.length) return /\.(md|txt|json)$/i.test(category) && category !== 'projects.json';
    return validFile(category, parts.join('/')) && !parts.some(p => p === 'archive' || p === 'drafts');
  });
  if (works.length) {
    const names = works.slice(0, 10).map((x) => path.basename(x.file, path.extname(x.file)));
    items.push({ at: works[0].at, time: hhmm(works[0].at), kind: '作品', text: `${works.length} 个文件动过：${names.join('、')}` });
  }

  // ④ 信箱（当天）
  const mail = filesTouchedOn(path.join(root, 'mailbox'), target, { maxDepth: 2 });
  if (mail.length) {
    items.push({ at: mail[0].at, time: hhmm(mail[0].at), kind: '信箱', text: `${mail.length} 封收发` });
  }

  // ⑤ B站值班日报（只读外部目录）
  const dutyDir = biliDutyDir || path.join(os.homedir(), '.dsh', 'bili-duty');
  const dutyFile = path.join(dutyDir, 'out', `${target}.md`);
  const dutyText = readSafe(dutyFile);
  if (dutyText) {
    const first = dutyText.split('\n').find((l) => l.trim() && !l.startsWith('#')) || '';
    items.push({ at: 0, time: '—', kind: '值班', text: `B站日报告（${dutyText.length} 字）${first ? '：' + first.trim().slice(0, 60) : ''}` });
  }

  // 排序：有时间戳的按时间，没有的保持原顺序垫后
  const withTime = items.filter((x) => x.time && x.time !== '—');
  const withoutTime = items.filter((x) => !x.time || x.time === '—');
  withTime.sort((a, b) => String(a.time).localeCompare(String(b.time)));
  const ordered = [...withTime, ...withoutTime];

  const kinds = {};
  for (const x of ordered) kinds[x.kind] = (kinds[x.kind] || 0) + 1;
  const summary = ordered.length
    ? `当天有 ${ordered.length} 条记录（${Object.entries(kinds).map(([k, v]) => `${k} ${v}`).join(' · ')}）`
    : `当天没有记录（${target}）`;

  return { ok: true, day: target, items: ordered, summary };
}

/** 渲染成人读的样子。 */
export function renderTimeline(tl) {
  if (!tl || !tl.ok) return tl?.summary || '读不到时间线';
  const lines = [`【${tl.day} 这天你都干了什么】`, tl.summary, ''];
  if (!tl.items.length) {
    lines.push('看起来没有留下任何记录。要不要翻一下对话窗口（dfy_context_list）？');
    return lines.join('\n');
  }
  for (const x of tl.items) {
    lines.push(`  ${String(x.time || '—').padEnd(5)}  ${x.kind}　${x.text}`);
  }
  return lines.join('\n');
}
