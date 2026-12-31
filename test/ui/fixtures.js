export function mockPanel(){
  const root='D:\\Preview';
  const binding={available:true,bound:false,revision:0,sessions:[{id:'fixture',title:'虚构会话'}]};
  const paths={dataRoot:root,defaultDataRoot:root,source:'default',derived:{memory:root+'\\memory',personal:root+'\\persona'}};
  const tuning={found:true,file:'preview/config.json',defaults:{injectEveryNWakes:4,promiseMode:'continuous'},values:{injectEveryNWakes:4,promiseMode:'continuous'},
    spec:[{group:'记忆注入',fields:[{key:'injectEveryNWakes',type:'number',label:'注入间隔',min:2,max:20,step:1},
      {key:'promiseMode',type:'enum',label:'承诺注入方式',def:'continuous',
        options:[['continuous','持续注入（每轮）'],['keyword','长期约定按关键词'],['legacy','旧版筛选']]}]}]};
  const injection={source:'default',settings:{enabled:false,refreshMs:60000,order:10150,presets:[],cwdContains:[],parts:['memory']}};
  const activity={revision:1,reason:'retry-wait',nextEligibleAt:1700000300000,count:1,entries:1,continuity:true,selfContext:'今天给虚构的车站起了名字。',
    executor:{mode:'run',available:true,authorized:true,reason:'busy',detail:'qq-wait',lastCheckAt:1700000100000},
    guidance:true,growth:true,reflection:false,sharing:false,
    reviews:[],traits:[],contactMode:'off',shares:[],interests:['车站'],intentions:[],history:[{startedAt:1700000000000,outcome:'aborted',
      reasonCode:'unavailable',technical:true,detail:'model-server'}],
    preview:{text:'继续完善车站设定。'},recent:[{id:'note',title:'站台',createdAt:1700000000000},
      {id:'long-note',title:'在末班车驶离之后重新整理车站路牌和候车室里的失物招领记录',createdAt:1699000000000},
      ...Array.from({length:18},(_,i)=>({id:`note-${i}`,title:`候车室随笔 ${i+1}`,createdAt:1698000000000-i*86400000}))]};
  const rows=Array.from({length:21},(_,i)=>({ts:1700000000000-i,event:'tool',result:i?'ok':'error',component:'memory',traceId:'preview-'+i}));
  const chatSettings={version:'preview-chat',readOnly:true,mode:'A',graceDays:2,eligibleFrom:null,
    health:{capture:'off',maintenance:'bridge',lastDay:null,pending:null,queue:null,queueAt:null,issue:null}};
  const data={
    binding,paths,tuning,'self-inject':injection,'autonomy/status':activity,
    'chat-settings':chatSettings,
    state:{memory:{total:47,core:14,important:33},mood:{tone:'轻松',effective:7,hours:2},promises:{total:2},diary:{todaySections:3,lastDate:'2026-12-26'},works:{total:12,drafts:3,versions:6,projects:2},mail:{total:8,unread:2},
      snapshot:{multi:true,energy:.6,maxBody:1200,feelings:[{type:'curiosity',name:'好奇',weight:.4,cause:'虚构的车站'}]}},
    logs:{memory:'ok',bridge:'empty',rows},
  };
  const response=(value,status=200)=>Response.json({ok:status===200,...value},{status});
  return async(input,options={})=>{
    const base=location.protocol==='file:'?'https://preview.invalid':location.origin;
    const url=new URL(input,base);
    const prefix='/api/dfy-memory/panel/';
    if(url.origin!==base||!url.pathname.startsWith(prefix))throw Error('Preview only');
    const key=url.pathname.slice(prefix.length);
    if(options.method==='POST'){
      const body=JSON.parse(options.body);
      if(key==='roles'){
        const card={id:'sample',name:'预览卡',revision:1,sections:[
          {id:'self',title:'自我描述',text:'这是一份虚构的只读预览。',editable:true}]};
        return response({readOnly:true,choices:[card],card,history:[],version:'preview'});
      }
      if(key==='personal/import'){
        if(body.action==='sources')return response({scope:'preview',rows:[
          {key:'a',kind:'work',file:'示例/自述.md',title:'自述',type:'text'},
          {key:'b',kind:'archive',file:'示例/archive/自述@01.md',title:'自述',type:'text'},
          {key:'c',kind:'draft',file:'示例/drafts/便条.md',title:'便条',type:'text'}]});
        return response({results:body.items.map((item,i)=>({i,dest:item.category+'/'+item.title+(item.local?'.png':'.md'),
          count:item.keys?.length||1,size:280,stamp:'fixture',status:body.action==='preview'?'ready':'saved'}))});
      }
      if(key==='binding'){
        binding.id=body.chatSessionId;
        binding.bound=!!binding.id;
        binding.revision++;
      }else if(key==='paths')paths.dataRoot=body.dataRoot;
      else if(key==='chat-settings'){
        if(body.version!==chatSettings.version)return response({error:'设置已变更',code:'stale'},409);
        Object.assign(chatSettings,{version:'preview-chat-'+Date.now(),mode:body.mode,graceDays:body.graceDays,
          eligibleFrom:body.mode==='A'?null:'2026-12-31'});
        return Response.json({ok:true,...chatSettings},{status:200});
      }
      else if(key==='open')return response({});
      else if(key==='tuning'){
        Object.assign(tuning.values,body.patch);
        tuning.changed=Object.keys(body.patch);
      }else if(key==='self-inject')Object.assign(injection.settings,body);
      else if(key==='autonomy/entry')return response({entry:{body:'这是一篇虚构手记。'}});
      else if(key.startsWith('autonomy/')){
        const field=key.split('/')[1];
        if(field==='contact')activity.contactMode=body.mode;
        else if(field==='pause')activity.paused=body.paused;
        else if(['reflection','growth','guidance','sharing','continuity'].includes(field))activity[field]=body.enabled;
        else return response({error:'未模拟该操作'},404);
        return response({});
      }else return response({error:'未模拟该操作'},404);
    }
    if(key==='fs')return response({path:url.searchParams.get('path')||root,dirs:['示例']});
    if(key==='paths'&&url.searchParams.has('probe'))return response({...paths,probe:{candidate:{path:url.searchParams.get('probe'),exists:false}}});
    return Object.hasOwn(data,key)?response(data[key]):response({error:'未模拟该接口'},404);
  };
}
