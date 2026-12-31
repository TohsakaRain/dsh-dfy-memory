import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {DatabaseSync} from 'node:sqlite';
import {createHash,randomUUID} from 'node:crypto';
import http from 'node:http';
import {setImmediate as tick} from 'node:timers/promises';
import {spawnSync} from 'node:child_process';
import {createBinding} from '../lib/session-binding.js';
import {openChatJournal} from '../lib/chat-journal.js';
import {archiveLogDir,exportDaily} from '../lib/daily-archive.js';
import {dayFilePath} from '../lib/day-paths.js';
import {dayOf} from '../lib/chatlog.js';
import {openCutover} from '../scripts/a5-cutover.mjs';
import {mockIssuer} from '../scripts/a5-evidence.mjs';
import {rehearsalSchedule} from '../scripts/a5-schedule.mjs';
import {handleApi} from '../lib/webapi.mjs';

const paired={skip:!process.env.TEST_QQ_BRIDGE,timeout:30000};
for(const k of Object.keys(process.env))if(/^DFY_/i.test(k))delete process.env[k];
const digest=v=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
const key='private:123';

async function fixture(t,limits){
  const issuer=mockIssuer();
  const {openOutbox}=await import(pathToFileURL(path.join(process.env.TEST_QQ_BRIDGE,'src/chat-outbox.js')));
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'dfy-a5-cut-'));
  const file=path.join(dir,'pending.sqlite');
  const binding=createBinding({bindingFile:path.join(dir,'binding.json')});
  binding.change('fixture',0);
  const {grant,revision,chatSessionId:sessionId,boundAt}=binding.read();
  const memory={sessionId,grant,revision},scope=digest([grant,revision,sessionId]);
  const agent={id:sessionId,session:{id:sessionId,seq:0,snapshotEvents:()=>[]}};
  const gaps=[],batches=[],writes=new Map();
  const sinks={};
  let box,cut,clock=boundAt,queueClock=boundAt;
  const hooks={};
  function close(){
    box?.close();cut?.close();
    box=cut=null;
    for(const name of Object.keys(sinks)){sinks[name].close();delete sinks[name];}
  }
  t.after(()=>{close();fs.rmSync(dir,{recursive:true,force:true});});
  function open(){
    for(const name of ['legacy','journal'])
      sinks[name]=openChatJournal({file:path.join(dir,name+'.sqlite'),binding,agent});
    box=openOutbox({file,current:()=>memory,owner:()=>123,now:()=>queueClock,captureOrder:true,
      gap:r=>gaps.push(r),submit:async(m,b,positions)=>{
        batches.push(b.events.length);
        const ack=await cut.submit(m,b,positions);
        await hooks.after?.();
        return ack;
      }});
    const deliver=name=>async batch=>{
      for(const e of batch.events){
        const identity=e.direction+':'+e.id;
        if(!writes.has(identity))writes.set(identity,new Set());
        writes.get(identity).add(name);
      }
      await hooks.deliver?.(name,batch);
      if(name==='journal' && hooks.http)return hooks.http(batch);
      return sinks[name].receive(batch);
    };
    cut=openCutover({dir,binding,now:()=>clock,authority:hooks.authority??issuer.publicKey,limits,
      legacy:deliver('legacy'),journal:deliver('journal')});
    limits=undefined;
  }
  open();
  return {dir,scope,binding,hooks,gaps,writes,batches,memory,
    tick:ms=>clock+=ms,
    retry:(ms=30000)=>queueClock+=ms,
    proof:(ticket,id,offset=0)=>issuer.issue(ticket,id,clock+offset),
    remove:()=>sinks.legacy.removeDay(dayOf(boundAt)),
    receive:batch=>sinks.journal.receive(batch),
    get box(){return box;},get cut(){return cut;},
    rows:name=>sinks[name].day(dayOf(boundAt)),
    incoming:(from,to=from)=>{
      for(let i=from;i<=to;i++)box.incoming(key,memory,{user_id:123,message_id:i,message:'same'});
    },
    send:()=>box.begin(key,memory,'same'),
    restart(){close();open();},
    async drain(){
      for(let i=0;i<20 && box.count();i++)await box.flush();
      assert.equal(box.count(),0);
    }};
}

