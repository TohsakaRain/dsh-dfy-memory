// Build an instance-specific delta. Only code and digests go into the package.
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';

const root=fileURLToPath(new URL('../',import.meta.url));
const base=process.argv[2];
if(!base||!path.isAbsolute(base)) throw Error('请传入已验证的 dfy-release 备份绝对路径');
const previous=JSON.parse(fs.readFileSync(path.join(base,'backup.json'),'utf8'));
const out=path.join(root,'dist','dfy-pair-0.13.0-r1');
const bridge=path.resolve(root,'../qq-bridge');
const files={
  plugin:['index.js','client.js',...fs.readdirSync(path.join(root,'lib')).filter(n=>/^[\w-]+\.m?js$/.test(n)).map(n=>'lib/'+n)],
  bridge:[
    'src/bridge.js','src/core/autonomy-runner.mjs',
    'bridge-plugins/_host/loader.mjs','bridge-plugins/_host/memory-auth.mjs','bridge-plugins/_host/runtime-log.mjs',
    'bridge-plugins/autonomy/plugin.mjs','bridge-plugins/emotion/lib/emotion-view.js','bridge-plugins/emotion/plugin.mjs',
    'bridge-plugins/memory-injection/plugin.mjs','bridge-plugins/memory-maintenance/plugin.mjs',
    'plugins/qq-agent-presets/package.json','plugins/qq-agent-presets/qq-tool-restrict.mjs',
    'plugins/qq-agent-presets/reflect-tool-restrict.mjs','plugins/qq-agent-presets/presets/dfy-reflect.patch.yml',
    'dsh/agent-presets/dfy-reflect/agent.cordis.yml','dsh/agent-presets/dfy-reflect/preset.yml',
    'scripts/build-agent-preset-patches.mjs'
  ]
};
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
fs.mkdirSync(path.dirname(out),{recursive:true});
fs.mkdirSync(out);
const rows=[];
for(const [prefix,list] of Object.entries(files)){
  for(const name of list){
    const source=path.join(prefix==='plugin'?root:bridge,name);
    const body=fs.readFileSync(source);
    const prior=previous.find(r=>r.prefix===prefix&&r.name===name);
    if(prior){
      const old=fs.readFileSync(path.join(base,prefix,name));
      if(hash(old)!==prior.digest) throw Error('备份校验失败 '+name);
      if(old.toString().replaceAll('\r\n','\n')===body.toString().replaceAll('\r\n','\n'))continue;
    }
    if(/\.m?js$/.test(name)) execFileSync(process.execPath,['--check',source]);
    const dst=path.join(out,'payload',prefix,name);
    fs.mkdirSync(path.dirname(dst),{recursive:true});
    fs.writeFileSync(dst,body,{flag:'wx'});
    rows.push({prefix,name,old:prior?.digest??null,next:hash(body)});
  }
}
fs.writeFileSync(path.join(out,'manifest.json'),JSON.stringify({release:'0.13.0-r1',rows},null,2));
fs.copyFileSync(path.join(root,'scripts','install-pair.mjs'),path.join(out,'install.mjs'));
fs.copyFileSync(path.join(root,'docs','deployment.md'),path.join(out,'README.md'));
console.log('Prepared',rows.length,'runtime files',out);
