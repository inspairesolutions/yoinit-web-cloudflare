// SEO — Landings de partidas abiertas por categoria (/partidas-de-padel/ y /partidas-de-padel/<categoria>/).
// Modulo puro (sin APIs de Workers): se prueba con `node --test tests/`.

import { UUID_RE, escapeHtml, formatPrice, venueParts } from './matchPreview.js';

export const ORIGIN = 'https://yoinit.app';
export const HUB_PATH = '/partidas-de-padel/';
export const APP_STORE_URL = 'https://apps.apple.com/ve/app/yoinit/id6824063226';
export const PLAY_STORE_URL = 'https://play.google.com/store/apps/details?id=com.yoinit.app';
export const CACHE_OK = 'public, max-age=0, s-maxage=120, stale-while-revalidate=300';
export const CACHE_FAIL = 'public, max-age=0, s-maxage=10';
export const LIST_LIMIT = 20;

// Las Pages Functions no reciben las reglas de _headers: la CSP se fija aqui. Es la misma de /categorias/*
// (con Meta Pixel y GA4 tras consentimiento); un test comprueba que no se desincronice de _headers.
export const CSP = `default-src 'self'; base-uri 'self'; object-src 'none'; frame-ancestors 'none'; img-src 'self' data: https://www.facebook.com https://www.google-analytics.com https://www.googletagmanager.com https://googleads.g.doubleclick.net https://www.googleadservices.com https://www.google.com https://www.google.co.ve https://*.doubleclick.net; script-src 'self' 'unsafe-inline' https://connect.facebook.net https://www.googletagmanager.com https://www.googleadservices.com https://googleads.g.doubleclick.net; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; connect-src 'self' https://formspree.io https://www.facebook.com https://connect.facebook.net https://www.google-analytics.com https://*.google-analytics.com https://*.analytics.google.com https://www.googletagmanager.com https://www.google.com https://googleads.g.doubleclick.net https://www.googleadservices.com https://*.doubleclick.net; frame-src https://td.doubleclick.net https://www.googletagmanager.com; form-action https://formspree.io; upgrade-insecure-requests`;

// Categorias de la UI: 1 = experta ... 7 = principiante. Para activar 1ra-4ta basta con poner
// enabled: true y rellenar name, who y blurb (un test exige que toda categoria activa los tenga).
export const CATEGORIES = [
  { n: 1, slug: '1ra', ordinal: '1ra', enabled: false },
  { n: 2, slug: '2da', ordinal: '2da', enabled: false },
  { n: 3, slug: '3ra', ordinal: '3ra', enabled: false },
  { n: 4, slug: '4ta', ordinal: '4ta', enabled: false },
  {
    n: 5, slug: '5ta', ordinal: '5ta', enabled: true,
    name: 'Intermedia',
    who: 'Maneja los golpes básicos y la pared, y los peloteos ya son largos, pero todavía se le escapan puntos por irregularidad.',
    blurb: 'La 5ta es la categoría intermedia: jugadores que ya no dependen de que la pelota vuelva fácil y empiezan a buscar la dirección y la pared con intención. Es el punto donde más gente juega en semana, así que suele haber partidas con buen ritmo y pocos huecos por llenar. Si vienes de la 6ta y ganas partidas competitivas, aquí es donde te toca medirte.',
    extra: 'Una partida de 5ta se juega con ritmo medio: se espera que sostengas el peloteo, que uses la pared sin pensarlo demasiado y que no regales el punto con errores simples. Si todavía te cuesta la salida de pared o el saque, mira también la 6ta.',
  },
  {
    n: 6, slug: '6ta', ordinal: '6ta', enabled: true,
    name: 'Inicial avanzada',
    who: 'Ya mantiene el peloteo y trabaja el saque, la volea y el remate, aunque aún se pierde en los cambios de ritmo.',
    blurb: 'La 6ta es el escalón entre empezar y jugar de verdad: ya mantienes la pelota en juego y estás puliendo saque, volea y remate. Es la categoría de quien lleva unos meses con raqueta y quiere partidas parejas sin sentirse fuera de lugar. Muchas partidas abiertas aceptan de la 6ta a la 7ma, por eso verás también algunas que salen en la 7ma.',
    extra: 'En la 6ta se juega a un ritmo cómodo y se perdona el error: nadie espera que cierres cada punto en la red. Es buena categoría para ganar confianza antes de subir a la 5ta.',
  },
  {
    n: 7, slug: '7ma', ordinal: '7ma', enabled: true,
    name: 'Principiante',
    who: 'Está empezando: aprende las reglas, la pared y los golpes de base.',
    blurb: 'La 7ma es donde se empieza. Si acabas de tomar la raqueta, o llevas poco tiempo y todavía te estás aprendiendo las reglas, la puntuación y cómo rebota la pelota en la pared, tu lugar es aquí. Las partidas de 7ma son amistosas por naturaleza: el objetivo es jugar, aprender y conocer gente, no ganar. Nadie te va a exigir nivel.',
    extra: 'No necesitas llegar sabiendo: en una partida de 7ma se explica el saque, se cuenta el marcador en voz alta y se juega a ritmo de aprendizaje. Lo único que hace falta es una raqueta (o pedirla prestada) y ganas.',
  },
];

