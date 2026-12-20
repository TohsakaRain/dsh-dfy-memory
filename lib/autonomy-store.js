import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';

export function check(value, code='invalid', status=400) {
  if (!value) throw Object.assign(new Error(code), {code,status});
}

export function createStore(stateDir, personaId) {
  const file=path.join(stateDir,'autonomy.json');
  function read() {
    let s;
    try { s=JSON.parse(fs.readFileSync(file,'utf8')); }
    catch (e) {
      if(e.code!=='ENOENT') throw e;
      return {version:1,personaId,revision:0,paused:false,interests:[],intentions:[],
        attempts:[],entries:[],active:null,lastAttemptAt:null};
    }
    check(s?.version===1 && s.personaId===personaId && Number.isSafeInteger(s.revision)
      && typeof s.paused==='boolean' && [s.interests,s.intentions,s.attempts,s.entries].every(
        list=>Array.isArray(list) && list.every(row=>typeof row?.id==='string'))
      && (s.active===null || s.attempts.some(a=>a.id===s.active?.id && a.outcome==='running')),
      'invalid-store',503);
    return s;
  }
  // Single writer in the DSH process. All callbacks must remain synchronous.
  function write(state) {
    check(read().revision===state.revision,'conflict',409);
    state.revision++;
    const data=JSON.stringify(state);
    check(Buffer.byteLength(data)<=4*1024*1024,'capacity',413);
    fs.mkdirSync(stateDir,{recursive:true});
    const tmp=file+'.'+randomUUID()+'.tmp';
    try {
      fs.writeFileSync(tmp,data,{flag:'wx',mode:0o600});
      fs.renameSync(tmp,file);
    } finally {fs.rmSync(tmp,{force:true});}
  }
  return {read,write};
}
