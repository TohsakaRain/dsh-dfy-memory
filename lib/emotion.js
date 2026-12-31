// emotion.js —— 心情与好感度（边缘系统 + 依恋）
// ============================================================================
// 2026-11-07 重写（v2）：照「圆子版」设计改成**三层模型**。
//
// 一、心情拆三层（不要只存一个分）
//   基线 baseline  1~10，慢变（按周算）。大事件能推它，±0.5 封顶。
//   冲量 impulse   一件事带来的即时起伏。存的就是 score 与 baseline 的差。
//   渣   residue   -2~0，只减不加。坏事散完不回原位，底下差 0.3~1；好事能倒扣渣。
//
//   当下分 = clamp(baseline + (score - baseline) * 衰减 + residue, 1, 10)
//   渣被抵消掉之后，剩下来的不是疼，是记事——那归记忆系统，不占心情的位置。
//
// 二、数由她定
//   所有数（score / intensity / tone）都是她自己打的；DSH 只负责记录、衰减、
//   在下一次唤醒时摆到她眼前。**绝不由规则推断出情绪，再据此生成话术。**
//
// 三、衰减
//   好事 tau 24~48h，回到 baseline，不留渣；
//   坏事 tau 72~120h，回不到原位，留 residue；
//   中性 tau 12h。
//   一天最多改三次——改得多就不值钱，也容易变成表演。
//
// 四、好感度（affinity）是另一条线，不和底色合并
//   **单向耦合**：他做的事 → 改好感度 → 好感度顺带抬一点点底色（baseline）。
//   反过来不行：心情差，不会觉得他这个人差。
import fs from 'node:fs';
import path from 'node:path';
import {recordFeelings,feelingSnapshot,TYPES} from './feelings.js';
import {publishEmotionOverview} from './overview-publish.js';

const DEFAULT_DECAY_HOURS = 6;
const MIN_EFFECTIVE = 0.15;   // 剩余强度低于这个就当散了
const MAX_INTENSITY = 5;
const MAX_CHANGES_PER_DAY = 3;
const SCORE_MIN = 1;
const SCORE_MAX = 10;

// 好事：快散、不留渣；坏事：慢散、留渣
const TAU = { good: 36, bad: 96, neutral: 12 };

function readJson(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '')); } catch { return fallback; }
}

function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
  fs.renameSync(tmp, file);
}

