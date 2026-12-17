import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { getStore, resetStoreCache } from '../api/_lib/assessmentCentreStore.js';

const r2 = { R2_ACCOUNT_ID: '0123456789abcdef0123456789abcdef', R2_ACCESS_KEY_ID: 'id', R2_SECRET_ACCESS_KEY: 'secret' };
const pick = async env => { resetStoreCache(); return getStore(env); };

test('production uses the R2 store with simple teacher accounts and no banner', async () => {
  const store = await pick({ ...r2, VERCEL: '1', VERCEL_ENV: 'production' });
  assert.equal(store.mode, 'r2');
  assert.equal(store.auth, 'local');
  assert.equal(store.notice, '');
  assert.ok(store.secret && store.db && store.blobs);
});

test('ASSESSMENT_CENTRE_BACKEND and ASSESSMENT_CENTRE_STORE force a store', async () => {
  assert.equal((await pick({ ...r2, VERCEL: '1', VERCEL_ENV: 'preview', ASSESSMENT_CENTRE_BACKEND: 'r2' })).mode, 'r2');
  assert.equal((await pick({ ...r2, VERCEL: '1', VERCEL_ENV: 'production', ASSESSMENT_CENTRE_STORE: 'preview' })).mode, 'preview');
  assert.equal((await pick({ ASSESSMENT_CENTRE_STORE: 'local', ASSESSMENT_CENTRE_LOCAL_DIR: process.env.TMPDIR || '/tmp' })).mode, 'local');
});

test('production without R2 credentials reports unavailable rather than failing', async () => {
  const store = await pick({ VERCEL: '1', VERCEL_ENV: 'production' });
  assert.equal(store.mode, 'unavailable');
  assert.match(store.notice, /storage/i);
  resetStoreCache();
});


// Fake R2 S3 endpoint. Like Cloudflare when it compresses a JSON response, GET returns a weak ETag (W/"...")
// while conditional PUTs compare If-Match against the strong ETag, exactly as R2 does.
function fakeR2() {
  const objects = new Map(), realFetch = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    const req = input instanceof Request ? input : new Request(input, init);
    const url = new URL(req.url);
    if (!url.host.endsWith('.r2.cloudflarestorage.com')) return realFetch(input, init);
    const obj = objects.get(url.pathname);
    if (req.method === 'GET') return obj ? new Response(obj.body, { headers: { etag: `W/${obj.etag}`, 'content-type': 'application/json' } }) : new Response('', { status: 404 });
    if (req.method === 'PUT') {
      const ifMatch = req.headers.get('if-match'), ifNone = req.headers.get('if-none-match');
      if ((ifNone === '*' && obj) || (ifMatch && ifMatch !== obj?.etag)) return new Response('', { status: 412 });
      const body = await req.text(), etag = `"${createHash('md5').update(body).digest('hex')}"`;
      objects.set(url.pathname, { body, etag });
      return new Response('', { headers: { etag } });
    }
    return new Response('', { status: 405 });
  };
  return () => { globalThis.fetch = realFetch; };
}

test('R2 store keeps saving after the first write even when Cloudflare returns weak ETags', async () => {
  const restore = fakeR2();
  try {
    const { db } = await pick({ ...r2, VERCEL: '1', VERCEL_ENV: 'production' });
    const [teacher] = await db.insert('teachers', { email: 'teacher@example.com', name: 'Test' });
    const [assessment] = await db.insert('assessments', { teacher_id: teacher.id, title: 'Cells', access_code: 'ABC234' });
    await db.update('assessments', { id: assessment.id }, { title: 'Cells and transport' });
    // Optimistic locking still works: simultaneous writes are retried, not lost.
    await Promise.all(['Q1', 'Q2', 'Q3'].map((text, position) => db.insert('assessment_questions', { assessment_id: assessment.id, position, text })));
    assert.equal((await db.select('assessments', { id: assessment.id }))[0].title, 'Cells and transport');
    assert.equal((await db.select('assessment_questions', { assessment_id: assessment.id })).length, 3);
  } finally { restore(); resetStoreCache(); }
});
