import {check,digest} from './personal-files.js';

const hash=value=>digest(JSON.stringify(value));

// Exact immutable sources. Only the selected text crosses the prompt boundary.
// Image references are retained for review, never rendered as part of the card.
export function publication(store,input,card,current){
  const {publish,section,version}=input;
  check(publish?.cardId===card?.id && card,'目标卡已变化，请重新读取');
  const target=current.sections.find(s=>s.id===section);
  check(target?.editable,'章节未授权');
  const source=store.pin(publish,'cards');
  const {excerpt}=publish;
  check(excerpt===undefined||typeof excerpt==='string','正文片段必须是文字');
  const text=(excerpt??source.text).trim();
  check(text.length>=50 && text.length<=3000 && source.text.includes(text),
    '请选择自述卡内连续的 50～3000 字正文');
  const refs=publish.images===undefined?(source.link?[source.link]:[]):publish.images;
  check(Array.isArray(refs)&&refs.length<=8,'最多关联 8 张设定图');
  const images=refs.map(ref=>store.pin(ref,'appearance').ref);
  check(new Set(images.map(i=>i.id)).size===images.length,'同一张图只选一个版本');
  const selected={source:source.ref,images};
  const proof=hash([version,card.id,section,selected,text]);
  return {selected,text,proof,target};
}

export function samePublication(a,b){
  return hash(a??null)===hash(b??null);
}
