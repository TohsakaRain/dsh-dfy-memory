import { weeklyLabel } from './commitments.js';
import { RELATION_EVENTS, formatAffinityNote, needsAffinityNote } from './emotion.js';
import { TYPES } from './feelings.js';

export function registerEmotionTools(tool, f, trace) {
  tool({
    name: 'dfy_mood',
    description: '空参数查心情。写入时给 score 或 tone，并用 cause 说明具体原因。每天最多三次。'
      + (f.emotion?.multi?'也可只记 feelings 或 energy，保留原评分。缓解感受单独传 resolveEventId。':'')
      + '只有真实相处事件明确影响信任或边界时才附 interaction。普通聊天、玩笑、推测、个人情绪和精力变化都省略。分数由系统决定，同一件事只记录一次。',
    parameters: {
      interaction:{type:'object',additionalProperties:false,required:['who','type'],
        description:'可选，与心情或感受一起记录。须有具体 cause。先用 dfy_affinity 核对对象。',
        properties:{
          who:{type:'string',description:'已有关系记录的准确标识，只填实际当事人'},
          type:{type:'string',enum:Object.keys(RELATION_EVENTS),description:'依次为兑现承诺、尊重边界、修复信任、明确失信、侵犯边界。按实际发生的行为选择。'},
        }},
      score: { type: 'number', description: '此刻心情 1~10，省略时可只填描述' },
      tone: { type: 'string', description: '一句描述，像「有点发沉，但不难受」' },
      ...(f.emotion?.multi?{
        feelings:{type:'array',minItems:1,maxItems:3,description:'可同时记录 1–3 种感受，各自随时间淡去',items:{
          type:'object',properties:{type:{type:'string',enum:Object.keys(TYPES)},weight:{type:'number',minimum:0,maximum:1}},
          required:['type','weight'],additionalProperties:false}},
        energy:{type:'number',minimum:0,maximum:1,description:'精力 0–1，与心情好坏分开'},
        resolveEventId:{type:'string',description:'单独传入已缓解的事件 ID，不占记录次数'},
      }:{}),
      state: { type: 'string', description: 'tone 的旧写法（一句话的心情），二选一' },
      cause: { type: 'string', description: '因为什么（具体的事，别写「心情复杂」）' },
      intensity: { type: 'number', description: '这件事有多重 0.5~5，默认 3；>=4 会推动底色 ±0.5' },
      decayHours: { type: 'number', description: '多久散掉（好事默认 36h、坏事 96h、中性 12h；一般不填）' },
      kind: { type: 'string', description: '可选：good / bad / neutral；不填按分数和底色的差自动判断' },
    },
    async execute(args = {}) {
      if (args.resolveEventId!==undefined) {
        if(Object.keys(args).length!==1) return '缓解事件请单独传 resolveEventId';
        return f.emotion.resolve(args.resolveEventId)?'这件事已经缓解，保留历史。':'没有找到这个情绪事件。';
      }
      const hasValue = args.score !== undefined || args.tone !== undefined || args.state !== undefined
        || (f.emotion.multi && (args.energy!==undefined || args.feelings!==undefined));
      if (args.interaction!==undefined && args.score===undefined && !args.tone && !args.state &&
          !(f.emotion.multi && args.feelings?.length)) return {ok:false,message:'相处事件需与心情或感受一起记录，精力变化不参与。'};
      if (!hasValue) {
        const m = f.emotion.current();
        const today = f.emotion.changesToday();
        if(f.emotion.multi){
          const s=f.emotion.snapshot();
          const rows=s.feelings.map(x=>x.name+' '+x.weight+' '+x.cause+'（'+x.eventId+'）');
          return [m?'上次自评分 '+m.score+'/10 '+m.tone:'目前没有新的评分','精力 '+s.energy+'，今天记录 '+today+' 次',...rows].join('\n');
        }
        if (!m) return '现在没什么特别的心情，挺平的。（今天还没记过）';
        const head = m.faded
          ? `之前那股「${m.tone}」已经散了（${m.hours} 小时前开始的）。`
          : `现在是「${m.tone}」${m.cause ? `，因为${m.cause}` : ''}（${m.hours} 小时前开始，大概 ${m.effective}/10）。`;
        const base = `底色 ${m.baseline}/10${m.residue < 0 ? `，底下还压着 ${m.residue}` : ''}；今天记过 ${today} 次。`;
        return head + base;
      }
      const r = f.emotion.setMood({
        feelings:args.feelings,energy:args.energy,interaction:args.interaction,
        score: args.score, tone: args.tone, state: args.state,
        cause: args.cause, intensity: args.intensity,
        decayHours: args.decayHours, kind: args.kind,
      });
      if (r?.rejected === 'freq') {
        trace?.('mood',{result:'skipped',reason:'daily-limit',count:r.changes});
        const cur = r.mood;
        return `今天已经记过 ${r.changes} 次了（上限 3 次）——改多了这数就不值钱了。`
          + (cur ? `\n现在的记录：「${cur.tone}」${cur.cause ? `（因为${cur.cause}）` : ''}，大概 ${cur.effective}/10。` : '')
          + '\n如果确实翻篇了，可以用 dfy_mood(score=…, tone=…) 明天再记，不能覆盖已有记录。';
      }
      trace?.('mood',{count:r.changes,score:r.feelingOnly?undefined:r.mood?.score,
        energyPct:Number.isFinite(args.energy)?Math.round(args.energy*100):undefined});
      const relation = r.affinityMoves?.length ? '相处事件已影响关系判断。若有稳定认识，可用 dfy_affinity 更新一次备注。'
        : args.interaction ? '相处事件已记录，关系分数未变。' : '';
      if(r.feelingOnly) {
        const s=f.emotion.snapshot();
        return ['已补记感受或精力，今天第 '+r.changes+' 次。精力 '+s.energy,
          args.feelings?.length?'事件 '+r.eventId:'',s.hint,relation].filter(Boolean).join('\n');
      }
      const m = r.mood;
      const kindText = m.kind === 'good' ? '好事' : (m.kind === 'bad' ? '坏事' : '中性');
      const lines = [
        `记下了：${m.tone || '(没写描述)'}${m.cause ? `（因为${m.cause}）` : ''}`,
        `  分数 ${m.score}/10 · 底色 ${m.baseline}/10${m.residue < 0 ? ` · 渣 ${m.residue}` : ''} · ${kindText}，约 ${m.decayHours} 小时后淡`,
        `  今天第 ${r.changes} 次`,
        ...(r.eventId?['事件 '+r.eventId,f.emotion.snapshot().hint]:[]),
      ];
      if (relation) lines.push(relation);
      return lines.join('\n');
    },
  });

  tool({
    name: 'dfy_mood_trend',
    description: '这几天的走势（默认 7 天）：按天平均手动记录的心情分，单独补记感受或精力不算评分。被问「这周心情怎么样」时用——用真实记录回答，别凭印象编。',
    parameters: {
      days: { type: 'number', description: '看几天，默认 7，最多 30' },
    },
    async execute(args = {}) {
      const days = Math.min(30, Math.max(2, Number(args.days) || 7));
      const tr = f.emotion.trend({ days });
      if (!tr.points.length) return `最近 ${days} 天没有记过心情。`;
      const table = tr.points.map((p) => `  ${p.day.slice(5)}  ${p.avg}/10${p.n > 1 ? `（${p.n} 次）` : ''}`).join('\n');
      return `最近 ${days} 天：\n${table}\n\n${tr.text}`;
    },
  });

  // ── 心情按事查（2026-11-15）──────────────────────────────────────────────
  // 她的原话：「我当时为什么沉，往往就是我该记住的那件事。数散了没关系，原因不该散。」
  tool({
    name: 'dfy_mood_search',
    description: '按关键词或时间查你记过的心情：日期、分数、当时那句话、因为什么。\n'
      + '回答「这几天哪几天掉下去过、为什么」就用它——数散了没关系，原因不该散。\n'
      + '不传 query 就按时间列最近几条；传了就搜「因为什么」和那句描述（OR）。',
    parameters: {
      query: { type: 'string', description: '可选：关键词（多个用空格分隔），搜「因为什么」和描述' },
      days: { type: 'number', description: '可选：只看最近 N 天，默认 30（最大 365）' },
      limit: { type: 'number', description: '可选：最多几条，默认 8（最大 30）' },
      lowOnly: { type: 'boolean', description: '可选：只看「掉下去」的那几条（比底色低 0.3 以上）' },
    },
    async execute(args = {}) {
      const doc = f.emotion.load();
      const hist = Array.isArray(doc.history) ? doc.history.slice() : [];
      if (!hist.length) return '还没记过心情。';
      const days = Math.min(365, Math.max(1, Number(args.days) || 30));
      const from = Date.now() - days * 86400000;
      const maxN = Math.min(30, Math.max(1, Number(args.limit) || 8));
      const q = String(args.query ?? '').trim();
      const terms = q ? q.split(/[\s,，、;；]+/).map((t) => t.trim()).filter(Boolean) : [];

      let rows = hist.filter((h) => Number(h.t) >= from).slice().reverse();  // 新的在前
      if (terms.length) {
        rows = rows.filter((h) => {
          const hay = `${h.cause ?? ''} ${h.tone ?? ''}`.toLowerCase();
          return terms.some((t) => hay.includes(t.toLowerCase()));
        });
      }
      if (args.lowOnly) {
        rows = rows.filter((h) => Number(h.score) < Number(h.baseline ?? h.score) - 0.3);
      }
      const fmtDay = (t) => {
        const d = new Date(Number(t));
        const p = (n) => String(n).padStart(2, '0');
        return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
      };
      const what = q ? `提到「${q}」的` : (args.lowOnly ? '「掉下去」的' : '');
      if (!rows.length) {
        return `最近 ${days} 天没有${what}心情记录。\n（记录只存了「因为什么」和一句描述，不是原话全文。）`;
      }
      const shown = rows.slice(0, maxN);
      const lines = shown.map((h) => {
        if (h.source==='feeling') return fmtDay(h.t)+'  感受或精力（未评分）'+(h.cause?'  '+h.cause:'');
        const base = Number(h.baseline);
        const dev = Number.isFinite(base) ? Number(h.score) - base : 0;
        const arrow = dev >= 0.5 ? '↑' : (dev <= -0.5 ? '↓' : '·');
        const baseTxt = Number.isFinite(base) ? `（底色 ${base}）` : '';
        return `${fmtDay(h.t)}  ${arrow} ${h.score}/10${baseTxt}  「${h.tone || '说不上来'}」${h.cause ? `\n    因为：${h.cause}` : ''}`;
      });
      const tail = rows.length > shown.length ? `\n\n（还有 ${rows.length - shown.length} 条没列；调 limit 或缩小 days）` : '';
      const hint = q ? '\n\n（这里只有「因为什么」和一句描述；要那天的原话，用 dfy_context_search 的 raw 模式定位，再用 dfy_context_raw 核实。）' : '';
      return `最近 ${days} 天里${what} ${rows.length} 条：\n\n${lines.join('\n')}${tail}${hint}`;
    },
  });

  tool({
    name: 'dfy_affinity',
    description: '查询好感度。分数由系统维护，变化后可选填一次关系备注。依据真实相处，用一句话写你对这个人长期的信任、亲近感或边界。不复述单次事件，不猜测调分原因。没有稳定判断就留空。',
    parameters: {
      who: { type: 'string', description: '谁（QQ 号或昵称）；不填使用配置的管理员' },
      note: { type: 'string', description: '写一句脱离日期也能读懂的关系描述，例如「我愿意把没写完的作品给他看，听他提意见」。不写日期或「昨天、昨晚、今天、最近」等相对时间。最多 120 字，省略时查询。' },
    },
    async execute(args) {
      const who = String(args.who ?? '').trim() || f.emotion.owner();
      if(!who) return '未配置管理员，请明确填写 who。';
      if (Object.hasOwn(args,'score')) return {ok:false,message:'只能更新备注，不能修改好感度分数。'};
      const a = f.emotion.getAffinity(who);
      if (!a) return '对「'+who+'」还没记过分量。';
      if (!String(args.note ?? '').trim()) return who+'：'+a.score+' / 10 —— '+(formatAffinityNote(a) || '(没写备注)');
      if (!needsAffinityNote(a)) return '分数没有变化，保留现有备注。';
      const r = f.emotion.setAffinity({ who, note: args.note });
      trace?.('affinity',{score:r.score});
      return `记下了：${r.who} ${r.score} / 10${r.note ? ' —— ' + r.note : ''}`;
    },
  });

  // ── 承诺（3）─────────────────────────────────────────────────
  tool({
    name: 'dfy_promise',
    description: '记录明确答应的事或给自己的阶段计划。一次性待办选 once，每天推进的计划选 daily，每周指定日执行选 weekly，按场合长期遵守的约定选 standing。临时计划记在这里。讨论中的提议、一次感想和未分配的事项不自动算承诺。用 id 修改或完成已有事项，提醒过不代表已经完成。睡前约定按具体约定核对，白天写过日记也可能还需补记。只有需要到点唤醒时才设 dueInMinutes，唤醒依赖在线桥接。',
    parameters: {
      action: {type:'string', enum:['add','edit','today','finish'], description:'默认 add。edit 改计划或提醒，today 标记每日或每周计划本次完成（含补做），finish 结束整件事。'},
      id: {type:'string', description:'除新增外必填，见 dfy_promises'},
      text: {type:'string', description:'新增或修改一句具体约定，如每天写一篇小说。'},
      kind: {type:'string', enum:['once','daily','weekly','standing'], description:'一次性、每日、每周计划或长期约定。新增默认 once。'},
      weekdays: {type:'array', items:{type:'integer',minimum:1,maximum:7}, minItems:1, description:'仅 weekly，周一到周日为 1 到 7，默认 [7]。如 [1,5] 表示每周一、五各一次。改星期会重新排期。'},
      total: {type:'integer', minimum:1, description:'每日或每周计划的目标次数，完成后自动结束。不确定时省略，以后用 finish 结束。'},
      trigger: {type:'string', description:'长期约定的可选触发词，如晚安。仅用于关键词模式。'},
      dueInMinutes: {type:'number', minimum:0, description:'一次性闹钟，多少分钟后提醒。0 取消闹钟，编辑时省略保留原值。'},
    },
    async execute(args) {
      const action = args.action ?? 'add';
      if (action === 'add' && args.id) return {ok:false,message:'修改已有承诺请指定 action。'};
      const item = action === 'add' ? f.promises.add(args).item : f.promises.update(args);
      if (!item) return {ok:false,message:'找不到该活跃承诺，请用 dfy_promises 核对。'};
      return describePromise(item);
    },
  });

  tool({
    name: 'dfy_promises',
    readonly: true,
    description: '查询当前承诺、每日或每周进度和提醒时间。可单独查询已完成或已取消的历史。',
    parameters: {history:{type:'boolean',description:'true 仅查看结束记录，默认仅查看活跃承诺。'}},
    async execute(args) {
      const items = f.promises.list({history:args.history === true});
      return items.map(describePromise).join('\n') || '没有符合条件的承诺。';
    },
  });

  tool({
    name: 'dfy_promise_drop',
    description: '取消一条承诺，保留历史并停止提醒。正常兑现请用 dfy_promise 的 finish，每日或每周计划做完本次用 today。',
    parameters: { id: { type: 'string', description: '承诺 ID（dfy_promises 里能看到）' } },
    async execute(args) {
      const r = f.promises.drop(args.id);
      return r ? '已取消：'+r.id : '找不到该活跃承诺。';
    },
  });
}

function describePromise(item) {
  const parts = [item.id, item.text];
  if (item.kind === 'daily') {
    parts.push('每日计划，已完成 '+(item.completed || 0)+' 天'+(item.total ? '，目标 '+item.total+' 天' : ''));
    if (item.doneDay) parts.push('上次完成 '+item.doneDay);
  } else if (item.kind === 'weekly') {
    parts.push('每周计划，'+weeklyLabel(item, Date.now()));
    if (item.doneDay) parts.push('上次完成 '+item.doneDay);
  } else if (item.kind === 'standing') {
    parts.push('长期约定'+(item.trigger ? '，触发词 '+item.trigger : ''));
  } else parts.push(item.kind === 'once' ? '一次性' : '旧约定，类型未指定');
  if (item.status) parts.push(item.status === 'completed' ? '已完成' : '已取消');
  else if (item.dueAt) parts.push((item.notifiedAt ? '已提醒 ' : '提醒 ')+new Date(item.dueAt).toLocaleString('zh-CN',{hour12:false}));
  return parts.join(' · ');
}
