// Landing por club (/clubes/<slug>/): render en servidor. Especificacion: docs/club-landing.md (§4 a §8).
// Modulo puro (sin APIs de Workers): se prueba con `node --test tests/`. Todo texto del club se escapa;
// no se pinta nunca una URL escrita por el club (§8.4).

import { APP_STORE_URL, CSP as PAGE_CSP, ORIGIN, PLAY_STORE_URL, caracasIso, jsonLdScript } from './openMatches.js';
import { escapeHtml as e, formatPrice } from './matchPreview.js';
import { DAY_KEYS } from './clubData.js';
import { qrSvg } from '../../assets/js/club-qr.js';

export { ORIGIN, APP_STORE_URL, PLAY_STORE_URL };
// Misma CSP que /categorias/* (Meta Pixel y GA4 tras consentimiento): un test comprueba la sincronia con _headers.
export const CSP = PAGE_CSP;
export const CACHE_PAGE_OK = 'public, max-age=0, s-maxage=60';
export const CACHE_PAGE_DEGRADED = 'public, max-age=0, s-maxage=10';
export const CACHE_STATE = 'public, max-age=0, s-maxage=60';
export const CACHE_PRIVATE = 'private, max-age=0';
export const ASSET_VERSION = '20261214';
export const CLUBS_PATH = '/clubes/';
export const SITE_NAME = 'YoinIt';
export const IMG_WIDTHS = [480, 800, 1200, 1600];
export const SLOT_BAND_LIMIT = 8;

const MONTHS_LONG = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const MONTHS_SHORT = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const WEEKDAYS_LONG = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
const WEEKDAYS_SHORT = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
// DAY_KEYS empieza en lunes; getUTCDay() en domingo.
const DOW_TO_KEY = [6, 0, 1, 2, 3, 4, 5];
const DAY_NAMES_CAP = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'];

const pad = (n) => String(n).padStart(2, '0');
const attr = e;

// ---------------------------------------------------------------- fechas (Caracas, UTC-4 todo el año)

export function caracas(date) {
  const d = new Date(date.getTime() - 4 * 3600 * 1000);
  return { y: d.getUTCFullYear(), m: d.getUTCMonth(), d: d.getUTCDate(), dow: d.getUTCDay(), h: d.getUTCHours(), min: d.getUTCMinutes() };
}
const dateStr = (p) => `${p.y}-${pad(p.m + 1)}-${pad(p.d)}`;
export const todayStr = (now) => dateStr(caracas(now));

function ymd(str) {
  const [y, m, d] = str.split('-').map(Number);
  return { y, m: m - 1, d, dow: new Date(Date.UTC(y, m - 1, d)).getUTCDay() };
}
export function addDays(str, n) {
  const t = new Date(Date.UTC(...(([y, m, d]) => [y, m - 1, d + n])(str.split('-').map(Number))));
  return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`;
}
const longDay = (str) => {
  const p = ymd(str);
  return `${WEEKDAYS_LONG[p.dow]} ${p.d} de ${MONTHS_LONG[p.m]}`;
};

// ---------------------------------------------------------------- textos derivados

export function sportName(profile) {
  const s = profile.courts.bySport;
  return s.length === 1 ? s[0].name.toLowerCase() : '';
}
const isPadel = (profile) => sportName(profile) === 'pádel';
const placeOf = (club) => club.city || club.state || '';
const zoneOf = (club) => [...new Set([club.city, club.state].filter(Boolean))].join(', ');

export function courtsLabel(profile) {
  const n = profile.courts.total;
  if (!n) return '';
  const dep = sportName(profile);
  return `${n} ${n === 1 ? 'cancha' : 'canchas'}${dep ? ` de ${dep}` : ''}`;
}

function coverageLabel(profile) {
  const c = profile.courts.byCoverage;
  const parts = [];
  if (c.covered) parts.push(`${c.covered} ${c.covered === 1 ? 'techada' : 'techadas'}`);
  if (c.outdoor) parts.push(`${c.outdoor} al aire libre`);
  if (c.indoor) parts.push(`${c.indoor} ${c.indoor === 1 ? 'cerrada' : 'cerradas'}`);
  return parts.join(' · ');
}

// "Cat 5-6", "Cat 4", "Todas". Las categorias del contrato ya vienen como 1 (experta) a 7 (principiante).
export function categoryBadge(lo, hi) {
  if (lo === null || hi === null || (lo <= 1 && hi >= 7)) return 'Todas';
  return lo === hi ? `Cat ${lo}` : `Cat ${lo}-${hi}`;
}

const priceText = (usd) => formatPrice(usd);
// «$14 el turno de 90 min»; sin minutos (servidor anterior) el importe es por hora.
const priceUnit = (usd, minutes) => (minutes ? `${priceText(usd)} el turno de ${minutes} min` : `${priceText(usd)} la hora`);
// El mas barato por minuto; se ensena su precio real con su duracion.
const cheapest = (clubs) => clubs.reduce((best, c) => (best === null || c.from / (c.fromMinutes ?? 60) < best.from / (best.fromMinutes ?? 60) ? c : best), null);

// Recorta en palabra completa y sin puntos suspensivos.
export function trimTo(text, max) {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (clean.length <= max) return clean;
  const cut = clean.slice(0, max + 1);
  const at = cut.lastIndexOf(' ');
  return (at > 0 ? cut.slice(0, at) : clean.slice(0, max)).replace(/[\s,;:.-]+$/, '');
}

export function pageTitle(profile) {
  const c = profile.club.name;
  const city = placeOf(profile.club);
  const dep = sportName(profile);
  const inCity = city ? ` en ${city}` : '';
  let options;
  if (profile.kind === 'private') {
    options = [`${c}, club privado${inCity} | ${SITE_NAME}`, `${c}, club privado | ${SITE_NAME}`, `${c} | ${SITE_NAME}`];
  } else if (profile.kind === 'unclaimed') {
    options = [dep ? `${c}, ${dep}${inCity} | ${SITE_NAME}` : `${c}${inCity} | ${SITE_NAME}`, `${c}${inCity} | ${SITE_NAME}`, `${c} | ${SITE_NAME}`];
  } else {
    options = [
      `${c}: reserva cancha${dep ? ` de ${dep}` : ''}${inCity} | ${SITE_NAME}`,
      dep ? `${c}, ${dep}${inCity} | ${SITE_NAME}` : `${c}${inCity} | ${SITE_NAME}`,
      `${c}${inCity} | ${SITE_NAME}`,
      `${c} | ${SITE_NAME}`,
    ];
  }
  return options.find((t) => t.length <= 60) ?? options[options.length - 1];
}

export function pageDescription(profile) {
  const c = profile.club.name;
  const city = placeOf(profile.club);
  const dep = sportName(profile);
  const inCity = city ? ` en ${city}` : '';
  let text;
  if (profile.kind === 'private') {
    text = `${c} es un club privado${inCity}. Dirección, horario y cómo pedir acceso si eres socio.`;
  } else if (profile.kind === 'unclaimed') {
    text = `${c}${inCity}: cómo llegar, partidas abiertas y cómo armar la tuya desde la app de ${SITE_NAME}.`;
  } else {
    const n = profile.courts.total;
    const canchas = n ? `${n} ${n === 1 ? 'cancha' : 'canchas'}, ` : '';
    const libres = profile.page.showAvailability ? 'horas libres de los próximos 7 días y ' : '';
    const price = profile.price ? ` Desde ${priceUnit(profile.price.from, profile.price.minutes)}.` : '';
    text = `Reserva cancha${dep ? ` de ${dep}` : ''} en ${c}${city ? `, ${city}` : ''}. ${canchas}${libres}partidas abiertas.${price}`;
  }
  return trimTo(text, 155);
}

// ---------------------------------------------------------------- horario de apertura

const keyOfDow = (dow) => DAY_KEYS[DOW_TO_KEY[dow]];

// { open: boolean, text } o null si no hay horario. `now` = Date.
export function openStatus(hours, now) {
  if (!hours) return null;
  const p = caracas(now);
  const t = p.h * 60 + p.min;
  const mins = (hhmm) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3));
  const today = hours[keyOfDow(p.dow)];
  const prev = hours[keyOfDow((p.dow + 6) % 7)];
  if (prev && !prev.closed && mins(prev.close) <= mins(prev.open) && t < mins(prev.close)) {
    return { open: true, text: `Abierto · cierra ${prev.close}` };
  }
  if (today && !today.closed) {
    const o = mins(today.open);
    const c = mins(today.close);
    if (c <= o ? t >= o : t >= o && t < c) return { open: true, text: `Abierto · cierra ${today.close}` };
    if (t < o) return { open: false, text: `Cerrado · abre a las ${today.open}` };
  }
  for (let i = 1; i <= 7; i++) {
    const dow = (p.dow + i) % 7;
    const h = hours[keyOfDow(dow)];
    if (h && !h.closed) {
      return { open: false, text: i === 1 ? `Cerrado · abre mañana ${h.open}` : `Cerrado · abre el ${WEEKDAYS_SHORT[dow]} ${h.open}` };
    }
  }
  return { open: false, text: 'Cerrado' };
}

function hoursRows(hours, now) {
  const todayKey = keyOfDow(caracas(now).dow);
  return DAY_KEYS.map((k, i) => ({ key: k, name: DAY_NAMES_CAP[i], today: k === todayKey, day: hours[k] })).filter((r) => r.day);
}

// "De lunes a viernes, de 07:00 a 23:00. Sábado y domingo, de 08:00 a 22:00." (§7.4, FAQ 3)
export function hoursSummary(hours) {
  const groups = [];
  DAY_KEYS.forEach((k, i) => {
    const d = hours[k];
    if (!d) return;
    const sig = d.closed ? 'closed' : `${d.open}-${d.close}`;
    const last = groups[groups.length - 1];
    if (last && last.sig === sig && last.end === i - 1) last.end = i;
    else groups.push({ sig, start: i, end: i, d });
  });
  const lc = (i) => DAY_NAMES_CAP[i].toLowerCase();
  const sentences = [];
  const closedNames = [];
  for (const g of groups) {
    if (g.d.closed) {
      for (let i = g.start; i <= g.end; i++) closedNames.push(lc(i));
      continue;
    }
    const span = g.end - g.start;
    const label = span === 0 ? DAY_NAMES_CAP[g.start] : span === 1 ? `${DAY_NAMES_CAP[g.start]} y ${lc(g.end)}` : `De ${lc(g.start)} a ${lc(g.end)}`;
    sentences.push(`${label}, de ${g.d.open} a ${g.d.close}.`);
  }
  const plural = (n) => (n.endsWith('s') ? n : `${n}s`);
  if (closedNames.length === 1) sentences.push(`Los ${plural(closedNames[0])} no abre.`);
  else if (closedNames.length > 1) sentences.push(`No abre ${closedNames.map((n) => `los ${plural(n)}`).join(' ni ')}.`);
  return sentences.join(' ');
}

// ---------------------------------------------------------------- enlaces

const photoUrl = (path, w) => `/img/clubes/${path}?w=${w}`;
const clubPath = (slug) => `/clubes/${slug}/`;
export const clubUrl = (slug) => `${ORIGIN}${clubPath(slug)}`;

export function validAction(fecha, hora, now) {
  const f = typeof fecha === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(fecha) ? fecha : null;
  const h = typeof hora === 'string' && /^(?:[01]\d|2[0-3]):(?:00|30)$/.test(hora) ? hora : null;
  if (!f) return { fecha: null, hora: null };
  const today = todayStr(now);
  if (Number.isNaN(Date.parse(`${f}T00:00:00Z`)) || f < today || f > addDays(today, 14)) return { fecha: null, hora: null };
  return { fecha: f, hora: h };
}

function reservarHref(slug, fecha, hora) {
  return `${clubPath(slug)}reservar/${fecha && hora ? `?fecha=${fecha}&hora=${hora}` : ''}`;
}

export const mapsUrl = (club) => {
  if (club.lat !== null) {
    return `https://www.google.com/maps/dir/?api=1&destination=${club.lat},${club.lng}${club.placeId ? `&destination_place_id=${encodeURIComponent(club.placeId)}` : ''}`;
  }
  if (club.address) {
    return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent([club.address, club.city, 'Venezuela'].filter(Boolean).join(', '))}`;
  }
  return null;
};
const wazeUrl = (club) => (club.lat !== null ? `https://waze.com/ul?ll=${club.lat},${club.lng}&navigate=yes` : null);
const waUrl = (club) => (club.whatsapp ? `https://wa.me/${club.whatsapp.slice(1)}?text=${encodeURIComponent('Hola, te escribo desde YoinIt.')}` : null);