export const ACTIVE_CATEGORIES = CATEGORIES.filter((c) => c.enabled);
export const categoryBySlug = (slug) => ACTIVE_CATEGORIES.find((c) => c.slug === slug) ?? null;

const catLabel = (c) => `${c.ordinal} categoría`;
const catUrl = (c) => `${ORIGIN}${HUB_PATH}${c.slug}/`;
const catPath = (c) => `${HUB_PATH}${c.slug}/`;

// ---------------------------------------------------------------- datos

// Valida la respuesta de public-open-matches. Descarta lo que no encaje: nunca lanza.
export function parseOpenMatches(raw, categoryN, now = new Date()) {
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.matches)) return null;
  const str = (v) => (typeof v === 'string' && v.trim() ? v.trim() : null);
  const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
  const out = [];
  for (const m of raw.matches) {
    if (!m || typeof m !== 'object') continue;
    const startsAt = new Date(m.starts_at);
    const endsAt = m.ends_at ? new Date(m.ends_at) : null;
    const club = m.club && typeof m.club === 'object' ? str(m.club.name) : null;
    const left = num(m.slots_left);
    const total = num(m.slots_total);
    if (typeof m.id !== 'string' || !UUID_RE.test(m.id) || Number.isNaN(startsAt.getTime()) || !club) continue;
    if (total === null || left === null || left <= 0 || startsAt.getTime() < now.getTime()) continue;
    const lo = num(m.category_min);
    const hi = num(m.category_max);
    if (lo !== null && hi !== null && (categoryN < Math.min(lo, hi) || categoryN > Math.max(lo, hi))) continue;
    out.push({
      id: m.id.toLowerCase(),
      startsAt,
      endsAt: endsAt && !Number.isNaN(endsAt.getTime()) && endsAt > startsAt ? endsAt : null,
      club,
      city: str(m.club.city),
      state: str(m.club.state),
      slotsTotal: total,
      slotsLeft: left,
      price: num(m.price_per_player_usd),
      categoryMin: lo !== null && hi !== null ? Math.min(lo, hi) : null,
      categoryMax: lo !== null && hi !== null ? Math.max(lo, hi) : null,
    });
  }
  out.sort((a, b) => a.startsAt - b.startsAt);
  return out;
}

