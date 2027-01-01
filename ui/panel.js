import { React, h } from './react.js';
export { observeChat } from './chat-observer.js';
import { fishMark } from './components/fish-mark.js';
export { settingsLabel } from './components/fish-mark.js';
import { icon } from './components/icon.js';
import { S } from './styles/theme.js';
import { settingsApi } from './api/settings.js';
import { useOverview } from './use-overview.js';
import { notices } from './components/notices.js';
import { Binding } from './pages/binding.js';
import { useRoles } from './pages/roles.js';
import { Status } from './pages/status.js';
import { RuntimeLogs } from './pages/logs.js';
import { Activity } from './pages/autonomy/index.js';
import { useTuning } from './pages/tuning.js';
import { useDirectory } from './pages/directory.js';
import { useInjection } from './pages/injection.js';
import { useChatArchive } from './pages/chat-archive.js';

const TABS = [
  ['status', '大肥鱼状态'],
  ['autonomy', '独处与兴趣'],
  ['dir', '数据目录'],
  ['tuning', '记忆参数'],
  ['inject', '注入'],
  ['logs', '运行日志'],
  ['roles', '角色卡'],
];

const symbols = ['Activity','Moon','Folder','SlidersHorizontal','LogIn','Terminal','Folder'];

function Header({connection, refresh, settings, busy}) {
  const status = {ready:'已连接',loading:'读取中',error:'读取失败'};
  return h('header',null,
    fishMark(30),
    h('h2',null,'大肥鱼记忆'),
    h('code',{className:'dfy-version'},'v'+DFY_VERSION),
    h('div',{className:'dfy-service'},
      h('span',{role:'status',title:'插件状态接口','data-state':connection},status[connection])),
    h('button',{type:'button',style:S.btn,title:'记忆参数','aria-label':'打开记忆设置',onClick:settings},icon('Settings')),
    h('button',{type:'button',style:S.btn,title:'刷新状态和已加载的目录','aria-label':'刷新',disabled:busy||connection==='loading',onClick:refresh},icon('RefreshCw')));
}

const api=settingsApi();
export function renderPanel() { return h('div',{className:'dfy-light'},h('style',null,DFY_CSS),h('div',{className:'dfy-shell'},h(Settings,api))); }

function Settings({jget,jpost}) {
  const [initial,setInitial]=React.useState(null);
  const [bindingError,setBindingError]=React.useState('');
  const [attempt,retry]=React.useReducer(n=>n+1,0);
  React.useEffect(()=>{
    let active=true;
    setBindingError('');
    jget('/binding').then(next=>{
      if (!active) return;
      setInitial(next);
      updateBinding(next);
    }).catch(e=>{if(active)setBindingError(e.message);});
    return ()=>{active=false;};
  },[jget,attempt]);
  const [tab, setTab] = React.useState('status');
  const [err, setErr] = React.useState('');
  const [msg, setMsg] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [rolesBusy, setRolesBusy] = React.useState(false);
  const allBusy = busy || rolesBusy;
  const flash = (text) => { setMsg(text); setTimeout(() => setMsg(''), 6000); };

  // 草稿随面板保留，切换标签只改变当前渲染的页面。
  const shared = {tab, jget, jpost, setErr, setMsg, flash};
  const overview = useOverview(shared);
  const {state, load} = overview;
  const {renderDir} = useDirectory({...shared, busy:allBusy, setBusy}, overview);
  const renderTuning = useTuning(shared);
  const {renderInject, invalidateInjection} = useInjection(shared);

  const {renderRoles,onBindingSnapshot}=useRoles({...shared,initial,busy:allBusy,setBusy:setRolesBusy});
  const {renderChatArchive,onBindingSnapshot:onChatBindingSnapshot}=useChatArchive({initial,jget,jpost});
  function updateBinding(next) {
    onBindingSnapshot(next);
    onChatBindingSnapshot(next);
  }
  const pages = {
    roles:initial ? renderRoles : () => null,
    status: () => h(React.Fragment,null,
      overview.stateError && h('div',{style:S.err,role:'alert'},overview.stateError),
      state ? h(Status,{state}) : overview.connection==='loading' && '正在读取状态…',
      initial && renderChatArchive()),
    autonomy: () => h(Activity, {jget, jpost}),
    logs: () => h(RuntimeLogs, {jget}),
    dir: () => h(React.Fragment,null,overview.directoryError,
      overview.info ? renderDir() : !overview.directoryError && '正在读取目录…'),
    tuning: renderTuning,
    inject: renderInject,
  };
  return h(React.Fragment,null,
    h(Header,{connection:overview.connection,refresh:load,settings:()=>setTab('tuning'),busy:allBusy}),
    initial ? h(Binding, {initial, jget, jpost, busy:allBusy, setBusy, setErr, flash, invalidateInjection,
      onBindingSnapshot:updateBinding})
      : h('div',{style:S.card},h('h3',{style:S.h3},'会话绑定'),
        bindingError?h('div',{style:S.err},bindingError,h('button',{style:S.btn,onClick:retry},'重试')):'正在读取 DSH 会话…'),
    h('nav',{className:'dfy-tabs','aria-label':'记忆插件'},
      TABS.map(([k,label],i)=>h('button',{
        key:k,type:'button','aria-pressed':tab===k,onClick:()=>setTab(k),
      },icon(symbols[i],14),label))),
    h('div',{className:'dfy-page'},...notices(err,msg),pages[tab]())
  );
}
