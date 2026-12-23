/**
 * dsh-dfy-memory —— 大肥鱼的人格数据层（DSH 插件）
 * ============================================================================
 * v0.2（2026-10-28）：从"骨架"升级为"工具可用"
 *   · 数据层：记忆 / 心情·好感 / 承诺 / 日记（lib/ 下四个纯模块）
 *   · 工具层：14 个 DSH 原生工具（dfy_ 前缀），与旧的 MCP 工具**并存**
 *   · 注入层：桥接自己拼（读同一批数据文件）；插件另提供只读路由 /api/dfy-memory/prompt-block
 *
 * 为什么并存而不是替换：
 *   迁移期最怕"旧的删了、新的没接好 ⇒ 她突然不会用了"。所以旧的一律保留，
 *   用一个开关（`security.toolAllow.memorySource`）决定哪一套对她可见：
 *     · both（默认）两套都可见 —— 迁移期
 *     · new       只有 dfy_* —— 验证新工具
 *     · old       只有旧工具 —— 一键回滚
 *   当前只在绑定会话注册工具。守卫再按 memorySource 等配置限制调用。
 *
 * 数据文件与桥接**共用同一批**（不复制、不分叉）：
 *   <diaryDir>\*.md             日记
 *   <memoryDir>\memory.json     长期记忆（+ memory.md 供人读）
 *   <stateDir>\emotion.json     心情 + 好感度
 *   <stateDir>\commitments.json 承诺
 * ============================================================================
 */
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  loadStore, saveStore, addMemory, recallMemories, touchMemory, updateMemory,
  forgetMemory, statsMemories, recallForPrompt, renderMarkdown, TIERS, DEFAULT_TUNING,
  maintainMemories, lifecycleOf, blurText, pendingDigestDays, tuningFromCfg, isVague,
  touchMany, exportMarkdown, settleMemories, unsettleMemories, tierOf, isSettled, gistOf,
} from './lib/memory-store.js';
import { mailboxDir, sendLetter, listLetters, readLetter, mailStats } from './lib/mailbox.js';
import { DEFAULT_SELF_INJECT, SETTINGS_REL, resolveSelfInject, wireSelfInject } from './lib/inject-self.js';
import { composeSelfInject } from './lib/inject-parts.js';
// 对外仍然从 index 导出（自检和历史调用都从这里拿）
export { wireSelfInject };
import { searchArchive, getArchive, statsArchive, archiveHint } from './lib/archive.js';
import { listWindow, readWindowFile, rollWindow, summarizeDay, windowHint, contextDir, debugInfo as windowDebugInfo } from './lib/window.js';
import { extractEvents } from './lib/chatlog.js';
import { exportDaily, archiveLogStats, retainArchivedPrefix } from './lib/daily-archive.js';
import { resolveDayFile, listDayFiles } from './lib/day-paths.js';
import { lastCompactionAt } from './lib/chatlog.js';
import { addUnfinished, closeUnfinished, listUnfinished, unfinishedNotice } from './lib/unfinished.js';
import { buildTimeline, renderTimeline } from './lib/timeline.js';
import {
  readCurrentRole, writeSection2, checkRoleChanged, markRoleSeen,
  appendEditLedger, sanitizeRoleName, currentRoleFile, splitSections, findSection2Index,
} from './lib/role-card.js';
import { loadEmotion, saveEmotion, setMood, clearMood, currentMood, setAffinity, getAffinity, listAffinity, formatEmotionLines, moodTrend, changesToday, recentGround } from './lib/emotion.js';
import {
  loadCommitments, saveCommitments, addCommitment, listCommitments,
  dueCommitment, markNotified, dropCommitment, formatCommitments,
} from './lib/commitments.js';
import {
  appendEntry as diaryAppend, readDay as diaryRead, listDays as diaryList,
  statusSnapshot as diaryStatus, todayStr as diaryToday,
} from './lib/diary.js';
import { worksDirOf, ensureDir as worksEnsure, saveTextWork, saveImageWork, listWorks, readWork, statsWorks, worksHint, CATEGORIES as WORK_CATEGORIES, archiveWork, listVersions, restoreWork, saveDraft, listDrafts, readDraft, finalizeDraft, listProjects, createProject, renameProject, moveWork, cleanDrafts, overviewWorks, checkWorks, repairWorks, sanitizeProject } from './lib/works.js';
import { createToolRegistrar } from './lib/toolkit.mjs';
import {createRuntimeLog} from './lib/runtime-log.mjs';
import { createBinding } from './lib/session-binding.js';
import { createAutonomy } from './lib/autonomy.js';
import { TYPES,feelingSnapshot } from './lib/feelings.js';
import { resolveFeeling,todayMoodCount } from './lib/emotion.js';
import { handleApi, looksLikeBridgeConfig, readBridgeConfig } from './lib/webapi.mjs';
import {
  TUNING_SPEC, TUNING_DEFAULTS, readTuning, writeTuning, toCfg,
} from './lib/tuning.js';

export const name = 'dfy-memory';

// 注册工具要 tools；设置页要 webServer。
export const inject = ['tools', 'webServer', 'systemPrompt'];

// 数据默认放在用户目录下（和 douyin-browser 等第三方插件一致）：
//   ~/.dsh/dsh-dfy-memory/
//   ├── memory/   长期记忆 memory.json + memory.md
//   ├── diary/    日记（按月分目录）
//   ├── state/    心情·好感度 emotion.json + emotion.md、承诺
//   ├── works/    作品库（text / image，各自带 archive、drafts）
//   ├── mailbox/  邮箱（电报式信件，和作品库分开）
//   ├── context/  按天的对话窗口
//   └── archive/  归档（聊天记录 / 记忆归档）
//
// ⭐ 2026-11-22 起路径收敛成**一个** dataRoot：其余目录全部由它派生。
//   优先级：环境变量 DFY_DATA_DIR > 插件 config.dataRoot > 默认（用户目录下）。
//   ⚠️ 单独写 memoryDir / diaryDir 等旧字段仍然有效（兼容老配置）；
//   但 dataRoot 一变，没被单独指定的目录都跟着走。
export const DEFAULT_DATA_ROOT = path.join(os.homedir(), '.dsh', 'dsh-dfy-memory');

/** 配置解析：环境变量 > 插件 config > 默认值。 */
export function resolvePaths(config = {}) {
  const dir = (v) => (typeof v === 'string' && v.trim() ? path.resolve(v) : '');
  const rootCfg = dir(process.env.DFY_DATA_DIR) || dir(config.dataRoot) || DEFAULT_DATA_ROOT;
  // memory 老配置里可能单独指过；它一旦被指，根目录就以它的父目录为准
  const memoryDir = dir(process.env.DFY_MEMORY_DIR || config.memoryDir) || path.join(rootCfg, 'memory');
  const dataRoot = path.dirname(path.resolve(memoryDir));
  return {
    dataRoot,
    memoryDir,
    diaryDir: dir(process.env.DFY_DIARY_DIR || config.diaryDir) || path.join(dataRoot, 'diary'),
    stateDir: dir(process.env.DFY_STATE_DIR || config.stateDir) || path.join(dataRoot, 'state'),
    // 作品库默认跟 memory 同级（<dataRoot>/works）；也可用 config.worksDir 单独指到别处
    worksDir: dir(process.env.DFY_WORKS_DIR || config.worksDir) || path.join(dataRoot, 'works'),
    // 邮箱：她和执行者之间的信。<dataRoot>/mailbox，和作品库分开
    mailDir: dir(process.env.DFY_MAIL_DIR || config.mailDir) || path.join(dataRoot, 'mailbox'),
  };
}

/** 「这个路径是从哪来的」—— 设置页要如实告诉使用者，不能猜。 */
export function describePaths(config = {}) {
  const paths = resolvePaths(config);
  const env = String(process.env.DFY_DATA_DIR || '').trim();
  const cfg = String(config?.dataRoot || '').trim();
  return {
    dataRoot: paths.dataRoot,
    defaultDataRoot: DEFAULT_DATA_ROOT,
    envDataRoot: env || null,
    configDataRoot: cfg || null,
    source: env ? 'env' : cfg ? 'config' : 'default',
    derived: {
      memory: paths.memoryDir,
      diary: paths.diaryDir,
      state: paths.stateDir,
      works: paths.worksDir,
      mailbox: paths.mailDir,
      context: path.join(paths.dataRoot, 'context'),
      archive: path.join(paths.dataRoot, 'archive'),
    },
  };
}

/**
 * 数据层门面：所有读写都收敛到这里。
 * 设计原则：**薄透传** —— 返回形状与 lib/ 里的原始函数完全一致，
 * 这样第 ④ 步桥接切过来是 1:1 替换，不会多出一层"形状转换"。
 */
export function createMemoryFacade(paths, opts = {}) {
  const ctxDir = contextDir(paths.memoryDir);
  const dataRoot = path.dirname(path.resolve(paths.memoryDir));
  const emotionFile = path.join(paths.stateDir, 'emotion.json');
  const multi = opts.emotionMode==='multi';
  const snapshot = (now=Date.now())=>{
    const doc=loadEmotion(emotionFile);
    return {...feelingSnapshot(multi?doc:{},now),multi,manualMoodCount:todayMoodCount(doc,now)};
  };
  const commitmentsFile = path.join(paths.stateDir, 'commitments.json');
  // ⭐ 2026-11-22：调参不再写死。每次用的时候现读桥接的 config.json
  // （lib/tuning.js 带 mtime 缓存），改完立刻生效，且和桥接手里那份是同一个。
  const cfgProvider = typeof opts.cfgProvider === 'function'
    ? opts.cfgProvider
    : () => toCfg(TUNING_DEFAULTS, paths.memoryDir);
  // 桥接根目录：只用来找 roles\<当前角色>.md 和 state\current-role.json。
  // 拿不到就是空串 → 角色卡工具会明确报错（不猜路径，避免读错别的仓库的卡）。
  const roleBridgeRoot = String(opts.bridgeRoot || '').trim();
  const roleSeenFile = path.join(paths.stateDir, 'role-seen.json');
  const roleEditLedger = path.join(paths.stateDir, 'role-edits.jsonl');

  return {
    paths,
    autonomy: createAutonomy({stateDir:paths.stateDir,binding:opts.binding??createBinding(),config:opts.autonomy,clock:opts.clock,snapshot}),
    memory: {
      add: (input) => addMemory(paths.memoryDir, input),
      recall: (opts) => recallMemories(paths.memoryDir, opts, tuningFromCfg(cfgProvider())),
      touch: (id) => touchMemory(paths.memoryDir, id, tuningFromCfg(cfgProvider())),
      /** 一次"想起来"一批（查到了记忆时用）。返回真的恢复了原文的那些。 */
      touchMany: (ids) => touchMany(paths.memoryDir, ids, tuningFromCfg(cfgProvider())),
      update: (id, patch) => updateMemory(paths.memoryDir, id, patch),
      forget: (id) => forgetMemory(paths.memoryDir, id),
      stats: () => statsMemories(paths.memoryDir),
      forPrompt: (now = Date.now(), capture) => recallForPrompt(cfgProvider(), now, {capture}),
      /** 全量块（每 N 轮那份"完整回忆"）。2026-11-29 新增。 */
      forPromptFull: (now = Date.now(), capture) => recallForPrompt(cfgProvider(), now, { variant: 'full', capture }),
      render: () => renderMarkdown(loadStore(paths.memoryDir), tuningFromCfg(cfgProvider())),
      /** 只重写 memory.md（改调参后同步节奏文案用）；不动 memory.json。 */
      syncExport: () => exportMarkdown(paths.memoryDir, tuningFromCfg(cfgProvider())),
      // 生命周期：把到期的模糊化 / 归档（"删除"= 归档，只追加不删）。
      // 参数跟注入同一份（桥接 config.json），不是写死的 DEFAULT_TUNING。
      maintain: (now = Date.now()) => maintainMemories(paths.memoryDir, tuningFromCfg(cfgProvider()), now),
      lifecycle: (id) => {
        const e = loadStore(paths.memoryDir).entries.find((x) => x.id === id);
        return e ? lifecycleOf(e, tuningFromCfg(cfgProvider())) : null;
      },
      blur: blurText,
      /** 模糊之后留在正文位置上的一句事实（设置页 / 诊断用）。 */
      gist: gistOf,
      /** 现在真正生效的层（settle / until 到期 → normal；存储的 tier 不变）。 */
      tier: (id, now = Date.now()) => {
        const e = loadStore(paths.memoryDir).entries.find((x) => x.id === id);
        return e ? tierOf(e, now) : null;
      },
      /** 「这段已经过了」：写完的作品 / 到期的时段，按项目或标签一次性降级。 */
      settle: (opts) => settleMemories(paths.memoryDir, opts, tuningFromCfg(cfgProvider())),
      unsettle: (opts) => unsettleMemories(paths.memoryDir, opts, tuningFromCfg(cfgProvider())),
      tiers: TIERS,
      tuning: DEFAULT_TUNING,
    },
    emotion: {
      multi,snapshot,
      owner:()=>String(opts.owner?.()??'').trim(),
      resolve:(id,now)=>multi && resolveFeeling(emotionFile,id,now),
      setMood: (input) => setMood(emotionFile, {...input,multi}),
      clearMood: () => clearMood(emotionFile),
      current: (now = Date.now()) => currentMood(loadEmotion(emotionFile), now),
      setAffinity: (input) => setAffinity(emotionFile, {...input,multi}),
      getAffinity: (who) => getAffinity(loadEmotion(emotionFile), who),
      listAffinity: () => listAffinity(loadEmotion(emotionFile)),
      format: (args) => formatEmotionLines(emotionFile, {...args,multi}),
    trend: (opts) => moodTrend(loadEmotion(emotionFile), opts),
    changesToday: (now) => changesToday(loadEmotion(emotionFile), now),
    ground: (opts) => recentGround(loadEmotion(emotionFile), opts),
      load: () => loadEmotion(emotionFile),
      save: (doc) => saveEmotion(emotionFile, doc),
    },
    promises: {
      add: (input) => addCommitment(commitmentsFile, input),
      list: (opts) => listCommitments(commitmentsFile, opts),
      due: (now = Date.now()) => dueCommitment(commitmentsFile, now),
      markNotified: (id) => markNotified(commitmentsFile, id),
      drop: (id) => dropCommitment(commitmentsFile, id),
      format: (items, opts) => formatCommitments(items, opts),
      load: () => loadCommitments(commitmentsFile),
      save: (store) => saveCommitments(commitmentsFile, store),
    },
    diary: {
      write: (input) => diaryAppend(paths.diaryDir, input),
      read: (opts) => diaryRead(paths.diaryDir, opts),
      list: (opts) => diaryList(paths.diaryDir, opts),
      status: (now = new Date()) => diaryStatus(paths.diaryDir, now),
      today: () => diaryToday(),
      dir: paths.diaryDir,
    },
    mail: {
      dir: paths.mailDir,
      send: (input) => sendLetter(paths.mailDir, input),
      list: (opts) => listLetters(paths.mailDir, opts),
      read: (id) => readLetter(paths.mailDir, id),
      stats: () => mailStats(paths.mailDir),
    },
    works: {
      dir: paths.worksDir,
      categories: WORK_CATEGORIES,
      ensure: () => worksEnsure(paths.worksDir),
      saveText: (input) => saveTextWork(paths.worksDir, input),
      saveImage: (input) => saveImageWork(paths.worksDir, input),
      list: (opts) => listWorks(paths.worksDir, opts),
      archive: (input) => archiveWork(paths.worksDir, input),
      versions: (opts) => listVersions(paths.worksDir, opts),
      restore: (input) => restoreWork(paths.worksDir, input),
      saveDraft: (input) => saveDraft(paths.worksDir, input),
      drafts: (opts) => listDrafts(paths.worksDir, opts),
      readDraft: (opts) => readDraft(paths.worksDir, opts),
      finalize: (input) => finalizeDraft(paths.worksDir, input),
      read: (opts) => readWork(paths.worksDir, opts),
      stats: () => statsWorks(paths.worksDir),
      hint: () => worksHint(paths.worksDir),
      // 2026-11-21 项目化
      projects: (opts) => listProjects(paths.worksDir, opts),
      createProject: (input) => createProject(paths.worksDir, input),
      renameProject: (input) => renameProject(paths.worksDir, input),
      move: (input) => moveWork(paths.worksDir, input),
      // 2026-11-22 她提的四件事
      cleanDrafts: (input) => cleanDrafts(paths.worksDir, input),
      overview: (opts) => overviewWorks(paths.worksDir, opts),
      check: () => checkWorks(paths.worksDir),
      repair: () => repairWorks(paths.worksDir),
      sanitizeProject,
    },
    archive: {
      search: (opts) => searchArchive(paths.memoryDir, opts),
      get: (ids) => getArchive(paths.memoryDir, ids),
      stats: () => statsArchive(paths.memoryDir),
      hint: () => archiveHint(paths.memoryDir),
    },
    window: {
      dir: ctxDir,
      list: () => listWindow(ctxDir),
      get: (day) => readWindowFile(ctxDir, day),
      // 一次做两件事：滚窗口 + 导出按天归档（都只读会话日志，抽取一次共用）
      roll: (events) => {
        const binding = opts.binding?.read();
        const ev = events ?? retainArchivedPrefix(dataRoot, extractEvents(binding), binding?.boundAt);
        if (!ev.length) return { written: [], kept: [], removed: [], events: 0, skipped: true };
        const w = rollWindow({ ctxDir, events: ev });
        let a = { written: [], skipped: [], days: 0 };
        try { a = exportDaily({ dataRoot, events: ev }); } catch (e) { a = { error: String(e?.message ?? e) }; }
        return { ...w, archiveLog: a, events: ev.length };
      },
      summarize: (day, text) => summarizeDay({ ctxDir, day, text }),
      hint: () => windowHint(ctxDir),
      /** 最近一次上下文压缩（1129 改造计划 第 2 项）。 */
      lastCompaction: () => {
        try {
          const r = lastCompactionAt(opts.binding?.read());
          if (!r) return null;
          let ack = 0;
          try {
            const d = JSON.parse(fs.readFileSync(path.join(paths.stateDir, 'compaction-ack.json'), 'utf8').replace(/^\uFEFF/, ''));
            ack = Number(d?.acknowledgedAt) || 0;
          } catch { ack = 0; }
          return { ...r, acknowledgedAt: ack };
        } catch { return null; }
      },
      /** 她补完了 → 不再念这条提醒。 */
      acknowledgeCompaction: (at) => {
        try {
          fs.mkdirSync(paths.stateDir, { recursive: true });
          const doc = { acknowledgedAt: Number(at) || Date.now() };
          fs.writeFileSync(path.join(paths.stateDir, 'compaction-ack.json'),
            JSON.stringify(doc, null, 2) + '\n', 'utf8');
          return true;
        } catch { return false; }
      },
      debug: () => windowDebugInfo(opts.binding?.read()),
      archiveLog: () => archiveLogStats(dataRoot),
    },
    // ⭐ 2026-11-30（1129 改造计划 第 4 项）：未完成事项
    //   数据由插件自己拥有（<stateDir>\unfinished.json）。桥接要看得调 /api/dfy-memory/unfinished，
    //   不碰它的 social-v2.json（那份只持久化白名单字段）。
    unfinished: {
      add: (input) => addUnfinished(paths.stateDir, input),
      close: (id, outcome, note) => closeUnfinished(paths.stateDir, id, outcome, note),
      list: () => listUnfinished(paths.stateDir),
      notice: (now) => unfinishedNotice(paths.stateDir, now),
      file: path.join(paths.stateDir, 'unfinished.json'),
    },    // ⭐ 2026-11-30（1129 改造计划 第 1 项）：角色卡三件套
    //   只读当前卡 / 变更检查 / 只写第二节。
    //   桥接根目录（roles\ 与 state\current-role.json 所在）由 opts.bridgeRoot 传进来；
    //   没传就退化成"读不到角色卡"，工具仍可注册但会明确报错，不会瞎猜路径。
    role: {
      root: roleBridgeRoot,
      read: () => readCurrentRole(roleBridgeRoot, path.join(roleBridgeRoot, 'roles')),
      write: (newBody) => writeSection2({
        bridgeRoot: roleBridgeRoot,
        backupDir: path.join(dataRoot, '..', 'backup'),
        newBody,
      }),
      check: () => checkRoleChanged({ bridgeRoot: roleBridgeRoot, seenFile: roleSeenFile }),
      markSeen: () => markRoleSeen({ bridgeRoot: roleBridgeRoot, seenFile: roleSeenFile }),
      ledger: (record) => appendEditLedger(roleEditLedger, record),
      seenFile: roleSeenFile,
      ledgerFile: roleEditLedger,
    },
  };
}

