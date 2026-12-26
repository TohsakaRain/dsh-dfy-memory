import { h } from '../../react.js';
import { S } from '../../styles/theme.js';

export function Guidance({s}) {
  return s?.preview && h('div',{style:S.card},
    h('h3',{style:S.h3},'独处建议 · '+(s.guidance?'已开启':'已关闭')),
    h('p',{style:S.p},'当前预览'+(s.preview.energy==null?'':' · 精力 '+Math.round(s.preview.energy*100)+'%')),
    h('p',{style:S.p},s.preview.text,s.preview.title?'「'+s.preview.title+'」':''),
    h('div',{style:S.meta},'预览不会调用模型，也不占用独处次数。'));
}
