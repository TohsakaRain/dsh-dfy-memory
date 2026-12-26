import {h} from '../../react.js';
import {S} from '../../styles/theme.js';

const choices=[
  ['guidance','独处建议','参考当前感受和已有进展，安排下一次独处。'],
  ['growth','人格成长','从新经历中记录偏好、观点和习惯。'],
  ['reflection','自我反思','在已有独处机会中回看相关决定和经历。'],
  ['continuity','近况同步','让聊天看到近况摘要。关闭后已写入聊天的内容仍会保留。']
];

export function Preferences({s,button,jpost,refresh}) {
  const available=choices.filter(([key])=>typeof s?.[key]==='boolean');
  if(!available.length) return null;
  const locked=s.reason==='busy';
  return h('div',{style:S.card},
    h('h3',{style:S.h3},'成长与同步'),
    locked&&h('p',{style:S.meta},'本次独处结束后可调整。'),
    ...available.map(([key,title,hint])=>h('div',{key,style:{
      ...S.actions,justifyContent:'space-between',padding:'10px 0',borderTop:S.card.border}},
      h('div',{style:{flex:'1 1 175px',minWidth:0}},
        h('strong',{style:{fontSize:13}},title),
        h('div',{style:S.meta},hint)),
      locked?h('span',{style:S.meta},s[key]?'已开启':'已关闭'):
        button((s[key]?'关闭':'开启')+title,async()=>{
          await jpost('/autonomy/'+key,{enabled:!s[key],revision:s.revision});
          await refresh();
        }))));
}
