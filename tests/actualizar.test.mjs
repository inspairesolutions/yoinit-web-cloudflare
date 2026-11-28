import { test } from 'node:test';
import assert from 'node:assert/strict';
import { onRequest, storeFor, PLAY_URL, APP_STORE_URL } from '../functions/actualizar.js';

// /actualizar: redirección a la tienda según el dispositivo. node --test tests/
const ANDROID = 'Mozilla/5.0 (Linux; Android 14; SM-S918B) AppleWebKit/537.36 Chrome/124 Mobile Safari/537.36';
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 Version/17.5 Mobile/15E148 Safari/604.1';
const IPAD = 'Mozilla/5.0 (iPad; CPU OS 17_5 like Mac OS X) AppleWebKit/605.1.15 Version/17.5 Mobile/15E148 Safari/604.1';
const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/17.5 Safari/605.1.15';

const env = { ASSETS: { fetch: async () => new Response('<html>dos botones</html>', { status: 200, headers: { 'Content-Type': 'text/html' } }) } };
const call = (ua, method = 'GET', e = env) =>
  onRequest({ request: new Request('https://yoinit.app/actualizar', { method, headers: ua ? { 'user-agent': ua } : {} }), env: e });

test('storeFor: Android, iPhone, iPad y el resto', () => {
  assert.equal(storeFor(ANDROID), PLAY_URL);
  assert.equal(storeFor(IPHONE), APP_STORE_URL);
  assert.equal(storeFor(IPAD), APP_STORE_URL);
  assert.equal(storeFor(MAC), null);
  assert.equal(storeFor(''), null);
  assert.equal(storeFor(undefined), null);
});

test('Android redirige a Google Play, sin cachear', async () => {
  const res = await call(ANDROID);
  assert.equal(res.status, 302);
  assert.equal(res.headers.get('location'), PLAY_URL);
  assert.equal(res.headers.get('cache-control'), 'no-store');
  assert.match(res.headers.get('vary'), /User-Agent/i);
});

test('iPhone redirige al App Store', async () => {
  const res = await call(IPHONE);
  assert.equal(res.status, 302);
  assert.equal(res.headers.get('location'), APP_STORE_URL);
});

test('ordenador o sin user-agent: sirve la página con los dos botones', async () => {
  for (const ua of [MAC, '']) {
    const res = await call(ua);
    assert.equal(res.status, 200);
    assert.match(await res.text(), /dos botones/);
    assert.equal(res.headers.get('cache-control'), 'no-store');
  }
});

test('método no permitido: 405', async () => {
  const res = await call(ANDROID, 'POST');
  assert.equal(res.status, 405);
  assert.equal(res.headers.get('allow'), 'GET, HEAD');
});

test('actualizar.html enlaza a las dos tiendas', async () => {
  const { readFile } = await import('node:fs/promises');
  const html = await readFile(new URL('../actualizar.html', import.meta.url), 'utf8');
  assert.ok(html.includes(PLAY_URL));
  assert.ok(html.includes(APP_STORE_URL));
  assert.match(html, /noindex/);
});
