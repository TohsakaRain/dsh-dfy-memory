import { React, h } from '../react.js';
import { S, sectionGap, MONO } from '../styles/theme.js';

export function RuntimeLogs({jget}) {
  const pageSize=10;
  const [page,setPage]=React.useState(1);
  const top=React.useRef(null);
  const [data,setData]=React.useState(null);
  const [error,setError]=React.useState('');
  const [filter,setFilter]=React.useState('');
  const [failures,setFailures]=React.useState(false);
  const [busy,setBusy]=React.useState(false);
  const refresh=async()=>{
    setBusy(true);
    try{setData(await jget('/logs'));setPage(1);setError('');}
    catch(e){setError(e.message);}
    finally{setBusy(false);}
  };
  React.useEffect(()=>{refresh();},[]);
  const state={ok:'有记录',empty:'暂无日志',unconfigured:'未配置',unavailable:'读取失败'};
  const names={start:'启动',stop:'退出',tool:'工具',http:'接口',binding:'会话绑定',mount:'工具挂载',
    wake:'唤醒',turn:'模型回合',decision:'行为选择',usage:'模型用量',incoming:'收到消息',reply:'已回复',prompt:'模型投递',plugin:'插件',injection:'记忆注入',
    'self-inject':'自注入',autonomy:'独处',mood:'心情',affinity:'关系',diary:'后台日记'};
  const results={ok:'正常',denied:'拒绝',skipped:'跳过',error:'失败',started:'开始'};
  const rows=(data?.rows||[]).filter(r=>(!failures||['error','denied'].includes(r.result))
    && JSON.stringify(r).toLowerCase().includes(filter.trim().toLowerCase()));
  const pages=Math.ceil(rows.length/pageSize);
  const start=(page-1)*pageSize;
  const pager=bottom=>h('div',{style:{...S.actions,marginTop:sectionGap}},
    h('span',{style:{...S.meta,marginRight:'auto'}},'共 '+rows.length+' 条 · 第 '+page+' / '+pages+' 页'),
    ...[-1,1].map(step=>{
      const disabled=page+step<1||page+step>pages;
      return h('button',{key:step,disabled,style:disabled?{...S.btn,opacity:0.45,cursor:'default'}:S.btn,
        onClick:()=>{
          setPage(page+step);
          if(bottom) top.current?.scrollIntoView({block:'start'});
        }},step<0?'上一页':'下一页');
    }));
  return h('div',{ref:top,style:{overflowWrap:'anywhere'}},
    h('div',{style:S.card},
      h('div',{style:S.actions},
        h('input',{placeholder:'按追踪 ID、接口或工具筛选',value:filter,onChange:e=>{setFilter(e.target.value);setPage(1);},style:S.input}),
        h('label',null,h('input',{type:'checkbox',checked:failures,onChange:e=>{setFailures(e.target.checked);setPage(1);}}),'只看失败和拒绝'),
        h('button',{style:S.btn,disabled:busy,onClick:refresh},'刷新日志')),
      data && h('p',{style:S.meta},'记忆插件 · '+state[data.memory]+'　桥接 · '+state[data.bridge]+'　每端最多显示最近 100 条。点击追踪 ID 可查看同一次请求。'),
      error && h('p',{style:S.err},error),
      rows.length>0 && pager(false)),
    data && !rows.length && h('p',{style:S.meta},'暂无匹配记录'),
    rows.length>0 && h('div',{className:'dfy-console'},
    ...rows.slice(start,start+pageSize).map((r,i)=>h('article',{key:start+i},
      h('div',null,h('time',null,new Date(r.ts).toLocaleString('zh-CN')),' · '+(r.component==='memory'?'记忆插件':'桥接')+' · '+
        (names[r.event]||r.event)+' · ',h('span',{style:({error:S.err,denied:S.warn,ok:S.ok,started:{color:'#2563eb'}})[r.result]},results[r.result]||r.result)),
      h('div',{style:{...S.meta,fontFamily:MONO}},Object.entries(r).filter(([k])=>!['ts','component','event','result','traceId'].includes(k)).map(([k,v])=>k+'='+v).join('  ')),
      r.traceId && h('button',{style:{...S.btnTiny,maxWidth:'100%',overflowWrap:'anywhere'},onClick:()=>{
        setPage(1);setFailures(false);setFilter(filter===r.traceId?'':r.traceId);
      }},r.traceId)))),
    pages>1 && pager(true));
}
