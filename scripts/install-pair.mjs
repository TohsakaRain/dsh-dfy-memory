// 仅用于本机两仓配对更新。无参数只预检。正式目标不可由命令行另行指定。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {execFileSync} from 'node:child_process';
import {createHash,randomUUID,randomBytes} from 'node:crypto';
import assert from 'node:assert/strict';

const pkg=fileURLToPath(new URL('./',import.meta.url));
const text=f=>fs.readFileSync(f,'utf8').replace(/^\uFEFF/,'');
const json=f=>JSON.parse(text(f));
const manifest=json(path.join(pkg,'manifest.json'));
const check=(ok,message)=>{if(!ok)throw Error(message);};
const hash=b=>createHash('sha256').update(b).digest('hex');
const digest=f=>fs.existsSync(f)?hash(fs.readFileSync(f)):null;
const make=d=>fs.mkdirSync(d,{recursive:true});
const portable=s=>s.replaceAll('\\','/');
const run=(program,args)=>execFileSync(program,args,{windowsHide:true,timeout:30000,encoding:'utf8',stdio:['ignore','pipe','pipe']});
const ps=script=>run('powershell.exe',['-NoProfile','-NonInteractive','-Command',"$ErrorActionPreference='Stop';"+script]).trim();
const command=process.argv[2]||'--check';
check(['--apply','--check','--rollback','--verify','--rehearse'].includes(command),'未知操作');
check(process.platform==='win32' && Number(process.versions.node.split('.')[0])>=22,'需要 Windows 和 Node.js 22 或更高版本');
const practice=command==='--rehearse';
const temp=practice?fs.mkdtempSync(path.join(os.tmpdir(),'dfy-rehearse-')):null;
const root=practice?path.join(temp,'instance'):'D:\\dfy';
const home=practice?path.join(temp,'.dsh'):path.join(os.homedir(),'.dsh');
const roots={plugin:path.join(root,'plugins','dsh-dfy-memory'),bridge:path.join(root,'qq-bridge'),data:path.join(root,'dsh-dfy-memory')};
const priv=path.join(roots.bridge,'state','dfy-private');
const backupRoot=path.join(root,'backup');
const unique=new Set();
const configPaths=[['plugin','cordis.patch.yml'],['bridge','config.json']];
const pathFor=(prefix,name)=>{
  check(Object.hasOwn(roots,prefix)&&typeof name==='string'&&name.split('/').every(x=>/^[\w.-]+$/.test(x)&&!x.startsWith('.')),'路径不合法');
  const file=path.resolve(roots[prefix],name);
  check(file.startsWith(roots[prefix]+path.sep),'路径越界');
  for(let p=file;p!==root;p=path.dirname(p)){
    if(fs.existsSync(p))check(!fs.lstatSync(p).isSymbolicLink(),'发现链接，停止部署');
  }
  return file;
};
const targets=manifest.rows.map(row=>{
  const {prefix,name}=row;
  check(['plugin','bridge'].includes(prefix)&&/\.(?:m?js|yml|json)$/.test(name)&&!['cordis.patch.yml','config.json'].includes(name),'清单不合法');
  const file=pathFor(prefix,name);
  check(!unique.has(file.toLowerCase()),'清单重名');unique.add(file.toLowerCase());
  const body=fs.readFileSync(path.join(pkg,'payload',prefix,name));
  check(hash(body)===row.next,'安装包文件校验失败 '+name);
  return {...row,file,body};
});
const cfgFile=pathFor('bridge','config.json'),patchFile=pathFor('plugin','cordis.patch.yml');
const bindingFile=pathFor('bridge','state/dfy-private/binding.json');
const tokenFile=pathFor('bridge','state/dfy-private/settings.token');
const sessionFile=pathFor('bridge','state/sessions.json');
const write=(file,body)=>{
  make(path.dirname(file));
  const tmp=file+'.'+randomUUID()+'.tmp';
  fs.writeFileSync(tmp,body,{flag:'wx',mode:0o600});
  fs.renameSync(tmp,file);
};
function stopped(){
  if(practice)return;
  const busy=ps(String.raw`@(Get-CimInstance Win32_Process | Where-Object { $_.Name -match 'deepseek|^dsh\.exe' -or ($_.Name -eq 'node.exe' -and $_.CommandLine -match 'src[\\/]bridge\.js|dsh[\\/]lib[\\/]bin\.js|dsh-desktop-host') }).Count`);
  check(busy==='0','DSH 或桥接仍在运行，请保存工作并彻底退出');
  const lock=path.join(roots.bridge,'state','bridge.lock');
  if(fs.existsSync(lock)){
    const pid=Number(text(lock));
    check(Number.isSafeInteger(pid)&&pid>0,'锁文件格式异常');
    try{process.kill(pid,0);throw Error('桥接锁对应的进程尚未退出');}
    catch(e){if(e.code!=='ESRCH') throw e;}
  }
}
function protect(dir){
  check(!fs.existsSync(dir),'私有目录已存在，停止覆盖');
  make(dir);
  if(practice)return;
  const user=ps('[Security.Principal.WindowsIdentity]::GetCurrent().User.Value');
  check(/^S-1-[\d-]+$/.test(user),'无法确认用户 SID');
  run('icacls.exe',[dir,'/grant:r','*'+user+':(OI)(CI)F','*S-1-5-18:(OI)(CI)F','/inheritance:r']);
}
function mapping(){
  const cfg=json(cfgFile), state=json(sessionFile), key='private:'+cfg.ownerQQ;
  const sid=state.sessions?.[key],policy=JSON.parse(state.sessionPolicies?.[key]||'[]');
  check(cfg.ownerQQ && cfg.sessionIdMode==='legacy' && policy[0]==='reserved2' && policy[1]==='qq-chat-v2' &&
    /^session-[\w-]{1,170}$/.test(sid),'管理员映射或会话模式发生变化');
  check(path.resolve(cfg.memory.dir)===path.join(roots.data,'memory'),'数据目录变化');
  const sessions=path.join(home,'sessions');
  const matches=fs.readdirSync(sessions,{withFileTypes:true}).filter(e=>e.isDirectory()&&fs.existsSync(path.join(sessions,e.name,sid,'session.v4.jsonl.zstd')));
  check(matches.length===1,'找不到唯一会话日志');
  const role=json(pathFor('bridge','state/current-role.json'));
  check(typeof role.role==='string'&&role.role.trim(),'未设置当前角色');
  return {cfg,sid,role};
}
function configs(){
  const {cfg,role,sid}=mapping();
  check(!fs.existsSync(priv)&&!Object.hasOwn(cfg.plugins,'autonomy'),'已存在绑定目录或独处配置，需人工核验');
  check(!cfg.runtimeLog || cfg.runtimeLog.enabled!==false,'桥接已显式禁用日志');
  const original=text(patchFile);
  check((original.match(/^\s*enabled:\s*true\s*$/gm)||[]).length===1&&original.includes('id: dfy-memory')
    &&original.includes(roots.data)&&!/(bindingFile|settingsTokenFile|emotionMode|bridgeConfig):/.test(original),'插件配置与预期不符');
  const patch=original.trimEnd()+'\r\n'+Object.entries({bindingFile,settingsTokenFile:tokenFile,bridgeConfig:cfgFile,personaId:'default',emotionMode:'multi'})
    .map(([k,v])=>'        '+k+': '+JSON.stringify(portable(v))).join('\r\n')+'\r\n';
  const autonomy={enabled:true,mode:'observe',roleName:role.role,personaId:'default'};
  const config=text(cfgFile).replace(/"plugins"\s*:\s*\{/,m=>m+'\r\n    "autonomy": '+JSON.stringify(autonomy)+',');
  cfg.plugins.autonomy=autonomy;
  try{assert.deepEqual(JSON.parse(config),cfg);}catch{throw Error('桥接配置合并改变了其他选项');}
  return {sid,patch,config};
}
function before(){
  check(json(pathFor('plugin','package.json')).version==='0.13.0','安装版本不是 0.13.0');
  if(!practice){
    for(const [n,t] of [['dsh-dfy-memory',roots.plugin],['qq-agent-presets',path.join(roots.bridge,'plugins','qq-agent-presets')]])
      check(fs.realpathSync(path.join(home,'profiles','desktop','node_modules',n)).toLowerCase()===t.toLowerCase(),'桌面加载路径变化');
    for(const k of ['DFY_BINDING_FILE','DFY_SETTINGS_TOKEN','DFY_PERSONA_ID','DFY_DATA_DIR','DFY_MEMORY_DIR','DFY_BRIDGE_CONFIG','DFY_STATE_DIR'])
      check(!process.env[k],'存在外部覆盖，请先核对 '+k);
  }
  for(const row of targets) check(digest(row.file)===row.old,'运行代码有变化，请重新对齐 '+row.name);
  return configs();
}
function snapshot(label,extra=[]){
  const name=label+'-'+new Date().toISOString().replace(/\D/g,'')+'-'+randomUUID().slice(0,8);
  const dir=path.join(backupRoot,name);
  protect(dir);
  const copies=[];
  function save(prefix,rel,file){
    if(!fs.existsSync(file))return;
    const st=fs.lstatSync(file);
    check(!st.isSymbolicLink(),'拒绝备份链接');
    if(st.isDirectory()){
      for(const child of fs.readdirSync(file)) save(prefix,rel+'/'+child,path.join(file,child));
      return;
    }
    check(st.isFile(),'非常规文件');
    const dst=path.join(dir,prefix,rel);
    make(path.dirname(dst));fs.copyFileSync(file,dst,fs.constants.COPYFILE_EXCL);
    const value=digest(file);check(digest(dst)===value,'备份校验失败');
    copies.push({prefix,rel,value});
  }
  for(const r of targets) save(r.prefix,r.name,r.file);
  for(const [p,n] of [...configPaths,...extra]) save(p,n,pathFor(p,n));
  save('bridge','state',path.join(roots.bridge,'state'));
  save('data','.',roots.data);
  write(path.join(dir,'inventory.json'),JSON.stringify(copies));
  console.log('校验备份',name,copies.length,'个文件');
  return {name,dir};
}
function install(){
  stopped();
  const {sid,config,patch}=before();
  const configHashes=[digest(cfgFile),digest(patchFile)];
  const backup=snapshot('dfy-install');
  stopped();
  check(before().sid===sid&&digest(cfgFile)===configHashes[0]&&digest(patchFile)===configHashes[1],'备份期间配置发生变化');
  const changes=[...targets,{file:cfgFile,body:config},{file:patchFile,body:patch}];
  const applied=[];
  try{
    protect(priv);
    write(tokenFile,randomBytes(32).toString('hex')+'\n');
    write(bindingFile,JSON.stringify({version:1,personaId:'default',revision:1,boundAt:Date.now(),chatSessionId:sid,grant:randomUUID()}));
    for(const {file,body} of changes){
      const prior=fs.existsSync(file)?fs.readFileSync(file):null;
      write(file,body);applied.push({file,prior});
      check(digest(file)===hash(body),'写入后校验不一致');
    }
    write(path.join(priv,'release.json'),JSON.stringify({release:manifest.release,backup:backup.name,config:[digest(cfgFile),digest(patchFile)]}));
    verify();
  }catch(e){
    for(const {file,prior} of applied.reverse()){
      if(prior)write(file,prior);
      else fs.renameSync(file,path.join(backup.dir,'incomplete-'+randomUUID()));
    }
    if(fs.existsSync(priv))fs.renameSync(priv,path.join(backup.dir,'incomplete-private'));
    throw e;
  }
}
function verify(){
  for(const r of targets)check(digest(r.file)===r.next,'部署后代码有变化 '+r.name);
  const {sid,cfg}=mapping();
  const binding=json(bindingFile);
  check(binding.chatSessionId===sid&&binding.grant&&text(tokenFile).trim().length===64,'授权文件不匹配');
  check(cfg.plugins.autonomy.mode==='observe'&&text(patchFile).includes(portable(bindingFile)),'配置检查失败');
  console.log('部署校验通过，绑定 …'+sid.slice(-5)+'，仅观察模式。');
}
function rollback(){
  stopped();
  const release=json(path.join(priv,'release.json'));
  check(release.release===manifest.release&&/^dfy-install-\d{17}-[0-9a-f]{8}$/.test(release.backup),'回退记录不匹配');
  check(release.config[0]===digest(cfgFile)&&release.config[1]===digest(patchFile),'部署后修改过配置，请手动合并，拒绝覆盖');
  const dir=path.join(backupRoot,release.backup);
  const inventory=json(path.join(dir,'inventory.json'));
  const restore=[...targets,...configPaths.map(([prefix,name])=>({prefix,name,file:pathFor(prefix,name)}))].map(r=>{
    if(r.next)check(digest(r.file)===r.next,'代码变化，拒绝覆盖 '+r.name);
    if(r.old===null)return {...r,body:null};
    const body=fs.readFileSync(path.join(dir,r.prefix,r.name));
    check(hash(body)===inventory.find(x=>x.prefix===r.prefix&&x.rel===r.name)?.value,'回退副本校验失败');
    return {...r,body};
  });
  const emotion=pathFor('data','state/emotion.json');
  if(fs.existsSync(emotion)){
    const doc=json(emotion);
    check([undefined,1,2,3].includes(doc.version),'未知情绪文件，停止回退');
    if(doc.version===3){
      const {feelings,energy,revision,...compatible}=doc;
      compatible.version=2;
      compatible.history=compatible.history.filter(h=>h.source!=='feeling');
      restore.push({file:emotion,body:JSON.stringify(compatible,null,2)});
    }
  }
  const safety=snapshot('dfy-rollback');
  stopped();
  const applied=[];
  try{
    for(const r of restore){
      const prior=fs.readFileSync(r.file);
      if(r.body===null)fs.renameSync(r.file,path.join(safety.dir,'removed-'+randomUUID()));
      else write(r.file,r.body);
      applied.push({file:r.file,prior});
      check(digest(r.file)===(r.body===null?null:hash(r.body)),'回退校验失败');
    }
    fs.renameSync(priv,path.join(safety.dir,'retired-private'));
  }catch(e){
    for(const {file,prior} of applied.reverse())write(file,prior);
    throw e;
  }
  console.log('程序和配置已回退。未覆盖聊天、日记、手记和其他新增数据。');
}
try{
  if(practice){
    const fixtureSid='session-fixture';
    for(const r of targets)if(r.old!==null){write(r.file,'old fixture');r.old=digest(r.file);}
    write(pathFor('plugin','package.json'),'{"version":"0.13.0"}');
    write(cfgFile,JSON.stringify({ownerQQ:'test',plugins:{emotion:{}},memory:{dir:path.join(roots.data,'memory')},sessionIdMode:'legacy'}));
    write(sessionFile,JSON.stringify({sessions:{'private:test':fixtureSid},sessionPolicies:{'private:test':JSON.stringify(['reserved2','qq-chat-v2',null])}}));
    write(path.join(home,'sessions','ws',fixtureSid,'session.v4.jsonl.zstd'),'fixture');
    write(pathFor('bridge','state/current-role.json'),'{"role":"fixture","mode":"silent"}');
    write(patchFile,'- insert:\n    - id: dfy-memory\n      name: dsh-dfy-memory\n      config:\n        dataRoot: '+roots.data+'\n        enabled: true\n');
    const original=digest(cfgFile);
    install();
    write(pathFor('data','state/emotion.json'),'{"version":3,"history":[],"feelings":[]}');
    rollback();
    check(digest(cfgFile)===original&&json(pathFor('data','state/emotion.json')).version===2,'回退演练失败');
    before();
    console.log('临时部署及回退演练通过');
  }else if(command==='--check'){
    const {sid}=before();
    console.log('文件和配置预检通过，…'+sid.slice(-5)+'。未切换，执行安装时还会检查进程。');
  }else if(command==='--apply')install();
  else if(command==='--rollback')rollback();
  else verify();
}finally{
  if(practice&&temp&&path.dirname(temp)===path.resolve(os.tmpdir())&&path.basename(temp).startsWith('dfy-rehearse-'))
    fs.rmSync(temp,{recursive:true,force:true});
}
