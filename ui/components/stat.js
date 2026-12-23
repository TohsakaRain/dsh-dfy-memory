import { h } from '../react.js';
import { S } from '../styles/theme.js';

export const Stat = (props) => h('div', { style: { ...S.card, marginBottom: 0, gridColumn: props.wide ? '1 / -1' : 'auto' } },
  h('div', { style: S.label }, props.label),
  h('div', { style: S.big }, props.value === undefined || props.value === null || props.value === '' ? '—' : String(props.value)),
  props.hint ? h('div', { style: S.meta }, props.hint) : null);
