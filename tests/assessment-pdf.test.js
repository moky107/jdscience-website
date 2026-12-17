import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Writable } from 'node:stream';
import { r2Blobs } from '../api/_lib/assessmentCentreStore.js';
import { blob } from '../api/_lib/assessmentCentre.js';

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
