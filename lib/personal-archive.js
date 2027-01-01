import path from 'node:path';
import { check, digest, failure } from './personal-files.js';
import { openStore, purgeExpired } from './personal-store.js';
import { importBatch, sources, workImage } from './personal-import.js';

export function personalArchive(paths, binding, readOnly) {
  const root=paths.personalDir ?? path.join(path.dirname(paths.memoryDir),'persona');
  let moving=false;
  function run(write, fn) {
    try {
      const active=binding?.read();
      check(active?.chatSessionId && active.personaId && active.grant,'个人档案需要有效绑定');
      for (const dir of [paths.memoryDir,paths.worksDir,paths.stateDir,paths.diaryDir,paths.mailDir]) {
        if (!dir) continue;
        const overlaps=(a,b)=>a===b || a.startsWith(b+path.sep);
        const a=path.resolve(root).toLowerCase(), b=path.resolve(dir).toLowerCase();
        check(!overlaps(a,b) && !overlaps(b,a),'个人档案目录与其他数据目录重叠');
      }
      const guard=()=>{
        const now=binding.read();
        check(!moving && (!write || !readOnly) && now.revision===active.revision &&
          now.grant===active.grant && now.chatSessionId===active.chatSessionId &&
          now.personaId===active.personaId,'目录切换中、只读或绑定已变更');
      };
      guard();
      const store=openStore(root,digest(active.personaId),guard);
      const result=fn(store,active,guard);
      guard();
      return {ok:true,...result};
    } catch (e) {return failure(e);}
  }
  return {
    authorized:(write,fn)=>run(write,(store,active,guard)=>fn(active,guard,store)),
    sweep:()=>run(true,(_,active,guard)=>({purged:purgeExpired(root,digest(active.personaId),guard)})),
    pause(value) { moving=value; },
    list:args=>run(false,store=>store.list(args)),
    read:args=>run(false,store=>store.get(args)),
    save:args=>run(true,store=>store.write(args,args.workFile===undefined ? null : workImage(paths.worksDir,args.workFile))),
    manage:args=>run(true,store=>{
      check(['move','mkdir','rename','prefer','status','restore','delete','deleteVersion'].includes(args.action));
      return store.write(args,null,args.action);
    }),
    panel:body=>run(body?.action==='apply',(store,active)=>{
      check(body && typeof body==='object');
      check(!readOnly,'只读模式不开放导入');
      const scope=digest(JSON.stringify([active.grant,active.revision,root,paths.worksDir]));
      if (body.action==='sources') {
        store.read();
        return {scope,rows:[...sources(paths.worksDir).values()]};
      }
      check(body.scope===scope,'绑定或数据目录已更改，请重新选择');
      check(['preview','apply'].includes(body.action));
      return importBatch(store,paths.worksDir,body,body.action==='apply');
    }),
  };
}
