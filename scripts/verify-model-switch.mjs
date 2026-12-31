// Imported only by the disposable Web profile with --model-switch.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';

const original={provider:'fixture',model:'demo',reasoningEffort:'high'};
const selected={provider:'fixture',model:'alternate',reasoningEffort:'low'};
const raised={...selected,reasoningEffort:'high'};
const route=({provider,model,reasoningEffort})=>({provider,model,reasoningEffort});
async function selection(host,memory,unwrap){
  const result=await host.callUnary('session.projections',{sessionId:memory.sessionId});
  return unwrap(result,'projection').values.modelSelection;
}

export async function checkPanel(page){
  const panel=page.locator('.dfy-shell');
  await panel.waitFor();
  assert.doesNotMatch(await panel.innerText(),/选择对话模型|模型未提供/);
  for(const colorScheme of ['light','dark','light']){
    await page.emulateMedia({colorScheme});
    if(colorScheme==='dark'){
      const tabs=panel.locator('.dfy-tabs button');
      assert.ok(await tabs.count()>=7);
      for(const tab of await tabs.all()){
        await tab.click();
        assert.equal(await tab.getAttribute('aria-pressed'),'true');
        assert.ok(await panel.evaluate(root=>{
          const font=getComputedStyle(root).fontFamily;
          return [...root.querySelectorAll('*')].every(el=>getComputedStyle(el).fontFamily===font);
        }),await tab.innerText());
      }
    }
    await panel.getByRole('button',{name:'大肥鱼状态',exact:true}).click();
    const diary=panel.locator('.dfy-stat').filter({hasText:'今天日记'});
    await diary.waitFor();
    assert.equal(await diary.evaluate(el=>getComputedStyle(el).backgroundColor),
      colorScheme==='dark'?'rgb(32, 32, 36)':'rgb(255, 255, 255)');
    const state=await panel.evaluate(root=>{
      const style=getComputedStyle(root);
      const fonts=new Set([...root.querySelectorAll('*')].map(el=>getComputedStyle(el).fontFamily));
      return [style.colorScheme,style.backgroundColor,fonts.size,fonts.has(style.fontFamily),style.fontFamily];
    });
    assert.deepEqual(state.slice(0,4),[colorScheme,colorScheme==='dark'?'rgb(32, 32, 36)':'rgb(255, 255, 255)',1,true]);
    assert.doesNotMatch(state[4],/monospace/);
  }
  console.log('DSH panel OK: light/dark/light, uniform font, no model controls');
}

export async function choose(page,host,memory,unwrap){
  assert.deepEqual(route((await selection(host,memory,unwrap)).lastUsed),original);
  const trigger=page.getByRole('button',{name:/选择模型，当前|Select model, current/i});
  await trigger.click();
  await page.getByRole('menuitem').filter({hasText:'Demo'}).first().click();
  await page.getByRole('menuitemradio',{name:/Alternate/}).click();
  await page.getByRole('button',{name:/当前 Alternate|current Alternate/i}).waitFor();
  await effort(page,'Fixture Low');
  assert.deepEqual(route((await selection(host,memory,unwrap)).next),selected);
  console.log('Native DSH picker OK: Demo/high -> Alternate/low');
}

export async function effort(page,label){
  await page.getByRole('button',{name:/选择模型，当前|Select model, current/i}).click();
  await page.getByRole('menuitem').filter({hasText:/推理等级|Effort/i}).first().click();
  await page.getByRole('menuitemradio',{name:label}).click();
  await page.getByRole('button',{name:new RegExp(label)}).waitFor();
  await page.getByRole('menuitemradio').first().waitFor({state:'hidden'});
}

export async function wake(bridge,host,memory,config,link,unwrap,pending=false){
  const {bridgeHarness}=await import(pathToFileURL(path.join(bridge,'scripts/audit-bridge-harness.mjs')));
  const h=await bridgeHarness({config:{role:{injectEnabled:false},dsh:pending?original:selected}});
  try{
    const key='private:123';
    h.setMode('reserved2');
    h.state.sessions[key]=memory.sessionId;
    h.state.sessionPolicies[key]=h.sessionPolicy(key);
    const dir=path.join(h.temp,'state','dfy-private');
    fs.mkdirSync(dir,{recursive:true});
    fs.copyFileSync(config.bindingFile,path.join(dir,'binding.json'));
    let writes=0,reads=0,prompts=0;
    h.api.sessions.selectModel=async()=>{writes++;throw Error('unexpected Bridge selection');};
    const local=h.api.callUnary;
    h.api.callUnary=async(method,params)=>{
      if(/^session[./]selectModel$/.test(method)){writes++;throw Error('unexpected Bridge RPC selection');}
      if(method==='session/projections'){
        assert.equal(params.sessionId,memory.sessionId);
        reads++;
        return host.callUnary('session.projections',params);
      }
      return local(method,params);
    };
    assert.equal(await h.ensureSession(key),memory.sessionId);
    assert.equal(reads,1);
    const state=await selection(host,memory,unwrap);
    if(pending){
      assert.deepEqual(route(state.next),selected);
      assert.deepEqual(route(state.lastUsed),original);
      assert.equal(writes,0);
      console.log('Bridge restore preserved pending selection before first dispatch');
      return;
    }
    assert.deepEqual(route(state.lastUsed),selected);
    assert.deepEqual(route(state.next),raised);
    // The compact view intentionally differs from the archived original.
    if(process.argv.includes('--a4') || process.argv.includes('--a5'))
      h.appendSocialV2Message(key,'fixture','short view','short view',false,true,-22,[],123);
    h.api.sessions.prompt=async payload=>{
      assert.equal(payload.sessionId,memory.sessionId);
      await link.registerPrompt(memory,payload.requestId);
      prompts++;
      return host.sessions.prompt(payload);
    };
    await h.deliverPrompt(key,'',{wakeReason:'admin'});
    assert.equal(prompts,1);
    assert.equal(writes,0);
    assert.equal(h.calls.created.length,0);
    console.log('Bridge restored and reused DSH session, model writes 0');
  }finally{await h.close();}
}

export async function checkCalls(config,host,memory,unwrap){
  const calls=fs.readFileSync(path.join(config.dataRoot,'fixture-calls.jsonl'),'utf8').trim().split('\n').map(s=>JSON.parse(s));
  assert.deepEqual(calls,[original,selected,raised,raised,raised]);
  assert.deepEqual(route((await selection(host,memory,unwrap)).lastUsed),raised);
  console.log('Mock dispatches OK: Demo/high, direct Alternate/low, QQ then background and direct Alternate/high');
}
