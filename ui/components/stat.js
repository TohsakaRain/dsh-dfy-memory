import { h } from '../react.js';
import { icon } from './icon.js';
import { S } from '../styles/theme.js';

export const Stat = (props) => h('div', { className:'dfy-stat', style: { ...S.card, marginBottom: 0, gridColumn: props.wide ? '1 / -1' : 'auto' } },
  h('div', { style: S.label }, icon(props.symbol,15), props.label),
  h('div', { className:'dfy-number' },
    props.value === undefined || props.value === null || props.value === '' ? '—' : String(props.value)),
  props.hint ? h('div', { style: S.meta }, props.hint) : null, props.children);
