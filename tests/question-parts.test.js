import { test } from 'node:test';
import assert from 'node:assert/strict';
import { detectParts } from '../src/assessment-centre/questionParts.js';

test('keeps parent stems and non-consecutive Roman labels across lines', () => {
  const parts = detectParts('1 Plant cells\n(a) Use figure 2.\n(i) Identify A.\n(1)\n(ii) Explain its function. [2 marks]\n(iv) Draw it.\nV Describe it. [4]\n(b) Label B. (2)\n2 Describe water. [3]');
  assert.deepEqual(parts.map(p => p.question_number), ['1(a)(i)','1(a)(ii)','1(a)(iv)','1(a)(v)','1(b)','2']);
  assert.equal(parts[0].prompt, 'Plant cells\nUse figure 2.\nIdentify A.');
  assert.equal(parts[5].prompt, 'Describe water.');
  assert.deepEqual(parts.map(p => p.marks_available), [1,2,'',4,2,3]);
});
test('accepts compound and decimal labels, skips footers and never fills an answer key', () => {
  const parts = detectParts('Q1a(i) Name X. [1]\nII. Explain why. [2]\nPage 3\n02.1 Label Y.\nTurn over');
  assert.deepEqual(parts.map(p => p.question_number), ['1(a)(i)','1(a)(ii)','02.1']);
  assert.ok(parts.every(p => p.expected_answer === ''));
  assert.deepEqual(detectParts('Unnumbered paper'), []);
});
