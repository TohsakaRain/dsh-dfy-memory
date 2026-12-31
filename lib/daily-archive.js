/**
 * lib/daily-archive.js —— 按天归档
 * ============================================================================
 * 输出：<dataRoot>/archive/chat-logs/<YYYY-MM>/<YYYY-MM-DD>.md
 *   （2026-11-21 起按月分目录；旧文件由 lib/day-paths.migrateToMonths 迁进去，
 *     读取走 resolveDayFile，兼容还没迁的平铺文件）
 *   · 当天归档标为未完。跨日后仅在旧稿与新记录前缀完全一致时补齐。
 *   · 封存的历史、人工修改、不同来源和缩短的日志不能被覆盖。
 *   · README.md：每次都按磁盘现状重建（它只是目录，不是数据）
 *
 * 格式与历史文件保持一致（`**HH:MM:SS** You/Her`），这样新旧混着看不会别扭。
 * ============================================================================
 */
import fs from 'node:fs';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import { dayOf, clockOf } from './chatlog.js';
import { dayFilePath, ensureDayDir, listDayFiles, resolveDayFile } from './day-paths.js';

export function archiveLogDir(dataRoot) {
  return path.join(dataRoot, 'archive', 'chat-logs');
}

export function renderChatDay(day, events, {sourceNote = '', includeSwitch = true} = {}) {
  const me = events.filter((e) => e.who === 'me').length;
  const her = events.filter((e) => e.who === 'her').length;
  const head = [
    `# ${day}`,
    '',
    `- 共 ${events.length} 条（你 ${me} / 她 ${her}）`,
    `- 时间跨度：${clockOf(events[0].ts)} → ${clockOf(events[events.length - 1].ts)}`,
    '',
    ...(sourceNote
      ? sourceNote.split('\n').map(line => line.startsWith('>') ? line : `> ${line}`).concat('')
      : (events.some(e=>e.native)
        ? ['> 已绑定 DSH 会话中的用户和助手对话文本。']
        : ['> 原始内容，未改写。你那条来自消息快照（时间 = 唤醒时间 − ago）；',
           '> 她那条来自实际发送的工具调用（发送失败的不计入）。'])),
    ...(includeSwitch ? ['> `--- session switch ---` 表示桥接换了会话。'] : []),
    '',
    '---',
    '',
  ].join('\n');

  let dropped = false;
  const body = events.map((e) => {
    let mark = '';
    if (includeSwitch && !dropped && e.session !== events[0].session) {
      mark = '\n--- session switch ---\n\n';
      dropped = true;
    }
    return `${mark}**${clockOf(e.ts)}** ${e.who === 'me' ? 'You' : 'Her'}\n\n${e.text.split('\n').map((l) => `  ${l}`).join('\n')}`;
  }).join('\n\n');
  return `${head}${body}\n`;
}
const render = (day, events) => renderChatDay(day, events);

/** 从已有文件里读回统计（用于重建索引） */
function statsOf(file) {
  try {
    const t = fs.readFileSync(file, 'utf8');
    const m = t.match(/- 共 (\d+) 条（你 (\d+) \/ 她 (\d+)）/);
    return m ? { total: Number(m[1]), me: Number(m[2]), her: Number(m[3]) } : null;
  } catch {
    return null;
  }
}

// 换绑当天只能读取新会话日志。保留之前已归档的原文，避免新片段覆盖旧稿。
export function retainArchivedPrefix(dataRoot, events, boundAt) {
  if (!boundAt || !events.length) return events;
  const day = dayOf(boundAt);
  const file = resolveDayFile(archiveLogDir(dataRoot), day, '.md');
  if (!fs.existsSync(file) || !events.some(e => dayOf(e.ts) === day)) return events;
  const text = fs.readFileSync(file,'utf8');
  const rows = [...text.matchAll(/^\*\*(\d\d:\d\d:\d\d)\*\* (You|Her)\r?\n\r?\n((?:  [^\n]*(?:\n|$))+)/gm)];
  if (!rows.length || rows.length !== (text.match(/^\*\*\d\d:\d\d:\d\d\*\*/gm)||[]).length)
    throw Error('当日归档格式无法安全合并，已保留原件');
  const prefix = rows.map(([,clock,who,body]) => ({
    ts: Date.parse(day+'T'+clock), who:who==='You'?'me':'her',
    text:body.replace(/\r/g,'').replace(/\n$/,'').replace(/^  /gm,''), session:'archived',
  })).filter(e => e.ts<boundAt && !events.some(n => Math.floor(n.ts/1000)===e.ts/1000 && e.who===n.who && e.text===n.text));
  return [...prefix, ...events].sort((a,b)=>a.ts-b.ts);
}

