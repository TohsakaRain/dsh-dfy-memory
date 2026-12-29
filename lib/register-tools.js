import { registerIntentionTool } from './tools-intention.js';
import { registerSearchTool } from './tools-search.js';
import { createProjectPicker } from './work-projects.js';
import { registerLibraryTools } from './tools-library.js';
import { createToolRegistrar } from './toolkit.mjs';

import { registerJournalTools } from './tools-journal.js';
import { registerMemoryTools } from './tools-memory.js';
import { registerContextTools } from './tools-context.js';
import { registerEmotionTools } from './tools-emotion.js';
import { registerWorksTools } from './tools-works.js';
import { registerPersonalTools } from './tools-personal.js';
import { registerArchiveTools } from './tools-personal-archive.js';

/**
 * 正常注册 53 个工具，readOnlyTools 模式只注册 19 个。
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
  registerIntentionTool(tool, f, trace);
  registerJournalTools(tool, f, pluginConfig);
  registerMemoryTools(tool, f);
  registerContextTools(tool, f);
  registerSearchTool(tool, f);
  registerEmotionTools(tool, f, trace);
  const pickProject = createProjectPicker(f);
  registerWorksTools(tool, f, pickProject);
  registerLibraryTools(tool, f, pickProject);
  registerPersonalTools(tool, f);
  registerArchiveTools(tool, f);
  log(`[dfy-memory] 已注册 ${registered.length} 个工具：${registered.join(', ')}`);
  return registered;
}
