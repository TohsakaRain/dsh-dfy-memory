import fs from 'node:fs';
import path from 'node:path';
import { traceId } from './runtime-log.mjs';

import { isLoopback, replyJson, readBody } from './web-http.mjs';
import { handleAutonomy, handleBinding } from './web-sessions.mjs';
import { handleQQ } from './web-qq.mjs';
import { handleChatOrigin, handleChatQQ } from './web-chat-origin.mjs';
import { handleChatSettings } from './web-chat-settings.mjs';
import { handleGetLogs, handleSelfInject, handleGetState, handleGetConfig, handleGetTuning, handlePostTuning } from './web-settings.mjs';
import { handleGetPromptBlock } from './web-prompt.mjs';
import { handlePostOpen, handleGetPaths, handlePostPaths, handleGetFs } from './web-paths.mjs';
import { handlePostMaintain, handleGetArchive, handlePostWindowRoll } from './web-maintenance.mjs';
export { SUBDIRS, readBridgeConfig, patchBridgeConfig, looksLikeBridgeConfig, listDrives, probeDataRoot, relateDirs, openInFileManager, listDir, moveDataRoot } from './web-storage.mjs';
export { collectState } from './web-state.mjs';

function settingsKey(file){
  if(process.env.DFY_SETTINGS_TOKEN) return process.env.DFY_SETTINGS_TOKEN;
  if(typeof file!=='string'||!path.isAbsolute(file)) return '';
  try{
    const st=fs.lstatSync(file);
    if(!st.isFile()||st.nlink!==1||st.size>1024) return '';
    const value=fs.readFileSync(file,'utf8').trim();
    return /^[a-zA-Z0-9_-]{32,128}$/.test(value)?value:'';
  }catch{return '';}
}

