import { randomUUID } from 'node:crypto';

// 显示名称、默认半衰期（小时）、表达参考
export const TYPES = Object.freeze({
  joy:['开心',6,'语气轻快，愿意展开'],
  excitement:['兴奋',2,'节奏快，容易从一件事联想到另一件'],
  satisfaction:['满足',12,'放松地说，话题可以自然收住'],
  curiosity:['好奇',8,'想弄明白具体细节'],
  anticipation:['期待',8,'惦记着接下来会发生什么'],
  surprise:['惊讶',0.25,'先回应出乎意料的地方'],
  relief:['放松',6,'语气舒缓，少些紧张'],
  gratitude:['感激',12,'记得具体帮到自己的细节'],
  embarrassment:['窘迫',0.5,'有些话想说得含蓄一点'],
  frustration:['挫败',4,'可以坦白卡在哪里，先做一小步'],
  anger:['生气',3,'直接表达边界，少开玩笑'],
  sadness:['难过',12,'语气轻一些，不急着延伸话题'],
  anxiety:['焦虑',6,'留意不确定之处，避免反复确认'],
  disappointment:['失落',10,'表达收敛一些'],
});
const unit=n=>Number.isFinite(n)&&n>=0&&n<=1;
const decay=(now,since,hours)=>2**(-Math.max(0,now-since)/3600000/hours);
const round=n=>Math.round(n*1000)/1000;

export function recordFeelings(doc,{feelings=[],energy,cause='',now,entryId,memoryIds=[]}) {
  if (!Array.isArray(feelings)||feelings.length>3||new Set(feelings.map(f=>f?.type)).size!==feelings.length
    || feelings.some(f=>!Object.hasOwn(TYPES,f?.type)||!unit(f.weight))
    || (energy!==undefined&&!unit(energy))
    || !Array.isArray(memoryIds)||memoryIds.length>3||memoryIds.some(x=>typeof x!=='string'||x.length>80))
    throw Error('感受类型不可重复，一次最多三种，强度和精力需在 0 到 1 之间');
  const eventId=randomUUID();
  doc.version=3;
  if(energy!==undefined) doc.energy={value:energy,since:now};
  const rows=feelings.map(({type,weight})=>({
    eventId,type,weight,since:now,halfLifeHours:TYPES[type][1],cause:String(cause).slice(0,120),
    entryId,memoryIds,resolvedAt:null,
  }));
  doc.feelings=[...(doc.feelings??[]),...rows].slice(-1200);
  return eventId;
}

export function feelingSnapshot(doc,now=Date.now()){
  const strongest=new Map();
  for(const f of doc.feelings??[]){
    if(!TYPES[f.type]||f.resolvedAt!=null) continue;
    const weight=f.weight*decay(now,f.since,f.halfLifeHours);
    if(weight<0.1 || weight<(strongest.get(f.type)?.weight??0)) continue;
    strongest.set(f.type,{...f,name:TYPES[f.type][0],weight});
  }
  const feelings=[...strongest.values()].sort((a,b)=>b.weight-a.weight||b.since-a.since||a.eventId.localeCompare(b.eventId))
    .slice(0,3).map(f=>({...f,weight:round(f.weight)}));
  const energy=doc.energy?round(0.6+(doc.energy.value-0.6)*decay(now,doc.energy.since,6)):0.6;
  const hints=feelings.slice(0,2).map(f=>f.name+'，'+TYPES[f.type][2]);
  if(energy<0.35) hints.push('精力偏低，可以只做一小步');
  return {version:1,asOf:now,revision:doc.revision??0,feelings,energy,maxBody:energy<0.35?400:1200,
    hint:hints.length?'【此刻感受】'+hints.join('。')+'。按当下话题自然表达。':''};
}