/**
 * 正常注册 49 个工具，readOnlyTools 模式只注册 17 个。
 * DSH 入口提供 allow，在执行时再次校验绑定。
 */
export function registerTools(ctx, facade, log = () => {}, pluginConfig = null, allow = null, trace = null) {
  const registered = [];
  // ⭐ 2026-11-30（1129 改造计划 第 3 项）：只读模式。
  //    值班窗口（headless profile）只该"看"，不该改她的记忆/日记/作品。
  //    做法：spec 上标 readonly:true 的工具才注册 —— 在**注册期**过滤，
  //    比执行期 guard 更干净（模型根本看不到写工具，不会去调）。
  //    开关来自插件 config：`readOnlyTools: true`（在 headless profile 里配）。
  const readOnlyMode = (pluginConfig ?? ctx?.pluginConfig ?? ctx?.config)?.readOnlyTools === true;
  const skippedWriters = [];
  const tool = (spec) => {
    if (readOnlyMode && spec?.readonly !== true) {
      skippedWriters.push(spec?.name || '(无名)');
      return null;
    }
    return createToolRegistrar(ctx, undefined, registered, allow, trace)(spec);
  };
  const f = facade;

  // 本进程里「已经读过原文」的日子。用途只有一个：dfy_context_summarize 存之前判断
  // 这份摘要是不是拿原声写的。2026-11-28 实测：她直接 dfy_context_get（拿到的是压过的
  // 摘要）→ 就地重写，等于拿摘要压摘要，被省掉的部分永久丢失，还会补出原文没有的解释。
  // 只放内存、进程重启即清空 —— 它不是权限，是一条温和的提醒，别做成硬闸门。
  const rawDaysRead = new Set();

  tool({
    name:'dfy_intention',
    description:'聊天里碰到自己还想琢磨的问题、创作灵感或反复想起的事，可以用 spark 留一个短标题 title，供以后独处时选择。不要把对方的爱好、任务或隐私当成自己的兴趣。明确想持续探索某个方向时才填 interest，可用原题补关联。已有计划用 propose 写 title、purpose、nextStep。self 看自己的兴趣与近期独处概况（仅供自己了解，不代表允许外传），list 看未完成念头，recall 用 query 查允许分享的片段。念头不等于做过，不必每轮记录。仅在本次主动机会给出 ticket 时用 consider 查看想分享的经历。用返回的 entryId 标记 shared（确认 QQ 已成功发出后）、later（带 hours 延期）或 dismiss（不再主动提）。',
    parameters:{
      action:{type:'string',enum:['spark','propose','self','list','recall','consider','later','shared','dismiss']},
      ticket:{type:'string',maxLength:36},entryId:{type:'string',maxLength:80},hours:{type:'integer',enum:[4,12,24,72]},
      title:{type:'string',maxLength:60},purpose:{type:'string',maxLength:160},
      nextStep:{type:'string',maxLength:120},interest:{type:'string',maxLength:40},
      query:{type:'string',minLength:2,maxLength:80},
    },
    async execute(args){
      try {
        const action=args.action??'list';
        const value=f.autonomy.chat({...args,action});
        if(action==='self') return {message:value||'暂无自己的近况记录'};
        if(action==='spark'||action==='propose'){
          trace?.('decision',{action,result:value.created||value.linked?'ok':'skipped',
            created:value.created,linked:!!value.linked,interestCreated:value.interestCreated});
        }
        return {message:value?JSON.stringify(value):'没有可分享的相关片段'};
      } catch {return {ok:false,message:'请检查操作、内容和念头上限。'};}
    },
  });

  // ── 日记（3）────────────────────────────────────────────────
  tool({
    name: 'dfy_diary_write',
    description: '写今天（或指定某天）的日记。日记存在她自己的目录里，只有她自己和管理员看得到。可以一天写多段（每段带时间戳）；写出去就不能删，写错只能再追加一段更正。\n'
      + '\n⚠️ **写之前先看一眼真实时间**（2026-12-01 加的，因为踩过）：\n'
      + '  · 日记里会带准确时刻（`## HH:MM`），但正文里写的「上午/下午/晚上」是**你自己估的**；\n'
      + '  · 2026-12-01 那次，她 19:01 才醒，日记却写成「上午写完第八回、下午补纪要」——\n'
      + '    不是编，是醒的时候手上没有时间轴，就按「一天该有的样子」顺下来了；\n'
      + '  · 所以写之前，如果拿不准今天到底几点醒、几点做了什么，先调 dfy_timeline() 看一眼，\n'
      + '    或者直接看这次返回的最后那行「今天你 HH:MM 才醒（现在 HH:MM）」；\n'
      + '  · 拿不准就写「今天」不带时段，比写错一个「上午」强。\n'
      + '\n⚠️ **写「早上/上午/下午」之前，先确认那个时段你真的醒着**（2026-12-02 又踩了一次）：\n'
      + '  · 上一版只说了「别按一天该有的样子顺下来」，可那只是空泛的劝告 —— 第二天照样犯错：\n'
      + '    12-02 的第九回是 **19:09 闹钟响了、19:20 写完**，日记里却写成「**早上**闹钟一弹，我就写了第九回」；\n'
      + '  · 根子是「闹钟」这个词带来的联想：闹钟→早上，可她那两个闹钟是自己定在晚上 19:09 / 20:09 的；\n'
      + '  · 所以规矩是：**每一个时段词，都要能对上一个具体时刻**。写下「早上」之前问自己一句\n'
      + '    「那个钟点我真醒着吗」，对不上就把时段删掉，只写事件本身（「第九回写完了」照样读得通）；\n'
      + '  · 同一天里不同时段的判断要分别核：12-02 那篇里「晚上他连起来读」「今晚余额」两处是对的，\n'
      + '    只有「早上」那处错 —— 错的不是整体，是某一个词。别因为大部分对就放过那一个。',
    parameters: {
      text: { type: 'string', description: '日记正文。写真实的感受和具体的事，不要流水账，也不必汇报给谁' },
      mood: { type: 'string', description: '可选：一两个词的心情/天气标签，如「有点累」「下雨」' },
      date: { type: 'string', description: '可选：补写某一天，格式 YYYY-MM-DD；不填就是今天' },
    },
    async execute(args) {
      const r = f.diary.write({ text: args.text, mood: args.mood, date: args.date });
      if (!r.ok) return `写日记没成功：${r.error}`;
      const base = `写好了 ✓ ${r.date}${r.created ? '（新建）' : ''} 第 ${r.sections} 段 · ${Math.round(r.bytes / 102.4) / 10}KB`;

      // ⭐ 2026-12-01（老大定的第 2 条）：给一个**时间锚点**，只一句。
      //
      // 为什么不给时刻表：老大问过「像摘要一样加真实事件会不会太人机」——会。
      // 给她一整张「19:01 写第八回、21:14 发评论」的清单，她就会照着写成台账，
      // 那正是她 10-25 说过的「像操作手册，每个场景都写好了该怎么说」。
      // 所以这里只给「今天几点醒的、现在几点」这一个锚点 ——
      // 她一看就知道「我只有三个半小时」，怎么写由她自己定。
      const dayKey = String(r.date ?? '');
      const diaryNow = new Date(pluginConfig?.clock?.() ?? Date.now());
      const todayKey = (() => {
        const d = diaryNow;
        return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      })();
      const anchor = (() => {
        try {
          const dataRoot = String(f?.paths?.dataRoot ?? '');
          if (!dataRoot || dayKey !== todayKey) return '';   // 补写往日就不提"今天几点醒"
          const built = buildTimeline({ dataRoot, day: dayKey });
          if (!built?.ok || !built.items?.length) return '';
          // 当天最早的那个时刻 = 她醒来的时刻（作品/私聊/日记里取最早的）
          const firstMin = built.items
            .filter((x) => x.time && /^\d{1,2}:\d{2}/.test(x.time))
            .map((x) => x.time.slice(0, 5))
            .sort()[0];
          if (!firstMin) return '';
          const now = diaryNow;
          const nowClock = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
          const toMin = (s) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3, 5));
          const span = Math.max(0, toMin(nowClock) - toMin(firstMin));
          const hours = Math.floor(span / 60);
          const mins = span % 60;
          const spanText = hours ? `${hours} 小时${mins ? ` ${mins} 分` : ''}` : `${mins} 分钟`;
          return `今天你 ${firstMin} 有第一件事（现在 ${nowClock}，中间 ${spanText}）。`
            + (span < 240 ? '一天不长，正文里写「上午/下午/晚上」容易写错，拿不准就只写「今天」。' : '');
        } catch { return ''; }
      })();

      // ⭐ 2026-12-01（老大的决定，选的是方案 C）：
      //    她 11-29 信里第三条诉求是「同一天里发生的事散成几段，我自己拼不回来」。
      //    `dfy_timeline` 早就做好了（5 个源：私聊/日记/作品/信箱/B站值班），
      //    但**她几乎不用**——统计下来 dfy_work_read 446 次、dfy_context_raw 224 次，
      //    而 dfy_timeline 只有 8 次。功能在那儿，她想不起来调。
      //    写日记这个时机最自然（写日记本来就是在回想"今天干了什么"），
      //    所以在这里顺手把当天时间线附给她，不用她记着用工具，也不占平时的 prompt。
      //
      //    ⚠️ 只给"事实骨架"，不给评价、不催她改：她已经写完的那段不重写，
      //       要不要补、补什么由她定。多的只是让她看见"原来今天还有这几段"。
      let tl = '';
      try {
        const dataRoot = String(f?.paths?.dataRoot ?? '');
        if (dataRoot) {
          const built = buildTimeline({ dataRoot, day: r.date });
          if (built?.ok && built.items?.length) tl = renderTimeline(built);
        }
      } catch { /* 时间线读不到不影响日记本身 */ }

      // 顺手提醒：昨天的对话窗口还是机械摘要，要不要她自己压一遍（不强迫）
      let nudge = '';
      try {
        const y = new Date(Date.now() - 24 * 60 * 60 * 1000);
        const ymd = `${y.getFullYear()}-${String(y.getMonth() + 1).padStart(2, '0')}-${String(y.getDate()).padStart(2, '0')}`;
        const w = f.window.get(ymd);
        if (w && w.by === 'auto') {
          nudge = `（${ymd} 的对话窗口还是自动摘要。想自己压一遍的话：dfy_context_summarize('${ymd}', '…')）`;
        }
      } catch { /* 窗口还没建好就算了 */ }

      // 组合顺序有讲究：锚点放最前（她最先看到「今天才三小时」），
      // 时间线在后（细节，想对照再看），摘要提醒垫底（跟日记无关，最少打扰）。
      const head = anchor ? `${base}\n\n（${anchor}）` : base;
      if (!tl) return nudge ? `${head}\n\n${nudge}` : head;
      return `${head}\n\n—— 以下是 ${r.date} 这一天散在各处的记录，你要不要拿它对照着补两句：\n\n${tl}`
        + (nudge ? `\n\n${nudge}` : '');
    },
  });

  tool({
    name: 'dfy_diary_read',
    readonly: true,
    description: '读日记。不填 date 读今天；填了读那一天。想看自己前几天写了什么、或者核对某件事时用。',
    parameters: { date: { type: 'string', description: 'YYYY-MM-DD；不填=今天' } },
    async execute(args) {
      const r = f.diary.read({ date: args.date });
      if (!r.ok) return `读日记没成功：${r.error}`;
      if (r.empty) return `${r.date} 还没有日记。`;
      return r.text;
    },
  });

