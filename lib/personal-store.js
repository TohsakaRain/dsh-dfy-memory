import path from 'node:path';
import fs from 'node:fs';
import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import {
  categories, statuses, check, segment, directory, stat, locate, bytes, digest, replace,
  validateText, imageFormat, lockLibrary, failure
} from './personal-files.js';

const index = 'index.json';
const catalog = 'versions/catalog.json';
const pending = 'versions/pending.json';
const current = entry => entry.versions.at(-1);
const key = file => file.normalize('NFC').toLowerCase();
const snapshot = v => 'versions/' + v.id + '/' + v.hash + '.' + v.format;
const target = v => directory(v.category, v.sub) + '/' + segment(segment(v.title) + '.' + v.format);
const lookup = (db,id) => {
  const entry = db.entries.find(e => e.id === id);
  check(entry, '未找到档案');
  return entry;
};
function versionOf(entry, version) {
  if (version === undefined) return current(entry);
  check(Number.isSafeInteger(version) && version > 0 && version <= entry.versions.length, '版本不存在');
  return entry.versions[version-1];
}

function metadata(v, db) {
  const { hash, source, ...result } = v;
  return { ...result, preferred: db.preferred === v.id };
}

function validate(db, owner) {
  check(db?.schema === 1 && Array.isArray(db.entries) && Array.isArray(db.folders)
    && Number.isSafeInteger(db.revision), '档案索引损坏');
  check(db.owner === owner, '档案与当前人格不匹配');
  const ids=new Set(),files=new Set();
  for (const entry of db.entries) {
    check(/^[0-9a-f-]{36}$/.test(entry.id) && entry.versions.length > 0);
    const file=key(current(entry).file);
    check(!ids.has(entry.id) && !files.has(file),'档案标识或路径重复');
    ids.add(entry.id);
    files.add(file);
    entry.versions.forEach((v,i) => {
      check(v.id === entry.id && v.version === i+1 && /^[a-f0-9]{64}$/.test(v.hash)
        && ['md','jpg','png','webp'].includes(v.format) && v.file === target(v)
        && (v.format === 'md' || v.category === 'appearance'), '档案元数据异常');
    });
  }
  for (const folder of db.folders) {
    const [category,...rest] = folder.split('/');
    check(directory(category, rest.join('/')) === folder);
  }
  if (db.preferred) check(current(lookup(db,db.preferred)).category === 'cards');
  for (const e of db.entries) for (const v of e.versions) {
    if (v.link) versionOf(lookup(db,v.link.id),v.link.version);
  }
  return db;
}

function verified(file, v) {
  const data = bytes(file);
  check(data.length === v.size && digest(data) === v.hash, '文件已在库外修改或损坏，请先核对');
  return data;
}

function readVersion(root, entry, v) {
  return verified(locate(root, v === current(entry) ? v.file : snapshot(v)), v);
}

function verifyLibrary(root, db) {
  const known = new Set();
  for (const entry of db.entries) {
    const v = current(entry);
    verified(locate(root,v.file),v);
    check(!known.has(key(v.file)));
    known.add(key(v.file));
    for (const old of entry.versions) verified(locate(root,snapshot(old)),old);
  }
  for (const folder of db.folders) check(stat(locate(root,folder,'dir')), '子目录缺失');
  return known;
}

function load(root, owner) {
  check(!stat(locate(root,pending)), '上次写入尚未完成，请执行恢复检查');
  const file = locate(root,index);
  if (stat(file)) {
    const data=bytes(file);
    check(data.equals(bytes(locate(root,catalog))), '索引与版本目录不一致，请先离线核对');
    return validate(JSON.parse(data),owner);
  }
  check(!stat(locate(root,catalog)), '缺少索引，请先恢复');
  if (stat(root)) {
    for (const name of fs.readdirSync(root)) {
      check(name === 'versions' && fs.readdirSync(locate(root,name,'dir')).every(x=>x==='write.lock'),
        '存在未登记的文件，请先核对索引');
    }
  }
  return {schema:1,owner,revision:0,preferred:null,entries:[],folders:[]};
}