const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
const round1 = (n) => Math.round(n * 10) / 10;
const dayKey = (t) => {
  const d = new Date(t);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/** v1 → v2 迁移：老数据只有一个 mood（= 冲量），补上基线和渣，不丢内容。 */
function migrateV1(doc) {
  const old = doc?.mood;
  const now = Date.now();
  if (!old) return { version: 2, baseline: 6.5, mood: null, history: [], affinity: doc?.affinity ?? {} };
  const intensity = clamp(Number(old.intensity) || 3, 0.5, MAX_INTENSITY);
  const baseline = 6.5;
  const score = round1(clamp(baseline + (intensity - 3) * 0.8, SCORE_MIN, SCORE_MAX));
  const mood = {
    score,
    baseline,
    residue: 0,
    cause: old.cause ?? '',
    intensity,
    decayHours: clamp(Number(old.decayHours) || DEFAULT_DECAY_HOURS, 0.5, 168),
    tone: old.state ?? '',
    since: Number(old.startedAt) || now,
    kind: score >= baseline + 0.5 ? 'good' : (score <= baseline - 0.5 ? 'bad' : 'neutral'),
  };
  return { version: 2, baseline, mood, history: [{ t: mood.since, ...mood }], affinity: doc?.affinity ?? {} };
}

/**
 * 好感度归一化（2026-11-10 加）：补 baseline / linkedAt / linkedDelta。
 *
 * 保留历史基准供对照，分数变化与备注时间分开记录。
 */
function normalizeAffinity(raw) {
  const out = {};
  for (const [k, v] of Object.entries(raw ?? {})) {
    if (!v || typeof v !== 'object') continue;
    const score = clamp(Number(v.score) || 5, SCORE_MIN, SCORE_MAX);
    out[k] = {
      score: round1(score),
      baseline: round1(clamp(Number(v.baseline) || score, SCORE_MIN, SCORE_MAX)),
      note: String(v.note ?? '').slice(0, 120),
      // 2026-11-21：note 的写入时间。note 只在 setAffinity 时改，久了就会变成
      // "27 天前的事还当今天说"——注入时靠它加「N 天前记的」前缀。
      // 旧数据没有 noteAt，用 updatedAt 兜底（那正是上次写 note 的时间）。
      noteAt: Number(v.noteAt) || Number(v.updatedAt) || 0,
      updatedAt: Number(v.updatedAt) || 0,
      linkedAt: Number(v.linkedAt) || 0,
      linkedDelta: Number(v.linkedDelta) || 0,
    };
  }
  return out;
}

export function loadEmotion(file) {
  let doc;
  try {
    doc=JSON.parse(fs.readFileSync(file,'utf8').replace(/^\uFEFF/,''));
    if(!doc || typeof doc!=='object' || Array.isArray(doc) || ![undefined,1,2,3].includes(doc.version))
      throw Error('无法识别心情数据版本');
    if(doc.version===3 && (!Array.isArray(doc.feelings)
      || (doc.energy!=null && (!Number.isFinite(doc.energy.value)||doc.energy.value<0||doc.energy.value>1||!Number.isFinite(doc.energy.since)))
      || doc.feelings.some(f=>!Object.hasOwn(TYPES,f?.type)||typeof f.eventId!=='string'
      || !Number.isFinite(f.weight)||f.weight<0||f.weight>1||!Number.isFinite(f.since)
      || !Number.isFinite(f.halfLifeHours)||!(f.halfLifeHours>0))))
      throw Error('无法识别情绪事件');
  } catch(e){ if(e.code!=='ENOENT') throw e; }
  const affinity = normalizeAffinity(doc?.affinity);
  if (!doc || (doc.version !== 2 && doc.version !== 3)) {
    const m = migrateV1(doc);
    return { ...m, affinity };
  }
  return {
    version: doc.version,
    ...(doc.version===3?{feelings:doc.feelings,energy:doc.energy,revision:doc.revision}:{}),
    baseline: clamp(Number(doc.baseline) || 6.5, SCORE_MIN, SCORE_MAX),
    mood: doc.mood && typeof doc.mood === 'object' ? doc.mood : null,
    history: Array.isArray(doc.history) ? doc.history.slice(-400) : [],
    affinity,
  };
}

export function saveEmotion(file, doc) {
  const previous=loadEmotion(file);
  if (previous.version===3 && doc.version!==3) throw Error('不能覆盖已有多情绪数据');
  if (doc.version===3 && previous.version!==3 && fs.existsSync(file)) {
    fs.copyFileSync(file,file+'.before-v3-'+Date.now(),fs.constants.COPYFILE_EXCL);
  }
  const payload = {
    version: doc.version===3?3:2,
    ...(doc.version===3?{feelings:doc.feelings,energy:doc.energy,revision:(previous.revision??0)+1}:{}),
    updatedAt: Date.now(),
    baseline: clamp(Number(doc.baseline) || 6.5, SCORE_MIN, SCORE_MAX),
    mood: doc.mood ?? null,
    history: Array.isArray(doc.history) ? doc.history.slice(-400) : [],
    affinity: doc.affinity ?? {},
  };
  writeJson(file, payload);
  // 顺手导出一份给人看的（和 memory.md 一样：导出失败不影响主存储）
  try {
    publishEmotionOverview({stateDir:path.dirname(file),doc:payload,
      fallbackRender:()=>renderEmotionMarkdown(payload),
      legacyReplay:bytes=>legacyReplayEmotion(payload,bytes)});
  } catch { /* 导出失败不影响主存储 */ }
}

/**
 * history 里「她自己记的那几条」（今天）。
 *
 * ⚠️ 2026-11-27：原来直接数 history 长度，而「好感度上升顺带抬底色」也会往
 *    history 里塞一条（source='affinity'）。结果是：记 1 次心情 + 2 次好感联动
 *    之后，她第 3 次调 dfy_mood 就被判「今天已经 3 次」拒掉 —— 配额被系统自己吃了；
 *    「今天还没记过心情」的提醒也会因此不出现。自动联动是记账，不是她记的心情，
 *    不该占这个名额、也不该冒充"今天记过"。
 */
const manualEntries = (doc) => (doc?.history ?? []).filter((h) => (h?.source ?? '') !== 'affinity');

/** 今天记过几次心情（只看 history 里她自己记的）。 */
export function todayMoodCount(doc, now = Date.now()) {
  const k = dayKey(now);
  return manualEntries(doc).filter((h) => dayKey(Number(h.t) || 0) === k).length;
}

/** 提醒节流：4 小时内只提醒一次（写一个小 sidecar，失败也不影响注入）。 */
const NUDGE_GAP_MS = 4 * 3600 * 1000;
function nudgeAllowed(file, now) {
  const f = path.join(path.dirname(file), 'mood-nudge.json');
  try {
    const j = JSON.parse(fs.readFileSync(f, 'utf8'));
    if (j && Number(j.last) && now - Number(j.last) < NUDGE_GAP_MS) return false;
  } catch { /* 没有就算没提醒过 */ }
  try { fs.writeFileSync(f, JSON.stringify({ last: now }), 'utf8'); } catch { /* 写不了也照样提醒 */ }
  return true;
}

/** 今天改过几次（频率上限用）。 */
const fmtTime = (t) => {
  const d = new Date(Number(t) || 0);
  if (Number.isNaN(d.getTime())) return '-';
  const p = (n) => String(n).padStart(2, '0');
  return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
};

/**
 * 给人看的 markdown（state/emotion.md）。
 * 和 memory.md 同一个思路：可以直接打开看，但**不要手改**——改那边不生效，下次写入会被覆盖。
 */
export function renderEmotionMarkdown(doc, { now = Date.now() } = {}) {
  const out = [];
  out.push('# 大肥鱼的心情 · 好感度', '');
  out.push('- 内容更新于（本地时间）：' + fmtTime(now), '');

  const m = currentMood(doc, now);
  out.push('## 此刻', '');
  if (doc.version===3) {
    const s=feelingSnapshot(doc,now);
    out.push('- 精力 '+(doc.energy===null||doc.energy===undefined?'未记录':Math.round(s.energy*100)+'%'),s.hint,'');
  }
  if (m) {
    const ageH = m.hours >= 1 ? Math.round(m.hours) + ' 小时' : Math.max(1, Math.round(m.hours * 60)) + ' 分钟';
    const state = m.faded ? '已散' : (m.kind === 'good' ? '好' : (m.kind === 'bad' ? '坏' : '平'));
    out.push('- **心情**：' + (m.tone || '(没写描述)') + ' —— ' + m.effective + ' / 10（' + state + '）');
    if (m.faded) out.push('  > 这股已经散完了，留下的是底色和渣。');
    out.push('- **底色**：' + m.baseline + ' / 10');
    if (m.residue < 0) out.push('- **渣**：' + m.residue + '（坏事散完回不到原位的那一截）');
    if (m.cause) out.push('- 因为：' + m.cause);
    out.push('- 冲量 ' + (m.impulse >= 0 ? '+' : '') + m.impulse + ' · 开始于 ' + fmtTime(m.since) + '（已 ' + ageH + '）');
  } else {
    const g = recentGround(doc, { now });
    out.push('- 现在没有特别的心情' + (g ? '，底色 ' + g.median + ' / 10' : '') + '。');
  }
  out.push('');

  const aff = listAffinity(doc);
  out.push('## 好感度（她自己心里的秤）', '');
  if (!aff.length) out.push('（还没记过）');
  else {
    out.push('| 谁 | 分数 | 关系备注（记录日期） | 分数更新 |');
    out.push('|---|---|---|---|');
    for (const a of aff) {
      const latest = affinityScoreTime(a);
      const note = formatAffinityNote(a).replaceAll('|', '\\|').replace(/[\r\n]+/g, ' ');
      out.push('| ' + a.who + ' | ' + a.score + ' / 10 | ' + (note || '—') + ' | ' + (latest ? fmtTime(latest) : '—') + ' |');
    }
  }
  out.push('', '> 好感度记录长期关系判断。', '');

  const tr = moodTrend(doc, { now, days: 7 });
  out.push('## 最近 7 天', '');
  if (!tr.points || !tr.points.length) out.push('（这段时间还没记过心情）');
  else {
    out.push('| 日期 | 平均 | 次数 |');
    out.push('|---|---|---|');
    for (const p of tr.points) out.push('| ' + p.day + ' | ' + p.avg + ' / 10 | ' + p.n + ' |');
    out.push('', tr.text);
  }
  out.push('');
  return out.join('\n');
}

/** 只重写 md（数据没变、但想刷新导出文件时用）。 */
export function writeEmotionMarkdown(file, opts = {}) {
  const doc = loadEmotion(file);
  const mdFile = path.join(path.dirname(file), 'emotion.md');
  try {
    publishEmotionOverview({stateDir:path.dirname(file),doc,
      fallbackRender:()=>renderEmotionMarkdown(doc,opts),
      legacyReplay:bytes=>legacyReplayEmotion(doc,bytes)});
  } catch { /* 保留旧文件 */ }
  return mdFile;
}

function legacyReplayEmotion(doc, bytes) {
  try {
    const text = bytes.toString('utf8');
    const match = /> 由 emotion\.js 生成，别手改（改 tools 那边）。更新于 (\d{4}-\d{2}-\d{2} \d{2}:\d{2})/.exec(text);
    if (!match) return false;
    const now = Date.parse(match[1].replace(' ', 'T') + ':00');
    if (!Number.isFinite(now)) return false;
    const current = renderEmotionMarkdown(doc, {now});
    const legacy = current.replace(/^- 内容更新于（本地时间）：.*$/m,
      '> 由 emotion.js 生成，别手改（改 tools 那边）。更新于 ' + match[1]);
    return Buffer.from(legacy, 'utf8').equals(bytes);
  } catch { return false; }
}

export function changesToday(doc, now = Date.now()) {
  const today = dayKey(now);
  return manualEntries(doc).filter((h) => dayKey(Number(h.t) || 0) === today).length;
}

// 明确记录相处事实后才评估关系，心情分、感受权重、精力均不参与。
export const RELATION_EVENTS = Object.freeze({
  kept_promise: 0.1, respected_boundary: 0.1, repaired_trust: 0.1,
  broke_promise: -0.1, crossed_boundary: -0.1,
});
const DAY_MS = 86400000;
const evidenceKey = value => String(value ?? '').normalize('NFKC').toLowerCase().replace(/[\s\p{P}]/gu,'');

// 保留旧导出供已有集成使用。无明确相处事件的旧调用不再移动任何人的分数。
export function linkAffinityToMood(doc, mood, now = Date.now()) {
  const event = mood?.interaction;
  if (!event || !Object.hasOwn(RELATION_EVENTS,event.type) ||
      !Object.hasOwn(doc.affinity,event.who)) return [];
  const aff = doc.affinity[event.who];
  const key = evidenceKey(mood.cause);
  if (!key || (aff.linkedAt && now-aff.linkedAt < DAY_MS)) return [];
  if (doc.history.some(h=>h.interaction?.who===event.who && now-h.t<30*DAY_MS &&
      evidenceKey(h.cause)===key)) return [];
  const from = aff.score;
  const to = round1(clamp(from+RELATION_EVENTS[event.type], SCORE_MIN, SCORE_MAX));
  if (to===from) return [];
  aff.score = to;
  aff.linkedAt = aff.updatedAt = now;
  aff.linkedDelta = round1(to-from);
  return [{who:event.who,from,to,step:aff.linkedDelta}];
}

/**
 * 记一次心情。
 * 她打的是 score（1~10）和 tone（一句描述）；intensity 可选，表示"这件事有多重"。
 * 返回 { mood, rejected? }，rejected 用于频率上限（一天最多三次）。
 */
export function setMood(file, {
  multi=false, feelings, energy, entryId, memoryIds, interaction,
  score, state, tone, cause = '', intensity = 3, decayHours, kind, now = Date.now(),
} = {}) {
  const text = String(tone ?? state ?? '').trim().slice(0, 40);
  const doc = loadEmotion(file);

  // 频率：一天最多改三次（只数她自己记的；好感联动塞进来的那条不算）
  if (todayMoodCount(doc, now) >= MAX_CHANGES_PER_DAY) {
    return { rejected: 'freq', changes: todayMoodCount(doc, now), mood: currentMood(doc, now) };
  }

  const baseline = clamp(Number(doc.baseline) || 6.5, SCORE_MIN, SCORE_MAX);
  // 没给分就按强度估一个（兼容老调用：只传 state + intensity）
  const rawScore = Number(score);
  const useScore = Number.isFinite(rawScore)
    ? clamp(rawScore, SCORE_MIN, SCORE_MAX)
    : clamp(baseline + (clamp(Number(intensity) || 3, 0.5, MAX_INTENSITY) - 3) * 0.8, SCORE_MIN, SCORE_MAX);

  const useKind = ['good', 'bad', 'neutral'].includes(kind)
    ? kind
    : (useScore >= baseline + 0.5 ? 'good' : (useScore <= baseline - 0.5 ? 'bad' : 'neutral'));

  const tau = Number.isFinite(Number(decayHours)) && Number(decayHours) > 0
    ? clamp(Number(decayHours), 0.5, 168)
    : TAU[useKind];

  // 渣：坏事往下压（最多 -2），好事往上抬（只抬到 0，抵完为止）
  let residue = clamp(Number(doc.mood?.residue) || 0, -2, 0);
  if (useKind === 'bad') {
    const delta = Math.max(0.3, Math.min(1, (baseline - useScore) * 0.25));
    residue = clamp(residue - delta, -2, 0);
  } else if (useKind === 'good') {
    // 「好事能倒扣渣，抵完为止」——好事够好就一次抵完，不必分好几次
    const credit = Math.max(0.2, (useScore - baseline) * 0.4);
    residue = clamp(Math.min(0, residue + credit), -2, 0);
  }

  // 大事件（intensity >= 4）能推基线，±0.5 封顶
  let newBaseline = baseline;
  const strong = clamp(Number(intensity) || 3, 0.5, MAX_INTENSITY) >= 4;
  if (strong) {
    const dir = useScore > baseline ? 1 : (useScore < baseline ? -1 : 0);
    newBaseline = clamp(baseline + dir * 0.5, SCORE_MIN, SCORE_MAX);
  }

  const mood = {
    score: round1(useScore),
    baseline: round1(newBaseline),
    residue: Math.round(residue * 100) / 100,
    cause: String(cause ?? '').trim().slice(0, 120),
    intensity: clamp(Number(intensity) || 3, 0.5, MAX_INTENSITY),
    decayHours: tau,
    tone: text,
    since: now,
    kind: useKind,
  };
  if (interaction!==undefined) {
    const who=typeof interaction?.who==='string'?interaction.who.trim():'';
    if (!who || !Object.hasOwn(doc.affinity,who) || typeof interaction.type!=='string' ||
        !Object.hasOwn(RELATION_EVENTS,interaction.type) || Object.keys(interaction).some(k=>!['who','type'].includes(k)) ||
        typeof cause!=='string' || evidenceKey(mood.cause).length<4) {
      throw Error('相处事件须填写已有关系对象、有效事件类型和具体原因。无关的心情请省略 interaction。');
    }
    mood.interaction={who,type:interaction.type};
  }
  const eventId=multi?recordFeelings(doc,{feelings,energy,cause,now,entryId,memoryIds}):undefined;
  const affinityMoves = linkAffinityToMood(doc,mood,now);
  if (multi && score==null && !text && (feelings?.length || energy!==undefined)) {
    // 单独补记感受或精力时保留原分数和衰减起点，仍计入手动记录次数。
    doc.history=[...doc.history,{t:now,source:'feeling',eventId,cause:mood.cause,interaction:mood.interaction}].slice(-400);
    saveEmotion(file,doc);
    return {feelingOnly:true,mood:doc.mood,changes:changesToday(doc,now),affinityMoves,eventId};
  }
  if(eventId) mood.eventId=eventId;
  doc.baseline = mood.baseline;
  doc.mood = mood;
  doc.history = [...(doc.history ?? []), { t: now, ...mood }].slice(-400);
  saveEmotion(file, doc);
  return { mood, changes: changesToday(doc, now), affinityMoves,eventId };
}

export function resolveFeeling(file,id,now=Date.now()){
  const doc=loadEmotion(file);
  const rows=doc.feelings?.filter(f=>f.eventId===id)??[];
  if(!rows.length) return false;
  if(rows.every(f=>f.resolvedAt!=null)) return true;
  for(const row of rows) row.resolvedAt=now;
  if(doc.mood?.eventId===id) doc.mood=null;
  saveEmotion(file,doc);
  return true;
}

/**
 * 好感度改了之后，顺带抬一点底色（**单向**）。
 * 只在好感度**上升**时抬，且一次最多 +0.2，封顶 10。
 * 心情差不往前传——她心情差，不会觉得他这个人差。
 */
export function nudgeBaselineFromAffinity(file, { delta, now = Date.now() } = {}) {
  const d = Number(delta) || 0;
  if (d <= 0) return null;   // 只往上推
  const doc = loadEmotion(file);
  const prev = doc.baseline;
  const next = round1(clamp(prev + Math.min(0.2, d * 0.1), SCORE_MIN, SCORE_MAX));
  if (next === prev) return null;
  doc.baseline = next;
  if (doc.mood) doc.mood.baseline = next;
  doc.history = [...(doc.history ?? []), {
    t: now, score: next, baseline: next, residue: doc.mood?.residue ?? 0,
    cause: '好感度上升，顺带抬了一点底色', tone: '底色', kind: 'neutral', source: 'affinity',
  }].slice(-400);
  saveEmotion(file, doc);
  return { from: prev, to: next };
}

export function clearMood(file) {
  const doc = loadEmotion(file);
  doc.mood = null;
  saveEmotion(file, doc);
}

/**
 * 当下还剩多少心情。
 * 冲量按自己的 tau 衰减；渣不衰减（它是"回不去的那一截"）。
 */
export function currentMood(doc, now = Date.now()) {
  const m = doc?.mood;
  if (!m || (!m.tone && !m.score)) return null;
  const since = Number(m.since) || Number(m.startedAt) || 0;
  const hours = Math.max(0, (now - since) / 3600000);
  const decayHours = Number(m.decayHours) || DEFAULT_DECAY_HOURS;
  const pickBaseline = (...values) => {
    for(const value of values){
      if(value === null || value === undefined || value === '') continue;
      const n = Number(value);
      if(Number.isFinite(n)) return n;
    }
    return 6.5;
  };
  const baseline = clamp(pickBaseline(m.baseline, doc?.baseline, 6.5), SCORE_MIN, SCORE_MAX);
  const score = clamp(Number(m.score) || baseline, SCORE_MIN, SCORE_MAX);
  const residue = clamp(Number(m.residue) || 0, -2, 0);
  const decay = Math.pow(0.5, hours / (decayHours / 2));
  const impulse = (score - baseline) * decay;
  const effective = clamp(baseline + impulse + residue, SCORE_MIN, SCORE_MAX);
  // 散没散：冲量确实衰减到看不见了，**而且**已经过了半个衰减窗。
  // （不然分数正好等于底色时，刚记完就被判"已散"，读起来很怪。）
  const faded = Math.abs(impulse) < MIN_EFFECTIVE && hours >= decayHours * 0.5;
  return {
    tone: m.tone || '',
    score: round1(score),
    baseline: round1(baseline),
    residue: Math.round(residue * 100) / 100,
    cause: m.cause || '',
    kind: m.kind || 'neutral',
    since,
    hours: Math.round(hours * 10) / 10,
    effective: Math.round(effective * 100) / 100,
    impulse: Math.round(impulse * 100) / 100,
    faded,
  };
}

/** 这几天的底色：最近 7 天 history 的中位数，用来"散完了不留白"。 */
export function recentGround(doc, { now = Date.now(), days = 7 } = {}) {
  const from = now - days * 86400000;
  const pts = (doc?.history ?? []).filter((h) => Number(h.t) >= from).map((h) => Number(h.score) || 0).filter(Boolean);
  if (!pts.length) return null;
  const sorted = [...pts].sort((a, b) => a - b);
  const mid = sorted[Math.floor(sorted.length / 2)];
  return { median: round1(mid), samples: pts.length };
}

/** 走势：按天平均，给"这周心情怎么样"用。 */
export function moodTrend(doc, { now = Date.now(), days = 7 } = {}) {
  const from = now - days * 86400000;
  const buckets = new Map();
  for (const h of manualEntries(doc)) {
    if (h.source==='feeling') continue;
    const t = Number(h.t) || 0;
    if (t < from) continue;
    const k = dayKey(t);
    if (!buckets.has(k)) buckets.set(k, []);
    buckets.get(k).push(Number(h.score) || 0);
  }
  const points = [...buckets.entries()].sort((a, b) => a[0].localeCompare(b[0]))
    .map(([day, arr]) => ({ day, avg: round1(arr.reduce((s, x) => s + x, 0) / arr.length), n: arr.length }));
  if (!points.length) return { points, text: '这几天没记过心情。' };
  const first = points[0].avg;
  const last = points[points.length - 1].avg;
  const diff = Math.round((last - first) * 10) / 10;
  const dir = diff >= 0.8 ? '往上走' : (diff <= -0.8 ? '往下掉' : '基本平');
  const low = points.reduce((a, b) => (b.avg < a.avg ? b : a));
  const text = `${points.length} 天里有记录，平均 ${round1(points.reduce((s, p) => s + p.avg, 0) / points.length)}/10，`
    + `${dir}（${first} → ${last}）；最低是 ${low.day.slice(5)} 的 ${low.avg}。`;
  return { points, text, diff };
}

export function affinityScoreTime(a) {
  return Math.max(Number(a.updatedAt) || 0, Number(a.linkedAt) || 0);
}

export function formatAffinityNote(a) {
  if (!a.note) return '';
  const date = a.noteAt ? fmtTime(a.noteAt).slice(0, 10) : '日期不详';
  return '〔' + date + '〕' + a.note;
}

export function needsAffinityNote(a) {
  return !!a && (!a.note || affinityScoreTime(a) > (a.noteAt || 0));
}

/** 系统维护分数。只传备注时保留原分数、基线和联动时间。 */
export function setAffinity(file, { who, score, note = '', multi=false } = {}) {
  const key = String(who ?? '').trim();
  if (!key) throw new Error('得说清是谁（QQ 号或昵称）');
  const doc = loadEmotion(file);
  const prev = doc.affinity[key];
  const reason = String(note ?? '').trim().slice(0, 120);
  if (score == null) {
    if (!reason || !Object.hasOwn(doc.affinity, key)) throw new Error('首次记录好感度需要填写分数，之后可单独更新备注');
    prev.note = reason;
    prev.noteAt = Date.now();
    saveEmotion(file, doc);
    return { who: key, ...prev, baselineNudge: null };
  }
  const n = Number(score);
  if (!Number.isFinite(n) || n < 1 || n > 10) throw new Error('好感度是 1~10 之间的一个大概数');
  const riseFrom = Number.isFinite(Number(prev?.score)) ? Number(prev.score) : clamp(doc.baseline, 1, 10);
  const next = round1(n);
  const now = Date.now();
  doc.affinity[key] = {
    score: next,
    // 手动设的这个数就是**新基线**：她亲手判断的分量，不是心情推出来的浮动值
    baseline: next,
    note: reason || (prev?.note ?? ''),
    // 2026-11-21：noteAt 只跟 note 走——这次没传新 note（沿用了旧的那句）就沿用旧时间，
    // 否则「27 天前记的」会被误标成今天。updatedAt 仍表示"这个数最后一次被手动改"。
    noteAt: reason
      ? now
      : (Number(prev?.noteAt) || Number(prev?.updatedAt) || 0),
    updatedAt: prev?.score === next ? affinityScoreTime(prev) : now,
    linkedAt: 0,
    linkedDelta: 0,
  };
  saveEmotion(file, doc);
  // 单向：好感度上升 → 底色抬一点（心情差不往好感度传）
  const bump = multi?null:nudgeBaselineFromAffinity(file, { delta: next - riseFrom });
  return { who: key, ...doc.affinity[key], baselineNudge: bump };
}

export function getAffinity(doc, who) {
  const key = String(who ?? '').trim();
  const v = doc?.affinity?.[key];
  return v ? { who: key, ...v } : null;
}

export function listAffinity(doc) {
  const out = [];
  for (const [who, v] of Object.entries(doc?.affinity ?? {})) out.push({ who, ...v });
  return out.sort((a, b) => (b.score || 0) - (a.score || 0));
}

/**
 * 唤醒提示里的几行。
 * 只摆事实（状态 + 原因 + 多久之前 + 分数），不给指令——要不要把情绪带进对话，她自己决定。
 * 超过 24 小时问一句"还在不在"；散完了不留白，给一句底色。
 */
export function formatEmotionLines(file, { who = '', now = Date.now(),multi=false,nudge=true } = {}) {
  const doc = loadEmotion(file);
  const lines = [];
  const mood = currentMood(doc, now);

  if (multi && doc.mood?.eventId && doc.feelings?.some(f=>f.eventId===doc.mood.eventId)) {
    lines.push('【上次自评分】'+mood.score+'/10（'+mood.hours+' 小时前）');
  } else if (mood && !mood.faded) {
    const ageText = mood.hours < 1
      ? `约 ${Math.max(1, Math.round(mood.hours * 60))} 分钟前`
      : `约 ${Math.round(mood.hours)} 小时前`;
    const cause = mood.cause ? `，因为${mood.cause}` : '';
    lines.push(`【你现在的心情】${mood.tone || '说不上来'}${cause}（${ageText}开始的，大概 ${mood.effective}/10，底色 ${mood.baseline}）`);
    if (mood.hours >= 24) {
      lines.push(`【问你一句】这股劲已经 ${Math.round(mood.hours)} 小时了，还在不在？你自己确认一下——还在就留着，散了就用 dfy_mood 改掉或清掉。`);
    }
  } else if (mood && mood.faded) {
    const ground = recentGround(doc, { now });
    const base = ground ? `这几天一直是 ${ground.median}/10 的样子` : `底色是 ${mood.baseline}/10`;
    lines.push(`【你现在的心情】之前那股「${mood.tone || '说不上来'}」已经散了；${base}，没留白。`);
  } else {
    const ground = recentGround(doc, { now });
    if (ground) lines.push(`【你现在的心情】这阵子没有特别的心情，底色 ${ground.median}/10。`);
  }

  // 今天还没记心情 → 每次都提醒一句（2026-11-08：她说四天只记了两条，不是不会，是想不起来）
  const todayN = todayMoodCount(doc, now);
  if (multi) {
    const s=feelingSnapshot(doc,now);
    if(s.hint) lines.push(s.hint);
  }
  if (nudge && !todayN && nudgeAllowed(file, now)) {
    const h = new Date(now).getHours();
    const last = (doc?.history ?? []).length
      ? Math.round((now - Number(doc.history[doc.history.length - 1].t)) / 86400000)
      : null;
    const since = last === null ? '这还是第一次' : (last <= 0 ? '上次是今天早些时候' : `上次是 ${last} 天前`);
    const tone = h >= 20 ? '今天快过完了' : '今天还没记过心情';
    lines.push(`【记一笔】${tone}（${since}）。有变化就记一条：dfy_mood(score=…, tone=…, cause=…)，一句话就够；没变化不用记。`);
  }

  const aff = getAffinity(doc, who);
  if (aff) {
    if (multi) {
      const guidance=aff.score>=8?'可以自然提起共同经历，想分享时也可以谈自己的兴趣'
        :aff.score<=4?'留意个人边界，不必主动谈私事':'跟随当前话题，按自己的意愿分享';
      lines.push('【相处方式】'+guidance+'。尊重当下意愿和隐私。'+
        (aff.note?'（关系备注'+formatAffinityNote(aff)+'）':''));
      return lines.join('\n');
    }
    const anchor = Number(aff.baseline) || Number(aff.score);
    const shifted = round1(anchor) !== round1(Number(aff.score));
    const bits = [];
    if (shifted) bits.push(`基线 ${round1(anchor)}`);
    const last = affinityScoreTime(aff);
    if (last) bits.push('分数更新于 '+fmtTime(last));
    const suffix = bits.length ? `（${bits.join('；')}）` : '';
    lines.push(`【你对他】大概 ${aff.score}/10${suffix}${aff.note ? ' —— '+formatAffinityNote(aff) : ''}（这是你自己心里的秤，不是评分表；不用拿它决定说什么）`);
  }
  return lines.join('\n');
}
