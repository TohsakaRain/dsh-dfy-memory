import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { SETTINGS_REL, resolveSelfInject, wireSelfInject } from './lib/inject-self.js';
import { composeSelfInject, SELF_INJECT_PARTS } from './lib/inject-parts.js';
import { buildInjectionPlan, recentContext } from './lib/injection-plan.js';
import { createRuntimeLog } from './lib/runtime-log.mjs';
import { createBinding, watchBoundAgent } from './lib/session-binding.js';
import { listenChat } from './lib/chat-listener.js';
import { createMaintenance } from './lib/maintenance.js';
import { createSolitude } from './lib/solitude.js';
import { createDailyDiary } from './lib/daily-diary.js';
import { createStateOverviewWriter } from './lib/state-overview-writer.js';
import { handleApi, looksLikeBridgeConfig } from './lib/webapi.mjs';
import { TUNING_SPEC, TUNING_DEFAULTS, toCfg } from './lib/tuning.js';
import { bindingOptions, createPluginSettings } from './lib/plugin-settings.js';
import { contextWarning } from './lib/context-warning.js';

import { DEFAULT_DATA_ROOT, resolvePaths, describePaths } from './lib/data-paths.js';
import { createMemoryFacade } from './lib/memory-facade.js';
import { registerTools } from './lib/register-tools.js';
import { openChatDays } from './lib/chat-days.js';
import { createChatArchive } from './lib/chat-archive.js';
import { createChatSummary } from './lib/chat-summary.js';
import { buildMemoryGuide } from './lib/memory-guide.js';

export { DEFAULT_DATA_ROOT, resolvePaths, describePaths, createMemoryFacade, registerTools, wireSelfInject };

export const name = 'dfy-memory';

