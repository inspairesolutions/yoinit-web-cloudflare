// Landing por club (/clubes/<slug>/): carga, validacion y cache de la edge function `public-club-page`
// (contrato: docs/club-landing.md §9.4). Modulo puro (sin APIs de Workers salvo `caches` inyectable):
// se prueba con `node --test tests/`.
//
// Regla de oro: lo que no encaja con el contrato se descarta, nunca lanza. Solo se copian los campos de la
// lista cerrada de §8.1; cualquier otro campo que llegue en la respuesta se ignora.

import { UUID_RE } from './matchPreview.js';

export const SLUG_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/;
// Palabras reservadas (§2.5): no pueden ser slug; se rechazan sin llamar a la API.
export const RESERVED_SLUGS = [
  'ciudad', 'ciudades', 'buscar', 'mapa', 'todos', 'nuevo', 'nueva', 'reservar', 'crear', 'eventos', 'partidas',
  'fotos', 'img', 'api', 'admin', 'panel', 'club', 'clubes', 'yoinit', 'yoin', 'ayuda', 'contacto', 'privacidad',
  'terminos', 'sitemap', 'index', 'null', 'undefined',
];
export const AMENITIES = [
  'estacionamiento', 'vestuarios', 'duchas', 'cafetin', 'tienda', 'alquiler_raquetas', 'venta_pelotas', 'clases',
  'iluminacion', 'wifi', 'accesible', 'vigilancia',
];
export const DAY_KEYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
export const PHOTO_PATH_RE = /^[0-9a-fA-F-]{36}\/[A-Za-z0-9._-]{1,80}$/;
export const PROFILE_TTL_S = 600;
export const LIVE_TTL_S = 120;
export const API_TIMEOUT_MS = 2500;

const KINDS = ['active', 'unclaimed', 'private'];
const HHMM_RE = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

const str = (v, max = 4000) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null);
const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const int = (v) => (Number.isInteger(v) ? v : null);
const positive = (v) => (num(v) !== null && v > 0 ? v : null);

// Precio «desde» de un club o de un dia. Con precio por turno llegan importe y minutos; sin ellos (servidor anterior)
// se usa el campo viejo, que es por hora: `minutes: null` = «la hora».
function offer(usd, minutes, hourUsd) {
  if (positive(usd) !== null && int(minutes) > 0) return { from: usd, minutes };
  return positive(hourUsd) !== null ? { from: hourUsd, minutes: null } : null;
}

export function isValidSlug(slug) {
  return typeof slug === 'string' && slug.length >= 3 && slug.length <= 60 && SLUG_RE.test(slug) && !RESERVED_SLUGS.includes(slug);
}

// Telefono venezolano -> '+58' + 10 digitos, o null si no se puede normalizar (se omite, no se inventa).
export function normalizePhone(raw) {
  if (typeof raw !== 'string') return null;
  const d = raw.replace(/\D/g, '');
  let ten = null;
  if (/^58\d{10}$/.test(d)) ten = d.slice(2);
  else if (/^0\d{10}$/.test(d)) ten = d.slice(1);
  else if (/^\d{10}$/.test(d)) ten = d;
  return ten && /^[24]/.test(ten) ? `+58${ten}` : null;
}

// Ruta de foto del bucket `club-photos`: `<club_id>/<archivo>`. Un prefijo de bucket o una URL se descartan.
export function cleanPhotoPath(raw) {
  return typeof raw === 'string' && PHOTO_PATH_RE.test(raw) ? raw : null;
}

function parseHours(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const out = {};
  for (const k of DAY_KEYS) {
    const d = raw[k];
    if (!d || typeof d !== 'object') continue;
    if (d.closed === true) {
      out[k] = { closed: true, open: null, close: null };
      continue;
    }
    const close = d.close === '24:00' ? '00:00' : d.close;
    if (typeof d.open === 'string' && HHMM_RE.test(d.open) && typeof close === 'string' && HHMM_RE.test(close)) {
      out[k] = { closed: false, open: d.open, close };
    }
  }
  return Object.keys(out).length ? out : null;
}

