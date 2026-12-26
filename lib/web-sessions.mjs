import path from 'node:path';

import { readBridgeConfig } from './web-storage.mjs';
import { readBody } from './web-http.mjs';

export async function handleAutonomy({ req, res, url, facade, hub, binding, current, admin, panel, bridgeRoute, action, sendJson }) {
  try {
    if (action==='status' && req.method==='GET') {
      if(bridgeRoute && url.searchParams.get('contact')==='1'){
        const policy=facade.autonomy.contactPolicy();
        sendJson(res,200,{ok:true,contact:{...policy,...(hub.readOnly?{shareReady:false}:{})}});
        return true;
      }
      const executor=(panel || bridgeRoute) && facade.autonomy.executor?.();
      const worker=hub.solitude?.();
      sendJson(res,200,{ok:true,...facade.autonomy.status(),...(admin?facade.autonomy.overview():{}),
        ...(bridgeRoute && executor && executor.mode!=='bridge'?{eligible:false,reason:'disabled'}:{}),
        ...(panel && executor?{executor:{...executor,available:!!worker && !hub.readOnly,...worker?.info()}}:{})});
      return true;
    }
    if (action==='status'||req.method!=='POST'||req.headers['content-type']?.split(';')[0]!=='application/json') {
      sendJson(res,400,{ok:false,code:'invalid-request'});
      return true;
    }
    const body=await readBody(req,16384).catch(()=>null);
    if (!body || typeof body!=='object' || Array.isArray(body)) {
      sendJson(res,400,{ok:false,code:'invalid-body'});
      return true;
    }
    if (bridgeRoute && binding.read().grant!==current.grant) {
      sendJson(res,409,{ok:false,code:'stale'});
      return true;
    }
    if(bridgeRoute && facade.autonomy.executor && facade.autonomy.executor().mode!=='bridge') {
      sendJson(res,409,{ok:false,code:'plugin-solitude'});return true;
    }
    if(action==='executor' && body.mode==='run' && (hub.readOnly || !hub.solitude?.())) {
      sendJson(res,409,{ok:false,code:'unavailable'});return true;
    }
    const result=action==='entry'?{entry:facade.autonomy.entry(body.id)}:facade.autonomy[action](body);
    if(action==='executor'||action==='pause') hub.solitude?.()?.reset();
    sendJson(res,200,{ok:true,...result});
  } catch(e) {
    sendJson(res,e.status||503,{ok:false,code:e.status?e.code:'unavailable'});
  }
  return true;
}

export async function handleBinding({ req, res, hub, binding, panel, sendJson }) {
  let sessions;
  if(panel){
    try {sessions=await hub.listSessions?.();} catch { /* 宿主初始化中，仍允许查看和解绑 */ }
  }
  if (req.method==='POST') {
    try {
      if (req.headers['content-type']?.split(';')[0]!=='application/json') throw Error();
      const body=await readBody(req,2048);
      if(panel && body.chatSessionId!==null && !sessions?.some(s=>s.id===body.chatSessionId)) throw Error();
      binding.change(body.chatSessionId,body.revision);
      hub.solitude?.()?.reset();
    } catch {
      sendJson(res,409,{ok:false,error:'绑定失败，请核对 ID、配置及版本并刷新'});
      return true;
    }
  } else if (req.method!=='GET') {
    sendJson(res,405,{ok:false});
    return true;
  }
  if(panel){
    const id=binding.read().chatSessionId;
    const cfg=readBridgeConfig(hub.bridgeConfig);
    const mapping=hub.bridgeConfig && readBridgeConfig(path.join(path.dirname(hub.bridgeConfig),'state','sessions.json'));
    const target=cfg.ownerQQ && mapping?.sessions?.['private:'+cfg.ownerQQ];
    res.setHeader('Cache-Control','no-store');
    sendJson(res,200,{ok:true,...binding.status(),id,available:Array.isArray(sessions),
      sessions:sessions??[],bridgeId:target && sessions?.some(s=>s.id===target)?target:null});
    return true;
  }
  sendJson(res,200,{ok:true,...binding.status()});
  return true;
}
