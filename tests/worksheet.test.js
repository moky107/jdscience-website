import test from 'node:test';
import assert from 'node:assert/strict';
import {blankSheet,fromScheme,worksheetDocument} from '../src/assessment/worksheet.js';
import {demoScheme} from '../src/assessment/engine.js';

test('the student copy contains only questions and marks from the scheme',()=>{
  const source=demoScheme();
  source.questions[0].feedback='Private note';
  const sheet=fromScheme(source);
  const doc=worksheetDocument(sheet);
  const json=JSON.stringify(doc);
  assert.match(json,/Name the gas/);
  assert.match(json,/1 mark/);
  assert.doesNotMatch(json,/carbon dioxide|CO₂|Private note|criteria|accepted answers/i);
  sheet.questions[0].prompt='Edited';
  assert.notEqual(source.questions[0].prompt,'Edited');
});
test('a worksheet needs no marking scheme and can omit lines and marks',()=>{
  const sheet=blankSheet();
  assert.throws(()=>worksheetDocument(sheet),/title/);
  sheet.title='Physics';
  assert.throws(()=>worksheetDocument(sheet),/question 1/);
  sheet.questions[0]={prompt:'Draw the circuit.',marks:'',lines:0};
  const doc=worksheetDocument(sheet);
  assert.equal(doc.pageSize,'A4');
  assert.equal(doc.content.at(-1).stack.length,2);
  assert.doesNotMatch(JSON.stringify(doc.content),/marks/);
  sheet.questions[0].marks=-1;
  assert.throws(()=>worksheetDocument(sheet),/marks/);
});
