import { h } from '../react.js';
import { S } from '../styles/theme.js';

export function notices(err, msg) {
  return [
    err ? h('div', { style: { ...S.err, marginTop: 8, whiteSpace: 'pre-wrap' } }, err) : null,
    msg ? h('div', { style: { ...S.ok, marginTop: 8, whiteSpace: 'pre-wrap' } }, msg) : null,
  ];
}
