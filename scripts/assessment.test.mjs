import assert from 'node:assert/strict';
import {test} from 'node:test';
import {available,studentView,validate,summary} from '../api/_lib/assessment.js';
const q={id:'1',type:'MCQ',prompt:'Symbol for sodium',options:['Na','S'],answer:'Na',marks:1};
const second={id:'2',type:'Calculation',prompt:'2+2',options:[],answer:'4',marks:2};
const t={opens:'2026-01-01T10:00:00Z',closes:'2026-01-01T11:00:00Z',kind:'Exam',questions:[q,second],scheme:'secret'};
const start=Date.parse(t.opens),end=Date.parse(t.closes);
const a={answers:['Na','4'],submitted:null,revision:2};
test('start inclusive, close exclusive',()=>{
 assert(!available(t,start-1));assert(available(t,start));assert(available(t,end-1));assert(!available(t,end));
});
test('learner sees neither key nor scheme nor marks during sitting',()=>{
 const view=studentView(t,a,start);
 assert(!view.questions.some(q=>'answer' in q));assert(!('marks' in view));assert(!('scheme' in view));
});
test('early submission does not reveal exam answers',()=>{
 const view=studentView(t,{...a,submitted:'early'},end-1);
 assert(view.done);assert(!view.released);assert(!('questions' in view));
});
test('homework and worksheet release after submission',()=>{
 for(const kind of ['Homework','Worksheet']){
 assert(!studentView({...t,kind},a,start).released);
 assert(studentView({...t,kind},{...a,submitted:'early'},start).released);
 }
});
test('deadline freezes saved work and releases guidance',()=>{
 const v=studentView(t,a,end);
 assert(v.done&&v.released);assert.equal(v.questions[1].answer,'4');
 assert.deepEqual(v.marks,[1,null]);assert.equal(v.score,null);
 assert.equal(summary(t,{...a,marks:[1,2]},end).score,3);
 assert.equal(summary(t,{answers:['S','']},end).score,0);
});
test('four supported question types and draft validation',()=>{
 assert.equal(validate([q,second,{...second,id:'3',type:'Short'},{...second,id:'4',type:'Extended'}]).length,4);
 for(const invalid of [[q,q],[],[{...q,answer:'x'}],[{...q,marks:-1}],[{...q,options:['Na','Na']}]]){
 assert.throws(()=>validate(invalid));
 }
});
