import { React, h } from '../react.js';
import { icon } from '../components/icon.js';
import { S } from '../styles/theme.js';
import { ChatModel } from './chat-model.js';

export function Binding({initial, jget, jpost, busy, setBusy, setErr, flash, invalidateInjection}) {
  const [binding,setBinding]=React.useState(initial);
  const [sessionId,setSessionId]=React.useState('');
  const [choosing,setChoosing]=React.useState(false);
  const [removing,setRemoving]=React.useState(false);
  const [query,setQuery]=React.useState('');
  const visible=binding.sessions.filter(s=>(s.title+' '+s.id).toLowerCase().includes(query.trim().toLowerCase()));
  const selected=visible.find(s=>s.id===sessionId && s.id!==binding.id);
  const active=binding.sessions.find(s=>s.id===binding.id);
  const linked=!!binding.bridgeId && binding.bridgeId===binding.id;
  async function reloadBinding(){
    setBusy(true);
    try{setBinding(await jget('/binding'));setSessionId('');setRemoving(false);setErr('');}
    catch(e){setErr(e.message);}
    finally{setBusy(false);}
  }
  async function bind(id){
    setBusy(true);
    try {
      const next=await jpost('/binding',{chatSessionId:id,revision:binding.revision});
      window.dispatchEvent(new Event('dfy-binding-change'));
      setBinding(next);setChoosing(false);setRemoving(false);setQuery('');setSessionId('');setErr('');invalidateInjection();
      flash(id?'已绑定，重新加载该会话让工具生效':'已撤销会话访问');
    } catch(e){setErr(String(e.message));}
    finally{setBusy(false);}
  }
  return h('section',{className:'dfy-binding','aria-label':'会话绑定'},
    h('div',{style:S.actions},
      icon('Link2'),h('h3',{style:{...S.h3,margin:0}},'会话绑定'),
      h('span',{className:'dfy-badge',style:binding.error?S.err:active?S.ok:S.meta},
        binding.error?'绑定配置异常':active?'已绑定':binding.bound?'目标待核实':'未绑定'),
      h('button',{disabled:busy,style:{...S.btnTiny,marginLeft:'auto'},onClick:reloadBinding},'刷新会话')),
    h('div',{className:'dfy-target'},
      h('div',null,
        h('strong',null,active?.title || (binding.bound?'未找到当前会话':'选择使用记忆的 Agent 会话')),
        binding.id?h('div',{style:{...S.code,userSelect:'text'}},'会话 ID  '+binding.id):null,
        h('div',{style:S.meta},binding.bound?'仅此会话可使用记忆工具和自动注入。同名会话及其他办公会话不会共享记忆。':'当前没有会话可以使用记忆工具。')),
    !binding.available?h('p',{style:S.warn},'暂时无法读取 DSH 会话列表，请稍后刷新。'):null,
    h('div',{style:S.actions},
      h('button',{style:S.btnPrimary,disabled:busy||!!binding.error||!binding.available,onClick:()=>{
        setChoosing(!choosing);setSessionId('');setQuery('');setRemoving(false);
      }},!choosing && icon('Plus',14),choosing?'取消选择':'选择会话'),
      binding.bound?h('button',{style:S.btn,disabled:busy,onClick:()=>{setRemoving(!removing);setChoosing(false);}},removing?'取消解绑':'解除绑定'):null),
    ),
    h('div',{className:'dfy-bridge',style:linked?S.ok:S.meta},'QQ 桥接映射 · '+(linked?'对应当前会话':binding.bridgeId?'对应其他会话':'未确认')),
    binding.bound && !choosing && !removing ? h(ChatModel,{key:binding.revision,binding,jget,jpost,busy,setBusy}) : null,
    removing?h('div',{style:S.box},
      h('p',{style:S.warn},'解除后立即撤销记忆权限，保留记忆文件和聊天历史。'),
      h('button',{style:S.btn,disabled:busy,onClick:()=>bind(null)},'确认解绑')):null,
    choosing?h('div',{style:{marginTop:14}},
      h('input',{style:{...S.input,width:'100%',minWidth:0,boxSizing:'border-box'},placeholder:'搜索会话名称或 ID',value:query,onChange:e=>{setQuery(e.target.value);setSessionId('');}}),
      h('div',{style:{maxHeight:245,overflowY:'auto',marginTop:8}},
        visible.length?visible.map(s=>
          h('button',{key:s.id,type:'button',disabled:busy||s.id===binding.id,'aria-pressed':sessionId===s.id,
            style:{...(sessionId===s.id?S.btnPrimary:S.btn),width:'100%',textAlign:'left',marginBottom:5,overflowWrap:'anywhere'},
            onClick:()=>setSessionId(s.id)},
            s.title,s.id===binding.bridgeId?' · QQ 桥接':'',s.id===binding.id?' · 当前绑定':'',
            h('div',{style:S.code},s.id))):h('div',{style:S.meta},query?'未找到匹配的会话':'没有可选会话，请先在 DSH 中建立聊天。')),
      selected?h('div',{style:S.box},
        h('strong',null,selected.title),h('div',{style:S.code},selected.id),
        h('p',{style:S.warn},'该会话将获得现有记忆的读写权限。'+(binding.bound?'原会话的权限将立即撤销。':'')+
          (binding.bridgeId!==sessionId?'选择不会更改 QQ 桥接的目标。':'')),
        h('button',{style:S.btnPrimary,disabled:busy,onClick:()=>bind(sessionId)},binding.bound?'确认换绑':'确认绑定')):null):null);
}
