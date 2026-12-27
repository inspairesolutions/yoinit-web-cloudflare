import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CSP as OPEN_CSP } from '../functions/_lib/openMatches.js';
import { isValidSlug, loadDirectory, loadLive, loadProfile, normalizePhone, parseDirectory, parseLive, parseProfile } from '../functions/_lib/clubData.js';
import {
  CSP, categoryBadge, hoursSummary, openStatus, openingSpec, pageDescription, pageTitle, renderClubPage, renderGone,
  renderIntermediate, renderNotFound, renderUnavailable, trimTo, validAction,
} from '../functions/_lib/clubPage.js';
import { onRequest } from '../functions/clubes/[[path]].js';
import { onRequest as imgRequest, upstreamUrl } from '../functions/img/clubes/[[path]].js';
import { clubIntent, clubPlayUrl, clubUtm, dialogText, platformOf, qrTarget } from '../assets/js/club-landing-logic.js';
import { qrSvg } from '../assets/js/club-qr.js';
import { clubCtaParams } from '../assets/js/ga4-logic.js';
import { clubScheduleParams } from '../assets/js/meta-pixel-logic.js';
import * as fx from './fixtures/club-pages.mjs';

// Landing por club (/clubes/<slug>/): node --test tests/
const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const NOW = fx.NOW;
const clone = (o) => JSON.parse(JSON.stringify(o));
const ldBlocks = (html) => [...html.matchAll(/<script type="application\/ld\+json">(.*?)<\/script>/gs)].map((m) => JSON.parse(m[1]));
const text = (html) => html.replace(/<script[\s\S]*?<\/script>/g, '').replace(/<svg[\s\S]*?<\/svg>/g, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
const active = () => parseProfile(clone(fx.activeProfile));
const activeLive = () => parseLive(clone(fx.activeLive), NOW);

// API falsa: por slug y parte.
function api(table, { calls = [] } = {}) {
  return async (url, init) => {
    const u = new URL(url);
    if (u.searchParams.get('list') === 'directory') {
      calls.push({ list: 'directory', key: init?.headers?.['x-yoinit-web'] });
      return table.__directory === undefined || table.__directory === 'boom' ? new Response('{}', { status: 500 }) : new Response(JSON.stringify(table.__directory), { status: 200 });
    }
    calls.push({ slug: u.searchParams.get('slug'), part: u.searchParams.get('part'), key: init?.headers?.['x-yoinit-web'] });
    const entry = table[u.searchParams.get('slug')];
    const body = entry?.[u.searchParams.get('part')];
    if (body === undefined) return new Response('{}', { status: 500 });
    if (body === 'boom') return new Response('{}', { status: 500 });
    return new Response(JSON.stringify(body), { status: 200 });
  };
}
const env = { CLUB_PAGE_API_URL: 'https://x.supabase.co/functions/v1/public-club-page', CLUB_PAGE_API_KEY: 'k', ASSETS: { fetch: async () => new Response('x') } };
const TABLE = {
  __directory: fx.directory,
  'ccs-padel-club': { profile: fx.activeProfile, live: fx.activeLive },
  'canchas-el-cafetal': { profile: fx.unclaimedProfile, live: fx.unclaimedLive },
  'valle-arriba-athletic-club': { profile: fx.privateProfile, live: fx.privateLive },
  'padel-las-mercedes': { profile: fx.goneProfile },
  'no-existe': { profile: fx.notFoundProfile },
  'viejo-slug': { profile: fx.redirectProfile },
  'club-roto': { profile: 'boom' },
  'live-roto': { profile: { ...fx.activeProfile, slug: 'live-roto' }, live: 'boom' },
};
async function call(path, e = env, table = TABLE) {
  const orig = globalThis.fetch;
  globalThis.fetch = api(table);
  try {
    const parts = path.split('?')[0].split('/').filter(Boolean).slice(1);
    return await onRequest({ request: new Request(`https://yoinit.app${path}`), env: e, params: { path: parts } });
  } finally {
    globalThis.fetch = orig;
  }
}

// ---------------------------------------------------------------- contrato y validacion

test('parseProfile: copia solo la lista cerrada y normaliza telefonos y fotos', () => {
  const p = active();
  assert.equal(p.state, 'ok');
  assert.equal(p.club.phone, '+584121234567');
  assert.equal(p.club.whatsapp, '+584141234567');
  assert.equal(p.club.photos.length, 8);
  assert.deepEqual(p.page.amenities, ['estacionamiento', 'vestuarios', 'cafetin', 'venta_pelotas', 'iluminacion']);
  assert.equal(p.indexable, true);
  assert.equal(p.page.showAvailability, true);
  // campos fuera de la lista cerrada (la forma real no los trae; si algun dia llegan, se ignoran)
  const h = parseProfile(clone(fx.hostileProfile));
  for (const s of ['payout', 'ES00-SECRETA', 'created_by', 'internal_id', 'no-debe-salir', 'inventado']) assert.equal(JSON.stringify(h).includes(s), false, s);
  assert.equal(h.club.id, undefined);
  assert.deepEqual(h.page.amenities, p.page.amenities);
});

test('parseProfile: indexable se deriva de state y kind (la API real siempre manda true, pero la web no depende de el)', () => {
  for (const kind of ['active', 'unclaimed', 'private']) {
    const raw = clone(fx.activeProfile);
    raw.kind = kind;
    delete raw.indexable;
    assert.equal(parseProfile(raw).indexable, true, kind);
  }
  const off = clone(fx.activeProfile);
  off.indexable = false;
  assert.equal(parseProfile(off).indexable, false, 'un false explicito manda');
  // los estados que no son ok nunca llegan a pintar index
  for (const raw of [fx.goneProfile, fx.notFoundProfile, fx.redirectProfile]) assert.equal(parseProfile(clone(raw)).indexable, undefined);
});

test('parseProfile: ambiguedades se leen de forma conservadora', () => {
  const raw = clone(fx.activeProfile);
  delete raw.page.show_availability;
  raw.club.photos = ['https://evil.example/x.jpg', 'club-photos/a/b.jpg', ...raw.club.photos];
  raw.club.phone = '12345';
  const p = parseProfile(raw);
  assert.equal(p.page.showAvailability, false);
  assert.equal(p.club.photos.length, 8);
  assert.equal(p.club.phone, null);
  assert.equal(parseProfile({ state: 'ok', slug: 'x', kind: 'active', club: { name: 'A' } }), null);
  assert.equal(parseProfile({ state: 'ok', slug: 'ccs-padel-club', kind: 'raro', club: { name: 'A' } }), null);
  assert.equal(parseProfile({ state: 'redirect', slug: 'Mal Slug' }), null);
  assert.equal(parseProfile(null), null);
  assert.equal(parseProfile({ state: 'quien-sabe' }), null);
});

test('parseLive: descarta lo que no encaja, ordena y recorta', () => {
  const raw = clone(fx.hostileLive);
  raw.days.push({ date: 'mañana', slots: [] }, null);
  raw.days[0].slots.push({ start: '25:00', courts_free: 1 }, { start: '19:00', courts_free: 9 }, { start: '23:00', courts_free: 0 });
  raw.matches.push({ id: 'no-uuid', starts_at: '2030-01-01T00:00:00Z', slots_total: 4, slots_left: 1 }, { ...raw.matches[0], id: '323e4567-e89b-12d3-a456-426614174009', starts_at: '2020-01-01T00:00:00Z' }, { ...raw.matches[0], id: '323e4567-e89b-12d3-a456-42661417400a', slots_left: 0 });
  raw.events.push({ ...raw.events[0], kind: 'raro' });
  const l = parseLive(raw, NOW);
  assert.equal(l.days.length, 7);
  assert.deepEqual(l.days[0].slots.map((s) => s.start), ['19:00', '20:30', '21:00', '22:00']);
  assert.equal(l.matches.length, 2);
  assert.equal(l.events.length, 1);
  assert.equal(JSON.stringify(l).includes('Pedro'), false);
  assert.equal(JSON.stringify(l).includes('secreto'), false);
  assert.equal(parseLive('x'), null);
  assert.equal(parseLive({ state: 'not_found' }, NOW), null, 'live de un club ya no visible');
});

test('slugs: formato y palabras reservadas', () => {
  assert.equal(isValidSlug('ccs-padel-club'), true);
  for (const s of ['CCS', 'a', 'a--b', '-a', 'a b', 'clubes', 'reservar', 'x'.repeat(61), '../etc', 'ñandu', null]) assert.equal(isValidSlug(s), false, String(s));
  assert.equal(normalizePhone('0414-123.4567'), '+584141234567');
  assert.equal(normalizePhone('+58 212 555 1234'), '+582125551234');
  assert.equal(normalizePhone('+1 305 555 0000'), null);
});

test('carga: cabecera secreta, timeout, cache y errores', async () => {
  const calls = [];
  const f = api(TABLE, { calls });
  const store = new Map();
  const cache = { match: async (r) => store.get(r.url)?.clone(), put: async (r, res) => { store.set(r.url, res); } };
  const a = await loadProfile(env, 'ccs-padel-club', { fetchImpl: f, cache });
  const b = await loadProfile(env, 'ccs-padel-club', { fetchImpl: f, cache });
  assert.equal(a.ok && b.ok, true);
  assert.equal(calls.length, 1, 'la segunda sale de cache');
  assert.equal(calls[0].key, 'k');
  assert.equal((await loadProfile({}, 'ccs-padel-club', { fetchImpl: f })).ok, false, 'sin variables');
  assert.equal((await loadProfile(env, 'club-roto', { fetchImpl: f })).ok, false);
  assert.equal((await loadLive(env, 'ccs-padel-club', { fetchImpl: f, now: NOW })).ok, true);
  const slow = (url, init) => new Promise((_, rej) => init.signal.addEventListener('abort', () => rej(new Error('abort'))));
  assert.equal((await loadProfile(env, 'ccs-padel-club', { fetchImpl: slow, timeoutMs: 20 })).ok, false);
});

// ---------------------------------------------------------------- render por estado

test('partida con precio por jugador (la API real hoy manda null; si llega, se pinta)', () => {
  const html = renderClubPage(active(), parseLive(clone(fx.hostileLive), NOW), { now: NOW });
  assert.ok(text(html).includes('Cancha 1 · $8 por jugador'));
  assert.equal(text(renderClubPage(active(), activeLive(), { now: NOW })).includes('por jugador'), false);
});

test('club activo: HTML completo, un h1, canonical, index y secciones', () => {
  const html = renderClubPage(active(), activeLive(), { now: NOW });
  assert.match(html, /<link rel="canonical" href="https:\/\/yoinit\.app\/clubes\/ccs-padel-club\/">/);
  assert.match(html, /<meta name="robots" content="index, follow, max-image-preview:large">/);
  assert.equal((html.match(/<h1[\s>]/g) || []).length, 1);
  assert.match(html, /<html lang="es-VE">/);
  const t = text(html);
  for (const s of ['Reservar cancha', 'Cómo llegar', 'Horas libres', 'Partidas abiertas aquí', 'Clases y torneos', 'Fotos', 'El club', 'Contacto', 'Horario de apertura', 'Preguntas frecuentes', 'Reserva y arma partida desde la app', 'Desde $20 la hora', 'Hoy', 'Mañana', 'jue 10', 'vie 11 · lleno', 'lun 14 · cerrado', 'Faltan 2 de 4', 'Falta 1 de 4', 'Cat 5-6', 'Cat 4', 'Partida amistosa', 'Partida competitiva', 'Cancha 1', 'Quedan 4 plazas', 'Con Andrés M.', 'Ver las 8 fotos', 'Actualizado a las 18:42. La cancha se confirma al reservar en la app.', 'Ver más partidas de pádel en Caracas', '4 canchas de pádel', '2 techadas · 2 al aire libre', 'Este día no queda cancha libre. Mira otro día o únete a una partida.', 'El club no abre este día.']) {
    assert.ok(t.includes(s), s);
  }
  assert.doesNotMatch(t, /!/);
  // las 7 jornadas estan en el HTML inicial (sin JS)
  assert.equal((html.match(/id="dia-2026-12-\d\d"/g) || []).length, 7);
  assert.match(html, /href="\/clubes\/ccs-padel-club\/reservar\/\?fecha=2026-12-08&amp;hora=19:00"/);
  assert.match(html, /aria-label="19:00 2 canchas libres, reservar el martes 8 de diciembre"/);
  assert.match(html, /href="\/partidas\/123e4567-e89b-12d3-a456-426614174000"/);
  assert.match(html, /<span class="cl-qr" role="img"/);
  // sin hex sueltos ni emoji en el HTML
  assert.doesNotMatch(html.replace(/<symbol[\s\S]*?<\/symbol>/g, ''), /style="[^"]*#[0-9a-f]{3,6}/i);
});

test('club activo: slots por franja y "Ver n horas mas" cuando pasan de 8', () => {
  const html = renderClubPage(active(), activeLive(), { now: NOW });
  const day = html.match(/id="dia-2026-12-09"[\s\S]*?(?=id="dia-2026-12-10")/)[0];
  assert.match(day, />Mañana<\/span>/);
  assert.match(day, />Tarde<\/span>/);
  assert.match(day, />Noche<\/span>/);
  assert.match(day, /Ver 1 hora más/);
  assert.match(day, /15 horas libres · desde \$20 la hora/);
});

test('club sin reclamar: ficha basica, CTA propio, sin horas ni eventos ni precio', () => {
  const p = parseProfile(clone(fx.unclaimedProfile));
  // forma real (vivo vacio) y vivo hostil (dias y eventos que no le corresponden)
  for (const lv of [fx.unclaimedLive, fx.hostileUnclaimedLive]) {
    const x = text(renderClubPage(p, parseLive(clone(lv), NOW), { now: NOW }));
    assert.equal(x.includes('Próximos 7 días') || x.includes('No debe salir'), false);
  }
  const html = renderClubPage(p, parseLive(clone(fx.hostileUnclaimedLive), NOW), { now: NOW });
  const t = text(html);
  assert.match(html, /<meta name="robots" content="index, follow/);
  assert.ok(t.includes('Todavía no reserva por YoinIt'));
  assert.ok(t.includes('Crear partida aquí'));
  assert.ok(t.includes('¿Este club es tuyo?') && t.includes('Quiero gestionarlo'));
  assert.ok(t.includes('Ahora no hay partidas abiertas aquí. Arma una y que el resto se apunte.'));
  assert.equal(t.includes('Próximos 7 días'), false);
  assert.equal(t.includes('No debe salir'), false);
  assert.equal(html.includes('cl-price'), false);
  assert.equal(t.includes('Reservar cancha'), false);
  assert.match(html, /href="\/clubes\/canchas-el-cafetal\/crear\/"/);
  assert.match(pageTitle(p), /^Canchas El Cafetal en Caracas \| YoinIt$/);
  assert.match(pageDescription(p), /^Canchas El Cafetal en Caracas: cómo llegar, partidas abiertas/);
});

test('club privado listado: sin canchas, precios, horas libres, partidas ni eventos', () => {
  // forma real y variante hostil (con canchas, precios y vivo que no le corresponden)
  const p = parseProfile(clone(fx.hostilePrivateProfile));
  const html = renderClubPage(p, parseLive(clone(fx.hostilePrivateLive), NOW), { now: NOW });
  const t = text(html);
  const real = text(renderClubPage(parseProfile(clone(fx.privateProfile)), parseLive(clone(fx.privateLive), NOW), { now: NOW }));
  for (const s of ['Próximos 7 días', 'Partidas abiertas', '$40', '5 canchas']) assert.equal(real.includes(s), false, `real: ${s}`);
  assert.ok(t.includes('Club privado') && t.includes('Pedir acceso en la app'));
  assert.ok(t.includes('Este club es solo para socios. Si eres socio, pídele al club tu enlace de acceso o pide acceso desde la app.'));
  for (const s of ['Próximos 7 días', 'Partidas abiertas', 'Clases y torneos', '$40', '$60', '5 canchas']) assert.equal(t.includes(s), false, s);
  assert.ok(t.includes('¿Puedo jugar si no soy socio?'));
  assert.match(pageTitle(p), /club privado en Caracas/);
  assert.equal(ldBlocks(html)[0].priceRange, undefined);
  assert.equal(ldBlocks(html).some((b) => b['@type'] === 'SportsEvent'), false);
});

test('club privado: aviso con candado y pill Privado, descargas, sin reservar/crear/oferta, JSON-LD válido', () => {
  const html = renderClubPage(parseProfile(clone(fx.privateProfile)), parseLive(clone(fx.privateLive), NOW), { now: NOW });
  const t = text(html);
  assert.match(html, /<section class="cl-sec" id="solo-socios"[\s\S]*?class="cl-tag">Privado<\/span>[\s\S]*?data-store="ios"[\s\S]*?data-store="android"/);
  assert.match(html, /id="solo-socios"[\s\S]*?<svg/);
  assert.equal((html.match(/data-store="ios"/g) || []).length, 1, 'una sola franja de descarga');
  for (const s of ['Reservar cancha', 'Crear partida', 'Reserva y arma partida', 'Horas libres', 'Ver horas libres', 'Clases y torneos']) assert.equal(t.includes(s), false, s);
  assert.equal(/data-club-cta="(reservar|crear|reservar_hora)"/.test(html), false);
  assert.ok(t.includes('Pedir acceso en la app') && t.includes('Cómo llegar') && t.includes('Horario de apertura'));
  const ld = ldBlocks(html);
  assert.equal(ld[0].priceRange, undefined);
  assert.equal(JSON.stringify(ld).includes('Offer'), false);
  assert.equal(JSON.stringify(ld).includes('reserv'), false);
  assert.match(html, /name="robots" content="index, follow/);
  assert.equal(pageDescription(parseProfile(clone(fx.privateProfile))).includes('Reserva'), false);
});

test('club normal: la landing no lleva el aviso de privado', () => {
  const html = renderClubPage(active(), activeLive(), { now: NOW });
  assert.equal(html.includes('solo-socios'), false);
  assert.equal(html.includes('cl-priv'), false);
  assert.ok(html.includes('id="app"'));
});

test('directorio con privados mezclados: etiqueta, sin precio ni canchas, textos de ciudad y sitemap', async () => {
  const d = clone(fx.directory);
  d.clubs[2].kind = 'private';
  const html = await dirHtml(d);
  const t = text(html);
  const card = html.match(/<li[^>]*><a class="cl-dc" href="\/clubes\/valle-arriba-athletic-club\/">[\s\S]*?<\/li>/)[0];
  assert.match(card, /cl-dtag">[\s\S]*?Club privado/);
  assert.ok(text(card).includes('Solo socios'));
  assert.equal(/cl-dprice|cancha|Desde/.test(card), false);
  // Caracas: 1 reservable de 3 (con un sin reclamar y un privado sin precio)
  assert.ok(t.includes('1 reserva por YoinIt, desde $20 la hora'));
  // solo privados: sin frase de reserva ni precio global
  const only = clone(fx.directory);
  only.clubs = [{ ...only.clubs[2], kind: 'private' }];
  const o = await dirHtml(only);
  const ot = text(o);
  assert.ok(ot.includes('1 club de pádel en Caracas, Miranda.'));
  assert.equal(/reserva(n)? por YoinIt desde|Desde \$/.test(ot), false);
  assert.equal(o.includes('cl-dstats') && /<dt>Desde<\/dt>/.test(o), false);
  assert.match(o, /name="robots" content="index, follow/);
  const { renderSitemap } = await import('../functions/_lib/clubPage.js');
  assert.ok(renderSitemap(parseDirectory(only)).includes('/clubes/valle-arriba-athletic-club/'));
});

test('horas apagadas por el club: tabla de horario y "Ver horas libres en la app"', () => {
  const raw = clone(fx.activeProfile);
  raw.page.show_availability = false;
  const html = renderClubPage(parseProfile(raw), activeLive(), { now: NOW });
  const t = text(html);
  assert.equal(t.includes('Próximos 7 días'), false);
  assert.ok(t.includes('Horario de apertura') && t.includes('Ver horas libres en la app'));
  assert.equal((html.match(/class="cl-hours"/g) || []).length, 1);
});

test('fallo de la parte viva: estados de error en las secciones y pagina completa', () => {
  const html = renderClubPage(active(), null, { liveOk: false, now: NOW });
  const t = text(html);
  assert.ok(t.includes('No pudimos cargar las horas libres ahora. En la app las ves al momento.'));
  assert.ok(t.includes('No pudimos cargar las partidas ahora. Vuelve en un rato.'));
  assert.ok(t.includes('El club') && t.includes('Cómo llegar'));
});

test('sin fotos: patron de cancha y sin seccion de fotos; una foto: sin galeria', () => {
  const raw = clone(fx.activeProfile);
  raw.club.photos = [];
  const html = renderClubPage(parseProfile(raw), activeLive(), { now: NOW });
  assert.match(html, /class="cl-ph"/);
  assert.doesNotMatch(html, /id="fotos"/);
  assert.doesNotMatch(text(html), /sin fotos/i);
  assert.match(html, /og:image" content="https:\/\/yoinit\.app\/assets\/images\/og-yoinit-1200x630\.png"/);
  raw.club.photos = [fx.activeProfile.club.photos[0]];
  assert.doesNotMatch(renderClubPage(parseProfile(raw), activeLive(), { now: NOW }), /id="fotos"/);
});

test('portada: imagen con srcset, dimensiones, prioridad alta y sin lazy; el resto lazy', () => {
  const html = renderClubPage(active(), activeLive(), { now: NOW });
  const hero = html.match(/<img[^>]*fetchpriority="high"[^>]*>/)[0];
  assert.match(hero, /srcset="[^"]*480w[^"]*800w[^"]*1200w"/);
  assert.match(hero, /width="1200" height="900"/);
  assert.doesNotMatch(hero, /loading="lazy"/);
  const others = [...html.matchAll(/<img[^>]*src="\/img\/clubes[^>]*>/g)].map((m) => m[0]).filter((s) => !s.includes('fetchpriority'));
  assert.ok(others.length > 3);
  for (const o of others) assert.match(o, /loading="lazy"/);
  assert.match(html, /og:image" content="https:\/\/yoinit\.app\/img\/clubes\/[^"]+\?w=1200"/);
  assert.match(html, /og:image:alt" content="CCS Pádel Club, Caracas"/);
  assert.match(html, /place:location:latitude" content="10\.4969"/);
});

// ---------------------------------------------------------------- privacidad y escapado

test('campos prohibidos y datos de personas ausentes del HTML', () => {
  const html = renderClubPage(parseProfile(clone(fx.hostileProfile)), parseLive(clone(fx.hostileLive), NOW), { now: NOW });
  for (const s of ['payout', 'ES00-SECRETA', 'created_by', 'user-uuid', 'Pedro', 'players', 'Ana', 'secreto', 'internal_id', 'no-debe-salir', fx.CLUB_ID + '"', 'inventado', 'is_seeded', 'avatar']) {
    assert.equal(html.includes(s), false, s);
  }
  // el id del club solo puede aparecer dentro de rutas de foto (/img/clubes/<id>/...)
  for (const m of html.matchAll(new RegExp(fx.CLUB_ID, 'g'))) assert.equal(html.slice(m.index - 12, m.index), '/img/clubes/');
});

test('escapado: nombre, descripcion, direccion, frase, cancha y evento con HTML hostil', () => {
  const raw = clone(fx.activeProfile);
  const evil = '<script>alert(1)</script>"\'&';
  raw.club.name = `Club ${evil}`;
  raw.club.description = evil;
  raw.club.address = evil;
  raw.club.city = evil;
  raw.page.tagline = `Frase larga ${evil}`;
  const live = clone(fx.activeLive);
  live.matches[0].court_name = evil;
  live.events[0].title = evil;
  live.events[0].instructor_name = evil;
  live.events[0].description_excerpt = evil;
  const html = renderClubPage(parseProfile(raw), parseLive(live, NOW), { now: NOW });
  assert.equal(html.includes('<script>alert(1)'), false);
  assert.equal((html.match(/<script>/g) || []).length, 1, 'solo el script propio de la clase cl-js');
  assert.match(html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  // el JSON-LD escapa < > & y sigue siendo JSON valido
  const ld = html.match(/<script type="application\/ld\+json">(.*?)<\/script>/gs).join('');
  assert.equal(ld.includes('<script>alert'), false);
  assert.equal(ldBlocks(html)[0].name, `Club ${evil}`);
  // instagram: solo desde un handle validado
  raw.page.instagram = 'x"><script>';
  assert.doesNotMatch(renderClubPage(parseProfile(raw), null, { liveOk: false, now: NOW }), /instagram\.com/);
});

// ---------------------------------------------------------------- SEO

test('JSON-LD: tipos, campos y valores del club activo', () => {
  const html = renderClubPage(active(), activeLive(), { now: NOW });
  const blocks = ldBlocks(html);
  assert.deepEqual(blocks.map((b) => b['@type']), ['SportsActivityLocation', 'SportsEvent', 'BreadcrumbList', 'FAQPage']);
  const club = blocks[0];
  assert.equal(club['@id'], 'https://yoinit.app/clubes/ccs-padel-club/#club');
  assert.equal(club.name, 'CCS Pádel Club');
  assert.equal(club.telephone, '+584121234567');
  assert.deepEqual(club.address, { '@type': 'PostalAddress', streetAddress: 'Av. Andrés Bello, edificio Torre Norte, nivel PB', addressLocality: 'Caracas', addressRegion: 'Miranda', addressCountry: 'VE' });
  assert.deepEqual(club.geo, { '@type': 'GeoCoordinates', latitude: 10.4969, longitude: -66.8495 });
  assert.equal(club.priceRange, '$20-$32');
  assert.equal(club.currenciesAccepted, 'USD');
  assert.equal(club.image.length, 6);
  assert.match(club.image[0], /^https:\/\/yoinit\.app\/img\/clubes\/.+\?w=1200$/);
  assert.deepEqual(club.sameAs, ['https://www.instagram.com/ccspadel']);
  assert.match(club.hasMap, /google\.com\/maps\/dir\/\?api=1&destination=10\.4969,-66\.8495&destination_place_id=ChIJ/);
  assert.equal(club.amenityFeature.length, 5);
  assert.equal(club.aggregateRating, undefined);
  assert.equal(club.review, undefined);
  const specs = club.openingHoursSpecification;
  assert.equal(specs.length, 6, 'domingo cerrado no se declara');
  assert.deepEqual(specs.find((s) => s.dayOfWeek.endsWith('Friday')), { '@type': 'OpeningHoursSpecification', dayOfWeek: 'https://schema.org/Friday', opens: '07:00', closes: '23:59' });
  const ev = blocks[1];
  assert.equal(ev.name, 'Clínica de bandeja');
  assert.equal(ev.startDate, '2026-12-13T09:00:00-04:00');
  assert.equal(ev.endDate, '2026-12-13T10:30:00-04:00');
  assert.equal(ev.eventStatus, 'https://schema.org/EventScheduled');
  assert.equal(ev.eventAttendanceMode, 'https://schema.org/OfflineEventAttendanceMode');
  assert.deepEqual(ev.location, { '@id': 'https://yoinit.app/clubes/ccs-padel-club/#club' });
  assert.equal(ev.offers.price, '15');
  assert.equal(ev.offers.availability, 'https://schema.org/InStock');
  assert.equal(ev.sport, 'Pádel');
  assert.deepEqual(blocks[2].itemListElement.map((i) => i.name), ['YoinIt', 'Clubes', 'CCS Pádel Club']);
  assert.equal(blocks[2].itemListElement[2].item, 'https://yoinit.app/clubes/ccs-padel-club/');
  assert.equal(blocks[3].mainEntity.length, 5);
  assert.equal(blocks[3].mainEntity[0].name, '¿Cómo reservo cancha en CCS Pádel Club?');
});

test('openingSpec: cierre a medianoche y horario que cruza el dia', () => {
  const s = openingSpec({ sat: { open: '20:00', close: '02:00', closed: false }, sun: { open: '08:00', close: '00:00', closed: false } });
  assert.deepEqual(s.map((x) => [x.dayOfWeek.split('/').pop(), x.opens, x.closes]), [['Saturday', '20:00', '23:59'], ['Sunday', '00:00', '02:00'], ['Sunday', '08:00', '23:59']]);
});

test('title <= 60 y description <= 155 sin puntos suspensivos', () => {
  const p = active();
  assert.equal(pageTitle(p), 'CCS Pádel Club: reserva cancha de pádel en Caracas | YoinIt');
  const raw = clone(fx.activeProfile);
  raw.club.name = 'Asociación Deportiva Recreativa Los Palos Grandes';
  const t = pageTitle(parseProfile(raw));
  assert.ok(t.length <= 60, t);
  raw.club.name = 'X'.repeat(70);
  assert.equal(pageTitle(parseProfile(raw)), `${'X'.repeat(70)} | YoinIt`);
  raw.club.name = 'Club Muy Largo '.repeat(8).trim();
  const d = pageDescription(parseProfile(raw));
  assert.ok(d.length <= 155 && !d.endsWith('…') && !d.endsWith('...'), d);
  assert.equal(trimTo('uno dos tres cuatro', 11), 'uno dos');
  assert.match(pageDescription(p), /Desde \$20 la hora\.$/);
  raw.price = null;
  raw.club.name = 'Club';
  assert.doesNotMatch(pageDescription(parseProfile(raw)), /Desde/);
});

test('FAQ: horario agrupado y preguntas solo con dato', () => {
  assert.equal(hoursSummary(active().club.openingHours), 'De lunes a jueves, de 07:00 a 23:00. Viernes, de 07:00 a 00:00. Sábado, de 08:00 a 22:00. Los domingos no abre.');
  const raw = clone(fx.activeProfile);
  raw.club.opening_hours = { mon: { open: '07:00', close: '23:00' }, tue: { open: '07:00', close: '23:00' }, wed: { open: '07:00', close: '23:00' }, sat: { open: '08:00', close: '22:00' }, sun: { open: '08:00', close: '22:00' } };
  assert.equal(hoursSummary(parseProfile(raw).club.openingHours), 'De lunes a miércoles, de 07:00 a 23:00. Sábado y domingo, de 08:00 a 22:00.');
  raw.price = null;
  raw.club.opening_hours = null;
  raw.club.address = null;
  const t = text(renderClubPage(parseProfile(raw), activeLive(), { now: NOW }));
  assert.equal(t.includes('¿Cuánto cuesta'), false);
  assert.equal(t.includes('¿Qué horario'), false);
  assert.equal(t.includes('¿Dónde queda'), false);
  assert.ok(t.includes('¿Cómo reservo cancha'));
});

test('estado de apertura en hora de Caracas', () => {
  const h = active().club.openingHours;
  assert.deepEqual(openStatus(h, NOW), { open: true, text: 'Abierto · cierra 23:00' }); // lun 18:42
  assert.equal(openStatus(h, new Date('2026-12-09T03:30:00Z')).text, 'Cerrado · abre mañana 07:00'); // lun 23:30
  assert.equal(openStatus(h, new Date('2026-12-08T09:00:00Z')).text, 'Cerrado · abre a las 07:00'); // lun 05:00
  assert.equal(openStatus({ wed: { open: '07:00', close: '23:00', closed: false } }, new Date('2026-12-11T16:00:00Z')).text, 'Cerrado · abre el mié 07:00'); // vie
  assert.equal(openStatus(h, new Date('2026-12-12T04:30:00Z')).text, 'Cerrado · abre a las 08:00'); // sab 00:30, el cierre de las 00:00 ya paso
  assert.equal(openStatus(h, new Date('2026-12-11T23:30:00Z')).text, 'Abierto · cierra 00:00'); // vie 19:30
  assert.equal(openStatus(null, NOW), null);
});

test('categoria corta y accion de enlace validada', () => {
  assert.equal(categoryBadge(5, 6), 'Cat 5-6');
  assert.equal(categoryBadge(4, 4), 'Cat 4');
  assert.equal(categoryBadge(null, null), 'Todas');
  assert.equal(categoryBadge(1, 7), 'Todas');
  assert.deepEqual(validAction('2026-12-10', '19:00', NOW), { fecha: '2026-12-10', hora: '19:00' });
  assert.deepEqual(validAction('2026-12-10', '19:15', NOW), { fecha: '2026-12-10', hora: null });
  assert.deepEqual(validAction('2026-12-07', '19:00', NOW), { fecha: null, hora: null });
  assert.deepEqual(validAction('2027-02-01', '19:00', NOW), { fecha: null, hora: null });
  assert.deepEqual(validAction('<x>', '19:00', NOW), { fecha: null, hora: null });
});

// ---------------------------------------------------------------- Function: matriz de estados, cabeceras y cache

test('Function: matriz de estados de la tabla 4.1', async () => {
  const r = {};
  for (const [k, p] of Object.entries({ ok: '/clubes/ccs-padel-club/', sin: '/clubes/canchas-el-cafetal/', priv: '/clubes/valle-arriba-athletic-club/', gone: '/clubes/padel-las-mercedes/', nf: '/clubes/no-existe/', red: '/clubes/viejo-slug/', roto: '/clubes/club-roto/', reservado: '/clubes/clubes/', raro: '/clubes/ccs-padel-club/otra/', dir: '/clubes/' })) r[k] = await call(p);
  assert.deepEqual(Object.fromEntries(Object.entries(r).map(([k, v]) => [k, v.status])), { ok: 200, sin: 200, priv: 200, gone: 410, nf: 404, red: 301, roto: 503, reservado: 404, raro: 404, dir: 200 });
  assert.equal(r.red.headers.get('Location'), '/clubes/ccs-padel-club/');
  for (const k of ['gone', 'nf', 'roto', 'reservado', 'raro']) assert.equal(r[k].headers.get('X-Robots-Tag'), 'noindex', k);
  assert.equal(r.dir.headers.get('X-Robots-Tag'), null);
  assert.match(await r.gone.text(), /Pádel Las Mercedes cerró/);
  const nf = await r.nf.text();
  assert.match(nf, /Este club no está en YoinIt ahora/);
  assert.match(nf, /name="robots" content="noindex, nofollow"/);
  assert.equal(r.roto.headers.get('Retry-After'), '30');
  assert.equal(r.roto.headers.get('Cache-Control'), 'no-store');
  assert.match(await r.roto.text(), /No pudimos cargar este club ahora/);
});

test('Function: un slug mal formado o reservado no llama a la API', async () => {
  const calls = [];
  const orig = globalThis.fetch;
  globalThis.fetch = api(TABLE, { calls });
  try {
    for (const p of ['/clubes/clubes/', '/clubes/AB%20C/', '/clubes/..%2Fx/', '/clubes/a/']) {
      const parts = p.split('/').filter(Boolean).slice(1).map(decodeURIComponent);
      const res = await onRequest({ request: new Request(`https://yoinit.app${p}`), env, params: { path: parts } });
      assert.ok([404, 301].includes(res.status), p);
    }
  } finally {
    globalThis.fetch = orig;
  }
  assert.equal(calls.length, 0);
});

test('Function: barra final y minusculas con 301 conservando la query', async () => {
  const a = await call('/clubes/ccs-padel-club?utm_source=x');
  assert.equal(a.status, 301);
  assert.equal(a.headers.get('Location'), '/clubes/ccs-padel-club/?utm_source=x');
  const b = await call('/clubes/CCS-Padel-Club/');
  assert.equal(b.headers.get('Location'), '/clubes/ccs-padel-club/');
});

test('Function: cabeceras de seguridad, CSP y cache por estado', async () => {
  const ok = await call('/clubes/ccs-padel-club/');
  assert.equal(ok.headers.get('Content-Security-Policy'), CSP);
  assert.equal(ok.headers.get('X-Content-Type-Options'), 'nosniff');
  assert.equal(ok.headers.get('Cache-Control'), 'public, max-age=0, s-maxage=60');
  assert.equal(ok.headers.get('X-Robots-Tag'), null);
  assert.match(ok.headers.get('Content-Type'), /text\/html; charset=utf-8/);
  const degraded = await call('/clubes/live-roto/');
  assert.equal(degraded.status, 200);
  assert.equal(degraded.headers.get('Cache-Control'), 'public, max-age=0, s-maxage=10');
  assert.match(await degraded.text(), /No pudimos cargar las horas libres ahora/);
  const gone = await call('/clubes/padel-las-mercedes/');
  assert.equal(gone.headers.get('Cache-Control'), 'public, max-age=0, s-maxage=60');
  const inter = await call('/clubes/ccs-padel-club/reservar/');
  assert.equal(inter.headers.get('Cache-Control'), 'private, max-age=0');
  assert.equal(inter.headers.get('X-Robots-Tag'), 'noindex');
  assert.equal((await onRequest({ request: new Request('https://yoinit.app/clubes/x/', { method: 'POST' }), env, params: { path: ['x'] } })).status, 405);
});

test('Function: club no indexable (indexable false explicito) sale con noindex en meta y cabecera', async () => {
  const t = { 'ccs-padel-club': { profile: { ...fx.activeProfile, indexable: false }, live: fx.activeLive } };
  const res = await call('/clubes/ccs-padel-club/', env, t);
  assert.equal(res.headers.get('X-Robots-Tag'), 'noindex');
  assert.match(await res.text(), /name="robots" content="noindex, nofollow"/);
});

test('Function: un privado no consulta la parte viva y un 503 no se cachea', async () => {
  const calls = [];
  const orig = globalThis.fetch;
  globalThis.fetch = api(TABLE, { calls });
  try {
    await onRequest({ request: new Request('https://yoinit.app/clubes/valle-arriba-athletic-club/'), env, params: { path: ['valle-arriba-athletic-club'] } });
  } finally {
    globalThis.fetch = orig;
  }
  assert.deepEqual(calls.map((c) => c.part), ['profile']);
});

test('intermedias: reservar con hora, crear, 302 si el club no admite la accion', async () => {
  const res = await call('/clubes/ccs-padel-club/reservar/?fecha=2026-12-10&hora=19:00');
  assert.equal(res.status, 200);
  const html = await res.text();
  assert.match(html, /name="robots" content="noindex, nofollow"/);
  assert.match(html, /Abriendo YoinIt/);
  assert.match(html, /Abrir la app/);
  assert.match(html, /Volver a CCS Pádel Club/);
  assert.match(html, /data-scheme="com\.yoinit\.app:\/\/open\/"/, 'Q-4 = A: sin ruta profunda');
  const crear = await (await call('/clubes/ccs-padel-club/crear/')).text();
  assert.match(crear, /Vas a armar una partida en CCS Pádel Club\./);
  assert.equal((await call('/clubes/canchas-el-cafetal/reservar/')).status, 302);
  assert.equal((await call('/clubes/canchas-el-cafetal/crear/')).status, 200);
  assert.equal((await call('/clubes/valle-arriba-athletic-club/crear/')).status, 302);
});

test('enlaces profundos: apagados por defecto, un punto de configuracion los enciende', () => {
  const p = active();
  const off = renderIntermediate(p, 'reservar', { fecha: '2026-12-10', hora: '19:00', now: NOW });
  const on = renderIntermediate(p, 'reservar', { fecha: '2026-12-10', hora: '19:00', now: NOW, deepLinks: true });
  assert.match(off, /Vas a reservar en CCS Pádel Club el jueves 10 de diciembre a las 19:00\./);
  assert.match(off, /data-deep-links="0"/);
  assert.match(on, /data-scheme="com\.yoinit\.app:\/\/open\/clubes\/ccs-padel-club\/reservar\?fecha=2026-12-10&amp;hora=19:00"/);
  assert.doesNotMatch(renderClubPage(p, activeLive(), { now: NOW }), /app-argument/);
  assert.match(renderClubPage(p, activeLive(), { now: NOW, deepLinks: true }), /app-id=6824063226, app-argument=https:\/\/yoinit\.app\/clubes\/ccs-padel-club\//);
  assert.match(renderIntermediate(p, 'reservar', { now: NOW }), /Vas a reservar en CCS Pádel Club\./);
});

test('paginas de estado: 410 con otros clubes, 404 y 503 con copy exacto', () => {
  const g = renderGone(parseProfile(clone(fx.goneProfile)));
  assert.match(g, /Según lo último que sabemos, este club ya no abre\. Mira otros en Caracas\./);
  assert.match(g, /href="\/clubes\/padel-altamira\/"/);
  assert.match(renderNotFound(), /Puede que haya cambiado de enlace o que ya no reciba reservas por aquí\./);
  assert.match(renderUnavailable(), /Vuelve a intentarlo en un minuto\./);
});

// ---------------------------------------------------------------- CSP, CSS, robots, tokens

test('CSP: igual a la de /categorias/* y a la de partidas-de-padel', () => {
  const headers = read('_headers');
  const block = headers.slice(headers.indexOf('/categorias/*'));
  assert.ok(block.includes(`Content-Security-Policy: ${CSP}`));
  assert.equal(CSP, OPEN_CSP);
  assert.match(CSP, /img-src 'self' data:/);
});

test('CSS: cero hex sueltos, prefijo cl- y presupuesto; tokens nuevos en styles.css', () => {
  const css = read('assets/css/club.css');
  assert.doesNotMatch(css, /#[0-9a-fA-F]{3,8}\b/);
  assert.doesNotMatch(css, /\b(rgba?|hsla?)\(/);
  const selectors = [...css.matchAll(/^([.#][A-Za-z][\w-]*)/gm)].map((m) => m[1]);
  assert.ok(selectors.every((s) => s.startsWith('.cl-')), selectors.filter((s) => !s.startsWith('.cl-')).join(','));
  const vars = new Set([...css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/var\((--[a-z0-9-]+)/g)].map((m) => m[1]));
  const tokens = read('assets/css/styles.css') + read('assets/css/design.css');
  for (const v of vars) assert.ok(tokens.includes(`${v}:`), `token ${v} sin definir`);
  assert.ok(read('assets/js/club-landing.js').length < 7000);
});

test('JS y vendor: sin hex en club-landing.js y QR valido', () => {
  assert.doesNotMatch(read('assets/js/club-landing.js'), /#[0-9a-fA-F]{6}\b/);
  assert.match(read('assets/js/vendor/qrcode.js'), /Licensed under the MIT license/);
  const svg = qrSvg('https://yoinit.app/clubes/ccs-padel-club/?utm_source=yoinit_web');
  assert.match(svg, /^<svg viewBox="0 0 \d+ \d+"/);
  assert.match(svg, /<path class="cl-qr__fg" d="M/);
});

test('robots.txt: cierra intermedias y fotos, deja /clubes/ abierto', () => {
  const robots = read('robots.txt');
  assert.match(robots, /Disallow: \/clubes\/\*\/reservar\/\n/);
  assert.match(robots, /Disallow: \/clubes\/\*\/crear\/\n/);
  assert.match(robots, /Disallow: \/img\/\n/);
  assert.match(robots, /Allow: \/img\/clubes\/\n/);
  assert.doesNotMatch(robots, /Disallow: \/img\/clubes/);
  assert.doesNotMatch(robots, /Disallow: \/clubes\/\n/);
  for (const p of ['/pelotas/', '/captcha/', '/auth/', '/r/', '/grupos/', '/partidas/', '/eliminar-cuenta/']) assert.match(robots, new RegExp(`Disallow: ${p}\\n`));
});

// ---------------------------------------------------------------- proxy de fotos y logica del navegador

test('proxy de fotos: valida ruta y ancho, solo raster, cache inmutable', async () => {
  const path = `${fx.CLUB_ID}/00000001-aaaa-4bbb-8ccc-dddddddddddd.webp`;
  const e = { CLUB_STORAGE_URL: 'https://abc.supabase.co' };
  const run = async (p, w, stub, ev = e) => {
    const orig = globalThis.fetch;
    globalThis.fetch = stub;
    try {
      return await imgRequest({ request: new Request(`https://yoinit.app/img/clubes/${p}?w=${w}`), env: ev, params: { path: p.split('/') } });
    } finally {
      globalThis.fetch = orig;
    }
  };
  const png = async () => new Response(new Uint8Array(10), { headers: { 'content-type': 'image/webp' } });
  const ok = await run(path, 800, png);
  assert.equal(ok.status, 200);
  assert.equal(ok.headers.get('Cache-Control'), 'public, max-age=2592000, immutable');
  assert.equal(ok.headers.get('Content-Type'), 'image/webp');
  assert.equal(ok.headers.get('X-Robots-Tag'), null); // Google Imagenes puede indexar la foto servida
  assert.equal((await run(path, 999, png)).status, 404);
  assert.equal((await run('x/y', 800, png)).status, 404);
  assert.equal((await run(path, 800, async () => new Response('<svg/>', { headers: { 'content-type': 'image/svg+xml' } }))).status, 502);
  assert.equal((await run(path, 800, async () => new Response('x', { headers: { 'content-type': 'text/html' } }))).status, 502);
  assert.equal((await run(path, 800, async () => new Response('x', { headers: { 'content-type': 'image/png', 'content-length': String(9 * 1024 * 1024) } }))).status, 502);
  assert.equal((await run(path, 800, png, {})).status, 503);
  // Supabase Storage: objeto inexistente = HTTP 400 con {"statusCode":"404"} (verificado contra el stack local); otro 400 sigue siendo 502
  const missing = await run(path, 800, async () => new Response('{"statusCode":"404","error":"not_found","message":"Object not found"}', { status: 400, headers: { 'content-type': 'application/json' } }));
  assert.equal(missing.status, 404);
  assert.equal(missing.headers.get('Cache-Control'), 'no-store');
  assert.equal((await run(path, 800, async () => new Response('{"statusCode":"400","error":"x"}', { status: 400, headers: { 'content-type': 'application/json' } }))).status, 502);
  assert.equal(upstreamUrl({ CLUB_STORAGE_URL: 'https://abc.supabase.co/', CLUB_IMG_TRANSFORM: '1' }, path, 480), `https://abc.supabase.co/storage/v1/render/image/public/club-photos/${path}?width=480&quality=75&resize=contain`);
  assert.equal(upstreamUrl(e, path, 480), `https://abc.supabase.co/storage/v1/object/public/club-photos/${path}`);
  assert.equal(upstreamUrl({ CLUB_STORAGE_URL: 'http://evil.example' }, path, 480), null);
});

test('logica del navegador: plataforma, intent, referrer de Play y dialogo QR', () => {
  assert.equal(platformOf('Mozilla/5.0 (Linux; Android 14)'), 'android');
  assert.equal(platformOf('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0)'), 'ios');
  assert.equal(platformOf('Mozilla/5.0 (Macintosh; Intel Mac OS X)', 5), 'ios');
  assert.equal(platformOf('Mozilla/5.0 (Macintosh; Intel Mac OS X)', 0), 'desktop');
  const play = clubPlayUrl('https://play.google.com/store/apps/details?id=com.yoinit.app', 'ccs-padel-club', '', null);
  assert.match(decodeURIComponent(new URL(play).searchParams.get('referrer')), /^utm_source=yoinit_web&utm_medium=club_landing&utm_campaign=club-ccs-padel-club$/);
  assert.match(clubPlayUrl('https://play.google.com/store/apps/details?id=com.yoinit.app', 's', '?utm_source=instagram&utm_medium=social', null), /utm_source%3Dinstagram/);
  assert.equal(clubUtm('x', '', null).utm_source, 'yoinit_web');
  const off = clubIntent({ path: '/clubes/x/reservar', deepLinks: false, playUrl: play });
  const on = clubIntent({ path: '/clubes/x/reservar', deepLinks: true, playUrl: play });
  assert.match(off, /^intent:\/\/open\/#Intent;scheme=com\.yoinit\.app;package=com\.yoinit\.app;S\.browser_fallback_url=/);
  assert.match(on, /^intent:\/\/open\/clubes\/x\/reservar#Intent;/);
  assert.equal(qrTarget('/clubes/x/reservar/?fecha=2026-12-10&hora=19:00', 'x'), 'https://yoinit.app/clubes/x/reservar/?fecha=2026-12-10&hora=19%3A00&utm_source=yoinit_web&utm_medium=qr&utm_campaign=club-x');
  assert.equal(dialogText({ cta: 'reservar_hora', club: 'C', fecha: '2026-12-10', hora: '19:00' }), 'Escanea el código para reservar el jueves 10 de diciembre a las 19:00.');
  assert.equal(dialogText({ cta: 'crear', club: 'C' }), 'Escanea el código para armar una partida en C.');
  assert.equal(dialogText({ cta: 'reservar', club: 'C' }), 'Escanea el código para reservar en C desde la app.');
});

test('medicion: club_cta_click (GA4) y Schedule (Meta) con lista cerrada', () => {
  assert.deepEqual(clubCtaParams('reservar_hora', 'ccs-padel-club'), { club_slug: 'ccs-padel-club', cta: 'reservar_hora' });
  assert.equal(clubCtaParams('otra', 'x'), null);
  assert.deepEqual(clubCtaParams('whatsapp', 'MAL SLUG'), { club_slug: '', cta: 'whatsapp' });
  assert.deepEqual(clubScheduleParams('unirme'), { content_name: 'unirme', content_category: 'club_landing' });
  assert.equal(clubScheduleParams('whatsapp'), null);
});

test('WhatsApp y telefono solo en Contacto/aside, nunca en portada ni barra fija', () => {
  const html = renderClubPage(active(), activeLive(), { now: NOW });
  const hero = html.match(/<section class="cl-hero"[\s\S]*?<\/section>/)[0];
  const sticky = html.match(/<div class="cl-sticky"[\s\S]*?<\/div>\s*<footer|<div class="cl-sticky"[\s\S]*?<\/div>/)[0];
  for (const part of [hero, sticky]) assert.doesNotMatch(part, /wa\.me|tel:/);
  assert.match(html, /https:\/\/wa\.me\/584141234567\?text=Hola%2C%20te%20escribo%20desde%20YoinIt\./);
  assert.match(html, /href="tel:\+584121234567"/);
  assert.match(html, /waze\.com\/ul\?ll=10\.4969,-66\.8495&amp;navigate=yes/);
});

// ---------------------------------------------------------------- W2: directorio y sitemap de clubes

test('parseDirectory: copia la lista cerrada, valida slug y rutas de foto, nunca lanza', () => {
  const d = parseDirectory(clone(fx.directory));
  assert.equal(d.clubs.length, 5);
  assert.equal(d.clubs[0].photos.length, 5);
  assert.equal(d.clubs[0].lastmod, '2026-12-08');
  assert.equal(d.clubs[1].courts, null, '0 canchas = ausente');
  assert.equal(d.clubs[2].courts, null);
  const raw = clone(fx.directory);
  raw.clubs.push({ slug: 'Mal Slug', name: 'X' }, { slug: 'clubes', name: 'Reservado' }, null, { slug: 'otro-club', name: 'Otro', cover: 'https://evil.example/x.jpg', photos: ['../x', 'a/b'], payout_account: 'S', lastmod: 'ayer' });
  const e2 = parseDirectory(raw);
  assert.equal(e2.clubs.length, 6);
  assert.equal(e2.clubs[5].cover, null);
  assert.deepEqual(e2.clubs[5].photos, []);
  assert.equal(e2.clubs[5].lastmod, null);
  assert.equal(JSON.stringify(e2).includes('payout'), false);
  assert.equal(parseDirectory({}), null);
  assert.equal(parseDirectory(null), null);
});

const dirHtml = async (directory) => {
  const res = await call('/clubes/', env, { ...TABLE, __directory: directory });
  assert.equal(res.status, 200);
  return res.text();
};
const manyDirectory = (n, extra = {}) => ({
  clubs: Array.from({ length: n }, (_, i) => ({
    slug: `club-${i}`, name: `Club ${String(i).padStart(2, '0')}`, city: i < 8 ? 'Valencia' : `Ciudad ${i}`, state: i < 8 ? 'Carabobo' : 'Aragua',
    cover: null, photos: [], courts: i % 2 ? 3 : 0, from_hour_usd: i % 2 ? 10 + i : null, lastmod: '2026-12-01T10:00:00+00:00', ...extra,
  })),
});

test('directorio /clubes/: 200 indexable, un h1, un h2 por ciudad, cache, title de 56 y sin signos de admiracion', async () => {
  const res = await call('/clubes/');
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('X-Robots-Tag'), null);
  assert.equal(res.headers.get('Cache-Control'), 'public, max-age=0, s-maxage=300');
  const html = await res.text();
  const title = 'Clubes de pádel en Venezuela: reserva tu cancha | YoinIt';
  assert.equal(title.length, 56);
  assert.match(html, new RegExp(`<title>${title.replace('|', '\\|')}</title>`));
  assert.match(html, /<link rel="canonical" href="https:\/\/yoinit\.app\/clubes\/">/);
  assert.match(html, /<meta name="robots" content="index, follow, max-image-preview:large">/);
  assert.equal((html.match(/<h1[\s>]/g) || []).length, 1);
  assert.match(html, /<h1[^>]*>Clubes de pádel en Venezuela<\/h1>/);
  // 3 ciudades: Caracas (3 clubes) primero, luego Lechería, «Otras zonas» al final; el estado va de rotulo
  const h2 = [...html.matchAll(/<h2[^>]*>([^<]*)<\/h2>/g)].map((m) => m[1]);
  assert.deepEqual(h2, ['Clubes de pádel en Caracas', 'Clubes de pádel en Lechería', 'Otras zonas', 'Cómo se reserva por YoinIt', 'Preguntas frecuentes', 'Reserva y arma partida desde la app', '¿Tienes un club?']);
  assert.match(html, /<p class="cl-lbl">Miranda<\/p>/);
  assert.match(html, /<p class="cl-lbl">Anzoátegui<\/p>/);
  assert.match(html, /<section class="cl-dcity" id="ciudad-caracas"/);
  assert.match(html, /<a class="cl-dchip" href="#ciudad-caracas">Caracas <span>3<\/span><\/a>/);
  assert.match(html, /<a class="cl-dchip" href="#ciudad-otras-zonas">Otras zonas <span>1<\/span><\/a>/);
  // h3 = nombre del club; reservables primero dentro de la ciudad
  assert.deepEqual([...html.matchAll(/<h3 class="cl-dc__n">([^<]*)<\/h3>/g)].map((m) => m[1]), ['CCS Pádel Club', 'Canchas El Cafetal', 'Valle Arriba Athletic Club', 'Pádel Lechería', 'Club sin zona']);
  assert.deepEqual([...html.matchAll(/<h3>([^<]*)<\/h3>/g)].map((m) => m[1]), ['Elige club y hora', 'Reserva en la app', 'Juega o arma partida']);
  for (const slug of ['ccs-padel-club', 'canchas-el-cafetal', 'valle-arriba-athletic-club', 'padel-lecheria', 'club-sin-zona']) assert.match(html, new RegExp(`href="/clubes/${slug}/"`));
  const t = text(html);
  assert.ok(t.includes('4 canchas de pádel'));
  assert.ok(t.includes('2 canchas de pádel'));
  assert.ok(t.includes('Cómo llegar y partidas abiertas'));
  assert.match(html, /<dl class="cl-dstats"><div><dt>Clubes<\/dt><dd>5<\/dd><\/div><div><dt>Ciudades<\/dt><dd>2<\/dd><\/div><div><dt>Desde<\/dt><dd>\$15<span class="cl-dstats__u">la hora<\/span><\/dd><\/div><\/dl>/);
  assert.ok(t.includes('5 clubes en 2 ciudades. Mira horas libres, partidas abiertas y cómo llegar, y reserva tu cancha desde la app.'));
  // textos de ciudad: hechos de los datos (Caracas 1 de 3 reserva; Lechería 1 de 1; Otras zonas k=0)
  assert.ok(t.includes('3 clubes de pádel en Caracas, Miranda. 1 reserva por YoinIt, desde $20 la hora.'));
  assert.ok(t.includes('1 club de pádel en Lechería, Anzoátegui. Reserva por YoinIt desde $15 la hora.'));
  assert.ok(t.includes('1 club de pádel en Otras zonas.'));
  // sin buscador a la vista con 5 clubes, sin plegado, sin campos de backend
  assert.doesNotMatch(html, /data-dir-search|data-dir-more|is-extra|cl-dtag/);
  assert.match(html, /<section class="cl-dend" id="app"/);
  assert.match(html, /href="\/\?utm_source=yoinit_web&amp;utm_medium=directorio#contacto">Quiero sumar mi club</);
  assert.match(html, /<a class="cl-hdr-cta" href="#app">Descargar<\/a>/);
  assert.match(html, /src="\/assets\/js\/club-directory\.js\?v=/);
  assert.doesNotMatch(t, /!/);
  assert.match(html, /aria-current="page">Clubes<\/a>/);
  for (const m of html.matchAll(new RegExp(fx.CLUB_ID, 'g'))) assert.equal(html.slice(m.index - 12, m.index), '/img/clubes/');
});

test('directorio /clubes/: JSON-LD BreadcrumbList, CollectionPage con ItemList en el orden del HTML y FAQPage con el mismo texto', async () => {
  const html = await dirHtml(clone(fx.directory));
  const ld = ldBlocks(html);
  assert.deepEqual(ld.map((b) => b['@type']), ['BreadcrumbList', 'CollectionPage', 'FAQPage']);
  const col = ld[1];
  assert.equal(col['@id'], 'https://yoinit.app/clubes/#pagina');
  assert.equal(col.mainEntity['@type'], 'ItemList');
  assert.equal(col.mainEntity.numberOfItems, 5);
  assert.deepEqual(col.mainEntity.itemListElement.map((i) => i.position), [1, 2, 3, 4, 5]);
  assert.deepEqual(col.mainEntity.itemListElement.map((i) => i.url), ['ccs-padel-club', 'canchas-el-cafetal', 'valle-arriba-athletic-club', 'padel-lecheria', 'club-sin-zona'].map((s) => `https://yoinit.app/clubes/${s}/`));
  assert.deepEqual(Object.keys(col.mainEntity.itemListElement[0]).sort(), ['@type', 'name', 'position', 'url']);
  assert.equal(JSON.stringify(ld).includes('aggregateRating'), false);
  const hrefs = [...html.matchAll(/<a class="cl-dc" href="([^"]+)"/g)].map((m) => `https://yoinit.app${m[1]}`);
  assert.deepEqual(hrefs, col.mainEntity.itemListElement.map((i) => i.url));
  const faq = ld[2].mainEntity;
  assert.equal(faq.length, 3);
  assert.equal(faq[0].name, '¿Dónde puedo jugar pádel en Venezuela?');
  assert.equal(faq[0].acceptedAnswer.text, 'Hoy hay 5 clubes en YoinIt en Caracas y Lechería. Cada uno tiene su página con cómo llegar y las partidas abiertas.');
  for (const q of faq) assert.ok(text(html).includes(q.acceptedAnswer.text), q.name);
  assert.ok(col.description.length <= 155);
  assert.match(html, new RegExp(`<meta name="description" content="${col.description}">`));
});

test('directorio /clubes/: muchos clubes (>6 en una ciudad) pliega con boton pero deja todos los enlaces; buscador desde 9', async () => {
  const html = await dirHtml(manyDirectory(12));
  assert.equal((html.match(/<a class="cl-dc" href=/g) || []).length, 12);
  assert.equal((html.match(/<li class="is-extra"/g) || []).length, 2, 'Valencia tiene 8: 2 plegadas');
  assert.match(html, /<button class="cl-btn cl-btn--t cl-dmore" type="button" hidden data-dir-more>Ver los 8 clubes de Valencia /);
  assert.match(html, /<div class="cl-dsearch" role="search" hidden data-dir-search>/);
  assert.match(html, /<label class="sr-only" for="dsearch">Buscar club o ciudad<\/label>/);
  assert.match(html, /<div class="cl-dnone" hidden data-dir-none>/);
  assert.match(html, /data-q="club 00 valencia carabobo"/);
  // exactamente 8 clubes: sin plegar; 9 clubes: aparece el buscador
  assert.doesNotMatch(await dirHtml(manyDirectory(6)), /data-dir-more|data-dir-search/);
  assert.doesNotMatch(await dirHtml(manyDirectory(8)), /data-dir-search/);
  assert.match(await dirHtml(manyDirectory(9)), /data-dir-search/);
});

test('directorio /clubes/: sin kind, free_slots_today ni sports se ve como hoy; con ellos suma etiquetas, pildora y H1 generico', async () => {
  const base = clone(fx.directory);
  const hoy = await dirHtml(base);
  assert.doesNotMatch(hoy, /cl-dtag|Club privado|libres hoy/);
  const rich = clone(fx.directory);
  Object.assign(rich.clubs[0], { free_slots_today: 11 });
  Object.assign(rich.clubs[1], { kind: 'unclaimed' });
  Object.assign(rich.clubs[2], { kind: 'private' });
  const html = await dirHtml(rich);
  const t = text(html);
  assert.ok(t.includes('11 horas libres hoy'));
  assert.match(html, /<span class="cl-dtag cl-dtag--free">11 horas libres hoy<\/span>/);
  assert.equal((html.match(/cl-dtag--free/g) || []).length, 1, 'un unico acido');
  assert.ok(t.includes('Todavía no reserva por YoinIt') && t.includes('Partidas abiertas y cómo armar la tuya'));
  assert.ok(t.includes('Club privado') && t.includes('Solo socios'));
  rich.clubs[0].free_slots_today = 1;
  assert.ok(text(await dirHtml(rich)).includes('1 hora libre hoy'));
  // con varios deportes: textos genericos
  const multi = clone(fx.directory);
  multi.clubs[0].sports = ['padel', 'tenis'];
  const m = await dirHtml(multi);
  assert.match(m, /<h1[^>]*>Clubes deportivos en Venezuela<\/h1>/);
  assert.match(m, /<title>Clubes deportivos en Venezuela: reserva tu cancha \| YoinIt<\/title>/);
  assert.match(m, /<h2[^>]*>Clubes en Caracas<\/h2>/);
  // solo pádel declarado = igual que hoy
  const only = clone(fx.directory);
  only.clubs.forEach((c) => { c.sports = ['padel']; });
  assert.match(await dirHtml(only), /<h1[^>]*>Clubes de pádel en Venezuela<\/h1>/);
});

test('parseDirectory: kind, free_slots_today y sports opcionales y saneados', () => {
  const d = parseDirectory({ clubs: [
    { slug: 'club-a', name: 'A', kind: 'private', free_slots_today: 4, sports: ['padel', 'Mal Slug', 3] },
    { slug: 'club-b', name: 'B', kind: 'otro', free_slots_today: 0 },
    { slug: 'club-c', name: 'C' },
  ] });
  assert.deepEqual([d.clubs[0].kind, d.clubs[0].freeSlotsToday, d.clubs[0].sports], ['private', 4, ['padel']]);
  assert.deepEqual([d.clubs[1].kind, d.clubs[1].freeSlotsToday, d.clubs[1].sports], [null, null, []]);
  assert.deepEqual([d.clubs[2].kind, d.clubs[2].freeSlotsToday, d.clubs[2].sports], [null, null, []]);
});

test('directorio /clubes/: textos de ciudad (las 4 ramas), singulares y orden', async () => {
  const mk = (clubs) => ({ clubs: clubs.map((c, i) => ({ slug: `club-x${i}`, name: c[0], city: 'Mérida', state: 'Mérida', cover: null, photos: [], courts: 0, from_hour_usd: c[1], lastmod: null })) });
  const one = text(await dirHtml({ clubs: [{ slug: 'club-uno', name: 'Uno', city: 'Mérida', state: 'Mérida', cover: null, photos: [], courts: 1, from_hour_usd: 12.5, lastmod: null }] }));
  assert.ok(one.includes('1 cancha de pádel'));
  assert.ok(one.includes('1 club de pádel en Mérida. Reserva por YoinIt desde $12,50 la hora.'), 'estado = ciudad no se repite');
  assert.ok(one.includes('1 club en 1 ciudad.'));
  const all = text(await dirHtml(mk([['Uno', 10], ['Dos', 8]])));
  assert.ok(all.includes('2 clubes de pádel en Mérida. Los 2 reservan por YoinIt, desde $8 la hora.'));
  const some = text(await dirHtml(mk([['Uno', 10], ['Dos', null], ['Tres', 14]])));
  assert.ok(some.includes('2 reservan por YoinIt, desde $10 la hora.'));
  const none = await dirHtml(mk([['Uno', null], ['Dos', null]]));
  assert.ok(text(none).includes('2 clubes de pádel en Mérida.') && !text(none).includes('por YoinIt, desde'));
  assert.doesNotMatch(none, /<dt>Desde<\/dt>/, 'sin precio: dos celdas');
  assert.doesNotMatch(none, /¿Cuánto cuesta/, 'FAQ solo con dato');
  assert.doesNotMatch(none, /class="cl-dindex"/, 'indice solo con 2 o mas ciudades');
  assert.doesNotMatch(none, /<p class="cl-lbl">Mérida<\/p>/);
  // todo en «Otras zonas»: sin ciudades
  const zone = text(await dirHtml({ clubs: [{ slug: 'club-z', name: 'Z', city: null, state: null, cover: null, photos: [], courts: 0, from_hour_usd: null, lastmod: null }] }));
  assert.ok(zone.includes('1 club en Venezuela. Mira horas libres'));
  // mismo ciudad en dos estados: ids distintos
  const dup = await dirHtml({ clubs: [
    { slug: 'club-p', name: 'P', city: 'Santa Rita', state: 'Aragua', cover: null, photos: [], courts: 0, from_hour_usd: null, lastmod: null },
    { slug: 'club-q', name: 'Q', city: 'Santa Rita', state: 'Zulia', cover: null, photos: [], courts: 0, from_hour_usd: null, lastmod: null },
  ] });
  assert.match(dup, /id="ciudad-santa-rita"/);
  assert.match(dup, /id="ciudad-santa-rita-2"/);
});

test('directorio /clubes/: vacio = noindex, follow, sin marcador ni FAQ, con cierre; API caida = 503 sin cache', async () => {
  const vacio = await call('/clubes/', env, { __directory: { clubs: [] } });
  assert.equal(vacio.status, 200);
  const html = await vacio.text();
  const t = text(html);
  assert.match(html, /<meta name="robots" content="noindex, follow">/);
  assert.ok(t.includes('Pronto verás aquí los clubes de tu ciudad. Mientras, arma partida desde la app y juega donde ya juegas.'));
  assert.ok(html.includes('aria-label="Descargar en App Store"') && t.includes('¿Tienes un club?'));
  assert.doesNotMatch(html, /cl-dstats|cl-dindex|cl-dcity"|cl-dhow|cl-dfaq/);
  assert.deepEqual(ldBlocks(html).map((b) => b['@type']), ['BreadcrumbList']);
  const roto = await call('/clubes/', env, { __directory: 'boom' });
  assert.equal(roto.status, 503);
  assert.equal(roto.headers.get('Cache-Control'), 'no-store');
  assert.equal(roto.headers.get('X-Robots-Tag'), 'noindex');
  assert.match(await roto.text(), /No pudimos cargar los clubes ahora/);
});

test('landing de club sin reclamar: «Otros clubes» y «Ver todos los clubes» anclan a la ciudad en el directorio', () => {
  const html = renderClubPage(parseProfile(clone(fx.unclaimedProfile)), parseLive(clone(fx.unclaimedLive), NOW), { now: NOW });
  assert.match(html, /id="otros-clubes"/);
  assert.match(html, /<a class="cl-more" href="\/clubes\/#ciudad-[a-z0-9-]+">Ver todos los clubes<\/a>/);
});

test('landing de club reclamada (activo y privado): sin «Otros clubes» ni «Ver todos los clubes»', () => {
  const act = renderClubPage(active(), activeLive(), { now: NOW });
  const priv = renderClubPage(parseProfile(clone(fx.privateProfile)), parseLive(clone(fx.privateLive), NOW), { now: NOW });
  for (const html of [act, priv]) {
    assert.doesNotMatch(html, /id="otros-clubes"/);
    assert.doesNotMatch(html, /Otros clubes/);
    assert.doesNotMatch(html, /Ver todos los clubes/);
    assert.doesNotMatch(html, /cl-near/);
  }
});

test('club-directory.js: sin hex, pequeno y sin dependencias', () => {
  const js = read('assets/js/club-directory.js');
  assert.ok(js.length < 2600);
  assert.doesNotMatch(js, /#[0-9a-fA-F]{6}\b|^import /m);
});

test('/sitemap-clubes.xml: urlset con imagenes, lastmod, /clubes/ y solo clubes del directorio', async () => {
  const { onRequest: sm } = await import('../functions/sitemap-clubes.xml.js');
  const orig = globalThis.fetch;
  globalThis.fetch = api(TABLE);
  let res;
  try {
    res = await sm({ request: new Request('https://yoinit.app/sitemap-clubes.xml'), env });
  } finally {
    globalThis.fetch = orig;
  }
  assert.equal(res.status, 200);
  assert.match(res.headers.get('Content-Type'), /^application\/xml/);
  assert.equal(res.headers.get('Cache-Control'), 'public, max-age=3600');
  const xml = await res.text();
  assert.match(xml, /^<\?xml version="1.0" encoding="UTF-8"\?>\n<urlset xmlns="http:\/\/www\.sitemaps\.org\/schemas\/sitemap\/0\.9" xmlns:image="http:\/\/www\.google\.com\/schemas\/sitemap-image\/1\.1">/);
  assert.match(xml, /<url><loc>https:\/\/yoinit\.app\/clubes\/<\/loc><lastmod>2026-12-08<\/lastmod><\/url>/);
  assert.equal((xml.match(/<url>/g) || []).length, 6);
  const ccs = xml.match(/<url><loc>https:\/\/yoinit\.app\/clubes\/ccs-padel-club\/<\/loc>.*?<\/url>/)[0];
  assert.match(ccs, /<lastmod>2026-12-08<\/lastmod>/);
  assert.equal((ccs.match(/<image:image>/g) || []).length, 5);
  assert.match(ccs, new RegExp(`<image:loc>https://yoinit\\.app/img/clubes/${fx.CLUB_ID}/00000001-aaaa-4bbb-8ccc-dddddddddddd\\.webp\\?w=1200</image:loc>`));
  assert.equal(xml.includes('reservar'), false);
  const bad = await sm({ request: new Request('https://yoinit.app/sitemap-clubes.xml'), env: {} });
  assert.equal(bad.status, 503);
  assert.equal(bad.headers.get('Cache-Control'), 'no-store');
  assert.equal((await sm({ request: new Request('https://yoinit.app/sitemap-clubes.xml', { method: 'POST' }), env })).status, 405);
});

test('W2: sitemap.xml, llms.txt, robots.txt y enlace Clubes en cabeceras y pies', () => {
  assert.match(read('sitemap.xml'), /<loc>https:\/\/yoinit\.app\/clubes\/<\/loc>/);
  assert.match(read('llms.txt'), /\[Clubes\]\(https:\/\/yoinit\.app\/clubes\/\): página de cada club con horas libres, partidas abiertas y cómo llegar\./);
  assert.match(read('robots.txt'), /Sitemap: https:\/\/yoinit\.app\/sitemap-clubes\.xml\n?$/);
  assert.match(read('robots.txt'), /Sitemap: https:\/\/yoinit\.app\/sitemap\.xml\n/);
  assert.equal((read('categorias/index.html').match(/href="\.\.\/clubes\/">Clubes</g) || []).length, 2);
  assert.match(read('index.html'), /<a href="\.\/clubes\/" class="layout-243">Clubes<\/a>/);
  const open = read('functions/_lib/openMatches.js');
  assert.equal((open.match(/<a href="\/clubes\/">Clubes<\/a>/g) || []).length, 2);
  // el boton "Ver clubes" de las paginas de estado ya apunta a un directorio que existe
  assert.equal(read('functions/_lib/clubPage.js').includes('DISEÑO-PENDIENTE: /clubes/'), false);
});

test('descarga: insignias de tienda iguales a las de la landing principal en activo, privado y sin reclamar', async () => {
  const index = read('index.html');
  const iosSvg = index.match(/<svg viewBox="0 0 24 28".*?<\/svg>/)[0];
  const andSvg = index.match(/<svg viewBox="0 0 28 30".*?<\/svg>/)[0];
  for (const slug of ['ccs-padel-club', 'valle-arriba-athletic-club', 'canchas-el-cafetal']) {
    const html = await (await call(`/clubes/${slug}/`)).text();
    assert.doesNotMatch(html, /Descargar para (iPhone|Android)/, slug);
    const ios = html.match(/<a class="store-badge" data-store="ios" href="([^"]+)" rel="noopener" aria-label="Descargar en App Store">(.*?)<\/a>/s);
    const and = html.match(/<a class="store-badge" data-store="android" href="([^"]+)" rel="noopener" aria-label="Descargar en Google Play">(.*?)<\/a>/s);
    assert.ok(ios && and, slug);
    assert.match(ios[1], /^https:\/\/apps\.apple\.com\//);
    assert.match(and[1], /^https:\/\/play\.google\.com\//);
    assert.ok(ios[2].startsWith(iosSvg) && ios[2].includes('<small>Descárgala en</small><strong>App Store</strong>'));
    assert.ok(and[2].startsWith(andSvg) && and[2].includes('<small>Disponible en</small><strong>Google Play</strong>'));
  }
});

// ---------------------------------------------------------------- precio por turno

const turnProfile = () => {
  const raw = clone(fx.activeProfile);
  raw.price = { from_usd: 14, to_usd: 20, minutes: 90, from_hour_usd: 9.34, to_hour_usd: 13.34 };
  return raw;
};
const turnLive = (step) => {
  const raw = clone(fx.activeLive);
  raw.step_minutes = step;
  for (const d of raw.days) if (d.price_from_hour_usd !== null) Object.assign(d, { price_from_usd: 14, price_from_minutes: step === 30 ? 60 : step });
  return raw;
};

test('precio por turno: descripcion, portada, dia, pregunta y priceRange', () => {
  const profile = parseProfile(turnProfile());
  assert.deepEqual(profile.price, { from: 14, to: 20, minutes: 90 });
  assert.match(pageDescription(profile), /Desde \$14 el turno de 90 min\.$/);
  const html = renderClubPage(profile, parseLive(turnLive(90), NOW), { liveOk: true, now: NOW });
  const t = text(html);
  assert.ok(t.includes('Desde $14 · 90 min'));
  assert.match(t, /\d+ turnos? libres? · desde \$14/);
  assert.ok(t.includes('El turno de 90 min sale desde $14. El precio cambia según el día y la hora, y lo ves antes de confirmar.'));
  assert.equal(t.includes('la hora.'), false);
  assert.equal(/\$[\d,]+ la hora/.test(t), false);
  assert.equal(ldBlocks(html)[0].priceRange, '$14-$20');
});

test('precio por turno de 30: el dia sigue contando horas', () => {
  const t = text(renderClubPage(parseProfile(turnProfile()), parseLive(turnLive(30), NOW), { liveOk: true, now: NOW }));
  assert.match(t, /\d+ horas? libres? · desde \$14 /);
  assert.equal(/turnos? libres?/.test(t), false);
});

test('precio por turno: cercanos y directorio comparan por minuto y ensenan el precio real', async () => {
  const gone = clone(fx.unclaimedProfile);
  gone.nearby = [{ ...gone.nearby[0], from_usd: 14, from_minutes: 90 }];
  assert.ok(text(renderClubPage(parseProfile(gone), parseLive(clone(fx.unclaimedLive), NOW), { liveOk: true, now: NOW })).includes('desde $14 · 90 min'));
  const mk = (slug, usd, minutes) => ({ slug, name: slug, city: 'Mérida', state: 'Mérida', cover: null, photos: [], courts: 1, from_usd: usd, from_minutes: minutes, from_hour_usd: 1, lastmod: null });
  const html = await dirHtml({ clubs: [mk('club-doce', 12, 60), mk('club-quince', 15, 90)] });
  const t = text(html);
  assert.ok(t.includes('Los 2 reservan por YoinIt, desde $15 el turno de 90 min.'));
  assert.ok(t.includes('En los clubes que reservan por YoinIt, el turno sale desde $15 (90 min).'));
  assert.match(html, /<dd>\$15<span class="cl-dstats__u">90 min<\/span><\/dd>/);
  assert.ok(t.includes('$12 · 60 min'));
});
