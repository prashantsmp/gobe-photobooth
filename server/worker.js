// Photo download server (Cloudflare Worker + KV). The booth uploads a JPEG, the guest opens /p/<id>.
// Nothing lists photos, and KV deletes each one by itself after retentionHours.
import config from '../public/config.json' with { type: 'json' };
import { photoPage } from './page.js';

const MAX_BYTES = 5 * 1024 * 1024;
const ID_BYTES = 16; // 128 random bits = 22 base64url characters
const PHOTO_PATH = /^\/(p|photo)\/([A-Za-z0-9_-]{22})$/;
const BOOTH_ORIGINS = ['https://prashantsmp.github.io', 'http://localhost:3100'];

function newId() {
  const bytes = crypto.getRandomValues(new Uint8Array(ID_BYTES));
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '');
}

function isJpeg(bytes) {
  return bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
}

function reply(status, body, origin) {
  return Response.json(body, {
    status,
    headers: { 'Access-Control-Allow-Origin': origin, Vary: 'Origin', 'Cache-Control': 'no-store' }
  });
}

async function upload(request, env, origin) {
  // The Origin check stops other websites, not scripts, so also cap how fast one address can upload.
  const { success } = await env.UPLOADS.limit({ key: request.headers.get('CF-Connecting-IP') || 'unknown' });
  if (!success) return reply(429, { error: 'Too many uploads, wait a minute' }, origin);

  // The runtime holds the body to this length, so checking it first keeps memory use bounded.
  const length = Number(request.headers.get('Content-Length'));
  if (!length) return reply(411, { error: 'Content-Length is required' }, origin);
  if (length > MAX_BYTES) return reply(413, { error: 'Photo is larger than 5 MB' }, origin);

  const photo = await request.arrayBuffer();
  if (!isJpeg(new Uint8Array(photo))) return reply(415, { error: 'Only JPEG photos are accepted' }, origin);

  const id = newId();
  try {
    await env.PHOTOS.put(id, photo, { expirationTtl: config.retentionHours * 3600 });
  } catch (err) {
    console.error(JSON.stringify({ event: 'save_failed', message: err.message })); // never log the id
    return reply(503, { error: 'Could not save the photo, try again' }, origin);
  }
  return reply(201, { url: new URL('/p/' + id, request.url).href }, origin);
}

async function photo(id, env) {
  const body = await env.PHOTOS.get(id, 'stream');
  if (!body) return new Response('Not found', { status: 404, headers: { 'Cache-Control': 'no-store' } });
  return new Response(body, {
    headers: {
      'Content-Type': 'image/jpeg',
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'private, no-store',
      'X-Robots-Tag': 'noindex'
    }
  });
}

export default {
  async fetch(request, env) {
    const path = new URL(request.url).pathname;

    if (path === '/upload') {
      const origin = request.headers.get('Origin');
      if (!BOOTH_ORIGINS.includes(origin)) return new Response('Forbidden', { status: 403 });
      if (request.method === 'OPTIONS') {
        return new Response(null, {
          status: 204,
          headers: {
            'Access-Control-Allow-Origin': origin,
            'Access-Control-Allow-Methods': 'POST',
            'Access-Control-Allow-Headers': 'Content-Type',
            'Access-Control-Max-Age': '86400',
            Vary: 'Origin'
          }
        });
      }
      if (request.method === 'POST') return upload(request, env, origin);
      return reply(405, { error: 'Use POST' }, origin);
    }

    const match = path.match(PHOTO_PATH);
    if (!match || request.method !== 'GET') return new Response('Not found', { status: 404 });
    return match[1] === 'p' ? photoPage(config.retentionHours) : photo(match[2], env);
  }
};
