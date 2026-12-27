// 基础卡由原投递方保管。此处只组合插件拥有的成长描述和可同步近况。
export const traitLabels = Object.freeze({preference:'偏好',opinion:'观点',habit:'习惯'});
const WEEK = 7 * 86400000;

// 限定在本次绑定已提交的记录。只取时间与关联标识，不读手记正文。
export function traitsOf(state, revision, now) {
  // 尝试记录会轮转。旧记录按观察所属绑定保留，仍可查到的异绑定证据一律排除。
  const attempts = new Map(state.attempts.map(a=>[a.id,a.bindingRevision]));
  const dates = new Map(state.entries.filter(e=>!attempts.has(e.attemptId)||attempts.get(e.attemptId)===revision).map(e=>[e.id,e.createdAt]));
  return (state.traits??[]).filter(t=>t.bindingRevision===revision && Object.hasOwn(traitLabels,t.kind)).map(t=>{
    const times = t.evidence.map(id=>dates.get(id)).filter(at=>Number.isFinite(at)&&at<=now).sort((a,b)=>a-b);
    const days = new Set(times.map(at=>new Date(at).toDateString())).size;
    const first=times[0],last=times.at(-1);
    return {kind:t.kind,label:traitLabels[t.kind],text:t.text,days,first,last,
      established:days>=3 && last-first>=WEEK};
  }).sort((a,b)=>b.last-a.last);
}

export function validTraitText(text) {
  return typeof text==='string' && text.trim().length>=4 && text.length<=32 &&
    !/[\x00-\x1f\x7f\u2028\u2029【】<>]/u.test(text) && text.trim().startsWith('我');
}

export function growthSection(traits) {
  // 固定类别顺序，再次确认同一倾向不改变注入文本。
  const seen=new Set();
  const lines=[];
  for (const [kind,label] of Object.entries(traitLabels)) {
    const item=traits.find(t=>t.established && t.kind===kind);
    if (!validTraitText(item?.text)) continue;
    const text=item.text.trim();
    if (seen.has(text)) continue;
    seen.add(text);
    lines.push(label+'·'+text);
  }
  return lines.length ? '【成长人格】倾向可变，遵守原卡边界。\n'+lines.join('；') : '';
}

// 保持原 200 字总额，近况按整行取舍，不截断人格条目。
export function composePersonality(growth, lines) {
  const heading=growth?'【近况】仅供自知。':'【最近的自己】仅供自知，不代表愿意分享。念头不是经历，别照读或补写细节。';
  const prefix=growth?growth+'\n':'';
  let out=prefix+heading;
  const used=new Set();
  for(const line of lines) {
    if (!line || used.has(line) || out.length+1+line.length>200) continue;
    used.add(line);
    out+='\n'+line;
  }
  return used.size ? out : growth;
}
