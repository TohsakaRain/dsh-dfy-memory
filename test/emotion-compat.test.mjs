import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {loadEmotion} from '../lib/emotion.js';

test('offline export keeps originals, requires backup and refuses overwrite',t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'dfy-convert-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const src=path.join(dir,'old.json'), out=path.join(dir,'new.json'), back=path.join(dir,'back.json');
  const script=fileURLToPath(new URL('../scripts/migrate-emotion.mjs',import.meta.url));
  const run=(source,...args)=>spawnSync(process.execPath,[script,'--source',source,...args],{encoding:'utf8'}).status;
  for(const invalid of ['{','{}','{"version":99,"mood":null}']){
    fs.writeFileSync(src,invalid);
    assert.notEqual(run(src),0);
  }
  const original=JSON.stringify({version:1,mood:{state:'平静',startedAt:1000},affinity:{admin:{score:7}}});
  fs.writeFileSync(src,original);
  assert.equal(run(src),0);
  assert.deepEqual(fs.readdirSync(dir),['old.json']);
  assert.notEqual(run(src,'--apply','--out',out),0);
  const backup=path.join(dir,'backups');
  const opts=['--apply','--backup-dir',backup,'--out'];
  assert.equal(run(src,...opts,out),0);
  assert.equal(fs.readFileSync(path.join(backup,fs.readdirSync(backup)[0]),'utf8'),original);
  assert.equal(loadEmotion(out).version,3);
  assert.notEqual(run(src,...opts,out),0);
  assert.equal(run(out,'--export-v2',...opts,back),0);
  assert.equal(loadEmotion(back).version,2);
  assert.equal(loadEmotion(back).mood.tone,'平静');
  assert.equal(loadEmotion(back).affinity.admin.score,7);
  assert.equal(fs.readFileSync(src,'utf8'),original);
});
