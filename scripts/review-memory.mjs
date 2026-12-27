// Offline only. No model calls. The default report contains numbers, never text or IDs.
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {reviewState} from '../lib/memory-review.js';
import {updateMemory,TIERS,renderMarkdown} from '../lib/memory-store.js';

const digest=bytes=>createHash('sha256').update(bytes).digest('hex');

function run() {
  const [root,mode,approval,...rest]=process.argv.slice(2);
  if(!root || !path.isAbsolute(root) || rest.length ||
    !(mode===undefined && !approval || mode==='--preview' && !approval ||
      ['--apply','--restore'].includes(mode) && approval)) {
    throw Error('usage');
  }
  const memoryDir=path.join(root,'memory'), stateDir=path.join(root,'state');
  const file=path.join(memoryDir,'memory.json');
  const raw=fs.readFileSync(file);
  if(mode==='--restore') {
    if(!/^\.review-[a-zA-Z0-9]{6}$/.test(approval)) throw Error('invalid');
    const dir=path.join(memoryDir,approval);
    const manifest=JSON.parse(fs.readFileSync(path.join(dir,'manifest.json'),'utf8'));
    const backup=fs.readFileSync(path.join(dir,'before.json'));
    if(digest(raw)!==manifest.after || digest(backup)!==manifest.before) throw Error('stale');
    const doc=JSON.parse(backup.toString('utf8').replace(/^\uFEFF/,''));
    fs.writeFileSync(path.join(dir,'restore.md'),renderMarkdown(doc),{flag:'wx',mode:0o600});
    fs.writeFileSync(path.join(dir,'restore.json'),backup,{flag:'wx',mode:0o600});
    if(!fs.readFileSync(file).equals(raw)) throw Error('stale');
    fs.renameSync(path.join(dir,'restore.json'),file);
    fs.renameSync(path.join(dir,'restore.md'),path.join(memoryDir,'memory.md'));
    console.log('Restored original memory');
    return;
  }
  const {rows}=reviewState({memoryDir,stateDir});
  const count=items=>Object.fromEntries(Object.entries(Object.groupBy(items,x=>x)).map(([k,v])=>[k,v.length]));
  const updates=rows.filter(r=>r.opinion?.review==='revise');
  console.log(JSON.stringify({total:rows.length,chars:rows.reduce((sum,r)=>sum+r.text.length,0),
    tiers:count(rows.map(r=>r.tier)),flagged:rows.filter(r=>r.flags.length).length,
    flags:count(rows.flatMap(r=>r.flags)),reviewed:rows.filter(r=>r.opinion).length,proposed:updates.length}));
  if(!mode) return;
  const hash=createHash('sha256').update(raw).update(JSON.stringify(rows)).digest('hex');
  if(mode==='--preview') {
    const dir=path.join(root,'review');
    fs.mkdirSync(dir,{recursive:true});
    fs.writeFileSync(path.join(dir,'review-'+hash+'.json'),JSON.stringify({hash,rows},null,2),{flag:'wx',mode:0o600});
    console.log('Review snapshot '+hash);
    return;
  }
  if(hash!==approval || !updates.length) throw Error('stale');
  const before=JSON.parse(raw.toString('utf8').replace(/^\uFEFF/,''));
  if(before.entries.length>2000) throw Error('capacity');
  const dir=fs.mkdtempSync(path.join(memoryDir,'.review-'));
  fs.writeFileSync(path.join(dir,'before.json'),raw,{flag:'wx',mode:0o600});
  fs.writeFileSync(path.join(dir,'memory.json'),raw,{flag:'wx',mode:0o600});
  for(const {id,opinion:{text,tier}} of updates) {
    if((text!==undefined && (typeof text!=='string'||!text.trim()||text.length>300)) ||
      (tier!==undefined && !TIERS.includes(tier)) || (!text && !tier)) throw Error('invalid');
    if(!updateMemory(dir,id,{text,tier})) throw Error('missing');
  }
  const bytes=fs.readFileSync(path.join(dir,'memory.json'));
  const next=JSON.parse(bytes.toString('utf8'));
  fs.writeFileSync(path.join(dir,'manifest.json'),JSON.stringify({before:digest(raw),after:digest(bytes)}),
    {flag:'wx',mode:0o600});
  if(next.entries.length!==rows.length || !fs.readFileSync(file).equals(raw)) throw Error('stale');
  fs.renameSync(path.join(dir,'memory.json'),file);
  fs.renameSync(path.join(dir,'memory.md'),path.join(memoryDir,'memory.md'));
  console.log('Applied '+updates.length+' reviewed edits. Backup directory '+path.basename(dir));
}
try {run();}
catch {console.error('请检查数据目录、预览是否已存在、候选版本与授权摘要。应用前停机并核对备份。');process.exitCode=1;}
