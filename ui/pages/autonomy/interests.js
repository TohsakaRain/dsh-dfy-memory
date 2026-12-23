import { h } from '../../react.js';
import { S } from '../../styles/theme.js';

export function Interests({s, format}) {
  return s && h('div',{style:S.card},h('h3',{style:S.h3},'兴趣方向 · '+s.interests.length),
    s.interestDetails?.length>0 && h('p',{style:S.meta},'按实际留下手记的天数计算。探索满 3 天算深入，连续 14 天没有新念头或进展开始冷却，30 天后搁置。再次投入时保留以往积累。'),
    !s.interests.length && h('p',{style:S.meta},'还没有明确的兴趣方向。零散的灵感会单独记在下面。'),
    ...(s.interestDetails||s.interests.map(label=>({id:label,label}))).map(i=>
      h('div',{key:i.id,style:{...S.p,overflowWrap:'anywhere'}},h('strong',null,i.label),
        i.stageLabel && h('span',null,' · '+i.stageLabel),
        i.stageLabel && h('div',{style:S.meta},'探索 '+i.activityDays+' 天 · '+i.fragments+' 段手记 · '+
          (i.idleDays?i.idleDays+' 天前有新动态':'最近一天有新动态')+
          (i.revivedAt?' · 上次重新燃起 '+format(i.revivedAt):'')),
        i.source && h('div',{style:S.meta},(i.source==='chat'?'聊天中发现':'独处时发现')+' · '+format(i.createdAt)+
          ' · 未完成 '+i.openCount+' 项'+(i.lastEngagedAt?' · 最近创作 '+format(i.lastEngagedAt):'')))));
}
