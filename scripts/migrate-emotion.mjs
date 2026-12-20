import fs from 'node:fs';
import path from 'node:path';
import {parseArgs} from 'node:util';
import {randomUUID} from 'node:crypto';
import {loadEmotion} from '../lib/emotion.js';

const {values:v}=parseArgs({options:{
  source:{type:'string'},out:{type:'string'},'backup-dir':{type:'string'},
  apply:{type:'boolean'},'export-v2':{type:'boolean'},
}});
if(!v.source) throw Error('请指定 --source 文件路径');
const source=path.resolve(v.source);
const bytes=fs.readFileSync(source);
const raw=JSON.parse(bytes.toString('utf8').replace(/^\uFEFF/,''));
if(!raw || !['mood','affinity','history','feelings'].some(k=>Object.hasOwn(raw,k)))
  throw Error('没有可识别的心情字段');
const doc=loadEmotion(source);
const target=v['export-v2']?2:3;
const output={...doc,version:target};
if(target===3){
  output.feelings??=[];
  output.revision??=0;
}else{
  delete output.feelings;
  delete output.energy;
  delete output.revision;
  output.history=output.history.filter(h=>h.source!=='feeling');
}
console.log(v.apply?'导出':'仅检查',raw.version??1,'→',target,'历史条数',output.history.length);
if(v.apply){
  if(!v.out||!v['backup-dir']) throw Error('写入需要 --out 和 --backup-dir，源文件始终保留');
  const dir=path.resolve(v['backup-dir']);
  const out=path.resolve(v.out);
  fs.mkdirSync(dir,{recursive:true});
  const real=p=>fs.realpathSync(p).toLowerCase();
  if([real(path.dirname(source)),real(path.dirname(out))].includes(real(dir)))
    throw Error('备份目录应独立于源文件和输出文件目录');
  const backup=path.join(dir,'emotion-'+randomUUID()+'.json');
  fs.writeFileSync(backup,bytes,{flag:'wx',mode:0o600});
  if(!bytes.equals(fs.readFileSync(backup))||!bytes.equals(fs.readFileSync(source)))
    throw Error('源数据发生变化或备份不一致，停止导出');
  loadEmotion(backup);
  fs.writeFileSync(out,JSON.stringify(output,null,2)+'\n',{flag:'wx',mode:0o600});
  if(loadEmotion(out).version!==target) throw Error('请核对输出文件');
  console.log('原始备份',backup,'新副本',out);
}
