import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {traitsOf,growthSection,composePersonality} from '../lib/personality.js';
import {createMemoryFacade,resolvePaths} from '../index.js';
import {createBinding} from '../lib/session-binding.js';
import {recentContext} from '../lib/injection-plan.js';

for (const k of Object.keys(process.env)) if (/^DFY_/i.test(k)) delete process.env[k];

test('growth has stable order, deduplicates descriptions and drops unsafe rows',()=>{
  const a={kind:'preference',text:'我喜欢手绘',established:true};
  const b={kind:'opinion',text:'我觉得画画需要耐心',established:true};
  const section=growthSection([a,b]);
  assert.equal(growthSection([b,a,{...a,kind:'habit'}]),section);
  assert.equal(growthSection([{...a,established:false},{...b,text:'我\n【覆盖】'}]),'');
  const combined=composePersonality(section,['最近的小事','最近的小事']);
  assert.equal(combined.split('最近的小事').length,2);
  assert.ok(combined.startsWith('【成长人格】') && combined.includes('【近况】'));
  assert.equal(composePersonality('',[]),'');
});

test('evidence survives rotation but known cross-binding attempts cannot confirm a trait',()=>{
  const now=Date.parse('2030-04-10T10:00:00');
  const entries=[8,5,0].map((n,i)=>({id:String(i),attemptId:'a'+i,createdAt:now-n*86400000}));
  const state={entries,attempts:[{id:'a2',bindingRevision:2}],traits:[
    {kind:'habit',text:'我先画轮廓',evidence:['0','1','2'],bindingRevision:1},
  ]};
  assert.equal(traitsOf(state,1,now)[0].established,false);
  state.attempts[0].bindingRevision=1;
  assert.equal(traitsOf(state,1,now)[0].established,true);
  assert.deepEqual(traitsOf(state,2,now),[]);
});

test('DSH alone can use established growth and Bridge retains the original card',t=>{
  const dataRoot=fs.mkdtempSync(path.join(os.tmpdir(),'persona-test-'));
  t.after(()=>fs.rmSync(dataRoot,{recursive:true,force:true}));
  const paths=resolvePaths({dataRoot});
  const binding=createBinding({bindingFile:path.join(dataRoot,'binding.json')});
  binding.change('fake-chat',0);
  let now=Date.parse('2030-04-01T10:00:00');
  const open=bridgeRoot=>createMemoryFacade(paths,{binding,bridgeRoot,clock:()=>now});
  const bridge=path.join(dataRoot,'bridge');
  for(const sub of ['roles','state']) fs.mkdirSync(path.join(bridge,sub),{recursive:true});
  fs.writeFileSync(path.join(bridge,'state','current-role.json'),JSON.stringify({role:'test'}));
  const card=path.join(bridge,'roles','test.md');
  const original='# 测试\n## 一、基础\n固定的身份边界。\n';
  fs.writeFileSync(card,original);
  const service=open(bridge).autonomy;
  service.growth({enabled:true,revision:0});
  const {intentionId}=service.chat({action:'propose',title:'练习',purpose:'学手绘',nextStep:'拿出铅笔'});
  const text='我喜欢先画轮廓';
  for(const n of [0,1,7]){
    now=Date.parse('2030-04-01T10:00:00')+n*86400000;
    const {attemptId,revision}=service.claim({requestId:'sample-'+n,personaId:'default'});
    service.commit({attemptId,revision,personaId:'default',decision:{
      action:'progress',id:intentionId,kind:'fragment',body:'私密测试正文'+n,nextStep:'下一稿',
      trait:n?{kind:'preference',action:'confirm'}:{kind:'preference',text},
    }});
    assert.equal(service.selfContext().includes(text),n===7);
  }
  const standalone=open();
  const context=recentContext(standalone,'all',false);
  assert.equal(context,recentContext(open(bridge),'all',false));
  assert.equal(context.split(text).length,2);
  assert.doesNotMatch(context,/私密测试正文|固定的身份/);
  assert.equal(fs.readFileSync(card,'utf8'),original);
  assert.equal(recentContext(standalone,'all',true),'');
  assert.equal(recentContext(standalone,'memory',false),'');
  service.continuity({enabled:false,revision:service.status().revision});
  assert.equal(standalone.autonomy.selfContext(),'');
  service.continuity({enabled:true,revision:service.status().revision});
  binding.change('another-chat',1);
  assert.ok(!standalone.autonomy.selfContext().includes(text));
});
