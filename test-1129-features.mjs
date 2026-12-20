/**
 * 1129 改造计划新增功能的回归测试（补进 selfcheck 前先单独验一遍）。
 * 只测纯函数层，不碰真实数据。
 */
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

let pass = 0, fail = 0;
const ok = (c, label, extra = '') => {
  if (c) { pass += 1; console.log(`  ✔ ${label}${extra ? '  ' + extra : ''}`); }
  else { fail += 1; console.log(`  ✘ ${label}${extra ? '  ' + extra : ''}`); }
};

const P = new URL('./lib/',import.meta.url).href;

console.log('[A] roleNoticeLine / compactionNoticeLine（注入块的两条提醒）');
{
  const { roleNoticeLine, compactionNoticeLine } = await import(`${P}inject-parts.js`);

  // 角色卡：没变 → 空
  const noChange = roleNoticeLine({ role: { check: () => ({ changed: false, name: 'r', to: { mtimeMs: Date.now(), size: 1 } }) } });
  ok(noChange === '', '角色卡没变 → 不提醒');

  // 第一次 → 空，但会 markSeen
  let marked = false;
  const first = roleNoticeLine({ role: { check: () => ({ changed: true, first: true, name: 'r', to: {} }), markSeen: () => { marked = true; } } });
  ok(first === '' && marked, '第一次只记指纹、不打扰');

  // 变了 → 有提醒
  const changed = roleNoticeLine({ role: { check: () => ({ changed: true, first: false, name: '炒鸡圆子', delta: 412, to: { mtimeMs: Date.now() } }) } });
  ok(/角色卡变了/.test(changed) && /\+412/.test(changed), '变了 → 提醒带增量', changed.slice(0, 40));

  // 压缩：6 小时内提醒，超时不再提
  const now = Date.now();
  const fresh = compactionNoticeLine({ window: { lastCompaction: () => ({ at: now - 3600e3 }) } }, now);
  ok(/你刚被压过/.test(fresh), '压缩后 1 小时 → 提醒');
  const stale = compactionNoticeLine({ window: { lastCompaction: () => ({ at: now - 10 * 3600e3 }) } }, now);
  ok(stale === '', '压缩后 10 小时 → 不再提');
  const acked = compactionNoticeLine({ window: { lastCompaction: () => ({ at: now - 3600e3, acknowledgedAt: now - 1800e3 }) } }, now);
  ok(acked === '', '她补过了 → 不再提');
}

console.log('\n[B] unfinished（未完成事项）');
{
  const { addUnfinished, closeUnfinished, listUnfinished, unfinishedNotice } = await import(`${P}unfinished.js`);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'uf2-'));
  ok(listUnfinished(tmp).active.length === 0, '初始为空');

  const a = addUnfinished(tmp, { what: '剪完白噪音' });
  ok(a.ok && a.item.id === 'u_1', '记一条', a.item?.id);
  ok(addUnfinished(tmp, { what: '' }).ok === false, '拒绝空 what');
  ok(addUnfinished(tmp, { what: 'x'.repeat(300) }).ok === false, '拒绝过长 what');

  // 刚记不提醒
  ok(unfinishedNotice(tmp) === '', '刚记 → 不提醒');

  // 挂 4 小时 → 提醒一次
  const f = path.join(tmp, 'unfinished.json');
  const doc = JSON.parse(fs.readFileSync(f, 'utf8'));
  doc.active[0].startedAt = Date.now() - 4 * 3600e3;
  fs.writeFileSync(f, JSON.stringify(doc, null, 2));
  const n1 = unfinishedNotice(tmp);
  ok(/没干完的/.test(n1), '挂 4 小时 → 提醒');
  ok(unfinishedNotice(tmp) === '', '当天只提一次');

  const c = closeUnfinished(tmp, a.item.id, 'done', '剪完了');
  ok(c.ok && c.activeCount === 0, '收掉后 active 归零');
  ok(listUnfinished(tmp).historyCount === 1, '进了历史');
  ok(closeUnfinished(tmp, 'u_999').ok === false, '收不存在的 → 报错');
  fs.rmSync(tmp, { recursive: true, force: true });
}

console.log('\n[C] timeline（跨会话时间线）');
{
  const { buildTimeline, renderTimeline } = await import(`${P}timeline.js`);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tl-'));
  const day = '2026-11-29';
  fs.mkdirSync(path.join(tmp, 'context', '2026-11'), { recursive: true });
  fs.writeFileSync(path.join(tmp, 'context', '2026-11', `${day}.s.md`),
    `<!-- dfy-window -->\n【${day} 纪要】\n\n一、凌晨（零点到两点）\n· 写完了第六回\n\n二、晚上（十七点到二十二点）\n· 发了说说\n`, 'utf8');
  fs.mkdirSync(path.join(tmp, 'diary'), { recursive: true });
  fs.writeFileSync(path.join(tmp, 'diary', `${day}.md`), `## 01:36 · 有点累\n\n写了很多。\n`, 'utf8');

  const tl = buildTimeline({ dataRoot: tmp, day });
  ok(tl.ok === true, '能生成时间线');
  ok(tl.items.some((x) => x.kind === '私聊' && /凌晨/.test(x.text)), '抽到私聊分段');
  ok(tl.items.some((x) => x.kind === '日记'), '抽到日记');
  const text = renderTimeline(tl);
  ok(/这天你都干了什么/.test(text), '渲染出标题');

  const empty = buildTimeline({ dataRoot: tmp, day: '2020-01-01' });
  ok(empty.items.length === 0, '没数据的日子 → 空');
  fs.rmSync(tmp, { recursive: true, force: true });
}

console.log('\n[D] 只读模式过滤');
{
  const { registerTools } = await import('./index.js');
  const makeFacade = () => new Proxy({}, { get: () => new Proxy(() => '', { get: () => () => '' }) });
  const mkCtx = () => {
    const reg = new Map();
    return { ctx: { tools: { register: (t) => reg.set(t.name, t) } }, reg };
  };

  const full = mkCtx();
  registerTools(full.ctx, makeFacade(), () => {}, {});
  ok(full.reg.size === 49, '正常模式注册 49 个', String(full.reg.size));

  const ro = mkCtx();
  registerTools(ro.ctx, makeFacade(), () => {}, { readOnlyTools: true });
  ok(ro.reg.size === 17, '只读模式注册 17 个', String(ro.reg.size));
  const writers = [...ro.reg.keys()].filter((n) => /write|save|forget|update|touch|close|pause|move|finalize|send|drop|settle|summarize/.test(n));
  ok(writers.length === 0, '只读模式没有写工具', writers.join(','));
  ok(ro.reg.has('dfy_timeline') && ro.reg.has('dfy_role_read') && ro.reg.has('dfy_task_list'), '只读工具都在');
}

console.log(`\n1129 新增功能: ${pass} 项通过${fail ? `，${fail} 项失败` : ''}`);
if (fail) process.exitCode = 1;
