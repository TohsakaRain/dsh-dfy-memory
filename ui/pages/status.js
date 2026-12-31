import { h } from '../react.js';
import { S, sectionGap } from '../styles/theme.js';
import { icon } from '../components/icon.js';
import { Stat } from '../components/stat.js';

export function Status({state, chatArchive=null}) {
  const mem = state?.memory || {};
  const mood = state?.mood;
  const diary = state?.diary || {};
  const prom = state?.promises || {};
  const works = state?.works;
  const mail = state?.mail;
  const snap = state?.snapshot?.multi ? state.snapshot : null;
  const feelings = snap?.feelings || [];
  const meters = snap ? [['精力',snap.energy], ...feelings.map(f=>[f.name,f.weight])] : [];
  return h('div', { style: { overflowWrap: 'anywhere' } },
    h('section', { style: { ...S.card, display: 'grid', gap: sectionGap } },
      h('h3', {className:'dfy-heading', style: { ...S.h3, margin: 0 } },
        icon('Activity'), snap ? '此刻的感受与精力' : '现在的心情'),
      h('div',{className:'dfy-mood'},
        h('div',null,
          h('div',{style:S.big},mood ? (mood.faded ? '已经散了' : mood.tone) : '没什么特别'),
          mood && h('div',{style:S.meta},[mood.hours + ' 小时前', mood.cause].filter(Boolean).join(' · '))),
        h('div',null,...meters.map(([name,value],i)=>{
          const percent=Math.round(value*100)+'%';
          return h('div',{key:i,className:'dfy-meter'},name,
            h('div',{className:'dfy-bar'},h('span',{style:{width:percent}})),h('code',null,percent));
        }))),
      (snap || (mood && !mood.faded)) && h('details', { style: { fontSize: 12, lineHeight: 1.8 } },
        h('summary', { style: { cursor: 'pointer', color:'var(--dfy-muted)' } }, '查看状态详情'),
        mood && !mood.faded && h('div', null, '心情强度 ' + mood.effective),
        ...feelings.filter(f => f.cause && f.cause !== mood?.cause).map(f =>
          h('div', { key: f.type }, f.name + ' · ' + f.cause)),
        snap && h('div', null, '表达提示 · ' + (snap.hint?.replace(/^【此刻感受】/, '') || '现在没有明显的情绪起伏')),
        snap && h('div', null, '独处单次正文上限 ' + snap.maxBody + ' 字'))),
    h('div', { style: S.stats },
      h(Stat, {
        symbol:'Database', wide: true,
        label: '长期记忆',
        value: mem.total,
        hint: `核心 ${mem.core ?? 0} · 重要 ${mem.important ?? 0} · 普通 ${mem.normal ?? 0}${mem.fading ? ` · 快淡忘 ${mem.fading}` : ''}`,
      }, mem.total>0 && h('div',{className:'dfy-bar','aria-hidden':true},
        ...[mem.core,mem.important,mem.normal].map((count,i)=>h('span',{key:i,style:{width:100*(count||0)/mem.total+'%'}})))),
      h(Stat, { symbol:'ListChecks', label: '承诺', value: prom.total, hint: prom.due ? `到点未提醒 ${prom.due}` : '没有到点的' }),
      h(Stat, {
        symbol:'BookOpen', label: '今天日记',
        value: diary.todaySections ? `${diary.todaySections} 段` : '还没写',
        hint: diary.lastDate ? `最近一次 ${diary.lastDate}` : '',
      }),
      h(Stat, {
        symbol:'Files', label: '作品库',
        value: works?.total,
        hint: works ? h('div', { style: { display: 'flex', flexWrap: 'wrap', columnGap: 8 } },
          h('span', null, '草稿 ' + works.drafts),
          h('span', null, '旧稿 ' + works.versions),
          h('span', null, '项目 ' + works.projects)) : '',
      }),
      h(Stat, {
        symbol:'Inbox', label: '信箱',
        value: mail?.total,
        hint: mail ? `未读 ${mail.unread}` : '',
      })),
    chatArchive);
}