// Devuelve { ok, matches }. ok=false si la API falla, tarda o responde mal (estado vacio, cache corto).
export async function loadOpenMatches(env, categoryN, { fetchImpl = fetch, timeoutMs = 2500, now = new Date(), limit = LIST_LIMIT } = {}) {
  if (!env || !env.OPEN_MATCHES_API_URL) return { ok: false, matches: [] };
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const api = new URL(env.OPEN_MATCHES_API_URL);
    api.searchParams.set('category', String(categoryN));
    api.searchParams.set('limit', String(limit));
    const res = await fetchImpl(api, { signal: ctl.signal, headers: { accept: 'application/json' } });
    if (res.status !== 200) return { ok: false, matches: [] };
    const matches = parseOpenMatches(await res.json(), categoryN, now);
    return matches ? { ok: true, matches } : { ok: false, matches: [] };
  } catch {
    return { ok: false, matches: [] };
  } finally {
    clearTimeout(timer);
  }
}

// ---------------------------------------------------------------- fechas

const pad = (n) => String(n).padStart(2, '0');

// ISO con zona de Caracas (-04:00 todo el año), p. ej. 2026-10-08T19:00:00-04:00.
export function caracasIso(date) {
  const d = new Date(date.getTime() - 4 * 3600 * 1000);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}T${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}-04:00`;
}

function whenLabel(date) {
  const p = venueParts(date);
  return `${p.day} ${p.dayOfMonth} ${p.month} · ${p.time}`;
}

// ---------------------------------------------------------------- JSON-LD

export function jsonLdScript(obj) {
  const json = JSON.stringify(obj)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
  return `<script type="application/ld+json">${json}</script>`;
}

const breadcrumb = (items) => ({
  '@context': 'https://schema.org',
  '@type': 'BreadcrumbList',
  itemListElement: items.map(([name, url], i) => ({ '@type': 'ListItem', position: i + 1, name, item: url })),
});

// Nombre del evento segun el rango real de la partida (1 = experta ... 7 = principiante).
// Sin rango en la API se usa la categoria de la pagina.
export function eventName(cat, m) {
  const ord = (n) => CATEGORIES.find((c) => c.n === n)?.ordinal;
  const lo = m.categoryMin ?? cat.n;
  const hi = m.categoryMax ?? cat.n;
  if (lo <= 1 && hi >= 7) return `Partida de pádel abierta a todos los niveles en ${m.club}`;
  const a = ord(lo);
  const b = ord(hi);
  if (!a || !b) return `Partida de pádel de ${catLabel(cat)} en ${m.club}`;
  if (lo === hi) return `Partida de pádel de ${a} categoría en ${m.club}`;
  return `Partida de pádel de ${a} a ${b} categoría en ${m.club}`;
}

export function eventLd(cat, m) {
  const address = { '@type': 'PostalAddress', addressCountry: 'VE' };
  if (m.city) address.addressLocality = m.city;
  if (m.state) address.addressRegion = m.state;
  const url = `${ORIGIN}/partidas/${m.id}`;
  const ev = {
    '@type': 'SportsEvent',
    name: eventName(cat, m),
    sport: 'Pádel',
    startDate: caracasIso(m.startsAt),
    ...(m.endsAt ? { endDate: caracasIso(m.endsAt) } : {}),
    eventStatus: 'https://schema.org/EventScheduled',
    eventAttendanceMode: 'https://schema.org/OfflineEventAttendanceMode',
    location: { '@type': 'Place', name: m.club, address },
    organizer: { '@type': 'Organization', name: 'YoinIt', url: `${ORIGIN}/` },
    url,
  };
  if (m.price !== null) {
    ev.offers = { '@type': 'Offer', price: String(m.price), priceCurrency: 'USD', availability: 'https://schema.org/InStock', url };
  }
  return ev;
}

// ---------------------------------------------------------------- piezas HTML

const e = escapeHtml;

function head({ title, description, canonical, robots = 'index, follow', ld }) {
  return `<!DOCTYPE html>
