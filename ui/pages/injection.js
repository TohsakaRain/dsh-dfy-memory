import { React, h } from '../react.js';
import { S, numberInput } from '../styles/theme.js';

const SELF_INJECT_PARTS = [
  ['diary', '今天日记'],
  ['memory', '长期记忆'],
  ['mood', '心情 + 好感度'],
  ['promises', '答应过的事'],
  ['time', '时间感'],
];

export function useInjection({tab, jget, jpost, setErr, setMsg, flash}) {
  const [inj, setInj] = React.useState(null);
  const [injDraft, setInjDraft] = React.useState(null);
  const [injBusy, setInjBusy] = React.useState(false);
  const [injAdv, setInjAdv] = React.useState(false);   // 高级参数是否展开

  const loadInject = React.useCallback(async () => {
    setErr('');
    try {
      const r = await jget('/self-inject');
      setInj(r);
      const s = r?.settings || {};
      setInjDraft({
        enabled: s.enabled === true,
        delivery: s.delivery || 'snapshot',
        order: s.order ?? 10150,
        refreshMs: s.refreshMs ?? 60000,
        presets: (s.presets || []).join(', '),
        cwdContains: (s.cwdContains || []).join(', '),
        parts: Array.isArray(s.parts) ? [...s.parts] : [],
      });
    } catch (e) { setErr(String(e?.message ?? e)); }
  }, []);

  // 第一次切到「注入」才去读
  React.useEffect(() => { if (tab === 'inject' && !inj) loadInject(); }, [tab, inj, loadInject]);

  const injPatch = () => {
    if (!injDraft) return {};
    const cur = inj?.settings || {};
    const out = {};
    const list = (v) => String(v || '').split(',').map((x) => x.trim()).filter(Boolean);
    if ((injDraft.enabled === true) !== (cur.enabled === true)) out.enabled = injDraft.enabled === true;
    if (injDraft.delivery !== (cur.delivery || 'snapshot')) out.delivery = injDraft.delivery;
    if (Number(injDraft.order) !== Number(cur.order)) out.order = Number(injDraft.order);
    if (Number(injDraft.refreshMs) !== Number(cur.refreshMs)) out.refreshMs = Number(injDraft.refreshMs);
    if (list(injDraft.presets).join('|') !== (cur.presets || []).join('|')) out.presets = list(injDraft.presets);
    if (list(injDraft.cwdContains).join('|') !== (cur.cwdContains || []).join('|')) out.cwdContains = list(injDraft.cwdContains);
    const partsOf = (v) => (Array.isArray(v) ? v : []).join('|');
    if (partsOf(injDraft.parts) !== partsOf(cur.parts)) out.parts = Array.isArray(injDraft.parts) ? [...injDraft.parts] : [];
    return out;
  };

  const injDirty = () => Object.keys(injPatch()).length > 0;

  const saveInject = async (patch) => {
    const body = patch || injPatch();
    if (!Object.keys(body).length) { flash('没有改动'); return; }
    setInjBusy(true); setErr(''); setMsg('');
    try {
      const r = await jpost('/self-inject', body);
      setInj(r);
      const s = r?.settings || {};
      setInjDraft({
        enabled: s.enabled === true,
        delivery: s.delivery || 'snapshot',
        order: s.order ?? 10150,
        refreshMs: s.refreshMs ?? 60000,
        presets: (s.presets || []).join(', '),
        cwdContains: (s.cwdContains || []).join(', '),
        parts: Array.isArray(s.parts) ? [...s.parts] : [],
      });
      flash(s.enabled ? '自注入已打开（下一轮就生效）' : '自注入已关闭，桥接设置保持不变');
    } catch (e) {
      setErr(String(e?.message ?? e));
    } finally { setInjBusy(false); }
  };

  const injRow = (label, node, hint) => h('div', { style: { marginBottom: 10 } },
    h('div', { style: S.label }, label),
    node,
    hint ? h('div', { style: S.meta }, hint) : null);

  const renderInject = () => {
    const cur = inj?.settings || {};
    const rt = inj?.runtime || null;
    const on = cur.enabled === true;
    const lastAt = Number(rt?.last?.at) || 0;
    const mounted = (rt?.mounted || []).length;
    const srcLabel = ({ file: '设置页', config: 'cordis.patch.yml', default: '默认值' })[inj?.source] || '…';

    const partsBox = () => h('div', { style: { display: 'flex', gap: 14, flexWrap: 'wrap' } },
      SELF_INJECT_PARTS.map(([k, label]) => h('label', {
        key: k,
        style: { display: 'flex', alignItems: 'center', gap: 5, fontSize: 12, cursor: 'pointer' },
      },
        h('input', {
          type: 'checkbox',
          checked: (injDraft && Array.isArray(injDraft.parts) ? injDraft.parts : []).includes(k),
          disabled: injBusy,
          onChange: (ev) => setInjDraft((d) => {
            const next = new Set(d && Array.isArray(d.parts) ? d.parts : []);
            if (ev.target.checked) next.add(k); else next.delete(k);
            return { ...d, parts: [...next] };
          }),
        }),
        label)));

    return h('div', null,
      /* ① 状态 + 开关：一屏能看完 */
      h('div', { style: S.card },
        h('h3', { style: S.h3 }, on ? '自注入：开着' : '自注入：关着'),
        h('div', { style: S.p },
          cur.delivery === 'turn'
            ? '按回合注入已绑定会话，内容会保留在聊天历史中。启用且匹配时由插件接管记忆，桥接继续提供角色卡。'
            : '系统快照仅用于已绑定的聊天会话。若桥接也在注入记忆，请先关闭其记忆注入以免重复。角色卡不受影响。'),
        h('div', { style: S.kv },
          h('div', { style: S.kt }, '当前'),
          h('div', null, on ? '开' : '关', h('span', { style: S.meta }, '（来源：' + srcLabel + '）')),
          h('div', { style: S.kt }, '已挂载'),
          h('div', null, mounted + ' 个会话',
            h('span', { style: S.meta }, lastAt ? ' · 上次计算 ' + new Date(lastAt).toLocaleTimeString() : ' · 还没算过'))),
        h('div', { style: { ...S.actions, marginTop: 12 } },
          h('button', {
            style: on ? S.btn : S.btnPrimary,
            disabled: injBusy || injDirty(),
            title: injDirty() ? '请先保存或还原高级参数' : undefined,
            onClick: () => saveInject({ enabled: !on }),
          }, on ? '关闭自注入' : '打开自注入'),
          h('button', { style: S.btn, disabled: injBusy, onClick: loadInject }, '重新读取'),
          h('span', { style: S.meta }, '改完下一轮生效，不用重启')),
        h('div', { style: { ...S.meta, marginTop: 6 } }, inj?.file || '')),

      /* ② 高级参数：默认收起 */
      h('div', { style: S.card },
        h('div', {
          style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', cursor: 'pointer' },
          onClick: () => setInjAdv((v) => !v),
        },
          h('h3', { style: { ...S.h3, margin: 0 } }, '高级参数'),
          h('span', { style: S.meta }, injAdv ? '收起 ▲' : '展开 ▼')),
        injAdv ? h('div', { style: { marginTop: 12 } },
          injRow('注入方式',
            h('select', {style:S.input, value:injDraft?.delivery || 'snapshot', disabled:injBusy,
              onChange:ev => { const delivery = ev.target.value; setInjDraft(d => ({...d, delivery})); }},
              h('option', {value:'snapshot'}, '系统快照（原方式）'),
              h('option', {value:'turn'}, '按回合注入（插件接管）')),
            '按回合模式使用「记忆参数」中的周期。定期全量优先提供到期承诺和心情，日记和时间感用于每轮精简。选齐五项才同步近况。'),
          injRow('注入哪些内容',
            partsBox(),
            '只影响以后的自注入，已写入的历史不会清除。'),
          injRow('插在哪里（order）',
            h('input', {
              type: 'number', style: numberInput, min: 0, max: 20000, step: 10,
              value: injDraft?.order ?? '', disabled: injBusy,
              onChange: (ev) => setInjDraft((d) => ({ ...d, order: ev.target.value === '' ? '' : Number(ev.target.value) })),
            }),
            '仅系统快照使用，默认 10150，重新加载会话后生效。'),
          injRow('兜底刷新（毫秒）',
            h('input', {
              type: 'number', style: numberInput, min: 5000, max: 3600000, step: 5000,
              value: injDraft?.refreshMs ?? '', disabled: injBusy,
              onChange: (ev) => setInjDraft((d) => ({ ...d, refreshMs: ev.target.value === '' ? '' : Number(ev.target.value) })),
            }),
            '仅系统快照使用。按回合模式在新回合开始时计算。'),
          injRow('只对这些 preset 生效',
            h('input', {
              style: S.input, spellCheck: false, placeholder: 'qq-chat, qq-chat-v2（留空 = 所有会话）',
              value: injDraft?.presets ?? '', disabled: injBusy,
              onChange: (ev) => setInjDraft((d) => ({ ...d, presets: ev.target.value })),
            }),
            '逗号分隔。预设和工作目录都留空时，仅按绑定判断。'),
          injRow('或按工作目录匹配',
            h('input', {
              style: S.input, spellCheck: false, placeholder: 'qq-bridge（留空 = 不按目录筛）',
              value: injDraft?.cwdContains ?? '', disabled: injBusy,
              onChange: (ev) => setInjDraft((d) => ({ ...d, cwdContains: ev.target.value })),
            }),
            '注意：桌面新会话的 cwd 也可能落在 qq-bridge 下，用 preset 更准。'),
          injDirty() ? h('div', { style: { ...S.warn, marginBottom: 8 } }, '有未保存的改动') : null,
          h('div', { style: S.actions },
            h('button', {
              style: injDirty() ? S.btnPrimary : S.btn,
              disabled: injBusy || !injDirty(),
              onClick: () => saveInject(),
            }, injBusy ? '保存中…' : '保存'),
            h('button', {
              style: S.btn, disabled: injBusy || !injDirty(),
              title: '丢掉没保存的改动，重新从磁盘读一遍',
              onClick: loadInject,
            }, '还原'))) : null));
  };

  return {renderInject, invalidateInjection: () => setInj(null)};
}
