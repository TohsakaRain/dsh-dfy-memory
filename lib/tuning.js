/**
 * 记忆参数定义、校验和旧桥接配置兼容读写。插件持久化入口见 plugin-settings.js。
 * ⚠️ 字段名刻意跟消费方对齐（不是我自己起的）：
 *   消费方在 lib/memory-store.js 的 tuningOf(cfg)：
 *     cfg.memory.injectLimit / injectMaxChars / halfLife*Days / fadeThreshold
 *     cfg.lifecycle.enabled / lifespan*Days / blurKeepDays / normalKeepDays
 *
 * ⭐ 2026-11-22 第二轮收敛（使用者提的）：半衰期和寿命本来就是"同一个天数"，
 *   原来拆成 halfLife*Days 和 lifespan*Days 两个旋钮，默认值还一样，界面上纯属让人
 *   手抄两遍。现在 UI 上只有 `importantDays` / `normalDays`，写入时多个键一起写，
 *   读的时候哪个有就用哪个（老配置里只有 halfLife*）。
 *   同理 `自动淡忘` 一个开关写 `memory.lifecycleEnabled` + `lifecycle.enabled`。
 *
 * ⭐ 2026-11-22 第三轮收敛（使用者提的）：`blurKeepDays` / `normalKeepDays`（"模糊后
 *   还能活多久"）也是同一件事的第二段而已 —— 一个层天数够用了。所以：
 *     importantDays → memory.halfLifeImportantDays
 *                   + lifecycle.lifespanImportantDays   （N 天后第一次模糊）
 *                   + lifecycle.blurKeepDays             （再过 N 天压成一句话）
 *     normalDays    → memory.halfLifeNormalDays
 *                   + lifecycle.lifespanNormalDays       （N 天后第一次模糊）
 *                   + lifecycle.normalKeepDays           （再过 N 天归档）
 *   重要记忆默认 14 天，普通记忆默认 7 天。想让第二段固定天数而不是跟着走，改 toCfg / writeTuning
 *   里那两行即可。
 *
 * ⭐ `fadeThreshold`（淡出阈值，0.02）不在界面上：它只是兜底，正常情况下不触发，
 *   改坏了反而会让记忆莫名其妙地"淡"掉。它仍在默认值和 cfg 里透传，只是不可编辑。
 * ============================================================================
 */
import fs from 'node:fs';

