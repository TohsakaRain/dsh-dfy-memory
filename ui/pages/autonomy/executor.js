import {React,h} from '../../react.js';
import {S} from '../../styles/theme.js';

export const modes={bridge:'桥接调度',observe:'插件观察',run:'插件执行'};
export const reasons={
  'session-prepare':'创建独处会话失败','session-input':'准备独处材料失败',
  'adapter-missing':'未找到模型适配器','model-auth':'模型凭据无效','model-quota':'模型账户额度不足',
  'model-rate':'模型服务限流','model-network':'模型连接失败','model-server':'模型服务端异常',
  'model-config':'模型或请求配置不兼容','model-aborted':'模型服务取消请求',
  'model-dispatch':'提交模型请求失败','model-stream':'读取模型响应失败','model-finish':'模型异常结束',
  'model-empty':'模型未返回完整响应','model-timeout':'模型请求超时','route-check':'复核会话或模型失败',
  'save-failed':'保存独处结果失败','not-ready':'等待绑定会话和模型','idle-short':'尚未达到空闲时间',
  'qq-wait':'正在等待 QQ 消息，回合结束后核算空闲时间',
  'qq-busy':'桥接报告忙碌','agent-busy':'聊天仍在进行','inbox-pending':'聊天有待处理输入',
  'session-unavailable':'无法确认已保存的会话或上次模型','model-missing':'聊天尚无可用模型',
  'host-unavailable':'宿主模型服务不可用','read-only':'只读模式',
  'quiet-hours':'不在运行时段',observed:'符合条件，未调用模型',saved:'已保存',running:'本次独处进行中',
  interrupted:'已中断',stale:'需要重新授权',unavailable:'暂不可用',timeout:'已超时',bad_output:'结果未通过检查'};

export function Schedule({s,names,format}) {
  const state=s.executor;
  if(!state || state.mode==='bridge') return null;
  const status=!state.authorized?'绑定已变化，请重新授权':
    !state.available?'宿主暂不可用或处于只读模式':s.paused?'已暂停':
    reasons[state.detail]||reasons[state.reason]||names[state.reason]||'等待检查';
  return h('div',{style:{...S.meta,borderTop:S.card.border,paddingTop:8,marginTop:8}},
    h('div',null,status,state.lastCheckAt?' · '+format(state.lastCheckAt):''),
    state.lastCheckAt && [
      Number.isFinite(state.idleMinutes)?'检查时空闲 '+state.idleMinutes+' 分钟':'',
      state.routeSource==='stored'?'已保存会话':state.routeSource==='loaded'?'已加载会话':'',
      state.nextCheckAt?'下次检查约 '+format(state.nextCheckAt):''
    ].filter(Boolean).join(' · '));
}

export function Executor({s,jpost,refresh,busy,run}) {
  const [confirm,setConfirm]=React.useState(false);
  const state=s?.executor;
  if(!state) return null;
  const change=mode=>run(async()=>{
    await jpost('/autonomy/executor',{revision:s.revision,bindingRevision:state.bindingRevision,mode,confirm:mode==='run'&&confirm});
    setConfirm(false);
    await refresh();
  });
  const local=state.mode!=='bridge';
  return h('div',{style:S.card},
    h('h3',{style:S.h3},'独处执行方 · '+modes[state.mode]),
    h('p',{style:S.p},'插件观察只检查条件，不领取机会。插件执行会使用绑定会话最近的模型，可能产生费用。两种插件模式都会停止桥接领取独处任务。'),
    h('p',{style:S.meta},state.storedAvailable
      ?'聊天会话卸载后仍可使用上次实际请求的模型。启用桥接可选接口后，QQ 新消息也会打断独处。'
      :'当前宿主需要聊天会话保持加载。'),
    h('div',{style:S.actions},
      local && h('button',{style:S.btn,disabled:busy,onClick:()=>change('bridge')},'恢复桥接调度'),
      state.mode!=='observe' && h('button',{style:S.btn,disabled:busy||!state.available,onClick:()=>change('observe')},'仅插件观察')),
    state.available && (state.mode!=='run'||!state.authorized) && h('div',{style:S.actions},
      h('label',null,h('input',{type:'checkbox',checked:confirm,disabled:busy,onChange:e=>setConfirm(e.target.checked)}),'允许后台调用模型'),
      h('button',{style:S.btn,disabled:busy||!confirm||s.reason==='unbound',onClick:()=>change('run')},'开启插件执行')));
}