<html lang="es-VE">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${e(title)}</title>
  <meta name="description" content="${e(description)}">
  <meta name="robots" content="${robots}">
  <link rel="canonical" href="${e(canonical)}">
  <meta property="og:type" content="website">
  <meta property="og:site_name" content="YoinIt">
  <meta property="og:locale" content="es_VE">
  <meta property="og:title" content="${e(title)}">
  <meta property="og:description" content="${e(description)}">
  <meta property="og:url" content="${e(canonical)}">
  <meta property="og:image" content="${ORIGIN}/assets/images/og-yoinit-1200x630.png">
  <meta property="og:image:width" content="1200">
  <meta property="og:image:height" content="630">
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:title" content="${e(title)}">
  <meta name="twitter:description" content="${e(description)}">
  <link rel="icon" href="/assets/brand/yoinit-logo-kit-v1/favicon/favicon.svg" type="image/svg+xml">
  <link rel="alternate icon" href="/assets/brand/yoinit-logo-kit-v1/favicon/favicon.ico" sizes="any">
  <link rel="apple-touch-icon" href="/assets/brand/yoinit-logo-kit-v1/favicon/apple-touch-icon.png">
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=Archivo:wght@400;500;700;800&amp;family=Plus+Jakarta+Sans:wght@400;500;600;700;800&amp;display=swap" rel="stylesheet">
  <link rel="stylesheet" href="/assets/css/styles.css?v=20261102">
  <link rel="stylesheet" href="/assets/css/privacy.css">
  <link rel="stylesheet" href="/assets/css/partidas-padel.css?v=20261206">
${ld.map(jsonLdScript).join('\n')}
</head>`;
}

function header(current) {
  const cur = (k) => (current === k ? ' aria-current="page"' : '');
  return `<body class="privacy-page">
  <a href="#contenido" class="skip-link">Saltar al contenido</a>
  <header class="privacy-header pdp-header">
    <div class="privacy-header__inner">
      <a href="/" class="privacy-brand" aria-label="YoinIt, volver al inicio">
        <img src="/assets/brand/yoinit-logo-kit-v1/svg/yoinit-horizontal-color-fondo-oscuro.svg" alt="YoinIt">
      </a>
      <nav aria-label="Navegación principal" class="privacy-header__nav">
        <a href="/">Inicio</a>
        <a href="${HUB_PATH}"${cur('hub')}>Partidas</a>
        <a href="/clubes/">Clubes</a>
        <a href="/categorias/">Categorías</a>
        <a href="/#contacto" class="privacy-header__cta">Contacto</a>
      </nav>
    </div>
  </header>`;
}

function footer() {
  return `  <footer class="privacy-footer">
    <div class="privacy-footer__inner">
      <div>
        <img src="/assets/brand/yoinit-logo-kit-v1/svg/yoinit-horizontal-color-fondo-oscuro.svg" alt="YoinIt">
        <p>Crea el partido. Invita a tu gente. Juega.</p>
      </div>
      <nav aria-label="Enlaces del pie de página">
        <a href="/">Inicio</a>
        <a href="${HUB_PATH}">Partidas de pádel</a>
        <a href="/clubes/">Clubes</a>
        <a href="/categorias/">Categorías</a>
        <a href="/terminos/">Términos</a>
        <a href="/privacidad/">Privacidad</a>
        <a href="/eliminar-cuenta/">Eliminar cuenta</a>
        <button type="button" class="cookie-prefs" data-cookie-prefs>Preferencias de cookies</button>
      </nav>
    </div>
    <div class="privacy-footer__bottom">
      <p>© 2026 YoinIt · Caracas, Venezuela</p>
      <p>Nos vemos en la cancha.</p>
    </div>
  </footer>
  <script type="module" src="/assets/js/attribution.js"></script>
  <script type="module" src="/assets/js/consent.js"></script>
