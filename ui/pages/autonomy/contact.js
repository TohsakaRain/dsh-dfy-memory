import { h } from '../../react.js';
import { S, selectInput } from '../../styles/theme.js';

export function Contact({s, jpost, refresh, run, busy}) {
  return s?.contactMode && h('div',{style:S.card},
    h('h3',{style:S.h3},'主动联系'),
    h('label',{style:{...S.actions,justifyContent:'space-between',fontSize:13,marginBottom:8}},
      '私聊策略',
      h('select',{style:selectInput,value:s.contactMode,disabled:busy||s.reason==='busy',
      onChange:e=>{
        const mode=e.target.value;
        run(async()=>{
          await jpost('/autonomy/contact',{mode,revision:s.revision});
          await refresh();
        });
      }},
      h('option',{value:'off'},'沿用原策略'),
      h('option',{value:'natural'},'自然联系'),
      h('option',{value:'topics'},'只聊具体话题'))),
    h('p',{style:S.p},'有想分享的经历或待说的念头时，至少安静 30 分钟再考虑。自然联系还允许安静 4 小时后随意问候。'),
    h('p',{style:S.meta},'新策略只在 9:00 至 22:00 之间考虑主动联系。精力不足、情绪紧绷或上次主动发言后 12 小时内没有回应时，先不打扰。正常回复和承诺提醒不受影响。'),
    s.reason==='busy'&&h('p',{style:S.meta},'本次独处结束后可切换。'));
}