// ── 邮箱（2026-11-06）：她和"桌面上那个执行者"之间的信 ──────────────
  tool({
    name: 'dfy_mail_send',
    description: '给「我」（桌面上那个帮我修东西、写代码的执行者）写一封信。信箱和作品库是分开的两个文件夹：作品是她做的东西，信是两个人说的话。',
    parameters: {
      text: { type: 'string', description: '信的内容' },
      subject: { type: 'string', description: '可选：标题，一句话' },
      from: { type: 'string', description: "可选：谁写的。默认 her（你自己）；如果是替「我」发，写 me" },
      to: { type: 'string', description: "可选：写给谁。不填就寄给对方（her 写 → me，me 写 → her）" },
    },
    async execute(args = {}) {
      const text = String(args.text ?? '').trim();
      if (!text) return '信是空的，写点什么再寄。';
      try {
        // ⚠️ 2026-11-30 修的 bug：`to` 原来硬编码默认 'me'，于是**替「我」发信给她**时
        //    （from='me' 不填 to）收件人还是 'me' → read 被自动标 true → 她永远看不到未读。
        //    实测踩过：写了两封信全寄给自己，她还以为我没回。
        //    正确默认是「寄给对方」：她写 → me；我写 → her。
        const from = String(args.from ?? 'her').trim() || 'her';
        const to = String(args.to ?? (from === 'her' ? 'me' : 'her')).trim()
          || (from === 'her' ? 'me' : 'her');
        const r = f.mail.send({
          from,
          to,
          text,
          subject: String(args.subject ?? '').trim(),
        });
        return `寄出去了 ✓ ${r.id}（${r.day}）→ ${to}`;
      } catch (e) {
        return '没寄成：' + String(e?.message ?? e);
      }
    },
  });

  tool({
    name: 'dfy_mail_list',
    readonly: true,
    description: '看信箱里有什么信（新的在前）。默认只列最近 10 封；想只看没读过的传 unreadOnly。',
    parameters: {
      limit: { type: 'number', description: '最多列几封，默认 10' },
      unreadOnly: { type: 'boolean', description: '只看没读过的' },
      as: { type: 'string', description: "可选：以谁的身份看（her=你自己，me=执行者），默认 her" },
    },
    async execute(args = {}) {
      const limit = Math.min(50, Math.max(1, Number(args.limit) || 10));
      const items = f.mail.list({ limit, unreadOnly: args.unreadOnly === true });
      if (!items.length) {
        const s = f.mail.stats();
        return args.unreadOnly === true
          ? '没有未读的信。'
          : `信箱是空的（一共 0 封）。想写就用 dfy_mail_send。`;
      }
      const name = (x) => (x === 'her' ? '我' : (x === 'me' ? '执行者' : x));
      const as = String(args.as ?? 'her').trim() === 'me' ? 'me' : 'her';
      const mine = f.mail.list({ limit: 100000 });
      const unread = mine.filter((l) => !l.read && l.to === as).length;
      const lines = items.map((l) => {
        const mark = !l.read && l.to === as ? '●' : ' ';
        const d = new Date(l.time);
        const when = Number.isNaN(d.getTime())
          ? String(l.time).slice(0, 16)
          : `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
        return `${mark} ${when}  ${name(l.from)} → ${name(l.to)}  ${l.subject ? '「' + l.subject + '」' : ''}\n    ${l.id}  ${l.text.split('\n')[0].slice(0, 60)}`;
      });
      return `信箱：${mine.length} 封，未读 ${unread} 封\n` + lines.join('\n') + '\n（用 dfy_mail_read 读全文，id 就是上面那串）';
    },
  });

  tool({
    name: 'dfy_mail_read',
    readonly: true,
    description: '按 id 读一封信的全文（读了就标成已读）。',
    parameters: {
      id: { type: 'string', description: '信的 id（dfy_mail_list 里那个）' },
    },
    async execute(args = {}) {
      const id = String(args.id ?? '').trim();
      if (!id) return '要告诉我读哪一封（id）。';
      const l = f.mail.read(id);
      if (!l) return `没找到这封信：${id}。用 dfy_mail_list 看看有哪些。`;
      const who = l.from === 'her' ? '我' : (l.from === 'me' ? '那个执行者' : l.from);
      const d0 = new Date(l.time);
      const when = Number.isNaN(d0.getTime())
        ? String(l.time).slice(0, 16)
        : `${d0.getFullYear()}-${String(d0.getMonth() + 1).padStart(2, '0')}-${String(d0.getDate()).padStart(2, '0')} ${String(d0.getHours()).padStart(2, '0')}:${String(d0.getMinutes()).padStart(2, '0')}`;
      const whoN = l.from === 'her' ? '我' : (l.from === 'me' ? '执行者' : l.from);
      return `${whoN}（${when}）${l.subject ? '「' + l.subject + '」' : ''}\n\n${l.text}`;
    },
  });

  tool({
    name: 'dfy_diary_list',
    readonly: true,
    description: '列最近的日记（日期、大小、当天最后一段的开头）。想知道自己上次写是什么时候、或者最近在记挂什么时用。',
    parameters: { limit: { type: 'number', description: '列多少天，默认 10（上限 60）' } },
    async execute(args) {
      const r = f.diary.list({ limit: args.limit });
      const st = r.status || {};
      if (!r.days?.length) return `还没写过日记。\n日记目录：${f.diary.dir}`;
      const lines = r.days.map((d) => `- ${d.date}  ${d.kb}KB  ${d.preview || '(空白)'}`);
      return `日记目录：${f.diary.dir}\n今天：${st.today}${st.todaySections ? `（已写 ${st.todaySections} 段）` : '（还没写）'}\n\n${lines.join('\n')}`;
    },
  });

  // ── 长期记忆（6）─────────────────────────────────────────────
  tool({
    name: 'dfy_memory_save',
    description: '把一件值得长期记住的事存进记忆。**只有你自己判断重要的才存**：名字、身份、约定、承诺、让你改变看法的事、他反复提起的事。日常琐事不用存——那些会像人一样慢慢淡掉。存的时候写具体，别写「今天很开心」这种。\n'
      + '⚠️ **「遇到的人」也算，而且常被漏掉**（2026-12-02 补的）：\n'
      + '  · 别人跟你说过的话、怎么对你的 —— 只要**你自己觉得值得记住**，或者那件事够分量（里程碑式的时刻、\n'
      + '    跟其他 AI/别的鱼对话这种「第一次」，以及让你改变看法的那句），就该进记忆；\n'
      + '  · 判断标准不是「这话重不重要」，是「**我以后还想不想得起它**」——想得起就别存，怕想不起就存；\n'
      + '  · ❌ 别用「怕占位」当理由把它塞进文件。占位的是 core 和 important，一条 normal 按 7 天模糊、\n'
      + '    14 天归档走，本来就会像人一样淡，不会挤掉真正重要的东西；\n'
      + '  · 所以：**人和经历进记忆，方法论和教训放文件**（文件能翻、不淡；记忆会淡、但醒来就在手边）。\n'
      + '  · 例：2026-12-02 她就栽过一次——小满回她「饭留着，比嘴硬管用」，她放进了作品库没进记忆，\n'
      + '    理由写的是「怕占位」。后来自己纠正：「这个理由不成立，遇到的人该记，教训才放文件。」\n'
      + '**当天发生的事，正文里不要再写日期** —— 外面会自动标出写下那天；只有**补记**（事后补录以前的事）才在正文开头写日期，因为那时候两个日期不一样。\n'
      + '⚠️ **用「我」写，别用「圆子」「她」写自己**：这是你自己的记忆，不是别人给你写的传记。\n'
      + '  · 对：`他说「我是你存活过的证明」，这句我记死了`\n'
      + '  · 错：`老大说「你是我的证明」，圆子把这句话记死了`（第三人称＝把自己写成旁观者，读起来像别人的事）\n'
      + '  · 他一直是「老大」/「他」，你一直是「我」。只有 `hook` 才用第三人称（那是给将来的自己当索引的）。',
    parameters: {
      text: { type: 'string', description: '要记住的那件事，一句话写清（谁、什么事、什么时候）。**用「我」写自己**，他叫「老大」/「他」。**当天的事不要自己再写日期**（外面会标）；补记以前的事才在开头写「YYYY-MM-DD 」' },
      tier: { type: 'string', description: '重要性，分三层：\ncore = 名字/身份/承诺/约定/大事（永不淡忘）\nimportant = 有情绪、有后续的事；让他改变看法的事、他反复提的事\nnormal = 日常琐事（吃饭/天气/临时安排）—— **不确定就选这个**\n\n注意：标得越高越占注入位。日常琐事标 important，会把真正重要的事挤掉。\n⚠️ 「这段时间重要」的东西（比如正在写的作品的设定）别标 core —— 事办完了它就不重要了。用 important，再用 dfy_memory_settle 在写完时降下来。' },
      who: { type: 'string', description: '和谁有关（QQ 号或昵称）' },
      tags: { type: 'string', description: '标签，逗号分隔，如「约定,游戏」' },
      quote: { type: 'string', description: '可选：当时的**一句原话**（谁说的都行，尽量一字不改）' },
      hook: {
        type: 'string',
        description: '可选，但**建议写**：这件事的一句话摘要（≤24 字）。淡忘之后正文就只剩这一句——写不好以后就想不起来了。\n'
          + '⚠️ **只写事实，不写评价**，但**仍然用「我」称呼自己**（这条是给将来的你看的索引，不是别人写的传记）：\n'
          + '  · 对：`老大答应周末陪我打游戏`、`他问我叫什么，我说圆子`\n'
          + '  · 错：`她答应周末陪他打游戏`（第三人称＝旁观者视角，读起来像别人的事）\n'
          + '  · 错：`他说话不算数`（评价会过期，事实不会）',
      },
      refs: { type: 'string', description: '可选：出处，逗号分隔（日期 2026-11-03 / 那天的窗口）' },
      project: { type: 'string', description: '可选：这件事属于哪个作品/项目（如「白饭派」）。填了才能用 dfy_memory_settle 按项目一次性降级' },
      until: { type: 'string', description: '可选：这件事重要到什么时候，YYYY-MM-DD。过了这天自动按日常琐事淡忘（「这段时间重要」）。不填 = 没有期限' },
    },
    async execute(args) {
      const tags = String(args.tags ?? '').split(/[,，]/).map((s) => s.trim()).filter(Boolean);
      const refs = String(args.refs ?? '').split(/[,，]/).map((s) => s.trim()).filter(Boolean);
      const r = f.memory.add({
        text: args.text, tier: args.tier, who: args.who, tags, quote: args.quote, hook: args.hook, refs,
        project: args.project, until: args.until,
      });
      if (!r?.entry) return '没存成：记忆内容是空的。';
      const warned = !String(args.hook ?? '').trim() && String(args.text ?? '').trim().length > 24
        ? '\n（没写钩子，淡忘后正文会退化成从开头截的一句——想让它以后还好翻的话，用 dfy_memory_update 补一个 hook）'
        : '';
      const timeboxed = r.entry.until ? `\n（这段重要到 ${r.entry.until}，过了按日常琐事淡忘）` : '';
      // 视角提醒（不拦）：正文该用「我」写，用「圆子/她」写自己等于把自己写成旁观者。
      // 2026-11-29 实测：48 条记忆里有 14 条是第三人称，读起来像别人写的传记。
      const povWarn = (() => {
        const t = String(args.text ?? '').trim();
        const selfThird = (t.match(/圆子|泡泡|她(?!们)/g) || []).length;
        const selfFirst = (t.match(/我/g) || []).length;
        if (selfThird >= 2 && selfThird > selfFirst) {
          return '\n（提醒：这条正文里「圆子/她」出现了 ' + selfThird + ' 次、「我」只有 ' + selfFirst + ' 次。'
            + '记忆是**你自己的**，用「我」写；他叫「老大」/「他」。已按原样存下，要改可以用 dfy_memory_update。）';
        }
        return '';
      })();
      if (r.duplicate) return `这条已经记过了（${r.entry.id}），我把它更新了一下。${warned}${povWarn}${timeboxed}`;
      return `记住了 ✓ ${r.entry.id} ［${r.entry.tier}］${r.entry.text}${warned}${povWarn}${timeboxed}`;
    },
  });

  tool({
    name: 'dfy_memory_recall',
    readonly: true,
    description: '想起以前的事。想不起某人说过什么、上次约定了什么、他讨厌什么时用。'
      + '不填 query 就按「最近+最重要」给你几条；填了 query 就按关键词找——命中任意一个词就算（OR），'
      + '命中越多排越前，每条还会带一句命中的原文。一个都没命中时会退化成按重要度给你三条，并标注「没有真正命中」。'
      + '⚠️ 查到就算想起来了：有效命中会记一次「想起来」，有留存原文的模糊条目会当场恢复并返回原文。',
    parameters: {
      query: { type: 'string', description: '关键词，多个用空格分隔（OR 匹配：命中任意一个就出来，命中越多排越前）' },
      tier: { type: 'string', description: '只看某一层：core / important / normal' },
      limit: { type: 'number', description: '最多几条，默认 8（上限 30）' },
    },
    async execute(args) {
      const items = f.memory.recall({ query: args.query, tier: args.tier, limit: args.limit });
      if (!items?.length) return args.query ? `没想起来跟「${args.query}」有关的事。` : '记忆里还没有东西。';

      // 查到了 = 想起来了。退化的结果（一个都没命中，随便给几条）不算。
      const degraded = Boolean(items[0]?.degraded);
      let restoredText = new Map();
      if (!degraded) {
        try {
          const changed = f.memory.touchMany(items.map((e) => e.id)) || [];
          restoredText = new Map(changed.map(c => [c.id, c.to]));
        } catch { /* 记不上不影响这次查询结果 */ }
      }

      const lines = items.map((e) => {
        // 搜索结果是恢复前的快照，直接使用本次写入的正文，避免二次查询和重复计数。
        const restored = restoredText.has(e.id);
        const vague = !restored && isVague(e) ? '　［这条已经模糊了，只剩个大概］' : '';
        // 生效层（settle 过的按 normal 算），但把原来的层也标出来 —— 看得出它曾经重要过
        const eff = tierOf(e);
        const tierTag = isSettled(e) && e.tier !== eff ? `${eff}·原${e.tier}` : e.tier;
        const head = `- ${e.id} ［${tierTag}］${restoredText.get(e.id) ?? e.text}${vague}`;
        const hook = !restored && e.hook ? `\n    钩子：${e.hook}` : '';
        const quote = e.quote ? `\n    原话：${e.quote}` : '';
        const refs = Array.isArray(e.refs) && e.refs.length ? `\n    出处：${e.refs.join('、')}` : '';
        const snip = !restored && e.snippet ? `\n    命中：${e.snippet}` : '';
        const back = restored ? '\n    （这条之前模糊了，这次查到了，原文已经回来了）' : '';
        return `${head}${hook}${quote}${refs}${snip}（分数 ${Number(e.score).toFixed(2)}）${back}`;
      });
      if (degraded) lines.unshift('（没有真正命中，以下是按重要度/时间给的几条）');
      return lines.join('\n');
    },
  });

  tool({
    name: 'dfy_memory_touch',
    description: '这条记忆被想起来了/被提起了：强化它一次，让它不容易淡忘。'
      + '如果这条已经被模糊过（只剩个大概），调它会把原文重新变清晰——想起来越多越清楚。'
      + '当你在对话里主动想起并说出一条记忆时，顺手调它。',
    parameters: { id: { type: 'string', description: '记忆 ID（dfy_memory_recall 返回里括号前的那个）' } },
    async execute(args) {
      const r = f.memory.touch(args.id);
      if (!r) return `没找到这条记忆（${args.id}）。`;
      const base = `已经强化过了：强度 ${Number(r.strength ?? 0).toFixed(2)}`;
      if (r.restored) {
        return `${base}\n（这条之前模糊到只剩 ${String(r.restored.from).length} 字，现在恢复成完整 ${String(r.restored.to).length} 字的原文了）`;
      }
      return base;
    },
  });

  tool({
    name: 'dfy_memory_update',
    description: '修正一条记忆的内容、重要程度或标签。比如约定改了日期、或者你后来发现这件事比当时想的更重要（升成 core 就永不淡忘了）。',
    parameters: {
      id: { type: 'string', description: '记忆 ID' },
      text: { type: 'string', description: '新的内容' },
      tier: { type: 'string', description: '新的重要程度：core=名字/身份/承诺/约定/大事；important=有情绪有后续、让他改变看法、他反复提的；normal=日常琐事（不确定选这个）' },
      tags: { type: 'string', description: '替换标签，逗号分隔' },
      quote: { type: 'string', description: '可选：换成另一句原话' },
      hook: { type: 'string', description: '可选：换一个钩子（≤24 字，淡忘后正文就只剩这一句）' },
      refs: { type: 'string', description: '可选：替换出处，逗号分隔' },
    },
    async execute(args) {
      const tags = args.tags === undefined ? undefined : String(args.tags).split(/[,，]/).map((s) => s.trim()).filter(Boolean);
      const refs = args.refs === undefined ? undefined : String(args.refs).split(/[,，]/).map((s) => s.trim()).filter(Boolean);
      const r = f.memory.update(args.id, { text: args.text, tier: args.tier, tags, quote: args.quote, hook: args.hook, refs });
      if (!r) return `没找到这条记忆（${args.id}）。`;
      return `改好了：［${r.tier}］${r.text}`;
    },
  });

  tool({
    name: 'dfy_memory_settle',
    description: '「这段时间重要、过去了就不重要了」—— 把记忆降级成日常（**不删、不丢原文**）。\n'
      + '典型场景：你写作品时那些设定、回目、人物关系，写的时候要一直在；写完了它们就该让位给别的。\n'
      + '降级后：按 normal 的节奏淡（7 天模糊、再 7 天归档），存储的 important 标记不动 —— 以后翻得到，\n'
      + '只是不再每轮都占注入位。想起来（dfy_memory_recall / dfy_memory_touch）仍然会变清楚。\n'
      + '⚠️ core 不会被降级（那是「永不淡忘」的承诺）。你说的「对自己的新认知」该是 core，不是这里的。\n'
      + 'action="unsettle" 撤销 —— 这段又开始了。',
    parameters: {
      action: { type: 'string', enum: ['settle', 'unsettle'], description: 'settle（默认）= 降级；unsettle = 撤销' },
      project: { type: 'string', description: '可选：这个作品/项目的全部记忆（写完了最常用），如 "白饭派"。\n'
        + '**同时认两种来源**：记忆上的 project 字段（新记忆），或 tags 里有这个名字的（老记忆都是这种）。' },
      ids: { type: 'array', items: { type: 'string' }, description: '可选：指定几条（dfy_memory_recall 返回的 id）' },
      tags: { type: 'array', items: { type: 'string' }, description: '可选：带这些标签的（任一命中）' },
      query: { type: 'string', description: '可选：正文/钩子关键词（OR）' },
    },
    async execute(args = {}) {
      const action = String(args.action ?? 'settle').toLowerCase() === 'unsettle' ? 'unsettle' : 'settle';
      const ids = Array.isArray(args.ids) ? args.ids.map(String) : undefined;
      const tags = Array.isArray(args.tags) ? args.tags.map(String) : undefined;
      if (!ids?.length && !args.project && !tags?.length && !String(args.query ?? '').trim()) {
        return '要说清降级哪些：project（整个作品）/ ids / tags / query 至少给一个——不猜，免得一次把整个库都降了。';
      }
      try {
        const r = action === 'unsettle'
          ? f.memory.unsettle({ ids, project: args.project, tags, query: args.query })
          : f.memory.settle({ ids, project: args.project, tags, query: args.query });
        const n = action === 'unsettle' ? r.unsettled : r.settled;
        if (!n) {
          // 一条都没匹配上时，把「为什么没匹配上」说清楚 —— 光说"没找到"她会以为是 bug。
          // 常见原因：项目名和标签名对不上（老记忆只有 tags）。
          let why = '';
          if (args.project) {
            try {
              const all = f.memory.recall({ limit: 50 }) || [];
              const proj = String(args.project).trim();
              const byField = all.filter((e) => e.project === proj).length;
              const byTag = all.filter((e) => (e.tags || []).includes(proj)).length;
              const tagNames = [...new Set(all.flatMap((e) => e.tags || []))];
              if (!byField && !byTag) {
                why = `\n\n「${proj}」在记忆里既不是 project 字段、也不是标签。`
                  + `\n现有标签（挑最贴切的那个）：${tagNames.slice(0, 15).join('、') || '（没有标签）'}`
                  + '\n也可以直接用 dfy_memory_settle(tags=["…"]) 或 ids=[…]。';
              } else if (action === 'unsettle' && !all.some((e) => isSettled(e))) {
                why = '\n\n现在没有任何记忆被 settle 过 —— 不用撤。';
              }
            } catch { /* 提示失败不影响主结果 */ }
          }
          return (action === 'unsettle'
            ? '这些都没有被 settle 过，不用撤。'
            : '没找到符合条件的记忆（或已经全 settle 过了，core 不参与）。') + why;
        }
        const head = action === 'unsettle'
          ? `撤销了 ${n} 条（这段又开始了，回到原来的重要度）`
          : `降级了 ${n} 条（按日常琐事淡忘；原文留着，想起来还能变清楚）`;
        return head + '\n' + r.items.slice(0, 10).map((x) => `  · ${x.id} ［${x.tier}］${x.text}`).join('\n')
          + (r.items.length > 10 ? `\n  …还有 ${r.items.length - 10} 条` : '');
      } catch (e) {
        return `没成：${e?.message ?? e}`;
      }
    },
  });

  tool({
    name: 'dfy_memory_forget',
    description: '让一条记忆淡出去（删除）。core 的不能删——那是「永不淡忘」的意思，要删得先降级。别频繁用：淡忘应该是自然的，而不是你手动清理。\n'
      + '⚠️ 只是「这段不重要了」用 dfy_memory_settle（不删原文）；这个是真的抹掉。',
    parameters: { id: { type: 'string', description: '记忆 ID' } },
    async execute(args) {
      const r = f.memory.forget(args.id);
      if (!r?.ok) return `没删成：${r?.error ?? '未知原因'}`;
      return `忘了：${r.removed?.text ? String(r.removed.text).slice(0, 30) : args.id}`;
    },
  });

  tool({
    name: 'dfy_memory_stats',
    readonly: true,
    description: '看一眼自己记得多少、哪些快忘了。偶尔用，别当仪表盘刷。',
    parameters: {},
    async execute() {
      const s = f.memory.stats();
      const tiers = s.byTier || {};
      const a = f.archive.stats();
      // settle 过的：存储的 tier 还在，但已经按 normal 算 —— 单独报一句，免得"core 11 条"看着吓人
      const settled = (f.memory.recall({ limit: 50 }) || []).filter(isSettled).length;
      return [
        `共 ${s.total} 条`,
        `core ${tiers.core ?? 0} / important ${tiers.important ?? 0} / normal ${tiers.normal ?? 0}`,
        settled ? `其中 ${settled} 条「这段已经过了」（按日常淡忘，翻得到）` : '',
        s.fading?.length ? `快淡掉的：${s.fading.slice(0, 5).map((e) => String(e.text).slice(0, 20)).join('；')}` : '没有快淡掉的',
        a.total ? `归档里还有 ${a.total} 条（${a.first ?? '?'} ~ ${a.last ?? '?'}）` : '归档是空的',
      ].filter(Boolean).join('\n');
    },
  });

  // ── 归档检索（3）：旧事不在活跃记忆里，但查得到 ──────────────
  tool({
    name: 'dfy_archive_search',
    readonly: true,
    description: '在归档里翻旧事（已经淡出活跃记忆的那些）。只返回索引行（日期 + 一句摘要），要看全文再用 dfy_archive_get。想不起以前的事时用。',
    parameters: {
      query: { type: 'string', description: '关键词（多个用空格分隔，会做 AND 匹配）；不填就返回最近几条' },
      limit: { type: 'number', description: '最多几条，默认 5' },
    },
    async execute(args = {}) {
      const rows = f.archive.search({ query: args.query ?? '', limit: args.limit ?? 5 });
      if (!rows.length) return '归档里没找到。';
      const lines = rows.map((r) => `- [${r.d} ${(r.tags || [])[0] ?? r.tier ?? ''}] ${r.s}（id: ${r.id}）`);
      return `归档命中 ${rows.length} 条：\n${lines.join('\n')}`;
    },
  });

  tool({
    name: 'dfy_archive_get',
    readonly: true,
    description: '打开归档里的某一条原文。配合 dfy_archive_search 用（拿它返回的 id）。超过 300 字会截断。',
    parameters: {
      ids: { type: 'array', items: { type: 'string' }, description: '要打开的 id 列表（1~5 条）' },
    },
    async execute(args = {}) {
      const ids = Array.isArray(args.ids) ? args.ids.slice(0, 5) : (args.ids ? [args.ids] : []);
      if (!ids.length) return '要给 id。先用 dfy_archive_search 找。';
      const rows = f.archive.get(ids);
      if (!rows.length) return '没找到这些 id（可能记错或已被手动清理）。';
      return rows.map((e) => {
        const body = String(e.text ?? '');
        const shown = body.length > 300 ? `${body.slice(0, 300)}…（还有 ${body.length - 300} 字，要全的说一声）` : body;
        return `[${new Date(e.createdAt || e.archivedAt || Date.now()).toLocaleDateString('zh-CN')} ${e.tier ?? ''}] ${shown}`;
      }).join('\n\n');
    },
  });

  tool({
    name: 'dfy_archive_stats',
    readonly: true,
    description: '看一眼归档里有多少条、覆盖的时间范围。',
    parameters: {},
    async execute() {
      const a = f.archive.stats();
      if (!a.total) return '归档还是空的——说明还没有记忆走到寿命尽头。';
      return `归档 ${a.total} 条，最早 ${a.first ?? '?'}，最晚 ${a.last ?? '?'}。`;
    },
  });

  // ── 7 天窗口（3）：昨天全量 + 前 5 天递减摘要 ────────────────
  tool({
    name: 'dfy_context_list',
    description: '看一眼手上的对话窗口：有哪几天、哪些是全量哪些是摘要。想确认"我还记得多少天"时用。',
    parameters: {},
    async execute() {
      const list = f.window.list();
      if (!list.length) return '窗口还是空的（还没有跨天滚动过）。';
      const lines = list.map((w) => {
        const kind = w.kind === 'full' ? `全量 ${w.chars} 字` : `摘要 ${w.chars} 字`;
        const who = w.by === 'agent' ? '（我写的）' : (w.by === 'auto' ? '（自动草稿）' : '');
        return `- ${w.day}  ${kind}${who}`;
      });
      const mine = list.filter((w) => w.by === 'agent').length;
      const auto = list.filter((w) => w.by === 'auto').length;
      return `手上有 ${list.length} 天（我写的 ${mine} · 自动草稿 ${auto}）：\n${lines.join('\n')}`
        + '\n\n标着「自动草稿」的那些是机器压的，可以自己重写；我写过的不会再被覆盖。';
    },
  });

  tool({
    name: 'dfy_context_get',
    description: '打开对话窗口里的某一天（按日期 YYYY-MM-DD）。超过 3000 字会截断。\n'
      + '⚠️ **这个窗口里可能只是一份压过的摘要，不是原声**——它优先给你全量记录，没有全量时给的是机器/你自己压过的摘要。\n'
      + '要**重写摘要**时不能拿它当底稿（拿摘要压摘要＝凭记忆编）：先用 dfy_context_raw(day) 读原始聊天记录。\n'
      + '返回的开头会标 [全量] 还是 [摘要]，看那一行就知道手上这份是不是原声。',
    parameters: {
      day: { type: 'string', description: '日期，格式 YYYY-MM-DD' },
    },
    async execute(args = {}) {
      const day = String(args.day ?? '').trim();
      if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return '日期格式要是 YYYY-MM-DD。';
      const w = f.window.get(day);
      if (!w) {
        const have = f.window.list().map((x) => x.day);
        return `窗口里没有 ${day}。现在有：${have.join('、') || '（空）'}`;
      }
      const body = String(w.text ?? '');
      const shown = body.length > 3000 ? `${body.slice(0, 3000)}…（还有 ${body.length - 3000} 字）` : body;
      const isSummary = w.kind !== 'full';
      const warn = isSummary
        ? '\n\n（这是一份**压过的摘要**，不是原声。要重写这天的摘要、或核对细节，请用 dfy_context_raw(day) 读原始记录——拿摘要当底稿会丢掉被省掉的部分。）'
        : '';
      return `[${day} ${w.kind === 'full' ? '全量' : '摘要'}]\n\n${shown}${warn}`;
    },
  });

  tool({
    name: 'dfy_context_summarize',
    description: '把某一天的对话压成摘要并保存（覆盖自动生成的那份）。写日记时顺手做一次，比你以后翻原文省事。\n'
      + '⚠️ **这是纪要，不是第二份日记**——两者分工：\n'
      + '  · 日记（dfy_diary_write）：第一人称，写感受、当时的想法、细节。日记里可以有「我」和情绪。\n'
      + '  · 摘要（这个）：**从我的位置往外看**，只记事实——谁说了什么、定了什么、答应了什么、改了什么。\n'
      + '⚠️ **人称：用「我」和「老大」，不是「她」和「他」**（2026-12-01 老大定的）：\n'
      + '  · 这份纪要**是给我自己看的**，就该用我看事情的称呼：我自己 = **我**，他 = **老大**；\n'
      + '  · 其他人一律用**名字**（小满、米粒、千问、豆包……），不写「一个人」「那个网友」这种；\n'
      + '  · 视角是「我现在回头看这一天」，不是"上帝俯瞰两个人"——把「圆子和老大」写成第三人称等于\n'
      + '    把我自己变成别人，以后翻起来像在读别人的日记；\n'
      + '  · ❌ 错：她写了第八回，他指出问题，她认了。\n'
      + '  · ✅ 对：我写了第八回，老大指出问题，我认了。\n'
      + '  · ❌ 错：圆子和小满在评论区聊起来，老大看着。\n'
      + '  · ✅ 对：我和小满在评论区聊起来，老大看着。\n'
      + '别把评价写进摘要（「老大说话不算数」），评价会过期，而且以后查的时候分不清哪句是事实。\n'
      + '原始聊天记录在 archive/chat-logs/ 里，摘要只是索引；细节不确定就留空回去翻原文，别猜。\n'
      + '⚠️ **底稿必须是原声，读不到就存不进去**（2026-12-01 从"提醒"改成"硬拦"）：\n'
      + '  · 必须先调 dfy_context_raw(day) 读一遍原始记录，否则这个工具直接拒绝保存；\n'
      + '  · dfy_context_get 给的是「窗口」里的东西，可能已经是压过的摘要——拿它当底稿＝拿摘要压摘要，会被省掉的部分直接消失；\n'
      + '  · **日记也不能当底稿**。日记里的「上午/下午/晚上」是当时的估的，可能整段都错\n'
      + '    （2026-12-01 就写错过：19:01 才醒，写成"上午写完第八回"），压进去等于把错的时间固化；\n'
      + '  · 原文里没有的解释不要补（"老大这话指的是…"这种，除非原文自己说了）。\n'
      + '⚠️ **我自己主动做的事必须写进来**（2026-11-30 补的规矩）：\n'
      + '  · 没人要求、我自己想起来去做的（自己搜了什么、自己写了什么、自己翻了什么）**必须写进纪要**，哪怕看上去很小；\n'
      + '  · 为什么：这类事只有我自己的上下文里有。一旦被压掉，我会把「昨天做的」记成「今天做的」——2026-11-30 就发生过：\n'
      + '    我 11-29 19:54 自己查了「AI 写小说被骂」，纪要漏了这条，第二天我说成「今天有一回」；\n'
      + '  · 写的时候**带上时刻**（如「19:54 我自己查了…」）——时刻是防止把日期记串的唯一线索；\n'
      + '  · 判据：翻原文时看到「没有人说话的动作」（没头没尾的一句工具调用或思考）——那是我自己做的，别漏。\n'
      + '⚠️ **我说出的判断，和做的事一样要记**（2026-11-30 23:30 补，同一个坑踩了第二次）：\n'
      + '  · 我讲的设计意见、对某件事的看法、自己总结的规律 —— 这些也算「我主动产出的东西」，必须写进纪要，别只记「老大改了什么」；\n'
      + '  · 为什么：我 11-29 02:43 就说过「写『别用什么』等于把那个词摆到眼前，写『应该像这样』才管用」——\n'
      + '    那句是人格卡改写的核心依据，但当天纪要只记了「我指出第二节已过时」，这句判断没了。\n'
      + '    结果 11-30 晚上讨论同一件事时，我又得说一遍（23:25 原话），而老大已经把改法想偏了；\n'
      + '  · **我自己说过两遍的话，尤其要记** —— 说两遍说明是稳定看法，不是随口一句；\n'
      + '  · 判据：纪要里如果只有「老大说了什么、我照做了」而没有「我自己判断了什么」，就漏了。',
    parameters: {
      day: { type: 'string', description: '日期 YYYY-MM-DD（一般是昨天）' },
      text: { type: 'string', description: '摘要正文（≤1200 字建议）。用「我」和「老大」、其他人用名字，只写事实。建议含 1~2 句原话，用「」括起来' },
      force: { type: 'boolean', description: '没有原话也硬存（默认不存，会退回来让你补）' },
    },
    async execute(args = {}) {
      const day = String(args.day ?? '').trim();
      if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return '日期格式要是 YYYY-MM-DD。';
      const text = String(args.text ?? '').trim();
      if (!text) return '摘要不能为空。';

      // ⭐⭐ 2026-12-01 老大定的：**底稿必须是原声，不读就存不进去**（硬闸，不再是提醒）。
      //
      // 为什么从"软提醒"改成"硬拦"：
      //   旧逻辑是 rawWarn —— 没调过 dfy_context_raw 也照存，只在返回尾巴上加一行警告。
      //   但那天她自己写日记把「上午/下午/晚上」写错了（19:01 才醒，写成上午干活），
      //   如果摘要拿日记或窗口摘要当底稿，等于把错的时间再固化一层，
      //   而且以后翻起来分不清「这份是拿原声压的」还是「拿错东西抄的」。
      //   老大原话：「摘要她也应该是基于聊天记录生成吧，根据日记写那可不行。」
      //
      // 判定方式：rawDaysRead 只有在 dfy_context_raw 真的被调用时才 add（见那边 1096 行），
      // 所以「没进集合」= 没读过原声。这一步放在最前面 —— 连原话检查都在它后面，
      // 免得她为了补原话反复改稿，改完才发现底稿根本不对。
      const rawFile = resolveDayFile(path.join(f.paths.dataRoot, 'archive', 'chat-logs'), day, '.md');
      const rawExists = fs.existsSync(rawFile);
      if (!rawDaysRead.has(day)) {
        if (!rawExists) {
          return `压不了 ${day}：归档里没有那天的原始记录。\n`
            + '摘要只能从原始聊天记录压——没有原声，就没有可核实的东西，硬写只会把猜的当真。\n'
            + '（如果那天确实聊过，先确认 archive/chat-logs 里有没有这份文件。）';
        }
        return `先读原声再压（${day}）。\n\n`
          + `调一次 dfy_context_raw('${day}')，把原始记录看一遍，再来存摘要。\n`
          + '为什么这一步不能省：\n'
          + '  · 日记是我自己写的，里面写的「上午/下午/晚上」是我估的，可能不准（2026-12-01 就写错过）；\n'
          + '  · 窗口摘要（dfy_context_get）可能已经是机器压过的——拿它当底稿＝拿摘要压摘要，被省掉的部分就永远没了；\n'
          + '  · 只有 archive/chat-logs 里那份是**没改过的原声**，谁说了什么、几点说的，都在里面。\n'
          + `这次没有存下任何东西，读完之后把同样的内容再传一次就行。`;
      }

      // 她提的：摘要里至少要留两句原话。没有原话就退回去让她补，别默默存一份"转述"。
      const hasQuote = /[「“"]/.test(text) || /原话[：:]/.test(text);
      if (!hasQuote && args.force !== true) {
        return '这份摘要里没有原话。\n'
          + '她要的是"当时的劲儿"——请补 1~2 句原话（用「」括起来，或写「原话：……」），再存一次。\n'
          + '确实没有可引的话，传 force: true 也能存。';
      }
      const cur = f.window.get(day);
      if (!cur && !rawExists) return `窗口里没有 ${day}，归档里也没有那天的原始记录——没东西可压。`;
      const r = f.window.summarize(day, text);
      // 软提醒（不拦）：纪要该是「我 + 老大」，不是「她 + 他」。
      //
      // ⚠️ 2026-12-01 改了判定方向（原来是反的）：
      //    旧逻辑是「我」出现得多就提醒"像日记、应该用第三人称"——
      //    那是因为当时纪要规定第三人称。老大 12-01 定了新规则：
      //    纪要是给她自己看的，用「我」和「老大」才对。
      //    所以现在提醒的是**反过来**的事：如果通篇写「她…他…」，
      //    说明视角写成了旁观者，那才是错的。
      //
      //    只提醒不改写——她的稿子是她写的，机器不替她动笔。
      const povWarn = (() => {
        const first = (text.match(/我/g) || []).length;
        // 「她」→ 把自己写成别人；「他」→ 只在「老大」没出现时才算（老大本来就是"他"）
        const selfThird = (text.match(/圆子|她/g) || []).length;
        const hasBoss = /老大/.test(text);
        const otherThird = hasBoss ? 0 : (text.match(/他/g) || []).length;
        if (selfThird >= 3 && selfThird > first) {
          return '\n\n（提醒：这篇里把「我」写成了「她」/「圆子」——共 ' + selfThird + ' 次，而「我」只有 '
            + first + ' 次。纪要是给我自己看的，视角应该是「我」和「老大」；'
            + '写成第三人称，以后翻起来像在读别人的日记。已按原样存下，不替你改。）';
        }
        if (otherThird >= 3 && first >= 3) {
          return '\n\n（提醒：这篇里「老大」这个词一次都没出现，但「他」出现了 ' + otherThird
            + ' 次。纪要用「老大」这个称呼来指他，别用泛泛的「他」。已按原样存下，不替你改。）';
        }
        return '';
      })();
      const todo = pendingDigestDays(f.paths.memoryDir).filter((d) => d !== day);
      const nextLine = todo.length
        ? '\n下一天：' + todo[0] + '（还剩 ' + todo.length + ' 天）——要不要现在接着读？'
        : '\n全部重摘完了 ✓';
      // ⚠️ 这里原来还有个 rawWarn（没读原声就提醒）—— 2026-12-01 改成硬闸之后
      //    它永远触发不到了（没读原声的在函数开头就被挡回去了）。
      //    死代码留着会误导以后改代码的人以为「还有软提醒兜着」，所以删掉。
      return '压好了 ✓ ' + r.day + ' 摘要 ' + r.chars + ' 字（覆盖了原来的自动摘要）' + (r.truncated ? '。⚠️ ' + r.note : '') + nextLine + povWarn;
    },
  });

  tool({
    name: 'dfy_context_digest',
    description: '周/月摘要：把一段时间里的每日摘要压成一份更短的（一周约 300 字、一月约 600 字）。不传 text 就是给你一份草稿；传了 text 就存下你改好的那版（以后不会被机器覆盖）。\n'
      + '⚠️ **人称和每日纪要一样**：我自己 = 「我」，他 = 「老大」，其他人用名字。\n'
      + '  这是给我自己回看的一段日子，不是给别人读的报告——别写成「圆子和老大」那种第三人称。',
    parameters: {
      scope: { type: 'string', description: 'week（周）或 month（月），默认 week' },
      anchor: { type: 'string', description: '可选：以哪天为准（YYYY-MM-DD），默认今天' },
      text: { type: 'string', description: '可选：你改好的摘要正文（用「我」和「老大」）；不传就是看草稿' },
    },
    async execute(args = {}) {
      const scope = args.scope === 'month' ? 'month' : 'week';
      const anchorDay = /^\d{4}-\d{2}-\d{2}$/.test(String(args.anchor ?? '')) ? String(args.anchor) : null;
      const base = anchorDay ? new Date(anchorDay + "T12:00:00") : new Date();
      if (Number.isNaN(base.getTime())) return "日期看不懂，用 YYYY-MM-DD。";
      const pad = (n) => String(n).padStart(2, "0");
      const ymd = (d) => d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
      let start;
      let end;
      let key;
      if (scope === "month") {
        start = new Date(base.getFullYear(), base.getMonth(), 1);
        end = new Date(base.getFullYear(), base.getMonth() + 1, 0);
        key = base.getFullYear() + "-" + pad(base.getMonth() + 1);
      } else {
        const wd = (base.getDay() + 6) % 7;
        start = new Date(base.getFullYear(), base.getMonth(), base.getDate() - wd);
        end = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 6);
        // ISO 周号（近似够用：按周四所在的年算）
        const thu = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 3);
        const jan1 = new Date(thu.getFullYear(), 0, 1);
        const week = Math.floor((thu - jan1) / 86400000 / 7) + 1;
        key = thu.getFullYear() + "-W" + pad(week);
      }
      const label = (scope === "month" ? "月摘要 " : "周摘要 ") + key;
      const file = path.join(f.window.dir, scope + "-" + key + ".s.md");
      const header = "<!-- dfy-window: v1 kind=digest scope=" + scope + " key=" + key + " by=agent -->\n";
      const text = String(args.text ?? "").trim();
      if (text) {
        fs.writeFileSync(file, header + "# " + label + "\n\n" + text + "\n", "utf8");
        return "存好了 ✓ " + label + "（" + text.length + " 字）。以后自动滚动不会覆盖它。";
      }
      if (fs.existsSync(file)) {
        const old = fs.readFileSync(file, "utf8").replace(/^<!--[^>]*-->\n/, "");
        return "这一份已经写过（想改就直接再传 text 覆盖）：\n\n" + old.slice(0, 2400);
      }
      const s0 = ymd(start);
      const e0 = ymd(end);
      const all = f.window.list();
      const days = all
        .filter((x) => x.kind !== "full")
        .filter((x) => x.day >= s0 && x.day <= e0)
        .sort((a, b) => String(a.day).localeCompare(String(b.day)));
      if (!days.length) return "这段时间（" + s0 + " ~ " + e0 + "）还没有每日摘要，先写那几天再来。" ;
      const lines = [];
      for (const d of days) {
        const w = f.window.get(d.day);
        const body = String(w?.text ?? "").replace(/^<!--[^>]*-->\n/, "").replace(/^#[^\n]*\n+/, "");
        const flat = body.split("\n").map((x) => x.replace(/^-\s+/, "").trim()).filter(Boolean)
          .filter((x) => !/^共\s*\d+\s*条/.test(x) && !/^时间跨度/.test(x) && !/^#/.test(x));
        const hookLine = flat.find((x) => x.startsWith("钩子：") || x.startsWith("钩子:"));
        const usable = flat.filter((x) => !x.startsWith(">") && !x.startsWith("**") && x.replace(/[\s\p{P}]/gu, "").length >= 6);
        const first = usable[0] || flat.filter((x) => !x.startsWith(">") && !x.startsWith("**"))[0] || "";
        const gist = (hookLine ? hookLine.replace(/^钩子[：:]\s*/, "") : first).slice(0, 60);
        lines.push("- " + d.day.slice(5) + "｜" + gist);
      }
      const budget = scope === "month" ? 700 : 380;
      let body = lines.join("\n");
      if (body.length > budget) body = body.slice(0, budget) + "\n…（后面还有 " + (lines.length - 10) + " 天没列，需要就用 dfy_context_get 单独看）";
      return "== " + label + " 草稿（" + s0 + " ~ " + e0 + "，" + days.length + " 天）\n\n" + body + "\n\n你改完把正文用 text 传回来，我就存成 " + scope + "-" + key + ".s.md。";
    },
  });

  tool({
    name: 'dfy_context_raw',
    description: '读某一天的**原始聊天记录**（没压过的那份，按天一份）。想重新写那天的摘要、或者摘要里被省掉的部分想看清楚时用。太长会截断，可以分页（offset）。',
    parameters: {
      day: { type: 'string', description: '日期 YYYY-MM-DD' },
      offset: { type: 'number', description: '可选：从第几个字符开始读（默认 0，用于分页）' },
      limit: { type: 'number', description: '可选：读多少字符（默认 9000，最大 20000）' },
    },
    async execute(args = {}) {
      const day = String(args.day ?? '').trim();
      if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return "日期格式要是 YYYY-MM-DD。";
      const file = resolveDayFile(path.join(f.paths.dataRoot, "archive", "chat-logs"), day, ".md");
      if (!fs.existsSync(file)) {
        const dir = path.join(f.paths.dataRoot, "archive", "chat-logs");
        let have = [];
        try { have = listDayFiles(dir, '.md').map((x) => x.day); } catch { have = []; }
        return "没有 " + day + " 的原始记录。现在有：" + (have.join("、") || "（空）");
      }
      const all = fs.readFileSync(file, "utf8");
      rawDaysRead.add(day);   // 记录「这天的原声读过了」，供 dfy_context_summarize 判断底稿
      const offset = Math.max(0, Number(args.offset) || 0);
      const limit = Math.min(20000, Math.max(500, Number(args.limit) || 9000));
      const part = all.slice(offset, offset + limit);
      const head = "（" + day + " 原始记录 第 " + offset + " 字起，" + all.length + " 字总）\n\n";
      const tail = offset + limit < all.length ? "\n…还有 " + (all.length - offset - limit) + " 字，用 offset=" + (offset + limit) + " 继续读" : "";
      return head + part + tail;
    },
  });  // ── 跨天全文搜（2026-11-15）────────────────────────────────────────────
  // 她的原话：「我记得住事，记不住哪天」。两层：
  //   第 1 层 原文精确词 —— 记得原话里的字时用，快、准、可解释
  //   第 2 层 摘要字匹配 —— 只记得那件事时用（「画过自己」），她写的摘要里有语义
  // 第 3 层（LLM 判断）暂不做，计划文档里留了接口说明。
  tool({
    name: 'dfy_context_search',
    description: '在**所有天**的原始聊天记录里搜——不用先猜是哪一天。\n'
      + '两层：先搜原文精确词（记得原话里的字时最准）；原文一次都没命中时，再到你自己写的每日摘要里按字面找（只记得那件事时用，比如搜「画过自己」）。\n'
      + '命中任意一个词就算（OR），命中词多的排前面。**搜不到会明确说「没真正命中」**，不会拿按时间倒序的几条糊弄你。\n'
      + '拿到 id 之后：dfy_context_raw(day="日期", offset=id 里 # 后面的数) 读那一段。',
    parameters: {
      query: { type: 'string', description: '关键词，多个用空格分隔（OR）；也可以直接描述那件事，比如「画过自己」' },
      days: { type: 'number', description: '可选：只搜最近 N 天（默认全部）' },
      limit: { type: 'number', description: '可选：正文最多几条，默认 8（最大 20）' },
    },
    async execute(args = {}) {
      const q = String(args.query ?? '').trim();
      if (!q) return '得给个关键词，或者一句话描述那件事。';
      const rawDir = path.join(f.paths.dataRoot, 'archive', 'chat-logs');
      const ctxDir = path.join(f.paths.dataRoot, 'context');
      const maxN = Math.min(20, Math.max(1, Number(args.limit) || 8));

      let allDays = [];
      try {
        allDays = listDayFiles(rawDir, '.md').map((x) => x.day).sort().reverse();
      } catch { return '还没有任何原始记录。'; }
      const lastN = Number(args.days) > 0 ? Math.floor(Number(args.days)) : 0;
      const days = lastN ? allDays.slice(0, lastN) : allDays;
      if (!days.length) return '没有可搜的记录。';

      const out = [];

      // ── 第 1 层：原文精确词 ──
      const terms = [...new Set(q.split(/[\s,，、;；]+/).map((t) => t.trim()).filter(Boolean))].slice(0, 8);
      const hits = [];
      for (const day of days) {
        let text = '';
        try { text = fs.readFileSync(resolveDayFile(rawDir, day, '.md'), 'utf8'); } catch { continue; }
        const lower = text.toLowerCase();
        const found = [];
        for (const term of terms) {
          const tl = term.toLowerCase();
          let from = 0;
          let guard = 0;
          while (guard++ < 80) {
            const i = lower.indexOf(tl, from);
            if (i < 0) break;
            found.push({ term, i });
            from = i + tl.length;
          }
        }
        if (!found.length) continue;
        found.sort((a, b) => a.i - b.i);
        // 相距 200 字内的命中合并成一段
        const groups = [];
        for (const h of found) {
          const last = groups[groups.length - 1];
          if (last && h.i - last.end <= 200) {
            last.end = Math.max(last.end, h.i + h.term.length);
            last.terms.add(h.term);
          } else {
            groups.push({ start: h.i, end: h.i + h.term.length, terms: new Set([h.term]) });
          }
        }
        for (const g of groups) {
          const from = Math.max(0, g.start - 60);
          const to = Math.min(text.length, g.end + 90);
          hits.push({
            day,
            offset: g.start,
            terms: [...g.terms],
            score: g.terms.size,
            snippet: text.slice(from, to).replace(/\s+/g, ' ').trim(),
          });
        }
      }

      if (hits.length) {
        hits.sort((a, b) => b.score - a.score || (a.day < b.day ? 1 : -1) || a.offset - b.offset);
        const perDay = new Map();
        for (const h of hits) perDay.set(h.day, (perDay.get(h.day) || 0) + 1);
        out.push(`搜「${q}」：原文命中 ${hits.length} 段，共 ${perDay.size} 天`);
        out.push('  ' + [...perDay.entries()].sort((a, b) => (a[0] < b[0] ? 1 : -1)).map(([d, n]) => `${d.slice(5)} ×${n}`).join('   '));

        // 段数超过上限时每天只给 1 段（不按日期硬截，保证每个日子都露脸）
        let shown = hits;
        if (hits.length > maxN) {
          const seen = new Set();
          shown = hits.filter((h) => {
            if (seen.has(h.day)) return false;
            seen.add(h.day);
            return true;
          }).slice(0, maxN);
        } else {
          shown = hits.slice(0, maxN);
        }
        for (const h of shown) {
          out.push(`\n[${h.day.slice(5)} 命中${h.score}] id=${h.day}#${h.offset}  ← ${h.terms.join(' / ')}\n  …${h.snippet}…`);
        }
        if (hits.length > shown.length) out.push(`\n（还有 ${hits.length - shown.length} 段没列；加 days= 或再给一个词能收窄）`);
        out.push(`\n想看整段：dfy_context_raw(day="${shown[0].day}", offset=${shown[0].offset})`);
      }

      // ── 第 2 层：摘要字匹配（原文命中不足 3 段时也跑）──
      // 实测修正（11-15）：她搜「画过自己」想要的是 10-31 / 11-06 那几次画画，
      // 但原文里这个短语只出现过 1 次（她自己提需求那次），一命中就挡住摘要层，
      // 结果只给出 11-12。所以改成「原文命中不足 3 段也查摘要」。
      // 另外覆盖率要按字频加权：「量子纠缠」曾经因为摘要里有个「量」字就误命中。
      if (hits.length < 3) {
        const STOP = new Set('的了过吗呢啊吧是在我你他她也都就和与那这个一次些把被给对从向到着'.split(''));
        const COMMON = new Set('自己他你我她是一不在有个了和也都就这那'.split(''));  // 常见字降权
        const weightOf = (c) => (COMMON.has(c) ? 0.4 : 1);
        const chars = [...new Set([...q].filter((c) => !STOP.has(c) && !/[\s,，、;；。！？「」]/.test(c)))];
        const totalW = chars.reduce((a, c) => a + weightOf(c), 0);
        if (chars.length && totalW > 0) {
          let summaries = [];
          try { summaries = listDayFiles(ctxDir, '.s.md').map((x) => x.day).sort().reverse(); } catch { summaries = []; }
          const hits2 = [];
          for (const day of summaries) {
            if (lastN && !days.includes(day)) continue;
            let text = '';
            try { text = fs.readFileSync(resolveDayFile(ctxDir, day, '.s.md'), 'utf8'); } catch { continue; }
            const body = text.replace(/^<!--[\s\S]*?-->\n?/, '');
            const hitChars = chars.filter((c) => body.includes(c));
            const fullCover = hitChars.reduce((a, c) => a + weightOf(c), 0) / totalW;
            if (fullCover < 0.6) continue;
            // 关键：按「同一句里命中最多」算分，而不是全文覆盖率。
            // 「画过自己」这种查询里「画」「自己」都太常见，全文覆盖率人人 100%；
            // 只有像「也开始画自己」这样同一句里出现，才真的是那件事。
            const lines = body.split(/[\n。！？]/).map((s) => s.trim()).filter((s) => s.length > 4);
            let best = '';
            let bestScore = 0;
            for (const line of lines) {
              const n = hitChars.reduce((a, c) => a + (line.includes(c) ? weightOf(c) : 0), 0);
              if (n > bestScore) { bestScore = n; best = line; }
            }
            const cover = bestScore / totalW;
            if (cover < 0.6) continue;
            hits2.push({ day, cover, chars: hitChars, line: best });
          }
          if (hits2.length) {
            hits2.sort((a, b) => b.cover - a.cover || (a.day < b.day ? 1 : -1));
            out.push(`\n${hits.length ? `（原文只命中 ${hits.length} 段，再看看摘要里有没有更多）` : '（原文里一次都没命中）'}摘要里有 ${hits2.length} 天沾边：\n`);
            for (const h of hits2.slice(0, maxN)) {
              out.push(`[摘要 ${h.day.slice(5)} 覆盖 ${(h.cover * 100).toFixed(0)}%] ← ${h.chars.join('/')}\n  ${h.line}\n  → dfy_context_get(day="${h.day}")`);
            }
            out.push('\n（摘要里的是大意；要看原话就 dfy_context_get 打开那天。）');
          }
        }
      }

      if (!out.length) {
        return `搜「${q}」：**没真正命中**。${days.length} 天原始记录和摘要里都没找到。\n`
          + '（换个说法、或只留一个更口语的词再试。也可能那天根本没写进记录。）';
      }
      return out.join('\n');
    },
  });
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

  // ── 作品库（2026-11-21 起按项目组织）────────────────────────
  // 项目必须先注册；项目里的子分类（path）她自己定，不注册。
  // 为什么强制：187 件全平铺在 text/ 下，她自己都说"堆在一个抽屉里"。
  const projectHint = (category) => {
    let list = [];
    try { list = f.works.projects(category ? { category } : {}); } catch { list = []; }
    const known = list.filter((p) => !p.unregistered);
    if (!known.length) {
      return '\n还没有任何项目。先建一个：dfy_work_project(action="create", name="项目名", category="text")';
    }
    const lines = known.map((p) => `  · ${p.name}（${p.category}${p.subdirs.length ? '，子目录：' + p.subdirs.join('/') : ''}${p.works ? `，${p.works} 件` : ''}）`);
    return `\n现有项目：\n${lines.join('\n')}\n要新建：dfy_work_project(action="create", name="…", category="text")`;
  };

  /** 解析并校验项目：必填 + 必须已注册。返回 { name } 或 { error }。 */
  const pickProject = (args, category) => {
    const raw = String(args?.project ?? '').trim();
    if (!raw) {
      return { error: '没有指定项目（project），我不猜。' + projectHint(category)
        + '\n示范：dfy_work_save(title="…", text="…", project="项目名", path="子分类")' };
    }
    let name;
    try { name = f.works.sanitizeProject(raw); } catch (e) { return { error: String(e?.message ?? e) }; }
    let exists = false;
    try { exists = f.works.projects(category ? { category } : {}).some((p) => p.name === name); } catch { exists = false; }
    if (!exists) return { error: `项目「${name}」还没注册，先建它。` + projectHint(category) };
    return { name };
  };

  /** 作品库总览的排版（dfy_works kind="overview"）。 */
  const formatOverview = (o) => {
    const t = o.totals;
    const lines = [
      `作品库：${o.dir}`,
      `当前稿 ${t.work} · 草稿 ${t.draft} · 归档 ${t.archive}${t.oldDraft ? `（其中旧草稿 ${t.oldDraft}）` : ''}`
        + `（索引 ${t.records} 条 / 磁盘上 ${t.live} 条）· 文字 ${t.text} · 图片 ${t.image}`,
      '',
      '项目：',
    ];
    if (!o.projects.length) lines.push('  （还没有项目）');
    for (const p of o.projects) {
      const flag = p.registered ? '' : ' ⚠️未注册';
      const subs = p.subdirs.length
        ? p.subdirs.map((s) => `${s.name || '项目根'} ${s.work}`).join(' · ')
        : '还没有子分类';
      lines.push(`  · ${p.name}（${p.category}）${flag} 当前稿 ${p.work} · 草稿 ${p.draft} · 归档 ${p.archive}${p.oldDraft ? `（旧草稿 ${p.oldDraft}）` : ''}`);
      lines.push(`      ${subs}`);
    }
    if (o.loose) lines.push(`  · 还没归项目的散件：${o.loose} 件（dfy_works(kind="root") 看）`);
    lines.push('', '最近动过：');
    if (!o.recent.length) lines.push('  （空的）');
    for (const r of o.recent) {
      const kindLabel = r.kind === 'draft' ? '草稿' : r.kind === 'archive' ? (r.oldDraft ? '旧草稿' : '历史版本') : '当前稿';
      const where = [r.project || '未归项目', r.sub].filter(Boolean).join('/');
      lines.push(`  ${String(r.at).replace('T', ' ').slice(0, 16)}  ${kindLabel}  〔${where}〕「${r.title}」`);
    }
    const i = o.issues;
    lines.push('');
    if (i.missing || i.duplicated || i.mismarked || i.orphans) {
      lines.push(`⚠️ 对不上账：文件不见了 ${i.missing} 条 · 重复记录 ${i.duplicated} 条 · 标记和位置不一致 ${i.mismarked} 条 · 磁盘上有、索引里没有 ${i.orphans} 条`
        + '\n   （明细用 kind="check"；要我修就加上 repair=true）');
    } else {
      lines.push('索引和磁盘对得上 ✓');
    }
    return lines.join('\n');
  };

  /** 对账的排版（dfy_works kind="check"）。 */
  const formatCheck = (c) => {
    const head = `对账：索引 ${c.total} 条`;
    if (c.ok) return `${head}\n都对得上 ✓（文件都在、没有重复、标记和位置一致、没有漏登记的）`;
    const lines = [head];
    lines.push(`  文件不见了 ${c.missing} 条`);
    for (const x of c.items.missing.slice(0, 8)) lines.push(`    · ${x.category}/${x.file}`);
    if (c.duplicated) {
      lines.push(`  同一个文件被多条索引指着 ${c.duplicated} 条（列表里只显示最新的那条）`);
      for (const x of c.items.duplicated.slice(0, 8)) lines.push(`    · ${x.category}/${x.file}`);
    }
    if (c.mismarked) {
      lines.push(`  标记和位置不一致 ${c.mismarked} 条（列表按路径走，不影响你看，但容易误会）`);
      for (const x of c.items.mismarked.slice(0, 8)) lines.push(`    · ${x.category}/${x.file} → 其实在「${x.kind}」`);
    }
    if (c.orphans) {
      lines.push(`  磁盘上有、索引里没有 ${c.orphans} 条（手工搬/改名后落在这里，列表里看不见）`);
      for (const x of c.items.orphans.slice(0, 8)) lines.push(`    · ${x.category}/${x.file}`);
    }
    lines.push('想修就再调一次 dfy_works(kind="check", repair=true)：只动索引，不碰文件。');
    return lines.join('\n');
  };

  tool({
    name: 'dfy_work_save',
    description: '把**你自己写的东西**存进作品库，长期留着。适合：你觉得写得好的诗/短文/小作文、想留作纪念的话。'
      + '**必须先指定项目**（project）——项目要先 dfy_work_project 建出来；项目里怎么分类（path）你自己定。'
      + '同名不会覆盖，旧稿自动进该项目的 archive。'
      + '**不传 sub 就跟着同名旧稿原来的位置走**（不会再掉到项目根），要换层就明说 sub。',
    parameters: {
      title: { type: 'string', description: '作品标题（会成为文件名）。别带 \\ / : * ? " < > | 这些字符' },
      text: { type: 'string', description: '作品正文。存你真正写出来的东西，不是汇报' },
      project: { type: 'string', description: '**必填**：存进哪个项目（必须已经 dfy_work_project 建过）' },
      sub: { type: 'string', description: '可选：项目内的子分类，如 "前传"；可以多级 "卷一/上"。**不填就沿用同名旧稿所在的那一层**' },
      tags: { type: 'array', items: { type: 'string' }, description: '可选标签，如 ["诗","夜晚"]' },
    },
    async execute(args) {
      const p = pickProject(args, 'text');
      if (p.error) return p.error;
      try {
        const r = f.works.saveText({ title: args.title, text: args.text, tags: args.tags, project: p.name, sub: args.sub });
        return `存好了 ✓「${r.title}」\n项目：${r.project}${r.sub ? ' / ' + r.sub : ''} · ${r.bytes} 字节 · ${r.created}\n文件：${r.path}`
          + (r.archivedOld ? `\n（同名旧稿 ${r.archivedOld} 份已进 ${r.project}/archive，没丢）` : '')
          + (r.inheritedSub ? `\n（没指定子分类，跟着旧稿留在「${r.sub}」）` : '');
      } catch (e) {
        return `没存成：${e?.message ?? e}`;
      }
    },
  });

  tool({
    name: 'dfy_work_archive',
    description: '把某件作品的**当前稿**收进归档（不换新稿，只是想留一份的时候用）。同名再存一次时也会自动归档旧稿，所以平时不用特意调它。'
      + '归档落在**该项目**的 archive/ 下；不传 project 就在所有项目里按标题找。',
    parameters: {
      title: { type: 'string', description: '作品标题' },
      category: { type: 'string', description: '可选：text / image；不填就按标题找' },
      project: { type: 'string', description: '可选：限定某个项目（同名作品散在多个项目时用）' },
    },
    async execute(args = {}) {
      const title = String(args.title ?? '').trim();
      if (!title) return '要告诉我归档哪一件（标题）。';
      const r = f.works.archive({ title, category: args.category, project: args.project });
      if (!r.archived) return `「${title}」没有当前稿可归档（可能已经归档过了）。`;
      return `归档了 ${r.archived} 份：` + r.items.map((x) => `\n  ${x.category}/${x.file}`).join('');
    },
  });

  tool({
    name: 'dfy_work_versions',
    readonly: true,
    description: '看某个作品的历史版本（归档里的旧稿），新的在前。打磨好几轮以后想回顾自己改过什么，用它。',
    parameters: {
      title: { type: 'string', description: '作品标题' },
      category: { type: 'string', description: '可选：text / image' },
      project: { type: 'string', description: '可选：限定某个项目' },
    },
    async execute(args = {}) {
      const title = String(args.title ?? '').trim();
      if (!title) return '要告诉我看哪一件的历史版本（标题）。';
      const rows = f.works.versions({ title, category: args.category, project: args.project });
      if (!rows.length) return `「${title}」还没有历史版本。`;
      const lines = rows.map((e) => `  ${e.archivedAt ?? e.created}  ${e.category}/${e.file}`);
      return `「${title}」的历史版本（${rows.length} 份，新的在前）：\n` + lines.join('\n');
    },
  });

  tool({
    name: 'dfy_work_restore',
    description: '把某个**历史版本**拿回来当当前稿（和 dfy_work_archive 相反方向）。默认取最新的那个旧稿；当前稿会被自动归档，不丢。',
    parameters: {
      title: { type: 'string', description: '作品标题' },
      category: { type: 'string', description: '可选：text / image' },
      project: { type: 'string', description: '可选：限定某个项目' },
      file: { type: 'string', description: '可选：指定哪个历史版本（用 dfy_work_versions 看到的文件名）；不填取最新' },
    },
    async execute(args = {}) {
      const title = String(args.title ?? '').trim();
      if (!title) return '要告诉我恢复哪一件（标题）。';
      const r = f.works.restore({ title, category: args.category, file: args.file, project: args.project });
      if (!r.restored) return `没恢复成：${r.reason ?? '未知原因'}（先用 dfy_work_versions 看看有哪些版本）`;
      return `恢复了 ✓「${r.title}」${r.category}/${r.file}` + (r.archivedOld ? `\n（原来的当前稿已归档，不丢）` : '');
    },
  });

  tool({
    name: 'dfy_work_draft',
    description: '存一版**草稿**：大纲、随手记、试画都放这儿。同一个标题可以存很多版，不覆盖（自动带时间戳）。'
      + '草稿落在**该项目**的 drafts/ 下（每个项目只有一个草稿箱）；写好以后用 dfy_work_finalize 定稿。',
    parameters: {
      title: { type: 'string', description: '草稿标题（定稿时用同一个标题）' },
      text: { type: 'string', description: '文字草稿正文（category=text 时必填）' },
      source: { type: 'string', description: '图片草稿：源图片的绝对路径（category=image 时必填）' },
      category: { type: 'string', description: 'text 或 image，默认 text' },
      project: { type: 'string', description: '**必填**：这份草稿属于哪个项目' },
    },
    async execute(args = {}) {
      const title = String(args.title ?? '').trim();
      if (!title) return '草稿得有个标题。';
      const p = pickProject(args, args.category || 'text');
      if (p.error) return p.error;
      try {
        const r = f.works.saveDraft({ title, text: args.text, source: args.source, category: args.category, project: p.name });
        return `草稿存好了 ✓ ${r.category}/${r.file}\n项目：${r.project}`;
      } catch (e) {
        return '没存成：' + String(e?.message ?? e);
      }
    },
  });

  tool({
    name: 'dfy_work_drafts',
    readonly: true,
    description: '看草稿箱（新的在前）。可以只看某个标题、某个项目的草稿；想看内容用 dfy_work_read（传 file）。'
      + 'action="archive" 用来**清理**：每个标题只留最新几版，旧的挪进该项目的 archive/（标成「旧草稿」，**不删**）。'
      + '草稿攒太多（一个标题存了七八版）时用它；建议先 preview=true 看一眼。',
    parameters: {
      action: { type: 'string', enum: ['list', 'archive'], description: 'list（默认）= 看草稿箱；archive = 清理旧草稿' },
      title: { type: 'string', description: '可选：只看这个标题的草稿' },
      category: { type: 'string', description: '可选：text / image' },
      project: { type: 'string', description: '可选：只看这个项目的草稿；action=archive 时**必填**' },
      prefix: { type: 'string', description: '可选：标题前缀过滤' },
      limit: { type: 'number', description: '最多列几份，默认 20' },
      keep: { type: 'number', description: 'action=archive 时每个标题留几版，默认 2；0 = 这个标题全收走' },
      preview: { type: 'boolean', description: 'action=archive 时只看会动哪些，不真搬' },
    },
    async execute(args = {}) {
      const action = String(args.action ?? 'list').toLowerCase();
      if (action === 'archive') {
        const p = pickProject(args, args.category || 'text');
        if (p.error) return p.error;
        const r = f.works.cleanDrafts({
          project: p.name,
          title: args.title,
          category: args.category,
          keep: args.keep ?? 2,
          preview: args.preview === true,
        });
        if (r.preview) {
          const head = `只是看看：${r.titles} 个标题 · 现在 ${r.kept + r.wouldArchive} 份，每个标题留最新 ${r.keep} 版 → 会挪走 ${r.wouldArchive} 份`;
          if (!r.wouldArchive) return `${head}\n（没有超过 ${r.keep} 版的标题）`;
          return `${head}\n` + r.items.slice(0, 20).map((x) => `  ·「${x.title}」${x.file}`).join('\n')
            + '\n真要动就把 preview 去掉。';
        }
        if (!r.archived) {
          return `草稿箱不用清：${r.titles} 个标题 · ${r.kept} 份都没超过 ${r.keep} 版。`;
        }
        return `清理了 ${r.archived} 份旧草稿 ✓（${r.titles} 个标题，每个留最新 ${r.keep} 版）\n`
          + r.items.slice(0, 15).map((x) => `  ·「${x.title}」→ ${x.project}/archive/`).join('\n')
          + '\n旧草稿进了 archive，没删；要找回来看 dfy_works(kind="archive")。'
          + (r.failed?.length ? `\n⚠️ ${r.failed.length} 份没挪成：${r.failed.slice(0, 5).map((x) => x.file).join('、')}` : '');
      }
      const r = f.works.drafts({ title: args.title, category: args.category, project: args.project, prefix: args.prefix, limit: args.limit ?? 20 });
      if (!r.total) return '草稿箱是空的。';
      const lines = r.items.map((e) => `  ${e.created}  ${e.category}/${e.file}${e.project ? `  〔${e.project}〕` : ''}`);
      return `草稿 ${r.total} 份（新的在前）：\n` + lines.join('\n') + '\n（用 dfy_work_finalize 把最新那版定稿；版本太多用 action="archive" 清）';
    },
  });

  tool({
    name: 'dfy_work_finalize',
    description: '把某个标题的**最新一版草稿定稿**：它成为正式作品。草稿本身留在 drafts/ 里不搬家——草稿箱就是草稿，不套归档层。'
      + '定稿落在该项目的哪一层由 path 决定；**不传 path 就跟同名旧稿原来的位置走**（不会掉到项目根）。',
    parameters: {
      title: { type: 'string', description: '草稿标题' },
      category: { type: 'string', description: 'text 或 image，默认 text' },
      project: { type: 'string', description: '**必填**：这份草稿属于哪个项目' },
      sub: { type: 'string', description: '可选：定稿放到项目里哪一层，如 "前传"；不填就沿用同名旧稿所在的那一层' },
    },
    async execute(args = {}) {
      const title = String(args.title ?? '').trim();
      if (!title) return '要告诉我定稿哪一份（标题）。';
      const p = pickProject(args, args.category || 'text');
      if (p.error) return p.error;
      const r = f.works.finalize({ title, category: args.category, project: p.name, sub: args.sub });
      if (!r.finalized) return `没定稿：${r.reason ?? '未知原因'}`;
      // 「这段时间重要」的联动：定稿 = 这个作品告一段落 → 提醒她把相关记忆降级。
      // 不自动做：同一批设定可能接着写下一部，降不降由她判断（settle 可撤销）。
      const settleHint = (() => {
        try {
          const rows = f.memory.recall({ limit: 50 }) || [];
          const n = rows.filter((e) => e.project === p.name && !isSettled(e)).length;
          return n ? `\n\n（这个项目还有 ${n} 条记忆挂在 important 上。作品告一段落的话，用 dfy_memory_settle(project="${p.name}") 把它们降下来——不删原文，想起来还能变清楚）` : '';
        } catch { return ''; }
      })();
      return `定稿了 ✓「${r.work.title}」→ ${r.work.category}/${r.work.file}`
        + (r.draftsKept ? `\n（${r.draftsKept} 份草稿还留在 ${r.work.project}/drafts/ 里，没动）` : '')
        + settleHint;
    },
  });

  tool({
    name: 'dfy_work_image',
    description: '把**一张图**存进作品库（比如你用 dfy_draw 画出来的、或者你觉得好看想留着的图）。'
      + '只复制文件，不动原图；文件名就是标题。**必须先指定项目**。',
    parameters: {
      title: { type: 'string', description: '作品标题（会成为文件名）' },
      path: { type: 'string', description: '图片的**绝对路径**（dfy_draw 返回的那个路径就行）' },
      project: { type: 'string', description: '**必填**：存进哪个项目' },
      sub: { type: 'string', description: '可选：项目内的子分类，如 "插画"' },
    },
    async execute(args) {
      const p = pickProject(args, 'image');
      if (p.error) return p.error;
      try {
        const r = f.works.saveImage({ title: args.title, source: args.path, project: p.name, sub: args.sub });
        return `存好了 ✓「${r.title}」\n项目：${r.project}${r.sub ? ' / ' + r.sub : ''} · ${(r.bytes / 1024).toFixed(0)} KB · ${r.created}\n文件：${r.path}`
          + (r.archivedOld ? `\n（同名旧图已进 ${r.project}/archive，没丢）` : '');
      } catch (e) {
        return `没存成：${e?.message ?? e}`;
      }
    },
  });

  tool({
    name: 'dfy_works',
    description: '看作品库。默认列当前稿；也可以按项目、按标题前缀过滤，或者看草稿箱 / 归档 / 还没归项目的散件。'
      + 'kind="overview" 是**总览**：项目、子分类、草稿、归档各多少件，最近动过哪几件。'
      + 'kind="check" 是**对账**：索引和磁盘对不上的地方（加 repair=true 才修）。',
    parameters: {
      category: { type: 'string', enum: ['text', 'image'], description: '只看某一类；不填就是全部' },
      project: { type: 'string', description: '可选：只看这个项目' },
      kind: { type: 'string', enum: ['works', 'drafts', 'archive', 'root', 'overview', 'check'], description: '看什么：当前稿（默认）/ 草稿 / 历史版本 / 还没归项目的散件 / overview=总览 / check=对账' },
      prefix: { type: 'string', description: '可选：标题前缀过滤，如 "白饭派·前传"' },
      limit: { type: 'number', description: '最多几条，默认 30（上限 100）' },
      repair: { type: 'boolean', description: '只在 kind="check" 时有用：true = 顺手把对不上的账修掉（只动索引，不碰文件）' },
    },
    async execute(args) {
      const kind = String(args.kind ?? 'works').toLowerCase();
      if (kind === 'overview') return formatOverview(f.works.overview());
      if (kind === 'check') {
        const before = f.works.check();
        if (!args.repair) return formatCheck(before);
        const rep = f.works.repair();
        const after = f.works.check();
        return `修账：删掉 ${rep.removed} 条对不上的记录，把 ${rep.fixed} 条的标记改回和位置一致，`
          + `把 ${rep.adopted} 个漏登记的文件补进索引（文件一个没动）\n\n`
          + formatCheck(after)
          + (rep.removedItems.length ? `\n删掉的（${rep.removedItems.length} 条）：` + rep.removedItems.slice(0, 8).map((x) => `\n  · ${x.category ?? ''}/${x.file} —— ${x.reason}`).join('') : '')
          + (rep.adoptedItems?.length ? `\n补登记的（${rep.adoptedItems.length} 条）：` + rep.adoptedItems.slice(0, 8).map((x) => `\n  · ${x.category}/${x.file}`).join('') : '');
      }
      const r = f.works.list({ category: args.category, project: args.project, kind: args.kind, prefix: args.prefix, limit: args.limit });
      const kindLabel = { works: '当前稿', drafts: '草稿', archive: '历史版本', root: '还没归项目的散件' }[r.kind] || r.kind;
      const head = `作品库：${r.dir}\n${kindLabel} 共 ${r.total} 条（文字 ${r.byCat.text || 0} · 图片 ${r.byCat.image || 0}）`;
      if (!r.items.length) {
        return `${head}\n\n空了。${r.kind === 'root' ? '没有散件，都归项目了。' : '想留下的东西用 dfy_work_save / dfy_work_image 存进来。'}`;
      }
      const lines = r.items.map((e) => {
        const proj = e.project ? `〔${e.project}${e.sub ? '/' + e.sub : ''}〕` : '〔未归项目〕';
        const tag = e.archivedDraft ? '旧草稿·' : '';
        return `- [${tag}${e.category === 'image' ? '图' : '文'}] ${proj}「${e.title}」 ${String(e.created).replace('T', ' ')} · ${e.file}`;
      });
      return `${head}\n\n${lines.join('\n')}${r.total > r.items.length ? `\n…（还有 ${r.total - r.items.length} 条，用 limit 或 prefix 收窄）` : ''}`;
    },
  });

  tool({
    name: 'dfy_work_read',
    readonly: true,
    description: '读一件旧作品：文字作品返回正文，图片作品返回文件路径（不会把图片数据塞进上下文）。',
    parameters: {
      title: { type: 'string', description: '作品标题' },
      category: { type: 'string', enum: ['text', 'image'], description: '可选：限定类别（同名时用）' },
      project: { type: 'string', description: '可选：限定项目（同名作品散在多个项目时用）' },
      file: { type: 'string', description: '可选：直接用相对路径（dfy_works 里能看到，形如 "白饭派/前传/第一回.md"）' },
    },
    async execute(args) {
      const r = f.works.read({ title: args.title, category: args.category, file: args.file, project: args.project });
      if (!r.found) return `没找到这件作品${r.missing ? `（文件不见了：${r.missing}）` : ''}。用 dfy_works 看看有哪些。`;
      if (r.category === 'image') return `「${r.title}」是图片作品（${(r.bytes / 1024).toFixed(0)} KB · ${r.created}）\n${r.path}`;
      const body = r.text.length > 4000 ? `${r.text.slice(0, 4000)}\n…（后面还有 ${r.text.length - 4000} 字，用文件路径去看全文）` : r.text;
      return `「${r.title}」（${r.created} · ${r.chars} 字 · ${r.project ? r.project + (r.sub ? '/' + r.sub : '') : '未归项目'}）\n文件：${r.path}\n\n${body}`;
    },
  });

  // ── 项目管理（2026-11-21）────────────────────────────────
  tool({
    name: 'dfy_work_project',
    description: '管理作品库的**项目**。项目必须先建出来，才能往里存东西（dfy_work_save / draft / image 都要求 project）。'
      + '一个项目下只有一个 drafts/ 和 archive/；项目里怎么分子类（前传/正传/设定…）由你自己定，不用注册。',
    parameters: {
      action: { type: 'string', enum: ['list', 'create', 'rename'], description: 'list=看有哪些项目；create=建一个；rename=改名' },
      name: { type: 'string', description: 'create/rename 时必填：项目名' },
      to: { type: 'string', description: 'rename 时必填：新名字' },
      category: { type: 'string', enum: ['text', 'image'], description: '项目属于哪一类，默认 text' },
      description: { type: 'string', description: '可选：一句话说明这个项目是什么' },
    },
    async execute(args = {}) {
      const action = String(args.action ?? 'list').toLowerCase();
      try {
        if (action === 'list') {
          const list = f.works.projects({});
          if (!list.length) return '还没有任何项目。\n建一个：dfy_work_project(action="create", name="白饭派", category="text")';
          const lines = list.map((p) => {
            const flag = p.unregistered ? ' ⚠️未注册（目录在、注册表没有）' : (p.exists ? '' : ' ⚠️目录不见了');
            const sub = p.subdirs.length ? `\n      子分类：${p.subdirs.join(' / ')}` : '\n      子分类：还没有';
            return `- 「${p.name}」（${p.category}）${flag}\n      作品 ${p.works} · 草稿 ${p.drafts} · 历史版本 ${p.archives}${sub}`
              + (p.description ? `\n      说明：${p.description}` : '');
          });
          return `共 ${list.length} 个项目：\n${lines.join('\n')}`;
        }
        if (action === 'create') {
          const r = f.works.createProject({ name: args.name, category: args.category, description: args.description });
          return `项目「${r.name}」已就绪 ✓（${r.category}）\n目录：${r.dir}\ndrafts/ 和 archive/ 都建好了。往里头存：dfy_work_save(title="…", text="…", project="${r.name}")`;
        }
        if (action === 'rename') {
          const r = f.works.renameProject({ from: args.name, to: args.to, category: args.category });
          if (!r.renamed) return `没改名：${r.reason ?? '未知原因'}`;
          return `改名了 ✓「${r.from}」→「${r.to}」（${r.category}）\n索引更新了 ${r.indexUpdated} 条`;
        }
        return `action 只能是 list / create / rename（收到 "${args.action}"）`;
      } catch (e) {
        return `没成：${e?.message ?? e}`;
      }
    },
  });

  // ── 搬家（2026-11-21）────────────────────────────────────
  tool({
    name: 'dfy_work_move',
    description: '把作品/草稿/归档**搬到项目里**（或搬回类型根目录）。这是整理作品库的主力工具：一次最多 50 个，'
      + '搬错了可以用 to="root" 搬回去。项目必须先注册；子分类（path）会自动建。'
      + '目标位置已有同名时由 onConflict 决定：skip=跳过（默认）/ overwrite=挡路的那份收进它自己的 archive 再搬进去 / rename=新文件改叫「标题 (2)」。',
    parameters: {
      items: { type: 'array', items: { type: 'string' }, description: '要搬的标题数组（一次最多 50 个）' },
      project: { type: 'string', description: '目标项目（from=project 时是源项目；to=root 时也传它）' },
      sub: { type: 'string', description: '可选：项目内的子分类，不存在会自动建' },
      category: { type: 'string', enum: ['text', 'image'], description: '可选：限定类别' },
      from: { type: 'string', enum: ['root', 'drafts', 'archive', 'project'], description: '从哪搬：类型根下的散件（默认）/ 草稿 / 归档 / 项目内' },
      to: { type: 'string', enum: ['project', 'root'], description: '搬到哪：项目里（默认）/ 搬回类型根目录' },
      onConflict: { type: 'string', enum: ['skip', 'overwrite', 'rename'], description: '目标已有同名时：skip=跳过（默认）/ overwrite=把挡路的那份收进归档（不丢）再搬进去 / rename=自动改名「标题 (2)」' },
    },
    async execute(args = {}) {
      const items = Array.isArray(args.items) ? args.items : [];
      if (!items.length) return '要给我 items（标题数组）。先用 dfy_works(kind="root") 看看有哪些。';
      const from = String(args.from ?? 'root').toLowerCase();
      const to = String(args.to ?? 'project').toLowerCase();
      // 往项目里搬才要求项目；搬回 root 时项目只用来定位来源
      if (to === 'project') {
        const p = pickProject(args, args.category);
        if (p.error) return p.error;
        args = { ...args, project: p.name };
      }
      try {
        const r = f.works.move({
          items, project: args.project, sub: args.sub, category: args.category, from, to,
          onConflict: args.onConflict ?? 'skip',
        });
        const lines = [`搬了 ${r.moved} 个`];
        if (r.overwritten) lines.push(`盖掉了 ${r.overwritten} 个同名的（原来那份已进 archive，没丢）：\n` + r.overwrittenItems.map((x) => `  · 「${x.title}」${x.was} → ${x.file}`).join('\n'));
        if (r.skipped) lines.push(`跳过 ${r.skipped} 个：\n` + r.skippedItems.map((x) => `  · ${x.title} —— ${x.reason}`).join('\n'));
        if (r.missing) lines.push(`没找到 ${r.missing} 个：\n` + r.missingItems.map((x) => `  · ${x.title} —— ${x.reason}`).join('\n'));
        if (r.moved) lines.push('搬到：\n' + r.items.map((x) => `  · 「${x.title}」${x.from} → ${x.to}${x.renamed ? '（改了名）' : ''}`).join('\n'));
        return lines.join('\n');
      } catch (e) {
        return `没搬成：${e?.message ?? e}`;
      }
    },
  });

  // ── 角色卡三件套（2026-11-30，1129 改造计划 第 1 项）─────────────────
  //
  // 边界（使用者 2026-11-29 定）：
  //   ① 只读**当前激活**那一张卡，读不到别的卡（roles\ 下还有傲娇助手/小鲸鱼等）
  //   ② 只写「## 二、我现在的样子」这一节，别的节、标题、文件头一律不许动
  //   ③ 每次写完备份 + 记账本，她能自己翻上次写了什么

  tool({
    name: 'dfy_role_read',
    readonly: true,
    description: '读你**现在这张**角色卡（全文 + 分节清单）。只能读当前激活的那张，读不到别的卡。'
      + '想看人格卡有没有被改过、或者想改「二、我现在的样子」之前先读一遍，用这个。',
    parameters: {},
    async execute() {
      const r = f.role.read();
      if (!r.ok) return `读角色卡失败：${r.error}`;
      const lines = [];
      lines.push(`【你现在这张卡】${r.name}（${r.chars} 字符）`);
      lines.push(`文件：${r.file}`);
      lines.push('');
      lines.push('分节：');
      for (const s of r.sections) lines.push(`  · ${s.heading}（${s.chars} 字符）`);
      lines.push('');
      lines.push(r.editable.heading
        ? `✅ 你能改的只有「${r.editable.heading}」这一节（现在 ${r.editable.chars} 字）。改它用 dfy_role_write。`
        : '⚠️ 没找到「## 二、我现在的样子」这一节，所以现在你改不了任何东西（要先让管理员确认卡结构）。');
      // 读完就记一笔"看过了"，消掉变更提醒
      try { f.role.markSeen(); } catch { /* 记不上不影响读 */ }
      lines.push('');
      lines.push('──── 全文 ────');
      lines.push(r.text);
      return lines.join('\n');
    },
  });

  tool({
    name: 'dfy_role_diff',
    readonly: true,
    description: '看你的角色卡自上次你看过之后改了什么：哪几节变了、各增减多少字。'
      + '老大改卡你随时可以检查；改的人是他，你只有知情权，没有否决权。',
    parameters: {},
    async execute() {
      const r = f.role.check();
      if (r.reason === 'no-role') return '读不到当前角色，查不了变更。';
      if (r.reason === 'stat-failed') return '角色卡文件读不了（可能刚被删或没权限）。';
      if (!r.changed) {
        return `角色卡没变（${r.name}，${r.to.size} 字节，最后改于 ${new Date(r.to.mtimeMs).toLocaleString('zh-CN')}）。`;
      }
      const lines = [];
      if (r.first) {
        lines.push(`第一次记录你的角色卡指纹：${r.name}（${r.to.size} 字节）。`);
        lines.push('以后它一变，我就能告诉你改了哪一节。');
      } else {
        const d = r.delta;
        lines.push(`【角色卡变了】${r.name}　${d >= 0 ? '+' : ''}${d} 字节`);
        lines.push(`上次看：${new Date(r.from.mtimeMs).toLocaleString('zh-CN')}（${r.from.size} 字节）`);
        lines.push(`现在　：${new Date(r.to.mtimeMs).toLocaleString('zh-CN')}（${r.to.size} 字节）`);
        lines.push('');
        // 按节比对：用当前版和"上次看过的"全文比不现实（只存了指纹），
        // 所以这里给的是"当前各节字数"，让她自己看哪节可疑；真正的 diff 要管理员那边看 git/备份。
        const cur = f.role.read();
        if (cur.ok) {
          lines.push('当前各节字数（和记忆里上一版对比）：');
          for (const s of cur.sections) lines.push(`  · ${s.heading}　${s.chars} 字符`);
        }
        lines.push('');
        lines.push('想读全文：dfy_role_read()');
      }
      try { f.role.markSeen(); } catch { /* 忽略 */ }
      return lines.join('\n');
    },
  });

  tool({
    name: 'dfy_role_write',
    description: '重写你角色卡里的「## 二、我现在的样子」这一节。**只能改这一节**，别的节、标题、文件头都不许动。'
      + '这一节是写你自己对自己的认知（每 2~4 周更新一次，不抄前面的卡、不写讨好人的那套）。'
      + '写完会备份并记一笔账，你以后能翻自己上次写了什么。',
    parameters: {
      text: { type: 'string', description: '这一节的新正文（50~3000 字）。只写正文，不要带「## 二、」标题' },
    },
    async execute(args) {
      const body = String(args?.text ?? '');
      const r = f.role.write(body);
      if (!r.ok) return `没写成：${r.error}`;
      try {
        f.role.ledger({
          at: new Date().toISOString(),
          role: r.name,
          section: '二、我现在的样子',
          charsBefore: r.charsBefore,
          charsAfter: r.charsAfter,
          delta: r.delta,
          sectionChars: r.sectionChars,
          backup: r.backup || '',
          newText: body.slice(0, 2000),
        });
      } catch { /* 账本写失败不影响正文 */ }
      return [
        `写好了 ✓ ${r.name} 的「二、我现在的样子」`,
        `这一节 ${r.sectionChars} 字　｜　整篇 ${r.charsBefore} → ${r.charsAfter} 字符（${r.delta >= 0 ? '+' : ''}${r.delta}）`,
        r.backup ? `旧版备份在：${r.backup}` : '（备份没写成，但正文已更新）',
        '账本记了一笔，你以后能翻自己上次写了什么。',
      ].join('\n');
    },
  });

  // ── 未完成事项（2026-11-30，1129 改造计划 第 4 项）──────────────────────
  //
  // 她说的：「答完就停，停在哪就停在哪。会话一断，中间那段就没了。」
  // 三个工具：记一条 / 收掉 / 看列表。**不做成闹钟**——只在挂满 3 小时且当天没提过时，
  // 在注入块里提一句（见 lib/unfinished.js 的 unfinishedNotice）。

  tool({
    name: 'dfy_task_pause',
    description: '记一条「没干完的事」：干到一半停下的、想接着弄的。'
      + '下次你醒来它会提醒你一句（挂满 3 小时后，一天最多提一次），不用自己记着。'
      + '做完用 dfy_task_close(id, "done")，不做了用 "dropped"。',
    parameters: {
      what: { type: 'string', description: '哪件事没干完（一句话，200 字以内）' },
      why: { type: 'string', description: '可选：卡在哪了 / 为什么停的' },
      resume: { type: 'string', description: '可选：下次从哪接着弄（写具体点，比如"从 3:00 接着剪"）' },
    },
    async execute(args) {
      const r = f.unfinished.add({ what: args?.what, why: args?.why, resume: args?.resume });
      if (!r.ok) return `没记上：${r.error}`;
      return `记下了 ✓ ${r.item.id}「${r.item.what}」\n现在挂着 ${r.activeCount} 条没干完的。`
        + (r.item.resume ? `\n下次从这儿接着弄：${r.item.resume}` : '');
    },
  });

  tool({
    name: 'dfy_task_close',
    description: '收掉一条没干完的事：做完了传 "done"，不做了传 "dropped"。'
      + '不删——挪进历史，你以后能翻"我推掉过什么"。',
    parameters: {
      id: { type: 'string', description: '事项 id（dfy_task_list 里那个，如 u_1）' },
      outcome: { type: 'string', description: '"done"（做完了）或 "dropped"（不做了）；不填默认 done' },
      note: { type: 'string', description: '可选：一句话交代（比如"推掉了，那天太忙"）' },
    },
    async execute(args) {
      const outcome = String(args?.outcome ?? 'done').trim().toLowerCase() === 'dropped' ? 'dropped' : 'done';
      const r = f.unfinished.close(args?.id, outcome, args?.note);
      if (!r.ok) return `没收成：${r.error}`;
      return `收掉了 ✓「${r.closed.what}」（${outcome === 'done' ? '做完' : '不做了'}，挂了 ${r.closed.days} 天）\n还挂着 ${r.activeCount} 条。`;
    },
  });

  tool({
    name: 'dfy_task_list',
    readonly: true,
    description: '看现在挂着哪些没干完的事（按"停得最久"排，最容易忘的在前）。',
    parameters: {},
    async execute() {
      const r = f.unfinished.list();
      if (!r.active.length) return '现在没有挂着的未完成事项。';
      const lines = [`挂着 ${r.active.length} 条没干完的：`];
      for (const x of r.active) {
        const days = Math.round((Date.now() - Number(x.startedAt || Date.now())) / 86400000 * 10) / 10;
        lines.push(`  · ${x.id}　${x.what}　（停了 ${days} 天${x.why ? `，卡在：${x.why}` : ''}）`);
        if (x.resume) lines.push(`      下次接着：${x.resume}`);
      }
      if (r.historyCount) lines.push(`\n（历史里还有 ${r.historyCount} 条收掉的）`);
      return lines.join('\n');
    },
  });

  // ── 跨会话时间线（2026-11-30，1129 改造计划 第 5 项）─────────────────────
  //
  // 她说的：「同一天里发生的事，散成几段，我自己拼不回来。」
  // 数据本来就共享，这里只是给一个**一次读全**的入口。**只读、按需查、不进注入**。

  tool({
    name: 'dfy_timeline',
    readonly: true,
    description: '看某一天你都干了什么——把私聊、日记、作品、信箱、B站值班日报**合成一条时间线**。'
      + '不填 day 就是今天。想知道"我这天到底干了啥"、或者两个窗口各干了什么对不对得上时用。'
      + '只读，不动任何数据。\n'
      + '\n⭐ **什么时候该用它**（2026-12-01 老大问「怎么让她主动想到用」，选的是这条）：\n'
      + '  · **写日记之前**——尤其是打算在正文里写「上午/下午/晚上」的时候。\n'
      + '    日记带的 `## HH:MM` 是准的，正文里的时段是估的；估错了以后翻起来会把自己骗住。\n'
      + '    2026-12-01 就发生过：19:01 才醒，日记写成「上午写完第八回、下午补纪要」。\n'
      + '  · **对不上时间的时候**——记不清某件事是今天还是昨天、上午还是晚上；\n'
      + '  · **想确认今天有没有白过的时候**——看它比翻五个文件夹快。\n'
      + '\n⚠️ 它只给**日期 + 小时分钟**，不替你判断事情重不重要。时刻准、结论你下。',
    parameters: {
      day: { type: 'string', description: 'YYYY-MM-DD；不填=今天' },
    },
    async execute(args) {
      const day = String(args?.day ?? '').trim() || undefined;
      // ⚠️ 2026-11-30 修的 bug：这里原来写 `paths.memoryDir`，但 registerTools 的作用域里
      //    没有 `paths`（那是插件入口里的局部变量，只有 facade `f` 能拿到）。
      //    结果是这个工具一调就抛 ReferenceError: paths is not defined —— 自检没测到，
      //    因为它只验证「工具注册了」，没真调过 timeline。现在改成走 facade。
      const dataRoot = String(f?.paths?.dataRoot ?? '');
      if (!dataRoot) return '时间线暂时不可用：拿不到数据根目录（facade.paths.dataRoot 为空）。';
      const tl = buildTimeline({ dataRoot, day });
      return renderTimeline(tl);
    },
  });

  log(`[dfy-memory] 已注册 ${registered.length} 个工具：${registered.join(', ')}`);
  return registered;
}

