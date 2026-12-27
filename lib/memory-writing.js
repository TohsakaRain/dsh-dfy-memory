import {createHash, randomUUID} from 'node:crypto';
import {DEFAULT_TUNING, loadStore} from './memory-store.js';

export const writingFields = {
  text: {type:'string', description:'用自己的口吻写一个独立主题，通常 20～80 字。事实直接写，成长写清变化，珍贵经历可留画面和感情。日期有依据才写，避免相对时间。最多 '+DEFAULT_TUNING.maxTextChars+' 字符。'},
  retryToken: {type:'string', description:'仅坚持保留暂缓的原稿时，连同原参数和 keepReason 传回本次凭据。改写后省略这两项。'},
  keepReason: {type:'string', description:'仅坚持保留原稿时，简述这段经历为何值得长期留下。不写入记忆。'},
};

function pairs(s) {
  const chars = [...s.toLowerCase().replace(/[\p{P}\p{Z}\s]/gu,'')];
  return new Set(chars.slice(1).map((c,i)=>chars[i]+c));
}

function similar(text, entries) {
  const a = pairs(text);
  if (a.size < 10) return;
  for (const entry of entries) {
    const b = pairs(entry.text);
    if (2*Math.min(a.size,b.size) < .78*(a.size+b.size)) continue;
    let common = 0;
    for (const pair of a) if (b.has(pair)) common++;
    if (2*common >= .78*(a.size+b.size)) return entry.id;
  }
}

// 信号只看正文。长度、共同称呼或单个连接词都不足以退回。
export function inspectWriting(text, entries = []) {
  const body = text.replace(/「[^」]*」|“[^”]*”|『[^』]*』|"[^"]*"/gu,'');
  const sequence = (body.match(/然后|接着|随后|后来|最后|紧接着|再后来/g) || []).length;
  const times = (body.match(/早上|上午|中午|下午|傍晚|晚上|凌晨|\d{1,2}[:：点]\d{0,2}/g) || []).length;
  const clauses = body.split(/[，。！？；\n]/).filter(s=>s.trim()).length;
  const personal = /第一次|我才明白|我意识到|我发现|我学会|让我懂得|对我来说|我一直记得|我舍不得|我很珍惜|从那以后|原来我/.test(body);
  const task = /^(?:待办[：:]|提醒我|我答应(?:了|他|老大)?(?:明天|后天|今晚|下周|明早|明晚)|(?:我(?:计划|打算|准备)?)?(?:明天|后天|今晚|下周|明早|明晚)我?(?:要|得|去|记得|把|继续|完成))/.test(body);
  if (task && clauses <= 2 && !personal && !/曾经|已经|那时|当时|通常|总是|并非|取消|不再|习惯|原本|后来/.test(body)) {
    return {hold:'像一项待办。明确答应的事用 dfy_promise，若有长期意义只写值得留下的部分。'};
  }
  if (!personal && clauses >= 4 && (sequence >= 3 || times >= 3 || (sequence >= 2 && times >= 2))) {
    return {hold:'正文主要在逐步复述经过。经过留给聊天摘要，感受写日记。挑出一个值得长期留下的主题，独立事件可分开写。'};
  }
  const tips = [];
  if (/(?:另外|还有一件事|顺便一提|除此之外)/.test(body) && clauses>=3) tips.push('如果有互不相关的主题，可以分开记。');
  const match = similar(text, entries);
  if (match) tips.push('与 '+match+' 文字接近，可核对是否属于同一事实。未自动合并。');
  if (/今天|昨天|明天|前天|后天|昨晚|今晚|明晚/.test(body)) tips.push('相对时间日后可能含混，有依据时补事件日期或 refs。');
  if (text.length > 80 && !personal) tips.push('正文较长，普通事实可以精简，重要经历可保留。');
  return {tips:tips.slice(0,2)};
}

// 每次工具挂载独立持有。只留摘要、期限与调用方，不保存草稿和理由。
export function createWritingCheck(f) {
  const pending = new Map();
  return function check(action, args, agent) {
    const {retryToken,keepReason,...payload} = args;
    const retry = retryToken !== undefined || keepReason !== undefined;
    const reject = message=>({error:{ok:false,message:'未保存。'+message}});
    if (action==='update' && args.text===undefined && !retry) return {};
    const text = typeof args.text==='string' ? args.text.trim() : '';
    if (!text) return reject('记忆正文不能为空。');
    if (text.length > DEFAULT_TUNING.maxTextChars) return reject('超过 '+DEFAULT_TUNING.maxTextChars+' 字符，请精简或拆分，未截断写入。');
    const {entries} = loadStore(f.paths.memoryDir);
    const target = action==='update' ? entries.find(e=>e.id===args.id) : undefined;
    if (action==='update' && !target) return reject('没找到这条记忆，请重新查询。');
    const now = Date.now();
    for (const [key,p] of pending) if (p.expiry<=now) pending.delete(key);
    const duplicate = entries.find(e=>e.text.trim()===text);
    const version = createHash('sha256').update(JSON.stringify([
      action,Object.keys(payload).sort().map(k=>[k,payload[k]]),target,duplicate,
    ])).digest('hex');
    if (retry) {
      const p = pending.get(retryToken);
      if (!p || p.version!==version || p.agent!==agent) return reject('凭据失效或原稿、目标已变化。请核对后去掉重试参数重新提交。');
      if (typeof keepReason!=='string' || !keepReason.trim()) return reject('请简述值得保留这份原稿的理由。');
      pending.delete(retryToken);
      return {};
    }
    if (action==='save' && duplicate) return {};
    const scope = action==='update' ? args.id : null;
    // 同一写入改稿后，前一次的原稿不能再用旧凭据补写。
    for (const [key,p] of pending) {
      if (p.agent===agent && p.scope===scope) pending.delete(key);
    }
    const result = inspectWriting(text,entries.filter(e=>e!==target));
    if (!result.hold) return {note:result.tips.length ? '\n已保存。'+result.tips.join('') : ''};
    if (pending.size>=16) pending.delete(pending.keys().next().value);
    const token = randomUUID();
    pending.set(token,{version,agent,scope,expiry:now+10*60_000});
    return reject(result.hold+' 可改写后提交或放弃，不要反复提交同稿。若坚持保留，在 10 分钟内用相同参数附 keepReason 和 retryToken="'+token+'" 重试一次。');
  };
}
