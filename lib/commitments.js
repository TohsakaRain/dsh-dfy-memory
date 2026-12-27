// 活跃承诺保留在 items，旧桥接只读取该数组。已结束的记录单独留在 history。
// notifiedAt 只表示闹钟已投递，不能据此推断是否兑现。
import fs from 'node:fs';
import path from 'node:path';

const MAX_ITEMS = 50;
const MAX_TEXT = 200;

function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
  fs.renameSync(tmp, file);
}

function normText(s) {
  return String(s ?? '').trim().slice(0, MAX_TEXT);
}

function nextId(items) {
  const used = new Set(items.map((x) => x?.id));
  for (let i = 0; i < 500; i += 1) {
    const id = `p_${Math.random().toString(36).slice(2, 8)}`;
    if (!used.has(id)) return id;
  }
  return `p_${Date.now().toString(36)}`;
}

export function loadCommitments(file) {
  let doc;
  try {
    doc = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
  } catch (error) {
    if (error.code === 'ENOENT') return {items: [], history: []};
    throw error;
  }
  if (!Array.isArray(doc?.items) || (doc.history != null && !Array.isArray(doc.history))) {
    throw Error('承诺文件格式错误，已保留原文件');
  }
  if (doc.items.some(x => !x || typeof x.text !== 'string' || !x.text.trim())) {
    throw Error('承诺条目无效，已保留原文件');
  }
  return {items: doc.items, history: doc.history ?? []};
}

export function saveCommitments(file, store) {
  const history = store.history ?? loadCommitments(file).history;
  writeJson(file, {version: 1, updatedAt: Date.now(), items: store.items, history});
}

const kinds = ['once', 'daily', 'weekly', 'standing'];
export function dayKey(now) {
  const d = new Date(now);
  return [d.getFullYear(), String(d.getMonth()+1).padStart(2,'0'), String(d.getDate()).padStart(2,'0')].join('-');
}

// 按本地日历推进，避免跨夏令时按 24 小时计算造成错日。
function scheduledDay(weekdays, now, skipToday) {
  const d = new Date(now);
  d.setHours(12,0,0,0);
  if (skipToday) d.setDate(d.getDate()+1);
  for (let i=0; i<7; i++, d.setDate(d.getDate()+1)) {
    if (weekdays.includes(d.getDay() || 7)) return dayKey(d);
  }
  throw Error('无效的每周计划');
}

export function isCurrentPromise(item, now) {
  const today = dayKey(now);
  return item.kind === 'weekly' ? item.nextDay <= today : item.doneDay !== today;
}

export function weeklyLabel(item, now) {
  const days = item.weekdays.map(n=>'周'+'一二三四五六日'[n-1]).join('、');
  const progress = (item.completed || 0)+(item.total ? '/'+item.total : '')+' 次';
  if (item.status) return days+'，已完成 '+progress;
  const today = dayKey(now);
  const state = item.nextDay < today ? '逾期 ' : item.nextDay === today ? '今日待做 ' : '下次 ';
  return days+'，已完成 '+progress+'，'+state+item.nextDay;
}

function revise(item, {kind, total, trigger, dueInMinutes, weekdays}, now) {
  if (kind !== undefined) {
    if (!kinds.includes(kind)) throw Error('未知承诺类型');
    if (item.completed && kind !== item.kind) throw Error('已有进度的阶段计划请先结束');
    item.kind = kind;
    if (kind !== 'standing') delete item.trigger;
    if (kind !== 'daily' && kind !== 'weekly') delete item.total;
    if (kind !== 'weekly') {
      delete item.weekdays;
      delete item.nextDay;
    }
  }
  if (weekdays !== undefined && item.kind !== 'weekly') throw Error('只有每周计划可以指定星期');
  if (item.kind === 'weekly' && (weekdays !== undefined || !item.nextDay)) {
    const days = weekdays === undefined ? [7] : weekdays;
    if (!Array.isArray(days) || !days.length || days.some(n=>!Number.isInteger(n) || n<1 || n>7)) {
      throw Error('星期须为 1 到 7 的整数数组，1 为周一，7 为周日');
    }
    const sorted = [...new Set(days)].sort((a,b)=>a-b);
    // 重复提交相同计划不能把逾期事项推到下周。
    if (!item.nextDay || sorted.join() !== item.weekdays?.join()) {
      item.weekdays = sorted;
      item.nextDay = scheduledDay(sorted, now, item.doneDay === dayKey(now));
    }
  }
  if (trigger !== undefined) {
    if (item.kind !== 'standing') throw Error('只有长期约定可以设置触发词');
    item.trigger = String(trigger).trim().slice(0, 40);
  }
  if (total !== undefined) {
    if (!['daily','weekly'].includes(item.kind) || !Number.isSafeInteger(total) || total <= (item.completed || 0)) {
      throw Error('阶段计划的目标次数须为大于已完成次数的整数');
    }
    item.total = total;
  }
  if (dueInMinutes !== undefined) {
    if (!Number.isFinite(dueInMinutes) || dueInMinutes < 0 || now + dueInMinutes*60000 > 8.64e15) {
      throw Error('提醒时间无效');
    }
    item.dueAt = dueInMinutes ? now + Math.round(dueInMinutes)*60000 : null;
    if (item.doneDay === dayKey(now) && item.dueAt && dayKey(item.dueAt) === item.doneDay) {
      throw Error('今天已经完成，请安排明天或以后的提醒');
    }
    item.notifiedAt = 0;
  }
  if (item.kind === 'weekly' && item.dueAt && dayKey(item.dueAt) < item.nextDay) {
    throw Error('闹钟早于下次执行日，请同时改期或传 dueInMinutes=0 撤销');
  }
  item.updatedAt = now;
}

