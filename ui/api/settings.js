const API = '/api/dfy-memory/panel';

export function chatOrigin(body,signal){
  return fetch(API+'/chat-origin',{
    method:body?'POST':'GET',signal,redirect:'error',cache:'no-store',
    headers:{'x-dfy-panel':'settings','content-type':'application/json'},
    body:JSON.stringify(body)
  });
}

const asJson = async (res) => {
  if (res.ok) return res.json();
  let detail = '';
  let code;
  try {
    const body = await res.json();
    detail = body?.error ? `：${body.error}` : '';
    code = typeof body?.code === 'string' ? body.code : undefined;
  } catch { /* 没有 JSON 就算了 */ }
  const why = res.status === 404 ? '（端点没挂上）' : '';
  const error = new Error(`HTTP ${res.status}${why}${detail}`);
  error.status = res.status;
  if (code) error.code = code;
  throw error;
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
