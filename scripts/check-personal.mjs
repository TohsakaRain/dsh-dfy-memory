// Offline only. No default path and no automatic access to a running profile.
import fs from 'node:fs';
import path from 'node:path';
import { auditPersonal } from '../lib/personal-store.js';

const [root,flag,...extra]=process.argv.slice(2);
if (!root || !path.isAbsolute(root) || path.basename(root)!=='persona' || !fs.existsSync(root)
  || (flag!==undefined && flag!=='--repair') || extra.length) {
  console.error('请指定已有 persona 目录的绝对路径。默认只校验，--repair 用于离线恢复。');
  process.exitCode=2;
} else {
  const result=auditPersonal(root,process.env.DFY_AUDIT_PERSONA || 'default',{repair:flag==='--repair'});
  console.log(JSON.stringify(result));
  if (!result.ok || result.untracked || (!result.applied && result.action!=='none')) process.exitCode=1;
}
