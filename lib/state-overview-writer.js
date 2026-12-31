// state.md 的本地派生刷新器：只读白名单源，原子发布整份 Markdown。
// 任何失败都保留原有可用版本，不影响业务写入；不同数据根的并发假设和 M5 相同。
import fs from 'node:fs';
import path from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
import {collectStateOverview,renderStateOverview} from './state-overview.js';
import {acquire} from './checkpoint.js';

const HEADER='<!-- dfy-state-overview:v1 -->';
const TRAILER='<!-- dfy-state-sha256:';
const TARGET='state.md';
const LOCK='state.md.lock';
const MAX_TARGET=256*1024;
const SOURCES=['emotion.json','commitments.json','unfinished.json','autonomy.json','daily-diary.json','maintenance.json'];
const sha256=buffer=>createHash('sha256').update(buffer).digest('hex');

function statId(file){
  try{
    const st=fs.lstatSync(file,{bigint:true});
    return [st.dev,st.ino,st.size,st.mtimeNs,st.nlink].join(':');
  }catch(e){return e.code==='ENOENT'?null:'error';}
}
function printOf(file){
  try{
    const st=fs.lstatSync(file,{bigint:true});
    return [st.dev,st.ino,st.size,st.mtimeNs,st.nlink,st.isFile()?'f':st.isDirectory()?'d':'o'].join(':');
  }catch(e){return e.code==='ENOENT'?'missing':'error';}
}
function ownMarkdown(bytes){
  if(!bytes||bytes.length>MAX_TARGET) return null;
  const header=Buffer.from(HEADER+'\n');
  if(bytes.length<header.length||!bytes.subarray(0,header.length).equals(header)) return null;
  if(bytes[bytes.length-1]!==0x0a) return null;
  const trailerStart=bytes.lastIndexOf(Buffer.from('\n'+TRAILER));
  if(trailerStart<=0) return null;
  const markdownBytes=bytes.subarray(0,trailerStart+1);
  const trailer=bytes.subarray(trailerStart+1).toString('utf8');
  const match=/^<!-- dfy-state-sha256:([0-9a-f]{64}) -->\n$/.exec(trailer);
  if(!match||sha256(markdownBytes)!==match[1]) return null;
  const text=markdownBytes.toString('utf8');
  if(!Buffer.from(text,'utf8').equals(markdownBytes)) return null;
  return text;
}
function compose(markdown){
  const body=Buffer.from(markdown,'utf8');
  return Buffer.concat([body,Buffer.from(TRAILER+sha256(body)+' -->\n','utf8')]);
}
// 更新时刻只属于文件标签；比较时忽略这一行和校验尾注。
const canonical=markdown=>markdown.replace(/^- 内容更新于（本地时间）：.*$/m,'');