function verify(f,total,first,last){
  const legacy=f.rows('legacy'),journal=f.rows('journal');
  const all=[...legacy,...journal];
  assert.equal(new Set(all.map(r=>r.id)).size,all.length);
  assert.equal(f.writes.size,all.length);
  assert.ok([...f.writes.values()].every(targets=>targets.size===1));
  assert.equal(all.filter(r=>r.direction==='in').length,total);
  assert.ok(all.every(r=>r.text==='same'));
  const incoming=rows=>new Set(rows.filter(r=>r.direction==='in').map(r=>r.platform));
  const old=incoming(legacy),fresh=incoming(journal);
  for(let i=1;i<=total;i++){
    const platform=digest(['platform',f.scope,'in',String(i)]);
    const expected=i>first && i<=last;
    assert.equal(fresh.has(platform),expected);
    assert.equal(old.has(platform),!expected);
  }
  for(const name of ['pending','legacy','journal']){
    const db=new DatabaseSync(path.join(f.dir,name+'.sqlite'),{readOnly:true});
    try{assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check,'ok');}
    finally{db.close();}
  }
}

test('A5 live ingress while ACK is held, cutover and rollback with pending and already recorded sends',paired,async t=>{
  const f=await fixture(t);
  f.incoming(1,10);
  const oldAcked=f.send();
  await f.drain();
  assert.equal(f.rows('legacy').at(-1).status,'unknown');
  const oldQueued=f.send();
  f.incoming(11,20);
  const hold=Promise.withResolvers(),entered=Promise.withResolvers();
  f.hooks.after=()=>{entered.resolve();return hold.promise;};
  const sending=f.box.flush();
  await entered.promise;
  f.incoming(21,30);
  const crossing=f.send();
  const boundary=f.cut.advance(1);
  f.incoming(31,60);
  const fresh=f.send();
  f.incoming(1,5);
  crossing({message_id:901});
  oldQueued(null,true);
  oldAcked({message_id:902});
  assert.equal(f.cut.advance(1),boundary);
  delete f.hooks.after;
  hold.resolve();
  await sending;
  await f.drain();
  assert.equal(f.rows('journal').filter(r=>r.status==='unknown').length,1);
  f.incoming(61,100);
  const pending=f.send(),failed=f.send();
  const rollback=f.cut.advance(2);
  f.incoming(101,180);
  f.incoming(28,34);
  f.incoming(98,103);
  fresh({message_id:903});
  pending({message_id:904});
  failed(null,true);
  const restored=f.send();
  restored({message_id:905});
  assert.throws(()=>f.cut.advance(1),/Stale/);
  f.restart();
  assert.equal(f.cut.advance(2),rollback);
  await f.drain();
  verify(f,180,30,100);
  assert.deepEqual(f.gaps,[]);
  const sent=name=>f.rows(name).filter(r=>r.status==='sent').map(r=>r.platform).sort();
  const ids=values=>values.map(v=>digest(['platform',f.scope,'out',String(v)])).sort();
  assert.deepEqual(sent('legacy'),ids([901,902,905]));
  assert.deepEqual(sent('journal'),ids([903,904]));
  for(const name of ['legacy','journal']){
    assert.equal(f.rows(name).filter(r=>r.status==='failed').length,1);
    assert.equal(f.rows(name).filter(r=>r.status==='unknown').length,0);
  }
  // Only the legacy-owned partition is allowed into the actual Markdown exporter.
  const events=f.rows('legacy').filter(r=>['received','sent'].includes(r.status));
  const dataRoot=path.join(f.dir,'legacy-export'),date=dayOf(events[0].ts);
  const exportOnce=()=>exportDaily({dataRoot,events,now:events[0].ts+86400000});
  exportOnce();
  const file=dayFilePath(archiveLogDir(dataRoot),date);
  const raw=fs.readFileSync(file,'utf8');
  assert.equal(raw.match(/^\*\*.*\*\* (You|Her)$/gm).length,113);
  exportOnce();
  assert.equal(fs.readFileSync(file,'utf8'),raw);
});