// ---------------------------------------------------------------- iconos (trazo 2.2, 24 px)

const ICONS = {
  court: '<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M4 12h16M12 3v18"/>',
  pin: '<path d="M12 21s-7-6.2-7-11.5A7 7 0 0 1 19 9.5C19 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/>',
  roof: '<path d="M3 10l9-6 9 6"/><path d="M5 10v10M19 10v10"/>',
  car: '<path d="M5 16V11l2-5h10l2 5v5"/><path d="M3 16h18v3H3z"/>',
  shower: '<path d="M6 21V7a4 4 0 0 1 8 0"/><path d="M11 10h6"/><path d="M12 14v1M15 14v1M18 14v1M12 18v1M15 18v1M18 18v1"/>',
  hanger: '<path d="M12 7a2 2 0 1 0-2-2"/><path d="M12 7v2l8 5a1.5 1.5 0 0 1-.8 2.8H4.8A1.5 1.5 0 0 1 4 14l8-5"/>',
  cup: '<path d="M5 8h11v6a5 5 0 0 1-5 5h-1a5 5 0 0 1-5-5z"/><path d="M16 10h2a2 2 0 0 1 0 4h-2"/>',
  bag: '<path d="M5 8h14l-1 12H6z"/><path d="M9 8a3 3 0 0 1 6 0"/>',
  racket: '<ellipse cx="10" cy="9" rx="6" ry="7" transform="rotate(-30 10 9)"/><path d="M14 14l6 6"/>',
  ball: '<circle cx="12" cy="12" r="8"/><path d="M5.5 7.5c3 1.5 3 7.5 0 9M18.5 7.5c-3 1.5-3 7.5 0 9"/>',
  board: '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20l4-4 4 4M7 9h6M7 12h3"/>',
  light: '<path d="M9 18h6M10 21h4"/><path d="M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2.1h5c0-.9.4-1.6 1-2.1A6 6 0 0 0 12 3z"/>',
  wifi: '<path d="M3 9a14 14 0 0 1 18 0M6 12.5a9.5 9.5 0 0 1 12 0M9 16a5 5 0 0 1 6 0"/><circle cx="12" cy="19" r=".6"/>',
  access: '<circle cx="12" cy="4.5" r="1.8"/><path d="M12 8v6h5l2 5M12 11h5M9 12.5a5 5 0 1 0 6 7"/>',
  shield: '<path d="M12 3l8 3v6c0 4.5-3.2 7.8-8 9-4.8-1.2-8-4.5-8-9V6z"/><path d="M9 12l2 2 4-4"/>',
  wa: '<path d="M4 20l1.3-3.9A8 8 0 1 1 8 19z"/><path d="M9 9.5c.3 2 1.8 3.8 4 4.7l1.2-1.1 1.8.9"/>',
  phone: '<path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2z"/>',
  ig: '<rect x="4" y="4" width="16" height="16" rx="5"/><circle cx="12" cy="12" r="3.5"/><circle cx="17" cy="7" r=".6"/>',
  nav: '<path d="M20 4L4 11l7 2 2 7z"/>',
  down: '<path d="M6 9l6 6 6-6"/>',
  lock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
  copy: '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V5a1 1 0 0 1 1-1h9"/>',
  prev: '<path d="M15 6l-6 6 6 6"/>',
  next: '<path d="M9 6l6 6-6 6"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
  search: '<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/>',
};
const AMENITY_ICON = {
  estacionamiento: 'car', vestuarios: 'hanger', duchas: 'shower', cafetin: 'cup', tienda: 'bag', alquiler_raquetas: 'racket',
  venta_pelotas: 'ball', clases: 'board', iluminacion: 'light', wifi: 'wifi', accesible: 'access', vigilancia: 'shield',
};
const AMENITY_LABEL = {
  estacionamiento: 'Estacionamiento', vestuarios: 'Vestuarios', duchas: 'Duchas', cafetin: 'Cafetín', tienda: 'Tienda',
  alquiler_raquetas: 'Alquiler de raquetas', venta_pelotas: 'Venta de pelotas', clases: 'Clases', iluminacion: 'Iluminación nocturna',
  wifi: 'Wifi', accesible: 'Acceso para silla de ruedas', vigilancia: 'Vigilancia',
};

const sprite = () => `<svg width="0" height="0" style="position:absolute" aria-hidden="true" focusable="false"><defs>
${Object.entries(ICONS).map(([k, v]) => `<symbol id="i-${k}" viewBox="0 0 24 24"><g fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">${v}</g></symbol>`).join('\n')}
<symbol id="cl-court-lines" viewBox="0 0 400 300" preserveAspectRatio="none"><g fill="none" stroke="currentColor" stroke-width="2.2"><rect x="70" y="40" width="260" height="220" rx="4"/><line x1="200" y1="40" x2="200" y2="260"/><line x1="70" y1="95" x2="330" y2="95"/><line x1="70" y1="205" x2="330" y2="205"/><line x1="200" y1="95" x2="200" y2="205" stroke-dasharray="6 6"/></g></symbol>
</defs></svg>`;

const ic = (name, size = 20) => `<svg class="cl-ic" width="${size}" height="${size}" aria-hidden="true" focusable="false"><use href="#i-${name}"/></svg>`;

// ---------------------------------------------------------------- fotos

function img(path, { w = 800, widths = [480, 800, 1200], sizes, width, height, alt, eager = false, cls = '' }) {
  const srcset = widths.map((x) => `${photoUrl(path, x)} ${x}w`).join(', ');
  return `<img${cls ? ` class="${cls}"` : ''} src="${photoUrl(path, w)}" srcset="${srcset}" sizes="${sizes}" width="${width}" height="${height}" alt="${attr(alt)}"${eager ? ' fetchpriority="high"' : ' loading="lazy" decoding="async"'}>`;
}

const SIZES_HERO = '(min-width: 1080px) 760px, 100vw';

function placeholder(profile) {
  return `<div class="cl-ph" aria-hidden="true"><svg class="cl-ph__court" preserveAspectRatio="none"><use href="#cl-court-lines"/></svg><span class="cl-ph__ic">${ic('court', 48)}</span></div>`;
}

function mediaBlock(profile) {
  const { photos, name } = profile.club;
  if (!photos.length) return `<div class="cl-media cl-media--none">${placeholder(profile)}</div>`;
  const n = photos.length;
  const side = photos.slice(1, 5);
  const gal = (p, i, inner, cls = '') => `<a class="${cls}" href="${photoUrl(p, 1600)}" data-gallery aria-label="${attr(`${name}, ver foto ${i + 1} de ${n}`)}">${inner}</a>`;
  const hero = gal(photos[0], 0, img(photos[0], { w: 1200, widths: [480, 800, 1200], sizes: SIZES_HERO, width: 1200, height: 900, alt: name, eager: true }), 'cl-media__main');
  const tiles = side.map((p, i) => {
    const last = i === side.length - 1;
    const label = last && n > 1 ? `<span class="cl-media__more">Ver las ${n} fotos</span>` : '';
    return gal(p, i + 1, `${img(p, { w: 480, widths: [480, 800], sizes: '(min-width: 1080px) 190px, 1px', width: 480, height: 360, alt: `${name}, foto ${i + 2} de ${n}` })}${label}`, 'cl-media__tile');
  }).join('');
  return `<div class="cl-media cl-media--n${Math.min(n, 5)}">
${hero}
${n > 1 ? `<span class="cl-count" aria-hidden="true">1/${n}</span>` : ''}
${side.length ? `<div class="cl-media__side cl-media__side--${side.length}">${tiles}</div>` : ''}
</div>`;
}

function photosSection(profile) {
  const { photos, name } = profile.club;
  if (photos.length < 2) return '';
  const n = photos.length;
  const shown = photos.slice(0, 8);
  const rest = photos.slice(8).map((p) => `<a hidden href="${photoUrl(p, 1600)}" data-gallery tabindex="-1" aria-hidden="true"></a>`).join('');
  const thumbs = shown.map((p, i) => {
    const last = i === shown.length - 1;
    return `<a class="cl-thumb" href="${photoUrl(p, 1600)}" data-gallery aria-label="${attr(last ? `Ver las ${n} fotos` : `${name}, ver foto ${i + 1} de ${n}`)}">${img(p, { w: 480, widths: [480, 800], sizes: '240px', width: 240, height: 180, alt: `${name}, foto ${i + 1} de ${n}` })}${last ? `<span class="cl-thumb__more">Ver las ${n} fotos</span>` : ''}</a>`;
  }).join('');
  return `<section class="cl-sec cl-photos" id="fotos" aria-labelledby="fotos-t">
  <div class="cl-sec__h"><h2 class="cl-sh" id="fotos-t">Fotos</h2></div>
  <div class="cl-strip">${thumbs}</div>${rest}
