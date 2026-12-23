import { React } from './react.js';

// 状态、目录和介绍共用根目录信息。刷新时保留用户正在编辑的路径。
export function useOverview({jget, setErr}) {
  const [state, setState] = React.useState(null);
  const [info, setInfo] = React.useState(null);
  const [draft, setDraft] = React.useState('');
  const load = React.useCallback(async () => {
    setErr('');
    try {
      const [s, pi] = await Promise.all([jget('/state'), jget('/paths')]);
      setState(s);
      setInfo(pi);
      setDraft(prev => prev || pi?.dataRoot || '');
    } catch (e) {
      setErr(String(e?.message ?? e));
    }
  }, [jget, setErr]);
  React.useEffect(() => { load(); }, [load]);
  return {state, setState, info, setInfo, draft, setDraft, load};
}