// Exit only this disposable child after commit, without returning a receipt.
async function crash(dir){
  const fs=await import('node:fs'),path=await import('node:path');
  const {createBinding}=await import('./lib/session-binding.js');
  const {openChatJournal}=await import('./lib/chat-journal.js');
  const binding=createBinding({bindingFile:path.join(dir,'binding.json')});
  const db=openChatJournal({binding,file:path.join(dir,'journal.sqlite'),evidenceOnly:true});
  const results=db.receive(JSON.parse(fs.readFileSync(0,'utf8')));
  process.exit(results?.every(x=>x==='inserted')?73:74);
}

test('A5 one batch spans both switches, partial commit, child exit before ACK, lost ACK and restart',paired,async t=>{
  const f=await fixture(t);
  f.incoming(1,12);
  const old=f.send();
  f.cut.advance(1);
  f.incoming(13,30);
  const late=f.send();
  f.cut.advance(2);
  f.incoming(31,42);
  old({message_id:901});
  late({message_id:902});
  f.hooks.deliver=name=>{if(name==='journal')throw Error('offline');};
  await f.box.flush();
  assert.equal(f.rows('legacy').length,25);
  assert.equal(f.rows('journal').length,0);
  assert.equal(f.box.count(),44);
  f.incoming(43,55);
  let child;
  f.hooks.deliver=(name,batch)=>{
    if(name!=='journal')return;
    child=spawnSync(process.execPath,['--input-type=module','-e',
      'await ('+crash.toString()+')(process.argv[1])',f.dir],
      {windowsHide:true,input:JSON.stringify(batch),encoding:'utf8',timeout:10000});
    throw Error('lost process');
  };
  await f.box.flush();
  assert.equal(child.status,73,child.stderr);
  assert.equal(f.box.count(),57);
  assert.equal(f.rows('journal').length,19);
  delete f.hooks.deliver;
  f.incoming(56,150);
  f.incoming(1,42);
  f.restart();
  f.hooks.after=()=>{throw Error('lost ACK');};
  await f.box.flush();
  assert.equal(f.box.count(),194);
  delete f.hooks.after;
  f.restart();
  await f.drain();
  verify(f,150,12,30);
  assert.equal(f.rows('legacy').length,133);
  assert.equal(f.rows('journal').length,19);
  assert.deepEqual(f.gaps,['unavailable','unavailable','unavailable']);
  assert.deepEqual(f.batches.slice(-4),[64,64,64,2]);
});