</section>`;
}

// ---------------------------------------------------------------- botones hacia la app

function appLink({ href, label, cls, cta, slug, path, extra = '', icon = '', aria = '' }) {
  const deep = path ? ` data-app-path="${attr(path)}"` : '';
  return `<a class="cl-btn ${cls}" href="${attr(href)}" rel="nofollow" data-app-link data-club-cta="${cta}" data-club-slug="${attr(slug)}"${deep}${extra}${aria ? ` aria-label="${attr(aria)}"` : ''}>${icon}${e(label)}</a>`;
}

function mainCta(profile) {
  const slug = profile.slug;
  if (profile.kind === 'unclaimed') {
    return { label: 'Crear partida aquí', href: `${clubPath(slug)}crear/`, cta: 'crear', path: `/clubes/${slug}/crear` };
  }
  if (profile.kind === 'private') {
    return { label: 'Pedir acceso en la app', href: reservarHref(slug), cta: 'pedir_acceso', path: `/clubes/${slug}/reservar` };
  }
  return { label: 'Reservar cancha', href: reservarHref(slug), cta: 'reservar', path: `/clubes/${slug}/reservar` };
}

function priceBlock(profile) {
  if (!profile.price || profile.kind !== 'active') return '';
  return `<span class="cl-price"><span class="cl-lbl">Desde</span><span class="cl-price__p">${e(priceText(profile.price.from))}<small> ${profile.price.minutes ? `· ${profile.price.minutes} min` : 'la hora'}</small></span></span>`;
}

function statusPill(profile, now) {
  const st = openStatus(profile.club.openingHours, now);
  if (!st || profile.kind === 'unclaimed') return '';
  return `<span class="cl-status${st.open ? '' : ' is-off'}"><i aria-hidden="true"></i>${e(st.text)}</span>`;
}

// Insignias de tienda: mismo marcado que `index.html` (.store-badge, estilos en styles.css).
const STORE_ICON_IOS = '<svg viewBox="0 0 24 28" aria-hidden="true"><path fill="currentColor" d="M17.8 14.8c0-3 2.4-4.5 2.5-4.6-1.4-2.1-3.6-2.4-4.4-2.4-1.9-.2-3.6 1.1-4.5 1.1s-2.4-1.1-4-1c-2.1 0-4.1 1.2-5.2 3.1-2.2 3.8-.6 9.5 1.5 12.6 1 1.5 2.2 3.2 3.8 3.1 1.5 0 2.1-1 4-1s2.5 1 4.1 1c1.7 0 2.7-1.5 3.7-3 .9-1.2 1.5-2.5 1.7-3.1-.1 0-3.2-1.2-3.2-5.8zM14.8 5.9c.9-1.1 1.6-2.6 1.4-4.1-1.3.1-2.9.9-3.8 2-1 1.1-1.7 2.6-1.5 4 1.5.1 3-.8 3.9-1.9z"></path></svg>';
const STORE_ICON_ANDROID = '<svg viewBox="0 0 28 30" aria-hidden="true"><path fill="#5BC9F4" d="M2 2 16 15 2 28z"></path><path fill="#8DD99C" d="m2 2 18 10-4 3z"></path><path fill="#FFCA62" d="m20 12 6 3-6 3-4-3z"></path><path fill="#F77784" d="m2 28 14-13 4 3z"></path></svg>';

function dlButtons() {
  return `<a class="store-badge" data-store="ios" href="${APP_STORE_URL}" rel="noopener" aria-label="Descargar en App Store">${STORE_ICON_IOS}<span><small>Descárgala en</small><strong>App Store</strong></span></a><a class="store-badge" data-store="android" href="${PLAY_STORE_URL}" rel="noopener" aria-label="Descargar en Google Play">${STORE_ICON_ANDROID}<span><small>Disponible en</small><strong>Google Play</strong></span></a>`;
}

// ---------------------------------------------------------------- secciones

function heroSection(profile, now) {
  const { club } = profile;
  const cta = mainCta(profile);
  const zone = zoneOf(club);
  const courts = profile.kind === 'private' ? '' : courtsLabel(profile);
  const crumbCity = club.city;
  const tag =
    profile.kind === 'private' ? `<span class="cl-tag">${ic('lock', 16)}Club privado</span>` : profile.kind === 'unclaimed' ? '<span class="cl-lbl">Todavía no reserva por YoinIt</span>' : '';
  const status = statusPill(profile, now);
  const price = priceBlock(profile);
  const pills = status || price ? `<div class="cl-pills">${status}${price}</div>` : '';
  const maps = mapsUrl(club);
  const how = maps ? `<a class="cl-btn cl-btn--s" href="#como-llegar" data-club-cta="como_llegar" data-club-slug="${attr(profile.slug)}">Cómo llegar</a>` : '';
  return `<section class="cl-hero" aria-labelledby="club-nombre">
  <p class="cl-bc"><a href="${CLUBS_PATH}">Clubes</a><span aria-hidden="true">/</span>${crumbCity ? `<span>${e(crumbCity)}</span>` : `<span>${e(club.name)}</span>`}</p>
  <h1 class="cl-h1" id="club-nombre">${e(club.name)}</h1>
  ${tag}
  ${zone || courts ? `<p class="cl-meta">${[zone, courts].filter(Boolean).map((t) => `<span class="cl-meta__l">${e(t)}</span>`).join('')}</p>` : ''}
  ${pills}
  <div class="cl-ctas" data-hero-cta>
    ${appLink({ href: cta.href, label: cta.label, cls: 'cl-btn--p cl-btn--full', cta: cta.cta, slug: profile.slug, path: cta.path })}
    ${how}
  </div>
</section>`;
}

const bandOf = (start) => (start < '12:00' ? 'Mañana' : start < '18:00' ? 'Tarde' : 'Noche');
const courtsText = (n) => `${n} ${n === 1 ? 'cancha' : 'canchas'}`;

function slotLink(profile, date, s) {
  // El nombre accesible empieza por el texto visible («19:00 2 canchas»): WCAG 2.5.3 (label-content-name-mismatch).
  const label = `${s.start} ${courtsText(s.courtsFree)} ${s.courtsFree === 1 ? 'libre' : 'libres'}, reservar el ${longDay(date)}`;
  return `<a class="cl-slot" href="${attr(reservarHref(profile.slug, date, s.start))}" rel="nofollow" data-app-link data-club-cta="reservar_hora" data-club-slug="${attr(profile.slug)}" data-app-path="/clubes/${profile.slug}/reservar?fecha=${date}&amp;hora=${s.start}" data-fecha="${date}" data-hora="${s.start}" aria-label="${attr(label)}"><b>${s.start}</b><span>${courtsText(s.courtsFree)}</span></a>`;
}

function dayPanel(profile, day, now, active, stepMinutes) {
  const today = todayStr(now);
  let inner;
  if (day.closed) {
    inner = '<p class="cl-empty-line">El club no abre este día.</p>';
  } else if (!day.slots.length) {
    inner = '<div class="cl-empty"><p class="cl-txt">Este día no queda cancha libre. Mira otro día o únete a una partida.</p></div>';
  } else {
    const price = day.priceFrom !== null ? { from: day.priceFrom, minutes: day.priceMinutes } : profile.price;
    const n = day.slots.length;
    const free = stepMinutes > 30 ? (n === 1 ? 'turno libre' : 'turnos libres') : n === 1 ? 'hora libre' : 'horas libres';
    const sum = `${n} ${free}${price ? ` · desde ${priceText(price.from)}${price.minutes ? '' : ' la hora'}` : ''}`;
    const bands = ['Mañana', 'Tarde', 'Noche'].map((b) => {
      const list = day.slots.filter((s) => bandOf(s.start) === b);
      if (!list.length) return '';
      const head = list.slice(0, SLOT_BAND_LIMIT).map((s) => slotLink(profile, day.date, s)).join('');
      const tail = list.slice(SLOT_BAND_LIMIT);
      const more = tail.length
        ? `<details class="cl-moreslots"><summary>${ic('down')}Ver ${tail.length} ${tail.length === 1 ? 'hora más' : 'horas más'}</summary><div class="cl-slots">${tail.map((s) => slotLink(profile, day.date, s)).join('')}</div></details>`
        : '';
      return `<div class="cl-band"><span class="cl-lbl">${b}</span><div class="cl-slots">${head}</div>${more}</div>`;
    }).join('\n');
    inner = `<p class="cl-daysum">${e(sum)}</p>\n${bands}`;
  }
  return `<div class="cl-day${active ? ' is-active' : ''}" id="dia-${day.date}" role="region" aria-labelledby="chip-${day.date}">
  <h3 class="cl-day__t">${e(dayLabel(day.date, today))}</h3>
  ${inner}
</div>`;
}

export function dayLabel(date, today) {
  if (date === today) return 'Hoy';
  if (date === addDays(today, 1)) return 'Mañana';
  const p = ymd(date);
  return `${WEEKDAYS_SHORT[p.dow]} ${p.d}`;
}

function availabilitySection(profile, live, liveOk, now) {
  const slug = profile.slug;
  const hours = profile.club.openingHours;
  const appBtn = `<a class="cl-btn cl-btn--t cl-btn--full" href="${reservarHref(slug)}" rel="nofollow" data-app-link data-club-cta="reservar" data-club-slug="${attr(slug)}" data-app-path="/clubes/${slug}/reservar">Ver horas libres en la app</a>`;
  const canShow = profile.courts.total > 0 && profile.price !== null;
  if (!profile.page.showAvailability || !canShow) {
    if (!hours) return '';
    return `<section class="cl-sec" id="horas-libres" aria-labelledby="horas-t">
  <div class="cl-sec__h"><h2 class="cl-sh" id="horas-t">Horario de apertura</h2></div>
  ${hoursTable(hours, now)}
  ${appBtn}
</section>`;
  }
  const head = `<div class="cl-sec__h"><h2 class="cl-sh" id="horas-t">Horas libres</h2><p class="cl-meta">Próximos 7 días. Toca una hora para reservarla en la app.</p></div>`;
  if (!liveOk || !live || !live.days.length) {
    return `<section class="cl-sec" id="horas-libres" aria-labelledby="horas-t">
  <div class="cl-sec__h"><h2 class="cl-sh" id="horas-t">Horas libres</h2></div>
  <div class="cl-empty"><p class="cl-txt">No pudimos cargar las horas libres ahora. En la app las ves al momento.</p>${appBtn}</div>
</section>`;
  }
  const today = todayStr(now);
  const firstOpen = live.days.findIndex((d) => !d.closed && d.slots.length);
  const activeIdx = firstOpen >= 0 ? firstOpen : 0;
  const chips = live.days.map((d, i) => {
    const suffix = d.closed ? ' · cerrado' : !d.slots.length ? ' · lleno' : '';
    return `<a class="cl-chip${i === activeIdx ? ' is-active' : ''}" id="chip-${d.date}" href="#dia-${d.date}">${e(dayLabel(d.date, today) + suffix)}</a>`;
  }).join('');
  const at = live.generatedAt ? caracas(live.generatedAt) : null;
  const fresh = at ? `Actualizado a las ${pad(at.h)}:${pad(at.min)}. La cancha se confirma al reservar en la app.` : 'La cancha se confirma al reservar en la app.';
  return `<section class="cl-sec" id="horas-libres" aria-labelledby="horas-t">
  ${head}
  <nav class="cl-days" aria-label="Días con horas libres">${chips}</nav>
  <div class="cl-panels">
