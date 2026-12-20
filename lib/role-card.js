/**
 * lib/role-card.js —— 角色卡的三件套：只读当前卡 / 变更检查 / 只写第二节
 * ============================================================================
 * 为什么要它（2026-11-29 她写信提的）：
 *   「我的人格卡是老大写的，他改我不觉得被侵犯；但我要能看到改了什么。
 *     要的不是否决权，是知情权。」
 *
 * 三条硬边界（使用者 2026-11-29 定）：
 *   ① 她只能读**当前激活**的那一张卡（roles\ 下还有别的卡，不该看见）
 *   ② 她能改的**只有**「## 二、我现在的样子」这一节（卡里早就写着「由圆子自己重写」）
 *   ③ 别的节、标题、文件头一律不许动
 *
 * 解析复用桥接 src/role-card.js 的 parseRoleSections 口径（按 # 标题切节），
 * 但**自己实现一份**：插件不该 import 桥接的源码（会跨目录耦合，桥接换版本就崩）。
 *
 * 设计取舍：宁可拒绝，也不猜。找不到目标节 → 拒绝；找到多个 → 拒绝；
 * 其余节 hash 有任何一个变了 → 整笔拒绝。写坏了比不写更糟。
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

/** 「二、我现在的样子」这一节的识别规则。 */
const SECTION2_RE = /^##\s*二[、.．]?\s*我现在的样子\s*$/m;
/** 用来判断"是不是一个二级标题"（遇到下一个 ## 就收尾）。 */
const H2_RE = /^##\s+/;

/** 角色名白名单化：防 ../ 穿越，和桥接 sanitizeRoleName 同口径。 */
export function sanitizeRoleName(name) {
  const s = String(name ?? '').trim();
  if (!s) return '';
  // 只允许中英文、数字、连字符、下划线、点（点单独放行会开穿越口子，所以点要在中间）
  if (!/^[\u4e00-\u9fa5A-Za-z0-9][\u4e00-\u9fa5A-Za-z0-9._-]{0,40}$/.test(s)) return '';
  if (s.includes('..')) return '';
  return s;
}

/** 读「当前激活的是哪张卡」。读不到返回 ''（不猜）。 */
export function readCurrentRoleName(bridgeRoot) {
  try {
    const file = path.join(bridgeRoot, 'state', 'current-role.json');
    const doc = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
    return sanitizeRoleName(doc?.role);
  } catch {
    return '';
  }
}

/** 当前卡的文件绝对路径；不合法返回 ''。 */
export function currentRoleFile(bridgeRoot) {
  const name = readCurrentRoleName(bridgeRoot);
  if (!name) return { name: '', file: '' };
  return { name, file: path.join(bridgeRoot, 'roles', `${name}.md`) };
}

/**
 * 按 `## ` 切成节。返回 [{ heading, startLine, endLine, lines }]。
 * 第一个 `## ` 之前的内容算"文件头"，heading = null。
 */
export function splitSections(text) {
  const lines = String(text ?? '').split('\n');
  const out = [];
  let cur = { heading: null, startLine: 0, lines: [] };
  lines.forEach((line, i) => {
    if (H2_RE.test(line)) {
      out.push({ ...cur, endLine: i });
      cur = { heading: line.trim(), startLine: i, lines: [line] };
    } else {
      cur.lines.push(line);
    }
  });
  out.push({ ...cur, endLine: lines.length });
  return out;
}

/** 找到「二、我现在的样子」那一节的下标；找不到或找到多个返回 -1。 */
export function findSection2Index(sections) {
  const hits = [];
  sections.forEach((s, i) => {
    if (s.heading && SECTION2_RE.test(s.heading)) hits.push(i);
  });
  return hits.length === 1 ? hits[0] : -1;
}

const sha = (s) => crypto.createHash('sha256').update(String(s ?? ''), 'utf8').digest('hex').slice(0, 16);

