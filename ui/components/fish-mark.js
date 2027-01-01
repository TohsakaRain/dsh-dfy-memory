import {h} from '../react.js';

// Keep the silhouette and eye legible at the host sidebar's 16 px size.
export function fishMark(size) {
  return h('svg', {
    className:'dfy-fish', viewBox:'0 0 32 32', width:size, height:size,
    'aria-hidden':true, focusable:false, style:{flex:'none'},
  },
    h('path',{fill:'#1674cf',d:'M12 16 3 8Q.5 6 1 10L2.4 16 1 22Q.5 26 3 24Z'}),
    h('path',{fill:'#089da7',d:'M7 16C9 9 14 5 20 5 27 5 31 10 31 16S27 27 20 27C14 27 9 23 7 16Z'}),
    h('path',{fill:'#83e6ce',d:'M19 15Q14 14 11 18C14 22 19 21 19 15Z'}),
    h('circle',{cx:24,cy:13,r:4,fill:'#fff'}),
    h('circle',{cx:24.5,cy:13,r:2,fill:'#103653'}));
}

// DSH renders a fixed fallback icon immediately before the section label.
// Scope the override to that sibling and remove it with the label on unmount.
export function settingsLabel() {
  return h('span',{className:'dfy-nav-label',style:{display:'flex',alignItems:'center',gap:8}},
    h('style',null,'nav button > :first-child:has(+ span > .dfy-nav-label){display:none}'),
    fishMark(16),h('span',null,'大肥鱼记忆'));
}
