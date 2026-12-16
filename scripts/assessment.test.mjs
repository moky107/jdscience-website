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
import {reviewed,confirmFlags,boundaries,suggest} from '../api/_lib/assessment.js';
const paper={...t,questions:[q,second,{...second,id:'3',type:'Extended',marks:6}],boundaries:boundaries('A=8,B=7,U=0',9)};
const attempt={submitted:'yes',answers:['Na','4','an explanation'],suggestions:{1:{mark:2,uncertain:false},2:{mark:4,uncertain:true,reason:'Check level'}}};
test('provisional 4/6 contributes to teacher grade only',()=>{
 const s=reviewed(paper,attempt,end);assert.deepEqual(s.flags,[2]);assert.equal(s.score,7);assert.equal(s.grade,'B');assert(!s.final);
 const v=studentView(paper,attempt,end);assert.equal(v.score,null);assert.equal(v.marks[2],null);assert(!v.suggestions);
});
test('only flagged answers can be changed and then locked',()=>{
 for(const index of [0,1,3])assert.throws(()=>confirmFlags(paper,attempt,[{index,mark:0}]));
 for(const mark of [-1,7,1.5,null])assert.throws(()=>confirmFlags(paper,attempt,[{index:2,mark}]));
 assert.deepEqual(confirmFlags(paper,attempt,[{index:2,mark:4}]),[1,2,4]);
 const final={...attempt,marks:confirmFlags(paper,attempt,[{index:2,mark:5}])};
 assert.equal(reviewed(paper,final,end).grade,'A');assert.equal(studentView(paper,final,end).score,8);
 assert.throws(()=>confirmFlags(paper,final,[{index:2,mark:4}]));
});
test('unflagged papers finalise automatically, failures stay pending',()=>{
 const clean={...attempt,suggestions:{...attempt.suggestions,2:{mark:4,uncertain:false}}};
 assert(reviewed(paper,clean,end).final);assert.throws(()=>confirmFlags(paper,clean,[{index:2,mark:2}]));
 assert(!reviewed(paper,{...clean,suggestions:null},end).final);
 assert.equal(reviewed(t,{answers:['Na','']},end).grade,'33.3%');
 for(const raw of ['A=99,U=0','A=2','A=1,B=1,U=0'])assert.throws(()=>boundaries(raw,9));
});
test('mock AI flags uncertainty and rejects invalid output',async ctx=>{
 let mark=4;
 ctx.mock.method(globalThis,'fetch',async()=>({ok:true,json:async()=>({status:'completed',output:[{content:[{type:'output_text',text:JSON.stringify({results:[{index:2,mark,reason:'Check evidence',uncertain:true}]})}]}]})}));
 const batch=[{index:2,maximum:6}];
 assert.equal((await suggest(batch))[0].mark,4);
 mark=7;await assert.rejects(suggest(batch));
});
import {readFileSync} from 'node:fs';
test('print report escapes responses and excludes provisional attempts',()=>{
 const ui=readFileSync(new URL('../src/assessment.js',import.meta.url),'utf8');
 const w={document:{body:{}},print(){}};
 const print=new Function('window','esc','date',ui.slice(ui.indexOf('function report('),ui.indexOf('async function register('))+';return printReports')({open:()=>w},x=>String(x).replaceAll('<','&lt;'),String);
 const row={...attempt,candidate:'Sample',answers:['Na','4','<test>'],...reviewed(paper,{...attempt,marks:[1,2,5]},end)};
 assert.throws(()=>print({...paper,closed:false},[row]));
 assert.throws(()=>print({...paper,closed:true},[{...row,final:false}]));
 print({...paper,closed:true},[row,row]);
 const html=w.document.body.innerHTML;
 assert(!html.includes('<test>'));assert(html.includes('&lt;test>'));assert(html.includes('Grade A'));assert.equal(html.split('<article>').length,3);
});

import {candidateName} from '../api/_lib/assessment.js';
test('candidate names are required and never included in learner responses',()=>{
 assert.equal(candidateName('  Zoë   O’Neil '),'Zoë O’Neil');
 for(const x of [null,'   ','123','<span>','a'.repeat(101)])assert.throws(()=>candidateName(x));
 for(const time of [start,end])assert(!JSON.stringify(studentView(t,{...a,candidate:'Test Learner'},time)).includes('Test Learner'));
});
