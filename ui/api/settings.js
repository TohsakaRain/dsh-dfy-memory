const API = '/api/dfy-memory/panel';

const asJson = async (res) => {
  if (res.ok) return res.json();
  let detail = '';
  try {
    const body = await res.json();
    detail = body?.error ? `：${body.error}` : '';
  } catch { /* 没有 JSON 就算了 */ }
  const why = res.status === 404 ? '（端点没挂上）' : '';
  throw new Error(`HTTP ${res.status}${why}${detail}`);
};
export function settingsApi() {
  const headers = {accept:'application/json','x-dfy-panel':'settings'};
  return {
    jget: p => fetch(API+p,{headers,redirect:'error'}).then(asJson),
    jpost: (p,body) => fetch(API+p,{
      method:'POST',redirect:'error',headers:{...headers,'content-type':'application/json'},
      body:JSON.stringify(body),
    }).then(asJson),
  };
}
