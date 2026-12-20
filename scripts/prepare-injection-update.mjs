// 从已校验的 HF1 构建纯代码更新，不打包任何运行配置、会话、日志或记忆。
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';

const root=fileURLToPath(new URL('../',import.meta.url));
const previous=path.join(root,'dist/dfy-pair-0.13.0-r1-hf1');
const out=path.join(root,'dist/dfy-injection-r2b');
const files={
  plugin:['index.js','lib/inject-parts.js','lib/memory-store.js','lib/tuning.js','lib/webapi.mjs'],
  bridge:['src/bridge.js','bridge-plugins/memory-injection/plugin.mjs']
};
const sources={plugin:root,bridge:path.resolve(root,'../qq-bridge')};
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const old=JSON.parse(fs.readFileSync(path.join(previous,'manifest.json'),'utf8'));
// HF1 是差量包。未发生变化的模块要从安装前的已对齐快照取回。
const snapshot='D:/dfy/backup/dfy-release-20261220-032005';
const inventory=JSON.parse(fs.readFileSync(path.join(snapshot,'backup.json'),'utf8').replace(/^\uFEFF/,''));
const rows=[];
for(const [prefix,names] of Object.entries(files)){
  for(const name of names){
    const prior=old.rows.find(r=>r.prefix===prefix&&r.name===name);
    const before=fs.readFileSync(path.join(prior?path.join(previous,'payload'):snapshot,prefix,name));
    const input=path.join(sources[prefix],name);
    execFileSync(process.execPath,['--check',input],{windowsHide:true});
    const after=fs.readFileSync(input);
    const expected=prior?.next??inventory.find(r=>r.prefix===prefix&&r.name===name)?.digest;
    if(sha(before)!==expected)throw Error('HF1 文件校验失败 '+name);
    rows.push({prefix,name,before,after});
  }
}
fs.mkdirSync(out);
for(const r of rows){
  for(const side of ['before','after']){
    const p=path.join(out,side,r.prefix,r.name);
    fs.mkdirSync(path.dirname(p),{recursive:true});
    fs.writeFileSync(p,r[side],{flag:'wx'});
    if(sha(fs.readFileSync(p))!==sha(r[side]))throw Error('文件校验失败 '+r.name);
  }
}
fs.writeFileSync(path.join(out,'manifest.json'),JSON.stringify({
  base:old.release+'-hf1',release:'dfy-injection-r2b',
  rows:rows.map(({prefix,name,before,after})=>({prefix,name,before:sha(before),after:sha(after)}))
},null,2));
fs.copyFileSync(path.join(root,'docs/injection-priority.md'),path.join(out,'README.md'));
console.log('已生成更新包目录',out);
