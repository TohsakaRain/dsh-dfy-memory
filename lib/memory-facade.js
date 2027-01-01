import path from 'node:path';
import fs from 'node:fs';
import { loadStore, addMemory, recallMemories, touchMemory, updateMemory, forgetMemory, statsMemories, recallForPrompt, renderMarkdown, TIERS, DEFAULT_TUNING, maintainMemories, lifecycleOf, blurText, tuningFromCfg, touchMany, exportMarkdown, settleMemories, unsettleMemories, tierOf, gistOf } from './memory-store.js';
import { sendLetter, listLetters, readLetter, mailStats } from './mailbox.js';
import { searchArchive, getArchive, statsArchive, archiveHint } from './archive.js';
import { listWindow, readWindowFile, rollWindow, summarizeDay, windowHint, contextDir, debugInfo as windowDebugInfo } from './window.js';
import { dayOf, extractEvents } from './chatlog.js';
import { exportDaily, archiveLogStats, retainArchivedPrefix } from './daily-archive.js';
import { lastCompactionAt } from './chatlog.js';
import { addUnfinished, closeUnfinished, listUnfinished, unfinishedNotice } from './unfinished.js';
import {pluginRoles} from './plugin-roles.js';
import { loadEmotion, saveEmotion, setMood, clearMood, currentMood, setAffinity, getAffinity, listAffinity, formatEmotionLines, moodTrend, changesToday, recentGround } from './emotion.js';
import { loadCommitments, saveCommitments, addCommitment, updateCommitment, listCommitments, dueCommitment, markNotified, dropCommitment, formatCommitments } from './commitments.js';
import { appendEntry as diaryAppend, readDay as diaryRead, listDays as diaryList, statusSnapshot as diaryStatus, todayStr as diaryToday } from './diary.js';
import { ensureDir as worksEnsure, saveWork, saveTextWork, saveImageWork, listWorks, readWork, statsWorks, worksHint, CATEGORIES as WORK_CATEGORIES, archiveWork, listVersions, restoreWork, saveDraft, listDrafts, readDraft, finalizeDraft, listProjects, createProject, renameProject, moveWork, cleanDrafts, overviewWorks, checkWorks, repairWorks, sanitizeProject } from './works.js';
import { createBinding } from './session-binding.js';
import { personalArchive } from './personal-archive.js';
import { createAutonomy } from './autonomy.js';
import { feelingSnapshot } from './feelings.js';
import { resolveFeeling, todayMoodCount } from './emotion.js';
import { TUNING_DEFAULTS, toCfg } from './tuning.js';
import {openChatDays} from './chat-days.js';
import {createChatArchive} from './chat-archive.js';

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
  // 运行时由插件提供当前有效参数，直接创建门面时保留默认值。
  const cfgProvider = typeof opts.cfgProvider === 'function'
    ? opts.cfgProvider
    : () => toCfg(TUNING_DEFAULTS, paths.memoryDir);
  const personal=personalArchive(paths,opts.binding,opts.readOnlyTools===true);
  const journalMode = opts.chatJournal === true;
  const hasExternalArchive = opts.chatArchive !== undefined;
  const providedArchive = () => (typeof opts.chatArchive === 'function' ? opts.chatArchive() : opts.chatArchive ?? null);
  let archive = providedArchive() ?? null;
  let archiveDays = opts.chatDays ?? null;
  function chatArchive(){
    const external = providedArchive();
    if(external) return external;
    if(hasExternalArchive) return null;
    if(archive) return archive;
    if(!journalMode || !opts.binding) return null;
    try {
      if(!archiveDays) archiveDays = openChatDays({
        file: path.join(paths.stateDir, 'chat-journal.sqlite'),
        binding: opts.binding, clock: opts.clock, readOnly: opts.readOnlyTools===true,
      });
      if(!archiveDays) return null;
      archive = createChatArchive({days: archiveDays, paths, binding: opts.binding, chatHandoff:opts.chatHandoff,
        tuning: opts.tuning ?? (() => ({values: {maintenanceMode: 'plugin-dsh', lifecycleEnabled: true}})),
        clock: opts.clock});
      return archive;
    } catch { return null; }
  }
  function chatReader(){
    if(!journalMode && !archive) return null;
    const a = chatArchive();
    if(!a) return {journal: true};
    return {journal: true, windowHint: () => a.hint(), pendingDays: (limit) => a.promptPendingDays(limit),
      stats: () => a.stats(), listDays: () => a.listDays()};
  }
  return {
    paths,personal,chatJournal: journalMode,
    get chatArchive(){ return chatArchive(); },
    role:pluginRoles({dataRoot,bridgeRoot:opts.bridgeRoot,bridgeConfig:opts.bridgeConfig,personal,
      guide:opts.memoryGuide}),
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
      forPrompt: (now = Date.now(), capture) => recallForPrompt(cfgProvider(), now, {capture, chat: chatReader()}),
      /** 全量块（每 N 轮那份"完整回忆"）。2026-11-29 新增。 */
      forPromptFull: (now = Date.now(), capture) => recallForPrompt(cfgProvider(), now, { variant: 'full', capture, chat: chatReader() }),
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
      update: (input) => updateCommitment(commitmentsFile, input),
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
      save: (input) => saveWork(paths.worksDir, input),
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
      get dir(){ return chatArchive()?.ctxDir ?? ctxDir; },
      list: () => chatArchive() ? chatArchive().listWindow() : (journalMode ? [] : listWindow(ctxDir)),
      get: (day) => chatArchive() ? chatArchive().windowGet(day) : (journalMode ? null : readWindowFile(ctxDir, day)),
      // 一次做两件事：滚窗口 + 导出按天归档（都只读会话日志，抽取一次共用）
      roll: (events, scheduled) => {
        if(opts.chatJournal)throw Error('Legacy chat roll disabled during journal capture');
        const binding = opts.binding?.read();
        if (scheduled) {
          const {now,mode,grant}=scheduled;
          if (!grant || binding?.grant!==grant) throw Error('Binding changed');
          const source=extractEvents({...binding,strict:true,nativeChat:mode==='plugin-dsh'});
          // 本地任务只处理已结束的日期。此前由桥接保存的当天快照可按前缀补齐。
          const today=dayOf(now);
          const completed=source.filter(e=>dayOf(e.ts)<today);
          if (!completed.length) return {events:0,written:[],removed:[],kept:[]};
          const rows=retainArchivedPrefix(dataRoot,completed,binding.boundAt);
          if (opts.binding.read().grant!==grant) throw Error('Binding changed');
          const archiveLog=exportDaily({dataRoot,events:rows,now});
          return {...rollWindow({ctxDir,events:rows,now,pruneRedundant:true}),archiveLog,events:rows.length};
        }
        const ev = events ?? retainArchivedPrefix(dataRoot, extractEvents(binding), binding?.boundAt);
        if (!ev.length) return { written: [], kept: [], removed: [], events: 0, skipped: true };
        const w = rollWindow({ ctxDir, events: ev });
        let a = { written: [], skipped: [], days: 0 };
        try { a = exportDaily({ dataRoot, events: ev }); } catch (e) { a = { error: String(e?.message ?? e) }; }
        return { ...w, archiveLog: a, events: ev.length };
      },
      summarize: (day, text) => {
        if(chatArchive()) return chatArchive().summarize(day, text);
        if(journalMode) throw Error('Chat archive unavailable');
        return summarizeDay({ ctxDir, day, text });
      },
      hint: () => chatArchive() ? chatArchive().hint() : (journalMode ? '' : windowHint(ctxDir)),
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
      archiveLog: () => chatArchive() ? chatArchive().stats()
        : (journalMode ? {days: 0, first: null, last: null, dir: null} : archiveLogStats(dataRoot)),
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
    },
  };
}
