// 本机只读对账。只查管理员绑定会话的最近 8 MiB，永不输出消息、文件正文或 ID。
import fs from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {zstdDecompressSync} from 'node:zlib';
import {findSessions} from '../lib/chatlog.js';
import {createBinding} from '../lib/session-binding.js';

const root='D:/dfy';
const bridge=path.join(root,'qq-bridge');
const dir=path.join(root,'dsh-dfy-memory/memory');
const installed=name=>import(pathToFileURL(path.join(root,'plugins/dsh-dfy-memory/lib',name)));
const read=file=>fs.readFileSync(file,'utf8').replace(/^\uFEFF/,'');

function latestBlock(file) {
  const fd=fs.openSync(file,'r');
  let buf;
  try {
    const size=fs.fstatSync(fd).size;
    buf=Buffer.alloc(Math.min(size,8*1024*1024));
    fs.readSync(fd,buf,0,buf.length,size-buf.length);
  } finally {fs.closeSync(fd);}
  const magic=Buffer.from([0x28,0xb5,0x2f,0xfd]);
  let end=buf.length;
  while(end>0){
    const i=buf.lastIndexOf(magic,end-1);
    if(i<0) break;
    const frame=buf.subarray(i,end);
    end=i;
    let decoded;
    try{decoded=zstdDecompressSync(frame,{maxOutputLength:32*1024*1024}).toString('utf8');}
    catch{continue;}
    for(const line of decoded.split('\n').reverse()){
      if(!line.includes('【你记得的事 · 全量】')) continue;
      let ev;
      try{ev=JSON.parse(line);}catch{continue;}
      if(ev.type!=='user/message') continue;
      const content=ev.data?.content;
      const text=Array.isArray(content)?content.map(p=>p?.text??'').join(''):String(content??'');
      const before=text.split('【本次消息快照】')[0];
      const start=before.indexOf('【你记得的事 · 全量】');
      if(start<0||!before.includes('【会话令牌】')) continue;
      return {at:ev.time, block:before.slice(start).split(/\n\s*\n【/)[0].trimEnd(),
        impressions:before.includes('【对群友的印象】')};
    }
  }
}

async function run(){
  const binding=createBinding({bindingFile:path.join(bridge,'state/dfy-private/binding.json')});
  const record=binding.read();
  if(!record.chatSessionId) throw Error();
  const [session]=findSessions({chatSessionId:record.chatSessionId});
  if(!session) throw Error();
  const block=latestBlock(session.file);
  if(!block) return console.log('最近 8 MiB 内未找到可识别的桥接全量块。');
  const {toCfg,readTuning}=await installed('tuning.js');
  const {recallForPrompt,tierOf}=await installed('memory-store.js');
  const cfg=toCfg(readTuning(path.join(bridge,'config.json')).values,dir);
  const storeFile=path.join(dir,'memory.json');
  const raw=read(storeFile);
  const entries=JSON.parse(raw).entries;
  const md=read(path.join(dir,'memory.md'));
  const now=Date.now();
  const expected=recallForPrompt(cfg,now,{variant:'full'});
  if(!expected||raw!==read(storeFile)||record.grant!==binding.read().grant) throw Error();
  // 同旧版渲染器逐字相同，仍可能比文件正文多出原话、计数或召回说明。
  const bodies=block.block.split(/\n(?=- \[\d{4}-\d{2}-\d{2} )/).slice(1)
    .map(row=>row.replace(/^- \[.*?(?:core|important|normal)\] (?:〔摘要〕)?/,'')
      .replace(/\n（还有 \d+ 条没放下(?:，用 dfy_memory_recall 查)?）$/,''));
  const mdItems=md.split(/\n- `\d{4}-\d{2}-\d{2}` /).slice(1);
  console.log({
    time:new Date(block.at).toISOString(),
    exactRenderedMatch:block.block===expected,
    appendedQuote:bodies.filter(s=>entries.some(e=>e.quote&&s.startsWith(e.text+'（原话：'+e.quote+'）'))).length,
    appendedCount:bodies.filter(s=>entries.some(e=>s.startsWith(e.text)&&/〔想起 \d+ 次〕/.test(s.slice(e.text.length)))).length,
    appendedRecallHint:bodies.filter(s=>entries.some(e=>s.startsWith(e.text)&&s.slice(e.text.length).includes('记不清了，只剩个大概'))).length,
    fileNewer:fs.statSync(storeFile).mtimeMs>block.at,
    separateImpressions:block.impressions
  });
  console.table(['core','important','normal'].map(tier=>{
    const rows=entries.filter(e=>tierOf(e,now)===tier);
    return {tier,stored:rows.length,inMarkdown:rows.filter(e=>mdItems.some(item=>item.startsWith(e.text))).length,
      exactBody:rows.filter(e=>bodies.includes(e.text)).length,
      hookOnly:rows.filter(e=>e.hook&&!block.block.includes(e.text)&&block.block.includes(e.hook)).length};
  }));
}
run().catch(()=>{console.error('对账未完成，请确认绑定、安装目录与数据文件是否有效且稳定。');process.exitCode=1;});
