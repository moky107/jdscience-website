import test from 'node:test';
import assert from 'node:assert/strict';
import { detectPaperParts, choiceOptions } from '../src/assessment-centre/questionParts.js';
import { pdfPageText } from '../src/assessment-centre/readPaper.js';

// Original synthetic fixture: real exam layout patterns (cover total, graph
// ticks, continuation pages, MCQ choices after printed mark, starred part).
const pages=[
  'Example examination\nThe total mark for this paper is 9.\nAnswer all questions.',
  '1 (a) Select a force.\n(1)\nA Energy\nB Weight\nC Time\nD Speed\n(b) Figure 1 graphs the movement.\n10\n9\n6\n0 5 10\n(i) Find the area.\n(2)\n(ii) Sketch a line.\n(1)\n(Total for Question 1 = 4 marks)\n2',
  '2 A trolley moves along a track.\n(a) Calculate the time.\n0.43 s 0.35 s 0.50 s\n(2)\n*(b) Explain your method.\n(3)',
  '(Total for Question 2 = 5 marks)\nTOTAL FOR PAPER = 9 MARKS\n4',
  'Equations\n1 . . .\n1'
];
const scheme=[
 'Mark Scheme\nQuestion Answer Additional guidance Mark',
 '1 (a) (1)\n1 (b)(i) Area (1) (2)\n1 (b)(ii) Line (1)\nTotal for Question 1 = 4 marks',
 '2 (a) Time (1) (2)\n2 *(b) Explain (3)Exp\nTotal for Question 2 = 5 marks'
];
test('uploaded paper applies real labels and totals, excludes graph data, preserves MCQ and original pages',()=>{
 const p=detectPaperParts(pages,scheme);
 assert.equal(p.uncertain,false,JSON.stringify(p.issues));
 assert.equal(p.declaredTotal,9);
 assert.deepEqual(p.rows.map(r=>[r.question_number,r.marks_available]),[['1(a)',1],['1(b)(i)',2],['1(b)(ii)',1],['2(a)',2],['2(b)',3]]);
 assert.deepEqual(choiceOptions(p.rows[0].prompt).map(c=>c.letter),['A','B','C','D']);
 assert.ok(p.rows[1].prompt.includes('Figure 1'));
 assert.ok(p.rows[0].area.source_pages[0]===2);
 assert.ok(p.rows.every(r=>r.expected_answer===''));
});
test('missing pages, conflicting totals and scheme mismatch require teacher correction',()=>{
 for(const draft of [
   detectPaperParts(pages.filter((_,i)=>i!==2),scheme),
   detectPaperParts(pages.map(x=>x.replace('TOTAL FOR PAPER = 9 MARKS','TOTAL FOR PAPER = 99 MARKS')),scheme),
   detectPaperParts(pages,scheme.map(x=>x.replace('1 (a) (1)','1 (a) (2)'))),
   detectPaperParts(['Image only page','']),
   detectPaperParts(['1. Describe a method. (2)'])
 ])assert.equal(draft.uncertain,true,JSON.stringify(draft));
});
test('scientific superscripts are retained beside actual baseline, not mistaken for question labels',async()=>{
 const page={view:[0,0,600,800],getTextContent:async()=>({items:[
  {str:'A',transform:[12,0,0,12,10,400],width:8,height:12},
  {str:'7.7 × 10',transform:[12,0,0,12,27,400],width:42,height:12},
  {str:'3',transform:[7,0,0,7,69,404],width:4,height:7},
  {str:'kg',transform:[12,0,0,12,76,400],width:12,height:12},
  {str:'B',transform:[12,0,0,12,10,376],width:8,height:12},
  {str:'7.7 × 10',transform:[12,0,0,12,27,376],width:42,height:12},
  {str:'6',transform:[7,0,0,7,69,380],width:4,height:7},
  {str:'kg',transform:[12,0,0,12,76,376],width:12,height:12}
 ]})};
 const text=await pdfPageText(page);
 assert.match(text,/A 7\.7 × 10³ kg/);
 assert.match(text,/B 7\.7 × 10⁶ kg/);
});
