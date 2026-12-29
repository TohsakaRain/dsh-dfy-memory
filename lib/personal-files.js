import fs from 'node:fs';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';

export const categories = ['identity', 'appearance', 'cards', 'notes'];
export const statuses = ['standard', 'reference', 'trial', 'old'];
export const imageLimit = 16 * 1024 * 1024;
export const textLimit = 1024 * 1024;
export const digest = data => createHash('sha256').update(data).digest('hex');
export const stat = file => fs.lstatSync(file, { throwIfNoEntry: false });

export class ArchiveError extends Error {}
export function check(ok, reason = '参数或档案格式不正确') {
  if (!ok) throw new ArchiveError(reason);
}
export function failure(error) {
  return { ok: false, error: error instanceof ArchiveError ? error.message : '档案操作失败，请检查磁盘、权限与索引' };
}

export function segment(value) {
  check(typeof value === 'string' && value.length > 0 && value.length <= 180
    && value === value.trim() && !/[<>:"/\\|?*\x00-\x1f]/.test(value)
    && !/^\./.test(value) && !/[. ]$/.test(value)
    && !/^(con|prn|aux|nul|conin\$|conout\$|com[0-9¹²³]|lpt[0-9¹²³]) *(?:\.|$)/i.test(value), '名称无效');
  return value;
}
export function directory(category, sub = '') {
  check(categories.includes(category) && typeof sub === 'string' && sub.length <= 300);
  return sub ? category + '/' + sub.split('/').map(segment).join('/') : category;
}

// Never follow an existing link, including junctions, hard-linked files and dangling links.
export function locate(root, rel = '', kind = 'file') {
  let file = root;
  const parts = rel === '' ? [] : rel.split('/').map(segment);
  for (let i = 0; i <= parts.length; i++) {
    if (i) file = path.join(file, parts[i - 1]);
    const st = stat(file);
    if (!st) continue;
    const dir = !i || i < parts.length || kind === 'dir';
    check(dir ? st.isDirectory() : st.isFile() && st.nlink === 1, '路径不安全或类型冲突');
  }
  return file;
}
export function bytes(file, limit = 32 * 1024 * 1024) {
  const st = stat(file);
  check(st?.isFile() && st.nlink === 1, '文件缺失或不可读');
  check(st.size <= limit, '文件超过大小限制');
  return fs.readFileSync(file);
}
export function replace(file, data, beforeRename) {
  const temp = path.join(path.dirname(file), randomUUID() + '.tmp');
  try {
    fs.writeFileSync(temp, data, { flag: 'wx', mode: 0o600, flush: true });
    check(digest(bytes(temp)) === digest(data), '写入校验失败');
    beforeRename?.();
    fs.renameSync(temp, file);
  } finally {
    if (stat(temp)) fs.unlinkSync(temp);
  }
}

export function imageFormat(data) {
  check(data.length <= imageLimit, '图片超过 16 MiB');
  const tag = (i, n) => data.toString('latin1', i, i + n);
  if (data.length >= 57 && tag(0,8) === '\x89PNG\r\n\x1a\n' && tag(12,4) === 'IHDR'
      && data.readUInt32BE(8) === 13 && data.readUInt32BE(16) && data.readUInt32BE(20)
      && tag(data.length - 8,4) === 'IEND' && data.includes(Buffer.from('IDAT'))) return 'png';
  if (data.length > 20 && tag(0,3) === '\xff\xd8\xff' && tag(data.length - 2,2) === '\xff\xd9'
      && data.includes(Buffer.from([255,218]))) return 'jpg';
  if (data.length > 24 && tag(0,4) === 'RIFF' && tag(8,4) === 'WEBP'
      && data.readUInt32LE(4) + 8 === data.length && ['VP8 ', 'VP8L', 'VP8X'].includes(tag(12,4))) return 'webp';
  throw new ArchiveError('仅支持有效的 PNG、JPEG、WebP 图片');
}

export function validateText(text) {
  check(typeof text === 'string' && text.trim() && !text.includes('\0') && text.isWellFormed()
    && Buffer.byteLength(text) <= textLimit, '正文为空、无效或超过 1 MiB');
  return Buffer.from(text);
}

export function lockLibrary(root, run) {
  const versions = locate(root, 'versions', 'dir');
  fs.mkdirSync(versions, { recursive: true, mode: 0o700 });
  const lock = locate(root, 'versions/write.lock');
  // A crashed process cannot keep the writer lease. Never steal an active process's lock.
  if (stat(lock)) {
    const pid = Number(bytes(lock, 32).toString());
    check(Number.isSafeInteger(pid) && pid > 0, '写锁异常，请离线检查');
    try { process.kill(pid, 0); }
    catch (e) { if (e.code === 'ESRCH') fs.unlinkSync(lock); }
  }
  try { fs.writeFileSync(lock, String(process.pid), {flag:'wx', mode:0o600}); }
  catch { throw new ArchiveError('档案正在写入或目录不可写'); }
  try { return run(); }
  finally { fs.unlinkSync(lock); }
}
