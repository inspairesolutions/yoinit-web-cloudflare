// APP-SHARE-003 — Generador puro de la vista previa (Open Graph) y del resumen de /partidas/:id.
// Sin dependencias de Workers: se prueba con `node --test tests/`.

export const UUID_RE = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;

const OG_IMAGE_PATH = '/assets/images/og-yoinit-1200x630.png';
const DAYS = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const VE_OFFSET_MS = -4 * 3600 * 1000; // Venezuela: UTC-4 todo el año, sin horario de verano.

export function escapeHtml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// Valida la forma del resumen que devuelve la edge function. Todo lo que no encaje se
// descarta (null): ante la duda, la landing genérica.
export function parseSummary(raw) {
  if (!raw || typeof raw !== 'object') return null;
  // Partida pública de un club privado (backend 0273): `{ private_club: true }` y nada más.
  if (raw.private_club === true) return { privateClub: true };
  const startsAt = new Date(raw.starts_at);
  const str = (v) => (typeof v === 'string' && v.trim() ? v.trim() : null);
  const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
  const total = num(raw.total_slots);
  const free = num(raw.free_slots);
  if (Number.isNaN(startsAt.getTime()) || !str(raw.sport) || total === null || free === null) return null;
  if (!['open', 'full', 'completed'].includes(raw.status)) return null;
  return {
    sport: str(raw.sport),
    startsAt,
    venueName: str(raw.venue_name),
    zone: str(raw.zone),
    levelMin: num(raw.level_min),
    levelMax: num(raw.level_max),
    // APP-SHARE-009: si falta (función sin desplegar) o trae algo raro, partida normal.
    format: raw.format === 'americana' ? 'americana' : 'standard',
    matchType: raw.match_type === 'competitive' ? 'competitive' : 'friendly',
    totalSlots: total,
    freeSlots: free,
    status: raw.status,
    // Partidas sembradas (Ola 5): solo si el resumen trae is_seeded === true. Sin el campo
    // (partida normal o backend viejo) todo queda como antes.
    ...(raw.is_seeded === true
      ? {
          seeded: true,
          pricePerPlayer: num(raw.price_per_player_usd),
          firstFreeAlive: raw.first_free_alive === true,
        }
      : {}),
  };
}

// $8, $12,50; precio 0 = "Gratis". null = sin precio conocido.
export function formatPrice(usd) {
  if (usd === null || usd === undefined || !Number.isFinite(usd)) return null;
  if (usd <= 0) return 'Gratis';
  return Number.isInteger(usd) ? `$${usd}` : `$${usd.toFixed(2).replace('.', ',')}`;
}

export function venueParts(date) {
  const d = new Date(date.getTime() + VE_OFFSET_MS); // getUTC* sobre la hora corrida = hora de Venezuela
  const pad = (n) => String(n).padStart(2, '0');
  return {
    day: DAYS[d.getUTCDay()],
    dayOfMonth: d.getUTCDate(),
    month: MONTHS[d.getUTCMonth()],
    time: `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`, // 24 h
  };
}

// Escala de categorias (2026-11-08): la BD guarda una habilidad ascendente en [1, 7]; se muestra
// la categoria entera 1 (experta) a 7 (principiante). valor = 8 - habilidad; categoria = ceil(round4(valor)).
// Misma formula que _shared/levelCategory.ts del backend y que la app.
const MIN_SKILL = 1;
const MAX_SKILL = 7;

export function skillToCategory(skill) {
  const clamped = Math.min(MAX_SKILL, Math.max(MIN_SKILL, skill));
  const value = Math.round((8 - clamped) * 10000) / 10000;
  return Math.min(7, Math.max(1, Math.ceil(value)));
}

