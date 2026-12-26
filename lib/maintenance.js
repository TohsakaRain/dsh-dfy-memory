import fs from 'node:fs';
import path from 'node:path';
import {createHash, randomUUID} from 'node:crypto';
import {dayOf} from './chatlog.js';

const minute = 60_000;
const localModes = new Set(['plugin-qq','plugin-dsh']);

// All work inside the lock is synchronous. A second profile sharing the data
// directory must read the checkpoint again after acquiring the lock.
function acquire(file) {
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

function read(file) {
  try {
    const data=JSON.parse(fs.readFileSync(file,'utf8'));
    if (data?.version !== 1) throw Error('invalid checkpoint');
    return data;
  } catch (e) {
    if (e.code === 'ENOENT') return {version:1};
    throw e;
  }
}

function save(file,data) {
  const tmp=file+'.'+randomUUID()+'.tmp';
  try {
    fs.writeFileSync(tmp,JSON.stringify(data)+'\n',{flag:'wx',mode:0o600});
    fs.renameSync(tmp,file);
  } finally { fs.rmSync(tmp,{force:true}); }
}

export function createMaintenance({stateDir, binding, tuning, facade, readOnly=false,
  clock=Date.now, log=()=>{}, trace=()=>{}}) {
  const file=path.join(stateDir,'maintenance.json');
  const lock=file+'.lock';
  let active=false, retryAt=0;
  function owns() {
    return localModes.has(tuning().values.maintenanceMode);
  }
  function record(route,fields) {
    trace('plugin',{plugin:'memory-maintenance',hook:'tick',route,...fields});
  }
  function tick() {
    if (active || readOnly) return;
    active=true;
    try {
      const now=clock();
      if (now<retryAt) return;
      const {values}=tuning();
      const mode=values.maintenanceMode;
      if (!localModes.has(mode) || !values.lifecycleEnabled) return;
      const current=binding.read();
      if (!current.chatSessionId || !current.grant) return;
      const key=createHash('sha256').update(current.grant).digest('hex');
      const interval=Math.max(minute,values.lifecycleIntervalMs || 600000);
      const today=dayOf(now);
      const due=s=>({
        roll:s.day!==today || s.scope!==key || s.mode!==mode,
        maintain:!Number.isFinite(s.at) || now<s.at || now-s.at>=interval,
      });
      const initial=due(read(file));
      if (!initial.roll && !initial.maintain) return;
      fs.mkdirSync(stateDir,{recursive:true});
      if (!acquire(lock)) return;
      try {
        const state=read(file);
        const {roll,maintain}=due(state);
        const valid=()=>binding.read().grant===current.grant &&
          tuning().values.maintenanceMode===mode && tuning().values.lifecycleEnabled;
        if (roll && valid()) {
          try {
            const result=facade.window.roll(undefined,{now,mode,grant:current.grant});
            if (result.archiveLog?.error || result.skipped) throw Error('window unavailable');
            if (!valid()) return;
            const checkpoint={day:today,scope:key,mode};
            save(file,{...state,...checkpoint});
            Object.assign(state,checkpoint);
            record('window/roll',{events:result.events});
          } catch {
            retryAt=now+minute;
            record('window/roll',{result:'error'});
            log('窗口未完成，稍后重试');
          }
        }
        if (maintain && valid()) {
          const result=facade.memory.maintain(now);
          if (result?.disabled) return;
          state.at=now;
          save(file,state);
          record('maintain',{blurred:result?.blurred?.length,archived:result?.archived?.length});
        }
      } finally { fs.unlinkSync(lock); }
    } catch {
      retryAt=clock()+minute;
      record('maintain',{result:'error'});
      log('自动维护失败，稍后重试');
    } finally { active=false; }
  }
  function start() {
    if (readOnly) return ()=>{};
    const timer=setInterval(tick,30_000);
    timer.unref?.();
    return ()=>clearInterval(timer);
  }
  return {owns,tick,start};
}