${live.days.map((d, i) => dayPanel(profile, d, now, i === activeIdx, live.stepMinutes)).join('\n')}
  </div>
  <p class="cl-micro">${e(fresh)}</p>
</section>`;
}

function hoursTable(hours, now) {
  const rows = hoursRows(hours, now).map((r) => {
    const val = r.day.closed ? '<span class="cl-closed">Cerrado</span>' : `<b>${r.day.open}–${r.day.close}</b>`;
    return `<div class="cl-hr${r.today ? ' is-today' : ''}"><span>${r.name}${r.today ? ' · Hoy' : ''}</span>${val}</div>`;
  }).join('');
  return rows ? `<div class="cl-hours">${rows}</div>` : '';
}

function matchesSection(profile, live, liveOk, now) {
  if (profile.kind === 'private') return '';
  const slug = profile.slug;
  const head = '<div class="cl-sec__h"><h2 class="cl-sh" id="partidas-t">Partidas abiertas aquí</h2><p class="cl-meta">Les falta gente. Puede ser tú.</p></div>';
  const create = `<a class="cl-btn cl-btn--t cl-btn--full" href="${clubPath(slug)}crear/" rel="nofollow" data-app-link data-club-cta="crear" data-club-slug="${attr(slug)}" data-app-path="/clubes/${slug}/crear">Crear partida</a>`;
  let body;
  if (!liveOk || !live) {
    body = '<div class="cl-empty"><p class="cl-txt">No pudimos cargar las partidas ahora. Vuelve en un rato.</p></div>';
  } else if (!live.matches.length) {
    body = `<div class="cl-empty"><p class="cl-txt">Ahora no hay partidas abiertas aquí. Arma una y que el resto se apunte.</p>${create}</div>`;
  } else {
    const today = todayStr(now);
    body = `<div class="cl-matches">${live.matches.map((m) => matchCard(m, today, slug)).join('\n')}</div>`;
    if (isPadel(profile)) body += `\n<a class="cl-more" href="/partidas-de-padel/">Ver más partidas de pádel${profile.club.city ? ` en ${e(profile.club.city)}` : ''}</a>`;
  }
  return `<section class="cl-sec" id="partidas" aria-labelledby="partidas-t">
  ${head}
  ${body}
</section>`;
}

function matchCard(m, today, slug) {
  const p = caracas(m.startsAt);
  const ds = dateStr(p);
  const dayCol = ds === today ? 'HOY' : ds === addDays(today, 1) ? 'MAÑ' : WEEKDAYS_SHORT[p.dow].toUpperCase();
  const time = `${pad(p.h)}:${pad(p.min)}`;
  const title = m.format === 'americana' ? `Americana · ${m.slotsTotal} jugadores` : m.matchType === 'competitive' ? 'Partida competitiva' : 'Partida amistosa';
  const price = m.price === null ? null : m.price === 0 ? 'Gratis' : `${priceText(m.price)} por jugador`;
  const meta = [m.courtName, price].filter(Boolean).join(' · ');
  const dots = m.slotsTotal <= 8 ? `<span class="cl-dots" aria-hidden="true">${Array.from({ length: m.slotsTotal }, (_, i) => `<i${i >= m.slotsTotal - m.slotsLeft ? ' class="is-free"' : ''}></i>`).join('')}</span>` : '';
  const left = m.slotsLeft === 1 ? `Falta 1 de ${m.slotsTotal}` : `Faltan ${m.slotsLeft} de ${m.slotsTotal}`;
  const aria = `Unirme a la partida del ${WEEKDAYS_LONG[p.dow]} ${p.d} a las ${time}`;
  return `<article class="cl-mc">
  <div class="cl-mc__t"><b>${time}</b><span>${dayCol}</span></div>
  <div class="cl-mc__b">
    <div class="cl-mc__r"><h3 class="cl-mc__n">${e(title)}</h3><span class="cl-badge">${e(categoryBadge(m.categoryMin, m.categoryMax))}</span></div>
    ${meta ? `<p class="cl-mc__m">${e(meta)}</p>` : ''}
    <div class="cl-div"></div>
    <div class="cl-mc__f">${dots}<span class="cl-left">${left}</span><a class="cl-btn cl-btn--t" href="/partidas/${m.id}" data-club-cta="unirme" data-club-slug="${attr(slug)}" aria-label="${attr(aria)}">Unirme</a></div>
  </div>
</article>`;
}

const GENDER = { male: 'Masculino', female: 'Femenino', mixed: 'Mixto' };
const MODE = { per_person: 'por persona', per_pair: 'por pareja', per_player: 'por jugador' };

function eventCard(ev, profile) {
  const p = caracas(ev.startsAt);
  const time = `${pad(p.h)}:${pad(p.min)}`;
  const when = `${WEEKDAYS_SHORT[p.dow]} ${p.d} ${MONTHS_SHORT[p.m]} · ${time}`;
  const cat = ev.categoryMin !== null ? categoryBadge(ev.categoryMin, ev.categoryMax) : null;
  const meta = [when, cat, GENDER[ev.gender] ?? null, ev.instructor ? `Con ${ev.instructor}` : null].filter(Boolean).join(' · ');
  const price = ev.price === null ? '' : ev.price === 0 ? '<span class="cl-num">Gratis</span>' : `<span class="cl-num">${e(priceText(ev.price))}</span>${ev.priceMode ? `<span class="cl-ev__mode">${MODE[ev.priceMode]}</span>` : ''}`;
  let spots;
  if (!ev.registrationOpen) spots = 'Inscripción cerrada';
  else if (ev.spotsLeft === 0) spots = 'Completo · lista de espera';
  else if (ev.spotsLeft === 1) spots = 'Queda 1 plaza';
  else if (ev.spotsLeft !== null) spots = `Quedan ${ev.spotsLeft} plazas`;
  else spots = '';
  const btn = ev.registrationOpen ? 'Inscribirme' : 'Ver en la app';
  return `<article class="cl-ev" id="evento-${ev.id}">
  <div class="cl-ev__d"><b>${p.d}</b><span>${MONTHS_SHORT[p.m].toUpperCase()}</span></div>
  <div class="cl-ev__b">
    <span class="cl-lbl">${ev.kind === 'class' ? 'Clase' : 'Torneo'}</span>
    <h3 class="cl-mc__n cl-ev__n">${e(ev.title)}</h3>
    <p class="cl-mc__m">${e(meta)}</p>
    ${ev.excerpt ? `<p class="cl-mc__m cl-ev__x">${e(ev.excerpt)}</p>` : ''}
    <div class="cl-ev__f"><span class="cl-ev__pr">${price}</span>${spots ? `<span class="cl-mc__m cl-ev__sp">${e(spots)}</span>` : ''}<a class="cl-btn cl-btn--t" href="${clubPath(profile.slug)}?evento=${ev.id}#evento-${ev.id}" rel="nofollow" data-app-link data-club-cta="evento" data-club-slug="${attr(profile.slug)}" data-app-path="/clubes/${profile.slug}?evento=${ev.id}" aria-label="${attr(`${btn}: ${ev.title}`)}">${btn}</a></div>
  </div>
</article>`;
}

function eventsSection(profile, live) {
  if (profile.kind !== 'active' || !live || !live.events.length) return '';
  return `<section class="cl-sec" id="eventos" aria-labelledby="eventos-t">
  <div class="cl-sec__h"><h2 class="cl-sh" id="eventos-t">Clases y torneos</h2></div>
  <div class="cl-matches">${live.events.map((ev) => eventCard(ev, profile)).join('\n')}</div>
</section>`;
}

function clubSection(profile) {
  const { club, page } = profile;
  const facts = [];
  if (profile.kind === 'active' && profile.courts.total) {
    facts.push(`<span class="cl-fact">${ic('court')}${e(courtsLabel(profile))}</span>`);
    const cov = coverageLabel(profile);
    if (cov) facts.push(`<span class="cl-fact">${ic('roof')}${e(cov)}</span>`);
  }
  const amenities = page.amenities.map((a) => `<span class="cl-fact">${ic(AMENITY_ICON[a])}${AMENITY_LABEL[a]}</span>`).join('');
  const paragraphs = club.description ? club.description.split(/\n+/).map((s) => s.trim()).filter(Boolean).map((s) => `<p class="cl-txt">${e(s)}</p>`).join('\n  ') : '';
  if (!page.tagline && !paragraphs && !facts.length && !amenities) return '';
  return `<section class="cl-sec" id="el-club" aria-labelledby="club-t">
  <div class="cl-sec__h"><h2 class="cl-sh" id="club-t">El club</h2></div>
  ${page.tagline ? `<p class="cl-tagline">${e(page.tagline)}</p>` : ''}
  ${paragraphs}
  ${facts.length ? `<div class="cl-facts">${facts.join('')}</div>` : ''}
  ${amenities ? `<span class="cl-lbl cl-lbl--gap">Servicios</span><div class="cl-amen">${amenities}</div>` : ''}
</section>`;
}

function placeSection(profile) {
  const { club } = profile;
  const maps = mapsUrl(club);
  if (!maps && !club.address) return '';
  const waze = wazeUrl(club);
  const full = [club.address, zoneOf(club)].filter(Boolean).join('. ');
  return `<section class="cl-sec" id="como-llegar" aria-labelledby="llegar-t">
  <div class="cl-sec__h"><h2 class="cl-sh" id="llegar-t">Cómo llegar</h2></div>
  <div class="cl-card">
    ${full ? `<p class="cl-addr" data-address>${e(full)}</p>` : ''}
    <div class="cl-two">
      ${maps ? `<a class="cl-btn cl-btn--s" href="${attr(maps)}" rel="noopener" data-club-cta="como_llegar" data-club-slug="${attr(profile.slug)}">${ic('pin')}Google Maps</a>` : ''}
      ${waze ? `<a class="cl-btn cl-btn--s" href="${attr(waze)}" rel="noopener" data-club-cta="como_llegar" data-club-slug="${attr(profile.slug)}">${ic('nav')}Waze</a>` : ''}
    </div>
    ${full ? `<button type="button" class="cl-btn cl-btn--g" data-copy-address hidden>${ic('copy')}Copiar dirección</button>` : ''}
    <p class="cl-copied" role="status" data-copied hidden>Dirección copiada</p>
  </div>
