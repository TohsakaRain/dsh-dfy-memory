import {execFileSync} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';

const source=fileURLToPath(new URL('../',import.meta.url));
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'p1-only-'));
const root=path.join(dir,'plugin');
const env=Object.fromEntries(Object.entries(process.env).filter(([name])=>
  !/^(DFY_|TEST_QQ_|NODE_OPTIONS$|NODE_PATH$)/i.test(name)));
const guard=path.join(root,'scripts','personal-standalone-guard.mjs');
env.NODE_OPTIONS='--import='+pathToFileURL(guard).href;
const run=(args,cwd=root)=>execFileSync(process.execPath,args,{env,cwd,stdio:'inherit',windowsHide:true});
try {
  for (const file of ['package.json','index.js','client.js','cordis.patch.yml','lib',
      'test/personal.test.mjs','test/chat-sources.test.mjs','scripts/check-personal.mjs',
      'scripts/verify-dsh-scope.mjs','scripts/verify-dsh-profile.mjs',
      'scripts/verify-personal.mjs','scripts/personal-standalone-guard.mjs']) {
    fs.cpSync(path.join(source,file),path.join(root,file),{recursive:true});
  }
  // The preview needs the source workspace's local esbuild and Playwright packages.
  run(['scripts/build-ui.mjs','--check'],source);
  run(['--test','--test-name-pattern=^P1','test/personal.test.mjs','test/chat-sources.test.mjs']);
  run(['scripts/verify-dsh-scope.mjs','--personal']);
  run(['--test','test/ui/personal.test.mjs'],source);
  run(['scripts/verify-dsh-profile.mjs','--ui','--standalone','--personal']);
  console.log('P1 standalone regression passed with Bridge access blocked.');
} finally {
  fs.rmSync(dir,{recursive:true,force:true,maxRetries:3});
}
