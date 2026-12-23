import { h } from '../react.js';
import { S, sectionGap } from '../styles/theme.js';
import { Stat } from '../components/stat.js';

export function Status({state, busy, load}) {
  const mem = state?.memory || {};
  const mood = state?.mood;
  const diary = state?.diary || {};
  const prom = state?.promises || {};
  const works = state?.works;
  const mail = state?.mail;
  const snap = state?.snapshot?.multi ? state.snapshot : null;
  const feelings = snap?.feelings || [];
  const chip = { fontSize: 12, padding: '3px 8px', borderRadius: 7, background: 'rgba(127,127,127,.1)' };
  return h('div', { style: { overflowWrap: 'anywhere' } },
    h('section', { style: { ...S.card, display: 'grid', gap: sectionGap } },
      h('div', { style: { ...S.actions, justifyContent: 'space-between' } },
        h('h3', { style: { ...S.h3, margin: 0 } }, snap ? '此刻的感受与精力' : '现在的心情'),
        h('button', { style: { ...S.btn, fontSize: 13 }, disabled: busy, onClick: load }, busy ? '刷新中…' : '刷新')),
      h('div', null,
        h('div', { style: { ...S.big, lineHeight: 1.5 } }, mood ? (mood.faded ? '已经散了' : mood.tone) : '没什么特别'),
        mood && h('div', { style: S.meta }, [mood.hours + ' 小时前', mood.cause].filter(Boolean).join(' · '))),
      snap && h('div', { style: S.actions },
        h('span', { style: { ...chip, background: 'rgba(59,130,246,.12)' } }, '精力 ' + Math.round(snap.energy * 100) + '%'),
        ...feelings.map(f => h('span', { key: f.type, style: chip }, f.name + ' ' + Math.round(f.weight * 100) + '%'))),
      (snap || (mood && !mood.faded)) && h('details', { style: { fontSize: 12, lineHeight: 1.8 } },
        h('summary', { style: { cursor: 'pointer', opacity: 0.75 } }, '查看状态详情'),
        mood && !mood.faded && h('div', null, '心情强度 ' + mood.effective),
        ...feelings.filter(f => f.cause && f.cause !== mood?.cause).map(f =>
          h('div', { key: f.type }, f.name + ' · ' + f.cause)),
        snap && h('div', null, '表达提示 · ' + (snap.hint?.replace(/^【此刻感受】/, '') || '现在没有明显的情绪起伏')),
        snap && h('div', null, '独处单次正文上限 ' + snap.maxBody + ' 字'))),
    h('div', { style: S.stats },
      h(Stat, {
        wide: true,
        label: '长期记忆',
        value: mem.total,
        hint: `核心 ${mem.core ?? 0} · 重要 ${mem.important ?? 0} · 普通 ${mem.normal ?? 0}${mem.fading ? ` · 快淡忘 ${mem.fading}` : ''}`,
      }),
      h(Stat, { label: '承诺', value: prom.total, hint: prom.due ? `到点未提醒 ${prom.due}` : '没有到点的' }),
      h(Stat, {
        label: '今天日记',
        value: diary.todaySections ? `${diary.todaySections} 段` : '还没写',
        hint: diary.lastDate ? `最近一次 ${diary.lastDate}` : '',
      }),
      h(Stat, {
        label: '作品库',
        value: works?.total,
        hint: works ? h('div', { style: { display: 'flex', flexWrap: 'wrap', columnGap: 8 } },
          h('span', null, '草稿 ' + works.drafts),
          h('span', null, '旧稿 ' + works.versions),
          h('span', null, '项目 ' + works.projects)) : '',
      }),
      h(Stat, {
        label: '信箱',
        value: mail?.total,
        hint: mail ? `未读 ${mail.unread}` : '',
      })));
}