test('A5 HTTP rollback under load with wrong batch ACK, receipt during retry and continuing ingress',paired,async t=>{
  const f=await fixture(t);
  const {createMemoryLink}=await import(pathToFileURL(path.join(process.env.TEST_QQ_BRIDGE,
    'bridge-plugins/_host/memory-link.mjs')));
  const hub={binding:f.binding,chatQQOwner:'123',chatQQ:f.receive};
  const committed=Promise.withResolvers(),release=Promise.withResolvers();
  let first=true;
  const server=http.createServer((req,res)=>{
    if(first){
      first=false;
      const end=res.end.bind(res);
      res.end=raw=>{
        committed.resolve();
        release.promise.then(()=>end(JSON.stringify({...JSON.parse(raw),batch:randomUUID()})));
        return res;
      };
    }
    return handleApi(req,res,new URL(req.url,'http://127.0.0.1'),{},{},hub);
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(()=>{release.resolve();server.close();});
  const link=createMemoryLink({getBase:()=>'http://127.0.0.1:'+server.address().port,
    current:()=>f.memory,transport:fetch});
  f.hooks.http=async({events})=>{
    const batch=randomUUID();
    const peer=createHash('sha256').update(key).digest('hex');
    const ack=await link.submitChat(f.memory,{batch,peer,events});
    if(ack.batch!==batch)throw Error('wrong sub-batch ACK');
    return ack.results;
  };
  f.incoming(1,5);
  f.cut.advance(1);
  f.incoming(6,12);
  const sent=f.send();
  const waiting=f.box.flush();
  await Promise.race([committed.promise,waiting.then(()=>assert.fail('no HTTP commit'))]);
  assert.equal(f.rows('journal').at(-1).status,'unknown');
  for(let i=13;i<=36;i++){
    f.incoming(i);
    if(i===24)f.cut.advance(2);
    await tick();
  }
  sent({message_id:77});
  release.resolve();
  await waiting;
  assert.equal(f.box.count(),37);
  const retry=f.box.flush();
  for(let i=37;i<=60;i++){
    f.incoming(i);
    await tick();
  }
  await retry;
  await f.drain();
  verify(f,60,5,24);
  assert.deepEqual(f.gaps,['unavailable']);
  const out=f.rows('journal').filter(r=>r.direction==='out');
  assert.equal(out.length,1);
  assert.equal(out[0].status,'sent');
  assert.equal(out[0].platform,digest(['platform',f.scope,'out','77']));
});

test('A5 conflict across targets or grant retirement cannot redirect pending items',paired,async t=>{
  const f=await fixture(t);
  f.send()({message_id:71});
  await f.drain();
  f.cut.advance(1);
  f.send()({message_id:71});
  f.incoming(1,70);
  await f.drain();
  assert.deepEqual(f.gaps,['conflict']);
  assert.equal(f.rows('legacy').length,1);
  assert.equal(f.rows('journal').length,70);
  const [{ticket}]=f.cut.conflicts();
  f.incoming(72);
  f.binding.change('replacement',1);
  await assert.rejects(f.cut.recover(ticket),/Retired/);
  assert.throws(()=>f.cut.advance(2),/Retired/);
  await f.box.flush();
  assert.equal(f.box.count(),1);
  assert.equal(f.rows('legacy'),null);
  assert.equal(f.rows('journal'),null);
});

const day=86400000;
test('A5 scheduled queue maintenance waits for drain, review, restore and retirement grace',
  {...paired,timeout:65000},async t=>{
  const live=process.env.A5_REAL_TIMER==='1';
  if(!live)t.mock.timers.enable({apis:['setInterval']});
  const f=await fixture(t);
  const values={maintenanceMode:'plugin-qq',lifecycleEnabled:true,lifecycleIntervalMs:60000};
  const history=[],errors=[];
  let now=f.tick(0);
  const boot=()=>rehearsalSchedule({dir:f.dir,binding:f.binding,clock:()=>now,cut:f.cut,
    tuning:()=>({values}),retireWhenDue:true,observe:r=>history.push(r),
    trace:(_,r)=>{if(r.result==='error')errors.push(r.route);}});
  const next=(ms=60000)=>{
    now=f.tick(ms);
    t.mock.timers.tick(30000);
  };
  f.incoming(1,5);
  f.send()({message_id:9});
  f.cut.advance(1);
  f.send()({message_id:9});
  await f.drain();
  f.incoming(6);
  const task=boot();
  let stop=task.start();
  t.after(()=>stop());
  if(live){
    await new Promise(resolve=>setTimeout(resolve,32000));
    stop();
    assert.equal(history[0]?.action,'compact');
    assert.equal(f.box.count(),0);
    assert.equal(f.rows('journal').length,1);
    assert.equal(errors.length,0);
    return;
  }
  next();
  assert.equal(history.at(-1).action,'queued');
  await f.drain();
  next();
  assert.equal(history.at(-1).rows,0);
  values.lifecycleEnabled=false;
  next(day);
  assert.equal(history.length,2);
  values.lifecycleEnabled=true;
  next();
  assert.deepEqual(history.at(-1),{expired:1,action:'compact',rows:6});
  assert.equal(f.rows('legacy').length,0);
  stop();
  f.restart();
  f.cut.advance(2);
  stop=boot().start();
  const original=inspect(f,'recovery',db=>db.prepare('SELECT body FROM saved WHERE rowid=2').get().body);
  inspect(f,'recovery',db=>db.exec("UPDATE saved SET body='{}' WHERE rowid=2"));
  next();
  assert.deepEqual(errors,['maintain']);
  assert.equal(f.rows('legacy').length,0);
  inspect(f,'recovery',db=>db.prepare('UPDATE saved SET body=? WHERE rowid=2').run(original));
  next(30000);
  assert.equal(history.length,3);
  next(30000);
  assert.deepEqual(history.at(-1),{expired:0,action:'restore',rows:6,review:1});
  assert.throws(()=>f.cut.seal(),/Outstanding/);
  const [gap]=f.cut.review();
  f.cut.acceptGap(gap.ticket,gap.kind);
  f.cut.seal();
  next(7*day-60000);
  assert.equal(history.at(-1).action,'sealed');
  f.cut.resume();
  next();
  assert.equal(history.at(-1).review,1);
  f.cut.acceptGap(gap.ticket,gap.kind);
  f.cut.seal();
  next(7*day);
  assert.deepEqual(history.at(-1),{expired:0,action:'retired',rows:6});
  const final=JSON.parse(fs.readFileSync(path.join(f.dir,'legacy-final.json')));
  assert.equal(final.rows.length,6);
  assert.equal(final.gaps.length,1);
  assert.equal(f.rows('journal').length,1);
  assert.equal(f.rows('legacy').length,0);
  next();
  assert.deepEqual(errors,['maintain']);
});

// The extended profile drives the real SQLite queue under accelerated time.
// Keep a short version in every paired regression.
test('A5 sustained backlog across daily outages, restarts and both boundaries',
  {...paired,timeout:900000},async t=>{
  const days=process.env.A5_SOAK==='1'?14:1;
  t.mock.timers.enable({apis:['Date'],now:new Date(2026,0,26).getTime()});
  const f=await fixture(t);
  const hours=24*days,perHour=96;
  const first=hours/4,last=hours*3/4;
  let peak=0,failures=0;
  for(let h=0;h<hours;h++){
    if(h===first || h===last){
      assert.ok(f.box.count()>0);
      f.cut.advance(h===first?1:2);
    }
    f.incoming(1+h*perHour,(h+1)*perHour);
    f.incoming(1+h*perHour);
    f.send()({message_id:100000+h});
    peak=Math.max(peak,f.box.count());
    if(h%24<4)f.hooks.deliver=()=>{throw Error('offline');};
    if(h%24===7)f.hooks.after=()=>{throw Error('lost ACK');};
    const before=f.box.count();
    await f.box.flush();
    if(h%24<4 || h%24===7){
      assert.equal(f.box.count(),before);
      failures++;
    }
    delete f.hooks.after;
    delete f.hooks.deliver;
    if(h%24===7)f.restart();
    if(h%12===11){
      while(f.box.count()>128){
        const n=f.box.count();
        await f.box.flush();
        assert.ok(f.box.count()<n);
      }
    }
    assert.ok(f.box.count()>0);
    f.tick(3600000);
    f.retry(3600000);
    t.mock.timers.tick(3600000);
  }
  await f.drain();
  assert.deepEqual(f.gaps,Array(failures).fill('unavailable'));
  const expected={legacy:new Set(),journal:new Set()};
  for(let h=0;h<hours;h++){
    const set=h>=first && h<last?expected.journal:expected.legacy;
    for(let i=1;i<=perHour;i++)set.add(digest(['platform',f.scope,'in',String(h*perHour+i)]));
    set.add(digest(['platform',f.scope,'out',String(100000+h)]));
  }
  for(const name of Object.keys(expected)){
    inspect(f,name,db=>{
      assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check,'ok');
      for(const row of db.prepare('SELECT platform,direction,status FROM qq').iterate()){
        assert.ok(expected[name].delete(row.platform));
        assert.equal(row.status,row.direction==='out'?'sent':'received');
      }
      assert.equal(expected[name].size,0);
    });
  }
  assert.equal(f.writes.size,hours*(perHour+1));
  assert.ok([...f.writes.values()].every(set=>set.size===1));
  assert.deepEqual(f.cut.review(),[]);
  assert.ok(f.cut.usage().used<f.cut.usage().stage);
  console.log('A5 sustained',{days,peak,failures,batches:f.batches.length,unique:f.writes.size});
});

test('A5 corrections require the pinned issuer, exact ticket, fresh time and unchanged payload',paired,async t=>{
  const f=await fixture(t);
  for(let i=0;i<3;i++)f.send()({message_id:81});
  await f.drain();
  const [{ticket},{ticket:other}]=f.cut.conflicts();
  const outsider=mockIssuer();
  const stamp=f.tick(300000);
  const proof=f.proof(ticket,82);
  for(const bad of [undefined,outsider.issue(ticket,82,stamp),f.proof(other,82),
    {...proof,platform:'83'},f.proof(ticket,82,1),f.proof(ticket,82,-300000),f.proof(ticket,0)])
    await assert.rejects(f.cut.recover(ticket,bad),/Invalid evidence/);
  assert.equal(f.rows('legacy').length,1);
  assert.equal(await f.cut.recover(ticket,proof),'inserted');
  await assert.rejects(f.cut.recover(other,proof),/Invalid evidence/);
  f.hooks.authority=outsider.publicKey;
  assert.throws(()=>f.restart(),/Changed receipt authority/);
});

test('A5 unresolved unknown needs an explicit decision, resume reopens review, late receipt wins',paired,async t=>{
  const f=await fixture(t);
  const finish=f.send();
  await f.drain();
  f.cut.advance(1);
  f.cut.advance(2);
  const [{ticket,kind}]=f.cut.review();
  assert.equal(kind,'unknown');
  assert.throws(()=>f.cut.acceptGap(ticket,kind),/reviewable/);
  f.tick(day);
  assert.throws(()=>f.cut.acceptGap(ticket,'expired'),/reviewable/);
  f.cut.acceptGap(ticket,kind);
  f.cut.seal();
  assert.equal(f.rows('legacy')[0].status,'unknown');
  f.cut.resume();
  assert.throws(()=>f.cut.seal(),/Outstanding/);
  f.cut.acceptGap(ticket,kind);
  finish({message_id:10});
  await f.drain();
  assert.deepEqual(f.rows('legacy').map(r=>r.status),['sent']);
  f.cut.seal();
  f.tick(7*day);
  f.cut.retire();
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(f.dir,'legacy-final.json'))).gaps,[]);
});

