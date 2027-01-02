import test from 'node:test';
import assert from 'node:assert/strict';
import {contextWarning} from '../lib/context-warning.js';
import {TUNING_DEFAULTS,validatePatch} from '../lib/tuning.js';

function fixture() {
  const events=[];
  const route={provider:'fixture',model:'offline'};
  const state={used:550,percent:55,allowed:true,window:1000};
  const session={
    surface:{nodes:[],replaceGeneration:0},
    requestContext:()=>({...route,contextWindow:state.window}),
    requestHeader:()=>({config:route}),
    eventAt:seq=>events[seq],
  };
  const agent={session};
  const options={agent,allow:a=>state.allowed && a===agent,
    tuning:()=>({values:{contextWarningPercent:state.percent}}),
    meter:()=>({measure:()=>({totalTokens:state.used})})};
  let hook=contextWarning(options);
  const input={role:'user',source:{kind:'user'},content:[{type:'text',text:'fixture'}]};
  const step=async (payload={},messages=[input],kind='enter')=>{
    const original={kind,messages};
    const result=await hook({agent,step:1,...payload},async()=>original);
    if(result===original)return;
    assert.deepEqual(result.messages.slice(1),messages);
    assert.deepEqual(result.messages[0].source,{kind:'dfy-memory',form:'context-warning'});
    return result.messages[0];
  };
  function append(data,type='user/message'){
    session.surface.nodes.push(events.length);
    events.push({type,data});
  }
  return {state,agent,session,step,append,reload:()=>{hook=contextWarning(options)}};
}

test('warning tuning defaults, bounds and live updates use exact ratios',async()=>{
  assert.equal(TUNING_DEFAULTS.contextWarningPercent,55);
  for(const value of [-1,100,55.5])assert.throws(()=>validatePatch({contextWarningPercent:value}));
  const {state,step}=fixture();
  state.used=549;
  assert.equal(await step(),undefined);
  state.used=550;
  assert.match((await step()).content[0].text,/记忆、情绪和日记/);
  state.percent=60;
  assert.equal(await step(),undefined);
  state.percent=validatePatch({contextWarningPercent:0}).contextWarningPercent;
  assert.equal(await step(),undefined);
});

test('only admitted reminders count across reload, pressure fluctuations and retained tails',async()=>{
  const {step,state,session,append,reload}=fixture();
  const dropped=await step();
  const accepted=await step();
  assert.notEqual(accepted.id,dropped.id);
  append(accepted);
  assert.equal(await step(),undefined);
  state.used=200;
  await step();
  state.used=560;
  reload();
  assert.equal(await step(),undefined);
  session.surface.replaceGeneration++;
  assert.equal(await step(),undefined);
  append({source:{kind:'compact-checkpoint'}});
  session.surface.nodes.reverse();
  session.surface.replaceGeneration++;
  const again=await step();
  assert.ok(again);
  append(again);
  assert.equal(await step(),undefined);
  assert.ok(await fixture().step());
});

test('no reminder on idle, cancellation, rejected admission, stale route or unavailable meter',async()=>{
  const {agent,step,state,append}=fixture();
  assert.equal(await step({},[]),undefined);
  assert.equal(await step({step:2},[]),undefined);
  assert.equal(await step({signal:AbortSignal.abort()}),undefined);
  assert.equal(await step({agent:{}}),undefined);
  assert.equal(await step({},[],'reject'),undefined);
  state.allowed=false;
  assert.equal(await step(),undefined);
  state.allowed=true;
  agent.options={model:'different'};
  assert.equal(await step(),undefined);
  delete agent.options;
  for(const value of [undefined,0,NaN,Infinity]){
    state.window=value;
    assert.equal(await step(),undefined);
  }
  state.window=1000;
  state.used=NaN;
  assert.equal(await step(),undefined);
  state.used=560;
  append({},'tool/result');
  assert.ok(await step({step:2},[]));
});
