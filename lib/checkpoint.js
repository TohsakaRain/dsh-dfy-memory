import fs from 'node:fs';
import {randomUUID} from 'node:crypto';

// 同一数据目录的写入者排他执行。持锁进程退出后，下次检查回收残留锁。
export function acquire(file) {
  try {
    fs.writeFileSync(file,String(process.pid),{flag:'wx',mode:0o600});
    return true;
  } catch (e) {
    if (e.code !== 'EEXIST') throw e;
    const pid = Number(fs.readFileSync(file,'utf8'));
    if (!Number.isSafeInteger(pid) || pid <= 0) return false;
    try { process.kill(pid,0); }
    catch (err) {
      if (err.code === 'ESRCH') fs.unlinkSync(file); // Retry on next poll.
    }
    return false;
  }
}

export function read(file) {
  try {
    const data=JSON.parse(fs.readFileSync(file,'utf8'));
    if (data?.version !== 1) throw Error('invalid checkpoint');
    return data;
  } catch (e) {
    if (e.code === 'ENOENT') return {version:1};
    throw e;
  }
}

export function save(file,data) {
  const tmp=file+'.'+randomUUID()+'.tmp';
  try {
    fs.writeFileSync(tmp,JSON.stringify(data)+'\n',{flag:'wx',mode:0o600});
    fs.renameSync(tmp,file);
  } finally { fs.rmSync(tmp,{force:true}); }
}