</body>
</html>
`;
}

function downloadButtons() {
  return `<p class="pdp-actions"><a class="primary-button" href="${APP_STORE_URL}">Descargar para iPhone</a><a class="secondary-button" href="${PLAY_STORE_URL}">Descargar para Android</a></p>`;
}

function slotsText(left) {
  return left === 1 ? 'Falta 1 jugador' : `Faltan ${left} jugadores`;
}

function matchCard(cat, m) {
  const price = formatPrice(m.price);
  const placeLine = [...new Set([m.city, m.state].filter(Boolean))].join(', ');
  const iso = caracasIso(m.startsAt);
  const priceLine = price ? `<p class="pdp-card__price">${e(price === 'Gratis' ? 'Gratis' : `${price} por jugador`)}</p>` : '';
  return `<li class="pdp-card">
  <div class="pdp-card__body">
    <p class="pdp-card__when"><time datetime="${iso}">${e(whenLabel(m.startsAt))}</time> <span class="pdp-card__tz">hora de Caracas</span></p>
    <h3 class="pdp-card__club">${e(m.club)}</h3>
    ${placeLine ? `<p class="pdp-card__place">${e(placeLine)}</p>` : ''}
    <p class="pdp-card__slots">${e(slotsText(m.slotsLeft))} de ${m.slotsTotal}</p>
    ${priceLine}
  </div>
  <a class="primary-button pdp-card__cta" href="/partidas/${m.id}" data-join-match data-category="${cat.slug}" aria-label="${e(`Unirme a la partida de ${m.club}, ${whenLabel(m.startsAt)}`)}">Unirme</a>
</li>`;
}

function faqItems(cat) {
  const l = catLabel(cat);
  return [
    [`¿Qué nivel de juego tiene la ${l}?`, `${cat.who} Es la categoría ${cat.n} de 7, donde la 1 es la experta y la 7 la principiante.`],
    [`¿Puedo unirme a una partida de ${l} si soy de otra categoría?`, 'Sí, siempre que el rango de la partida lo permita. Cada partida muestra qué categorías admite; si quedas fuera, puedes pedir entrar y el organizador decide.'],
    ['¿Cómo me uno a una partida?', 'Toca «Unirme» en la partida que te interese. Se abre su página pública y desde ahí descargas la app de YoinIt (iPhone o Android); al instalarla llegas directo a esa partida para reservar tu plaza.'],
    ['¿Cuánto cuesta jugar?', 'Depende de la partida. Cuando el organizador fija un precio, aparece en la tarjeta como precio por jugador. La reserva y el pago de la cancha se acuerdan por fuera de la app.'],
    ['¿Cómo sé cuál es mi categoría?', 'La app te asigna una categoría del 1 al 7 y la mueve según tus partidas competitivas. Aquí explicamos cómo funciona: /categorias/.'],
  ];
}

const faqHtml = (items) =>
  `<section id="preguntas" aria-labelledby="preguntas-title" class="pdp-faq">
  <h2 id="preguntas-title">Preguntas frecuentes</h2>
${items.map(([q, a]) => `  <details>
    <summary>${e(q)}</summary>
    <p>${e(a)}</p>
  </details>`).join('\n')}
</section>`;

const faqLd = (items) => ({
  '@context': 'https://schema.org',
  '@type': 'FAQPage',
  mainEntity: items.map(([q, a]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } })),
});

function otherCategories(current) {
  const others = ACTIVE_CATEGORIES.filter((c) => c.n !== current?.n);
  return `<section id="otras" aria-labelledby="otras-title">
  <h2 id="otras-title">Otras categorías</h2>
  <ul class="pdp-links">
${others.map((c) => `    <li><a href="${catPath(c)}">Partidas de pádel de ${e(catLabel(c))}</a></li>`).join('\n')}
    <li><a href="${HUB_PATH}">Todas las partidas de pádel</a></li>
    <li><a href="/categorias/">Cómo funcionan las categorías 1 a 7</a></li>
  </ul>