function parseNearby(raw) {
  if (!Array.isArray(raw)) return [];
  const out = [];
  for (const n of raw) {
    if (!n || typeof n !== 'object') continue;
    const slug = typeof n.slug === 'string' && isValidSlug(n.slug) ? n.slug : null;
    const name = str(n.name, 120);
    if (!slug || !name) continue;
    const price = offer(n.from_usd, n.from_minutes, n.from_hour_usd);
    out.push({
      slug,
      name,
      city: str(n.city, 80),
      cover: cleanPhotoPath(n.cover),
      courts: int(n.courts) !== null && n.courts > 0 ? n.courts : null,
      from: price?.from ?? null,
      fromMinutes: price?.minutes ?? null,
    });
    if (out.length >= 4) break;
  }
  return out;
}

// Valida `?part=profile`. null = respuesta inservible (la Function responde 503, nunca 404).
export function parseProfile(raw) {
  if (!raw || typeof raw !== 'object') return null;
  if (raw.state === 'not_found') return { state: 'not_found' };
  if (raw.state === 'redirect') {
    return typeof raw.slug === 'string' && isValidSlug(raw.slug) ? { state: 'redirect', slug: raw.slug } : null;
  }
  if (raw.state === 'gone') {
    const c = raw.club && typeof raw.club === 'object' ? raw.club : {};
    const name = str(c.name, 120);
    return name ? { state: 'gone', club: { name, city: str(c.city, 80) }, nearby: parseNearby(raw.nearby) } : null;
  }
  if (raw.state !== 'ok') return null;
  if (typeof raw.slug !== 'string' || !isValidSlug(raw.slug) || !KINDS.includes(raw.kind)) return null;
  const c = raw.club && typeof raw.club === 'object' ? raw.club : null;
  const name = c && str(c.name, 120);
  if (!name) return null;
  const lat = num(c.lat);
  const lng = num(c.lng);
  const hasGeo = lat !== null && lng !== null && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;
  const photos = (Array.isArray(c.photos) ? c.photos : []).map(cleanPhotoPath).filter(Boolean).slice(0, 20);
  const p = raw.page && typeof raw.page === 'object' ? raw.page : {};
  const co = raw.courts && typeof raw.courts === 'object' ? raw.courts : {};
  const cov = co.by_coverage && typeof co.by_coverage === 'object' ? co.by_coverage : {};
  const bySport = (Array.isArray(co.by_sport) ? co.by_sport : [])
    .map((s) => (s && typeof s === 'object' && str(s.name, 60) && int(s.count) > 0 ? { slug: str(s.slug, 40), name: str(s.name, 60), count: s.count } : null))
    .filter(Boolean);
  const pr = raw.price && typeof raw.price === 'object' ? raw.price : null;
  const price = pr ? offer(pr.from_usd, pr.minutes, pr.from_hour_usd) : null;
  const rawTo = price ? (price.minutes === null ? pr.to_hour_usd : pr.to_usd) : null;
  const to = price ? (num(rawTo) !== null && rawTo >= price.from ? rawTo : price.from) : null;
  const instagram = typeof p.instagram === 'string' && /^[A-Za-z0-9._]{1,30}$/.test(p.instagram) ? p.instagram : null;
  const tagline = str(p.tagline, 90);
  return {
    state: 'ok',
    slug: raw.slug,
    kind: raw.kind,
    // Indexabilidad derivada de state y kind (matriz de §4.1): la API real no la decide la web. `indexable: false`
    // explicito en la respuesta (si algun dia llega) si manda y fuerza noindex.
    indexable: raw.indexable !== false,
    club: {
      name,
      description: str(c.description, 3000),
      address: str(c.address, 300),
      city: str(c.city, 80),
      state: str(c.state, 80),
      lat: hasGeo ? lat : null,
      lng: hasGeo ? lng : null,
      phone: normalizePhone(c.phone),
      whatsapp: normalizePhone(c.whatsapp),
      placeId: typeof c.google_place_id === 'string' && /^[A-Za-z0-9_-]{10,200}$/.test(c.google_place_id) ? c.google_place_id : null,
      photos,
      openingHours: parseHours(c.opening_hours),
      updatedAt: typeof c.updated_at === 'string' && !Number.isNaN(Date.parse(c.updated_at)) ? c.updated_at : null,
    },
    page: {
      tagline: tagline && tagline.length >= 10 && !/https?:\/\//i.test(tagline) ? tagline : null,
      amenities: (Array.isArray(p.amenities) ? p.amenities : []).filter((a, i, arr) => AMENITIES.includes(a) && arr.indexOf(a) === i),
      instagram,
      // Conservador: solo `true` explicito muestra horas libres.
      showAvailability: p.show_availability === true,
    },
    courts: {
      total: int(co.total) !== null && co.total >= 0 ? co.total : 0,
      bySport,
      byCoverage: { outdoor: int(cov.outdoor) > 0 ? cov.outdoor : 0, covered: int(cov.covered) > 0 ? cov.covered : 0, indoor: int(cov.indoor) > 0 ? cov.indoor : 0 },
    },
    price: price ? { from: price.from, to, minutes: price.minutes } : null,
    nearby: parseNearby(raw.nearby),
  };
}

