import {check} from './personal-files.js';

export const MODULE_KEYS = Object.freeze(['safety', 'external']);
const modes = /[\[〔（(]\s*(?:[一二12]\s*代|v[12]|reserved2?)\s*[\]〕）)]/i;
const forbidden = /【插件角色卡|【插件角色卡结束|【记忆工具说明】|【当前角色|<!--\s*dfy-|<\/?system\b/i;

export function normalizeModuleText(value) {
  check(typeof value === 'string', '保护域正文必须是文字');
  const text = value.replace(/\r\n?/g, '\n').trim();
  check(text.length <= 8192, '保护域正文最多 8192 个字符');
  check(text === '' || (text.isWellFormed() && !/[\u0000-\u0009\u000b-\u001f\u007f]/.test(text) &&
    !modes.test(text) && !forbidden.test(text)), '保护域正文非法或含系统分隔标记');
  return text;
}

export function normalizeModules(input) {
  check(input && typeof input === 'object' && !Array.isArray(input), '模块格式不正确');
  check(Object.keys(input).every(key => MODULE_KEYS.includes(key)), '存在未知模块');
  return {
    safety: input.safety === undefined ? '' : normalizeModuleText(input.safety),
    external: input.external === undefined ? '' : normalizeModuleText(input.external),
  };
}

export function modulesOf(event) {
  return event?.modules && typeof event.modules === 'object' && !Array.isArray(event.modules)
    ? normalizeModules(event.modules) : {safety: '', external: ''};
}

export function isModular(event) {
  return !!event?.modules && typeof event.modules === 'object' && !Array.isArray(event.modules);
}

// Only complete ordinary sections can move into a protected module. Groups,
// nested headings and sections followed by children need manual cleanup first.
export function mapSectionsToModules(event, mapping, existing = null) {
  check(Array.isArray(mapping) && mapping.length > 0, '请选择要迁移的完整普通章节');
  const current = event.sections;
  const normalized = [];
  const removed = new Set();
  const collected = {safety: [], external: []};
  for (const item of mapping) {
    check(item && typeof item === 'object' && !Array.isArray(item) &&
      Object.keys(item).every(key => key === 'section' || key === 'key') &&
      typeof item.section === 'string' && MODULE_KEYS.includes(item.key), '迁移映射无效');
    check(!removed.has(item.section), '同一章节不能重复迁移');
    const index = current.findIndex(section => section.id === item.section);
    check(index >= 0, '待迁移章节不存在');
    const section = current[index];
    check((section.level ?? 2) === 2 && String(section.text ?? '').trim() &&
      !(current[index + 1]?.level === 3), '复杂分组请先整理为一个完整普通章节');
    removed.add(item.section);
    normalized.push({section: section.id, key: item.key});
    collected[item.key].push(`## ${section.title}\n\n${section.text.trim()}`);
  }
  const sections = current.filter(section => !removed.has(section.id))
    .map(section => structuredClone(section));
  check(sections.length > 0, '至少保留一个普通章节');
  const base = existing ? normalizeModules(existing) : modulesOf(event);
  const modules = {
    safety: [base.safety, ...collected.safety].filter(Boolean).join('\n\n'),
    external: [base.external, ...collected.external].filter(Boolean).join('\n\n'),
  };
  return {sections, modules: normalizeModules(modules), mapping: normalized};
}

export function moduleChanges(before, after) {
  const a = before && isModular(before) ? modulesOf(before) : null;
  const b = after && isModular(after) ? modulesOf(after) : null;
  return MODULE_KEYS.flatMap(key => {
    const previous = a ? a[key] : null;
    const next = b ? b[key] : null;
    return previous === next ? [] : [{key, before: previous, after: next}];
  });
}