/** 界面上能改的东西。设置页直接照这个渲染表单。 */
export const TUNING_SPEC = [
  {
    group: '注入',
    fields: [
      {
        key: 'injectMode', label: '注入方式', type: 'enum', def: 'cadence',
        options: [
          ['cadence', '定期全量（推荐）'],
          ['every-turn', '每轮注入'],
        ],
        hint: '定期全量在首次、长期记忆变化和指定轮次发送。中间补当前心情和有变化的近况。承诺按独立设置显示。每轮注入则每次发送精简块。',
      },
      {
        key: 'injectEveryNWakes', label: '全量的间隔', type: 'number',
        min: 2, max: 20, step: 1, unit: '轮', def: 4,
        hint: '间隔为 4 时在第 2、6、10 轮补充。插件按 DSH 回合计数，桥接按唤醒计数，两者可能与角色卡不同步。',
      },
      {
        key: 'contextWarningPercent', label: '上下文压缩预警阈值', type: 'number',
        min: 0, max: 99, step: 1, unit: '%', def: 55,
        hint: '达到该占用比例时，在已有对话中提醒大肥鱼按需更新记忆、情绪和日记。每次压缩前最多提醒一次，独立于自注入开关。请设得比 DSH 自动压缩比例低，0 关闭提醒。不会更改 DSH 的压缩设置。',
      },
      {
        key: 'promiseMode', label: '承诺注入方式', type: 'enum', def: 'continuous',
        options: [
          ['continuous', '持续注入（每轮）'],
          ['keyword', '长期约定按关键词'],
          ['legacy', '旧版筛选'],
        ],
        hint: '持续注入展示所有待办、阶段计划和长期约定，今日已完成的计划明天再显示。关键词模式仅在按回合注入时筛选有触发词的长期约定，其他路径持续显示。旧版定期全量仅显示一小时内到期或逾期的未提醒事项，精简或快照最多三条。',
      },
      {
        key: 'fullScope', label: '全量给哪几层', type: 'enum', def: 'core-important',
        options: [
          ['all', '全部（core + important + normal）'],
          ['core-important', '只 core + important'],
        ],
        hint: 'normal 是日常琐事（7 天就淡），一般不用进完整回忆；要的话选「全部」',
      },
      {
        key: 'fullSpecCore', label: 'core 用', type: 'enum', def: 'body',
        options: [['body', '完整正文'], ['hook', '只钩子']],
        hint: 'core 是名字/身份/约定/原则，建议完整正文（「美滋滋」这种一字之差就没味了）',
      },
      {
        key: 'fullSpecImportant', label: 'important 用', type: 'enum', def: 'body',
        options: [['body', '完整正文'], ['hook', '只钩子']],
        hint: '「中档」= 完整正文；「省档」= 只钩子（每轮平均少一半 token）',
      },
      {
        key: 'fullSpecNormal', label: 'normal 用', type: 'enum', def: 'hook',
        options: [['body', '完整正文'], ['hook', '只钩子'], ['none', '不给']],
        hint: '默认只给钩子：日常琐事给一行就够，想细看她会调 dfy_memory_recall',
      },
      {
        key: 'fullMaxChars', label: '全量字数上限', type: 'number',
        min: 500, max: 20000, step: 100, unit: '字', def: 6000,
        hint: '按核心、重要、普通分配字数，同层优先最近修订。放不下时逐条改用摘要或跳过，核心正文不压缩。',
      },
      {
        key: 'injectLimit', label: '每轮注入几条（仅「每轮注入」模式）', type: 'number',
        min: 0, max: 20, step: 1, unit: '条', def: 8,
        hint: '0 = 一条都不注入（连 core 也不带）。core（名字/身份/约定/原则）永远全带、且不压缩，不吃这几个名额',
      },
      {
        key: 'injectMaxChars', label: '注入总字数上限（仅「每轮注入」模式）', type: 'number',
        min: 200, max: 2000, step: 50, unit: '字', def: 600,
        hint: '只卡 core 之外的条目；core 是整段正文进来的，不算在这 600 里',
      },
      {
        key: 'coreCompact', label: '压缩 core 记忆（仅「每轮注入」模式）', type: 'bool', def: false,
        hint: '默认关。关着 = core 用完整正文（和 memory.md 一致）；开了 = core 也只留钩子一行，省 token 但对不上原文',
      },
    ],
  },
  {
    group: '淡忘',
    fields: [
      {
        key: 'importantDays', label: 'important 天数', type: 'number',
        min: 1, max: 3650, step: 1, unit: '天', def: 14,
        hint: '一个数管整段：到点模糊成 100 字，再过同样久压成一句话；之后一直留着（不归档）。被想起来会重新变清楚',
      },
      {
        key: 'normalDays', label: 'normal 天数', type: 'number',
        min: 1, max: 3650, step: 1, unit: '天', def: 7,
        hint: '到点模糊成 25 字，再过同样久进归档（归档 = 算作忘掉，之后想起来也捞不回原文）。归档前被想起来会重新变清楚',
      },
    ],
  },
  {
    group: '维护',
    fields: [
      {
        key: 'maintenanceMode', label: '自动维护执行方', type: 'enum', def: 'bridge',
        options: [['bridge','桥接（原方式）'],['plugin-qq','插件维护 · QQ 对话'],['plugin-dsh','插件维护 · 纯 DSH 对话']],
        hint: '接管前停用桥接的 memory-maintenance。纯 DSH 会归档绑定后的用户和模型文本，QQ 会话请选择 QQ 对话。切换前备份数据。',
      },
      {
        key: 'lifecycleEnabled', label: '自动淡忘', type: 'bool', def: true,
        hint: '关闭后暂停自动淡忘。插件接管时同时暂停窗口滚动与按天归档。',
      },
      {
        key: 'lifecycleIntervalMs', label: '检查间隔', type: 'number',
        min: 60000, max: 86400000, step: 60000, unit: '毫秒', def: 600000,
        hint: '插件接管后按此间隔检查记忆，窗口每天滚动一次。桥接模式使用桥接自身的间隔。',
      },
    ],
  },
  {
    group: '每日记录',
    fields: [
      {key:'autoDiary', label:'后台补写日记', type:'bool', def:true,
        hint:'仅限已绑定且可写的会话。运行日缺日记时使用聊天模型，可能产生费用。仅发送当天有限的聊天摘录、感受与角色摘要，不发 QQ 消息。关闭后停止后台请求。'},
      {key:'diaryHour', label:'检查日记的时间', type:'number', min:0,max:23,step:1,unit:'点',def:22,
        hint:'按本机时间，忙时顺延。只补实际运行过且未写日记的日期。'},
    ],
  },
];

