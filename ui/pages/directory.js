import { React, h } from '../react.js';
import { S } from '../styles/theme.js';
import { PersonalImport } from './personal-import.js';

const SOURCE_LABEL = {
  env: '环境变量 DFY_DATA_DIR（压过所有设置）',
  config: '插件配置',
  default: '默认值（没配）',
};

/** 拼子目录：盘符根（D:\）后面不要再加斜杠。 */
const joinPath = (base, name) => {
  const b = String(base || '');
  if (!b) return name;
  return b.endsWith('\\') || b.endsWith('/') ? `${b}${name}` : `${b}\\${name}`;
};

function probeText(probe) {
  if (!probe || !probe.path) return '';
  if (!probe.exists) return '不存在（保存时新建）';
  if (!probe.isDir) return '是个文件，不能当目录';
  const bits = [];
  if (!probe.writable) bits.push('⚠️ 不可写');
  const subs = Object.keys(probe.subdirs || {}).filter((k) => probe.subdirs[k]);
  if (subs.length) bits.push(`已有 ${subs.join(' / ')}`);
  if (typeof probe.memoryTotal === 'number') bits.push(`记忆 ${probe.memoryTotal} 条`);
  if (probe.diaryDays) bits.push(`日记 ${probe.diaryDays} 天`);
  if (!bits.length) bits.push('空目录');
  return bits.join(' · ');
}