// Valida `?list=directory`: { clubs: [...] } o null. Cada club con landing es indexable (activo, sin reclamar o privado listado).
export function parseDirectory(raw) {
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.clubs)) return null;
  const clubs = [];
  for (const c of raw.clubs) {
    if (!c || typeof c !== 'object') continue;
    const slug = typeof c.slug === 'string' && isValidSlug(c.slug) ? c.slug : null;
    const name = str(c.name, 120);
    if (!slug || !name) continue;
    const photos = (Array.isArray(c.photos) ? c.photos : []).map(cleanPhotoPath).filter(Boolean).slice(0, 5);
    const cover = cleanPhotoPath(c.cover) || photos[0] || null;
    const last = typeof c.lastmod === 'string' && !Number.isNaN(Date.parse(c.lastmod)) ? new Date(c.lastmod).toISOString().slice(0, 10) : null;
    const price = offer(c.from_usd, c.from_minutes, c.from_hour_usd);
    clubs.push({
      slug,
      name,
      city: str(c.city, 80),
      state: str(c.state, 80),
      cover,
      photos: cover && !photos.includes(cover) ? [cover, ...photos].slice(0, 5) : photos,
      courts: int(c.courts) !== null && c.courts > 0 ? c.courts : null,
      from: price?.from ?? null,
      fromMinutes: price?.minutes ?? null,
      lastmod: last,
      // Opcionales (backend): sin ellos la pagina se ve como hoy. Nunca se inventan.
      kind: KINDS.includes(c.kind) ? c.kind : null,
      freeSlotsToday: int(c.free_slots_today) !== null && c.free_slots_today > 0 ? c.free_slots_today : null,
      sports: (Array.isArray(c.sports) ? c.sports : []).filter((x) => typeof x === 'string' && /^[a-z][a-z0-9_]{0,30}$/.test(x)).slice(0, 8),
    });
    if (clubs.length >= 2000) break;
  }
  return { clubs };
}