export async function handleApi(req, res, url, facade, paths, hub = {}, peer) {
  const started=Date.now();
  const panelPath=url.pathname.startsWith('/api/dfy-memory/panel/');
  if(panelPath) url.pathname=url.pathname.replace('/api/dfy-memory/panel/', '/api/dfy-memory/');
  const adminKey=settingsKey(hub.settingsTokenFile);
  const supplied=req.headers?.['x-dfy-trace'];
  const requestId=traceId(supplied===req.headers?.['x-dfy-grant']||supplied===adminKey?null:supplied);
  const route=url.pathname.replace(/^\/api\/dfy-memory\//,'');

  const sendJson=(response,status,data,stateMetrics)=>{
    const result=status===403?'denied':status>=400||data.ok===false?'error':data.eligible===false?'skipped':'ok';
    const details={...stateMetrics,route,method:req.method,traceId:requestId,status,result,durationMs:Date.now()-started,
      reason:status===403?'unauthorized':data.code??data.reason,action:data.outcome,
      count:data.count,mode:data.mode,chars:data.chars,fullChars:data.fullChars,events:data.events,
      eligible:data.eligible,paused:data.paused,bound:data.bound,revision:data.revision,
      archived:data.archived?.length,blurred:data.blurred?.length};
    hub.trace?.('http',details);
    if(route==='binding' && req.method==='POST' && status===200) hub.trace?.('binding',details);
    replyJson(response,status,data);
  };
  if (!isLoopback(req)) { sendJson(res, 403, { ok: false, error: '只接受本机请求' }); return true; }

  const p = url.pathname;
  const binding = hub.binding;
  const current = binding?.read();
  // 与 DSH 自带的设置接口使用同一宿主认证。路径/标头只用于区分请求用途。
  const panel = panelPath || req.headers?.['x-dfy-panel']==='settings';
  if(panel){
    const admission=hub.panelAdmission?.(req, peer) ?? 'unavailable';
    if(admission!=='accepted'){
      const status=admission===401?401:admission===403?403:503;
      sendJson(res,status,{ok:false,error:status===401?'DSH 登录已失效，请重新打开桌面端':
        status===403?'DSH 未接受设置页请求来源':'DSH 连接服务尚未就绪'});
      return true;
    }
    if(req.method!=='GET' && (req.method!=='POST'||req.headers['content-type']?.split(';')[0]!=='application/json')){
      sendJson(res,415,{ok:false,error:'设置写入需要 JSON 请求'});return true;
    }
  }
  const admin = panel || (!!adminKey && req.headers?.['x-dfy-settings'] === adminKey);
  const action = p.match(/^\/api\/dfy-memory\/autonomy\/(status|executor|claim|commit|abort|pause|guidance|sharing|contact|continuity|growth|forgetTrait|reflection|forgetReview|entry)$/)?.[1];
  const bridgeRoute = ['prompt-block','window/roll','maintain','qq'].some(s=>p==='/api/dfy-memory/'+s)
    || ['claim','commit','abort'].includes(action) || (action==='status'&&!admin);
  const bridge = current?.chatSessionId && req.headers?.['x-dfy-session']===current.chatSessionId
    && req.headers?.['x-dfy-grant']===current.grant
    && req.headers?.['x-dfy-revision']===String(current.revision);
  if(p==='/api/dfy-memory/chat-qq'){
    if(!bridge || panel || !current.grant || !hub.chatQQ || hub.readOnly){
      sendJson(res,403,{ok:false});return true;
    }
    return handleChatQQ({req,res,hub,binding,current,sendJson});
  }
  if(p==='/api/dfy-memory/chat-origin'){
    if(!panelPath && (!bridge || panel)) {
      sendJson(res,403,{ok:false});return true;
    }
    return handleChatOrigin({req,res,hub,binding,current,panel,sendJson});
  }
  if(p==='/api/dfy-memory/chat-settings'){
    return handleChatSettings({req,res,url,panelPath,current,binding,hub,facade,sendJson});
  }
  if (bridgeRoute ? !bridge : !admin) {
    sendJson(res,403,{ok:false,error:'未授权或绑定已失效'});
    return true;
  }
  // 所有业务路由共用上面的准入检查。读完请求体后仍需校验可能变更的绑定。
  const roles=p==='/api/dfy-memory/roles';
  if (roles || p==='/api/dfy-memory/personal/import') {
    const allowed=()=>{
      const latest=binding?.read();
      return current?.chatSessionId && latest?.grant===current.grant && latest?.revision===current.revision
        && latest?.personaId===current.personaId && latest?.chatSessionId===current.chatSessionId;
    };
    if (!panelPath || req.method!=='POST' || (!roles&&hub.readOnly) || !allowed()) {
      sendJson(res,403,{ok:false,error:'请使用已绑定且可写的设置面板'});
      return true;
    }
    let body;
    try { body=await readBody(req,roles?512*1024:23*1024*1024); }
    catch { sendJson(res,400,{ok:false,error:'请求过大或格式错误'});return true; }
    if (!allowed()) { sendJson(res,403,{ok:false,error:'绑定已变更'});return true; }
    if(roles && hub.readOnly && !['read','diff','previewDelivery'].includes(body?.action)){
      sendJson(res,403,{ok:false,error:'只读模式不可修改角色卡'});return true;
    }
    if(roles)res.setHeader('Cache-Control','no-store');
    const result=roles?facade.role.panel(body??{}):facade.personal.panel(body);
    if(roles)result.readOnly=!!hub.readOnly;
    if(roles&&result.policy)result.confirmed=hub.selfInject?.()?.roleStatus?.()??null;
    sendJson(res,result.ok?200:400,result);
    return true;
  }
  if (p==='/api/dfy-memory/qq') {
    return handleQQ({req,res,sendJson,hub,binding,current,facade,paths});
  }
  if (action) {
    return handleAutonomy({ req, res, url, facade, hub, binding, current, admin, panel, bridgeRoute, action, sendJson });
  }
  if (p==='/api/dfy-memory/binding' && binding) {
    return handleBinding({ req, res, hub, binding, panel, sendJson });
  }
  const bridgeConfig = hub.bridgeConfig || null;
  if (req.method==='GET' && p==='/api/dfy-memory/logs') {
    return handleGetLogs({ res, paths, bridgeConfig });
  }
  const describe = typeof hub.describe === 'function' ? hub.describe : null;
  if (p === '/api/dfy-memory/self-inject') {
    return handleSelfInject({ req, res, paths, hub, sendJson });
  }
  if (req.method === 'GET' && p === '/api/dfy-memory/state') {
    return handleGetState({ res, facade, sendJson, describe });
  }
  if (req.method === 'GET' && p === '/api/dfy-memory/prompt-block') {
    return handleGetPromptBlock({ res, url, facade, paths, hub, sendJson, bridgeConfig });
  }
  if (req.method === 'GET' && p === '/api/dfy-memory/config') {
    return handleGetConfig({ res, sendJson, bridgeConfig });
  }
  if (req.method === 'POST' && p === '/api/dfy-memory/open') {
    return handlePostOpen({ req, res, sendJson, describe });
  }
  if (req.method === 'GET' && p === '/api/dfy-memory/paths') {
    return handleGetPaths({ res, url, hub, sendJson, describe, bridgeConfig });
  }
  if (req.method === 'POST' && p === '/api/dfy-memory/paths') {
    return handlePostPaths({ req, res, hub, sendJson, describe, bridgeConfig, personal:facade.personal });
  }
  if (req.method === 'GET' && p === '/api/dfy-memory/fs') {
    return handleGetFs({ res, url, sendJson, describe });
  }
  if (req.method === 'GET' && p === '/api/dfy-memory/tuning') {
    return handleGetTuning({ res, hub, sendJson });
  }
  if (req.method === 'POST' && p === '/api/dfy-memory/tuning') {
    return handlePostTuning({ req, res, facade, hub, sendJson });
  }
  if (req.method === 'POST' && ['/api/dfy-memory/maintain','/api/dfy-memory/window/roll'].includes(p)) {
    // A successful roll would also trigger file pruning on the Bridge.
    try {
      if (hub.maintenance?.owns() || (hub.chatOrigin && p.endsWith('/window/roll'))) {
        sendJson(res,409,{ok:false,code:'plugin-maintenance'});
        return true;
      }
    } catch {
      sendJson(res,503,{ok:false,code:'maintenance-settings-unavailable'});
      return true;
    }
  }
  if (req.method === 'POST' && p === '/api/dfy-memory/maintain') {
    return handlePostMaintain({ res, facade, sendJson });
  }
  if (req.method === 'GET' && p === '/api/dfy-memory/archive') {
    return handleGetArchive({ res, url, facade, sendJson });
  }
  if (req.method === 'POST' && p === '/api/dfy-memory/window/roll') {
    return handlePostWindowRoll({ res, facade, sendJson });
  }
  sendJson(res, 404, { ok: false, error: `未知端点 ${p}` });
  return true;
}