export function useDirectory({jget, jpost, busy, setBusy, setErr, setMsg, flash}, overview) {
  const {setState, info, setInfo, draft, setDraft, load} = overview;
  const [probe, setProbe] = React.useState(null);
  const [browse, setBrowse] = React.useState(null); // null = 关着

  const checkDraft = async () => {
    setBusy(true); setErr(''); setProbe(null);
    try {
      const r = await jget(`/paths?probe=${encodeURIComponent(draft.trim())}`);
      setProbe(r?.probe?.candidate || null);
      setInfo(r);
    } catch (e) {
      setErr(String(e?.message ?? e));
    } finally { setBusy(false); }
  };

  /**
   * 改完目录插件会自己重启；这里轮询到「真读到新根目录」再收工，
   * 不让使用者自己去点刷新。
   */
  const waitForRoot = async (want) => {
    const target = String(want || '').toLowerCase();
    for (let i = 0; i < 20; i += 1) {
      await new Promise((r) => { setTimeout(r, 800); });
      try {
        const pi = await jget('/paths');
        if (String(pi?.dataRoot || '').toLowerCase() === target) {
          setInfo(pi);
          setDraft(pi.dataRoot);
          setProbe(null);
          try { setState(await jget('/state')); } catch { /* 状态稍后再说 */ }
          return true;
        }
      } catch { /* 插件正在重启，接口短暂不可用，继续等 */ }
    }
    try { await load(); } catch { /* 忽略 */ }
    return false;
  };

  const saveDraft = async (value) => {
    const next = String(value ?? draft).trim();
    if (!next) { setErr('先填一个目录，或者点「用默认位置」'); return; }
    setBusy(true); setMsg(''); setErr('');
    try {
      const r = await jpost('/paths', { dataRoot: next });
      const lines = [`已改成 ${r?.dataRoot || next}`, ...(r?.notes || [])];
      if (r?.bridge && !r.bridge.skipped && r.bridge.ok === false) lines.push(`桥接那份没改：${r.bridge.reason}`);
      setMsg(lines.join('\n'));
      setProbe(null);
      const okNow = await waitForRoot(r?.dataRoot || next);
      flash(okNow
        ? `已切到 ${r?.dataRoot || next}${r?.move?.moved ? `，搬了 ${r.move.files} 个文件` : ''}`
        : lines.join('\n') + '\n\n（插件还在重启，过几秒这个页面会自动再读一次）');
    } catch (e) {
      setErr(String(e?.message ?? e));
    } finally { setBusy(false); }
  };

  const openDir = async (target) => {
    setErr('');
    try {
      await jpost('/open', { path: target });
      flash(`已打开 ${target}`);
    } catch (e) {
      setErr(String(e?.message ?? e));
    }
  };

  const openBrowse = async (at) => {
    const start = at || draft.trim() || info?.dataRoot || '';
    setBusy(true); setErr('');
    try {
      const r = await jget(`/fs?path=${encodeURIComponent(start)}`);
      setBrowse({ path: r?.path || '', parent: r?.parent || null, dirs: r?.dirs || [], drives: r?.drives || [], probe: r?.probe || null });
    } catch (e) {
      // 起点不可读就从盘符开始
      try {
        const r2 = await jget('/fs');
        setBrowse({ path: '', parent: null, dirs: [], drives: r2?.drives || [], probe: null });
      } catch (e2) {
        setErr(String(e2?.message ?? e2));
      }
    } finally { setBusy(false); }
  };

  const navTo = async (target) => {
    setBusy(true); setErr('');
    try {
      const r = await jget(`/fs?path=${encodeURIComponent(target)}`);
      setBrowse({ path: r?.path || '', parent: r?.parent || null, dirs: r?.dirs || [], drives: r?.drives || [], probe: r?.probe || null });
    } catch (e) {
      setErr(String(e?.message ?? e));
    } finally { setBusy(false); }
  };

  const renderDir = () => {
    const derived = info?.derived || {};
    const curProbe = info?.probe?.current || null;
    const candProbe = probe || (info?.probe?.candidate ?? null);
    const dirty = Boolean(info) && draft.trim() && draft.trim() !== info.dataRoot;
    const dirRows = [
      ['记忆', derived.memory],
      ['日记', derived.diary],
      ['心情·承诺', derived.state],
      ['作品库', derived.works],
      ['个人档案库', derived.personal],
      ['信箱', derived.mailbox],
      ['对话窗口', derived.context],
      ['归档', derived.archive],
    ].filter(([, v]) => v);

    return h('div', null,
      h('div', { style: S.card },
        h('div', { style: { display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' } },
          h('div', { style: { flex: '1 1 auto' } },
            h('div', { style: S.label }, '数据根目录'),
            h('div', { style: { ...S.code, fontSize: 13 } }, info?.dataRoot || '…')),
          h('button', {
            style: S.btn, disabled: busy || !info?.dataRoot,
            onClick: () => openDir(info.dataRoot),
          }, '打开目录')),

        h('div', { style: { ...S.meta, marginTop: 6 } },
          '来自：', SOURCE_LABEL[info?.source] || '…',
          curProbe ? h('span', null, ' · ', probeText(curProbe)) : null,
          info?.envDataRoot ? h('div', { style: S.warn }, '环境变量指向 ', info.envDataRoot, '，改配置不会生效') : null),

        dirRows.length ? h('div', { style: S.box },
          h('div', { style: { ...S.label, marginBottom: 4 } }, '子目录（由根目录派生，不用单独配）'),
          h('div', { style: S.kv }, dirRows.map(([k, v]) => h(React.Fragment, { key: k },
            h('div', { style: S.kt }, k),
            h('div', { style: S.code }, v))))) : null,

        h('div', { style: { ...S.actions, marginTop: 12 } },
          h('input', {
            style: {...S.input,fontFamily:'ui-monospace, Consolas, monospace'},
            value: draft,
            spellCheck: false,
            placeholder: info?.defaultDataRoot || 'D:\\…',
            onChange: (ev) => { setDraft(ev.target.value); setProbe(null); },
          }),
          h('button', { style: S.btn, disabled: busy, onClick: () => openBrowse() }, '浏览…'),
          h('button', { style: S.btn, disabled: busy || !draft.trim(), onClick: checkDraft }, '检查'),
          h('button', {
            style: dirty ? S.btnPrimary : S.btn,
            disabled: busy || !draft.trim(),
            onClick: () => saveDraft(),
          }, '保存'),
          h('button', {
            style: S.btn, disabled: busy || !info?.defaultDataRoot,
            title: '填进输入框，再点保存',
            onClick: () => { setDraft(info.defaultDataRoot); setProbe(null); },
          }, '用默认位置')),

        h('div', { style: { ...S.meta, marginTop: 6 } },
          '默认位置 ', h('span', { style: S.code }, info?.defaultDataRoot || '…'),
          h('br'), '保存后自动搬迁并刷新。使用桥接时还需要重启桥接。'),

        candProbe ? h('div', { style: S.box },
          h('div', { style: S.label }, '这次要改成'),
          h('div', { style: S.code }, candProbe.path),
          h('div', { style: S.meta }, probeText(candProbe)),
          candProbe.relation === 'same' ? h('div', { style: S.meta }, '和当前一样，保存不会改动') : null,
          candProbe.relation === 'inside' ? h('div', { style: S.warn }, '⚠️ 在当前目录里面，保存会被拒') : null,
          candProbe.relation === 'contains' ? h('div', { style: S.warn }, '⚠️ 当前目录在它里面，两个根会重叠') : null,
          candProbe.exists && candProbe.memoryTotal ? h('div', { style: S.warn }, '⚠️ 这个目录里已经有记忆数据') : null) : null,

        browse ? h('div', { style: S.box },
          h('div', { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 } },
            h('div', { style: { ...S.label, margin: 0 } }, '浏览目录'),
            h('button', { style: S.btnTiny, onClick: () => setBrowse(null) }, '关闭')),
          h('div', { style: { ...S.code, marginBottom: 8 } }, browse.path || '选一个盘'),
          browse.probe ? h('div', { style: { ...S.meta, marginBottom: 6 } }, probeText(browse.probe)) : null,
          h('div', { style: { marginBottom: 8 } },
            browse.parent ? h('button', { style: S.btnTiny, disabled: busy, onClick: () => navTo(browse.parent) }, '↑ 上一级') : null,
            h('button', {
              style: { ...S.btnTiny, marginLeft: 8 },
              disabled: busy || !browse.path,
              onClick: () => { setDraft(browse.path); setProbe(browse.probe); setBrowse(null); },
            }, '选这个目录'),
            h('button', {
              style: { ...S.btnTiny, marginLeft: 8 },
              disabled: busy || !browse.path,
              onClick: () => { const p = browse.path; setBrowse(null); setDraft(p); saveDraft(p); },
            }, '选并保存')),
          h('div', null, (browse.drives || []).map((d) => h('button', {
            key: d, style: S.dirItem, disabled: busy, onClick: () => navTo(d),
          }, d))),
          (browse.dirs || []).length
            ? h('div', { style: { marginTop: 4 } }, browse.dirs.map((d) => h('button', {
              key: d, style: S.dirItem, disabled: busy, onClick: () => navTo(joinPath(browse.path, d)),
            }, `${d}\\`)))
            : h('div', { style: S.meta }, '（没有子目录）')) : null),
      h(PersonalImport, {key:info?.dataRoot,jpost,disabled:busy,
        open:derived.personal && curProbe?.subdirs?.persona ? ()=>openDir(derived.personal) : null}));
  };

  return {openDir, renderDir};
}
