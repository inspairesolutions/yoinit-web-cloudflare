import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ACTIVE_CATEGORIES, CATEGORIES, CSP, caracasIso, loadOpenMatches, parseOpenMatches, renderCategoryPage, renderHubPage } from '../functions/_lib/openMatches.js';
import { onRequest } from '../functions/partidas-de-padel/[[slug]].js';

// SEO: landings de partidas abiertas por categoria. node --test tests/
const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const ID = '123e4567-e89b-12d3-a456-426614174000';
const NOW = new Date('2026-10-01T12:00:00Z');
const mk = (over = {}) => ({
  id: ID, starts_at: '2030-10-08T23:00:00.000Z', ends_at: '2030-10-09T00:30:00.000Z',
  club: { name: 'Club Altamira', city: 'Caracas', state: 'Miranda' },
  category_min: 6, category_max: 7, slots_total: 4, slots_filled: 2, slots_left: 2,
  price_per_player_usd: 8.5, path: `/partidas/${ID}`, ...over,
});
const api = (matches) => ({ category: 7, generated_at: NOW.toISOString(), matches });
const ldBlocks = (html) => [...html.matchAll(/<script type="application\/ld\+json">(.*?)<\/script>/gs)].map((m) => JSON.parse(m[1]));
const jsonRes = (body, status = 200) => async () => new Response(JSON.stringify(body), { status });
const env = { OPEN_MATCHES_API_URL: 'https://x.supabase.co/functions/v1/public-open-matches', ASSETS: { fetch: async () => new Response('<html>404</html>') } };
const cat7 = ACTIVE_CATEGORIES.find((c) => c.slug === '7ma');

async function call(path, fetchStub, e = env) {
  const orig = globalThis.fetch;
  globalThis.fetch = fetchStub;
  try {
    const parts = path.split('/').filter(Boolean).slice(1);
    return await onRequest({ request: new Request(`https://yoinit.app${path}`), env: e, params: { slug: parts } });
  } finally {
    globalThis.fetch = orig;
  }
}

test('render con partidas: JSON-LD valido, fechas -04:00 y datos reales', () => {
  const ms = parseOpenMatches(api([mk()]), 7, NOW);
  const html = renderCategoryPage(cat7, ms);
  const [bc, faq, list] = ldBlocks(html);
  assert.deepEqual([bc['@type'], faq['@type'], list['@type']], ['BreadcrumbList', 'FAQPage', 'ItemList']);
  const ev = list.itemListElement[0].item;
  assert.equal(ev['@type'], 'SportsEvent');
  assert.equal(ev.startDate, '2030-10-08T19:00:00-04:00');
  assert.equal(ev.endDate, '2030-10-08T20:30:00-04:00');
  assert.equal(ev.eventStatus, 'https://schema.org/EventScheduled');
  assert.equal(ev.eventAttendanceMode, 'https://schema.org/OfflineEventAttendanceMode');
  assert.equal(ev.location.name, 'Club Altamira');
  assert.equal(ev.location.address.addressLocality, 'Caracas');
  assert.equal(ev.offers.price, '8.5');
  assert.equal(ev.offers.priceCurrency, 'USD');
  assert.equal(ev.offers.availability, 'https://schema.org/InStock');
  assert.equal(ev.offers.url, `https://yoinit.app/partidas/${ID}`);
  assert.equal(ev.organizer.name, 'YoinIt');
  assert.match(html, /19:00/);
  assert.match(html, /\$8,50 por jugador/);
  assert.match(html, new RegExp(`href="/partidas/${ID}"`));
  assert.match(html, /Faltan 2 jugadores de 4/);
  assert.equal((html.match(/<h1[\s>]/g) || []).length, 1);
});

test('concordancia: singular y plural en la landing', () => {
  const one = renderCategoryPage(cat7, parseOpenMatches(api([mk()]), 7, NOW));
  assert.match(one, /Hay 1 partida abierta que encaja con la 7ma categoría/);
  assert.doesNotMatch(one, /1 partida abierta que encajan/);
  assert.match(one, /1 partida abierta de pádel de 7ma/);
  const two = renderCategoryPage(cat7, parseOpenMatches(api([mk(), mk({ id: '123e4567-e89b-12d3-a456-426614174001' })]), 7, NOW));
  assert.match(two, /Hay 2 partidas abiertas que encajan con la 7ma categoría/);
  assert.match(two, /2 partidas abiertas de pádel de 7ma/);
});

test('nombre del evento segun el rango real de la partida', () => {
  const name = (over) => ldBlocks(renderCategoryPage(cat7, parseOpenMatches(api([mk(over)]), 7, NOW)))[2].itemListElement[0].item.name;
  assert.equal(name({ category_min: 7, category_max: 7 }), 'Partida de pádel de 7ma categoría en Club Altamira');
  assert.equal(name({ category_min: 6, category_max: 7 }), 'Partida de pádel de 6ta a 7ma categoría en Club Altamira');
  assert.equal(name({ category_min: 1, category_max: 7 }), 'Partida de pádel abierta a todos los niveles en Club Altamira');
  assert.equal(name({ category_min: null, category_max: null }), 'Partida de pádel de 7ma categoría en Club Altamira');
});