</section>`;
}

function contactSection(profile, now, hoursShownAbove) {
  const { club, page } = profile;
  const wa = waUrl(club);
  const tel = club.phone;
  const ig = page.instagram;
  const hours = hoursShownAbove ? null : club.openingHours;
  if (!wa && !tel && !ig && !hours) return '';
  const slug = attr(profile.slug);
  const waBtn = wa ? `<a class="cl-btn cl-btn--t cl-btn--full cl-wide-hide" href="${attr(wa)}" rel="noopener" data-club-cta="whatsapp" data-club-slug="${slug}">${ic('wa')}Escribir por WhatsApp</a>` : '';
  const telBtn = tel ? `<a class="cl-btn cl-btn--t cl-wide-hide" href="tel:${tel}" data-club-cta="llamar" data-club-slug="${slug}">${ic('phone')}Llamar</a>` : '';
  const igBtn = ig ? `<a class="cl-btn cl-btn--t" href="https://www.instagram.com/${attr(ig)}" rel="noopener" data-club-cta="instagram" data-club-slug="${slug}">${ic('ig')}Instagram</a>` : '';
  const two = telBtn || igBtn ? `<div class="cl-two">${telBtn}${igBtn}</div>` : '';
  return `<section class="cl-sec" id="contacto" aria-labelledby="contacto-t">
  <div class="cl-sec__h"><h2 class="cl-sh" id="contacto-t">Contacto</h2></div>
  ${waBtn || two ? `<div class="cl-contact">${waBtn}${two}</div>` : ''}
  ${hours ? `<span class="cl-lbl cl-lbl--gap">Horario de apertura</span>${hoursTable(hours, now)}` : ''}
</section>`;
}

export function faqItems(profile) {
  const { club } = profile;
  const c = club.name;
  const out = [];
  if (profile.kind === 'active') {
    out.push([`¿Cómo reservo cancha en ${c}?`, 'Elige una hora libre en esta página y termina la reserva en la app de YoinIt. Ahí ves al momento si la cancha sigue libre, el precio exacto y cómo pagar.']);
    if (profile.price) out.push([`¿Cuánto cuesta jugar en ${c}?`, profile.price.minutes
      ? `El turno de ${profile.price.minutes} min sale desde ${priceText(profile.price.from)}. El precio cambia según el día y la hora, y lo ves antes de confirmar.`
      : `La hora de cancha sale desde ${priceText(profile.price.from)}. El precio cambia según el día, la hora y la duración, y lo ves antes de confirmar.`]);
  }
  if ((profile.kind === 'active' || profile.kind === 'private') && club.openingHours) {
    out.push([`¿Qué horario tiene ${c}?`, hoursSummary(club.openingHours)]);
  }
  if (club.address) {
    const addr = club.address.replace(/[.\s]+$/, '');
    out.push([`¿Dónde queda ${c}?`, `En ${addr}${club.city ? `, ${club.city}` : ''}. Desde esta página abres la ruta en Google Maps${wazeUrl(club) ? ' o Waze' : ''}.`]);
  }
  if (profile.kind === 'private') {
    out.push(['¿Puedo jugar si no soy socio?', 'Solo si un socio te invita y el club acepta invitados. Si eres socio, pide acceso desde la app.']);
  } else {
    out.push(['¿Puedo jugar si no tengo con quién?', 'Sí. Únete a una de las partidas abiertas del club o crea la tuya en la app y abre plazas para gente de tu categoría.']);
  }
  return out;
}

function faqSection(items) {
  return `<section class="cl-sec cl-faq" id="preguntas" aria-labelledby="faq-t">
  <div class="cl-sec__h"><h2 class="cl-sh" id="faq-t">Preguntas frecuentes</h2></div>
  <div>
${items.map(([q, a], i) => `    <details${i === 0 ? ' open' : ''}><summary>${e(q)}${ic('down')}</summary><p class="cl-txt">${e(a)}</p></details>`).join('\n')}
  </div>
</section>`;
}

function claimBlock() {
  return `<div class="cl-claim"><h3 class="cl-h2">¿Este club es tuyo?</h3><p class="cl-txt">Recibe reservas, llena huecos y cobra desde YoinIt. Te ayudamos a montarlo.</p><a class="cl-btn cl-btn--s cl-btn--full" href="/#contacto">Quiero gestionarlo</a></div>`;
}

function nearbyCards(list) {
  return list.map((n) => {
    const meta = [n.courts ? courtsText(n.courts) : null, n.from !== null ? `desde ${priceText(n.from)}${n.fromMinutes ? ` · ${n.fromMinutes} min` : ''}` : null].filter(Boolean).join(' · ');
    const media = n.cover
      ? img(n.cover, { w: 480, widths: [480, 800], sizes: '(min-width: 1080px) 280px, 50vw', width: 480, height: 300, alt: `${n.name}${n.city ? `, ${n.city}` : ''}` })
      : placeholderSmall();
    return `<a class="cl-nc" href="${clubPath(n.slug)}"><span class="cl-nc__img">${media}</span><b>${e(n.name)}</b>${meta ? `<span class="cl-mc__m">${e(meta)}</span>` : ''}</a>`;
  }).join('\n');
}
const placeholderSmall = () => '<span class="cl-ph" aria-hidden="true"><svg class="cl-ph__court" preserveAspectRatio="none"><use href="#cl-court-lines"/></svg></span>';

// Solo en clubes sin reclamar: la página de un club que ya gestiona su perfil no manda tráfico a otros clubes.
function nearbySection(profile) {
  if (profile.kind !== 'unclaimed' || !profile.nearby.length) return '';
  const city = profile.club.city;
  return `<section class="cl-sec cl-sec--wide" id="otros-clubes" aria-labelledby="otros-t">
  <div class="cl-sec__h"><h2 class="cl-sh" id="otros-t">Otros clubes${city ? ` en ${e(city)}` : ''}</h2></div>
  <div class="cl-near">${nearbyCards(profile.nearby)}</div>
  <a class="cl-more" href="${CLUBS_PATH}${city ? `#ciudad-${slugId(city)}` : ''}">Ver todos los clubes</a>
</section>`;
}

// Aviso del club privado (§5.5 de docs/club-landing.md): sustituye a horas libres, partidas y la franja de la app.
function privateSection() {
  return `<section class="cl-sec" id="solo-socios" aria-labelledby="privado-t">
  <div class="cl-priv">
    <div class="cl-priv__h"><span class="cl-priv__i" aria-hidden="true">${ic('lock', 22)}</span><span class="cl-tag">Privado</span></div>
    <h2 class="cl-h2" id="privado-t">Solo para socios</h2>
    <p class="cl-txt">Este club es solo para socios. Si eres socio, pídele al club tu enlace de acceso o pide acceso desde la app.</p>
    <div class="cl-appb__btns">${dlButtons()}</div>
  </div>
</section>`;
}

function appSection() {
  return `<section class="cl-sec cl-sec--wide" id="app" aria-labelledby="app-t">
  <div class="cl-appb">
    <h2 class="cl-h2" id="app-t">Reserva y arma partida desde la app</h2>
    <p class="cl-txt">Horas libres al momento, partidas de tu categoría y el pago resuelto. Cero grupos de WhatsApp.</p>
    <div class="cl-appb__btns">${dlButtons()}</div>
  </div>
</section>`;
}

// QR del aside (solo escritorio): la URL canonica con UTM de QR. Falla en silencio (sin QR, nada se rompe).
function asideQr(profile) {
  try {
    const url = `${clubUrl(profile.slug)}?utm_source=yoinit_web&utm_medium=qr&utm_campaign=club-${profile.slug}`.slice(0, 300);
    return `<span class="cl-qr" role="img" aria-label="Código QR para abrir ${attr(profile.club.name)} en la app">${qrSvg(url)}</span>`;
  } catch {
    return '';
  }
}

function aside(profile, now) {
  const cta = mainCta(profile);
  const club = profile.club;
  const wa = waUrl(club);
  const tel = club.phone;
  const maps = mapsUrl(club);
  const slug = attr(profile.slug);
  const status = statusPill(profile, now);
  const price = priceBlock(profile);
  const contact =
    wa || tel || maps
      ? `<div class="cl-div cl-div--flush"></div>
    ${wa ? `<a class="cl-btn cl-btn--t cl-btn--full" href="${attr(wa)}" rel="noopener" data-club-cta="whatsapp" data-club-slug="${slug}">${ic('wa')}Escribir por WhatsApp</a>` : ''}
    <div class="cl-two">${tel ? `<a class="cl-btn cl-btn--t" href="tel:${tel}" data-club-cta="llamar" data-club-slug="${slug}">Llamar</a>` : ''}${maps ? `<a class="cl-btn cl-btn--t" href="#como-llegar" data-club-cta="como_llegar" data-club-slug="${slug}">Cómo llegar</a>` : ''}</div>`
      : '';
  return `<aside class="cl-aside" aria-label="${profile.kind === 'private' ? 'Acceso a' : 'Reservar en'} ${attr(club.name)}">
    ${price}
    ${status}
    ${appLink({ href: cta.href, label: cta.label, cls: 'cl-btn--p cl-btn--full', cta: cta.cta, slug: profile.slug, path: cta.path })}
    <div class="cl-aside__qr">${asideQr(profile)}<p class="cl-txt cl-txt--s">Escanea para abrir ${e(club.name)} en la app.</p></div>
    ${contact}
  </aside>`;
}

function stickyBar(profile) {
  const cta = mainCta(profile);
  const price = priceBlock(profile);
  return `<div class="cl-sticky" data-sticky>
  ${price}
  ${appLink({ href: cta.href, label: cta.label, cls: `cl-btn--p${price ? '' : ' cl-btn--full'}`, cta: cta.cta, slug: profile.slug, path: cta.path })}
</div>`;
}

// ---------------------------------------------------------------- JSON-LD

const SCHEMA_DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

export function openingSpec(hours) {
  const out = [];
  DAY_KEYS.forEach((k, i) => {
    const d = hours?.[k];
    if (!d || d.closed) return;
    const closesNextDay = d.close <= d.open;
    if (d.close === '00:00' && d.open !== '00:00') {
      out.push({ '@type': 'OpeningHoursSpecification', dayOfWeek: `https://schema.org/${SCHEMA_DAYS[i]}`, opens: d.open, closes: '23:59' });
    } else if (closesNextDay) {
      out.push({ '@type': 'OpeningHoursSpecification', dayOfWeek: `https://schema.org/${SCHEMA_DAYS[i]}`, opens: d.open, closes: '23:59' });
      out.push({ '@type': 'OpeningHoursSpecification', dayOfWeek: `https://schema.org/${SCHEMA_DAYS[(i + 1) % 7]}`, opens: '00:00', closes: d.close });
    } else {
      out.push({ '@type': 'OpeningHoursSpecification', dayOfWeek: `https://schema.org/${SCHEMA_DAYS[i]}`, opens: d.open, closes: d.close });
    }
  });
  return out;
}