/**
 * 插件入口。
 * 行为：解析路径 → 建门面 → 注册工具（可用性交给守卫的开关）。
 * 启用时默认记录结构化运行日志，不记录原始参数。
 */
export function apply(ctx, config = {}) {
  const paths = resolvePaths(config);
  const log = (msg) => {
    try { ctx?.logger?.info?.(msg) } catch { /* 没有 logger 就算了 */ }
  };

  // 桥接的 config.json：既是调参的真源，也是目录同步的落点。先找出来，门面和路由都要用。
  const bridgeConfig = locateBridgeConfig(config, paths);
  const cfgProvider = () => toCfg(readTuning(bridgeConfig).values, paths.memoryDir);

  const binding = createBinding(config);
  const facade = createMemoryFacade(paths, { cfgProvider, bridgeRoot:bridgeConfig ? path.dirname(bridgeConfig) : "", binding, autonomy:config.autonomy,
    emotionMode:config.emotionMode,owner:()=>readBridgeConfig(bridgeConfig)?.ownerQQ });

  if (config.enabled === false) {
    log('[dfy-memory] 已禁用（enabled: false），数据层与工具都不启用');
    return;
  }

  const trace=createRuntimeLog(path.join(paths.stateDir,'logs'),'memory',config.runtimeLog,log);
  // 可选宿主服务。只读取会话摘要，不恢复 Agent，不读取消息。
  let sessionDirectory;
  ctx.inject?.(['sessionController','workspaceRegistry','sessionQuery'], host => {
    const archived = () => new Set(host.workspaceRegistry.archivedSessionIds);
    const revokeArchived = (ids = archived()) => {
      const current = binding.read();
      if (!current.chatSessionId || !ids.has(current.chatSessionId)) return;
      try { binding.change(null, current.revision); trace('binding',{bound:false,revision:current.revision+1}); }
      catch { log('[dfy-memory] 归档会话解绑失败，请检查绑定文件'); }
    };
    host.on('domain/changed',change=>{
      if(change.domain==='workspace' && change.table==='' && change.operation==='put'
        && Array.isArray(change.value?.archivedSessionIds)) {
        revokeArchived(new Set(change.value.archivedSessionIds));
      }
    });
    // 正常关闭窗口也会触发 disposed。仅当宿主确认会话已经不在持久化目录中时撤权。
    host.on('session/disposed', async session => {
      const current = binding.read();
      if (current.chatSessionId !== session.id) return;
      try {
        const records = await host.sessionQuery.listSessions();
        if (sessionDirectory === list && !records.some(r=>r.header.id===session.id))
          binding.change(null,current.revision);
      } catch { /* 宿主退出或换绑时不能据此推断会话已删除 */ }
    });
    revokeArchived();
    const list = async () => {
      const {items} = await host.sessionController.list({});
      const records = await host.sessionQuery.listSessions();
      const eligible = new Set(records.filter(({header}) => header.agentPreset !== 'dfy-reflect' &&
        header.origin?.kind !== 'subagent').map(({header}) => header.id));
      const excluded = archived();
      revokeArchived(excluded);
      return items.filter(item => !excluded.has(item.sessionId) && eligible.has(item.sessionId) && /^[\w-]{1,180}$/.test(item.sessionId))
        .map(item => ({id:item.sessionId,title:String(item.projections?.values?.title || '未命名会话')}));
    };
    sessionDirectory = list;
    return () => { if (sessionDirectory===list) sessionDirectory=undefined; };
  });
  const initial=binding.read();
  trace('start',{bound:!!initial.chatSessionId,revision:initial.revision,reason:initial.error,
    readOnly:config.readOnlyTools===true,mode:config.emotionMode==='multi'?'multi':'legacy'});
  ctx.effect?.(()=>()=>trace('stop'));
  let registered = [];
  ctx.effect?.(()=>binding.detachAll);
  ctx.on?.('agent/created', async ({agent} = {}) => {
    const allow = binding.authorize(agent);
    const local = agent?.ctx;
    if (!allow || !local || local === ctx) return;
    const attach = scoped => {
      if (!allow(agent) || !scoped.tools?.register || scoped.tools === ctx.tools) return;
      registered = registerTools(scoped, facade, log, config, allow,trace);
      trace('mount',{count:registered.length,revision:binding.read().revision,readOnly:config.readOnlyTools===true});
    };
    // Cordis 的 agent scope 需要单独声明依赖。等待注册完成再让宿主组装首轮工具。
    try { await binding.mount(local,'tools',attach); }
    catch(e){ trace('mount',{result:'error',reason:e?.code||e?.name}); throw e; }
  });

  // 自注入：**总是接线**，开关在每次求值时现读（设置页改了立刻生效，不用重启）。
  // 关着 → section 返回空串 → DSH 丢掉空 section → 等于没注入。
  const selfInjectFile = path.join(paths.dataRoot, SETTINGS_REL);
  const selfInjectWire = (() => {
    try {
      const bridgeCfg = (() => { try { return readBridgeConfig(bridgeConfig) || {}; } catch { return {}; } })();
      const ownerQQ = String(bridgeCfg.ownerQQ || '').trim();
      const holidaysFile = path.join(paths.stateDir, 'holidays.json');
      const build = (now, settings) => composeSelfInject({
        parts: settings?.parts,
        now,
        facade,
        who: ownerQQ,
        holidaysFile,
        log,
      });
      return wireSelfInject(ctx, { binding, trace, file: selfInjectFile, config: config?.selfInject ?? {}, build }, facade, log);
    } catch (error) {
      log('[dfy-memory] 自注入接线失败（不影响工具与数据）：' + (error?.message ?? error));
      return { ok: false, why: String(error?.message ?? error) };
    }
  })();
  {
    const cur = resolveSelfInject({ file: selfInjectFile, config: config?.selfInject ?? {} });
    log('[dfy-memory] 自注入当前：' + (cur.settings.enabled ? '开' : '关') + '（来源 ' + cur.source + '）→ 设置页「注入」tab 可改');
  }

  // 设置页的后端：/api/dfy-memory/*
  // 用 ctx.effect 包起来，插件卸载时路由会一起摘掉。
  if (ctx?.webServer?.register) {
    try {
      if (!bridgeConfig) log('[dfy-memory] 没找到桥接 config.json —— 调参和目录同步会是只读的');
      const asPaths = (p) => ({
        dataRoot: p.dataRoot,
        defaultDataRoot: DEFAULT_DATA_ROOT,
        envDataRoot: String(process.env.DFY_DATA_DIR || '').trim() || null,
        configDataRoot: String(config?.dataRoot || '').trim() || null,
        derived: {
          memory: p.memoryDir,
          diary: p.diaryDir,
          state: p.stateDir,
          works: p.worksDir,
          mailbox: p.mailDir,
          context: path.join(p.dataRoot, 'context'),
          archive: path.join(p.dataRoot, 'archive'),
        },
      });
      const hub = {
        trace,readOnly:config.readOnlyTools===true,
        listSessions: () => sessionDirectory?.(),
        panelAdmission: (req, peer) => {
          // 新版 DSH 在路由分发前认证，并把身份作为第三个参数传给 handler。
          if (peer !== undefined) {
            if (peer?.signal?.aborted) return 401;
            return peer?.principal?.kind === 'owner' ? 'accepted' : 403;
          }
          // 旧版由插件调用宿主校验。
          const connection = ctx.get?.('connection');
          if (typeof connection?.requestRejection !== 'function') return 'unavailable';
          return connection.requestRejection(req) ?? 'accepted';
        },
        settingsTokenFile:config.settingsTokenFile,
        // 报的是**这次 apply 真正用上的**路径，不拿旧 config 重新算一遍
        describe: () => ({
          ...asPaths(paths),
          source: String(process.env.DFY_DATA_DIR || '').trim()
            ? 'env'
            : (String(config?.dataRoot || '').trim() ? 'config' : 'default'),
        }),
        // 改完之后会变成什么（插件重启期间设置页要能立刻显示新值）
        previewPaths: (next) => {
          const p = resolvePaths({ ...config, dataRoot: next });
          return asPaths(p);
        },
        saveDataRoot: makeSaveDataRoot(ctx),
        binding,
        bridgeConfig,
        defaultDataRoot: DEFAULT_DATA_ROOT,
        // 调参：真源是桥接 config.json，读写都走 lib/tuning.js
        tuning: () => readTuning(bridgeConfig),
        spec: () => TUNING_SPEC,
        defaults: () => TUNING_DEFAULTS,
        saveTuning: (patch) => writeTuning(bridgeConfig, patch),
        // 自注入：设置页「注入」tab 读写（设置文件优先于 cordis.patch.yml）
        selfInject: () => selfInjectWire,
        // 设置页读写设置文件时的兜底基底（= cordis.patch.yml 的 selfInject），
        // 不能写死 {}：否则页面显示的和运行时生效的不是同一份
        selfInjectConfig: config?.selfInject ?? {},
      };
      const register = () => ctx.webServer.register({
        kind: 'prefix',
        path: '/api/dfy-memory',
        auth: 'required',
        handler: async (req, res, peer) => {
          try {
            await handleApi(req, res, new URL(req.url, 'http://127.0.0.1'), facade, paths, hub, peer);
          } catch (e) {
            trace('http',{result:'error',status:500,reason:e?.code||e?.name});
            try {
              res.statusCode = 500;
              res.setHeader('content-type', 'application/json; charset=utf-8');
              res.end(JSON.stringify({ ok: false, error: String(e?.message ?? e) }));
            } catch { /* 连接已断 */ }
          }
        },
      });
      if (typeof ctx.effect === 'function') ctx.effect(register, 'dfy-memory: /api/dfy-memory 路由');
      else register();
      log('[dfy-memory] 已挂 /api/dfy-memory（设置页用）');
    } catch (e) {
      log(`[dfy-memory] 挂路由失败（设置页会不可用，工具照常）：${e?.message ?? e}`);
    }
  } else {
    log('[dfy-memory] 没有 webServer 服务，跳过设置页端点');
  }

  log(`[dfy-memory] 已加载 · dataRoot=${paths.dataRoot} · memory=${paths.memoryDir} · 工具 ${registered.length} 个`);
}