test('sin precio: el evento no lleva offers', () => {
  const ms = parseOpenMatches(api([mk({ price_per_player_usd: null })]), 7, NOW);
  const ev = ldBlocks(renderCategoryPage(cat7, ms))[2].itemListElement[0].item;
  assert.equal(ev.offers, undefined);
});

test('escape de HTML en club y ciudad, y JSON-LD no puede cerrar el script', () => {
  const evil = mk({ club: { name: 'Club <b>"A&B"</b></script><script>x', city: '<i>Cca</i>', state: null } });
  const html = renderCategoryPage(cat7, parseOpenMatches(api([evil]), 7, NOW));
  assert.doesNotMatch(html, /<b>|<i>Cca|<script>x/);
  assert.match(html, /Club &lt;b&gt;&quot;A&amp;B&quot;&lt;\/b&gt;/);
  assert.equal(ldBlocks(html)[2].itemListElement[0].item.location.name, 'Club <b>"A&B"</b></script><script>x');
});

test('parse descarta partidas invalidas, llenas, pasadas o de otra categoria', () => {
  const ms = parseOpenMatches(api([
    mk(), mk({ id: 'no-uuid' }), mk({ slots_left: 0 }), mk({ starts_at: '2026-09-01T00:00:00Z' }),
    mk({ category_min: 3, category_max: 4 }), mk({ club: null }), null,
  ]), 7, NOW);
  assert.equal(ms.length, 1);
  assert.equal(parseOpenMatches({}, 7, NOW), null);
});

test('estado vacio: 200, sin Events, sin partidas inventadas', async () => {
  const res = await call('/partidas-de-padel/7ma/', jsonRes(api([])));
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('Cache-Control'), 'public, max-age=0, s-maxage=120, stale-while-revalidate=300');
  const html = await res.text();
  assert.match(html, /Ahora no hay partidas abiertas/);
  assert.deepEqual(ldBlocks(html).map((b) => b['@type']), ['BreadcrumbList', 'FAQPage']);
  assert.doesNotMatch(html, /SportsEvent|pdp-card"/);
});

test('fallo de la API (500, red, timeout, sin URL): 200, estado vacio y cache corto', async () => {
  const cases = [jsonRes({}, 500), async () => { throw new Error('red'); }, jsonRes({ nope: 1 })];
  for (const stub of cases) {
    const res = await call('/partidas-de-padel/6ta/', stub);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('Cache-Control'), 'public, max-age=0, s-maxage=10');
    assert.match(await res.text(), /No pudimos cargar las partidas/);
  }
  const noUrl = await call('/partidas-de-padel/6ta/', jsonRes(api([])), { ...env, OPEN_MATCHES_API_URL: undefined });
  assert.equal(noUrl.headers.get('Cache-Control'), 'public, max-age=0, s-maxage=10');
  const slow = await loadOpenMatches(env, 7, { timeoutMs: 20, fetchImpl: (_u, { signal }) => new Promise((_, rej) => signal.addEventListener('abort', () => rej(new Error('abort')))) });
  assert.equal(slow.ok, false);
});

test('la llamada a la API lleva category y limit', async () => {
  let called;
  await call('/partidas-de-padel/5ta/', async (u) => { called = new URL(u); return new Response(JSON.stringify(api([]))); });
  assert.equal(called.searchParams.get('category'), '5');
  assert.equal(called.searchParams.get('limit'), '20');
});

test('categoria inexistente: 404 noindex; sin barra final: 301 a la canonica', async () => {
  for (const p of ['/partidas-de-padel/1ra/', '/partidas-de-padel/9na/', '/partidas-de-padel/5ta/otra/']) {
    const res = await call(p, jsonRes(api([])));
    assert.equal(res.status, 404, p);
    assert.equal(res.headers.get('X-Robots-Tag'), 'noindex');
  }
  const r = await call('/partidas-de-padel/5ta', jsonRes(api([])));
  assert.equal(r.status, 301);
  assert.equal(r.headers.get('Location'), '/partidas-de-padel/5ta/');
  assert.equal((await call('/partidas-de-padel', jsonRes(api([])))).headers.get('Location'), '/partidas-de-padel/');
});