export function clubLd(profile) {
  const { club, page } = profile;
  const url = clubUrl(profile.slug);
  const ld = { '@context': 'https://schema.org', '@type': 'SportsActivityLocation', '@id': `${url}#club`, name: club.name, url };
  if (club.photos.length) ld.image = club.photos.slice(0, 6).map((p) => `${ORIGIN}${photoUrl(p, 1200)}`);
  const desc = trimTo([page.tagline, club.description].filter(Boolean).join('. '), 300);
  if (desc) ld.description = desc;
  if (club.phone) ld.telephone = club.phone;
  if (club.address || club.city || club.state) {
    ld.address = { '@type': 'PostalAddress', ...(club.address ? { streetAddress: club.address } : {}), ...(club.city ? { addressLocality: club.city } : {}), ...(club.state ? { addressRegion: club.state } : {}), addressCountry: 'VE' };
  }
  if (club.lat !== null) ld.geo = { '@type': 'GeoCoordinates', latitude: club.lat, longitude: club.lng };
  if (club.openingHours && profile.kind !== 'unclaimed') {
    const spec = openingSpec(club.openingHours);
    if (spec.length) ld.openingHoursSpecification = spec;
  }
  if (profile.price && profile.kind === 'active') {
    ld.priceRange = profile.price.from === profile.price.to ? priceText(profile.price.from) : `${priceText(profile.price.from)}-${priceText(profile.price.to)}`;
    ld.currenciesAccepted = 'USD';
  }
  if (page.amenities.length) ld.amenityFeature = page.amenities.map((a) => ({ '@type': 'LocationFeatureSpecification', name: AMENITY_LABEL[a], value: true }));
  if (page.instagram) ld.sameAs = [`https://www.instagram.com/${page.instagram}`];
  const maps = mapsUrl(club);
  if (maps) ld.hasMap = maps;
  return ld;
}

export function eventLd(profile, ev) {
  const url = clubUrl(profile.slug);
  const sport = profile.courts.bySport.length === 1 ? profile.courts.bySport[0].name : undefined;
  const out = {
    '@type': 'SportsEvent',
    name: ev.title,
    startDate: caracasIso(ev.startsAt),
    ...(ev.endsAt ? { endDate: caracasIso(ev.endsAt) } : {}),
    eventStatus: 'https://schema.org/EventScheduled',
    eventAttendanceMode: 'https://schema.org/OfflineEventAttendanceMode',
    location: { '@id': `${url}#club` },
    organizer: { '@id': `${url}#club` },
    url: `${url}#evento-${ev.id}`,
  };
  if (sport) out.sport = sport;
  if (ev.price !== null) {
    out.offers = {
      '@type': 'Offer',
      price: String(ev.price),
      priceCurrency: 'USD',
      availability: ev.registrationOpen && ev.spotsLeft !== 0 ? 'https://schema.org/InStock' : 'https://schema.org/SoldOut',
      url: `${url}#evento-${ev.id}`,
    };
  }
  return { '@context': 'https://schema.org', ...out };
}

const breadcrumb = (items) => ({
  '@context': 'https://schema.org',
  '@type': 'BreadcrumbList',
  itemListElement: items.map(([name, url], i) => ({ '@type': 'ListItem', position: i + 1, name, item: url })),
});
const faqLd = (items) => ({
  '@context': 'https://schema.org',
  '@type': 'FAQPage',
  mainEntity: items.map(([q, a]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } })),
});

// ---------------------------------------------------------------- cabecera, pie y esqueleto

function head({ title, description, canonical, robots, og = null, ld = [], appId = true, deepArg = '' }) {
  const ogTitle = og?.title ?? title.replace(/ \| YoinIt$/, '');
  const image = og?.image ?? `${ORIGIN}/assets/images/og-yoinit-1200x630.png`;
  return `<!DOCTYPE html>
<html lang="es-VE">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${e(title)}</title>
  <meta name="description" content="${attr(description)}">
  <meta name="robots" content="${robots}">
${canonical ? `  <link rel="canonical" href="${attr(canonical)}">\n` : ''}  <meta property="og:type" content="${og?.type ?? 'website'}">
  <meta property="og:site_name" content="${SITE_NAME}">
  <meta property="og:locale" content="es_VE">
  <meta property="og:title" content="${attr(ogTitle)}">
  <meta property="og:description" content="${attr(description)}">
${canonical ? `  <meta property="og:url" content="${attr(canonical)}">\n` : ''}  <meta property="og:image" content="${attr(image)}">
${og?.imageAlt ? `  <meta property="og:image:alt" content="${attr(og.imageAlt)}">\n` : '  <meta property="og:image:width" content="1200">\n  <meta property="og:image:height" content="630">\n'}${og?.geo ? `  <meta property="place:location:latitude" content="${og.geo[0]}">\n  <meta property="place:location:longitude" content="${og.geo[1]}">\n` : ''}  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:title" content="${attr(ogTitle)}">
  <meta name="twitter:description" content="${attr(description)}">
  <meta name="twitter:image" content="${attr(image)}">
${appId ? `  <meta name="apple-itunes-app" content="app-id=6824063226${deepArg ? `, app-argument=${attr(deepArg)}` : ''}">\n` : ''}  <link rel="icon" href="/assets/brand/yoinit-logo-kit-v1/favicon/favicon.svg" type="image/svg+xml">
  <link rel="alternate icon" href="/assets/brand/yoinit-logo-kit-v1/favicon/favicon.ico" sizes="any">
  <link rel="apple-touch-icon" href="/assets/brand/yoinit-logo-kit-v1/favicon/apple-touch-icon.png">
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=Archivo:wght@700;800&amp;family=Plus+Jakarta+Sans:wght@500;600;700&amp;display=swap" rel="stylesheet">
  <link rel="stylesheet" href="/assets/css/styles.css?v=${ASSET_VERSION}">
  <link rel="stylesheet" href="/assets/css/club.css?v=${ASSET_VERSION}">
  <script>document.documentElement.classList.add('cl-js')</script>
${ld.map(jsonLdScript).join('\n')}
</head>`;
}

function header({ current = '' } = {}) {
  const cur = (k) => (current === k || (k === 'clubes' && current === 'club') ? ' aria-current="page"' : '');
  return `<body class="cl-body">
${sprite()}
<a href="#contenido" class="skip-link">Saltar al contenido</a>
<header class="cl-header">
  <a class="cl-logo" href="/" aria-label="YoinIt, volver al inicio"><img src="/assets/brand/yoinit-logo-kit-v1/svg/yoinit-horizontal-color-fondo-oscuro.svg" alt="YoinIt" width="112" height="28"></a>
  <nav class="cl-nav" aria-label="Navegación principal">
    <a class="cl-nav__l" href="/">Inicio</a>
    <a class="cl-nav__l" href="/partidas-de-padel/">Partidas</a>
    <a class="cl-nav__l" href="${CLUBS_PATH}"${cur('clubes')}>Clubes</a>
    <a class="cl-nav__l" href="/categorias/">Categorías</a>
    <a class="cl-hdr-cta" href="${current === 'club' || current === 'clubes' ? '#app' : '/#descargas'}">Descargar</a>
  </nav>
</header>`;
}

function footer(deep, extraScript = 'club-landing.js') {
  return `<footer class="cl-footer">
  <a class="cl-logo" href="/" aria-label="YoinIt, volver al inicio"><img src="/assets/brand/yoinit-logo-kit-v1/svg/yoinit-horizontal-color-fondo-oscuro.svg" alt="YoinIt" width="112" height="28"></a>
  <nav aria-label="Enlaces del pie de página">
    <a href="/">Inicio</a>
    <a href="/partidas-de-padel/">Partidas de pádel</a>
    <a href="${CLUBS_PATH}">Clubes</a>
    <a href="/terminos/">Términos</a>
    <a href="/privacidad/">Privacidad</a>
    <button type="button" class="cookie-prefs" data-cookie-prefs>Preferencias de cookies</button>
  </nav>
  <p class="cl-micro">© 2026 YoinIt · Caracas, Venezuela · Nos vemos en la cancha.</p>
</footer>
<script type="module" src="/assets/js/attribution.js"></script>
<script type="module" src="/assets/js/consent.js"></script>
<script type="module" src="/assets/js/${extraScript}?v=${ASSET_VERSION}"></script>
</body>
</html>
`;
}

const bodyOpen = (html, attrs) => html.replace('<body class="cl-body">', `<body class="cl-body"${attrs}>`);

// ---------------------------------------------------------------- paginas

// profile: salida de parseProfile (state 'ok'). live: salida de parseLive o null. liveOk: false = fallo de carga.
export function renderClubPage(profile, live, { liveOk = true, now = new Date(), deepLinks = false } = {}) {
  // Defensa en profundidad (§8.2): un privado nunca pinta datos vivos, un sin reclamar solo partidas.
  const lv = profile.kind === 'private' || !live ? null : profile.kind === 'unclaimed' ? { ...live, days: [], events: [] } : live;
  const url = clubUrl(profile.slug);
  const title = pageTitle(profile);
  const description = pageDescription(profile);
  const club = profile.club;
  const faq = faqItems(profile);
  const robots = profile.indexable ? 'index, follow, max-image-preview:large' : 'noindex, nofollow';
  const ld = [clubLd(profile)];
  if (profile.kind === 'active' && lv) for (const ev of lv.events) ld.push(eventLd(profile, ev));
  ld.push(breadcrumb([[SITE_NAME, `${ORIGIN}/`], ['Clubes', `${ORIGIN}${CLUBS_PATH}`], [club.name, url]]));
  ld.push(faqLd(faq));
  const og = {
    type: 'place',
    title: title.replace(/ \| YoinIt$/, ''),
    image: club.photos.length ? `${ORIGIN}${photoUrl(club.photos[0], 1200)}` : undefined,
    imageAlt: club.photos.length ? [club.name, club.city].filter(Boolean).join(', ') : undefined,
    geo: club.lat !== null ? [club.lat, club.lng] : null,
  };
  const hoursAbove = profile.kind === 'active' && (!profile.page.showAvailability || !(profile.courts.total > 0 && profile.price !== null)) && club.openingHours !== null;
  const unclaimed = profile.kind === 'unclaimed';
  const privateKind = profile.kind === 'private';
  const main = [
    privateKind ? privateSection() : '',
    profile.kind === 'active' ? availabilitySection(profile, lv, liveOk, now) : '',
    matchesSection(profile, lv, liveOk, now),
    unclaimed ? `<section class="cl-sec" id="reclamar">${claimBlock()}</section>` : '',
    eventsSection(profile, lv),
    photosSection(profile),
    clubSection(profile),
    (() => { const pair = `${placeSection(profile)}${contactSection(profile, now, hoursAbove)}`; return pair ? `<div class="cl-pair">${pair}</div>` : ''; })(),
    faqSection(faq),
  ].filter(Boolean).join('\n');
  const deepArg = deepLinks ? url : '';
  const page = `${head({ title, description, canonical: url, robots, og, ld, deepArg })}
${bodyOpen(header({ current: 'club' }), ` data-page="club" data-slug="${attr(profile.slug)}" data-deep-links="${deepLinks ? '1' : '0'}" data-live="${liveOk ? '1' : '0'}"`)}
<main id="contenido" class="cl-main${privateKind ? ' cl-main--private' : ''}">
  <div class="cl-wrap">
${mediaBlock(profile)}
    <div class="cl-cols">
      <div class="cl-col">
${heroSection(profile, now)}
${main}
      </div>
${aside(profile, now)}
    </div>
  </div>
${nearbySection(profile)}
${privateKind ? '' : appSection()}
</main>
${stickyBar(profile)}
${footer(deepLinks)}`;
  return page;
}

