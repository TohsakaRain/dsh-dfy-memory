import { React } from './react.js';

// 状态、目录和介绍共用根目录信息。刷新时保留用户正在编辑的路径。
export function useOverview({jget, setErr}) {
  const [state, setState] = React.useState(null);
  const [info, setInfo] = React.useState(null);
  const [draft, setDraft] = React.useState('');
  const [connection,setConnection] = React.useState('loading');
  const load = React.useCallback(async () => {
    setConnection('loading');
    setErr('');
    try {
      const [s, pi] = await Promise.all([jget('/state'), jget('/paths')]);
      setConnection('ready');
      setState(s);
      setInfo(pi);
      setDraft(prev => prev || pi?.dataRoot || '');
    } catch (e) {
      setConnection('error');
      setErr(String(e?.message ?? e));
    }
  }, [jget, setErr]);
  React.useEffect(() => { load(); }, [load]);
  return {connection, state, setState, info, setInfo, draft, setDraft, load};
}