const partial = '<!-- dfy-archive: partial -->\n';

export function incompleteArchive(raw,full) {
  const count=text=>Number(text?.match(/^# \d{4}-\d{2}-\d{2}\r?\n\r?\n- 共 (\d+) 条/)?.[1]);
  return raw.endsWith(partial) || count(raw)<count(full);
}

function canExtend(file,day,list,today,yesterday) {
  const old=fs.readFileSync(file,'utf8');
  const open=old.endsWith(partial);
  // 兼容升级时尚未标记的当天和昨日快照。
  if (!open && day!==today && day!==yesterday) return false;
  const count=Number(old.match(/^- 共 (\d+) 条/m)?.[1]);
  if (!count || count>list.length || (count===list.length && !open && day!==today)) return false;
  return old===render(day,list.slice(0,count))+(open?partial:'');
}

export function exportDaily({ dataRoot, events, now = Date.now() }) {
  const dir = archiveLogDir(dataRoot);
  fs.mkdirSync(dir, { recursive: true });

  const today = dayOf(now);
  const previous = new Date(now);
  previous.setDate(previous.getDate()-1);
  const yesterday = dayOf(previous.getTime());
  const byDay = new Map();
  for (const e of events) {
    const d = dayOf(e.ts);
    if (!byDay.has(d)) byDay.set(d, []);
    byDay.get(d).push(e);
  }

  const written = [];
  const skipped = [];
  for (const [day, list] of [...byDay.entries()].sort()) {
    const file = resolveDayFile(dir, day, '.md');
    if (fs.existsSync(file) && !canExtend(file,day,list,today,yesterday)) {
      skipped.push(day);
      continue;
    }
    ensureDayDir(dir, day);
    const target=dayFilePath(dir, day, '.md');
    const tmp=target+'.'+randomUUID()+'.tmp';
    try {
      fs.writeFileSync(tmp,render(day,list)+(day===today?partial:''),{flag:'wx',mode:0o600});
      fs.renameSync(tmp,target);
    } finally { fs.rmSync(tmp,{force:true}); }
    written.push(day);
  }

  // 重建索引（磁盘现状为准，包含"这次没导出但还在"的存档）
  const days = listDayFiles(dir, '.md').sort((a, b) => (a.day < b.day ? -1 : 1));
  const rows = ['# Chat logs index', '', `Updated: ${new Date(now).toLocaleString('zh-CN', { hour12: false })}`, '', '| Day | You | Her | Total |', '|---|---|---|---|'];
  for (const f of days) {
    const day = f.day;
    const s = statsOf(f.abs);
    const tail = byDay.has(day) ? '' : ' ⚠️ 存档（本次未重新导出）';
    rows.push(s ? `| ${day} | ${s.me} | ${s.her} | ${s.total} |${tail}` : `| ${day} | ? | ? | ? |${tail}`);
  }
  fs.writeFileSync(path.join(dir, 'README.md'), `${rows.join('\n')}\n`, 'utf8');

  return { dir, written, skipped, days: days.length };
}

/** 只看现状 */
export function archiveLogStats(dataRoot) {
  const dir = archiveLogDir(dataRoot);
  try {
    const days = listDayFiles(dir, '.md').sort((a, b) => (a.day < b.day ? -1 : 1));
    return { days: days.length, first: days[0]?.day ?? null, last: days[days.length - 1]?.day ?? null, dir };
  } catch {
    return { days: 0, first: null, last: null, dir };
  }
}
