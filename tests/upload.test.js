import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { uploadPhoto } from '../public/js/upload.js';

const CONFIG = {
  uploadUrl: 'https://photos.example/upload', uploadTimeoutSeconds: 0.05, uploadTries: 3, uploadRetrySeconds: 0.01
};
const LINK = 'https://photos.example/p/abc';
const realFetch = globalThis.fetch;
const stay = () => true;

// Each step is a function returning (or throwing) what one fetch call gives.
function fakeFetch(steps) {
  const calls = { count: 0 };
  globalThis.fetch = async (url, options) => steps[Math.min(calls.count++, steps.length - 1)](options);
  return calls;
}
const ok = (url = LINK) => () => Response.json({ url }, { status: 201 });
const drop = () => { throw new TypeError('Failed to fetch'); };
const hang = (options) => new Promise((_, reject) => {
  options.signal.addEventListener('abort', () => reject(new Error('aborted')));
});

afterEach(() => { globalThis.fetch = realFetch; });

test('returns the link, retrying after a dropped connection and a hung request', async () => {
  const calls = fakeFetch([drop, hang, ok()]);
  assert.equal(await uploadPhoto(CONFIG, 'jpeg', stay), LINK);
  assert.equal(calls.count, 3);
});

test('gives up after the configured number of tries', async () => {
  const calls = fakeFetch([() => new Response('', { status: 503 })]);
  await assert.rejects(uploadPhoto(CONFIG, 'jpeg', stay), /503/);
  assert.equal(calls.count, 3);
});

test('stops retrying once the guest has left', async () => {
  const calls = fakeFetch([drop]);
  await assert.rejects(uploadPhoto(CONFIG, 'jpeg', () => false));
  assert.equal(calls.count, 1);
});

test('never turns a link to another site into a QR code', async () => {
  fakeFetch([ok('https://elsewhere.example/p/abc')]);
  await assert.rejects(uploadPhoto(CONFIG, 'jpeg', stay), /unexpected link/);
});
