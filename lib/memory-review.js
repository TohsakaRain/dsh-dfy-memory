import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {read,save} from './checkpoint.js';
import {isVague,tierOf,TIERS} from './memory-store.js';

const digest=data=>createHash('sha256').update(JSON.stringify(data)).digest('hex');
const original=e=>isVague(e) && e.textBefore || e.text;
const normalize=s=>s.replace(/[\s\p{P}]+/gu,'').toLowerCase();

// Suggestions are deliberately separate from recall, which updates the
// strength, restoration state and lifetime of a memory.
export function reviewRows(entries) {
  const index=new Map();
  return entries.map(e=>{
    const text=original(e), flags=[];
    if(/昨天|今天|明天|今晚|昨晚|最近|刚才|这几天|前天|后天/.test(text)) flags.push('核对相对时间');
    if(text.length>100 || (text.match(/然后|接着|后来|之后/g)||[]).length>=2) flags.push('检查是否需要精炼');
    if(/答应|承诺|每天|接下来|计划|下周|明天要/.test(text)) flags.push('核对计划是否仍有效');
    if(isVague(e)) flags.push('核实淡忘前的原文');
    const key=normalize(text);
    const similar=index.get(key);
    if(similar) flags.push('疑似重复，核对来源');
    else if(key) index.set(key,e.id);
    const version=digest([e.id,text,e.tier,e.quote,e.refs,e.revisedAt,e.tags,e.project,e.until,e.settledAt]);
    return {id:e.id,version,createdAt:e.createdAt,tier:tierOf(e),text,quote:e.quote,refs:e.refs,flags,similar};
  });
}

export function reviewState({memoryDir,stateDir}) {
  const doc=JSON.parse(fs.readFileSync(path.join(memoryDir,'memory.json'),'utf8').replace(/^\uFEFF/,''));
  if(doc.version!==1 || !Array.isArray(doc.entries) ||
     doc.entries.some(e=>!e?.id || typeof e.text!=='string') ||
     new Set(doc.entries.map(e=>e.id)).size!==doc.entries.length) throw Error('记忆文件不可用，停止整理');
  const file=path.join(stateDir,'memory-review.json');
  const notes=read(file).notes ?? {};
  const rows=reviewRows(doc.entries).map(row=>({...row,opinion:notes[row.version]}));
  return {file,notes,rows};
}

export function pendingReview(paths,limit=5) {
  const {rows}=reviewState(paths);
  const pending=rows.filter(row=>!row.opinion).sort((a,b)=>b.flags.length-a.flags.length);
  return {remaining:pending.length,items:pending.slice(0,Math.min(10,Math.max(1,Number(limit)||5)))};
}

export function recordOpinion(paths,{id,version,review,text,tier}) {
  const {file,notes,rows}=reviewState(paths);
  if(!rows.some(row=>row.id===id && row.version===version)) throw Error('记忆已变化，请重新获取候选');
  if(!['keep','revise','defer'].includes(review)) throw Error('请选择保留、提出修订或暂缓');
  const opinion={review,at:Date.now()};
  if(review==='revise') {
    if(tier!==undefined && !TIERS.includes(tier)) throw Error('无效的记忆层级');
    if(text!==undefined && (typeof text!=='string'||!text.trim()||text.length>300)) throw Error('修订正文应在 1～300 字之间');
    if(!tier && !text) throw Error('需要修订正文或层级');
    Object.assign(opinion,{text:text?.trim(),tier});
  }
  notes[version]=opinion;
  fs.mkdirSync(paths.stateDir,{recursive:true});
  save(file,{version:1,notes});
  return '复核意见已保存，原记忆未变。';
}
