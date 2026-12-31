import {readBody} from './web-http.mjs';
import {createHash} from 'node:crypto';

export async function handleChatQQ({req,res,hub,binding,current,sendJson}){
  const reply=(status,data={})=>{
    sendJson(res,status,{ok:status===200,version:1,...data});
    return true;
  };
  if(req.method!=='POST' || req.headers['content-type']?.split(';')[0]!=='application/json')return reply(400);
  const body=await readBody(req,20*1024*1024).catch(()=>null);
  if(body?.version!==1 || !/^[a-f0-9-]{36}$/.test(body.batch??'') ||
    !Array.isArray(body.events) || !body.events.length || body.events.length>64)return reply(400);
  const owner=String(hub.chatQQOwner??'');
  if(!/^[1-9]\d*$/.test(owner) || body.peer!==createHash('sha256').update('private:'+owner).digest('hex'))
    return reply(403);
  const active=()=>{
    const now=binding.read();
    return !hub.readOnly && now.grant===current.grant && now.revision===current.revision &&
      now.chatSessionId===current.chatSessionId && now.personaId===current.personaId;
  };
  try {
    if(!active())return reply(409);
    const results=hub.chatQQ({grant:current.grant,events:body.events});
    if(!results || !active())return reply(503);
    return reply(200,{batch:body.batch,results});
  } catch {return reply(503);}
}

// Called only after panel admission or Bridge grant checks in webapi.
export async function handleChatOrigin({req,res,hub,binding,current,panel,sendJson}) {
  const enabled=!!hub.chatOrigin && !hub.readOnly;
  const scope=enabled && current?.chatSessionId && current.grant ?
    createHash('sha256').update('panel-origin:'+current.grant).digest('hex'):null;
  if(panel && req.method==='GET'){
    res.setHeader('Cache-Control','no-store');
    // A temporary binding read failure is not confirmation of revocation.
    if(enabled && (!current || current.error)){
      sendJson(res,503,{ok:false});
      return true;
    }
    sendJson(res,200,scope?{enabled,scope,sessionId:current.chatSessionId,
      revision:current.revision,boundAt:current.boundAt}:{enabled,scope:null});
    return true;
  }
  const reply=status=>{
    sendJson(res,status,{ok:status===200,version:1});
    return true;
  };
  if(req.method!=='POST' || req.headers['content-type']?.split(';')[0]!=='application/json') return reply(400);
  if(!hub.chatOrigin || hub.readOnly || !current?.chatSessionId || !current.grant) return reply(403);
  const body=await readBody(req,1024).catch(()=>null);
  if(typeof body?.requestId!=='string' || !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(body.requestId)) return reply(400);
  if(panel && (body.sessionId!==current.chatSessionId || body.revision!==current.revision ||
    body.scope!==scope ||
    req.headers['x-dfy-grant'] || body.origin!==undefined)) return reply(403);
  if(!panel && (body.version!==1 || !['qq-wake','background'].includes(body.origin))) return reply(403);
  if(binding.read().grant!==current.grant) return reply(409);
  try {
    const saved=await hub.chatOrigin({sessionId:current.chatSessionId,revision:current.revision,grant:current.grant,
      requestId:body.requestId,origin:panel?'dsh-direct':body.origin});
    return reply(saved && binding.read().grant===current.grant?200:409);
  } catch { return reply(503); }
}
