import {dayOf} from './chatlog.js';

const sends=/(?:^|__)qq_(?:reply|draw|send_(?:message|private_message|burst|sticker|voice))$/;
const token=value=>(typeof value==='string' || Number.isSafeInteger(value)) &&
  /^[a-zA-Z0-9_-]{1,128}$/.test(String(value)) && String(value)!=='0';

// Only inspect the Bridge envelope after verifying the original append against
// its independently registered request. A quote in an ordinary chat is inert.
function packet(message){
  const text=message.content?.[0]?.text;
  if(typeof text!=='string' || message.content[0].type!=='text')return;
  const marker='【本次消息快照】';
  const lines=text.split('\n').filter(line=>line.trim()===marker);
  if(!lines.length)return null;
  if(lines.length!==1)return;
  const match=/(?:^|\n)【本次消息快照】\s*(\{[^\r\n]*\})\s*\n以上消息/.exec(text);
  if(!match || match[1].length>65536)return;
  try{
    const data=JSON.parse(match[1]);
    if(!Array.isArray(data.messages) && !Array.isArray(data.recent))return;
    if(!Array.isArray(data.messages??[]) || !Array.isArray(data.recent??[]))return;
    return [...(data.messages??[]),...(data.recent??[])];
  }catch{}
}

function resultIds(data,owner){
  const m=data?.message;
  if(data?.error || data?.ok===false || m?.isError)return [];
  const block=m?.content?.[0];
  if(block?.type!=='text' || typeof block.text!=='string' || block.text.length>65536)return [];
  try{
    const body=JSON.parse(block.text);
    if(body?.ok!==true || !/^[1-9]\d*$/.test(owner) || body.key!=='private:'+owner)return [];
    if(Array.isArray(body.messageIds))return body.messageIds.length===body.sent &&
      body.messageIds.length<=128?body.messageIds:[];
    return body.messageId==null?[]:[body.messageId];
  }catch{return [];}
}

// Explicit, read-only audit of committed wake turns. Never replay a legacy
// Markdown file or promote snapshot text, tool arguments or results to a row.
export function reconcileChat({db,session,scope,bound,digest,date,rows,end,active,chatQQOwner,compare}){
  const links=[],gaps=[];
  // Platform digests already include scope and direction. Resolve the common
  // case from this day's canonical rows; query only possible cross-day gaps.
  const byPlatform=new Map();
  for(const row of rows)if(row.source==='qq' && row.platform)byPlatform.set(row.platform,row);
  const find=db.prepare('SELECT 1 FROM qq WHERE scope=? AND direction=? AND platform=?');
  const removed=db.prepare('SELECT 1 FROM removed WHERE id=?');
  const cutoff=db.prepare('SELECT untilSeq FROM cutoffs WHERE scope=? AND day=?').get(scope,date);
  const wakes=db.prepare(`SELECT id,firstSeq,start,turn FROM requests
    WHERE scope=? AND origin='qq-wake' AND firstSeq<? ORDER BY firstSeq`);
  let page=[],offset=-1;
  for(const wake of wakes.iterate(scope,end)){
    const {firstSeq,start,turn}=wake;
    const evidence=[],calls=new Map();
    let seen=false,closed=false,ambiguous=false,time;
    for(let seq=start;seq<end && !closed && !ambiguous;seq++){
      if(seq<offset || seq>=offset+page.length){
        if(!active())return null;
        offset=seq;
        const to=Math.min(end,seq+128);
        page=session.snapshotEvents(seq,to);
        if(page.length!==to-seq)throw Error('Incomplete wake history');
      }
      const e=page[seq-offset];
      if(e.seq!==seq || !Number.isSafeInteger(e.time) || e.time<bound.boundAt)
        throw Error('Invalid wake history');
      const d=e.data;
      if(e.seq===start){
        if(e.type!=='turn/start' || d?.turn!==turn)throw Error('Wake turn mismatch');
        time=e.time;
      }else if(e.type==='turn/start'){ambiguous=true;break;}
      if(e.type==='user/message' && d?.source?.kind==='user'){
        if(e.seq!==firstSeq || e.surfaceOp!=='append' || typeof d.source.rpcId!=='string' ||
          digest(d.source.rpcId)!==wake.id){ambiguous=true;break;}
        seen=true;
        time=e.time;
        const items=packet(d);
        if(items===undefined)evidence.push({kind:'snapshot',reason:'invalid-packet'});
        for(const item of items??[]){
          const direction=item?.isSelf===true && !item.isOwner?'out':
            item?.isOwner===true && !item.isSelf?'in':null;
          if(direction==='in' && item.userId!=null && String(item.userId)!==String(chatQQOwner)){
            evidence.push({kind:'snapshot',reason:'peer-mismatch'});
            continue;
          }
          evidence.push({kind:'snapshot',direction,value:item?.messageId});
        }
      }else if(e.type==='tool/call' && seen && sends.test(d?.name)){
        if(typeof d.callId!=='string' || !d.callId || calls.has(d.callId)){ambiguous=true;break;}
        calls.set(d.callId,{seq,ids:null});
      }else if(e.type==='tool/result'){
        const id=d?.message?.toolCallId??d?.message?.source?.callId??d?.callId;
        if(!calls.has(id))continue;
        const entry=calls.get(id);
        if(entry.ids!==null){ambiguous=true;break;}
        entry.ids=resultIds(d,chatQQOwner);
      }else if(e.type==='turn/end'){
        closed=d?.turn===turn;
        ambiguous=!closed;
        break;
      }
    }
    const onDate=dayOf(time)===date && firstSeq>=(cutoff?.untilSeq??0);
    if(!seen || !closed || ambiguous){
      if(onDate)gaps.push({request:wake.id,reason:'ambiguous-turn'});
      continue;
    }
    for(const [id,{seq,ids}] of calls){
      const call=digest([scope,wake.id,id]);
      if(!ids?.length)evidence.push({kind:'tool',call,reason:'no-receipt-id'});
      else for(const [part,value] of ids.entries())evidence.push({kind:'tool',call,part,direction:'out',value,
        legacy:compare && {seq,key:'c:'+id+':'+part}});
    }
    const seenRefs=new Set();
    for(const {kind,direction,value,reason,call,part,legacy} of evidence){
      const context={request:wake.id,kind,...(call?{call,part}:{})};
      if(reason || !direction || !token(value)){
        if(onDate)gaps.push({...context,reason:reason??(!direction?'missing-direction':'missing-id')});
        continue;
      }
      const platform=digest(['platform',scope,direction,String(value)]);
      if(kind==='snapshot'){
        if(seenRefs.has(platform))continue;
        seenRefs.add(platform);
      }
      const match=byPlatform.get(platform);
      if(match){
        if(compare && (legacy || direction==='in'))
          compare(legacy??{seq:firstSeq,key:'m:'+value},match.id);
        links.push({...context,source:'qq',id:match.id,status:match.status});
      }else if(onDate && !find.get(scope,direction,platform) && !removed.get(platform)){
        gaps.push({...context,direction,platform,reason:'unmatched'});
      }
    }
  }
  return active()?{rows,links,gaps}:null;
}