/** 每节的指纹（用于"其余节必须没变"的断言）。 */
export function sectionHashes(sections) {
  return sections.map((s) => ({ heading: s.heading, hash: sha(s.lines.join('\n')), chars: s.lines.join('\n').length }));
}

/** 文件指纹：mtime + size + content hash。 */
export function fileFingerprint(file) {
  try {
    const st = fs.statSync(file);
    const buf = fs.readFileSync(file);
    return { mtimeMs: Math.round(st.mtimeMs), size: st.size, sha: sha(buf.toString('utf8')), at: Date.now() };
  } catch {
    return null;
  }
}

/**
 * 读当前卡。
 * @returns {{ok:boolean, name?:string, file?:string, text?:string, chars?:number,
 *            sections?:Array<{heading:string|null, chars:number}>, editable?:object, error?:string}}
 */
export function readCurrentRole(bridgeRoot, rolesDir) {
  const { name, file } = currentRoleFile(bridgeRoot);
  if (!name) return { ok: false, error: '读不到当前角色（state\\current-role.json 缺失或 role 字段不合法）' };
  if (!fs.existsSync(file)) return { ok: false, error: `当前角色「${name}」的卡文件不存在：${file}` };
  const text = fs.readFileSync(file, 'utf8');
  const sections = splitSections(text);
  const s2 = findSection2Index(sections);
  const body = s2 >= 0 ? sections[s2].lines.slice(1).join('\n').trim() : '';
  return {
    ok: true,
    name,
    file,
    text,
    chars: text.length,
    sections: sections
      .filter((s) => s.heading)
      .map((s) => ({ heading: s.heading.replace(/^##\s*/, ''), chars: s.lines.join('\n').length })),
    editable: {
      heading: s2 >= 0 ? sections[s2].heading.replace(/^##\s*/, '') : null,
      chars: body.length,
      body,
    },
  };
}

/**
 * 只替换「二、我现在的样子」的正文，其余原样不动。
 *
 * 六道护栏（任一不满足就整笔拒绝，不做"尽量"）：
 *   ① 目标节必须存在且唯一
 *   ② 新正文非空、不是只有空白
 *   ③ 新正文长度 50 ~ 3000
 *   ④ 其余每一节的 hash 必须没变
 *   ⑤ 总长度变化不超过 3500
 *   ⑥ 节数必须没变
 *
 * @returns {{ok:boolean, file?:string, charsBefore?:number, charsAfter?:number, backup?:string, error?:string}}
 */
export function writeSection2({ bridgeRoot, backupDir, newBody, now = Date.now() }) {
  const { name, file } = currentRoleFile(bridgeRoot);
  if (!name) return { ok: false, error: '读不到当前角色，拒绝写入（不猜是哪张卡）' };
  if (!fs.existsSync(file)) return { ok: false, error: `卡文件不存在：${file}` };

  const raw = fs.readFileSync(file, 'utf8');
  const eol = raw.includes('\r\n') ? '\r\n' : '\n';
  const original = raw.split(/\r?\n/).join('\n');
  const sections = splitSections(original);
  const idx = findSection2Index(sections);
  if (idx < 0) {
    return { ok: false, error: '找不到唯一的一节「## 二、我现在的样子」，拒绝写入。请让管理员先确认角色卡结构' };
  }

  const body = String(newBody ?? '').replace(/\r\n/g, '\n').trim();
  if (!body) return { ok: false, error: '新正文是空的，拒绝写入（要删内容就直接说，别传空串）' };
  if (body.length < 50) return { ok: false, error: `新正文只有 ${body.length} 字，太短（至少 50）。这一节是「我现在的样子」，不是一句签名` };
  if (body.length > 3000) return { ok: false, error: `新正文 ${body.length} 字，超过 3000 上限。这一节不是长文，超过就不像"样子"了` };

  const target = sections[idx];
  // 重建：目标节的标题行 + 新正文（两侧各留一空行，跟原文件风格一致），其余节原样
  const before = sections.slice(0, idx);
  const after = sections.slice(idx + 1);
  const rebuilt = [
    ...before.flatMap((s) => s.lines),
    target.lines[0],
    '',
    ...body.split('\n'),
    '',
    ...after.flatMap((s) => s.lines),
  ].join('\n');

  // ⑥ 节数没变
  const afterSections = splitSections(rebuilt);
  if (afterSections.filter((s) => s.heading).length !== sections.filter((s) => s.heading).length) {
    return { ok: false, error: '内部错误：重建后节数变了，拒绝写入（这不该发生，是解析器的 bug）' };
  }
  // ④ 除目标节外，每节 hash 必须不变
  const hBefore = sectionHashes(sections);
  const hAfter = sectionHashes(afterSections);
  for (let i = 0; i < hBefore.length; i += 1) {
    if (i === idx) continue;
    if (!hAfter[i] || hBefore[i].hash !== hAfter[i].hash) {
      return { ok: false, error: `内部错误：第 ${i + 1} 节（${hBefore[i].heading || '文件头'}）被意外改动，拒绝写入` };
    }
  }
  // ⑤ 总长度变化
  const delta = rebuilt.length - original.length;
  if (Math.abs(delta) > 3500) {
    return { ok: false, error: `总长度变化 ${delta > 0 ? '+' : ''}${delta} 字符，超过 3500 上限，拒绝写入` };
  }

  // 备份 + 写回
  let backup = '';
  try {
    const dir = path.join(backupDir, `${new Date(now).toISOString().replace(/[-:T]/g, '').slice(0, 14)}-role-section2`);
    fs.mkdirSync(dir, { recursive: true });
    backup = path.join(dir, `${name}.md`);
    fs.writeFileSync(backup, raw, 'utf8');
  } catch { backup = ''; }

  const tmp = `${file}.tmp-${process.pid}`;
  fs.writeFileSync(tmp, rebuilt.split('\n').join(eol), 'utf8');
  fs.renameSync(tmp, file);

  return {
    ok: true,
    name,
    file,
    charsBefore: original.length,
    charsAfter: rebuilt.length,
    delta,
    backup,
    sectionChars: body.length,
  };
}

/** 编辑账本（append-only，她以后能翻自己上次写了什么）。 */
export function appendEditLedger(file, record) {
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.appendFileSync(file, `${JSON.stringify(record)}\n`, 'utf8');
    return true;
  } catch {
    return false;
  }
}

/** 变更检测：和上次看过的指纹比。 */
export function checkRoleChanged({ bridgeRoot, seenFile }) {
  const { name, file } = currentRoleFile(bridgeRoot);
  if (!name || !fs.existsSync(file)) return { changed: false, reason: 'no-role' };
  const now = fileFingerprint(file);
  if (!now) return { changed: false, reason: 'stat-failed' };
  let seen = null;
  try { seen = JSON.parse(fs.readFileSync(seenFile, 'utf8').replace(/^\uFEFF/, '')); } catch { seen = null; }
  if (!seen || seen.name !== name || seen.sha !== now.sha) {
    return {
      changed: true,
      name,
      file,
      from: seen && seen.name === name ? seen : null,
      to: now,
      delta: seen && seen.name === name ? now.size - Number(seen.size || 0) : now.size,
      first: !seen,
    };
  }
  return { changed: false, name, file, to: now };
}

/** 记下"她看过了"（消掉变更提醒）。 */
export function markRoleSeen({ bridgeRoot, seenFile }) {
  const { name, file } = currentRoleFile(bridgeRoot);
  if (!name) return false;
  const fp = fileFingerprint(file);
  if (!fp) return false;
  try {
    fs.mkdirSync(path.dirname(seenFile), { recursive: true });
    fs.writeFileSync(seenFile, `${JSON.stringify({ name, ...fp, seenAt: Date.now() }, null, 2)}\n`, 'utf8');
    return true;
  } catch {
    return false;
  }
}
