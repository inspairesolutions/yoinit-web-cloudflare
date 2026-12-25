import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const script = (html) => html.match(/<script type="module">([\s\S]*?)<\/script>/)[1].replace(/^\s*\/\/.*$/gm, '');

test('landing /abrir: noindex, copy neutro, tiendas y boton para abrir la app', () => {
  const html = read('abrir.html');
  assert.match(html, /<meta name="robots" content="noindex, nofollow">/);
  assert.match(html, /<title>Abre YoinIt<\/title>/);
  assert.match(html, /<h1 class="partida-title">Sigue en la app<\/h1>/);
  assert.match(html, /<button type="button" class="primary-button partida-cta" data-action="open-app">Abrir YoinIt<\/button>/);
  assert.match(html, /data-store="ios"/);
  assert.match(html, /data-store="android"/);
  // Sirve a los cinco emails: nada propio de crear una partida.
  assert.doesNotMatch(html, /Arma tu partida|Crea tu partida|toca Crear/i);
  assert.doesNotMatch(html.replace(/<svg[\s\S]*?<\/svg>/g, ''), /#[0-9a-fA-F]{3,8}\b/);
});

test('/abrir abre la app con el mismo codigo que /crear', () => {
  const abrir = script(read('abrir.html'));
  assert.equal(abrir, script(read('crear.html')));
  assert.match(abrir, /var deepLink = 'com\.yoinit\.app:\/\/auth\/confirmed';/);
});

test('/abrir: fuera del sitemap y del AASA, cerrada en robots, sin _redirects y con la CSP de /crear', () => {
  assert.doesNotMatch(read('sitemap.xml'), /abrir/);
  assert.doesNotMatch(read('.well-known/apple-app-site-association'), /abrir/);
  assert.match(read('robots.txt'), /Disallow: \/abrir\n/);
  assert.doesNotMatch(read('_redirects'), /abrir/);
  const h = read('_headers');
  const csp = (route) => h.match(new RegExp(`^${route}\\n[^\\n]*\\n\\s+(Content-Security-Policy: [^\\n]+)`, 'm'))[1];
  assert.equal(csp('/abrir'), csp('/crear'));
});