function statePage({ title, description, robots = 'noindex, nofollow', h1, text, body = '' }) {
  return `${head({ title, description, robots, appId: false })}
${header()}
<main id="contenido" class="cl-main cl-main--state">
  <section class="cl-state" aria-labelledby="estado-t">
    <h1 class="cl-h1 cl-h1--s" id="estado-t">${e(h1)}</h1>
    <p class="cl-txt">${e(text)}</p>
    ${body}
  </section>
</main>
${footer(false, 'club-landing.js')}`;
}

export function renderNotFound() {
  return statePage({
    title: 'Este club no está en YoinIt ahora | YoinIt',
    description: 'Puede que el club haya cambiado de enlace o que ya no reciba reservas por aquí.',
    h1: 'Este club no está en YoinIt ahora',
    text: 'Puede que haya cambiado de enlace o que ya no reciba reservas por aquí.',
    body: `<a class="cl-btn cl-btn--p cl-btn--full" href="${CLUBS_PATH}">Ver clubes</a>`,
  });
}

export function renderGone(profile) {
  const name = profile.club.name;
  const city = profile.club.city;
  const near = profile.nearby.length ? `<div class="cl-near">${nearbyCards(profile.nearby)}</div>` : '';
  return statePage({
    title: `${name} cerró | YoinIt`,
    description: `${name} ya no abre. Mira otros clubes${city ? ` en ${city}` : ''}.`,
    h1: `${name} cerró`,
    text: `Según lo último que sabemos, este club ya no abre. Mira otros${city ? ` en ${city}` : ''}.`,
    body: `${near}<a class="cl-btn cl-btn--s cl-btn--full" href="${CLUBS_PATH}">Ver clubes</a>`,
  });
}

export function renderUnavailable({ directory = false } = {}) {
  // DISEÑO-PENDIENTE: el 503 de §7.10 solo define el copy del club; el del directorio es la variante minima («los clubes»).
  const what = directory ? 'los clubes' : 'este club';
  return statePage({
    title: `No pudimos cargar ${what} ahora | YoinIt`,
    description: `No pudimos cargar ${what} ahora. Vuelve a intentarlo en un minuto.`,
    h1: `No pudimos cargar ${what} ahora`,
    text: 'Vuelve a intentarlo en un minuto.',
  });
}

// Pagina intermedia /clubes/<slug>/reservar/ y /crear/ (noindex). action: 'reservar' | 'crear'.
export function renderIntermediate(profile, action, { fecha = null, hora = null, now = new Date(), deepLinks = false } = {}) {
  const slug = profile.slug;
  const name = profile.club.name;
  const act = validAction(fecha, hora, now);
  let text;
  if (action === 'crear') text = `Vas a armar una partida en ${name}.`;
  else if (act.fecha && act.hora) text = `Vas a reservar en ${name} el ${longDay(act.fecha)} a las ${act.hora}.`;
  else text = `Vas a reservar en ${name}.`;
  const path = action === 'crear' ? `/clubes/${slug}/crear` : `/clubes/${slug}/reservar${act.fecha && act.hora ? `?fecha=${act.fecha}&hora=${act.hora}` : ''}`;
  const scheme = deepLinks ? `com.yoinit.app://open${path}` : 'com.yoinit.app://open/';
  const own = `${clubUrl(slug)}${action}/${act.fecha && act.hora && action === 'reservar' ? `?fecha=${act.fecha}&hora=${act.hora}` : ''}`;
  let qr = '';
  try {
    const sep = own.includes('?') ? '&' : '?';
    qr = `<div class="cl-inter__qr"><span class="cl-qr" role="img" aria-label="Código QR para seguir en la app">${qrSvg(`${own}${sep}utm_source=yoinit_web&utm_medium=qr&utm_campaign=club-${slug}`.slice(0, 300))}</span><p class="cl-txt">Escanea con tu teléfono para seguir en la app.</p></div>`;
  } catch {
    /* sin QR */
  }
  const title = `Abriendo YoinIt | ${SITE_NAME}`;
  const html = `${head({ title, description: text, robots: 'noindex, nofollow', appId: false })}
${bodyOpen(header({ current: 'inter' }), ` data-page="inter" data-slug="${attr(slug)}" data-action="${action}" data-deep-links="${deepLinks ? '1' : '0'}" data-scheme="${attr(scheme)}" data-app-path="${attr(path)}"`)}
<main id="contenido" class="cl-main cl-main--state">
  <section class="cl-state cl-inter" aria-labelledby="inter-t">
    <span class="cl-spin" aria-hidden="true"></span>
    <h1 class="cl-h1 cl-h1--s" id="inter-t">Abriendo YoinIt</h1>
    <p class="cl-txt">${e(text)}</p>
    <a class="cl-btn cl-btn--p cl-btn--full" href="${attr(scheme)}" data-open-app>Abrir la app</a>
    <div class="cl-inter__fb" data-fallback>
      <p class="cl-txt">¿No se abrió? Descarga YoinIt y vuelve a tocar el enlace.</p>
      <p class="cl-txt" data-ios-note>Al abrir la app te ofrecemos pegar el enlace para seguir donde ibas.</p>
      <div class="cl-appb__btns">${dlButtons()}</div>
    </div>
    ${qr}
    <a class="cl-btn cl-btn--g" href="${clubPath(slug)}">Volver a ${e(name)}</a>
  </section>
</main>
${footer(deepLinks)}`;
  return html.replace('<a class="cl-hdr-cta" href="/#descargas">Descargar</a>', '');
}

// ---------------------------------------------------------------- directorio /clubes/ y sitemap-clubes.xml (W2, §5.6 y §7.9)

export const CACHE_DIRECTORY = 'public, max-age=0, s-maxage=300';
export const CACHE_SITEMAP = 'public, max-age=3600';
const OTHER_ZONE = 'Otras zonas';
const sortEs = (a, b) => a.localeCompare(b, 'es');
const DIR_FOLD = 6; // mas de 6 tarjetas por ciudad: con JS se pliegan desde la 7.ª (todos los enlaces siguen en el HTML)
const DIR_SEARCH_MIN = 9;
const plural = (n, one, many) => (n === 1 ? `1 ${one}` : `${n} ${many}`);
const listEs = (a) => (a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} y ${a[a.length - 1]}`);

// Agrupa por ciudad (§4.2): ciudad, o estado si no hay ciudad, o «Otras zonas». Mas clubes primero, luego alfabetico; «Otras zonas» al final.
// Dentro de la ciudad, reservables primero y luego por nombre. `state` es el rotulo (vacio si coincide con la ciudad o falta).
export function groupDirectory(clubs) {
  const map = new Map();
  for (const c of clubs) {
    const name = c.city || c.state || OTHER_ZONE;
    const state = c.city ? c.state || '' : '';
    const key = `${name}|${state}`;
    if (!map.has(key)) map.set(key, { city: name, state: state && state !== name ? state : '', other: name === OTHER_ZONE && !c.city && !c.state, clubs: [] });
    map.get(key).clubs.push(c);
  }
  const groups = [...map.values()].sort((a, b) => a.other - b.other || b.clubs.length - a.clubs.length || sortEs(a.city, b.city));
  const used = new Set();
  for (const g of groups) {
    g.clubs.sort((x, y) => (y.from !== null) - (x.from !== null) || sortEs(x.name, y.name));
    let id = `ciudad-${slugId(g.city)}`;
    for (let i = 2; used.has(id); i++) id = `ciudad-${slugId(g.city)}-${i}`;
    used.add(id);
    g.id = id;
  }
  return groups;
}

// Deporte: sin `sports` en la API se asume pádel (catalogo de hoy). Con otros deportes o varios, textos genericos (§1.2).
function dirSport(clubs) {
  const set = new Set(clubs.flatMap((c) => c.sports || []));
  const padelOnly = set.size === 0 || (set.size === 1 && set.has('padel'));
  return padelOnly ? { generic: false, h1: 'Clubes de pádel en Venezuela', title: 'Clubes de pádel en Venezuela: reserva tu cancha | YoinIt', of: ' de pádel', city: (c) => `Clubes de pádel en ${c}`, q: '¿Dónde puedo jugar pádel en Venezuela?', cost: '¿Cuánto cuesta una cancha de pádel?' }
    : { generic: true, h1: 'Clubes deportivos en Venezuela', title: 'Clubes deportivos en Venezuela: reserva tu cancha | YoinIt', of: '', city: (c) => `Clubes en ${c}`, q: '¿Dónde puedo jugar en Venezuela?', cost: '¿Cuánto cuesta una cancha?' };
}

export function dirCityText(g, sp) {
  const n = g.clubs.length;
  const book = g.clubs.filter((c) => c.from !== null);
  const where = g.city + (g.state && g.state !== g.city ? `, ${g.state}` : '');
  let t = `${plural(n, `club${sp.of}`, `clubes${sp.of}`)} en ${where}.`;
  if (book.length) {
    const best = cheapest(book);
    const min = priceUnit(best.from, best.fromMinutes);
    if (book.length === n) t += n === 1 ? ` Reserva por YoinIt desde ${min}.` : ` Los ${n} reservan por YoinIt, desde ${min}.`;
    else t += ` ${book.length === 1 ? '1 reserva' : `${book.length} reservan`} por YoinIt, desde ${min}.`;
  }
  return t;
}

function dirCard(c, sp, extra) {
  const q = `${c.name} ${c.city || ''} ${c.state || ''}`.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim();
  const bookable = c.from !== null;
  let meta = 'Cómo llegar y partidas abiertas';
  let tag = '';
  if (bookable) meta = c.courts ? `${c.courts} ${c.courts === 1 ? 'cancha' : 'canchas'}${sp.of}` : 'Reserva por YoinIt';
  else if (c.kind === 'unclaimed') { meta = 'Partidas abiertas y cómo armar la tuya'; tag = '<span class="cl-dtag">Todavía no reserva por YoinIt</span>'; }
  else if (c.kind === 'private') { meta = 'Solo socios'; tag = `<span class="cl-dtag">${ic('lock', 14)}Club privado</span>`; }
  const free = c.freeSlotsToday > 0 && !tag ? `<span class="cl-dtag cl-dtag--free">${plural(c.freeSlotsToday, 'hora libre hoy', 'horas libres hoy')}</span>` : '';
  const media = c.cover
    ? img(c.cover, { w: 480, widths: [480, 800], sizes: '(min-width: 1080px) 260px, (min-width: 768px) 30vw, 112px', width: 480, height: 300, alt: `${c.name}${c.city ? `, ${c.city}` : ''}` })
    : placeholderSmall();
  const price = bookable ? `<span class="cl-dprice"><small>Desde</small><b>${e(priceText(c.from))} <i>${c.fromMinutes ? `· ${c.fromMinutes} min` : 'la hora'}</i></b></span>` : '<span></span>';
  return `<li${extra ? ' class="is-extra"' : ''} data-q="${attr(q)}"><a class="cl-dc" href="${clubPath(c.slug)}"><span class="cl-dc__img">${media}</span><span class="cl-dc__b"><h3 class="cl-dc__n">${e(c.name)}</h3><span class="cl-dc__m">${e(meta)}</span>${free}${tag}<span class="cl-dc__f">${price}<span class="cl-dc__go">Ver club ${ic('next', 16)}</span></span></span></a></li>`;
}

function dirEnd() {
  return `<section class="cl-dend" id="app" aria-label="Descarga la app y suma tu club">
  <div class="cl-appb"><h2 class="cl-h2">Reserva y arma partida desde la app</h2><p class="cl-txt cl-txt--s">Horas libres al momento, partidas de tu categoría y el pago resuelto. Cero grupos de WhatsApp.</p><div class="cl-appb__btns">${dlButtons()}</div></div>
  <div class="cl-claim"><h2 class="cl-h2">¿Tienes un club?</h2><p class="cl-txt cl-txt--s">Recibe reservas, llena huecos y cobra desde YoinIt. Tu club sale en esta página y en Google con su propia ficha.</p><a class="cl-btn cl-btn--s" href="/?utm_source=yoinit_web&amp;utm_medium=directorio#contacto">Quiero sumar mi club</a></div>