// min_level = habilidad minima (categoria mas floja que entra); max_level = habilidad maxima
// (categoria mas fuerte que entra). Un limite que no restringe (min <= 1, max >= 7) se ignora.
export function levelLabel(s) {
  const lo = s.levelMin !== null && s.levelMin > MIN_SKILL ? s.levelMin : null;
  const hi = s.levelMax !== null && s.levelMax < MAX_SKILL ? s.levelMax : null;
  if (lo === null && hi === null) return null;
  if (lo !== null && hi !== null) {
    const worst = skillToCategory(lo);
    const best = skillToCategory(hi);
    if (best === worst) return `Categoría ${best}`;
    // Rango invertido o imposible: no se inventa nada.
    if (best > worst) return null;
    return `Categorías ${best} a ${worst}`;
  }
  return lo !== null ? `Categoría ${skillToCategory(lo)} o mejor` : `Categoría ${skillToCategory(hi)} o peor`;
}

function slotsHeadline(s) {
  if (s.status === 'completed') return 'Partida terminada';
  if (s.freeSlots <= 0) return 'Partida completa';
  return s.freeSlots === 1 ? 'Falta 1' : `Faltan ${s.freeSlots}`;
}

function americanaHeadline(s) {
  if (s.status === 'completed') return 'Americana terminada';
  if (s.freeSlots <= 0) return 'Americana completa';
  return `Americana · ${s.totalSlots} jugadores`;
}

export function ogTitle(s) {
  const p = venueParts(s.startsAt);
  const head = s.format === 'americana' ? americanaHeadline(s) : slotsHeadline(s);
  const price = s.seeded && s.status === 'open' && s.freeSlots > 0 ? formatPrice(s.pricePerPlayer) : null;
  return price ? `${head} · ${price} · ${p.day} ${p.time}` : `${head} · ${p.day} ${p.time}`;
}

export function ogDescription(s) {
  return [s.sport, levelLabel(s), s.venueName, s.seeded ? 'Organiza YoinIt' : null].filter(Boolean).join(' · ');
}

export function ogTags(s, pageUrl, origin) {
  return ogBlock(ogTitle(s), ogDescription(s), pageUrl, origin);
}

function ogBlock(rawTitle, rawDesc, pageUrl, origin) {
  const title = escapeHtml(rawTitle);
  const desc = escapeHtml(rawDesc);
  return [
    '<meta property="og:type" content="website">',
    '<meta property="og:site_name" content="YoinIt">',
    '<meta property="og:locale" content="es_VE">',
    `<meta property="og:title" content="${title}">`,
    `<meta property="og:description" content="${desc}">`,
    `<meta property="og:url" content="${escapeHtml(pageUrl)}">`,
    `<meta property="og:image" content="${escapeHtml(origin + OG_IMAGE_PATH)}">`,
    '<meta property="og:image:width" content="1200">',
    '<meta property="og:image:height" content="630">',
    '<meta name="twitter:card" content="summary_large_image">',
    `<meta name="twitter:title" content="${title}">`,
    `<meta name="twitter:description" content="${desc}">`,
  ].join('\n');
}

