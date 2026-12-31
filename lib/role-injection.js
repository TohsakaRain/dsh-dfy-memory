import fs from 'node:fs';
import path from 'node:path';
import {createHash,createHmac,randomUUID} from 'node:crypto';

function json(file){
  return JSON.parse(fs.readFileSync(file,'utf8').replace(/^\uFEFF/,''));
}

// Older Bridge builds have no switch. A missing or unreadable setting cannot
// prove that a paired Bridge stopped sending its own card.
export function rolePolicy(config,binding,enabled){
  let bridge='absent', restricted=/^qqb-g-/.test(binding.chatSessionId);
  if(config){
    try{
      const cfg=json(config);
      const privatePeer=/^qqb-p-(\d+)(?:-|$)/.exec(binding.chatSessionId);
      if(privatePeer && cfg.ownerQQ && privatePeer[1]!==String(cfg.ownerQQ))restricted=true;
      bridge=cfg.role?.injectEnabled===false?'off':'on';
      const file=path.join(path.dirname(config),'state','sessions.json');
      if(fs.existsSync(file)){
        const {sessions}=json(file);
        restricted ||= Object.entries(sessions).some(([key,id])=>id===binding.chatSessionId &&
          (!cfg.ownerQQ || key!=='private:'+cfg.ownerQQ));
      }
    }catch{bridge='unknown';}
  }
  const provider=restricted || bridge==='unknown'?'blocked':bridge==='on'?'bridge':enabled?'plugin':'none';
  return {enabled,bridge,provider,conflict:enabled && bridge==='on'};
}

// Version 8 request IDs are reserved here for Bridge submissions. Only a
// current owner-private wake dispatched without a Bridge card has a valid tag.
// This is a veto on an already bound Agent, never a grant or archive evidence.
function eligible(messages,b){
  let user=false;
  for(const message of messages){
    if(message.role!=='user'||message.source?.kind!=='user')continue;
    user=true;
    const id=message.source.rpcId;
    if(typeof id!=='string'||!id)return false;
    if(id[14]!=='8')continue;
    const nonce=id.slice(0,18);
    const tag=createHmac('sha256',b.grant).update('role-v1/'+b.chatSessionId+'/'+nonce).digest('hex');
    if(id!==nonce+'-a'+tag.slice(0,3)+'-'+tag.slice(3,15))return false;
  }
  return user;
}

// Explicitly mapped Markdown cards preserve their original heading levels.
// Ordinary flat cards keep the P3 format.
export function renderRoleBody(sections){
  return sections.map(s=>'#'.repeat(s.level??2)+' '+s.title+
    (s.text?(s.level?'\n\n':'\n')+s.text:'')).join('\n\n');
}

export function renderCard(card){
  const sections=Array.isArray(card?.sections)?card.sections:[];
  const modular=card?.modular===true ||
    (card?.modular===undefined && card?.modules && typeof card.modules==='object');
  if(!modular)return renderRoleBody(sections);
  const blocks=[];
  if(card.modules?.safety)blocks.push('**本卡安全底线**\n\n'+card.modules.safety);
  const body=renderRoleBody(sections);
  if(body)blocks.push(body);
  if(card.modules?.external)blocks.push('**外部工具指引**\n\n'+card.modules.external);
  return blocks.join('\n\n');
}

export function roleTurn({agent,allow,binding,role}){
  let pending,confirmed,attempt,generation;
  function observe(session,event){
    if(session!==agent.session||!pending)return;
    if(event.type==='turn/end')pending=undefined;
    else if(event.type==='user/message'&&event.data?.id===pending.id){
      if(allow())confirmed=pending;
      pending=undefined;
    }
  }
  function status(){
    if(!allow()||!confirmed||generation!==surface())return null;
    return {revision:confirmed.revision,cardId:confirmed.cardId,at:confirmed.at};
  }
  function surface(){
    const s=agent.session.surface;
    return s?.replaceGeneration??s?.contentGeneration;
  }
  function propose(payload,decision){
    const {turn,step,signal}=payload;
    if(payload.agent!==agent||step!==1||decision.kind!=='enter'||!decision.messages.length||
      !Number.isSafeInteger(turn)||!payload.messages?.length||signal?.aborted||!allow())return decision;
    const b=binding.read();
    if(!eligible(payload.messages,b))return decision;
    if(generation!==surface()){generation=surface();confirmed=pending=attempt=undefined;}
    if(attempt===turn && pending && decision.messages.some(m=>m.id===pending.id))return decision;
    const result=role.delivery();
    if(!result.ok||result.policy.provider!=='plugin'||!result.card||!allow()){
      confirmed=pending=undefined;
      return decision;
    }
    const {card,epoch}=result;
    const guide=String(result.guide??'');
    const guideDigest=createHash('sha256').update(guide).digest('hex');
    const version=[card.id,card.revision,epoch,guideDigest].join('/');
    if(confirmed?.turn===turn)return decision;
    if(confirmed?.version===version && turn>=confirmed.turn && turn-confirmed.turn<4)return decision;
    const blocks=['【插件角色卡 · '+card.name+' · v'+card.revision+'】',renderCard(card)];
    if(guide)blocks.push('【记忆工具说明】\n\n'+guide);
    blocks.push('【插件角色卡结束】');
    const text=blocks.join('\n\n');
    if(signal?.aborted||!allow())return decision;
    const id=attempt===turn&&pending?.version===version?pending.id:randomUUID();
    attempt=turn;
    pending={id,turn,version,cardId:card.id,revision:card.revision,at:Date.now()};
    return {...decision,messages:[{id,role:'user',content:[{type:'text',text}],
      source:{kind:'dfy-memory',form:'snapshot'}},...decision.messages]};
  }
  return {propose,observe,status};
}
