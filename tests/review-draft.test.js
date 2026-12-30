import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {newReviewDraft,synchroniseReviewDraft,editReviewDraft,reviewSavePayload,acknowledgeReviewSave} from '../src/assessment-centre/reviewDraft.js';

const original={id:'synthetic-answer',flag_status:'amber',suggested_mark:null,final_mark:null,teacher_reviewed:false,teacher_note:null};

test('entering a mark and editing feedback sends one atomic mark+note request instead of losing the mark on blur',()=>{
  let draft=newReviewDraft(original,true);
  assert.equal(draft.mark,'');
  draft=editReviewDraft(draft,'mark','2');
  draft=editReviewDraft(draft,'note','Good method; use correct units.');
  assert.equal(draft.markDirty,true);assert.equal(draft.noteDirty,true);
  const payload=reviewSavePayload(draft,'set',false);
  assert.deepEqual(payload,{decision:'set',unlocked:false,mark:2,note:'Good method; use correct units.'});
  const saved={...original,teacher_reviewed:true,final_mark:2,teacher_note:payload.note};
  const confirmed=acknowledgeReviewSave(draft,saved,payload,true);
  assert.equal(confirmed.mark,'2');assert.equal(confirmed.note,payload.note);
  assert.equal(confirmed.markDirty,false);assert.equal(confirmed.noteDirty,false);
});
test('saving feedback independently and refreshing does not alter the unsaved mark or mark decision',()=>{
  let draft=newReviewDraft(original,true);
  draft=editReviewDraft(draft,'mark','1.5');
  draft=editReviewDraft(draft,'note','Show working.');
  const feedback=reviewSavePayload(draft,'feedback',true);
  assert.deepEqual(feedback,{note:'Show working.'});
  assert.ok(!Object.hasOwn(feedback,'decision')&&!Object.hasOwn(feedback,'mark'));
  const noteSaved={...original,teacher_note:feedback.note};
  draft=acknowledgeReviewSave(draft,noteSaved,feedback,true);
  assert.equal(draft.mark,'1.5');assert.equal(draft.markDirty,true);assert.equal(draft.noteDirty,false);
  draft=synchroniseReviewDraft(draft,noteSaved,true);
  assert.equal(draft.mark,'1.5');assert.equal(draft.markDirty,true);
  assert.deepEqual(reviewSavePayload(draft,'set',true),{decision:'set',unlocked:true,mark:1.5});
});
test('mark acceptance or explicit reset saves dirty feedback; clearing feedback does not change the mark',()=>{
  const marked={...original,suggested_mark:1,final_mark:2,teacher_reviewed:true,teacher_note:'Previous note'};
  let draft=newReviewDraft(marked,true);
  draft=editReviewDraft(draft,'note','New explanation');
  assert.deepEqual(reviewSavePayload(draft,'accept'),{decision:'accept',unlocked:false,note:'New explanation'});
  assert.deepEqual(reviewSavePayload(draft,'reset'),{decision:'reset',unlocked:false,note:'New explanation'});
  draft=editReviewDraft(draft,'note','');
  const payload=reviewSavePayload(draft,'feedback');
  assert.deepEqual(payload,{note:''});
  const saved=acknowledgeReviewSave(draft,{...marked,teacher_note:null},payload,true);
  assert.equal(saved.mark,'2');assert.equal(saved.note,'');assert.equal(saved.markDirty,false);assert.equal(saved.noteDirty,false);
});
test('new server data updates only clean fields, and navigation never carries a draft to another learner/question',()=>{
  let draft=editReviewDraft(newReviewDraft(original,true),'note','Not yet saved');
  draft=editReviewDraft(draft,'mark','2');
  draft=synchroniseReviewDraft(draft,{...original,suggested_mark:1,teacher_note:'External saved note'},true);
  assert.equal(draft.mark,'2');assert.equal(draft.note,'Not yet saved');
  assert.equal(draft.savedMark,'1');assert.equal(draft.savedNote,'External saved note');
  const next=synchroniseReviewDraft(draft,{...original,id:'other-answer'},true);
  assert.equal(next.id,'other-answer');assert.equal(next.mark,'');assert.equal(next.note,'');
  assert.equal(next.markDirty,false);assert.equal(next.noteDirty,false);
  assert.equal(reviewSavePayload(next,'set'),null);
  assert.equal(reviewSavePayload(next,'feedback'),null);
});
test('teacher results UI uses explicit feedback action and no textarea blur save',()=>{
  const ui=readFileSync(new URL('../src/assessment-centre/Results.jsx',import.meta.url),'utf8');
  assert.match(ui,/onClick=\{\(\)=>send\('feedback'\)\}>Save feedback/);
  assert.match(ui,/reviewSavePayload\(draft,decision,unlocked\)/);
  assert.match(ui,/if\(busyRef.current\|\|!payload\)return/);
  assert.match(ui,/await onSaved\(result\)/);
  assert.ok(!/<textarea[^>]*onBlur=/.test(ui),'A note blur must never initiate a concurrent mark request');
});
