import { React, h } from '../react.js';
import { S } from '../styles/theme.js';

const labels={identity:'自我认知',appearance:'形象设定',cards:'人设卡与角色卡',notes:'写给自己的笔记'};
const kinds={work:'当前稿',archive:'历史版本',draft:'草稿'};
const states={ready:'待复制',saved:'已保存',skip:'已跳过',conflict:'冲突',failed:'失败'};
const row={...S.actions,marginTop:10};
const wrap={...S.meta,overflowWrap:'anywhere'};

function readImage(file) {
  return new Promise((resolve,reject)=>{
    const reader=new FileReader();
    reader.onload=()=>resolve(reader.result.split(',')[1]);
    reader.onerror=()=>reject(Error('图片读取失败'));
    reader.readAsDataURL(file);
  });
}

export function PersonalImport({jpost,disabled,open}) {
  const [catalog,setCatalog]=React.useState(null);
  const [selection,select]=React.useState([]);
  const [category,choose]=React.useState('');
  const [sub,folder]=React.useState('');
  const [merge,combine]=React.useState(false);
  const [filter,search]=React.useState('');
  const [preview,show]=React.useState(null);
  const [error,fail]=React.useState('');
  const [busy,wait]=React.useState(false);
  const lock=React.useRef(false);
  const blocked=busy||disabled;
  const request=body=>jpost('/personal/import',body);
  async function run(fn) {
    if (lock.current || disabled) return;
    lock.current=true;
    wait(true);fail('');
    try { await fn(); }
    catch(e) { fail(e.message); }
    finally { wait(false);lock.current=false; }
  }
  const reset=()=>{
    select([]);choose('');folder('');combine(false);search('');show(null);fail('');setCatalog(null);
  };
  const button=(text,onClick,off=false,primary=false)=>h('button',{
    type:'button',style:primary?S.btnPrimary:S.btn,disabled:blocked||off,onClick
  },text);
  const field=(placeholder,value,change)=>h('input',{placeholder,'aria-label':placeholder,style:S.input,
    disabled:blocked,value,onChange:e=>change(e.target.value)});
  const changeSelection=next=>{
    select(next);combine(false);
    if(next.some(s=>s.type==='image')) choose('appearance');
    else if(category==='appearance')choose('');
  };
  const toggle=source=>{
    if(selection.some(s=>s.key===source.key)) changeSelection(selection.filter(s=>s.key!==source.key));
    else changeSelection([...selection,source]);
  };
  const local=async file=>{
    if(file.size>16*1024*1024) throw Error('图片超过 16 MiB');
    const data=await readImage(file);
    changeSelection([{title:file.name.replace(/\.[^.]+$/,''),file:file.name,type:'image',local:data}]);
  };
  const makePreview=()=>run(async()=>{
    const targets=merge?[selection[0]]:selection;
    const items=targets.map(s=>({category,sub,title:s.title,
      ...(s.local!==undefined?{local:s.local}:{keys:merge?selection.map(r=>r.key):[s.key]})}));
    const {results}=await request({scope:catalog.scope,action:'preview',items});
    show({items,results});
  });
  const apply=()=>run(async()=>{
    const ready=preview.results.filter(r=>r.status==='ready');
    const items=ready.map(r=>({...preview.items[r.i],stamp:r.stamp}));
    const {results}=await request({scope:catalog.scope,action:'apply',items});
    const updated=preview.results.slice();
    results.forEach((r,n)=>{
      const previous=ready[n];
      updated[previous.i]={...previous,...r,i:previous.i};
    });
    show({...preview,results:updated});
  });

  function picker() {
    const rows=catalog.rows.filter(s=>s.file.toLowerCase().includes(filter.trim().toLowerCase()));
    const isLocal=selection[0]?.local!==undefined;
    const hasImage=selection.some(s=>s.type==='image');
    return h(React.Fragment,null,
      !isLocal && h('div',null,
        h('div',{style:row},field('按项目或文件名筛选',filter,search)),
        h('div',{style:{maxHeight:230,overflowY:'auto',marginTop:6}},
          rows.length===0 && h('div',{style:S.meta},'没有符合条件的作品'),
          Object.entries(kinds).map(([kind,label])=>{
            const list=rows.filter(s=>s.kind===kind);
            return list.length>0 && h('div',{key:kind},
              h('div',{style:{...S.label,marginTop:8}},label+' · '+list.length),
              list.map(source=>{
                const checked=selection.some(s=>s.key===source.key);
                return h('label',{key:source.key,style:{...wrap,display:'block',padding:'4px 0'}},
                  h('input',{type:'checkbox',disabled:blocked||(!checked&&selection.length>=30),checked,
                    onChange:()=>toggle(source)}),' ',source.archivedDraft?'旧草稿 · ':'',source.file);
              }));
          }))),
      !selection.length && h('label',{style:row},
        h('span',{style:S.meta},'或选择一张本地设定图（最多 16 MiB）'),
        h('input',{type:'file',accept:'image/png,image/jpeg,image/webp',style:{...S.meta,maxWidth:'100%'},
          disabled:blocked,onChange:e=>{
            const file=e.target.files?.[0];
            e.target.value='';
            if(file)run(()=>local(file));
          }})),
      selection.length>0 && h('div',{style:S.box},
        h('div',{style:S.label},'已选 '+selection.length+' 份 · 本批存放位置'),
        h('div',{style:S.actions},
          h('select',{style:S.input,'aria-label':'目标分类',disabled:blocked||hasImage,value:category,
            onChange:e=>choose(e.target.value)},h('option',{value:''},'选择分类'),
            Object.entries(labels).map(([key,label])=>h('option',{key,value:key,disabled:key==='appearance'&&!hasImage},label))),
          field('子目录（可选）',sub,folder)),
        selection.length>1 && h('label',{style:{...row,...S.meta}},
          h('input',{type:'checkbox',checked:merge,disabled:blocked,onChange:e=>combine(e.target.checked)}),
          '合并为同一条目的历史版本（同一项目的同名当前稿和旧稿）'),
        selection.map((s,i)=>h('div',{key:s.key??'local',style:row},
          h('span',{style:wrap},s.file),
          (!merge||i===0) && field('档案标题',s.title,title=>select(selection.map((entry,n)=>n===i?{...entry,title}:entry))),
          button('移除',()=>changeSelection(selection.filter((_,n)=>n!==i)))))),
      h('div',{style:row},button('预览导入',makePreview,!category||!selection.length,true),button('取消',reset)));
  }

  function review() {
    const {results,items}=preview;
    const counts=Object.keys(states).map(k=>[k,results.filter(r=>r.status===k).length]);
    const ready=results.some(r=>r.status==='ready');
    return h('div',{style:S.box},
      h('div',{style:S.h3},counts.filter(([,n])=>n).map(([k,n])=>states[k]+' '+n).join(' · ')),
      results.map(r=>{
        const input=items[r.i];
        const from=selection.filter(s=>!input.keys||input.keys.includes(s.key));
        return h('div',{key:r.i,style:{...wrap,marginTop:8}},
          h('div',null,from.map(s=>s.file).join('、'),' → ',r.dest||[category,sub,input.title].filter(Boolean).join('/')),
          h('div',{style:r.error?S.err:S.meta},states[r.status],
            r.size?' · '+r.count+' 个版本 · '+r.size+' 字节':'',r.error?' · '+r.error:''));
      }),
      h('div',{style:row},ready&&button('确认复制 '+results.filter(r=>r.status==='ready').length+' 项',apply,false,true),
        button('调整选择',()=>{
          if(!ready) changeSelection(selection.filter(s=>results.some(r=>r.error&&(!items[r.i].keys||items[r.i].keys.includes(s.key)))));
          show(null);fail('');
        }),button(ready?'取消':'完成',reset)));
  }
  return h('div',{style:S.card},
    h('div',{style:S.h3},'个人档案库'),
    h('div',{style:S.meta},'只收录她本人的自我认知、形象设定、自述卡和给自己的笔记。主动查阅的内容可能保留在会话历史中。'),
    !catalog && h('div',{style:row},
      button('从作品库导入',()=>run(async()=>setCatalog(await request({action:'sources'})))),
      open && button('打开档案目录',open)),
    catalog && h('div',null,
      h('div',{style:{...S.warn,marginTop:6}},'复制后各自维护。作品原件仍保留，标题可能出现在最近作品和时间线中。'),
      preview?review():picker()),
    busy && h('div',{style:S.meta},'正在处理…'),
    error && h('div',{style:S.err,role:'alert'},error));
}
