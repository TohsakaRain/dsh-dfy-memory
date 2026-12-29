import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { verifyPersonalCopy } from './personal-store.js';
import { verifyRoleCopy } from './plugin-roles.js';

/** 数据根目录下的标准子目录（设置页要按这个顺序列）。 */
export const SUBDIRS = ['memory', 'diary', 'state', 'works', 'persona', 'mailbox', 'context', 'archive'];

/* ── 桥接 config.json：读 / 原子写 ─────────────────────────────────────── */

export function readBridgeConfig(configPath) {
  if (!configPath) return {};
  try {
    return JSON.parse(fs.readFileSync(configPath, 'utf8').replace(/^\uFEFF/, ''));
  } catch {
    return {};
  }
}

/** 读-改-写（原子：写临时文件再 rename）。 */
export function patchBridgeConfig(configPath, mutate) {
  if (!configPath) throw new Error('没有桥接 config.json 的路径');
  const before = readBridgeConfig(configPath);
  const doc = typeof mutate === 'function' ? mutate(JSON.parse(JSON.stringify(before))) : before;
  if (!doc) throw new Error('mutate 没有返回配置对象');
  const tmp = `${configPath}.tmp-${process.pid}`;
  fs.writeFileSync(tmp, `${JSON.stringify(doc, null, 2)}\n`, 'utf8');
  fs.renameSync(tmp, configPath);
  return doc;
}

/**
 * 认一个「像桥接配置」的 json：至少得有 role / memory / snowluma / injection 之一。
 * 用来挡住「路径算错 → 凭空写出一个空 config.json」这种事。
 */
export function looksLikeBridgeConfig(file) {
  if (!file) return false;
  try {
    const doc = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
    if (!doc || typeof doc !== 'object' || Array.isArray(doc)) return false;
    return ['role', 'memory', 'snowluma', 'injection', 'ownerQQ', 'agentPreset'].some((k) => k in doc);
  } catch {
    return false;
  }
}

/* ── 目录体检 / 浏览 ──────────────────────────────────────────────────── */

export const isDir = (p) => {
  try { return fs.statSync(p).isDirectory(); } catch { return false; }
};

const countFiles = (dir, ext, depth = 3) => {
  let n = 0;
  const walk = (d, left) => {
    let items;
    try { items = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const it of items) {
      if (it.isDirectory()) { if (left > 0) walk(path.join(d, it.name), left - 1); }
      else if (it.name.toLowerCase().endsWith(ext)) n += 1;
    }
  };
  walk(dir, depth);
  return n;
};

/** Windows 盘符 / POSIX 根。 */
export function listDrives() {
  if (process.platform !== 'win32') return ['/'];
  const out = [];
  for (const ch of 'CDEFGHIJKLMNOPQRSTUVWXYZAB') {
    if (fs.existsSync(`${ch}:\\`)) out.push(`${ch}:\\`);
  }
  return out;
}

/**
 * 给一个候选数据目录做体检 —— 改目录前最该看的东西：
 * 这个位置存不存在、能不能写、里面是不是已经有人格数据了。
 */
export function probeDataRoot(target) {
  const out = {
    path: '', exists: false, isDir: false, writable: false,
    subdirs: {}, memoryTotal: null, diaryDays: 0,
  };
  if (!target || !String(target).trim()) return out;
  const p = path.resolve(String(target));
  out.path = p;
  try {
    const st = fs.statSync(p);
    out.exists = true;
    out.isDir = st.isDirectory();
  } catch { return out; }
  if (!out.isDir) return out;
  try { fs.accessSync(p, fs.constants.W_OK); out.writable = true; } catch { /* 只读 */ }
  for (const s of SUBDIRS) out.subdirs[s] = isDir(path.join(p, s));
  try {
    const doc = JSON.parse(fs.readFileSync(path.join(p, 'memory', 'memory.json'), 'utf8').replace(/^\uFEFF/, ''));
    const list = Array.isArray(doc) ? doc : (Array.isArray(doc?.entries) ? doc.entries : []);
    out.memoryTotal = list.length;
  } catch { /* 没有 memory.json */ }
  out.diaryDays = countFiles(path.join(p, 'diary'), '.md');
  return out;
}

/** 两个目录的关系 —— 挡住「把新目录指到老目录里面」这种会串数据的操作。 */
export function relateDirs(from, to) {
  const a = path.resolve(String(from || ''));
  const b = path.resolve(String(to || ''));
  const norm = (s) => s.toLowerCase().replace(/[\\/]+$/, '');
  const A = norm(a); const B = norm(b);
  if (A === B) return 'same';
  if (B.startsWith(`${A}${path.sep}`) || B.startsWith(`${A}/`)) return 'inside';
  if (A.startsWith(`${B}${path.sep}`) || A.startsWith(`${B}/`)) return 'contains';
  return 'other';
}

/**
 * 用系统文件管理器打开一个目录。
 * Windows 走 explorer.exe（它的退出码经常非 0，所以不等到退出、也不看结果）；
 * macOS 用 open，Linux 用 xdg-open。打不开不该让整个请求 500，所以只 unref。
 */
export function openInFileManager(dir) {
  const target = path.resolve(String(dir));
  const [cmd, args] = process.platform === 'win32'
    ? ['explorer.exe', [target]]
    : process.platform === 'darwin'
      ? ['open', [target]]
      : ['xdg-open', [target]];
  const child = spawn(cmd, args, { detached: true, stdio: 'ignore' });
  child.on('error', () => { /* 打不开就算了，别抛 */ });
  child.unref();
  return target;
}