/** 不可编辑、但仍要透传给消费方的参数（只读兜底）。 */
export const HIDDEN_DEFAULTS = Object.freeze({ fadeThreshold: 0.02 });

const FIELD = new Map();
for (const g of TUNING_SPEC) for (const f of g.fields) FIELD.set(f.key, f);

export const TUNING_DEFAULTS = Object.freeze({
  ...HIDDEN_DEFAULTS,
  ...Object.fromEntries([...FIELD].map(([k, f]) => [k, f.def])),
});

/* ── 读 ─────────────────────────────────────────────────────────────── */

const cache = new Map(); // file -> { mtimeMs, doc }

/** 读 config.json（mtime 变了才重读，热路径上一轮也就一次 stat）。 */
export function readConfigDoc(file) {
  if (!file) return null;
  try {
    const st = fs.statSync(file);
    const hit = cache.get(file);
    if (hit && hit.mtimeMs === st.mtimeMs) return hit.doc;
    const doc = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
    cache.set(file, { mtimeMs: st.mtimeMs, doc });
    return doc;
  } catch {
    return null;
  }
}

const num = (v) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

/**
 * 从 config.json 里读出扁平的一组参数。
 * @returns {{found:boolean, file:string|null, values:object, fromFile:object}}
 */
export function readTuning(file) {
  const doc = readConfigDoc(file);
  const mem = (doc && typeof doc.memory === 'object' && doc.memory) || {};
  const lc = (doc && typeof doc.lifecycle === 'object' && doc.lifecycle) || {};
  const values = { ...TUNING_DEFAULTS };
  const fromFile = {};

  const take = (key, raw) => {
    const n = num(raw);
    if (n === null) return false;
    values[key] = n;
    fromFile[key] = n;
    return true;
  };

  take('injectLimit', mem.injectLimit);
  take('injectMaxChars', mem.injectMaxChars);
  take('injectEveryNWakes', mem.injectEveryNWakes);
  take('fullMaxChars', mem.fullMaxChars);
  // 枚举/字符串项：只认白名单里的值
  const str = (key, raw, allowed) => {
    const s = typeof raw === 'string' ? raw.trim() : '';
    if (!allowed.includes(s)) return false;
    values[key] = s;
    fromFile[key] = s;
    return true;
  };
  str('injectMode', mem.injectMode, ['cadence', 'every-turn']);
  str('fullScope', mem.fullScope, ['all', 'core-important']);
  const spec = mem.fullSpec && typeof mem.fullSpec === 'object' ? mem.fullSpec : {};
  str('fullSpecCore', spec.core, ['body', 'hook']);
  str('fullSpecImportant', spec.important, ['body', 'hook']);
  str('fullSpecNormal', spec.normal, ['body', 'hook', 'none']);
  // 一个天数两个键：老配置只有 memory.halfLife*，新配置两个都写
  if (!take('importantDays', mem.halfLifeImportantDays)) take('importantDays', lc.lifespanImportantDays);
  if (!take('normalDays', mem.halfLifeNormalDays)) take('normalDays', lc.lifespanNormalDays);
  take('lifecycleIntervalMs', mem.lifecycleIntervalMs);
  take('fadeThreshold', mem.fadeThreshold);

  // 开关两个键各在一处；任一显式为 false 就算关（偏保守：宁可少动她的记忆）
  const enabledRaw = [mem.lifecycleEnabled, lc.enabled].find((v) => v !== undefined && v !== null);
  if (enabledRaw !== undefined) {
    values.lifecycleEnabled = enabledRaw !== false;
    fromFile.lifecycleEnabled = values.lifecycleEnabled;
  }

  // core 压缩开关：只有显式 true 才开（默认关）
  if (mem.coreCompact !== undefined && mem.coreCompact !== null) {
    values.coreCompact = mem.coreCompact === true;
    fromFile.coreCompact = values.coreCompact;
  }

  return { found: Boolean(doc), file: file || null, values, fromFile };
}

