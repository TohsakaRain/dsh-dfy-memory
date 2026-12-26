import {h} from '../react.js';

const icons = DFY_ICONS;
export function icon(name, size = 16) {
  return h('svg', {width:size,height:size,viewBox:'0 0 24 24',fill:'none',stroke:'currentColor',
    strokeWidth:1.5,strokeLinecap:'round',strokeLinejoin:'round','aria-hidden':true},
    ...icons[name].map(([tag,attrs],key)=>h(tag,{...attrs,key})));
}
