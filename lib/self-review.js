import {check} from './autonomy-store.js';

const DAY=86400000;
const normalize=value=>value.toLowerCase().replace(/\s+/gu,'');

// Review a real pair of decisions. A launch, a retry and a review itself
// cannot become evidence. Only the isolated session sees the excerpts.
export function reviewOffer(s,revision,now){
  if(s.reflection!==true) return null;
  if(s.attempts.some(a=>a.bindingRevision===revision && a.reviewOffered && now-a.startedAt<DAY)) return null;
  const history=s.attempts.filter(a=>a.bindingRevision===revision && a.finishedAt<=now);
  const last=history.findLast(a=>a.outcome==='review')?.finishedAt??0;
  if(last && now-last<7*DAY) return null;
  const plans=new Map(s.intentions.map(i=>[i.id,i]));
  const notes=new Map(s.entries.map(e=>[e.id,e]));
  const events=history.filter(a=>plans.has(a.receipt?.intentionId) &&
    ['propose','progress','finish','defer','drop'].includes(a.outcome));
  const plan=a=>plans.get(a.receipt.intentionId);
  const note=a=>notes.get(a.receipt.entryId);
  const describe=a=>{
    const e=note(a);
    return {at:a.finishedAt,action:a.outcome,title:plan(a).title,
      ...(e?{kind:e.kind,excerpt:e.body.slice(0,100)}:{})};
  };
  for(const after of events.slice().reverse()){
    if(after.finishedAt<=last) break;
    const related=a=>after.finishedAt-a.finishedAt>=DAY && (note(a)||note(after));
    const before=events.findLast(a=>related(a)&&plan(a)===plan(after)) ??
      events.findLast(a=>related(a)&&plan(a).interestId && plan(a).interestId===plan(after).interestId);
    if(before) return {before:describe(before),after:describe(after)};
  }
  return null;
}

export function saveReview(s,decision,now,id){
  const {review,bindingRevision}=s.active;
  check(s.reflection===true && review,'review-unavailable');
  const {body,selfSummary}=decision;
  const sources=[review.before,review.after];
  const evidence=sources.map(({at,action})=>({at,action}));
  const row={id,bindingRevision,createdAt:now,evidence,body};
  if(selfSummary){
    const summary=normalize(selfSummary);
    const copied=sources.some(e=>[e.title,e.excerpt].filter(Boolean).some(v=>
      normalize(v).includes(summary)||summary.includes(normalize(v)))) ||
      s.entries.some(e=>normalize(e.body).includes(summary));
    if(!copied) row.selfSummary=selfSummary;
  }
  s.reviews=[...(s.reviews??[]),row].slice(-30);
  return {reviewId:id};
}

export function reviewHint(s,revision,now){
  if(!s.reflection || s.continuity===false) return '';
  const latest=s.reviews?.findLast(r=>r.bindingRevision===revision);
  if(!latest?.selfSummary || latest.createdAt>now || now-latest.createdAt>=14*DAY) return '';
  return '最近想到·'+latest.selfSummary;
}