/**
 * 把扁平参数换算成消费方认的 cfg 形状（memory / lifecycle 两段）。
 * @param {object} values 扁平参数
 * @param {string} memoryDir 记忆目录（放进 memory.dir，消费方会用它）
 */
export function toCfg(values, memoryDir) {
  const v = { ...TUNING_DEFAULTS, ...(values || {}) };
  return {
    memory: {
      dir: memoryDir,
      injectLimit: v.injectLimit,
      injectMaxChars: v.injectMaxChars,
      // ⭐ 2026-11-29：注入方式 / 全量节奏 / 全量口径
      injectMode: v.injectMode,
      injectEveryNWakes: v.injectEveryNWakes,
      fullScope: v.fullScope,
      fullSpec: {
        core: v.fullSpecCore,
        important: v.fullSpecImportant,
        // 「只 core+important」= normal 不给
        normal: v.fullScope === 'core-important' ? 'none' : v.fullSpecNormal,
      },
      fullMaxChars: v.fullMaxChars,
      halfLifeImportantDays: v.importantDays,
      halfLifeNormalDays: v.normalDays,
      fadeThreshold: v.fadeThreshold,
      maxEntries: 2000,
      // core 压缩开关（默认关）：关着时 recallForPrompt 用完整正文
      coreCompact: v.coreCompact === true,
      lifecycleEnabled: v.lifecycleEnabled,
      lifecycleIntervalMs: v.lifecycleIntervalMs,
    },
    lifecycle: {
      enabled: v.lifecycleEnabled,
      lifespanImportantDays: v.importantDays,
      lifespanNormalDays: v.normalDays,
      // 第二段间隔 = 这一层自己的天数（"统一成一个数"）。
      // 想改回"固定 14 天"的话，把这两行换成常数即可。
      blurKeepDays: v.importantDays,
      normalKeepDays: v.normalDays,
    },
  };
}

/* ── 写 ─────────────────────────────────────────────────────────────── */

/**
 * 校验一组改动。越界直接报错（而不是悄悄夹到边界）——
 * 界面给了范围，越界说明前端或调用方有 bug，不该被掩盖。
 */
