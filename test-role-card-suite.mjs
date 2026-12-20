/** role-card 六道护栏的回归测试（不碰真角色卡：用临时目录造一份假卡）。 */
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {
  readCurrentRole, writeSection2, checkRoleChanged, markRoleSeen,
  splitSections, findSection2Index, sanitizeRoleName,
} from './lib/role-card.js';

let pass = 0, fail = 0;
const ok = (cond, label, extra = '') => {
  if (cond) { pass += 1; console.log(`  ✔ ${label}${extra ? '  ' + extra : ''}`); }
  else { fail += 1; console.log(`  ✘ ${label}${extra ? '  ' + extra : ''}`); }
};

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'role-card-'));
const root = path.join(tmp, 'bridge');
const rolesDir = path.join(root, 'roles');
fs.mkdirSync(rolesDir, { recursive: true });
fs.mkdirSync(path.join(root, 'state'), { recursive: true });
fs.writeFileSync(path.join(root, 'state', 'current-role.json'),
  JSON.stringify({ role: '测试角色' }), 'utf8');

const CARD = `# 标题

> 引言

## 一、你是谁

第一节内容，不许改。

## 二、我现在的样子

旧的第二节正文，大约有一点长，够五十个字吗？让我数一数：一二三四五六七八九十，再来一遍，凑够它。

## 三、底线

第三节内容，不许改。
`;
fs.writeFileSync(path.join(rolesDir, '测试角色.md'), CARD, 'utf8');

console.log('[1] 只读当前卡');
{
  const r = readCurrentRole(root, rolesDir);
  ok(r.ok && r.name === '测试角色', '读到当前卡', r.name);
  ok(r.sections.length === 3, '分节数 3', String(r.sections.length));
  ok(r.editable.heading === '二、我现在的样子', '识别出可改节', r.editable.heading);
  fs.writeFileSync(path.join(rolesDir, '别的卡.md'), '# 别的\n\n## 一、x\n\n不该被读到\n', 'utf8');
  const r2 = readCurrentRole(root, rolesDir);
  ok(r2.name === '测试角色' && !r2.text.includes('不该被读到'), '读不到别的卡');
}

console.log('\n[2] 只写第二节');
{
  const body = '这是新的第二节。'.repeat(8) + '\n\n第二段也写了点东西。';
  const r = writeSection2({ bridgeRoot: root, backupDir: path.join(tmp, 'backup'), newBody: body });
  ok(r.ok === true, '写入成功', r.error || '');
  const after = fs.readFileSync(path.join(rolesDir, '测试角色.md'), 'utf8');
  ok(after.includes('这是新的第二节'), '正文替换了');
  ok(after.includes('第一节内容，不许改。'), '第一节没动');
  ok(after.includes('第三节内容，不许改。'), '第三节没动');
  ok(after.includes('> 引言'), '文件头没动');
  ok(r.backup && fs.existsSync(r.backup), '有备份文件');
  ok(Math.abs(r.delta) <= 3500, '总长度变化在范围内', `delta=${r.delta}`);
}

console.log('\n[3] 护栏：拒绝的情形');
{
  const tooShort = writeSection2({ bridgeRoot: root, backupDir: path.join(tmp, 'backup'), newBody: '太短了' });
  ok(tooShort.ok === false && /太短/.test(tooShort.error), '拒绝过短正文', tooShort.error?.slice(0, 40));

  const empty = writeSection2({ bridgeRoot: root, backupDir: path.join(tmp, 'backup'), newBody: '   ' });
  ok(empty.ok === false && /空/.test(empty.error), '拒绝空正文');

  const tooLong = writeSection2({ bridgeRoot: root, backupDir: path.join(tmp, 'backup'), newBody: 'x'.repeat(4000) });
  ok(tooLong.ok === false && /3000/.test(tooLong.error), '拒绝过长正文', tooLong.error?.slice(0, 40));
}

console.log('\n[4] 护栏：找不到第二节就拒绝');
{
  const bare = '# 只有第一节\n\n## 一、你是谁\n\n内容\n';
  fs.writeFileSync(path.join(rolesDir, '测试角色.md'), bare, 'utf8');
  const r = writeSection2({ bridgeRoot: root, backupDir: path.join(tmp, 'backup'), newBody: 'y'.repeat(80) });
  ok(r.ok === false && /找不到/.test(r.error), '没有第二节 → 拒绝', r.error?.slice(0, 40));
  // 恢复
  fs.writeFileSync(path.join(rolesDir, '测试角色.md'), CARD, 'utf8');
}

console.log('\n[5] 节数/其余节不变（用解析器验）');
{
  const body = '另一版正文，长度够五十个字了吧，一二三四五六七八九十，再数一遍，凑够它。再加一点，确保超过五十个字的上限门槛。';
  const r = writeSection2({ bridgeRoot: root, backupDir: path.join(tmp, 'backup'), newBody: body });
  ok(r.ok === true, '再写一次成功');
  const t = fs.readFileSync(path.join(rolesDir, '测试角色.md'), 'utf8');
  const secs = splitSections(t).filter((s) => s.heading);
  ok(secs.length === 3, '节数还是 3', String(secs.length));
  ok(findSection2Index(splitSections(t)) >= 0, '第二节仍然唯一');
}

console.log('\n[6] 变更检测');
{
  const seenFile = path.join(tmp, 'role-seen.json');
  const c1 = checkRoleChanged({ bridgeRoot: root, seenFile });
  ok(c1.changed === true && c1.first === true, '第一次：算变化（记录指纹）');
  markRoleSeen({ bridgeRoot: root, seenFile });
  const c2 = checkRoleChanged({ bridgeRoot: root, seenFile });
  ok(c2.changed === false, '标记已读后：不再变化');
  // 改文件
  fs.appendFileSync(path.join(rolesDir, '测试角色.md'), '\n\n## 六、新增一节\n\n多出来的一节\n', 'utf8');
  const c3 = checkRoleChanged({ bridgeRoot: root, seenFile });
  ok(c3.changed === true && c3.first !== true, '改动后：检测到变化', `delta=${c3.delta}`);
}

console.log('\n[7] 角色名白名单（防穿越）');
{
  ok(sanitizeRoleName('炒鸡圆子') === '炒鸡圆子', '正常中文名通过');
  ok(sanitizeRoleName('../etc/passwd') === '', '拒绝路径穿越');
  ok(sanitizeRoleName('..') === '', '拒绝 ..');
  ok(sanitizeRoleName('') === '', '拒绝空串');
  ok(sanitizeRoleName('a b') === '', '拒绝带空格');
}

fs.rmSync(tmp, { recursive: true, force: true });
console.log(`\nrole-card: ${pass} 项通过${fail ? `，${fail} 项失败` : ''}`);
if (fail) process.exitCode = 1;
