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

import {brief,kinds,generate} from '../api/_lib/assessment.js';
test('activity briefs use the chosen aim and question count',()=>{
 assert.equal(kinds.length,6);
 for(const kind of kinds){
 const prompt=brief(false,{kind,aim:'Compare circuits',count:3});
 assert.match(prompt,/Compare circuits/);assert.match(prompt,/3 questions/);
 assert(prompt.includes(kind));
 }
 assert.throws(()=>brief(false,{kind:'AfL',aim:' ',count:3}));
 assert.throws(()=>brief(false,{kind:'AfL',aim:'Test',count:41}));
});
test('new formative activities release guidance after submission',()=>{
 for(const kind of kinds.slice(3)){
 assert(!studentView({...t,kind},a,start).released);
 assert(studentView({...t,kind},{...a,submitted:true},start).released);
 }
});
test('mock paper duration, ambiguous timing and lesson count',async ctx=>{
 const key=process.env.OPENAI_API_KEY;
 process.env.OPENAI_API_KEY='test-only';
 ctx.after(()=>{if(key===undefined)delete process.env.OPENAI_API_KEY;else process.env.OPENAI_API_KEY=key});
 const bucket={download:async()=>({data:new Blob(['sample'])})};
 let durationMinutes=105;
 ctx.mock.method(globalThis,'fetch',async()=>({ok:true,json:async()=>({status:'completed',output:[{content:[{type:'output_text',text:JSON.stringify({questions:[q],durationMinutes})}]}]})}));
 const paper=()=>generate(bucket,['paper.pdf','scheme.pdf'],{kind:'Exam'});
 assert.equal((await paper()).durationMinutes,105);
 for(durationMinutes of [null,-1,0,900])assert.equal((await paper()).durationMinutes,null);
 await assert.rejects(generate(bucket,['lesson.txt'],{kind:'AfL',aim:'Symbols',count:2}),/count/);
});