// All content snapshots are immutable. Once pending.json exists the transaction can
// be replayed, including a rename interrupted between publishing and removing the old path.
function publish(root, transaction, owner, commit) {
  const { db, id } = transaction;
  validate(db,owner);
  for (const name of [index,catalog]) {
    const file=locate(root,name);
    if (!stat(file)) continue;
    const hash=digest(bytes(file));
    check(hash===transaction.previous || hash===digest(JSON.stringify(db)), '发现其他索引变更，暂停恢复');
  }
  let oldFile, dest, data, v;
  if (id) {
    const entry = lookup(db,id);
    v = current(entry);
    const old = transaction.created ? null : entry.versions.at(-2);
    data = verified(locate(root,snapshot(v)),v);
    dest = locate(root,v.file);
    if (stat(dest)) {
      const hash = digest(bytes(dest));
      check(hash === v.hash || (old?.file === v.file && hash === old.hash), '目标存在不同内容，已保留两份');
    }
    if (old && old.file !== v.file) {
      oldFile = locate(root,old.file);
      if (stat(oldFile)) verified(oldFile,old);
    }
  }
  if (!commit) return;
  for (const folder of [...categories,...db.folders]) {
    fs.mkdirSync(locate(root,folder,'dir'), {recursive:true,mode:0o700});
  }
  if (id) {
    replace(dest,data);
    if (oldFile && stat(oldFile)) fs.unlinkSync(oldFile);
  }
  const json = JSON.stringify(db);
  replace(locate(root,catalog),json);
  replace(locate(root,index),json);
  fs.unlinkSync(locate(root,pending));
}

function rememberDirectory(db, folder) {
  const parts = folder.split('/');
  for (let n=2;n<=parts.length;n++) {
    const dir = parts.slice(0,n).join('/');
    const existing = db.folders.find(x=>key(x)===key(dir));
    check(!existing || existing===dir, '目录大小写冲突');
    if (!existing) db.folders.push(dir);
  }
}

function edit(root, db, input, payload, action) {
  const {id,expectedVersion,category,sub,title} = input;
  if (action === 'mkdir') {
    check(sub);
    const folder = directory(category,sub);
    locate(root,folder,'dir');
    if (db.folders.includes(folder)) return {unchanged:true};
    rememberDirectory(db,folder);
    return {folder};
  }
  const entry = id !== undefined ? lookup(db,id) : null;
  const old = entry && current(entry);
  let existing;
  if (old) {
    check(expectedVersion === old.version, '版本已变或缺少预期版本，请重新读取');
    existing=readVersion(root,entry,old);
    verified(locate(root,snapshot(old)),old);
  } else check(action==='save' && expectedVersion===undefined, '需要条目 ID');
  if (action === 'prefer') {
    check(old.category === 'cards');
    if (db.preferred === id) return {unchanged:true};
    db.preferred = id;
    return {preferred:id};
  }
  const now = new Date().toISOString();
  const v = old ? {...old} : {id:randomUUID(),created:now,category,sub:sub??'',title};
  let data;
  if (action==='save') {
    if (old) check((category===undefined || category===old.category) && sub===undefined && title===undefined,
      '更新请使用 ID，移动或改名请使用管理工具');
    if (old && input.text===undefined && !payload?.image) {
      check(input.description!==undefined || input.link!==undefined || input.status!==undefined,
        '请提供新的正文、图片或说明');
      data=existing;
    } else {
      check((input.text!==undefined) !== Boolean(payload?.image), '请提供正文或一张设定图');
      data = payload?.image ?? validateText(input.text);
      v.format = payload?.image ? imageFormat(data) : 'md';
    }
    check(!old || (old.format==='md')===(v.format==='md'), '不能互换图片与文字');
    if (input.description!==undefined) {
      check(v.category==='appearance' && typeof input.description==='string' && input.description.length<=1000);
      v.description=input.description;
    }
    if (input.status!==undefined) v.status=input.status;
    if (input.link!==undefined) {
      if (input.link===null) delete v.link;
      else {
        const linked = versionOf(lookup(db,input.link.id),input.link.version);
        check((v.category==='appearance' && linked.category==='cards') ||
          (v.category==='cards' && linked.category==='appearance'), '仅支持形象与自述卡关联');
        v.link={id:linked.id,version:linked.version};
      }
    }
  } else if (action==='restore') {
    check(input.version!==undefined && input.version!==old.version);
    const prior=versionOf(entry,input.version);
    data=readVersion(root,entry,prior);
    return store(root,db,entry,{...prior},data,now,true);
  } else {
    data=existing;
    if (action==='rename') v.title=title;
    else if (action==='move') {
      v.category=category??old.category;
      v.sub=sub??'';
      if (v.category!==old.category) {
        delete v.link;
        delete v.description;
        delete v.status;
      }
    } else if (action==='status') {
      check(statuses.includes(input.status));
      v.status=input.status;
    } else check(false,'不支持的管理动作');
  }
  check(v.category!=='appearance'||v.format!=='md'||old?.category==='appearance','形象分类仅新增图片，请用图片说明');
  return store(root,db,entry,v,data,now);
}