// 注册工具要 tools；设置页要 webServer。
export const inject = ['tools', 'webServer', 'systemPrompt'];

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

  // 旧配置用于迁移和可选的桥接联动。独立运行时不需要桥接目录。
  const bridgeConfig = locateBridgeConfig(config, paths);
  const settings=createPluginSettings({stateDir:paths.stateDir,bridgeConfig,ownerId:config.ownerId});
  // Native clients without the panel observer require an explicit single-source
  // declaration. Recheck the maintenance mode when the owner changes settings.
  const directFallback=config.chatDirectFallback===true && config.chatQQOwner==null &&
    !bridgeConfig && !config.bridgeConfig && !process.env.DFY_BRIDGE_CONFIG;
  const pureDsh=()=>directFallback && settings.tuning().values.maintenanceMode==='plugin-dsh';
  const cfgProvider = () => toCfg(settings.tuning().values, paths.memoryDir);

  const binding = createBinding(bindingOptions(ctx,config,paths));
  let chatDays = null;
  let chatArchive = null;
  let chatPaused = false;
  let registered = [];
  const ensureChatArchive = () => {
    // Closing chatJournal keeps every archive/summary lifecycle path inert and
    // leaves legacy Markdown readers in charge. An old database is just data.
    if (config.chatJournal !== true) return null;
    if (chatPaused) return null;
    if (chatArchive?.active?.()) return chatArchive;
    if (chatArchive) { try { chatDays?.close(); } catch {} chatDays = null; chatArchive = null; }
    try {
      const file=path.join(paths.stateDir,'chat-journal.sqlite');
      const days = openChatDays({file,binding,readOnly:config.readOnlyTools===true});
      if (!days) {
        if (config.readOnlyTools===true && fs.existsSync(file))
          log('[dfy-memory] 聊天归档在只读模式下无法兼容读取，请用可写实例完成数据库升级');
        return null;
      }
      chatDays = days;
      chatArchive = createChatArchive({days,paths,binding,tuning:settings.tuning,chatHandoff:config.chatHandoff,pureDsh});
      return chatArchive;
    } catch { return null; }
  };
  ctx.effect?.(() => () => {
    try { chatDays?.close(); } catch {}
    chatDays = null;
    chatArchive = null;
  });
  const facade = createMemoryFacade(paths, { cfgProvider, bridgeConfig, bridgeRoot:bridgeConfig ? path.dirname(bridgeConfig) : "", binding, autonomy:config.autonomy,
    chatJournal:config.chatJournal===true,
    chatArchive:ensureChatArchive, tuning:settings.tuning,
    memoryGuide:()=>buildMemoryGuide({names:registered,readOnly:config.readOnlyTools===true,
      mode:config.chatJournal===true?(ensureChatArchive()?.settings?.()?.mode??null):null}),
    emotionMode:config.emotionMode,owner:settings.owner,readOnlyTools:config.readOnlyTools });

  if (config.enabled === false) {
    log('[dfy-memory] 已禁用（enabled: false），数据层与工具都不启用');
    return;
  }

  if (!config.readOnlyTools) {
    try { facade.works.ensure(); }
    catch (err) { log('[dfy-memory] 作品库初始化失败：' + err.message); }
  }
  const trace=createRuntimeLog(path.join(paths.stateDir,'logs'),'memory',config.runtimeLog,log);
  if(!config.readOnlyTools)ctx.effect?.(()=>{
    const sweep=()=>{
      if(!binding.read().chatSessionId)return;
      if(!facade.personal.sweep().ok)log('[dfy-memory] 个人档案灾备清理未完成，将在下次检查时重试');
      if(!facade.role.refreshView().ok)log('[dfy-memory] 人格卡阅读版未更新，请检查同名文件或目录权限');
    };
    sweep();
    const timer=setInterval(sweep,3600000);
    timer.unref?.();
    return ()=>clearInterval(timer);
  });
  // 可选宿主服务。只读取会话摘要，不恢复 Agent，不读取消息。
  let listener, chatSummary;
  const archive=config.chatJournal===true && config.readOnlyTools!==true;
  if(archive)ctx.inject?.(['agents'],host=>{
    const active=listenChat({host,binding,file:path.join(paths.stateDir,'chat-journal.sqlite'),trace,
      chatQQOwner:config.chatQQOwner,chatHandoff:config.chatHandoff,directFallback,pureDsh});
    listener=active;
    return ()=>{if(listener===active)listener=undefined;active.stop();};
  });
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
  ctx.effect?.(()=>binding.detachAll);
  const maintenance=createMaintenance({stateDir:paths.stateDir, binding, tuning:settings.tuning,chatJournal:archive,
    chatArchive:ensureChatArchive,
    facade, trace, readOnly:config.readOnlyTools===true, log:msg=>log('[dfy-memory] '+msg)});
  ctx.effect?.(maintenance.start);
  const overviewWriter=createStateOverviewWriter({
    stateDir:paths.stateDir,binding,emotionMode:config.emotionMode,readOnly:config.readOnlyTools===true,
    paths,readHealth:()=>ensureChatArchive()?.health?.()??null,
    log:msg=>log('[dfy-memory] '+msg),
  });
  ctx.effect?.(()=>overviewWriter.start());
  let solitude, storedHost;
  ctx.inject?.(['workspaceRegistry','sessionPersistence','sessionController'],host=>{
    storedHost=host;
    return ()=>{if(storedHost===host) storedHost=undefined;};
  });
  ctx.inject?.(['agents','sessions','llm'],host=>{
    const diary=createDailyDiary({host,binding,facade,stateDir:paths.stateDir,tuning:settings.tuning,
      role:config.autonomy?.roleCore,readOnly:config.readOnlyTools===true,stored:()=>storedHost,
      busy:()=>worker.busy(),trace});
    const worker=createSolitude({host,binding,stored:()=>storedHost,autonomy:facade.autonomy,config:config.autonomy,
      readOnly:config.readOnlyTools===true,diary,trace});
    const summary=archive?createChatSummary({host,binding,archive:ensureChatArchive,
      busy:()=>worker.busy()||diary.running(),stored:()=>storedHost,
      readOnly:config.readOnlyTools===true,tuning:settings.tuning,trace}):null;
    chatSummary=summary;
    solitude=worker;
    host.on('session/event',worker.activity);
    host.on('session/event',diary.activity);
    if(summary)host.on('session/event',summary.activity);
    const stop=worker.start();
    const stopDiary=diary.start();
    const stopSummary=summary?.start?.() ?? (()=>{});
    return ()=>{stopSummary();stopDiary();stop();
      if(chatSummary===summary)chatSummary=undefined;
      if(solitude===worker) solitude=undefined;};
  });
  watchBoundAgent(ctx,binding,async ({agent} = {}) => {
    const allow = binding.authorize(agent);
    if(allow) solitude?.attached(agent);
    const local = agent?.ctx;
    if (!allow || !local || local === ctx) return;
    const attach = scoped => {
      if (!allow(agent) || !scoped.tools?.register || scoped.tools === ctx.tools) return;
      registered = registerTools(scoped, facade, log, config, allow,trace);
      if(config.readOnlyTools!==true && scoped.on && scoped.get){
        scoped.on('agent/pre-step', contextWarning({agent,allow,tuning:settings.tuning,
          meter:()=>scoped.get('tokenMeter')}), {prepend:true});
      }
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
      const owner = settings.owner;
      const holidaysFile = path.join(paths.stateDir, 'holidays.json');
      const build = (now, current) => composeSelfInject({
        parts: current?.parts,
        promiseMode: settings.tuning().values.promiseMode,
        readOnly: config.readOnlyTools === true,
        now,
        facade,
        who: owner(),
        holidaysFile,
        log,
      });
      const buildTurn = (now, {parts}, messages) => {
        const partsParam = parts.length === SELF_INJECT_PARTS.length ? 'all' : parts.join(',');
        const readOnly = config.readOnlyTools === true;
        const plan = buildInjectionPlan({facade, paths, who:owner(), now, partsParam,
          readOnly, values:settings.tuning().values, native:true, messages});
        return {...plan, selfContext:recentContext(facade, partsParam, readOnly)};
      };
      return wireSelfInject(ctx, { binding, trace, file: selfInjectFile, config: config?.selfInject ?? {}, build, buildTurn }, facade, log);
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
      if (!bridgeConfig) log('[dfy-memory] 独立运行，记忆参数由插件管理');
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
          personal: p.personalDir,
          mailbox: p.mailDir,
          context: path.join(p.dataRoot, 'context'),
          archive: path.join(p.dataRoot, 'archive'),
        },
      });
      const hub = {
        chatJournal:archive,
        chatQQ:archive && config.chatQQOwner ? batch=>listener?.receive(batch):undefined,
        pauseChat:value=>{
          chatPaused=!!value;
          if(chatPaused){
            ensureChatArchive()?.pause(true);
            listener?.pause?.(true);
            try{chatDays?.close();}catch{}
            chatDays=null;
            chatArchive=null;
          } else {
            listener?.pause?.(false);
          }
        },
        chatSettings:()=>({enabled:archive,archive:archive?ensureChatArchive():null,
          readOnly:config.readOnlyTools===true,tuning:settings.tuning}),
        cancelChatSummary:()=>chatSummary?.interrupt?.(),
        chatQQOwner:config.chatQQOwner,
        chatOrigin:archive?evidence=>{
          if(!listener)throw Error('Chat listener unavailable');
          return listener.register(evidence);
        }:undefined,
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
        owner: settings.owner,
        tuning: settings.tuning,
        maintenance,
        pauseStateOverview:overviewWriter?value=>overviewWriter.pause(value):undefined,
        solitude:()=>solitude,
        spec: () => TUNING_SPEC,
        defaults: () => TUNING_DEFAULTS,
        saveTuning: settings.saveTuning,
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
  if(config.bridgeConfig===false)return null;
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
