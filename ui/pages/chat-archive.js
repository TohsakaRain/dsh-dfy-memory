import { React, h } from '../react.js';
import { S } from '../styles/theme.js';

const MODES = [
  ['A', 'A · 角色按需手写（默认，不新增后台模型请求）'],
  ['B', 'B · 插件后台独立请求（会新增模型费用）'],
  ['C', 'C · 先等角色，到期后后台补缺（会新增模型费用）'],
];
const CAPTURE = {on: '已开启', off: '未开启', unavailable: '不可用', paused: '已暂停'};
const MAINT = {'plugin-dsh': '插件（DSH 直聊）', 'plugin-qq': '插件 + QQ Bridge', bridge: 'Bridge', off: '关闭'};
const ISSUES = {
  unavailable: '归档不可用', paused: '归档已暂停', gap: '存在未投递缺口', stale: '队列心跳已过期',
  backlog: '队列仍有待投递', conflict: '存在需要人工核对的冲突', incomplete: '当日原文尚未完整',
  'too-large': '原文超过单次摘要上限，需人工分页', failed: '后台摘要多次失败', review: '旧摘要待复核',
};
const unknown = value => value === null || value === undefined;

function timeText(ms) {
  if (unknown(ms)) return '未知';
  try { return new Date(ms).toLocaleString('zh-CN', {hour12: false}); } catch { return '未知'; }
}

export function useChatArchive({ initial, jget, jpost }) {
  const [snapshot, setSnapshot] = React.useState(null);
  const [draft, setDraft] = React.useState({mode: 'A', graceDays: 2, confirmCost: false});
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState('');
  const [saving, setSaving] = React.useState(false);
  const [dirty, setDirty] = React.useState(false);
  const [conflict, setConflict] = React.useState(null);
  const [notice, setNotice] = React.useState('');
  const generation = React.useRef(0);
  const bindingRef = React.useRef(initial);
  const savingRef = React.useRef(false);
  const dirtyRef = React.useRef(false);
  const sig = b => `${b?.id ?? ''}:${b?.revision ?? 0}:${b?.bound ? 1 : 0}`;

  async function load(resetDraft, g) {
    setLoading(true);
    setError('');
    try {
      const next = await jget('/chat-settings');
      if (g !== generation.current) return;
      setSnapshot(next);
      if (resetDraft || !dirtyRef.current) {
        setDraft({mode: next.mode, graceDays: next.graceDays, confirmCost: false});
        dirtyRef.current = false;
        setDirty(false);
      }
      setConflict(null);
      setNotice('');
    } catch (e) {
      if (g !== generation.current) return;
      setError(e?.message ?? String(e));
    } finally {
      if (g === generation.current) setLoading(false);
    }
  }

  React.useEffect(() => {
    const g = ++generation.current;
    if (bindingRef.current?.bound) void load(true, g);
  }, []);

  function onBindingSnapshot(next) {
    if (sig(next) === sig(bindingRef.current)) return;
    generation.current += 1;
    bindingRef.current = next;
    savingRef.current = false;
    dirtyRef.current = false;
    setSnapshot(null);
    setDraft({mode: 'A', graceDays: 2, confirmCost: false});
    setDirty(false);
    setConflict(null);
    setError('');
    setSaving(false);
    setNotice('');
    if (next?.bound) void load(true, generation.current);
  }

  function markDirty(change) {
    dirtyRef.current = true;
    setDirty(true);
    setConflict(null);
    setNotice('');
    setDraft(prev => ({...prev, ...change}));
  }

  async function refresh() {
    if (!bindingRef.current?.bound) return;
    await load(false, generation.current);
  }

  async function save() {
    if (savingRef.current || !snapshot || snapshot.readOnly || !dirtyRef.current) return;
    const g = generation.current;
    savingRef.current = true;
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const next = await jpost('/chat-settings', {
        version: snapshot.version, mode: draft.mode, graceDays: Number(draft.graceDays),
        confirmCost: draft.mode === 'A' ? false : !!draft.confirmCost,
      });
      if (g !== generation.current) return;
      setSnapshot(next);
      setDraft({mode: next.mode, graceDays: next.graceDays, confirmCost: false});
      dirtyRef.current = false;
      setDirty(false);
      setConflict(null);
      setNotice('已保存，下一次后台轮询按新设置执行。');
    } catch (e) {
      if (g !== generation.current) return;
      if (e?.status === 409 && e?.code === 'stale') {
        try {
          const latest = await jget('/chat-settings');
          if (g !== generation.current) return;
          setSnapshot(latest);
          setDraft(prev => ({...prev, confirmCost: false}));
          dirtyRef.current = true;
          setDirty(true);
          setConflict(latest);
          setError('服务端配置已变化：已读取当前值，请核对与待保存输入的差异后重新确认。');
        } catch (loadError) {
          if (g === generation.current) setError(loadError?.message ?? String(loadError));
        }
      } else {
        setError(e?.message ?? String(e));
      }
    } finally {
      if (g === generation.current) {
        savingRef.current = false;
        setSaving(false);
      }
    }
  }

  const archive = {
    bound: !!bindingRef.current?.bound, revision:bindingRef.current?.revision, snapshot, draft, loading, error, saving, dirty, conflict, notice,
    setMode: mode => {
      markDirty({mode, confirmCost: false});
      if (mode !== 'C') setDraft(prev => ({...prev, graceDays: 2}));
    },
    setGraceDays: value => markDirty({graceDays: value}),
    setConfirm: value => markDirty({confirmCost: !!value}),
    save, refresh,
  };
  return {
    renderChatArchive: () => h(ChatArchive, {archive}),
    onBindingSnapshot,
  };
}