test('A5 old-side quota defers a full batch without starving later events or redirecting on rollback',paired,async t=>{
  const f=await fixture(t,{stage:520});
  f.incoming(1);
  await f.drain();
  f.incoming(2,65);
  f.cut.advance(1);
  f.incoming(66);
  await f.box.flush();
  assert.equal(f.box.count(),65);
  await f.box.flush();
  assert.equal(f.rows('journal').length,1);
  assert.equal(f.box.count(),64);
  f.restart();
  assert.equal(f.cut.usage().stage,520);
  f.cut.advance(2);
  assert.throws(()=>f.cut.resize({stage:1}),/below/);
  assert.throws(()=>f.cut.resize({stage:2**30}),/Invalid/);
  f.cut.resize({stage:65536});
  f.retry();
  await f.drain();
  assert.equal(f.rows('legacy').length,65);
  assert.deepEqual(f.gaps,['capacity']);
  for(const targets of f.writes.values())assert.equal(targets.size,1);
});

test('A5 conflict count and byte pressure preserve queued payloads across loss, expiry and retirement',paired,async t=>{
  const f=await fixture(t,{count:1,issues:1});
  f.send()({message_id:9});
  f.cut.advance(1);
  f.send()({message_id:9});
  f.send()({message_id:9});
  f.incoming(1,3);
  await f.box.flush();
  assert.equal(f.box.count(),2);
  assert.equal(f.cut.usage().n,0);
  assert.equal(f.rows('journal').length,3);
  f.cut.resize({issues:4096});
  f.retry();
  f.hooks.after=()=>{throw Error('lost ACK');};
  await f.box.flush();
  delete f.hooks.after;
  f.restart();
  await f.box.flush();
  assert.equal(f.box.count(),1);
  assert.equal(f.cut.usage().n,1);
  f.cut.advance(2);
  const [{ticket}]=f.cut.conflicts();
  await f.cut.recover(ticket,f.proof(ticket,10));
  assert.equal(f.cut.usage().bytes,0);
  f.retry(day);
  f.tick(day+30000);
  await f.drain();
  f.restart();
  const [gap]=f.cut.review();
  assert.equal(gap.kind,'queue-expired');
  assert.throws(()=>f.cut.seal(),/Outstanding/);
  f.cut.acceptGap(gap.ticket,gap.kind);
  f.cut.seal();
  f.tick(7*day);
  f.cut.retire();
  const {gaps}=JSON.parse(fs.readFileSync(path.join(f.dir,'legacy-final.json')));
  assert.equal(gaps.length,1);
  assert.equal(gaps[0].kind,'queue-expired');
  assert.equal(f.rows('journal').length,4);
});

