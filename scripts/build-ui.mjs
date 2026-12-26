import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {Script} from 'node:vm';
import {build} from 'esbuild';
import postcss from 'postcss';
import tailwind from 'tailwindcss';
import * as lucide from 'lucide';

const root=fileURLToPath(new URL('../',import.meta.url));
export async function bundle(){
  const from=path.join(root,'ui/styles/panel.css');
  const {css}=await postcss([tailwind({content:[{raw:'<div></div>'}],corePlugins:{preflight:false}})])
    .process(fs.readFileSync(from,'utf8').replace(/\r\n/g,'\n'),{from});
  const icons='Fish Settings RefreshCw Cpu Link2 Plus Activity Moon Folder SlidersHorizontal LogIn Terminal Info Database BookOpen Inbox Files ListChecks ChevronRight ChevronDown'.split(' ');
  const paths=Object.fromEntries(icons.map(name=>[name,lucide[name][2]]));
  const {version}=JSON.parse(fs.readFileSync(path.join(root,'package.json'),'utf8'));
  const wrapper=fs.readFileSync(path.join(root,'ui/entry.js'),'utf8').replace(/\r\n/g,'\n');
  const result=await build({
    absWorkingDir:root, entryPoints:['ui/panel.js'], bundle:true, write:false,
    define:{DFY_CSS:JSON.stringify(css),DFY_VERSION:JSON.stringify(version),DFY_ICONS:JSON.stringify(paths)},
    platform:'browser', format:'iife', globalName:'settings', external:['react'],
    target:'es2022', charset:'utf8', metafile:true, legalComments:'none',
  });
  for(const input of Object.keys(result.metafile.inputs)){
    if(input!=='<define:DFY_ICONS>'&&!input.startsWith('ui/'))throw Error('Unexpected UI dependency '+input);
  }
  const parts=wrapper.split('      /* @bundle */');
  if(parts.length!==2)throw Error('Expected one panel slot in ui/entry.js');
  const output='// Generated from ui/ by npm run build:ui. Edit the sources, not this file.\n'
    +'/* '+fs.readFileSync(path.join(root,'node_modules/lucide/LICENSE'),'utf8').replace(/\r\n/g,'\n')+' */\n'
    +parts.join(result.outputFiles[0].text.trimEnd());
  new Script(output);
  return output;
}

if(process.argv[1]===fileURLToPath(import.meta.url)){
  const text=await bundle();
  const file=path.join(root,'client.js');
  if(process.argv.includes('--check')){
    if(fs.readFileSync(file,'utf8').replace(/\r\n/g,'\n')!==text)throw Error('client.js 已过期，请运行 npm run build:ui');
  }else fs.writeFileSync(file,text);
  console.log('client.js',Buffer.byteLength(text),'bytes');
}
