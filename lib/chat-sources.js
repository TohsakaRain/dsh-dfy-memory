// M8.A1 只读分析。来源证据只能来自独立的提交入口，不接受消息自报身份。
const contextKinds = new Set(['runtime-context', 'dfy-memory', 'agent-instructions',
  'skill-catalog', 'time-context', 'model-selection']);
const channels = new Set(['dsh-direct', 'qq-wake', 'background']);
// 分析器、复核器和日志沿用同一发送工具判定；命名空间形式与 qq_draw 同样算发送。
export const isSendTool = name => typeof name === 'string' && /(?:^|__)qq_(?:reply|draw|send_\w+)$/.test(name);
const identified = value => typeof value === 'string' && value.trim().length > 0;

// These are vetoes, never positive proof of origin. UUIDv8 is reserved for Bridge.
export function nativeInput(request,message){
  return identified(request) && !/^[\da-f]{8}-[\da-f]{4}-8[\da-f]{3}-/i.test(request) &&
    !textOf(message).includes('【本次消息快照】');
}

function textOf(message) {
  if (!Array.isArray(message?.content)) return '';
  return message.content.filter(b => b?.type === 'text' && typeof b.text === 'string')
    .map(b => b.text).join('\n');
}

// 每个分析器仅服务一次绑定。调用方负责验证登记方身份和原始绑定，不能向模型暴露登记入口。
export function createChatAnalysis({binding, agent, readOnly = false}) {
  const scope = binding.read();
  const allowed = binding.authorize(agent);
  const session = agent?.session;
  function active() {
    return !readOnly && allowed?.(agent) && agent.session === session && session?.id === scope.chatSessionId &&
      binding.read().grant === scope.grant;
  }
  const origins = new Map();
  function register({requestId, origin, grant, revision, sessionId}) {
    if (!active() || grant !== scope.grant || revision !== scope.revision ||
        sessionId !== scope.chatSessionId || !identified(requestId) || !channels.has(origin)) return false;
    if (origins.has(requestId) && origins.get(requestId) !== origin) {
      origins.set(requestId, 'unknown');
      return false;
    }
    origins.set(requestId, origin);
    return true;
  }
  function inspect() {
    if (!active()) return null;
    const result = analyzeChatEvents(session.snapshotEvents(), scope.boundAt, request=>origins.get(request));
    return active() ? result : null;
  }
  return {register, inspect};
}

// 重放完整的、有序的宿主事件。只有正常结束、输入来源单一的回合能提出答复候选。
export function analyzeChatEvents(events, boundAt, lookup, continuation, fallback) {
  const candidates = [];
  const counts = {};
  const count = key => { counts[key] = (counts[key] || 0) + 1; };
  const requests = continuation?.requests ?? new Set();
  const messages = continuation?.messages ?? new Set();
  let turn=continuation?.turn;
  let previous;
  function candidate(event, message, who) {
    const text = textOf(message);
    // Refer to the original content position. Never copy paths or image bytes.
    const images=[];
    if(Array.isArray(message?.content))message.content.forEach((b,i)=>{
      if(b?.type==='image' && identified(b.data))images.push(i);
    });
    if (!identified(message?.id) || messages.has(message.id) || (!text.trim() && !images.length)) {
      count('missingOrRepeated');
      return null;
    }
    messages.add(message.id);
    return {key:'dsh:' + message.id, seq:event.seq, ts:event.time, turn:turn.id, who, text,images};
  }
  for (const event of events) {
    if (!event || typeof event.type !== 'string') return null;
    const {seq, time, type, data, surfaceOp} = event;
    if (!Number.isSafeInteger(seq) || seq < 0 || !Number.isSafeInteger(time) ||
        (previous !== undefined && seq !== previous + 1)) return null;
    previous = seq;
    if (time < boundAt) { turn = undefined; continue; }
    if (type === 'turn/start') {
      // In incremental mode the database handles cross-turn identity checks.
      if(continuation){requests.clear();messages.clear();}
      turn = Number.isSafeInteger(data?.turn) ?
        {id:data.turn, start:seq, time, step:0, open:false, direct:0, blocked:false, calls:new Set()} : undefined;
      continue;
    }
    if (!turn) continue;
    if (type === 'step/start') {
      if (turn.open || data?.turn !== turn.id || data.step !== turn.step + 1) return null;
      turn.open = true;
      turn.step = data.step;
      turn.answer = undefined;
    } else if (type === 'step/end') {
      if (!turn.open || data?.turn !== turn.id || data.step !== turn.step) return null;
      turn.open = false;
    } else if (type === 'user/message') {
      if (contextKinds.has(data?.source?.kind)) continue;
      const request = data?.source?.rpcId;
      const submitted=data?.source?.kind === 'user' && surfaceOp === 'append' && turn.open && identified(request);
      const origin = submitted ? lookup(request,seq,turn.start,turn.id) ?? 'unknown' : 'unknown';
      count(origin);
      // Hold a native input in memory until the entire turn proves unambiguous.
      // Nothing from a mixed, interrupted or QQ send turn is promoted.
      const provisional=fallback && submitted && origin==='unknown' && !turn.blocked && !turn.direct &&
        nativeInput(request,data) && fallback.eligible(request,seq);
      if ((!provisional && origin !== 'dsh-direct') || requests.has(request) || turn.answer) {
        turn.blocked = true;
        continue;
      }
      requests.add(request);
      const row=candidate(event,data,'me');
      if(!row){turn.blocked=true;continue;}
      if(provisional) turn.provisional={request,row};
      else candidates.push(row);
      turn.direct++;
    } else if (type === 'assistant/message') {
      const message = data?.message;
      turn.answer = undefined;
      if (!data || data.interrupted || surfaceOp !== 'append' || !turn.open || data.turn !== turn.id ||
          data.step !== turn.step || message?.source?.kind !== 'model' || !Array.isArray(message.content)) {
        count('invalidAnswer');
        continue;
      }
      const tools = message.content.filter(b => b?.type === 'tool-call');
      if (tools.some(b => isSendTool(b.name))) turn.blocked = true;
      if (!tools.length && turn.direct) turn.answer = event;
    } else if (type === 'tool/call' && isSendTool(data?.name)) {
      turn.blocked = true;
      turn.calls.add(data.callId);
      count('sendAttempt');
    } else if (type === 'tool/result') {
      const message = data?.message;
      const id = message?.toolCallId ?? message?.source?.callId ?? data?.callId;
      if (turn.calls.delete(id)) {
        // 工具报错仍可能部分发送成功。工具成功也不是逐条平台回执。
        count(message?.isError || data.error || data.ok === false ? 'sendToolError' : 'sendToolReturned');
      }
    } else if (type === 'turn/end') {
      if (turn.answer && !turn.blocked && turn.direct === 1 && !turn.open &&
          data?.turn === turn.id && data.reason?.kind === 'completed') {
        const answer=candidate(turn.answer,turn.answer.data.message,'her');
        if(answer && !turn.provisional) candidates.push(answer);
        else if(answer && fallback){
          const {request,row}=turn.provisional;
          if(fallback.confirm(request,row.seq)) candidates.push(row,answer);
        }
      } else if (turn.direct) count('unresolvedReply');
      turn = undefined;
    }
  }
  if (turn) count('openTurn');
  if(continuation)Object.assign(continuation,{turn,requests,messages});
  return {candidates, counts};
}