test('A5 real destination conflict cannot replace prior text or block the next delivery',paired,async t=>{
  const f=await fixture(t);
  f.cut.advance(1);
  f.incoming(1);
  await f.drain();
  f.box.incoming(key,f.memory,{user_id:123,message_id:1,message:'changed'});
  f.incoming(2);
  await f.drain();
  const [{ticket}]=f.cut.conflicts();
  assert.equal(await f.cut.recover(ticket),'conflict');
  assert.deepEqual(f.rows('journal').map(r=>r.text),['same','same']);
  f.cut.advance(2);
  f.incoming(3);
  await f.drain();
  assert.equal(f.rows('legacy').length,1);
  assert.throws(()=>f.cut.seal(),/Outstanding/);
  f.tick(day);
  assert.equal(f.cut.expire(),1);
  assert.throws(()=>f.cut.seal(),/Outstanding/);
  f.cut.acceptGap(ticket,'expired');
  f.cut.seal();
});

function inspect(f,name,fn){
  const db=new DatabaseSync(path.join(f.dir,name+'.sqlite'));
  try{return fn(db);}finally{db.close();}
}

test('A5 lost ACK during isolation and repair across rollback never changes owner or resends',paired,async t=>{
  const f=await fixture(t);
  f.send()({message_id:11});
  f.cut.advance(1);
  const finish=f.send();
  await f.drain();
  finish({message_id:11});
  f.incoming(3);
  f.hooks.after=()=>{throw Error('lost');};
  await f.box.flush();
  assert.equal(f.box.count(),2);
  delete f.hooks.after;
  f.restart();
  f.cut.advance(2);
  await f.drain();
  const list=f.cut.conflicts();
  assert.equal(list.length,1);
  assert.deepEqual(Object.keys(list[0]),['ticket','phase','reason','created','state']);
  const [{ticket,phase}]=list;
  assert.equal(phase,1);
  assert.throws(()=>f.cut.seal(),/Outstanding/);
  await assert.rejects(f.cut.recover(ticket,()=>({attempt:'wrong',message_id:12})),/evidence/);
  const proof=message_id=>f.proof(ticket,message_id);
  await assert.rejects(f.cut.recover(ticket,proof(11)),/conflicting/);
  f.hooks.http=batch=>{f.receive(batch);throw Error('lost recovery ACK');};
  await assert.rejects(f.cut.recover(ticket,proof(12)),/lost/);
  delete f.hooks.http;
  f.restart();
  await assert.rejects(f.cut.recover(ticket,proof(13)),/replace/);
  f.tick(300001);
  const signature=inspect(f,'pending',db=>db.prepare('SELECT signature FROM credentials').get().signature);
  inspect(f,'pending',db=>db.exec("UPDATE credentials SET signature='bad'"));
  await assert.rejects(f.cut.recover(ticket),/evidence/);
  inspect(f,'pending',db=>db.prepare('UPDATE credentials SET signature=?').run(signature));
  assert.equal(await f.cut.recover(ticket),'duplicate');
  assert.equal(inspect(f,'pending',db=>db.prepare('SELECT count(*) n FROM credentials').get().n),0);
  await assert.rejects(f.cut.recover(ticket),/Inactive/);
  assert.equal(f.cut.conflicts()[0].state,'resolved');
  assert.equal(inspect(f,'recovery',db=>db.prepare('SELECT body FROM issues').get().body),null);
  assert.equal(f.rows('legacy').length,1);
  assert.equal(f.rows('journal').length,2);
  assert.equal(f.rows('journal').find(r=>r.status==='sent').platform,digest(['platform',f.scope,'out','12']));
  for(const targets of f.writes.values())assert.equal(targets.size,1);
});

