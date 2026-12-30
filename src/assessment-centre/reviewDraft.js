import {markOf} from './marking.js';

// A question's mark and feedback are separate drafts. Refreshing the saved
// answer must not erase a teacher's other unsaved field.
export function newReviewDraft(answer,scanned=false){
  const mark=scanned&&answer?.suggested_mark==null&&answer?.final_mark==null?'':answer?String(markOf(answer)):'0';
  const note=answer?.teacher_note||'';
  return {id:answer?.id,mark,note,savedMark:mark,savedNote:note,markDirty:false,noteDirty:false};
}
export function synchroniseReviewDraft(draft,answer,scanned=false){
  const saved=newReviewDraft(answer,scanned);
  if(draft.id!==saved.id)return saved;
  const mark=draft.markDirty?draft.mark:saved.savedMark;
  const note=draft.noteDirty?draft.note:saved.savedNote;
  return {...saved,mark,note,markDirty:mark!==saved.savedMark,noteDirty:note!==saved.savedNote};
}
export function editReviewDraft(draft,field,value){
  if(field==='mark')return {...draft,mark:value,markDirty:value!==draft.savedMark};
  if(field==='note')return {...draft,note:value,noteDirty:value!==draft.savedNote};
  return draft;
}
export function reviewSavePayload(draft,decision,unlocked=false){
  if(decision==='feedback')return draft.noteDirty?{note:draft.note}:null;
  if(!['set','accept','reset'].includes(decision))return null;
  if(decision==='set'&&(!String(draft.mark).trim()||!Number.isFinite(Number(draft.mark))))return null;
  return {decision,unlocked,...(decision==='set'?{mark:Number(draft.mark)}:{}),...(draft.noteDirty?{note:draft.note}:{})};
}
export function acknowledgeReviewSave(draft,answer,payload,scanned=false){
  const next=synchroniseReviewDraft(draft,answer,scanned);
  if(payload.decision){next.mark=next.savedMark;next.markDirty=false;}
  if(Object.hasOwn(payload,'note')){next.note=next.savedNote;next.noteDirty=false;}
  return next;
}
