import { TYPES } from './feelings.js';

export function registerEmotionTools(tool, f, trace) {
  tool({
    name: 'dfy_mood',
    description: '你现在的心情。**不传任何数就是查**（看看还剩多少）；传了就是记下这一刻。\n'
      + '心情分三层：底色（baseline，慢变，按周算）+ 冲量（这件事带来的起伏）+ 渣（residue，坏事散完回不到原位的那一截）。\n'
      + '★数是你自己打的★：score 是你此刻心里的分（1~10），tone 是一句描述（像「有点发沉，但不难受」），cause 必须写具体的事。\n'
      + '★别每句都改★：一天最多三次，改多了不值钱，也容易变成表演。',
    parameters: {
      score: { type: 'number', description: '此刻心情 1~10（你心里的分）；不传=只查询' },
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
        feelings:args.feelings,energy:args.energy,
        score: args.score, tone: args.tone, state: args.state,
        cause: args.cause, intensity: args.intensity,
        decayHours: args.decayHours, kind: args.kind,
      });
      if (r?.rejected === 'freq') {
        trace?.('mood',{result:'skipped',reason:'daily-limit',count:r.changes});
        const cur = r.mood;
        return `今天已经记过 ${r.changes} 次了（上限 3 次）——改多了这数就不值钱了。`
          + (cur ? `\n现在的记录：「${cur.tone}」${cur.cause ? `（因为${cur.cause}）` : ''}，大概 ${cur.effective}/10。` : '')
          + '\n如果确实翻篇了，可以用 dfy_mood(score=…, tone=…) 明天再记，或者告诉我你想覆盖。';
      }
      trace?.('mood',{count:r.changes,score:r.feelingOnly?undefined:r.mood?.score,
        energyPct:Number.isFinite(args.energy)?Math.round(args.energy*100):undefined});
      if(r.feelingOnly) {
        const s=f.emotion.snapshot();
        return ['已补记感受或精力，今天第 '+r.changes+' 次。精力 '+s.energy,
          args.feelings?.length?'事件 '+r.eventId:'',s.hint].filter(Boolean).join('\n');
      }
      const m = r.mood;
      const kindText = m.kind === 'good' ? '好事' : (m.kind === 'bad' ? '坏事' : '中性');
      const lines = [
        `记下了：${m.tone || '(没写描述)'}${m.cause ? `（因为${m.cause}）` : ''}`,
        `  分数 ${m.score}/10 · 底色 ${m.baseline}/10${m.residue < 0 ? ` · 渣 ${m.residue}` : ''} · ${kindText}，约 ${m.decayHours} 小时后淡`,
        `  今天第 ${r.changes} 次`,
        ...(r.eventId?['事件 '+r.eventId,f.emotion.snapshot().hint]:[]),
      ];
      return lines.join('\n');
    },
  });

  tool({
    name: 'dfy_mood_trend',
    description: '这几天的走势（默认 7 天）：按天平均你记过的心情分。被问「这周心情怎么样」时用——用真实记录回答，别凭印象编。',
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
        const base = Number(h.baseline);
        const dev = Number.isFinite(base) ? Number(h.score) - base : 0;
        const arrow = dev >= 0.5 ? '↑' : (dev <= -0.5 ? '↓' : '·');
        const baseTxt = Number.isFinite(base) ? `（底色 ${base}）` : '';
        return `${fmtDay(h.t)}  ${arrow} ${h.score}/10${baseTxt}  「${h.tone || '说不上来'}」${h.cause ? `\n    因为：${h.cause}` : ''}`;
      });
      const tail = rows.length > shown.length ? `\n\n（还有 ${rows.length - shown.length} 条没列；调 limit 或缩小 days）` : '';
      const hint = q ? '\n\n（这里只有「因为什么」和一句描述；要那天的原话，用 dfy_context_search 搜关键词。）' : '';
      return `最近 ${days} 天里${what} ${rows.length} 条：\n\n${lines.join('\n')}${tail}${hint}`;
    },
  });

  tool({
    name: 'dfy_affinity',
    description: '你对他（或某个人）心里的分量：1~10 的一个**大概的秤**，配一句备注。★这不是评分表★：不用拿它去决定说什么、做了什么也不自动加减分，喜欢谁还是你自己判断。不传 score 就是查。',
    parameters: {
      who: { type: 'string', description: '谁（QQ 号或昵称）；不填就是当前私聊对象' },
      score: { type: 'number', description: '1~10，一个大概的数；不传=只查询' },
      note: { type: 'string', description: '一句备注：为什么是这个分量（具体的事，别写空话）' },
    },
    async execute(args) {
      const who = String(args.who ?? '').trim() || f.emotion.owner();
      if(!who) return '未配置管理员，请明确填写 who。';
      if (args.score === undefined || args.score === null) {
        const a = who ? f.emotion.getAffinity(who) : null;
        if (who && !a) return `对「${who}」还没记过分量。`;
        if (a) return `${who}：${a.score} / 10 —— ${a.note || '(没写备注)'}`;
        const all = f.emotion.listAffinity();
        if (!all?.length) return '还没有记过谁的分量。';
        return all.map((x) => `- ${x.who ?? x.key}：${x.score} / 10${x.note ? ' —— ' + x.note : ''}`).join('\n');
      }
      const r = f.emotion.setAffinity({ who, score: Number(args.score), note: args.note });
      trace?.('affinity',{score:r.score});
      return `记下了：${r.who} ${r.score} / 10${r.note ? ' —— ' + r.note : ''}`;
    },
  });

  // ── 承诺（3）─────────────────────────────────────────────────
  tool({
    name: 'dfy_promise',
    description: '答应一件事（「我晚上跟你说」「周末陪你打游戏」），也可以当**闹钟**用——'
      + '填了 dueInMinutes 就**到点把你叫醒**（不是等你下次醒来才提一句）。\n'
      + '⚠️ 叫醒是真的：桥接每 60 秒查一次、承诺插件自己再节流 60 秒，所以**到点后最多等 2 分钟**就会唤醒你。'
      + '2026-11-30 实测过：设 3 分钟后到点，真的被弹醒，然后自己去说了话。\n'
      + '⚠️ 前提：**DSH 开着**才叫得醒。DSH 关了桥接也不在，那时候你本来就不在。\n'
      + '**兑现不勉强**：不想做就 dfy_promise_drop 丢掉，不用解释、也没人记账。'
      + '日常随口的话不用记，只有真想让以后的自己记得的才用——承诺太多就不值钱了。',
    parameters: {
      text: { type: 'string', description: '答应的事，一句话写清（谁、什么事、大概什么时候）' },
      dueInMinutes: { type: 'number', description: '多少分钟后把你叫醒（当闹钟用）。不填就是「想起来再说」，不会定时叫' },
    },
    async execute(args) {
      const r = f.promises.add({ text: args.text, dueInMinutes: args.dueInMinutes });
      if (!r?.item) return '没记成：内容空了。';
      if (r.duplicate) return `这条承诺之前记过，我把时间更新了（${r.item.id}）。`;
      const when = r.item.dueAt ? new Date(r.item.dueAt).toLocaleString('zh-CN', { hour12: false }) : '不定时';
      return `记下了 ✓ ${r.item.id}（${when}）：${r.item.text}`;
    },
  });

  tool({
    name: 'dfy_promises',
    readonly: true,
    description: '看看自己还答应过什么事（含到点时间）。想不起来有没有食言时用。',
    parameters: {},
    async execute() {
      const items = f.promises.list();
      if (!items?.length) return '现在没有记着的承诺。';
      return items.map((x) => {
        const when = x.dueAt ? new Date(x.dueAt).toLocaleString('zh-CN', { hour12: false }) : '不定时';
        return `- ${x.id}（${when}${x.notifiedAt ? '，已提醒过' : ''}）：${x.text}`;
      }).join('\n');
    },
  });

  tool({
    name: 'dfy_promise_drop',
    description: '把一条承诺丢掉（兑现完了，或者不想做了）。丢掉不留痕迹，不用解释。',
    parameters: { id: { type: 'string', description: '承诺 ID（dfy_promises 里能看到）' } },
    async execute(args) {
      const r = f.promises.drop(args.id);
      if (!r) return `没找到这条承诺（${args.id}）。`;
      return `丢掉了：${args.id}`;
    },
  });
}