export function ChatArchive({archive}) {
  const {bound, snapshot, draft, loading, error, saving, dirty, conflict, notice} = archive;
  if (!bound) return h('section', {style: S.card}, h('h3', {style: S.h3}, '聊天原文与摘要'),
    h('div', {style: S.meta}, '未绑定会话：绑定后由插件保存原文并生成摘要。'));
  if (loading && !snapshot) return h('section', {style: S.card},
    h('h3', {style: S.h3}, '聊天原文与摘要'), h('div', {style: S.meta}, '正在读取归档配置…'));
  if (error && !snapshot) return h('section', {style: S.card},
    h('h3', {style: S.h3}, '聊天原文与摘要'), h('div', {style: S.err}, error),
    h('button', {type: 'button', style: S.btn, onClick: archive.refresh}, '重试'));
  if (!snapshot) return h('section', {style: S.card}, h('h3', {style: S.h3}, '聊天原文与摘要'),
    h('div', {style: S.meta}, '暂无可显示的归档状态。'));
  const health = snapshot.health || {};
  const readOnly = snapshot.readOnly === true;
  const grace = Number(draft.graceDays);
  const graceValid = Number.isInteger(grace) && grace >= 1 && grace <= 30;
  const needConfirm = draft.mode !== 'A' && draft.confirmCost !== true;
  const disabled = readOnly || saving;
  const phase={preparing:'准备旧档备份',waiting:'等待跨日对账',verified:'已核对',blocked:'暂停，需核对旧档和采集记录'};
  const rows = [
    ['绑定版本',String(archive.revision??'未知')],
    ...(health.handoff ? [['旧档切换',[health.handoff.day,phase[health.handoff.phase]??'未知'].filter(Boolean).join(' · ')]] : []),
    ['采集', CAPTURE[health.capture] ?? '未知'],
    ['维护方', MAINT[health.maintenance] ?? (unknown(health.maintenance) ? '未知' : String(health.maintenance))],
    ['最近归档', health.lastDay ? String(health.lastDay) : (health.capture === 'off' ? '未开启' : '暂无')],
    ['待摘', unknown(health.pending) ? '未知' : String(health.pending)],
    ['队列', unknown(health.queue) ? '未知' : String(health.queue)],
    ['队列心跳', timeText(health.queueAt)],
    ['阻塞原因', unknown(health.issue) ? '无' : (ISSUES[health.issue] ?? '未知原因')],
    ['生效日', snapshot.eligibleFrom ? String(snapshot.eligibleFrom) : '未设置'],
  ];
  return h('section', {style: S.card, 'aria-label': '聊天原文与摘要'},
    h('div', {style: S.actions},
      h('h3', {style: { ...S.h3, margin: 0 } }, '聊天原文与摘要'),
      h('button', {type: 'button', style: { ...S.btnTiny, marginLeft: 'auto' }, disabled: loading || saving,
        onClick: archive.refresh }, loading ? '刷新中…' : '刷新状态')),
    h('p', {style: S.meta}, '原文由当前绑定范围保存，仅在明确授权切换后提供旧档只读查询。模式与费用只在下面明确保存后生效。'),
    readOnly && h('div', {style: S.warn}, '只读模式：可查看，不能修改归档设置。'),
    h('div', {style: S.kv}, ...rows.flatMap(([label, value]) => [
      h('span', {key: label + '-k', style: S.kt}, label),
      h('span', {key: label + '-v'}, value),
    ])),
    h('div', {style: { ...S.box, display: 'grid', gap: 8 }},
      ...MODES.map(([mode, label]) => h('label', {key: mode, style: { display: 'flex', gap: 8, alignItems: 'flex-start' }},
        h('input', { type: 'radio', name: 'dfy-chat-mode', checked: draft.mode === mode, disabled,
          onChange: () => archive.setMode(mode) }),
        h('span', { style: { fontSize: 13, lineHeight: 1.6 } }, label))),
      draft.mode === 'C' && h('label', {style: { display: 'flex', gap: 8, alignItems: 'center', fontSize: 13 }},
        '等待角色补缺的完整天数', h('input', {type: 'number', min: 1, max: 30, step: 1, style: { ...S.input, flex: '0 1 90px' },
          value: draft.graceDays, disabled, 'aria-label': '等待天数',
          onChange: e => archive.setGraceDays(Number(e.target.value))})),
      draft.mode !== 'A' && h('label', {style: { display: 'flex', gap: 8, alignItems: 'flex-start', fontSize: 13 }},
        h('input', {type: 'checkbox', checked: draft.confirmCost === true, disabled,
          onChange: e => archive.setConfirm(e.target.checked)}),
        h('span', null, '我确认选择后台整理会新增模型请求与费用；只处理生效日及之后结束、且尚未完成的日子。')),
      h('div', {style: S.meta}, 'A 模式不发起额外后台请求。B/C 失败会保留原文与待办；不会自动追补生效日之前的历史。'),
      !graceValid && h('div', {style: S.err}, '等待天数必须是 1 到 30 的整数。'),
      conflict && h('div', {style: S.warn},
        `服务端当前为 ${conflict.mode}，等待 ${conflict.graceDays} 天；待保存输入为 ${draft.mode}，等待 ${draft.graceDays} 天。请核对后重新勾选费用确认并保存。`)),
    h('div', {style: { ...S.actions, marginTop: 10 }},
      h('button', {type: 'button', style: S.btnPrimary, disabled: disabled || !dirty || !graceValid || needConfirm,
        onClick: archive.save}, saving ? '保存中…' : '保存归档设置'),
      h('span', {style: S.meta}, saving ? '正在保存…' : dirty ? '有未保存的修改' : '与服务端一致')),
    error && h('div', {style: S.err, marginTop: 8}, error,
      h('button', {type: 'button', style: {...S.btnTiny, marginLeft: 8}, disabled: loading || saving,
        onClick: archive.refresh}, '重试')),
    notice && h('div', {style: S.ok, marginTop: 8}, notice));
}