export function addCommitment(file, input = {}) {
  const text = normText(input.text);
  if (!text) throw Error('承诺的内容是空的');
  const store = loadCommitments(file);
  const now = Date.now();
  const existing = store.items.find(x => x.text.trim() === text);
  if (!existing && store.items.length >= MAX_ITEMS) throw Error('活跃承诺已满，请先完成或取消旧承诺');
  const item = existing ?? {
    id: nextId([...store.items, ...store.history]), text, kind: 'once',
    key: String(input.key || '').slice(0,40), createdAt: now, dueAt: null, notifiedAt: 0,
  };
  revise(item, input, now);
  if (!existing) store.items.push(item);
  saveCommitments(file, store);
  return {item, duplicate: !!existing};
}

export function updateCommitment(file, {id, action, ...patch}) {
  const store = loadCommitments(file);
  const index = store.items.findIndex(x => x.id === id);
  if (index < 0) return null;
  const item = store.items[index];
  const now = Date.now();
  if (action === 'today') {
    if (!['daily','weekly'].includes(item.kind)) throw Error('只有每日或每周计划可以标记本次完成');
    if (item.doneDay === dayKey(now)) return item;
    if (item.kind === 'weekly') {
      if (!isCurrentPromise(item, now)) throw Error('还未到执行日 '+item.nextDay);
      // 补做只计一次，跳过已错过的日期。
      item.nextDay = scheduledDay(item.weekdays, now, true);
      if (item.dueAt && dayKey(item.dueAt) < item.nextDay) {
        item.dueAt = null;
        item.notifiedAt = 0;
      }
    }
    item.doneDay = dayKey(now);
    item.completed = (item.completed || 0) + 1;
    // 一次性闹钟不自动续订。明确排在未来日期的提醒保留。
    if (item.dueAt && dayKey(item.dueAt) <= item.doneDay) {
      item.dueAt = null;
      item.notifiedAt = 0;
    }
    if (item.total && item.completed >= item.total) action = 'finish';
  } else if (action === 'edit') {
    if (patch.text !== undefined) {
      const text = normText(patch.text);
      if (!text || store.items.some(x => x !== item && x.text === text)) throw Error('承诺内容为空或重复');
      item.text = text;
    }
    revise(item, patch, now);
  } else if (!['finish','cancel'].includes(action)) {
    throw Error('未知承诺操作');
  }
  item.updatedAt = now;
  if (action === 'finish' || action === 'cancel') {
    store.items.splice(index,1);
    item.status = action === 'finish' ? 'completed' : 'cancelled';
    store.history.push(item);
  }
  saveCommitments(file, store);
  return item;
}

export function listCommitments(file, {includeNotified = true, history = false} = {}) {
  const store = loadCommitments(file);
  if (history) return store.history.reverse();
  return store.items.filter(x => includeNotified || !x.notifiedAt)
    .sort((a,b) => (a.dueAt || a.createdAt) - (b.dueAt || b.createdAt));
}

/** 到点且还没提醒过的承诺（只取一条，一次叫醒只提一件事）。 */
export function dueCommitment(file, now = Date.now()) {
  const store = loadCommitments(file);
  return store.items.find((x) => x.dueAt && Number(x.dueAt) <= now && !x.notifiedAt) ?? null;
}

export function markNotified(file, id, now = Date.now()) {
  const store = loadCommitments(file);
  const item = store.items.find((x) => x.id === id);
  if (!item) return null;
  item.notifiedAt = now;
  item.updatedAt = now;
  saveCommitments(file, store);
  return item;
}

export function dropCommitment(file, id) {
  return updateCommitment(file, {id, action:'cancel'});
}

/** 唤醒提示里用的一行摘要（最多 max 条，不给全文就够她认出来）。 */
export function formatCommitments(items, { max = 3, now = Date.now() } = {}) {
  if (!Array.isArray(items) || !items.length) return '';
  const lines = items.filter(x=>isCurrentPromise(x, now)).slice(0, max).map((x) => {
    const due = Number(x.dueAt);
    let when = '';
    if (due) {
      const diffMin = Math.round((due - now) / 60000);
      if (diffMin <= 0) when = `（到点了${x.notifiedAt ? '，已经提醒过' : ''}）`;
      else if (diffMin < 60) when = `（约 ${diffMin} 分钟后）`;
      else if (diffMin < 60 * 24) when = `（约 ${Math.round(diffMin / 60)} 小时后）`;
      else when = `（约 ${Math.round(diffMin / 1440)} 天后）`;
    }
    const kind = x.kind === 'daily' ? '每日 ' + (x.completed || 0) + (x.total ? '/' + x.total : ' 天')
      : x.kind === 'weekly' ? weeklyLabel(x, now)
      : x.kind === 'standing' ? '长期' : x.kind === 'once' ? '待办' : '约定';
    return '- [' + x.id + ' ' + kind + '] ' + x.text + when;
  });
  return lines.join('\n');
}
