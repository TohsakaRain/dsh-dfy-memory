import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {createBinding} from '../lib/session-binding.js';
import {openChatJournal} from '../lib/chat-journal.js';
import {dayOf} from '../lib/chatlog.js';

function fixture(t){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'dfy-offline-'));
  const at=root=>({binding:createBinding({bindingFile:path.join(root,'binding.json')}),
    file:path.join(root,'chat.sqlite')});
  const source=at(dir);
  source.binding.change('chat',0);
  const {boundAt,grant,revision}=source.binding.read();
  const date=dayOf(boundAt);
  const proof=requestId=>({origin:'dsh-direct',requestId,sessionId:'chat',grant,revision});
  const events=[];
  const session={id:'chat',get seq(){return events.length;},snapshotEvents:(a,b)=>events.slice(a,b)};
  const agent={id:'chat',session};
  let db;
  function open(store=source){
    db?.close();
    db=openChatJournal({...store,agent});
    return db;
  }
  function copy(from,name){
    db?.close();
    db=null;
    const dest=path.join(dir,name);
    fs.mkdirSync(dest,{mode:0o700});
    const to=at(dest);
    assert.ok(!fs.existsSync(from.file+'-journal'));
    fs.copyFileSync(from.file,to.file,fs.constants.COPYFILE_EXCL);
    fs.copyFileSync(path.join(path.dirname(from.file),'binding.json'),path.join(dest,'binding.json'),fs.constants.COPYFILE_EXCL);
    const check=new DatabaseSync(to.file,{readOnly:true});
    try{assert.equal(check.prepare('PRAGMA integrity_check').get().integrity_check,'ok');}
    finally{check.close();}
    return to;
  }
  let turn=0;
  function emit(type,data){events.push({type,data,time:boundAt,seq:events.length,surfaceOp:'append'});}
  function ask(id,text){
    emit('turn/start',{turn:++turn});
    emit('step/start',{turn,step:1});
    emit('user/message',{id,source:{kind:'user',rpcId:id},content:[{type:'text',text}]});
  }
  function end(){
    emit('assistant/message',{turn,step:1,message:{id:'reply'+turn,source:{kind:'model'},content:[{type:'text',text:'reply'}]}});
    emit('step/end',{turn,step:1});
    emit('turn/end',{turn,reason:{kind:'completed'}});
  }
  t.after(()=>{db?.close();fs.rmSync(dir,{recursive:true,force:true});});
  return {date,open,source,copy,proof,ask,end};
}

test('A2 offline restore preserves deletion, delayed evidence, open turns and binding isolation',t=>{
  const {date,open,source,copy,proof,ask,end}=fixture(t);
  let db=open();
  db.register(proof('removed'));
  ask('removed','old');end();
  ask('delayed','old unknown');end();
  db.flush();
  assert.equal(db.removeDay(date),2);
  db.register(proof('current'));
  ask('current','kept');
  assert.equal(db.flush().inserted,1);
  const backup=copy(source,'backup');
  const restored=copy(backup,'restore');
  end();
  db=open(restored);
  assert.ok(db.register(proof('delayed')));
  assert.equal(db.flush().inserted,1);
  assert.equal(db.flush().inserted,0);
  assert.deepEqual(db.day(date).map(r=>r.text),['kept','reply']);
  restored.binding.change('other',1);
  assert.equal(db.day(date),null);
  assert.equal(open(restored),null);
  restored.binding.change('chat',2);
  db=open(restored);
  assert.equal(db.register(proof('current')),false);
  assert.deepEqual(db.day(date),[]);
  assert.deepEqual(open(source).day(date).map(r=>r.text),['kept']);
});

test('A2 round-trips a single 16 MiB UTF-8 message without splitting or duplication',t=>{
  const {date,open,proof,ask,end}=fixture(t);
  const text='🌊'.repeat(4*1024*1024);
  const db=open();
  db.register(proof('big'));
  ask('big',text);end();
  const start=performance.now();
  assert.equal(db.flush().inserted,2);
  t.diagnostic('16 MiB flush ms: '+Math.round(performance.now()-start));
  const reopened=open();
  assert.equal(reopened.flush().inserted,0);
  const rows=reopened.day(date);
  assert.equal(rows.length,2);
  assert.ok(rows[0].text===text);
});
