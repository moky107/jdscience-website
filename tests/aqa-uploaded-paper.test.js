import test from 'node:test';
import assert from 'node:assert/strict';
import {detectPaperParts,choiceOptions} from '../src/assessment-centre/questionParts.js';

// Invented content reproduces the layout patterns, not an exam paper.
const paper=[
 'Example Biology 1234/1H\nThere are 9 marks available on this paper.',
 '2\n0 1 A student measures plant growth.\n0 1 . 1 Name a factor.\n[1 mark]\n0 1 . 2 Which two conclusions follow?\n[2 marks]\nTick two boxes.\nThe first statement continues\nonto the next line.\nSecond conclusion.\nThird conclusion.\n3\nTurn over\n*02* IB/M/Example/1234/1H',
 '3\nWe have decided to withdraw the question on this topic from this paper.\nMean mark (maximum mark)\n02.1 0.75 (1)\n02.2 0.25 (2)\nQuestion 2 1.00 (3)\n*03* IB/M/Example/1234/1H',
 '4\n0 3 A graph shows change over time.\n0 3 . 1 Complete the graph in Figure 3.\n[2 marks]\n*04* IB/M/Example/1234/1H',
 '5\nFigure 3\n0 3 . 2 Which vessel is shown?\n[1 mark]\nTick one box.\nA B C\n3\nEND OF QUESTIONS\n*05* IB/M/Example/1234/1H'
];
const scheme=[
 'Example mark scheme 1234/1H',
 '01.1 Example 1 AO1\n01.2 Example 2 AO2\nTotal 3',
 'We have decided to withdraw the question on this topic from this paper.\n02.1 0.75 (1)\n02.2 0.25 (2)\nQuestion 2 1.00 (3)',
 '03.1 Example 2 AO2\n32.1\n03.2 Example 1 AO1\nTotal 3'
];
test('boxed decimal labels, adjusted withdrawal total, multiple-choice text and figure continuation are preserved',()=>{
 const out=detectPaperParts(paper,scheme);
 assert.equal(out.uncertain,false,JSON.stringify(out.issues));
 assert.equal(out.declaredTotal,6);
 assert.deepEqual(out.withdrawnQuestions,['02']);
 assert.deepEqual(out.rows.map(q=>[q.question_number,q.marks_available]),[['01.1',1],['01.2',2],['03.1',2],['03.2',1]]);
 const mc=out.rows[1];assert.equal(mc.question_type,'mcq');assert.deepEqual(choiceOptions(mc.prompt).map(x=>x.text),['The first statement continues onto the next line.','Second conclusion.','Third conclusion.']);
 assert.deepEqual(choiceOptions(out.rows[3].prompt).map(x=>x.letter),['A','B','C']);
 assert.equal(out.rows[2].area.source_pages[1],5);
 assert.ok(out.rows.every(q=>q.expected_answer===''));
});
test('missing part, impossible withdrawal, incorrect scheme ID or unverifiable totals block automatic confirmation',()=>{
 const variations=[
  [paper.map((p,i)=>i===1?p.replace('0 1 . 1 Name a factor.\n[1 mark]\n',''):p),scheme],
  [paper.map((p,i)=>i===2?p.replace('Question 2 1.00 (3)','Question 2 1.00 (4)'):p),scheme],
  [paper.filter((_,i)=>i!==2),scheme],
  [paper,scheme.map(x=>x.replace('1234/1H','1234/2H'))],
  [paper,scheme.map((x,i)=>i===3?x.replace('Total 3','Total 4'):x)]
 ];
 for(const [p,s] of variations)assert.equal(detectPaperParts(p,s).uncertain,true);
});