export function validatePatch(patch = {}) {
  const clean = {};
  for (const [k, raw] of Object.entries(patch)) {
    const f = FIELD.get(k);
    if (!f) throw new Error(`不认识的参数 ${k}${k === 'fadeThreshold' ? '（淡出阈值是只读兜底，界面上不给改）' : ''}`);
    if (f.type === 'bool') {
      if (typeof raw !== 'boolean') throw new Error(`${f.label} 只能是 true / false`);
      clean[k] = raw;
      continue;
    }
    if (f.type === 'enum') {
      const allowed = (f.options || []).map(([v]) => v);
      if (!allowed.includes(String(raw))) throw new Error(`${f.label} 只能是 ${allowed.join(' / ')}`);
      clean[k] = String(raw);
      continue;
    }
    const n = num(raw);
    if (n === null) throw new Error(`${f.label} 要是数字（收到 ${JSON.stringify(raw)}）`);
    if (n < f.min || n > f.max) {
      throw new Error(`${f.label} 要在 ${f.min}~${f.max} 之间（收到 ${n}）`);
    }
    if ((f.step || 1) >= 1 && !Number.isInteger(n)) throw new Error(`${f.label} 要整数（收到 ${n}）`);
    clean[k] = n;
  }
  return clean;
}

/**
 * 读-改-写 config.json：只动目标键，别的原样保留；写临时文件再 rename。
 * @returns {{ok:boolean, file:string, values:object, changed:string[]}}
 */
export function writeTuning(file, patch = {}) {
  if (!file) throw new Error('找不到桥接的 config.json，参数改不了');
  const clean = validatePatch(patch);
  if (['autoDiary','diaryHour','promiseMode','contextWarningPercent'].some(key=>key in clean)) throw Error('每日记录、承诺和预警设置只保存在插件侧');
  if ('maintenanceMode' in clean) throw Error('维护执行方只能在插件侧设置');
  const doc = readConfigDoc(file);
  if (!doc) throw new Error(`读不到 ${file}`);
  const next = JSON.parse(JSON.stringify(doc));
  next.memory = (next.memory && typeof next.memory === 'object') ? next.memory : {};
  next.lifecycle = (next.lifecycle && typeof next.lifecycle === 'object') ? next.lifecycle : {};

  const changed = [];
  for (const [k, v] of Object.entries(clean)) {
    if (k === 'importantDays') {
      // 一个天数写三处：memory.halfLife* 管排序衰减，lifecycle.lifespan* 管第一次模糊，
      // lifecycle.blurKeepDays 管"模糊之后再撑多久压成一句话"
      next.memory.halfLifeImportantDays = v;
      next.lifecycle.lifespanImportantDays = v;
      next.lifecycle.blurKeepDays = v;
    } else if (k === 'normalDays') {
      next.memory.halfLifeNormalDays = v;
      next.lifecycle.lifespanNormalDays = v;
      next.lifecycle.normalKeepDays = v;
    } else if (k === 'lifecycleEnabled') {
      next.memory.lifecycleEnabled = v;
      next.lifecycle.enabled = v;
    } else if (k === 'lifecycleIntervalMs') {
      next.memory.lifecycleIntervalMs = v;
    } else if (k === 'fullSpecCore' || k === 'fullSpecImportant' || k === 'fullSpecNormal') {
      // 这三个在 config.json 里是嵌套的 memory.fullSpec.{core,important,normal}
      next.memory.fullSpec = (next.memory.fullSpec && typeof next.memory.fullSpec === 'object')
        ? next.memory.fullSpec : {};
      const sub = k === 'fullSpecCore' ? 'core' : (k === 'fullSpecImportant' ? 'important' : 'normal');
      next.memory.fullSpec[sub] = v;
    } else {
      next.memory[k] = v;
    }
    changed.push(k);
  }
  if (!changed.length) return { ok: true, file, values: readTuning(file).values, changed: [] };

  const tmp = `${file}.tmp-${process.pid}`;
  fs.writeFileSync(tmp, `${JSON.stringify(next, null, 2)}\n`, 'utf8');
  fs.renameSync(tmp, file);
  cache.delete(file); // 下一次读走真文件
  return { ok: true, file, values: readTuning(file).values, changed };
}