test('A5 malformed ACK retries batch, individual rejections are durable and expire without success',paired,async t=>{
  const f=await fixture(t);
  f.cut.advance(1);
  f.incoming(1,4);
  f.hooks.http=()=>['conflict'];
  await f.box.flush();
  assert.equal(f.box.count(),4);
  assert.equal(f.cut.conflicts().length,0);
  f.hooks.http=({grant,events})=>['conflict','invalid','missing',...f.receive({grant,events:events.slice(3)})];
  await f.drain();
  assert.deepEqual(f.gaps,['unavailable','conflict','invalid','missing']);
  delete f.hooks.http;
  const [first,second]=f.cut.conflicts();
  assert.equal(await f.cut.recover(first.ticket),'inserted');
  f.tick(day);
  f.restart();
  assert.deepEqual(f.cut.conflicts().map(r=>r.state),['resolved','expired','expired']);
  await assert.rejects(f.cut.recover(second.ticket),/Inactive/);
  assert.equal(f.rows('journal').length,2);
  assert.equal(inspect(f,'recovery',db=>db.prepare('SELECT count(body) n FROM issues').get().n),0);
});

test('A5 reversible compaction preserves unresolved attempts, dedup, new rows and sealed retention',paired,async t=>{
  const f=await fixture(t);
  f.incoming(1,2);
  const finish=f.send();
  f.send()({message_id:42});
  f.cut.advance(1);
  assert.throws(()=>f.cut.compactLegacy(),/Drain/);
  await f.drain();
  const before=f.rows('legacy');
  const bytes=f.cut.usage().used;
  assert.equal(f.cut.compactLegacy(),0);
  f.tick(day+60000);
  assert.equal(f.cut.compactLegacy(),3);
  const {used,held}=f.cut.usage();
  assert.equal(used+held,bytes);
  assert.ok(held>0);
  assert.throws(()=>f.cut.resize({stage:used}),/below/);
  assert.equal(f.rows('legacy')[0].status,'unknown');
  f.incoming(1,3);
  await f.drain();
  assert.equal(f.rows('journal').length,1);
  assert.equal(f.rows('legacy').length,1);
  f.cut.advance(2);
  f.incoming(4);
  await f.drain();
  assert.throws(()=>f.cut.seal(),/Outstanding/);
  assert.equal(f.cut.restoreLegacy(),3);
  assert.equal(f.cut.usage().held,0);
  assert.equal(f.cut.restoreLegacy(),0);
  const after=f.rows('legacy');
  assert.equal(after.length,5);
  assert.deepEqual(after.slice(0,4),before);
  assert.throws(()=>f.cut.seal(),/Outstanding/);
  finish({message_id:43});
  await f.drain();
  f.cut.seal();
  f.restart();
  f.incoming(5);
  assert.equal(f.box.count(),0);
  assert.equal(f.gaps.at(-1),'storage');
  f.cut.resume();
  f.incoming(3,5);
  await f.drain();
  assert.equal(f.rows('journal').length,1);
  const archive=f.rows('legacy');
  assert.equal(archive.length,6);
  f.cut.seal();
  assert.throws(()=>f.cut.retire(),/Retention/);
  f.tick(7*day);
  const file=path.join(f.dir,'legacy-final.json');
  fs.writeFileSync(file,'partial');
  assert.throws(()=>f.cut.retire(),/Unverified/);
  assert.deepEqual(f.rows('legacy'),archive);
  fs.unlinkSync(file);
  assert.equal(f.cut.retire(),6);
  assert.equal(f.rows('legacy').length,0);
  assert.deepEqual(JSON.parse(fs.readFileSync(file)).rows.map(r=>r.id),archive.map(r=>r.id));
  inspect(f,'pending',db=>{
    for(const table of ['cuts','owners','receipts','settled'])
      assert.equal(db.prepare('SELECT count(*) n FROM '+table).get().n,0);
  });
  assert.throws(()=>f.restart(),/Retired/);
});

test('A5 damaged backup rolls back entire restore and day deletion prevents resurrection',paired,async t=>{
  const f=await fixture(t);
  f.incoming(1,2);
  await f.drain();
  f.cut.advance(1);
  f.tick(day+60000);
  f.cut.compactLegacy();
  f.restart();
  f.cut.advance(2);
  const original=inspect(f,'recovery',db=>db.prepare('SELECT body FROM saved WHERE rowid=2').get().body);
  inspect(f,'recovery',db=>db.exec("UPDATE saved SET body='{}' WHERE rowid=2"));
  assert.throws(()=>f.cut.restoreLegacy(),/Damaged/);
  assert.equal(f.rows('legacy').length,0);
  inspect(f,'recovery',db=>db.prepare('UPDATE saved SET body=? WHERE rowid=2').run(original));
  f.remove();
  assert.equal(f.cut.restoreLegacy(),0);
  f.incoming(1,2);
  await f.drain();
  assert.equal(f.rows('legacy').length,0);
});
