import { React, h } from '../react.js';
import { S, numberInput, selectInput } from '../styles/theme.js';

export function useTuning({tab, jget, jpost, setErr, setMsg, flash}) {
  const [tune, setTune] = React.useState(null);
  const [tuneDraft, setTuneDraft] = React.useState({});
  const [tuneBusy, setTuneBusy] = React.useState(false);
  const [loadFailed,setLoadFailed]=React.useState(false);

  const loadTuning = React.useCallback(async () => {
    setErr('');setLoadFailed(false);
    try {
      const t = await jget('/tuning');
      setTune(t);
      setTuneDraft(t?.values || {});
    } catch (e) {
      setLoadFailed(true);setErr(String(e?.message ?? e));
    }
  }, []);

  // 第一次切到「记忆参数」时才去读，别让打开页面就多打一次请求
  React.useEffect(() => { if (tab === 'tuning' && !tune) loadTuning(); }, [tab, tune, loadTuning]);

  const tuningPatch = () => {
    const cur = tune?.values || {};
    const out = {};
    for (const [k, v] of Object.entries(tuneDraft)) {
      if (v === '' || v === null || v === undefined) continue;
      if (String(cur[k]) !== String(v)) out[k] = v;
    }
    return out;
  };

  const tuningDirty = () => Object.keys(tuningPatch()).length > 0;

  const saveTuning = async (importLegacy=false) => {
    const patch = tuningPatch();
    if (!importLegacy && !Object.keys(patch).length) { flash('没有改动'); return; }
    setTuneBusy(true); setErr(''); setMsg('');
    try {
      const r = await jpost('/tuning', importLegacy ? {importLegacy:true} : {patch});
      setTune((t) => ({ ...(t || {}), ...r, values: r.values, fromFile: r.fromFile }));
      setTuneDraft(r.values || {});
      // memory.md 的头里印着"当前节奏"，后端保存后会顺手重写它；这里如实报出来
      const tail = r.syncExport?.ok
        ? `｜memory.md 已同步（${r.syncExport.entries} 条）`
        : (r.syncExport?.error ? `｜memory.md 没同步上：${r.syncExport.error}` : '');
      flash(`已保存 ${r.changed?.length || 0} 项${tail}`);
    } catch (e) {
      setErr(String(e?.message ?? e));
    } finally { setTuneBusy(false); }
  };

  const renderTuning = () => {
    const spec = tune?.spec || [];
    const dflt = tune?.defaults || {};
    if (!tune) return loadFailed ? h('button',{style:S.btn,onClick:loadTuning},'重新读取参数')
      : h('div', {style:S.meta}, '读取中…');
    return h('div', null,
      h('div', { style: S.card },
        h('div', { style: S.h3 }, '这些参数存在哪'),
        h('div', { style: S.p },
          tune.source==='bridge'
            ? '正在沿用桥接参数。导入或首次保存后由插件独立管理，不再跟随桥接配置变化。'
            : tune.source==='plugin' ? '正在使用插件保存的记忆参数。' : '正在使用默认参数，首次保存后写入插件状态目录。'),
        h('div', { style:S.meta }, '周期适用于桥接唤醒和插件按回合注入。系统快照不使用周期。可在「注入 → 高级参数」选择方式。'),
        h('div', { style: S.code }, tune.file || '—'),
        tune.source==='bridge' && h('button',{style:S.btn,disabled:tuneBusy||tuningDirty(),
          onClick:()=>saveTuning(true)},'导入当前桥接参数')),

      spec.map((g) => h('div', { key: g.group, style: S.card },
        h('div', { style: { ...S.h3, marginBottom: 10 } }, g.group),
        (g.fields || []).map((f) => h('div', { key: f.key, style: { marginBottom: 10 } },
          h('div', { style: { display: 'flex', alignItems: 'center', gap: 10 } },
            h('div', { style: { flex: '1 1 auto', fontSize: 13 } },
              f.label,
              f.unit ? h('span', { style: { ...S.meta, marginLeft: 4 } }, `（${f.unit}）`) : null,
              h('span', { style: { ...S.meta, marginLeft: 8 } }, `默认 ${dflt[f.key]}`)),
            f.type === 'bool'
              ? h('button', {
                style: tuneDraft[f.key] ? S.btnPrimary : S.btn,
                disabled: tuneBusy || tune.found === false,
                onClick: () => setTuneDraft((d) => ({ ...d, [f.key]: !d[f.key] })),
              }, tuneDraft[f.key] ? '开' : '关')
              : f.type === 'enum'
                ? h('select', {
                  style: selectInput,
                  value: tuneDraft[f.key] ?? f.def,
                  disabled: tuneBusy || tune.found === false || (f.disabledWhen ? f.disabledWhen(tuneDraft) : false),
                  onChange: (ev) => setTuneDraft((d) => ({ ...d, [f.key]: ev.target.value })),
                }, (f.options || []).map(([v, label]) => h('option', { key: v, value: v }, label)))
                : h('input', {
                type: 'number',
                style: numberInput,
                min: f.min, max: f.max, step: f.step,
                value: tuneDraft[f.key] === undefined || tuneDraft[f.key] === null ? '' : tuneDraft[f.key],
                disabled: tuneBusy || tune.found === false,
                onChange: (ev) => {
                  const v = ev.target.value === '' ? '' : Number(ev.target.value);
                  setTuneDraft((d) => ({ ...d, [f.key]: v }));
                },
              })),
          f.hint ? h('div', { style: S.meta }, f.hint) : null)))),

      tuningDirty() ? h('div', { style: { ...S.warn, marginBottom: 8 } }, '有未保存的改动') : null,
      h('div', { style: S.actions },
        h('button', {
          style: tuningDirty() ? S.btnPrimary : S.btn,
          disabled: tuneBusy || tune.found === false || !tuningDirty(),
          onClick: () => saveTuning(),
        }, tuneBusy ? '保存中…' : '保存'),
        h('button', {
          style: S.btn, disabled: tuneBusy || tune.found === false,
          title: '只填进输入框，还要点保存',
          onClick: () => setTuneDraft({ ...(tune.defaults || {}) }),
        }, '填默认值'),
        h('button', { style: S.btn, disabled: tuneBusy, onClick: loadTuning }, '重新读取')));
  };

  return renderTuning;
}
