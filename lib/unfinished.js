/**
 * 未完成事项（1129 改造计划 第 4 项）
 * ============================================================================
 * 她说的：「现在多半是答完就停，停在哪就停在哪。会话一断，中间那段就没了。」
 *
 * 为什么不在桥接里做（使用者 2026-11-30 定：桥接的功能尽量用插件模式、解耦）：
 *   · 桥接的 `social-v2.json` 只持久化白名单字段，自定义字段会被静默丢弃
 *   · 所以这块数据由插件自己拥有，落 `<stateDir>\unfinished.json`
 *   · 桥接想看就调 `/api/dfy-memory/unfinished`（只读），不用改它的持久化
 *
 * 设计取舍：
 *   · **不做成闹钟**。只在她自己唤醒、且这条挂了一阵子时提一句，一天最多一次。
 *   · 状态只有三种：paused（停在那儿）/ done（做完了）/ dropped（不做了）
 *   · done / dropped 不删，挪进 history（她以后能翻"我推掉过什么"）
 */
import fs from 'node:fs';
import path from 'node:path';

const FILE_REL = 'unfinished.json';
const MAX_ACTIVE = 20;
const MAX_HISTORY = 200;

const readJson = (file) => {
  try { return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '')); } catch { return null; }
};
const writeJson = (file, doc) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp-${process.pid}`;
  fs.writeFileSync(tmp, `${JSON.stringify(doc, null, 2)}\n`, 'utf8');
  fs.renameSync(tmp, file);
};

function load(file) {
  const doc = readJson(file);
  if (!doc || typeof doc !== 'object') return { version: 1, active: [], history: [] };
  return {
    version: 1,
    active: Array.isArray(doc.active) ? doc.active : [],
    history: Array.isArray(doc.history) ? doc.history : [],
    updatedAt: doc.updatedAt || 0,
  };
}

const nextId = (list) => {
  const used = new Set(list.map((x) => String(x?.id || '')));
  for (let i = 1; i <= 999; i += 1) if (!used.has(`u_${i}`)) return `u_${i}`;
  return `u_${Date.now()}`;
};

/**
 * 记一条没干完的事。
 * @param {string} stateDir
 * @param {{what:string, why?:string, where?:string, resume?:string}} input
 */
export function addUnfinished(stateDir, input = {}) {
  const file = path.join(stateDir, FILE_REL);
  const what = String(input.what ?? '').trim();
  if (!what) return { ok: false, error: 'what 不能为空（要写清"哪件事没干完"）' };
  if (what.length > 200) return { ok: false, error: `what 太长（${what.length}），200 字以内说清楚就行` };
  const doc = load(file);
  if (doc.active.length >= MAX_ACTIVE) {
    return { ok: false, error: `已经挂着 ${doc.active.length} 条没干完的了，先收拾几条再记新的` };
  }
  const now = Date.now();
  const item = {
    id: nextId([...doc.active, ...doc.history]),
    what,
    why: String(input.why ?? '').trim().slice(0, 200),
    resume: String(input.resume ?? '').trim().slice(0, 200),
    where: String(input.where ?? '').trim().slice(0, 60),
    state: 'paused',
    startedAt: now,
    touchedAt: now,
  };
  doc.active.push(item);
  doc.updatedAt = now;
  writeJson(file, doc);
  return { ok: true, item, activeCount: doc.active.length };
}

/**
 * 收掉一条（做完了 / 不做了）。
 * @param {'done'|'dropped'} outcome
 */
export function closeUnfinished(stateDir, id, outcome = 'done', note = '') {
  const file = path.join(stateDir, FILE_REL);
  const doc = load(file);
  const idx = doc.active.findIndex((x) => String(x?.id) === String(id));
  if (idx < 0) return { ok: false, error: `没有 id=${id} 的未完成事项（用 dfy_task_list 看现有几条）` };
  const [item] = doc.active.splice(idx, 1);
  const now = Date.now();
  const closed = {
    ...item,
    state: outcome === 'dropped' ? 'dropped' : 'done',
    closedAt: now,
    note: String(note ?? '').trim().slice(0, 200),
    days: Math.round((now - Number(item.startedAt || now)) / 86400000 * 10) / 10,
  };
  doc.history.push(closed);
  if (doc.history.length > MAX_HISTORY) doc.history = doc.history.slice(-MAX_HISTORY);
  doc.updatedAt = now;
  writeJson(file, doc);
  return { ok: true, closed, activeCount: doc.active.length };
}

/** 列现有的（按"停得最久"排，最容易忘的排前面）。 */
export function listUnfinished(stateDir) {
  const file = path.join(stateDir, FILE_REL);
  const doc = load(file);
  const active = [...doc.active].sort((a, b) => (Number(a.touchedAt) || 0) - (Number(b.touchedAt) || 0));
  return { active, historyCount: doc.history.length, history: doc.history.slice(-10) };
}

/**
 * "该提醒吗" —— 给注入块用。
 *
 * 什么时候提：
 *   · 有 paused 的条目
 *   · 且最老那条已经挂了 ≥ 3 小时
 *   · 且今天没提过（按 stateDir\unfinished-notice.json 记）
 *
 * 为什么一天只提一次：她说过"别做成闹钟"。而且这类事提太勤会变成压力，
 * 跟「答完就停也没关系」的基调冲突。
 */
export function unfinishedNotice(stateDir, now = Date.now()) {
  const file = path.join(stateDir, FILE_REL);
  const doc = load(file);
  if (!doc.active.length) return '';
  const oldest = [...doc.active].sort((a, b) => (Number(a.startedAt) || 0) - (Number(b.startedAt) || 0))[0];
  const ageMs = now - (Number(oldest.startedAt) || now);
  if (ageMs < 3 * 3600 * 1000) return '';

  const noticeFile = path.join(stateDir, 'unfinished-notice.json');
  const last = readJson(noticeFile);
  const todayStart = new Date(now);
  todayStart.setHours(0, 0, 0, 0);
  if (last && Number(last.at) >= todayStart.getTime()) return '';

  // 记一笔"今天提过了"
  try {
    fs.writeFileSync(noticeFile, `${JSON.stringify({ at: now, id: oldest.id }, null, 2)}\n`, 'utf8');
  } catch { /* 记不上就下次再提，不影响本轮 */ }

  const hours = Math.max(1, Math.round(ageMs / 3600000));
  const more = doc.active.length > 1 ? `（还有 ${doc.active.length - 1} 条也挂着，用 dfy_task_list 看）` : '';
  return `【没干完的】「${oldest.what}」停了 ${hours} 小时${oldest.why ? `（卡在：${oldest.why}）` : ''}。`
    + `要接着弄就说一声，不弄了用 dfy_task_close('${oldest.id}', 'dropped') 收掉。${more}`;
}

export { FILE_REL as UNFINISHED_FILE_REL };