test('titulo, canonical y descripcion unicos por categoria; indexables; lang es-VE', async () => {
  const seen = { title: new Set(), canonical: new Set(), desc: new Set() };
  for (const c of ACTIVE_CATEGORIES) {
    const res = await call(`/partidas-de-padel/${c.slug}/`, jsonRes(api([])));
    const html = await res.text();
    seen.title.add(html.match(/<title>(.*?)<\/title>/)[1]);
    seen.canonical.add(html.match(/rel="canonical" href="([^"]+)"/)[1]);
    seen.desc.add(html.match(/name="description" content="([^"]+)"/)[1]);
    assert.match(html, /<html lang="es-VE">/);
    assert.match(html, /<meta name="robots" content="index, follow">/);
    assert.match(html, new RegExp(`<link rel="canonical" href="https://yoinit.app/partidas-de-padel/${c.slug}/">`));
    assert.match(html, /property="og:title"/);
    assert.match(html, /name="twitter:card"/);
  }
  assert.equal(seen.title.size, ACTIVE_CATEGORIES.length);
  assert.equal(seen.canonical.size, ACTIVE_CATEGORIES.length);
  assert.equal(seen.desc.size, ACTIVE_CATEGORIES.length);
  const t7 = renderCategoryPage(cat7, []).match(/<title>(.*?)<\/title>/)[1];
  assert.equal(t7, 'Partidas de pádel de 7ma categoría en Caracas | YoinIt');
});

test('hub: enlaces y conteos, JSON-LD BreadcrumbList y WebPage', async () => {
  const res = await call('/partidas-de-padel/', async (u) => new Response(JSON.stringify(api(new URL(u).searchParams.get('category') === '5' ? [mk({ category_min: 5, category_max: 5 })] : []))));
  assert.equal(res.status, 200);
  const html = await res.text();
  assert.deepEqual(ldBlocks(html).map((b) => b['@type']), ['BreadcrumbList', 'WebPage']);
  for (const c of ACTIVE_CATEGORIES) assert.match(html, new RegExp(`href="/partidas-de-padel/${c.slug}/"`));
  assert.match(html, /1 partida abierta/);
  assert.match(html, /Ahora no hay partidas abiertas/);
  assert.match(renderHubPage({}), /5ta categoría/);
});

test('categorias: las activas tienen contenido propio y las inactivas no se publican', () => {
  for (const c of ACTIVE_CATEGORIES) for (const k of ['name', 'who', 'blurb', 'extra']) assert.ok(c[k] && c[k].length > (k === 'name' ? 3 : 20), `${c.slug}.${k}`);
  assert.equal(CATEGORIES.length, 7);
  assert.deepEqual(ACTIVE_CATEGORIES.map((c) => c.slug), ['5ta', '6ta', '7ma']);
  assert.equal(caracasIso(new Date('2026-10-09T03:59:00Z')), '2026-10-08T23:59:00-04:00');
});

test('sitemap, llms.txt, home y robots.txt', () => {
  const urls = ['', '5ta/', '6ta/', '7ma/'].map((s) => `https://yoinit.app/partidas-de-padel/${s}`);
  for (const u of urls) {
    assert.ok(read('sitemap.xml').includes(`<loc>${u}</loc>`), u);
    assert.ok(read('llms.txt').includes(u), u);
  }
  assert.match(read('index.html'), /href="\.\/partidas-de-padel\/"/);
  assert.doesNotMatch(read('robots.txt'), /Disallow: \/partidas(?!\/)/);
  assert.doesNotMatch(read('robots.txt'), /partidas-de-padel/);
});

test('cabeceras: CSP igual a la de /categorias/* y CSS sin hex sueltos', async () => {
  const headers = read('_headers');
  const block = headers.slice(headers.indexOf('/categorias/*'));
  assert.ok(block.includes(`Content-Security-Policy: ${CSP}`));
  const res = await call('/partidas-de-padel/5ta/', jsonRes(api([])));
  assert.equal(res.headers.get('Content-Security-Policy'), CSP);
  assert.equal(res.headers.get('X-Content-Type-Options'), 'nosniff');
  assert.doesNotMatch(read('assets/css/partidas-padel.css'), /#[0-9a-fA-F]{3,6}\b/);
});

test('cabecera movil: clase propia en hub y categorias y regla CSS acotada', async () => {
  const css = read('assets/css/partidas-padel.css');
  const hub = await (await call('/partidas-de-padel/', async () => new Response(JSON.stringify(api([]))))).text();
  assert.match(hub, /<header class="privacy-header pdp-header">/);
  assert.match(renderCategoryPage(cat7, []), /<header class="privacy-header pdp-header">/);
  assert.match(css, /\.pdp-header \.privacy-header__nav \{[^}]*flex: 1 1 100%/);
});

test('cada tarjeta Unirme lleva data-join-match y la categoria de la landing', () => {
  const ms = parseOpenMatches(api([mk(), mk({ id: '123e4567-e89b-12d3-a456-426614174001' })]), 7, NOW);
  const html = renderCategoryPage(cat7, ms);
  const links = html.match(/<a class="primary-button pdp-card__cta"[^>]*>/g) || [];
  assert.equal(links.length, 2);
  for (const l of links) assert.match(l, / data-join-match data-category="7ma"/);
});
