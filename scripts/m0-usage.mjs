import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';

// Explicit read-only source. Never print session IDs, credentials or raw events.
const dir=process.argv[2];
assert(dir,'Pass the Bridge state directory');
const {chatSessionId,boundAt}=JSON.parse(fs.readFileSync(path.join(dir,'dfy-private','binding.json'),'utf8'));
assert(chatSessionId && Number.isFinite(boundAt));
const unique=new Map();
let base=0,rows=0;
for(const line of fs.readFileSync(path.join(dir,'token-usage.jsonl'),'utf8').split(/\r?\n/)){
  if(!line.trim())continue;
  const x=JSON.parse(line);
  if(x.sid!==chatSessionId||x.t<boundAt)continue;
  if(x.k==='base'){base++;continue}
  if(x.k!=='turn'||!Number.isFinite(x.turn)||!Number.isFinite(x.step))continue;
  rows++;
  const key=[x.turn,x.step,x.retry??0].join('-');
  const prev=unique.get(key);
  if(prev && x.seq>=0 && prev.seq>=x.seq)continue;
  unique.set(key,x);
}
const groups=new Map();
let previous;
for(const x of [...unique.values()].sort((a,b)=>a.seq-b.seq)){
  const name=[x.provider,x.model].map(v=>/^[a-z0-9_.-]{1,50}$/i.test(v||'')?v:'unknown').join('/');
  const known=!name.includes('unknown');
  const key=name+(!known||!previous?'/uncertain':name!==previous?'/switch':'/regular');
  previous=known?name:null;
  if(!groups.has(key))groups.set(key,{steps:0,turns:new Set(),hit:0,miss:0,write:0});
  const g=groups.get(key);
  g.turns.add(x.turn);g.steps++;
  for(const k of ['hit','miss','write']){
    const n=x.b['cache'+k[0].toUpperCase()+k.slice(1)]??0;
    assert(Number.isFinite(n)&&n>=0);
    g[k]+=n;
  }
}
for(const g of groups.values()){
  g.turns=g.turns.size;
  g.hitPct=+(100*g.hit/(g.hit+g.miss+g.write)).toFixed(2);
}
console.log(JSON.stringify({base,rows,unique:unique.size,groups:Object.fromEntries(groups)}));
