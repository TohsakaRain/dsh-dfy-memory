import { React, h } from './react.js';
import { S, sectionGap } from './styles/theme.js';
import { settingsApi } from './api/settings.js';
import { useOverview } from './use-overview.js';
import { notices } from './components/notices.js';
import { Binding } from './pages/binding.js';
import { Status } from './pages/status.js';
import { About } from './pages/about.js';
import { RuntimeLogs } from './pages/logs.js';
import { Activity } from './pages/autonomy/index.js';
import { useTuning } from './pages/tuning.js';
import { useDirectory } from './pages/directory.js';
import { useInjection } from './pages/injection.js';

const TABS = [
  ['status', '大肥鱼状态'],
  ['autonomy', '独处与兴趣'],
  ['dir', '数据目录'],
  ['tuning', '记忆参数'],
  ['inject', '注入'],
  ['logs', '运行日志'],
  ['about', '介绍'],
];

const api=settingsApi();
function Panel() {
  const [initial,setInitial]=React.useState(null);
  const [error,setError]=React.useState('');
  const load=()=>api.jget('/binding').then(setInitial).catch(e=>setError(e.message));
  React.useEffect(()=>{load();},[]);
  if (initial) return h(Settings,{...api,initial});
  return h('div',{style:S.card},h('h3',{style:S.h3},'会话绑定'),
    error?h('div',{style:S.err},error,h('button',{style:S.btn,onClick:load},'重试')):'正在读取 DSH 会话…');
}

export function renderPanel() { return h(Panel); }

function Settings({jget,jpost,initial}) {
  const [tab, setTab] = React.useState('status');
  const [err, setErr] = React.useState('');
  const [msg, setMsg] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const flash = (text) => { setMsg(text); setTimeout(() => setMsg(''), 6000); };

  // 草稿随面板保留，切换标签只改变当前渲染的页面。
  const shared = {tab, jget, jpost, setErr, setMsg, flash};
  const overview = useOverview(shared);
  const {state, info, load} = overview;
  const {openDir, renderDir} = useDirectory({...shared, busy, setBusy}, overview);
  const renderTuning = useTuning(shared);
  const {renderInject, invalidateInjection} = useInjection(shared);

  const pages = {
    status: () => h(Status, {state, busy, load}),
    autonomy: () => h(Activity, {jget, jpost}),
    logs: () => h(RuntimeLogs, {jget}),
    dir: renderDir,
    tuning: renderTuning,
    inject: renderInject,
    about: () => h(About, {info, openDir}),
  };
  return h('div', { style: { padding: '4px 2px 24px' } },
    h('h2', { style: { margin: 0, fontSize: 18 } }, '大肥鱼记忆'),
    h(Binding, {initial, jget, jpost, busy, setBusy, setErr, flash, invalidateInjection}),
    h('div', { style: { display: 'flex', gap: 4, flexWrap: 'wrap' } },
      TABS.map(([k, label]) => h('button', {
        key: k, style: tab === k ? { ...S.tab, ...S.tabOn } : S.tab, onClick: () => setTab(k),
      }, label))),
    ...notices(err, msg),
    h('div', { style: { marginTop: sectionGap } }, pages[tab]())
  );
}