// Valida `?part=live`. Descarta lo que no encaje; nunca lanza. null = respuesta inservible.
export function parseLive(raw, now = new Date()) {
  if (!raw || typeof raw !== 'object') return null;
  // `{state:'not_found'}` (200): el club dejo de ser visible entre el perfil y el vivo. Se trata como vivo no disponible.
  if (raw.state === 'not_found') return null;
  const generatedAt = typeof raw.generated_at === 'string' && !Number.isNaN(Date.parse(raw.generated_at)) ? new Date(raw.generated_at) : null;
  const days = [];
  for (const d of Array.isArray(raw.days) ? raw.days : []) {
    if (!d || typeof d !== 'object' || typeof d.date !== 'string' || !DATE_RE.test(d.date) || Number.isNaN(Date.parse(`${d.date}T00:00:00Z`))) continue;
    const slots = [];
    for (const s of Array.isArray(d.slots) ? d.slots : []) {
      if (s && typeof s === 'object' && typeof s.start === 'string' && HHMM_RE.test(s.start) && int(s.courts_free) > 0) {
        if (!slots.some((x) => x.start === s.start)) slots.push({ start: s.start, courtsFree: s.courts_free });
      }
    }
    slots.sort((a, b) => a.start.localeCompare(b.start));
    const price = offer(d.price_from_usd, d.price_from_minutes, d.price_from_hour_usd);
    days.push({
      date: d.date,
      closed: d.closed === true,
      priceFrom: price?.from ?? null,
      priceMinutes: price?.minutes ?? null,
      slots: d.closed === true ? [] : slots,
    });
  }
  days.sort((a, b) => a.date.localeCompare(b.date));
  const matches = [];
  for (const m of Array.isArray(raw.matches) ? raw.matches : []) {
    if (!m || typeof m !== 'object') continue;
    const startsAt = new Date(m.starts_at);
    const total = int(m.slots_total);
    const left = int(m.slots_left);
    if (typeof m.id !== 'string' || !UUID_RE.test(m.id) || Number.isNaN(startsAt.getTime())) continue;
    if (total === null || left === null || total <= 0 || left <= 0 || left > total || startsAt.getTime() < now.getTime()) continue;
    const lo = int(m.category_min) >= 1 && m.category_min <= 7 ? m.category_min : null;
    const hi = int(m.category_max) >= 1 && m.category_max <= 7 ? m.category_max : null;
    matches.push({
      id: m.id.toLowerCase(),
      startsAt,
      format: m.format === 'americana' ? 'americana' : 'standard',
      matchType: m.match_type === 'competitive' ? 'competitive' : 'friendly',
      courtName: str(m.court_name, 60),
      categoryMin: lo !== null && hi !== null ? Math.min(lo, hi) : null,
      categoryMax: lo !== null && hi !== null ? Math.max(lo, hi) : null,
      slotsTotal: total,
      slotsLeft: left,
      price: num(m.price_per_player_usd) !== null && m.price_per_player_usd >= 0 ? m.price_per_player_usd : null,
    });
  }
  matches.sort((a, b) => a.startsAt - b.startsAt);
  const events = [];
  for (const ev of Array.isArray(raw.events) ? raw.events : []) {
    if (!ev || typeof ev !== 'object') continue;
    const startsAt = new Date(ev.starts_at);
    const endsAt = ev.ends_at ? new Date(ev.ends_at) : null;
    const title = str(ev.title, 120);
    if (typeof ev.id !== 'string' || !UUID_RE.test(ev.id) || Number.isNaN(startsAt.getTime()) || !title) continue;
    if (ev.kind !== 'class' && ev.kind !== 'tournament') continue;
    if (startsAt.getTime() < now.getTime()) continue;
    const lo = int(ev.category_min) >= 1 && ev.category_min <= 7 ? ev.category_min : null;
    const hi = int(ev.category_max) >= 1 && ev.category_max <= 7 ? ev.category_max : null;
    events.push({
      id: ev.id.toLowerCase(),
      kind: ev.kind,
      title,
      excerpt: str(ev.description_excerpt, 200),
      startsAt,
      endsAt: endsAt && !Number.isNaN(endsAt.getTime()) && endsAt > startsAt ? endsAt : null,
      price: num(ev.price_usd) !== null && ev.price_usd >= 0 ? ev.price_usd : null,
      priceMode: ['per_person', 'per_pair', 'per_player'].includes(ev.price_mode) ? ev.price_mode : null,
      categoryMin: lo !== null && hi !== null ? Math.min(lo, hi) : null,
      categoryMax: lo !== null && hi !== null ? Math.max(lo, hi) : null,
      gender: ['male', 'female', 'mixed'].includes(ev.gender) ? ev.gender : 'any',
      spotsLeft: int(ev.spots_left) !== null && ev.spots_left >= 0 ? ev.spots_left : null,
      registrationOpen: ev.registration_open === true,
      instructor: str(ev.instructor_name, 80),
    });
  }
  events.sort((a, b) => a.startsAt - b.startsAt);
  // Turno del club (30, 60 o 90). Sin el dato se habla de horas, como con medias horas.
  const stepMinutes = [30, 60, 90].includes(raw.step_minutes) ? raw.step_minutes : null;
  return { generatedAt, stepMinutes, days: days.slice(0, 7), matches: matches.slice(0, 6), events: events.slice(0, 6) };
}