</section>`;
}

// ---------------------------------------------------------------- paginas

export function renderCategoryPage(cat, matches, { ok = true } = {}) {
  const l = catLabel(cat);
  const url = catUrl(cat);
  const title = `Partidas de pádel de ${l} en Caracas | YoinIt`;
  const count = matches.length;
  const description = count
    ? `${count} ${count === 1 ? 'partida abierta' : 'partidas abiertas'} de pádel de ${l} en Caracas y Venezuela. Mira fecha, club y plazas libres, y únete desde la app de YoinIt.`
    : `Encuentra partidas de pádel de ${l} (${cat.name.toLowerCase()}) en Caracas y Venezuela. Qué nivel se juega, cómo unirte y qué hacer si ahora no hay partidas abiertas.`;
  const faq = faqItems(cat);
  const ld = [
    breadcrumb([['YoinIt', `${ORIGIN}/`], ['Partidas de pádel', `${ORIGIN}${HUB_PATH}`], [l, url]]),
    faqLd(faq),
  ];
  if (count) {
    ld.push({
      '@context': 'https://schema.org',
      '@type': 'ItemList',
      name: `Partidas de pádel abiertas de ${l}`,
      itemListElement: matches.map((m, i) => ({ '@type': 'ListItem', position: i + 1, item: eventLd(cat, m) })),
    });
  }

  const list = count
    ? `<ul class="pdp-list">\n${matches.map((m) => matchCard(cat, m)).join('\n')}\n</ul>`
    : `<div class="pdp-empty">
  <p class="pdp-empty__title">${ok ? 'Ahora no hay partidas abiertas en esta categoría.' : 'No pudimos cargar las partidas en este momento.'}</p>
  <p>${ok ? 'Las partidas se llenan y se crean a diario: vuelve en un rato o descarga la app y activa los avisos para enterarte cuando se abra una.' : 'Vuelve a intentarlo en unos minutos, o descarga la app para ver las partidas al instante.'} También puedes mirar ${ACTIVE_CATEGORIES.filter((c) => c.n !== cat.n).map((c) => `<a href="${catPath(c)}">${e(c.ordinal)}</a>`).join(' o ')}, o crear tu propia partida y abrir cupos.</p>
  ${downloadButtons()}
</div>`;

  return `${head({ title, description, canonical: url, ld })}
${header('hub')}
  <main id="contenido">
    <section class="privacy-hero" aria-labelledby="pdp-title">
      <div class="privacy-hero__glow" aria-hidden="true"></div>
      <div class="privacy-hero__inner">
        <div class="privacy-hero__copy">
          <p class="privacy-breadcrumb"><a href="/">YoinIt</a><span aria-hidden="true">/</span> <a href="${HUB_PATH}">Partidas de pádel</a><span aria-hidden="true">/</span> ${e(l)}</p>
          <h1 id="pdp-title">Partidas de pádel de ${e(l)} en Caracas</h1>
          <p class="privacy-hero__lead">${e(cat.who)} Aquí ves las partidas abiertas que encajan con la ${e(l)} y te unes en un toque.</p>
        </div>
      </div>
    </section>

    <div class="privacy-layout pdp-layout">
      <article class="privacy-article">
        <section id="partidas" aria-labelledby="partidas-title">
          <h2 id="partidas-title">${count ? `Partidas abiertas de ${e(l)}` : `Partidas de ${e(l)}`}</h2>
          ${count ? `<p>${count === 1 ? 'Hay 1 partida abierta que encaja' : `Hay ${count} partidas abiertas que encajan`} con la ${e(l)}. Las horas son de Caracas, en formato de 24 horas.</p>` : ''}
          ${list}
        </section>

        <section id="categoria" aria-labelledby="categoria-title">
          <h2 id="categoria-title">¿Qué es la ${e(l)}?</h2>
          <p>${e(cat.blurb)}</p>
          <p>${e(cat.extra)}</p>
          <p>En YoinIt las categorías van del 1 al 7: la 1 es la experta y la 7 la principiante. <a href="/categorias/">Así se mueve tu categoría</a>.</p>
        </section>

        <section id="como" aria-labelledby="como-title">
          <h2 id="como-title">Cómo unirte a una partida</h2>
          <ol class="pdp-steps">
            <li>Elige una partida de la lista y toca «Unirme».</li>
            <li>En su página pública descarga YoinIt para iPhone o Android.</li>
            <li>Abre la app y reserva tu plaza: el enlace te lleva directo a esa partida.</li>
          </ol>
        </section>

        ${faqHtml(faq)}

        ${otherCategories(cat)}
      </article>
    </div>
  </main>

