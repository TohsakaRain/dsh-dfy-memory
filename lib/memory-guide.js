import {safeSlice} from './text-slice.js';

const READ = new Set(['dfy_memory_recall', 'dfy_context_search', 'dfy_context_raw', 'dfy_timeline']);
const WRITE = new Set(['dfy_memory_save', 'dfy_memory_update', 'dfy_context_summarize']);
const KNOWN = new Set([...READ, ...WRITE]);

function clip(text, max = 600) {
  const compact = String(text ?? '').trim();
  const cut = safeSlice(compact, 0, max).text;
  if (cut.length >= compact.length) return cut;
  const at = Math.max(cut.lastIndexOf('。'), cut.lastIndexOf('！'), cut.lastIndexOf('？'), cut.lastIndexOf('\n'));
  return (at >= Math.floor(cut.length * 0.5) ? cut.slice(0, at + 1) : cut).trim();
}

// Built only from the tools actually mounted for the current bound agent.
// It never grants capabilities or writes back into a role card.
export function buildMemoryGuide({ names = [], mode = 'A', readOnly = false } = {}) {
  const unique = [...new Set((Array.isArray(names) ? names : []).filter(name => typeof name === 'string'))];
  const available = new Set(unique.filter(name => KNOWN.has(name) && (!readOnly || READ.has(name))));
  if (!available.size) return '';
  const lines = [];
  if (available.has('dfy_memory_recall')) lines.push('用 dfy_memory_recall 核实原话，不凭印象补事实；事实、承诺和聊天原文分开记录，不把提议当成已完成。');
  if (available.has('dfy_context_search')) lines.push('用 dfy_context_search 查找当前绑定范围内的聊天片段。');
  if (available.has('dfy_context_raw')) lines.push('补摘要前先用 dfy_context_raw 连续读完当日原文；未读完或版本变化时重读，不能凭片段摘要。');
  if (available.has('dfy_context_summarize')) lines.push('仅当当日原文完整且版本未变时，才用 dfy_context_summarize 写日摘要。');
  if (available.has('dfy_memory_save') || available.has('dfy_memory_update')) {
    lines.push('确认需要长期保留的事实再用 dfy_memory_save / dfy_memory_update 保存；聊天里的承诺另按承诺记录处理。');
  }
  if (readOnly) lines.push('当前为只读工具模式：只能核实和读取，不能写入记忆、摘要或档案。');
  else if (mode === 'B') lines.push('当前 B 模式：插件后台处理符合条件的完整日；正在处理或已完成的日期不要重复催写，失败或耗尽后仍可手动补写。');
  else if (mode === 'C') lines.push('当前 C 模式：先等你手写日摘要，宽限期内不派后台；到期后插件才补空缺。');
  else if (mode === 'A') lines.push('当前 A 模式：完整原文形成后由你连续读完再用摘要工具手写，不新增后台模型请求。');
  else lines.push('归档模式未启用或不可确定：只按现有手动工具使用，不假定后台正在整理。');
  return clip(lines.join('\n'));
}
