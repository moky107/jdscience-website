import test from 'node:test';
import assert from 'node:assert/strict';
import { scannedCode } from '../src/assessment-centre/scanCode.js';

test('learner scanner accepts JD Science join links and six-character codes only', () => {
  const read = value => scannedCode(value, 'https://preview.example');
  const path = '/assessment-centre/join?code=ABC123';
  for (const origin of ['https://www.jdscience.co.uk', 'https://jdscience.co.uk', 'https://preview.example']) {
    assert.equal(read(origin + path), 'ABC123');
  }
  assert.equal(read('abc123'), 'ABC123');
  for (const bad of ['https://other.example' + path, 'https://jdscience.co.uk/?code=ABC123', 'ABC1234', 'javascript:alert(1)', '']) {
    assert.equal(read(bad), null);
  }
});