function store(root,db,entry,v,data,now,restoring=false) {
  check(v.format==='md'||v.category==='appearance','图片仅限个人形象');
  check(v.status===undefined || (v.category==='appearance' && statuses.includes(v.status)));
  v.file=target(v);
  v.hash=digest(data);
  v.size=data.length;
  const old=entry && current(entry);
  if (!restoring && isDeepStrictEqual(old,v)) return {unchanged:true,item:metadata(old,db)};
  if (old?.file!==v.file) {
    check(!db.entries.some(e=>key(current(e).file)===key(v.file)) && !stat(locate(root,v.file)), '目标已存在');
  }
  rememberDirectory(db,directory(v.category,v.sub));
  if (db.preferred===v.id && v.category!=='cards') db.preferred=null;
  v.version=(old?.version??0)+1;
  v.updated=now;
  if (!entry) {
    entry={id:v.id,versions:[]};
    db.entries.push(entry);
  }
  entry.versions.push(v);
  return {item:metadata(v,db),data};
}

export function openStore(root,owner,guard) {
  const read=()=>load(root,owner);
  function commit(build) {
    guard();
    // Check ownership before creating the writer lock. A rejected first save
    // must not leave an uninitialized library in an otherwise empty data root.
    if (!stat(locate(root,pending))) {
      const before=read();
      if (!before.revision) build(before);
    }
    return lockLibrary(root,()=>{
      const journal=locate(root,pending);
      if (stat(journal)) publish(root,JSON.parse(bytes(journal)),owner,true);
      const db=read();
      const original=JSON.stringify(db);
      const count=db.entries.length;
      const {data,copies,...result}=build(db);
      if (result.unchanged) return result;
      db.revision++;
      const id=data || copies ? result.item.id : undefined;
      const transaction={db,id,created:db.entries.length>count,previous:digest(original)};
      validate(db,owner);
      guard();
      // Establish a recoverable empty library before staging the first snapshot.
      if (db.revision===1) {
        const empty={db:JSON.parse(original)};
        replace(journal,JSON.stringify(empty));
        publish(root,empty,owner,true);
      }
      for (const {v,content} of copies ?? (id ? [{v:current(lookup(db,id)),content:data}] : [])) {
        const file=locate(root,snapshot(v));
        fs.mkdirSync(path.dirname(file),{recursive:true,mode:0o700});
        if (!stat(file)) replace(file,content);
        verified(file,v);
      }
      guard();
      replace(journal,JSON.stringify(transaction));
      publish(root,transaction,owner,true);
      return result;
    });
  }
  function write(input,payload,action='save') {
    return commit(db=>edit(root,db,input,payload,action));
  }
  function importGroup({category,sub='',title},parts,apply) {
    const build=db=>{
      const sources=parts.map(p=>p.source);
      const existing=db.entries.filter(e=>e.versions.some(v=>sources.some(s=>v.source?.key===s.key)));
      if (existing.length) {
        const entry=existing[0];
        const same=existing.length===1 && entry.versions.length===parts.length &&
          entry.versions.every((v,i)=>isDeepStrictEqual(v.source,sources[i])
            && v.hash===digest(parts[i].data) && v.title===title && v.category===category && v.sub===sub);
        check(same,'来源或目标已有其他版本，请核对');
        readVersion(root,entry,current(entry));
        for (const v of entry.versions) verified(locate(root,snapshot(v)),v);
        return {unchanged:true,item:metadata(current(entry),db)};
      }
      const entry={id:randomUUID(),versions:[]};
      const copies=[];
      const now=new Date().toISOString();
      for (const {data,format,source} of parts) {
        const v={id:entry.id,category,sub,title,format,source,created:parts[0].source.created??now};
        store(root,db,entry,v,data,now);
        copies.push({v,content:data});
      }
      db.entries.push(entry);
      return {item:metadata(current(entry),db),copies};
    };
    return apply ? commit(build) : build(read());
  }
  function list({id,category,sub,query='',status,offset=0,limit=30}) {
    const db=read();
    check(Number.isSafeInteger(offset)&&offset>=0&&Number.isSafeInteger(limit)&&limit>=1&&limit<=100);
    check(typeof query==='string' && query.length<=180 && (!status || statuses.includes(status)));
    const prefix=category ? directory(category,sub) + '/' : '';
    check(category || sub===undefined);
    const rows=id!==undefined ? [...lookup(db,id).versions].reverse() :
      db.entries.map(current).filter(v=>v.file.startsWith(prefix) && (!status||status===v.status)
        && key(v.title).includes(key(query))).sort((a,b)=>b.updated.localeCompare(a.updated));
    const folders=id!==undefined ? [] : [...categories,...db.folders].filter(dir=>dir.startsWith(prefix)
      && !dir.slice(prefix.length).includes('/'));
    return {items:rows.slice(offset,offset+limit).map(v=>metadata(v,db)),folders,total:rows.length,
      next:offset+limit<rows.length ? offset+limit : null};
  }
  function get({id,version,offset=0,limit=4000}) {
    const db=read();
    const entry=lookup(db,id);
    const v=versionOf(entry,version);
    const data=readVersion(root,entry,v);
    const item=metadata(v,db);
    if (v.format!=='md') return {item,imageRef:{id,version:v.version}};
    check(Number.isSafeInteger(offset)&&offset>=0&&Number.isSafeInteger(limit)&&limit>=1&&limit<=12000);
    const chars=Array.from(data.toString('utf8'));
    const next=offset+limit<chars.length?offset+limit:null;
    return {item,text:chars.slice(offset,offset+limit).join(''),next,truncated:next!==null};
  }
  function pin(ref,category){
    check(typeof ref?.id==='string'&&Number.isSafeInteger(ref.version),'需要档案 ID 和确切版本号');
    const entry=lookup(read(),ref.id);
    const v=versionOf(entry,ref.version);
    check(v.category===category && current(entry).category===category &&
      (category==='cards'?v.format==='md':v.format!=='md'),'只能选自述卡正文和设定图版本');
    const data=verified(locate(root,snapshot(v)),v);
    if(v===current(entry))readVersion(root,entry,v);
    return {ref:{id:v.id,version:v.version,hash:v.hash,title:v.title},
      text:v.format==='md'?data.toString('utf8'):undefined,link:v.link};
  }
  return {read,write,list,get,importGroup,pin};
}

