import test from 'node:test';
import assert from 'node:assert/strict';
import {buildMemoryGuide} from '../lib/memory-guide.js';
import {renderCard} from '../lib/role-injection.js';

test('M10 C56 memory guide mentions only mounted tools, the current mode and read-only limits',()=>{
  assert.equal(buildMemoryGuide({names:[]}),'');
  assert.equal(buildMemoryGuide({names:['dfy_works_save','dfy_unrelated']}),'');
  const a=buildMemoryGuide({names:['dfy_memory_recall','dfy_context_raw','dfy_context_summarize','dfy_works_save'],
    mode:'A'});
  assert.match(a,/dfy_memory_recall/);
  assert.match(a,/dfy_context_raw/);
  assert.match(a,/dfy_context_summarize/);
  assert.doesNotMatch(a,/dfy_works_save|dfy_context_search|dfy_memory_save/);
  assert.match(a,/核实原话/);
  assert.match(a,/事实、承诺.*分开/);
  assert.match(a,/A 模式/);
  assert.match(a,/连续读完/);
  const b=buildMemoryGuide({names:['dfy_context_raw','dfy_context_summarize'],mode:'B'});
  assert.match(b,/B 模式/);
  assert.match(b,/不要重复催写/);
  const c=buildMemoryGuide({names:['dfy_context_summarize'],mode:'C'});
  assert.match(c,/C 模式/);
  assert.match(c,/宽限期/);
  const ro=buildMemoryGuide({names:['dfy_context_raw','dfy_context_summarize','dfy_memory_save'],mode:'B',readOnly:true});
  assert.match(ro,/只读/);
  assert.doesNotMatch(ro,/dfy_context_summarize|dfy_memory_save/);
  const unknown=buildMemoryGuide({names:['dfy_context_raw'],mode:null});
  assert.match(unknown,/未启用或不可确定/);
  assert.ok(unknown.length<=600);
  assert.ok(!/[\uD800-\uDFFF]/.test(unknown.replace(/[\uD800-\uDBFF][\uDC00-\uDFFF]/g,'')));
});

test('M10 C55 external tool clues stay text in the card, and absent tools are not claimed',()=>{
  const card={name:'旅行卡',modular:true,sections:[{title:'身份',text:'普通身份',editable:false}],
    modules:{safety:'先保护隐私，再回答。',external:'刷抖音或 B 站先查当前环境的工具清单；若提供 qq_manual，再查该工具说明。绘画先核实是否会自动发送。'}};
  const text=renderCard(card);
  assert.ok(text.indexOf('先保护隐私')<text.indexOf('普通身份'));
  assert.ok(text.indexOf('普通身份')<text.indexOf('外部工具指引'));
  assert.match(text,/去哪里查|当前环境的工具清单/);
  assert.match(text,/先核实/);
  const guide=buildMemoryGuide({names:['dfy_context_raw'],mode:'A'});
  assert.doesNotMatch(guide,/qq_manual|qq_draw|已经可用|保证可用/);
  const empty={...card,modules:{safety:'',external:''}};
  assert.equal(renderCard(empty),'## 身份\n普通身份');
  assert.equal(renderCard({sections:[{title:'身份',text:'旧卡',editable:false}]}),'## 身份\n旧卡');
});
