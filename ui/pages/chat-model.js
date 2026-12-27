import { React, h } from '../react.js';
import { S } from '../styles/theme.js';

export function ChatModel({binding,jget,jpost,busy,setBusy}) {
  const [view,setView]=React.useState(null);
  const [index,setIndex]=React.useState(-1);
  const [effort,setEffort]=React.useState('');
  const [error,setError]=React.useState('');
  const [saved,setSaved]=React.useState(false);
  const choice=view?.options[index];
  const current=view?.selected;
  const changed=choice && (choice.provider!==current.provider || choice.model!==current.model ||
    effort!==(current.reasoningEffort??''));
  async function update(save){
    setBusy(true);setError('');setSaved(false);
    try {
      const data=save?await jpost('/chat-model',{
        revision:binding.revision,sessionId:binding.id,expected:current,
        provider:choice.provider,model:choice.model,reasoningEffort:effort||undefined
      }):await jget('/chat-model');
      if(data.sessionId!==binding.id || data.revision!==binding.revision) throw Error('绑定已变化，请刷新会话');
      setView(data);
      setIndex(data.options.findIndex(o=>o.provider===data.selected.provider && o.model===data.selected.model));
      setEffort(data.selected.reasoningEffort??'');
      setSaved(save);
    } catch(e){setError(e.message);}
    finally{setBusy(false);}
  }
  return h('div',{style:{marginTop:10}},
    h('div',{style:S.actions},
      h('strong',null,'对话模型'),
      current?h('span',{style:{...S.meta,overflowWrap:'anywhere'}},[current.provider,current.model,current.reasoningEffort].filter(Boolean).join(' / ')||'尚未选择'):null,
      h('button',{style:S.btnTiny,disabled:busy,onClick:()=>update(false)},view?'刷新模型':'选择对话模型')),
    error?h('div',{role:'alert',style:S.err},error):null,
    view?h('div',{style:S.box},
      !view.options.length?h('div',{style:S.warn},'没有可用模型，请先在 DSH 配置提供方。'):
      h('div',{style:S.actions},
        h('select',{'aria-label':'对话模型',style:S.input,value:index,disabled:busy||view.readOnly,onChange:e=>{
          setIndex(Number(e.target.value));setEffort('');setSaved(false);
        }},
          h('option',{value:-1,disabled:true},'请选择模型'),
          view.options.map((o,i)=>h('option',{key:i,value:i},o.providerName+' · '+o.name+(o.name===o.model?'':' ('+o.model+')')))),
        choice?.efforts.length?h('select',{'aria-label':'思考强度',style:{...S.input,flex:'1 1 120px'},value:effort,
          disabled:busy||view.readOnly,onChange:e=>{setEffort(e.target.value);setSaved(false);}},
          h('option',{value:''},'默认思考强度'),choice.efforts.map(e=>h('option',{key:e.id,value:e.id},e.name))):null,
        h('button',{style:S.btnPrimary,disabled:busy||view.readOnly||!changed,onClick:()=>update(true)},'应用到当前会话')),
      h('div',{style:S.meta},view.readOnly?'只读模式，无法切换模型。':
        '下次请求生效。同一会话的 DSH 和 QQ 共用此选择，DSH 全局默认保持不变。独处和日记仍沿用最近实际使用的模型。'),
      saved?h('div',{role:'status',style:S.ok},'已更新当前会话的对话模型'):null):null);
}
