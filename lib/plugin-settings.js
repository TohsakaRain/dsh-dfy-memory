import fs from 'node:fs';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {TUNING_DEFAULTS,readTuning,validatePatch} from './tuning.js';
import {readBridgeConfig} from './web-storage.mjs';

// 绑定是 profile 的权限记录，不能跟着可迁移的记忆目录走。显式旧路径继续原地使用。
export function bindingOptions(ctx,config,paths){
  const personaId=config.personaId===undefined?'default':config.personaId;
  if(config.bindingFile!==undefined)return {bindingFile:config.bindingFile,personaId};
  const dir=ctx.get?.('profileContext')?.dir;
  if(typeof dir!=='string'||!path.isAbsolute(dir))return {personaId};
  const bindingFile=path.join(dir,'.dfy-memory','binding.json');
  for(const root of [paths.dataRoot,paths.stateDir]){
    const rel=path.relative(root,bindingFile);
    if(!path.isAbsolute(rel)&&rel!=='..'&&!rel.startsWith('..'+path.sep))return {personaId};
  }
  return {bindingFile,personaId};
}

// 插件只接收调参白名单。隐藏阈值可以随旧配置迁移，不能通过面板修改。
function checked(values){
  if(!values||typeof values!=='object'||Array.isArray(values))throw Error('记忆参数格式错误');
  const {fadeThreshold=TUNING_DEFAULTS.fadeThreshold,...fields}=values;
  if(!Number.isFinite(fadeThreshold)||fadeThreshold<0||fadeThreshold>1)throw Error('淡出阈值无效');
  return {...TUNING_DEFAULTS,...validatePatch(fields),fadeThreshold};
}

export function createPluginSettings({stateDir,bridgeConfig,ownerId}){
  const file=path.join(stateDir,'memory-settings.json');
  const owner=()=>String(ownerId??readBridgeConfig(bridgeConfig)?.ownerQQ??'').trim();
  let cached;
  function tuning(){
    const stat=fs.statSync(file,{throwIfNoEntry:false});
    if(!stat){
      cached=undefined;
      const legacy=readTuning(bridgeConfig);
      return {...legacy,found:true,file,source:legacy.found?'bridge':'default'};
    }
    if(cached&&stat.ino===cached.ino&&stat.mtimeMs===cached.mtimeMs&&stat.size===cached.size){
      return cached.result;
    }
    let values;
    try{
      const doc=JSON.parse(fs.readFileSync(file,'utf8'));
      if(doc?.version!==1)throw Error();
      values=checked(doc.values);
    }catch{
      throw Error('插件记忆参数文件无效，请检查 memory-settings.json，原文件已保留');
    }
    Object.freeze(values);
    const result=Object.freeze({found:true,file,source:'plugin',values,fromFile:values});
    cached={ino:stat.ino,mtimeMs:stat.mtimeMs,size:stat.size,result};
    return result;
  }
  function saveTuning(patch,{importLegacy=false}={}){
    const current=tuning();
    if(importLegacy&&current.source!=='bridge')throw Error('当前没有可导入的旧参数，请重新读取');
    const clean=validatePatch(patch);
    const values=checked({...current.values,...clean});
    const tmp=file+'.'+randomUUID()+'.tmp';
    fs.mkdirSync(stateDir,{recursive:true});
    try{
      fs.writeFileSync(tmp,JSON.stringify({version:1,values},null,2)+'\n',{flag:'wx',mode:0o600});
      fs.renameSync(tmp,file);
      cached=undefined;
    }finally{fs.rmSync(tmp,{force:true})}
    return {file,changed:Object.keys(importLegacy?current.fromFile:clean)};
  }
  return {owner,tuning,saveTuning};
}
