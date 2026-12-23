import { h } from '../../react.js';
import { S } from '../../styles/theme.js';

export function Guidance({s, button, jpost, refresh}) {
  return s?.preview && h('div',{style:S.card},
    h('h3',{style:S.h3},'独处建议 · '+(s.guidance?'已开启':'已关闭')),
    h('p',{style:S.p},'当前预览'+(s.preview.energy==null?'':' · 精力 '+Math.round(s.preview.energy*100)+'%')),
    h('p',{style:S.p},s.preview.text,s.preview.title?'「'+s.preview.title+'」':''),
    h('p',{style:S.meta},'开启后，下次独处会参考感受和已有进展排列候选。预览不调用模型，也不占用独处次数。'),
    s.reason==='busy'?h('p',{style:S.meta},'本次独处结束后可切换。'):
      button(s.guidance?'关闭独处建议':'开启独处建议',async()=>{
        await jpost('/autonomy/guidance',{enabled:!s.guidance,revision:s.revision});
        await refresh();
      }));
}