export function createStateOverviewWriter({stateDir,binding,emotionMode='legacy',readOnly=false,clock=Date.now,log=()=>{}}={}){
  const noop={start(){return ()=>{}},tick(){return 'skipped'},pause(){}};
  if(readOnly===true) return noop;
  if(typeof stateDir!=='string'||!path.isAbsolute(stateDir)) return noop;
  let stopped=false,reentrant=false,paused=false,timer=null,unsubscribe=null,started=false;
  const warned=new Map();
  function warn(category,message){
    const now=clock();
    if((warned.get(category)??-Infinity)+60000>now) return;
    warned.set(category,now);
    try{log(message);}catch{}
  }
  function directoryId(){
    try{
      const st=fs.lstatSync(stateDir,{bigint:true});
      return st.isDirectory()&&!st.isSymbolicLink()?st.dev+':'+st.ino:null;
    }catch{return null;}
  }
  function bindingKey(){
    try{
      const b=binding?.read?.();
      if(!b||b.error) return 'invalid';
      return [b.chatSessionId??'',b.grant??'',b.revision??'',b.personaId??''].join('|');
    }catch{return 'error';}
  }
  const sourcePrints=()=>SOURCES.map(name=>printOf(path.join(stateDir,name))).join(';');

  function tick(){
    if(stopped||reentrant||paused||readOnly) return 'skipped';
    const dir=directoryId();
    if(!dir) return 'skipped';
    const target=path.join(stateDir,TARGET),lock=path.join(stateDir,LOCK);
    let lockStat=null;
    try{lockStat=fs.lstatSync(lock);}catch(e){if(e.code!=='ENOENT'){warn('lock','[state-overview] 锁不可用，稍后重试');return 'skipped';}}
    if(lockStat&&(!lockStat.isFile()||lockStat.isSymbolicLink()||lockStat.nlink!==1)){
      warn('lock','[state-overview] 锁不可用，稍后重试');
      return 'skipped';
    }
    reentrant=true;
    let held=false,tmp=null,placeholder=null;
    try{
      try{held=acquire(lock);}catch{warn('lock','[state-overview] 锁不可用，稍后重试');return 'skipped';}
      if(!held) return 'skipped';
      if(stopped||paused||readOnly||directoryId()!==dir) return 'skipped';
      const bindingBefore=bindingKey(),sourcesBefore=sourcePrints(),targetBefore=statId(target);
      let previous=null;
      if(targetBefore!==null){
        let st;
        try{st=fs.lstatSync(target);}catch{return 'error';}
        if(targetBefore==='error'||!st.isFile()||st.isSymbolicLink()||st.nlink!==1||st.size>MAX_TARGET){
          warn('conflict','[state-overview] 目标不是可更新的生成文件，已保留');
          return 'skipped';
        }
        let bytes;
        try{bytes=fs.readFileSync(target);}catch{warn('write','[state-overview] 读取目标失败，稍后重试');return 'error';}
        previous=ownMarkdown(bytes);
        if(previous===null){
          warn('conflict','[state-overview] 目标已被修改或格式未知，已保留');
          return 'skipped';
        }
      }
      let markdown;
      try{
        markdown=renderStateOverview(collectStateOverview({stateDir,binding,emotionMode,now:clock()}));
      }catch{
        warn('render','[state-overview] 生成总览失败，保留原版本');
        return 'error';
      }
      if(typeof markdown!=='string'||!markdown.startsWith(HEADER+'\n')){
        warn('render','[state-overview] 生成总览失败，保留原版本');
        return 'error';
      }
      if(previous!==null&&canonical(previous)===canonical(markdown)) return 'unchanged';
      const content=compose(markdown);
      if(content.length>MAX_TARGET){
        warn('oversize','[state-overview] 总览超过大小上限，未写入');
        return 'error';
      }
      if(directoryId()!==dir||sourcePrints()!==sourcesBefore||bindingKey()!==bindingBefore) return 'skipped';
      tmp=path.join(stateDir,TARGET+'.'+randomUUID()+'.tmp');
      fs.writeFileSync(tmp,content,{flag:'wx',mode:0o600});
      let tempBytes;
      try{tempBytes=fs.readFileSync(tmp);}catch{return 'error';}
      if(!tempBytes.equals(content)) return 'error';
      // 写入临时文件后再次核对：绑定、暂停、目录、源和目标都未变才发布。
      if(stopped||paused||readOnly||directoryId()!==dir||sourcePrints()!==sourcesBefore||
         bindingKey()!==bindingBefore||statId(target)!==targetBefore) return 'skipped';
      if(targetBefore===null){
        // 首次发布优先排他建立：竞争者出现时保留它的文件。
        try{
          fs.linkSync(tmp,target);
          fs.unlinkSync(tmp);tmp=null;
          return 'written';
        }catch(e){
          if(e.code==='EEXIST'){warn('conflict','[state-overview] 目标被占用，已保留');return 'skipped';}
        }
        // 文件系统不支持硬链接时用排他空占位，确认仍是本次占位后再改名替换。
        let fd=null;
        try{
          fd=fs.openSync(target,'wx',0o600);
          fs.closeSync(fd);fd=null;
          const created=fs.lstatSync(target,{bigint:true});
          if(!created.isFile()||created.size!==0n||created.nlink!==1n) return 'skipped';
          placeholder={dev:created.dev,ino:created.ino};
          if(stopped||paused||readOnly||directoryId()!==dir||sourcePrints()!==sourcesBefore||
             bindingKey()!==bindingBefore) return 'skipped';
          const current=fs.lstatSync(target,{bigint:true});
          if(current.dev!==placeholder.dev||current.ino!==placeholder.ino||current.size!==0n) return 'skipped';
          fs.renameSync(tmp,target);
          tmp=null;placeholder=null;
          return 'written';
        }catch(e){
          if(fd!==null){try{fs.closeSync(fd);}catch{}}
          if(e.code==='EEXIST'){warn('conflict','[state-overview] 目标被占用，已保留');return 'skipped';}
          warn('write','[state-overview] 无法发布总览，稍后重试');
          return 'error';
        }
      }
      try{
        fs.renameSync(tmp,target);
        tmp=null;
        return 'written';
      }catch{warn('write','[state-overview] 无法发布总览，稍后重试');return 'error';}
    }catch{
      warn('error','[state-overview] 刷新失败，稍后重试');
      return 'error';
    }finally{
      if(tmp){try{fs.unlinkSync(tmp);}catch{}}
      if(placeholder){
        try{
          const st=fs.lstatSync(target,{bigint:true});
          if(st.isFile()&&st.nlink===1n&&st.dev===placeholder.dev&&st.ino===placeholder.ino&&st.size===0n)
            fs.unlinkSync(target);
        }catch{}
      }
      if(held){try{fs.unlinkSync(lock);}catch{}}
      reentrant=false;
    }
  }
  function stop(){
    stopped=true;
    if(timer){clearInterval(timer);timer=null;}
    if(typeof unsubscribe==='function'){try{unsubscribe();}catch{}unsubscribe=null;}
  }
  function start(){
    if(stopped||started) return stop;
    started=true;
    tick();
    timer=setInterval(()=>{tick();},30000);
    timer.unref?.();
    if(typeof binding?.subscribe==='function'){
      try{unsubscribe=binding.subscribe(()=>{tick();});}catch{unsubscribe=null;}
    }
    return stop;
  }
  function pause(value){paused=value===true;}
  return {start,tick,pause};
}