// ---------------------------------------------------------------- carga con cache

const CACHE_ORIGIN = 'https://club-page-cache.invalid';

// `cache` = objeto con match(Request) y put(Request, Response) (la Cache API de Workers); sin el, no se cachea.
async function cached(cache, key, ttl, fetcher) {
  if (cache) {
    try {
      const hit = await cache.match(new Request(key));
      if (hit) return await hit.json();
    } catch {
      /* sin cache: se pide a la API */
    }
  }
  const body = await fetcher();
  if (body && cache) {
    try {
      await cache.put(new Request(key), new Response(JSON.stringify(body), { headers: { 'Cache-Control': `public, max-age=${ttl}`, 'Content-Type': 'application/json' } }));
    } catch {
      /* no cacheable: se sirve igual */
    }
  }
  return body;
}

// query: { slug, part } o { list: 'directory' }.
async function callApi(env, query, { fetchImpl = fetch, timeoutMs = API_TIMEOUT_MS } = {}) {
  if (!env || !env.CLUB_PAGE_API_URL || !env.CLUB_PAGE_API_KEY) return null;
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const api = new URL(env.CLUB_PAGE_API_URL);
    for (const [k, v] of Object.entries(query)) api.searchParams.set(k, v);
    const res = await fetchImpl(api, { signal: ctl.signal, headers: { accept: 'application/json', 'x-yoinit-web': env.CLUB_PAGE_API_KEY } });
    if (res.status !== 200) return null;
    return await res.json();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

// { ok:true, profile } | { ok:false }. ok:false = fallo nuestro (503, nunca 404).
export async function loadProfile(env, slug, opts = {}) {
  const raw = await cached(opts.cache, `${CACHE_ORIGIN}/profile/${slug}`, PROFILE_TTL_S, async () => {
    const body = await callApi(env, { slug, part: 'profile' }, opts);
    return parseProfile(body) ? body : null;
  });
  const profile = parseProfile(raw);
  return profile ? { ok: true, profile } : { ok: false };
}

// { ok:true, live } | { ok:false }. ok:false = secciones vivas en estado de error y HTML con cache corto.
export async function loadLive(env, slug, opts = {}) {
  const now = opts.now || new Date();
  const raw = await cached(opts.cache, `${CACHE_ORIGIN}/live/${slug}`, LIVE_TTL_S, async () => {
    const body = await callApi(env, { slug, part: 'live' }, opts);
    return parseLive(body, now) ? body : null;
  });
  const live = parseLive(raw, now);
  return live ? { ok: true, live } : { ok: false };
}

export const DIRECTORY_TTL_S = 600;

// { ok:true, directory:{clubs} } | { ok:false }. ok:false = fallo nuestro (503).
export async function loadDirectory(env, opts = {}) {
  const raw = await cached(opts.cache, `${CACHE_ORIGIN}/directory`, DIRECTORY_TTL_S, async () => {
    const body = await callApi(env, { list: 'directory' }, opts);
    return parseDirectory(body) ? body : null;
  });
  const directory = parseDirectory(raw);
  return directory ? { ok: true, directory } : { ok: false };
}
