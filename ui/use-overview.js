import { React, h } from './react.js';

// 首次进入目录页才探测路径。刷新时保留用户正在编辑的路径。
export function useOverview({tab, jget}) {
  const [state, setState] = React.useState(null);
  const [info, setInfo] = React.useState(null);
  const [draft, setDraft] = React.useState('');
  const [connection,setConnection] = React.useState('loading');
  const [stateError,setStateError] = React.useState('');
  const [pathError,setPathError] = React.useState('');
  const pending = React.useRef(false);
  const loadPaths = React.useCallback(async () => {
    if (pending.current) return;
    pending.current = true;
    setPathError('');
    try {
      const pi = await jget('/paths');
      setInfo(pi);
      setDraft(prev => prev || pi?.dataRoot || '');
    } catch (e) {
      setPathError(String(e?.message ?? e));
    } finally {
      pending.current = false;
    }
  }, [jget]);
  React.useEffect(() => {
    if (tab === 'dir' && !info && !pathError) void loadPaths();
  }, [tab, info, pathError, loadPaths]);

  const loadState = React.useCallback(async () => {
    setConnection('loading');
    setStateError('');
    try {
      setState(await jget('/state'));
      setConnection('ready');
    } catch (e) {
      setConnection('error');
      setStateError(String(e?.message ?? e));
    }
  }, [jget]);
  React.useEffect(() => { void loadState(); }, [loadState]);
  const load = () => Promise.all([loadState(), (info || tab==='dir') && loadPaths()]);
  const directoryError = pathError
    ? h('div',{role:'alert'},pathError,h('button',{onClick:loadPaths},'重试'))
    : null;
  return {stateError, directoryError, connection, state, setState, info, setInfo, draft, setDraft, load};
}
