import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {Script} from 'node:vm';
import {build} from 'esbuild';

const root=fileURLToPath(new URL('../',import.meta.url));
export async function bundle(){
  const wrapper=fs.readFileSync(path.join(root,'ui/entry.js'),'utf8').replace(/\r\n/g,'\n');
  const result=await build({
    absWorkingDir:root, entryPoints:['ui/panel.js'], bundle:true, write:false,
    platform:'browser', format:'iife', globalName:'settings', external:['react'],
    target:'es2022', charset:'utf8', metafile:true, legalComments:'none',
  });
  for(const input of Object.keys(result.metafile.inputs)){
    if(!input.startsWith('ui/'))throw Error('Unexpected UI dependency '+input);
  }
  const parts=wrapper.split('      /* @bundle */');
  if(parts.length!==2)throw Error('Expected one panel slot in ui/entry.js');
  const output='// Generated from ui/ by npm run build:ui. Edit the sources, not this file.\n'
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
