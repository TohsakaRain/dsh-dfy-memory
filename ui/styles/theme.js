export const MONO = 'ui-monospace, Consolas, monospace';

export const sectionGap = 10;
export const S = {
  card: {
    border: '1px solid var(--dsw-border, rgba(127,127,127,.25))',
    borderRadius: 10,
    padding: '12px 14px',
    marginBottom: sectionGap,
  },
  label: { fontSize: 12, opacity: 0.65, marginBottom: 4 },
  big: { fontSize: 17, fontWeight: 600 },
  stats: { display: 'grid', gap: sectionGap, gridTemplateColumns: 'repeat(2, minmax(0, 1fr))' },
  actions: { display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' },
  meta: { fontSize: 12, opacity: 0.7, lineHeight: 1.7 },
  btn: {
    padding: '6px 12px', borderRadius: 7, cursor: 'pointer',
    border: '1px solid var(--dsw-border, rgba(127,127,127,.35))',
    background: 'transparent', color: 'inherit', font: 'inherit',
  },
  btnPrimary: {
    padding: '6px 12px', borderRadius: 7, cursor: 'pointer',
    border: '1px solid #3b82f6', background: 'rgba(59,130,246,.14)',
    color: 'inherit', font: 'inherit', fontWeight: 600,
  },
  btnTiny: {
    padding: '2px 8px', borderRadius: 6, cursor: 'pointer', fontSize: 11,
    border: '1px solid var(--dsw-border, rgba(127,127,127,.35))',
    background: 'transparent', color: 'inherit', font: 'inherit',
  },
  tab: {
    flex: '1 0 auto', minWidth: 64, padding: '7px 5px', borderRadius: 7, cursor: 'pointer',
    fontFamily: 'inherit', fontSize: 13, whiteSpace: 'nowrap',
    border: '1px solid transparent', background: 'transparent',
    color: 'inherit', opacity: 0.75,
  },
  tabOn: {
    fontWeight: 600, opacity: 1,
    border: '1px solid var(--dsw-border, rgba(127,127,127,.35))',
    background: 'rgba(127,127,127,.12)',
  },
  input: {
    flex: '1 1 240px', minWidth: 0, maxWidth: '100%', boxSizing: 'border-box',
    height: 36, padding: '6px 10px', borderRadius: 7,
    border: '1px solid var(--dsw-border, rgba(127,127,127,.35))',
    background: 'transparent', color: 'inherit',
    fontFamily: 'inherit', fontSize: 13,
  },
  err: { color: '#dc2626', fontSize: 12, lineHeight: 1.6 },
  ok: { color: '#16a34a', fontSize: 12, lineHeight: 1.6 },
  warn: { color: '#d97706', fontSize: 12, lineHeight: 1.6 },
  code: { fontFamily: MONO, fontSize: 11, opacity: 0.85, wordBreak: 'break-all' },
  box: {
    marginTop: 10, padding: '10px 12px', borderRadius: 8,
    border: '1px dashed var(--dsw-border, rgba(127,127,127,.35))',
  },
  dirItem: {
    display: 'inline-block', padding: '3px 10px', margin: '0 6px 6px 0',
    borderRadius: 6, cursor: 'pointer', fontSize: 12,
    border: '1px solid var(--dsw-border, rgba(127,127,127,.3))',
  },
  kv: { display: 'grid', gridTemplateColumns: 'auto 1fr', gap: '2px 12px', fontSize: 12, lineHeight: 1.9, alignItems: 'center' },
  kt: { opacity: 0.6 },
  h3: { fontSize: 13, fontWeight: 600, margin: '0 0 6px', opacity: 0.85 },
  p: { fontSize: 12.5, lineHeight: 1.8, margin: '0 0 10px', opacity: 0.85 },
};

export const numberInput = { ...S.input, flex: '0 1 150px', width: 150 };
export const selectInput = { ...S.input, flex: '0 1 210px', width: 210 };
