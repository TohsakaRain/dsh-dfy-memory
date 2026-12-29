import path from 'node:path';
import { CATEGORIES, rowKind } from './works.js';
import { bytes, check, digest, directory, failure, imageFormat, imageLimit, locate, segment,
  stat, textLimit, validateText } from './personal-files.js';

// listWorks initializes directories and hides missing files. Import selection is a pure
// index read, with an explicit projection so the original absolute source never leaves it.
export function sources(works) {
  const file=locate(works,'index.jsonl');
  const rows=new Map();
  if (!stat(file)) return rows;
  for (const line of bytes(file).toString('utf8').split('\n')) {
    if (!line.trim()) continue;
    let e;
    try { e=JSON.parse(line); } catch { check(false,'作品索引损坏，请先对账'); }
    check(CATEGORIES.includes(e?.category) && typeof e.file==='string','作品索引异常');
    if (e.category !== "image" && e.category !== "text") continue;
    const rel=e.file.split('/').map(segment).join('/');
    const key=digest(e.category+'/'+rel);
    const created=Number.isFinite(Date.parse(e.created)) ? new Date(e.created).toISOString() : null;
    rows.set(key,{key,kind:rowKind(e),archivedDraft:!!e.archivedDraft,type:e.category,file:rel,title:segment(e.title),
      project:e.project ? segment(e.project) : '',created});
  }
  return rows;
}

function readSource(works,row) {
  const {type,file,key,created}=row;
  const image=type==='image';
  const raw=bytes(locate(works,type+'/'+file),image?imageLimit:textLimit);
  const format=image?imageFormat(raw):'md';
  const ext=path.extname(file).slice(1).toLowerCase().replace(/^jpeg$/,'jpg');
  check(ext===format,'来源格式不支持或扩展名不符');
  let data=raw;
  if (!image) {
    const doc=new TextDecoder('utf-8',{fatal:true}).decode(raw);
    // Only strip the exact wrapper emitted by saveTextWork / saveDraft.
    const header=/^---\r?\ntitle: [^\r\n]*\r?\ncategory: text\r?\n(?:draft: true\r?\n)?(?:project: [^\r\n]*\r?\n)?created: [^\r\n]+\r?\n(?:tags: [^\r\n]*\r?\n)?---\r?\n\r?\n/;
    const text=header.test(doc)?doc.replace(header,'').replace(/\r?\n$/,''):doc;
    data=validateText(text);
  }
  return {format,data,source:{key,file,type,created,checksum:digest(raw)}};
}

export function workImage(works,file) {
  const item=sources(works).get(digest('image/'+file));
  check(item && item.file===file,'仅允许已登记的作品图片相对路径');
  return {image:readSource(works,item).data};
}

function group(works,rows,input) {
  const {keys,local,sub='',category,title}=input;
  const folder=directory(category,sub);
  segment(title);
  let parts;
  if (local!==undefined) {
    check(keys===undefined && category==='appearance' && typeof local==='string');
    const data=Buffer.from(local,'base64');
    const checksum=digest(data);
    parts=[{data,format:imageFormat(data),source:{key:'local-'+checksum,checksum}}];
  } else {
    check(Array.isArray(keys) && keys.length && new Set(keys).size===keys.length);
    const selected=keys.map(k=>rows.get(k));
    check(selected.every(Boolean),'作品已移动或缺失');
    const head=selected[0];
    if (selected.length>1) {
      check(selected.filter(r=>r.kind==='work').length===1 &&
        selected.every(r=>r.kind!=='draft' && !r.archivedDraft && r.project===head.project && r.type===head.type &&
          r.title===head.title && r.created) && new Set(selected.map(r=>r.created)).size===keys.length,
        '请仅合并同一项目、同名且时间明确的一份当前稿与历史版本');
      selected.sort((a,b)=>a.created.localeCompare(b.created));
      check(selected.at(-1).kind==='work','版本顺序不明确，请分开导入');
    }
    let size=0;
    parts=selected.map(r=>{
      const part=readSource(works,r);
      size+=part.data.length;
      check(size<=64*1024*1024,'合并版本超过 64 MiB，请分开导入');
      return part;
    });
  }
  check(category!=='appearance'||parts.every(p=>p.format!=='md'),'形象分类仅接收图片');
  const dest=folder+'/'+title+'.'+parts.at(-1).format;
  return {parts,dest,stamp:digest(JSON.stringify([dest,parts.map(p=>p.source)]))};
}

export function importBatch(store,works,{items},apply) {
  check(Array.isArray(items) && items.length>0 && items.length<=30 &&
    items.reduce((n,i)=>n+(i.keys?.length??1),0)<=30,'每批请选择 1 至 30 个文件');
  const rows=items.some(i=>i.keys) ? sources(works) : new Map();
  const reserved=new Set();
  const results=items.map((input,i)=>{
    try {
      const {parts,dest,stamp}=group(works,rows,input);
      check(!reserved.has(dest.toLowerCase()),'批次中目标重名，请改名或分目录');
      reserved.add(dest.toLowerCase());
      const details={i,dest,stamp,count:parts.length,size:parts.reduce((n,p)=>n+p.data.length,0)};
      if (apply) check(input.stamp===stamp,'预览后来源或目标已变化');
      const result=store.importGroup(input,parts,apply);
      return {...details,status:result.unchanged?'skip':apply?'saved':'ready'};
    } catch (e) {
      const {error}=failure(e);
      const conflict=/已有|已存在|重名|变化|版本顺序|仅合并/.test(error);
      return {i,status:conflict?'conflict':'failed',error};
    }
  });
  return {results};
}
