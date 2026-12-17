import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Writable } from 'node:stream';
import { r2Blobs } from '../api/_lib/assessmentCentreStore.js';
import { blob } from '../api/_lib/assessmentCentre.js';
import { draftFeedback } from '../api/_lib/centreFeedback.js';

test('signed JD Science PDF streams byte ranges and rejects swapped keys', async () => {
  const blobs = r2Blobs({ secretAccessKey: 'test', accessKeyId: 'test', bucket: 'test', account: 'test' });
  const url = await blobs.getUrl('assessments/files/example.pdf', { name: 'demo.pdf' });
  assert.match(url, /^\/api\/assessment-centre\?/);
  const query = Object.fromEntries(new URL(url, 'https://example.org').searchParams);
  const headers = {};
  let bytes = '';
  const res = new Writable({ write(chunk, _, done) { bytes += chunk; done(); } });
  res.setHeader = (k,v) => { headers[k] = v; };
  blobs.open = async (key, range) => {
    assert.equal(range, 'bytes=0-3');
    return new Response('%PDF', { status: 206, headers: { 'content-range': 'bytes 0-3/20' } });
  };
  const ctx = { store: { blobs }, query, req: { headers: { range: 'bytes=0-3' } }, res };
  await blob(ctx);
  assert.equal(res.statusCode, 206);
  assert.equal(headers['Content-Type'], 'application/pdf');
  assert.equal(bytes, '%PDF');
  query.key = 'assessments/files/scheme.pdf';
  await assert.rejects(blob(ctx), { status: 403 });
});

test('scheme review separates search and marking, rejects conflicts and excessive marks', async t => {
  process.env.CENTRE_AI_TEACHERS = 'test';
  process.env.OPENAI_API_KEY = 'stub';
  const input = {
    store: { blobs: { read: key => Buffer.from(key) } }, teacher: { id: 'test' },
    assessment: { exam_board: 'AQA', mark_scheme_url: 'r2:scheme.pdf', paper_url: 'r2:paper.pdf' },
    question: { question_number: '2', marks_available: 2 }, answer: { student_answer: 'unique pupil text' }, topic: 'osmosis',
  };
  const draft = { matched: true, mark: 1, reference: 'p2', evidence: 'one point', strength: 'Water identified', gap: 'Add direction', practice: 'Draw the gradient.' };
  const requests = [];
  t.mock.method(globalThis, 'fetch', async (_, options) => {
    requests.push(JSON.parse(options.body));
    return Response.json({ output: [{ content: [{ type: 'output_text', text: JSON.stringify(draft), annotations: [
      { type: 'url_citation', url: 'https://aqa.org.uk.fake.example' },
      { type: 'url_citation', url: 'https://www.aqa.org.uk/' },
    ] }] }] });
  });
  const result = await draftFeedback(input);
  assert.equal(result.source, 'https://www.aqa.org.uk/');
  assert.equal(requests[0].input[0].content.filter(x => x.type === 'input_file').length, 2);
  assert.equal(requests[0].tools, undefined);
  assert.doesNotMatch(JSON.stringify(requests[1]), /unique pupil|file_data/);
  draft.mark = 3;
  await assert.rejects(draftFeedback(input), { status: 422 });
  draft.mark = 1;
  draft.matched = false;
  await assert.rejects(draftFeedback(input), /Check the question/);
});