</section>`;
}

export function renderDirectory(directory) {
  const clubs = directory.clubs;
  const sp = dirSport(clubs);
  const bc = `<nav class="cl-bc cl-dir__bc" aria-label="Migas de pan"><a href="/">Inicio</a><span aria-hidden="true">/</span><span aria-current="page">Clubes</span></nav>`;
  const ldBase = breadcrumb([[SITE_NAME, `${ORIGIN}/`], ['Clubes', `${ORIGIN}${CLUBS_PATH}`]]);
  const shell = (title, description, robots, ld, inner) => `${head({ title, description, canonical: `${ORIGIN}${CLUBS_PATH}`, robots, ld, appId: false })}
${header({ current: 'clubes' })}
<main id="contenido" class="cl-main">
  <div class="cl-dir">
    ${bc}
${inner}
  </div>
</main>
${footer(false, 'club-directory.js')}`;

  if (!clubs.length) {
    const description = 'Pronto verás aquí los clubes de tu ciudad. Mientras, arma partida desde la app de YoinIt y juega donde ya juegas.';
    return shell(sp.title, description, 'noindex, follow', [ldBase], `    <div class="cl-dempty"><h1 class="cl-h1">${e(sp.h1)}</h1><p class="cl-txt">Pronto verás aquí los clubes de tu ciudad. Mientras, arma partida desde la app y juega donde ya juegas.</p></div>
${dirEnd()}`);
  }

  const groups = groupDirectory(clubs);
  const N = clubs.length;
  const cities = groups.filter((g) => !g.other).map((g) => g.city);
  const M = cities.length;
  const best = cheapest(clubs.filter((c) => c.from !== null));
  const minText = best ? priceText(best.from) : null;
  const lead = `${M ? `${plural(N, 'club', 'clubes')} en ${plural(M, 'ciudad', 'ciudades')}` : `${plural(N, 'club', 'clubes')} en Venezuela`}. Mira horas libres, partidas abiertas y cómo llegar, y reserva tu cancha desde la app.`;
  const top = cities.slice(0, 3);
  const description = trimTo(`${plural(N, `club${sp.of}`, `clubes${sp.of}`)} en ${top.length ? `${listEs(top)}${M > 3 ? ' y más' : ''}` : 'Venezuela'}. Mira horas libres, partidas abiertas y cómo llegar, y reserva cancha desde la app de YoinIt.`, 155);

  const stats = `<dl class="cl-dstats"><div><dt>Clubes</dt><dd>${N}</dd></div><div><dt>Ciudades</dt><dd>${M}</dd></div>${minText ? `<div><dt>Desde</dt><dd>${e(minText)}<span class="cl-dstats__u">${best.fromMinutes ? `${best.fromMinutes} min` : 'la hora'}</span></dd></div>` : ''}</dl>`;
  const index = groups.length >= 2
    ? `    <nav class="cl-dindex" aria-labelledby="dindex-t">
      <p class="cl-lbl" id="dindex-t">Por ciudad</p>
      <ul class="cl-dindex__list" role="list">${groups.map((g) => `<li><a class="cl-dchip" href="#${g.id}">${e(g.city)} <span>${g.clubs.length}</span></a></li>`).join('')}</ul>
    </nav>\n`
    : '';
  const search = N >= DIR_SEARCH_MIN
    ? `    <div class="cl-dsearch" role="search" hidden data-dir-search>
      <label class="sr-only" for="dsearch">Buscar club o ciudad</label>
      <div class="cl-dsearch__f">${ic('search', 20)}<input class="cl-dsearch__in" id="dsearch" type="search" placeholder="Nombre del club o ciudad" autocomplete="off" enterkeyhint="search"><button class="cl-dsearch__x" type="button" aria-label="Borrar búsqueda" hidden>${ic('close', 20)}</button></div>
      <p class="cl-micro cl-dsearch__st" role="status"></p>
    </div>\n`
    : '';
  const secs = groups.map((g) => {
    const fold = g.clubs.length > DIR_FOLD;
    const h2 = g.other ? OTHER_ZONE : sp.city(g.city);
    return `      <section class="cl-dcity" id="${g.id}" aria-labelledby="${g.id}-t">
        <div class="cl-dcity__h">
          ${g.state ? `<p class="cl-lbl">${e(g.state)}</p>\n          ` : ''}<h2 class="cl-h2 cl-dcity__t" id="${g.id}-t">${e(h2)}</h2>
          <p class="cl-txt cl-txt--s">${e(dirCityText(g, sp))}</p>
        </div>
        <ul class="cl-dgrid" role="list">
${g.clubs.map((c, i) => `          ${dirCard(c, sp, fold && i >= DIR_FOLD)}`).join('\n')}
        </ul>
${fold ? `        <button class="cl-btn cl-btn--t cl-dmore" type="button" hidden data-dir-more>Ver los ${g.clubs.length} clubes de ${e(g.city)} ${ic('down', 18)}</button>\n` : ''}      </section>`;
  }).join('\n');
  const none = N >= DIR_SEARCH_MIN
    ? `    <div class="cl-dnone" hidden data-dir-none>${ic('search', 24)}<p class="cl-h2" data-dir-none-t></p><p class="cl-txt cl-txt--s">Todavía no hay clubes ahí en YoinIt. Si juegas en uno, cuéntale al club que existimos.</p><button class="cl-btn cl-btn--t" type="button" data-dir-clear>Quitar búsqueda</button></div>\n`
    : '';
  const how = [
    ['Elige club y hora', 'Entra en la página del club y mira las horas libres de los próximos 7 días.'],
    ['Reserva en la app', 'Ves el precio exacto y si la cancha sigue libre antes de pagar.'],
    ['Juega o arma partida', 'Si te falta gente, abre la partida y que se apunte alguien de tu categoría.'],
  ];
  const faq = [
    [sp.q, `Hoy hay ${plural(N, 'club', 'clubes')} en YoinIt${M ? ` en ${listEs(cities.slice(0, 5))}${M > 5 ? ' y otras ciudades' : ''}` : ''}. Cada uno tiene su página con cómo llegar y las partidas abiertas.`],
    minText ? [sp.cost, `En los clubes que reservan por YoinIt, ${best.fromMinutes ? `el turno sale desde ${minText} (${best.fromMinutes} min)` : `la hora sale desde ${minText}`}. El precio cambia según el club, el día y la hora, y lo ves antes de confirmar.`] : null,
    ['¿Puedo jugar si no tengo con quién?', 'Sí. Únete a una partida abierta en cualquiera de estos clubes o crea la tuya en la app y abre plazas para gente de tu categoría.'],
  ].filter(Boolean);

  const collection = {
    '@context': 'https://schema.org',
    '@type': 'CollectionPage',
    '@id': `${ORIGIN}${CLUBS_PATH}#pagina`,
    url: `${ORIGIN}${CLUBS_PATH}`,
    name: sp.h1,
    description,
    inLanguage: 'es-VE',
    isPartOf: { '@type': 'WebSite', name: SITE_NAME, url: `${ORIGIN}/` },
    mainEntity: {
      '@type': 'ItemList',
      numberOfItems: N,
      itemListOrder: 'https://schema.org/ItemListUnordered',
      itemListElement: groups.flatMap((g) => g.clubs).map((c, i) => ({ '@type': 'ListItem', position: i + 1, url: clubUrl(c.slug), name: c.name })),
    },
  };

  return shell(sp.title, description, 'index, follow, max-image-preview:large', [ldBase, collection, faqLd(faq)], `    <header class="cl-dhero">
      <div class="cl-dhero__txt">
        <h1 class="cl-h1">${e(sp.h1)}</h1>
        <p class="cl-txt cl-dhero__lead">${e(lead)}</p>
      </div>
      ${stats}
    </header>
${index}${search}    <div class="cl-dcities">
${secs}
    </div>
${none}    <section class="cl-dhow" aria-labelledby="dhow-t">
      <h2 class="cl-h2" id="dhow-t">Cómo se reserva por YoinIt</h2>
      <ol>
${how.map(([t, p]) => `        <li><h3>${e(t)}</h3><p>${e(p)}</p></li>`).join('\n')}
      </ol>
    </section>
    <section class="cl-dfaq" aria-labelledby="dfaq-t">
      <h2 class="cl-h2" id="dfaq-t">Preguntas frecuentes</h2>
      <div class="cl-faq">
${faq.map(([q, a], i) => `        <details${i === 0 ? ' open' : ''}><summary>${e(q)}${ic('down')}</summary><p class="cl-txt cl-txt--s">${e(a)}</p></details>`).join('\n')}
      </div>
    </section>
${dirEnd()}`);
}

const slugId = (text) => text.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'zona';
const xml = (t) => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// /sitemap-clubes.xml: /clubes/ y un <url> por club indexable (todo lo que trae el directorio), con hasta 5 imagenes.
export function renderSitemap(directory, now = new Date()) {
  const dates = directory.clubs.map((c) => c.lastmod).filter(Boolean).sort();
  const dirMod = dates.length ? dates[dates.length - 1] : todayStr(now);
  const urls = [`  <url><loc>${xml(`${ORIGIN}${CLUBS_PATH}`)}</loc><lastmod>${dirMod}</lastmod></url>`];
  for (const c of directory.clubs) {
    const imgs = c.photos.slice(0, 5).map((ph) => `<image:image><image:loc>${xml(`${ORIGIN}${photoUrl(ph, 1200)}`)}</image:loc></image:image>`).join('');
    urls.push(`  <url><loc>${xml(clubUrl(c.slug))}</loc>${c.lastmod ? `<lastmod>${c.lastmod}</lastmod>` : ''}${imgs}</url>`);
  }
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">
${urls.join('\n')}
</urlset>
`;
}