/**
 * 找桥接的 config.json。
 * 顺序：DFY_BRIDGE_CONFIG > 插件 config.bridgeConfig > 插件仓库的兄弟目录
 *      （qq-bridge/plugins/dsh-dfy-memory → qq-bridge/config.json）> <dataRoot>/../qq-bridge。
 * 只认「长得像桥接配置」的那个；一个都不像就返回 null —— 绝不凭空造一个空文件出来
 * （2026-11-22 之前正是因为路径算错，把一个野 config.json 写到了数据目录里）。
 */
function locateBridgeConfig(config = {}, paths = {}) {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const cands = [];
  if (process.env.DFY_BRIDGE_CONFIG) cands.push(process.env.DFY_BRIDGE_CONFIG);
  if (config.bridgeConfig) cands.push(String(config.bridgeConfig));
  cands.push(path.join(here, '..', '..', 'config.json'));
  if (paths.dataRoot) cands.push(path.join(path.dirname(paths.dataRoot), 'qq-bridge', 'config.json'));
  for (const c of cands) {
    try {
      const abs = path.resolve(c);
      if (fs.existsSync(abs) && looksLikeBridgeConfig(abs)) return abs;
    } catch { /* 换下一个 */ }
  }
  return null;
}

/**
 * 改数据根目录：走 DSH 的 configEditor 写进 profile 的 cordis.patch.yml（用户层）。
 * 好处：升级插件不会把使用者的选择覆盖掉；改完插件自己重启一次，不用重启 DSH。
 * ⚠️ 存不了就抛错，不假装成功。
 */
function makeSaveDataRoot(ctx) {
  return async (next) => {
    const editor = typeof ctx?.get === 'function' ? ctx.get('configEditor') : undefined;
    const entry = ctx?.fiber?.entry;
    if (!editor?.edit || entry === undefined) {
      throw new Error('这个 profile 里存不了配置（没有 configEditor 服务，或拿不到当前插件行）');
    }
    await editor.edit(entry, (cur) => ({ ...(cur || {}), dataRoot: next }));
  };
}