${footer()}`;
}

export function renderHubPage(counts = {}) {
  const url = `${ORIGIN}${HUB_PATH}`;
  const title = 'Partidas de pádel abiertas por categoría en Caracas | YoinIt';
  const description = 'Encuentra partidas de pádel abiertas en Caracas y Venezuela según tu categoría: 5ta, 6ta y 7ma. Mira fecha, club y plazas libres, y únete desde la app de YoinIt.';
  const ld = [
    breadcrumb([['YoinIt', `${ORIGIN}/`], ['Partidas de pádel', url]]),
    { '@context': 'https://schema.org', '@type': 'WebPage', name: title, url, description, inLanguage: 'es-VE', isPartOf: { '@type': 'WebSite', name: 'YoinIt', url: `${ORIGIN}/` } },
  ];
  const countText = (c) => {
    const n = counts[c.n];
    if (typeof n !== 'number') return '';
    if (n === 0) return 'Ahora no hay partidas abiertas';
    return n >= LIST_LIMIT ? `${LIST_LIMIT} o más partidas abiertas` : n === 1 ? '1 partida abierta' : `${n} partidas abiertas`;
  };
  return `${head({ title, description, canonical: url, ld })}
${header('hub')}
  <main id="contenido">
    <section class="privacy-hero" aria-labelledby="pdp-title">
      <div class="privacy-hero__glow" aria-hidden="true"></div>
      <div class="privacy-hero__inner">
        <div class="privacy-hero__copy">
          <p class="privacy-breadcrumb"><a href="/">YoinIt</a><span aria-hidden="true">/</span> Partidas de pádel</p>
          <h1 id="pdp-title">Partidas de pádel abiertas en Caracas</h1>
          <p class="privacy-hero__lead">Elige tu categoría y mira las partidas que tienen plazas libres. Si buscas una cancha y gente de tu nivel, empieza por aquí.</p>
        </div>
      </div>
    </section>

    <div class="privacy-layout pdp-layout">
      <article class="privacy-article">
        <section id="categorias" aria-labelledby="categorias-title">
          <h2 id="categorias-title">Elige tu categoría</h2>
          <p>En YoinIt las categorías van del 1 (experta) al 7 (principiante). Cada partida indica qué categorías admite, así que juegas con gente de tu nivel.</p>
          <ul class="pdp-cats">
${ACTIVE_CATEGORIES.map((c) => `            <li class="pdp-cat">
              <a class="pdp-cat__link" href="${catPath(c)}">
                <span class="pdp-cat__name">${e(catLabel(c))}</span>
                <span class="pdp-cat__role">${e(c.name)}</span>
                ${countText(c) ? `<span class="pdp-cat__count">${e(countText(c))}</span>` : ''}
              </a>
            </li>`).join('\n')}
          </ul>
        </section>

        <section id="como-funciona" aria-labelledby="como-title">
          <h2 id="como-title">Cómo funciona YoinIt para encontrar partida</h2>
          <ol class="pdp-steps">
            <li>Entra a tu categoría y mira las partidas abiertas: fecha, club y plazas libres.</li>
            <li>Toca «Unirme» y descarga la app de YoinIt para iPhone o Android.</li>
            <li>Reserva tu plaza, coordina con el grupo y nos vemos en la cancha.</li>
          </ol>
          <p>¿No encuentras partida? Crea la tuya en la app, invita a tu gente y abre cupos para otros jugadores. <a href="/categorias/">Aquí explicamos las categorías 1 a 7</a>.</p>
          ${downloadButtons()}
        </section>
      </article>
    </div>
  </main>

${footer()}`;
}