// Offline recovery never guesses ownership from loose files. Dry run is the default.
export function auditPersonal(root,personaId,{repair=false}={}) {
  try {
    check(typeof personaId==='string' && personaId);
    const owner=digest(personaId);
    const audit=()=>{
      const journal=locate(root,pending);
      if (stat(journal)) {
        const tx=JSON.parse(bytes(journal));
        publish(root,tx,owner,repair);
        return {ok:true,action:'resume',applied:repair};
      }
      const mirror=bytes(locate(root,catalog));
      const db=validate(JSON.parse(mirror),owner);
      const known=verifyLibrary(root,db);
      let untracked=0;
      for (const category of categories) {
        const scan=dir=>{
          for (const d of fs.readdirSync(locate(root,dir,'dir'),{withFileTypes:true})) {
            const name=dir+'/'+segment(d.name);
            if (d.isDirectory()) scan(name);
            else if (!known.has(key(name))) untracked++;
          }
        };
        scan(category);
      }
      const file=locate(root,index);
      const changed=!stat(file)||!bytes(file).equals(mirror);
      if (repair && changed) {
        check(!untracked,'存在未登记资料，请先人工核对');
        if (stat(file)) replace(locate(root,'versions/'+randomUUID()+'.bak'),bytes(file));
        replace(file,mirror);
      }
      return {ok:true,action:changed?'rebuild':'none',applied:changed&&repair,untracked,entries:known.size};
    };
    return repair ? lockLibrary(root,audit) : audit();
  } catch (e) {return failure(e);}
}

export function verifyPersonalCopy(from,to) {
  try {
    const root=path.join(from,'persona');
    const dst=path.join(to,'persona');
    if (!stat(root)) return;
    const db=JSON.parse(bytes(locate(root,index)));
    for(const dir of new Set([root,dst])) {
      check(!stat(locate(dir,pending)) && !stat(locate(dir,'versions/write.lock')));
      check(auditCopy(dir,db));
    }
  } catch {check(false,'个人档案库未通过校验，请先离线检查');}
}
function auditCopy(root,db) {
  const data=bytes(locate(root,index));
  if (JSON.stringify(db)!==data.toString() || !data.equals(bytes(locate(root,catalog)))) return false;
  verifyLibrary(root,validate(db,db.owner));
  return true;
}
