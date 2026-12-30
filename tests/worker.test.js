import { test } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../server/worker.js';

const HOST = 'https://photos.example';
const BOOTH = 'https://prashantsmp.github.io';
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]);

function fakeEnv({ withinLimit = true } = {}) {
  const saved = new Map();
  return {
    saved,
    UPLOADS: { async limit() { return { success: withinLimit }; } },
    PHOTOS: {
      async put(id, value, options) { saved.set(id, { value, options }); },
      async get(id) { return saved.has(id) ? saved.get(id).value : null; }
    }
  };
}

function send(env, path, { method = 'GET', body, headers = {} } = {}) {
  const length = body ? { 'Content-Length': String(body.length) } : {};
  return worker.fetch(new Request(HOST + path, { method, body, headers: { ...length, ...headers } }), env);
}

function post(env, body, headers = {}) {
  return send(env, '/upload', { method: 'POST', body, headers: { Origin: BOOTH, ...headers } });
}

test('saves a JPEG for 24 hours and gives back a link that serves the same photo', async () => {
  const env = fakeEnv();

  const response = await post(env, JPEG);
  const { url } = await response.json();
  const id = url.split('/p/')[1];
  const photo = await send(env, '/photo/' + id);

  assert.equal(response.status, 201);
  assert.equal(response.headers.get('Access-Control-Allow-Origin'), BOOTH);
  assert.match(url, /^https:\/\/photos\.example\/p\/[A-Za-z0-9_-]{22}$/);
  assert.equal(env.saved.get(id).options.expirationTtl, 24 * 3600);
  assert.equal(photo.headers.get('Content-Type'), 'image/jpeg');
  assert.deepEqual(new Uint8Array(await photo.arrayBuffer()), JPEG);
});

test('every upload gets a different id', async () => {
  const env = fakeEnv();
  for (let i = 0; i < 50; i++) await post(env, JPEG);
  assert.equal(env.saved.size, 50);
});

test('rejects uploads that are not JPEG, too big, unsized or from another site', async () => {
  const env = fakeEnv();

  assert.equal((await post(env, new TextEncoder().encode('<html>hello</html>'))).status, 415);
  assert.equal((await post(env, JPEG, { 'Content-Length': String(5 * 1024 * 1024 + 1) })).status, 413);
  assert.equal((await send(env, '/upload', { method: 'POST', headers: { Origin: BOOTH } })).status, 411);
  assert.equal((await post(env, JPEG, { Origin: 'https://elsewhere.example' })).status, 403);
  assert.equal(env.saved.size, 0);
});

test('answers the browser permission check for the booth only', async () => {
  const ask = (origin) => send(fakeEnv(), '/upload', { method: 'OPTIONS', headers: { Origin: origin } });

  assert.equal((await ask(BOOTH)).status, 204);
  assert.equal((await ask('https://elsewhere.example')).status, 403);
});

test('refuses uploads over the rate limit without saving them', async () => {
  const env = fakeEnv({ withinLimit: false });

  assert.equal((await post(env, JPEG)).status, 429);
  assert.equal(env.saved.size, 0);
});

test('reports a storage failure so the booth can try again', async () => {
  const env = { ...fakeEnv(), PHOTOS: { async put() { throw new Error('daily limit'); } } };
  assert.equal((await post(env, JPEG)).status, 503);
});

test('unknown photos and any other address are not found', async () => {
  const paths = ['/', '/p/', '/p/short', '/photo/' + 'a'.repeat(22), '/photos'];
  for (const path of paths) assert.equal((await send(fakeEnv(), path)).status, 404, path);
});
