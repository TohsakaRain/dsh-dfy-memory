import {execFileSync} from 'node:child_process';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';

const root=fileURLToPath(new URL('../',import.meta.url));
const git=(...args)=>execFileSync('git',args,{cwd:root,encoding:'utf8'}).trim();
const base=git('rev-parse','--verify','--end-of-options',(process.argv[2]||'HEAD')+'^{commit}');
const backend=['index.js','lib','cordis.patch.yml',':(exclude)lib/AGENTS.md'];
const changes=git('diff','--name-status',base,'--',...backend);
const added=git('ls-files','--others','--exclude-standard','--',...backend);
assert.equal([changes,added].filter(Boolean).join('\n'),'','纯 UI 改动包含后端文件变化');
const manifest=JSON.parse(fs.readFileSync(new URL('../package.json',import.meta.url)));
const previous=JSON.parse(git('show',base+':package.json'));
for(const key of ['name','main','type','exports','dsh','engines','dependencies','peerDependencies','optionalDependencies']){
  assert.deepEqual(manifest[key],previous[key],'运行配置发生变化 '+key);
}
console.log('后端与 DSH 加载配置一致',base.slice(0,8));
