// Account only for completed passive waits. Never grant permission to run alongside a turn.
const wait='mcp__snowluma__qq_wait_for_messages';
const closing=new Set(['mcp__snowluma__qq_mark_read','mcp__snowluma__qq_set_wake_config']);

function resultOf(message) {
  const content=message?.content;
  if(message?.isError || content?.length!==1 || content[0]?.type!=='text') return;
  const raw=content[0].text;
  if(typeof raw!=='string' || raw.length>16384) return;
  try {return JSON.parse(raw);} catch {return;}
}

function privateTarget(data) {
  if(typeof data.arguments!=='string' || data.arguments.length>8192) return;
  try {
    const args=JSON.parse(data.arguments);
    if(data.name===wait && args.purpose!==undefined && args.purpose!=='messages') return;
    if(typeof args.key==='string' && /^private:\d+$/.test(args.key)) return args.key;
  } catch {return;}
}

export function trackWait() {
  let session,turn,expected,pending,key,credit=0;
  function clear(){
    session=turn=expected=pending=key=undefined;
    credit=0;
  }
  function event(source,{type,data},now){
    if(source!==session?.deref() || data?.turn!==turn) clear();
    if(type==='turn/end'){
      const elapsed=!expected && !pending && data?.reason?.kind==='completed'?credit:0;
      clear();
      return elapsed;
    }
    if(type==='assistant/message'){
      const blocks=data?.message?.content;
      if(!Array.isArray(blocks) || pending || expected) return clear();
      const calls=blocks.filter(b=>b.type==='tool-call');
      if(blocks.some(b=>b.type!=='reasoning' && b.type!=='tool-call' && !(b.type==='text' && !b.text?.trim()))) return clear();
      if(!calls.length) return;
      const call=calls[0];
      if(calls.length!==1 || !call.id || !Number.isSafeInteger(data.turn) || !Number.isSafeInteger(data.step) ||
         (call.name!==wait && !(credit && closing.has(call.name)))) return clear();
      session=new WeakRef(source);
      turn=data.turn;
      expected={id:call.id,name:call.name,step:data.step};
      return;
    }
    if(type==='tool/call' && expected && expected.id===data?.callId &&
       expected.name===data.name && expected.step===data.step){
      const target=privateTarget(data);
      if(!target || (key && target!==key)) return clear();
      key=target;
      pending={...expected,start:now};
      expected=undefined;
      return;
    }
    if(type!=='tool/result' || !pending || data?.error || data?.step!==pending.step ||
       data.message?.toolCallId!==pending.id) return clear();
    const result=resultOf(data.message);
    if(result?.ok!==true || result.paused || result.partial || result.unreadCount!==0 ||
       key!==result.key) return clear();
    if(pending.name===wait){
      if(result.purpose!=='messages' || result.arrived!==false || result.timeout!==true ||
         !Array.isArray(result.newMessages) || result.newMessages.length ||
         !Number.isSafeInteger(result.waitedMs) || result.waitedMs<=0 || now<=pending.start) return clear();
      credit+=Math.min(now-pending.start,result.waitedMs,600000);
    } else if(result.markedCount!==0) return clear();
    pending=undefined;
  }
  return {event,clear,waiting:source=>!!source && source===session?.deref() && pending?.name===wait};
}