/** 列一个目录下的子目录（设置页「浏览…」）。 */
export function listDir(target) {
  const drives = listDrives();
  if (!target || !String(target).trim()) {
    return { path: null, parent: null, dirs: [], drives };
  }
  const p = path.resolve(String(target));
  const st = fs.statSync(p); // 不存在 / 无权限时由调用方接住，给 400
  if (!st.isDirectory()) throw new Error(`${p} 不是目录`);
  const names = [];
  for (const it of fs.readdirSync(p, { withFileTypes: true })) {
    if (it.name.startsWith('$')) continue;
    if (it.name === 'System Volume Information') continue;
    if (it.isDirectory() || (it.isSymbolicLink() && isDir(path.join(p, it.name)))) names.push(it.name);
  }
  names.sort((x, y) => x.localeCompare(y, 'zh'));
  const parent = path.dirname(p);
  return { path: p, parent: parent && parent !== p ? parent : null, dirs: names, drives };
}

/**
 * 递归复制一棵目录树，返回复制了多少文件 / 目录。
 * 符号链接跳过 —— 不把别处的东西拖进数据目录。
 */
function copyTree(src, dst, acc = { files: 0, dirs: 0, links: 0, skipped: 0 }) {
  fs.mkdirSync(dst, { recursive: true });
  for (const it of fs.readdirSync(src, { withFileTypes: true })) {
    // 🚫 不搬 .git：数据目录 2026-11-22 起可能是个 git 仓库（使用者把记忆提交到私有仓库），
    // 而换数据目录时把几十 MB 的版本库连同历史一起拷过去既慢又没意义 ——
    // 新目录想要版本管理就自己 git init。
    if (it.name === '.git') { acc.skipped += 1; continue; }
    const s = path.join(src, it.name);
    const d = path.join(dst, it.name);
    if (it.isDirectory()) { acc.dirs += 1; copyTree(s, d, acc); }
    else if (it.isSymbolicLink()) { acc.links += 1; }
    else { fs.copyFileSync(s, d); acc.files += 1; }
  }
  return acc;
}

const stampNow = () => {
  const d = new Date();
  const p = (n, w = 2) => String(n).padStart(w, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
};

/**
 * 换数据目录 = **搬数据**，不是让使用者自己拷。
 *
 * 顺序刻意是「先复制 → 校验 → 再动旧目录」，任何一步失败都不会让数据只剩一份：
 *   1. 目标已存在且有数据 → 直接拒绝（两份人格不能合并）
 *   2. 递归复制
 *   3. 校验记忆条数一致
 *   4. 旧目录**改名留底**（`<旧路径>.moved-<时间戳>`），不删
 *      —— 改名的意思是"它不再是活的那份"，但随时能拿回来
 *
 * 改名失败（有文件被占用）时旧目录原地不动，并在结果里如实说明。
 */
export function moveDataRoot(from, to) {
  const src = path.resolve(String(from || ''));
  const dst = path.resolve(String(to || ''));
  if (!src || !dst || relateDirs(src, dst) === 'same') return { moved: false, reason: 'same' };
  if (relateDirs(src,dst)!=='other') throw new Error('数据目录不可嵌套');
  if (fs.lstatSync(path.join(dst,'persona'),{throwIfNoEntry:false})) throw new Error('目标目录已有个人档案库');
  if (!fs.existsSync(src)) return { moved: false, reason: 'missing' };
  if (!isDir(src)) throw new Error(`${src} 不是目录`);

  const before = probeDataRoot(src);
  const dstP = probeDataRoot(dst);
  if (dstP.exists && !dstP.isDir) throw new Error(`${dst} 是个文件，不是目录`);
  if (dstP.exists) {
    const hasData = (typeof dstP.memoryTotal === 'number' && dstP.memoryTotal > 0)
      || dstP.diaryDays > 0
      || Boolean(dstP.subdirs.works || dstP.subdirs.state || dstP.subdirs.mailbox);
    if (hasData) {
      throw new Error(`目标目录里已经有数据了（记忆 ${dstP.memoryTotal ?? 0} 条 · 日记 ${dstP.diaryDays} 天）。`
        + '两份人格不能合并，换个空目录吧。');
    }
  }

  verifyPersonalCopy(src,src);
  verifyRoleCopy(src,src);
  let acc;
  try { acc=copyTree(src,dst); }
  catch (error) {
    if (before.subdirs.persona) throw new Error('数据复制失败，请检查目标目录权限和剩余空间。原目录保持不变。');
    throw error;
  }
  verifyPersonalCopy(src,dst);
  verifyRoleCopy(src,dst);
  const after = probeDataRoot(dst);
  if (typeof before.memoryTotal === 'number' && after.memoryTotal !== before.memoryTotal) {
    throw new Error(`复制校验失败：记忆条数 ${before.memoryTotal} → ${after.memoryTotal ?? 0}，配置没改，原位没动`);
  }

  const backup = `${src}.moved-${stampNow()}`;
  let renamed = false;
  try { fs.renameSync(src, backup); renamed = true; } catch { /* 有文件被占用 */ }

  return {
    moved: true,
    files: acc.files,
    dirs: acc.dirs,
    links: acc.links,
    skipped: acc.skipped,   // 跳过的 .git（数据目录现在是 git 仓库）
    from: src,
    to: dst,
    backup: renamed ? backup : null,
    leftInPlace: renamed ? null : src,
  };
}
