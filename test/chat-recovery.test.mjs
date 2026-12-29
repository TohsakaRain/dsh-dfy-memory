import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {createRequire} from 'node:module';
import {createBinding} from '../lib/session-binding.js';
import {openChatJournal} from '../lib/chat-journal.js';

// Runs only in a disposable child. Restrict the fault to its own SQLite connection.
async function run(dir,mode){
  const {createRequire}=await import('node:module');
  const sqlite=createRequire(import.meta.url)('node:sqlite');
  const {createBinding}=await import('./lib/session-binding.js');
  const {openChatJournal}=await import('./lib/chat-journal.js');
  let connection;
  sqlite.DatabaseSync=class extends sqlite.DatabaseSync {
    constructor(...args){super(...args);connection=this;}
  };
  const binding=createBinding({bindingFile:dir+'/binding.json'});
  const {boundAt:time,revision,grant}=binding.read();
  const events=[];
  const emit=(type,data)=>events.push({seq:events.length,time,type,data,surfaceOp:'append'});
  emit('turn/start',{turn:1});
  emit('step/start',{turn:1,step:1});
  emit('user/message',{id:'fixture',source:{kind:'user',rpcId:'first'},
    content:[{type:'text',text:'x'.repeat(1024*1024)}]});
  emit('step/end',{turn:1,step:1});
  emit('turn/end',{turn:1,reason:{kind:'completed'}});
  const session={id:'chat',seq:events.length,snapshotEvents:(from,to)=>events.slice(from,to)};
  const journal=openChatJournal({file:dir+'/chat.sqlite',binding,agent:{id:'chat',session}});
  if(mode==='recover'){
    const result=journal.flush();
    if(result.inserted!==1 || result.pos!==events.length || journal.flush().inserted!==0)throw Error('bad recovery');
    journal.close();
    return;
  }
  journal.register({sessionId:'chat',revision,grant,requestId:'first',origin:'dsh-direct'});
  if(mode==='exit'){
    connection.exec('PRAGMA cache_size=8');
    connection.function('stop_fixture',()=>process.exit(73));
    connection.exec('CREATE TEMP TRIGGER stop_now BEFORE UPDATE ON progress BEGIN SELECT stop_fixture(); END');
    journal.flush();
  }else{
    const {page_count}=connection.prepare('PRAGMA page_count').get();
    connection.exec('PRAGMA max_page_count='+page_count);
    try{journal.flush();}catch(error){
      if(error.errcode!==13)throw error;
      journal.close();
      return;
    }
  }
  throw Error('fault did not fire');
}

// Simulate an interrupted sector write to a page already protected by a
// durable rollback journal. Only touch the throwaway child's test database.
function tearPage(dir){
  const file=path.join(dir,'chat.sqlite');
  const journal=fs.readFileSync(file+'-journal');
  assert.equal(journal.subarray(0,8).toString('hex'),'d9d505f920a163d7');
  const records=journal.readUInt32BE(8);
  const pages=journal.readUInt32BE(16);
  const sector=journal.readUInt32BE(20);
  const size=journal.readUInt32BE(24);
  assert.ok(records>0 && sector>=512 && size>=512 && size<=65536);
  const page=journal.readUInt32BE(sector);
  assert.ok(page>1 && page<=pages);
  const at=(page-1)*size;
  const db=fs.openSync(file,'r+');
  try {
    assert.ok(at+size<=fs.fstatSync(db).size);
    fs.writeSync(db,Buffer.alloc(512,0xa5),0,512,at);
    fs.fsyncSync(db);
  }finally{fs.closeSync(db);}
}

for(const mode of ['exit','torn-page','full']){
  test('A2 recovers after '+mode+' inside the journal transaction',t=>{
    const dir=fs.mkdtempSync(path.join(os.tmpdir(),'dfy-recovery-'));
    t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
    createBinding({bindingFile:path.join(dir,'binding.json')}).change('chat',0);
    function child(action,status){
      const result=spawnSync(process.execPath,['--input-type=module','-e',
        'await ('+run.toString()+')(...process.argv.slice(1))',dir,action],
        {encoding:'utf8',windowsHide:true,timeout:15000});
      assert.equal(result.status,status,result.stderr);
    }
    if(mode==='full')child('full',0);
    else child('exit',73);
    if(mode==='torn-page')tearPage(dir);
    const {DatabaseSync}=createRequire(import.meta.url)('node:sqlite');
    const db=new DatabaseSync(path.join(dir,'chat.sqlite'));
    try{
      assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check,'ok');
      assert.equal(db.prepare('SELECT pos FROM progress').get().pos,0);
      assert.equal(db.prepare('SELECT count(*) n FROM messages').get().n,0);
      assert.equal(db.prepare('SELECT origin FROM requests').get().origin,'dsh-direct');
    }finally{db.close();}
    child('recover',0);
  });
}

test('A2 refuses a linked database without modifying the target',t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'dfy-links-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const binding=createBinding({bindingFile:path.join(dir,'binding.json')});
  binding.change('chat',0);
  const target=path.join(dir,'target');
  const file=path.join(dir,'chat.sqlite');
  fs.writeFileSync(target,'');
  try{fs.linkSync(target,file);}
  catch(error){
    if(!['EPERM','ENOTSUP','EACCES'].includes(error.code))throw error;
    t.diagnostic('Hard links unavailable, simulating a second link via file metadata');
    fs.writeFileSync(file,'');
    const stat=fs.lstatSync;
    t.mock.method(fs,'lstatSync',(name,...args)=>{
      const result=stat(name,...args);
      if(name===file)result.nlink=2;
      return result;
    });
  }
  assert.throws(()=>openChatJournal({binding,file,evidenceOnly:true}),/Unsafe/);
  assert.equal(fs.statSync(target).size,0);
  assert.equal(fs.statSync(file).size,0);
});
