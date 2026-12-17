import test from 'node:test';
import assert from 'node:assert/strict';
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