export function summaryBlock(s) {
  const p = venueParts(s.startsAt);
  const when = `${p.day} ${p.dayOfMonth} ${p.month} · ${p.time}`;
  const place = [s.venueName, s.zone].filter(Boolean).join(' · ');
  const kind = s.matchType === 'competitive' ? 'Competitivo' : 'Amistoso';
  const am = s.format === 'americana';
  const meta = [am ? 'Americana' : null, s.sport, levelLabel(s), kind].filter(Boolean).join(' · ');
  const slots =
    s.status === 'completed'
      ? am ? 'Esta americana ya terminó.' : 'Esta partida ya terminó.'
      : s.freeSlots <= 0
        ? am
          ? `Completa: ${s.totalSlots} de ${s.totalSlots} cupos ocupados.`
          : `Completa: ${s.totalSlots} de ${s.totalSlots} plazas ocupadas.`
        : am
          ? `${s.totalSlots} jugadores · ${s.freeSlots} ${s.freeSlots === 1 ? 'cupo libre' : 'cupos libres'}`
          : `${s.freeSlots} ${s.freeSlots === 1 ? 'plaza libre' : 'plazas libres'} de ${s.totalSlots}`;
  const price = s.seeded ? formatPrice(s.pricePerPlayer) : null;
  const seededLines = s.seeded
    ? [
        `  <p class="partida-summary-organizer">${escapeHtml(price && price !== 'Gratis' ? `Organiza YoinIt · ${price} por plaza` : 'Organiza YoinIt')}</p>`,
        s.firstFreeAlive && s.status === 'open' && s.freeSlots > 0
          ? '  <p class="partida-summary-promo">El primero que se una juega gratis</p>'
          : '',
        '  <p class="partida-summary-note">Necesitas la última versión de la app para unirte.</p>',
      ]
    : [];
  return [
    '<div class="partida-summary">',
    `  <p class="partida-summary-when">${escapeHtml(when)}</p>`,
    `  <p class="partida-summary-meta">${escapeHtml(meta)}</p>`,
    place ? `  <p class="partida-summary-place">${escapeHtml(place)}</p>` : '',
    `  <p class="partida-summary-slots">${escapeHtml(slots)}</p>`,
    ...seededLines,
    '</div>',
  ].filter(Boolean).join('\n');
}

const OG_RANGE = /<!--OG-START-->[\s\S]*?<!--OG-END-->/;
const SUMMARY_MARK = '<!--MATCH-SUMMARY-->';

// Inyecta título, descripción, etiquetas OG y bloque de resumen en la landing. Si falta
// algún marcador devuelve el HTML tal cual en esa parte (nunca lanza).
export const PRIVATE_CLUB_TITLE = 'Esta partida es de un club privado';
export const PRIVATE_CLUB_TEXT = 'Pídele a quien te la mandó que te invite desde la app.';

// Partida de un club privado (docs/clubes-privados.md §5.5): sin hora, plantilla, precio ni Open Graph con datos.
export function applyPrivateClub(html, { pageUrl, origin }) {
  const title = escapeHtml(`${PRIVATE_CLUB_TITLE} — YoinIt`);
  const desc = escapeHtml(`${PRIVATE_CLUB_TITLE}. ${PRIVATE_CLUB_TEXT}`);
  return html
    .replace(/<title>[\s\S]*?<\/title>/, () => `<title>${title}</title>`)
    .replace(/<meta name="description" content="[^"]*">/, () => `<meta name="description" content="${desc}">`)
    .replace(OG_RANGE, () => `<!--OG-START-->\n${ogBlock(PRIVATE_CLUB_TITLE, `${PRIVATE_CLUB_TITLE}. ${PRIVATE_CLUB_TEXT}`, pageUrl, origin)}\n<!--OG-END-->`)
    .replace(/<h1 class="partida-title">[\s\S]*?<\/h1>/, () => `<h1 class="partida-title">${PRIVATE_CLUB_TITLE}</h1>`)
    .replace(/(<p class="partida-text" data-state="with-id">)[\s\S]*?(<\/p>)/, (_m, a, b) => `${a}${PRIVATE_CLUB_TEXT}${b}`)
    .replace(SUMMARY_MARK, '');
}

export function applyPreview(html, summary, opts) {
  if (summary.privateClub) return applyPrivateClub(html, opts);
  const { pageUrl, origin } = opts;
  const title = escapeHtml(`${ogTitle(summary)} — YoinIt`);
  const desc = escapeHtml(ogDescription(summary));
  let out = html
    .replace(/<title>[\s\S]*?<\/title>/, () => `<title>${title}</title>`)
    .replace(/<meta name="description" content="[^"]*">/, () => `<meta name="description" content="${desc}">`)
    .replace(OG_RANGE, () => `<!--OG-START-->\n${ogTags(summary, pageUrl, origin)}\n<!--OG-END-->`)
    .replace(SUMMARY_MARK, () => summaryBlock(summary));
  return out;
}
