// APP-SHARE-004 — Enlace diferido y App Links (Android). Funciones puras, sin DOM:
// se prueban con `node --test tests/`.
//
// Flujo: la landing arma la URL de Google Play con un `referrer` que lleva el destino
// (`link=/partidas/<id>`, `link=/r/<codigo>`, `link=/grupos/<codigo>` o `link=/socios/<codigo>`) y el codigo de invitacion (`ref=`). Tras
// instalar, la app lee el Install Referrer en el primer arranque y navega alli.

export const PACKAGE_NAME = 'com.yoinit.app';
export const UUID_RE = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;
export const CODE_RE = /^[A-Za-z0-9_-]{3,32}$/;
// Codigo de grupo (APP-GROUP-008): 8 caracteres A-Z 2-9 sin 0 O 1 I, igual que groups.code
// del backend (migracion 0074) y que la validacion de la app.
export const GROUP_CODE_RE = /^[A-HJ-NP-Z2-9]{8}$/;

export function cleanGroupCode(raw) {
  if (typeof raw !== 'string') return '';
  const up = raw.toUpperCase();
  return GROUP_CODE_RE.test(up) ? up : '';
}

// Codigo de enlace de socio de club privado (docs/clubes-privados.md §5.4): mismo alfabeto que grupos.
export const CLUB_CODE_RE = GROUP_CODE_RE;

export function cleanClubCode(raw) {
  return cleanGroupCode(raw);
}

export function cleanMatchId(raw) {
  return typeof raw === 'string' && UUID_RE.test(raw) ? raw.toLowerCase() : '';
}

export function cleanCode(raw) {
  return typeof raw === 'string' && CODE_RE.test(raw) ? raw.toUpperCase() : '';
}

// --- Atribucion de adquisicion (UTM) ---------------------------------------------------
// Los UTM con que llega la visita viajan en el `referrer` de Play, DETRAS de `link`/`ref`
// (las versiones publicadas de la app leen esos dos y no se tocan).

export const UTM_KEYS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term'];
export const UTM_STORAGE_KEY = 'yoinit_utm_first';
export const UTM_VALUE_MAX = 80;
export const REFERRER_MAX = 500;
const UTM_VALUE_BAD = /[^A-Za-z0-9._~-]/g;

export function cleanUtmValue(raw) {
  if (typeof raw !== 'string') return '';
  return raw.replace(UTM_VALUE_BAD, '').slice(0, UTM_VALUE_MAX);
}

// Solo claves utm_* conocidas y con valor valido. No lanza con entradas raras.
export function cleanUtm(raw) {
  const out = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const key of UTM_KEYS) {
    const v = cleanUtmValue(raw[key]);
    if (v) out[key] = v;
  }
  return out;
}

// UTM de una query string (`location.search`). Sin utm_source, fbclid => meta/paid_social y
// gclid => google/cpc (el valor del click id NO se copia). {} si no hay nada atribuible.
export function utmFromSearch(search) {
  let params;
  try {
    params = new URLSearchParams(typeof search === 'string' ? search : '');
  } catch {
    return {};
  }
  const raw = {};
  for (const key of UTM_KEYS) raw[key] = params.get(key) || '';
  const utm = cleanUtm(raw);
  if (!utm.utm_source) {
    let paid = null;
    if (params.has('fbclid')) paid = ['meta', 'paid_social'];
    else if (params.has('gclid')) paid = ['google', 'cpc'];
    if (paid) {
      utm.utm_source = paid[0];
      if (!utm.utm_medium) utm.utm_medium = paid[1];
    }
  }
  return utm;
}

function getSessionStorage() {
  try {
    return globalThis.sessionStorage || null;
  } catch {
    return null;
  }
}

export function readStoredUtm(storage = getSessionStorage()) {
  try {
    if (!storage) return {};
    return cleanUtm(JSON.parse(storage.getItem(UTM_STORAGE_KEY) || '{}'));
  } catch {
    return {};
  }
}

// Primer contacto: guarda los UTM de la entrada solo si aun no hay ninguno en la sesion.
// Una visita sin UTM no guarda nada (la navegacion interna no trae UTM y no debe taparlos).
// Devuelve los UTM a usar: los guardados si existen; si no, los de la URL actual. Nunca lanza.
export function currentUtm(search, storage = getSessionStorage()) {
  const fromUrl = utmFromSearch(search);
  const stored = readStoredUtm(storage);
  if (Object.keys(stored).length) return stored;
  if (Object.keys(fromUrl).length) {
    try {
      if (storage) storage.setItem(UTM_STORAGE_KEY, JSON.stringify(fromUrl));
    } catch {
      /* sin almacenamiento: se usan solo los de la URL actual */
    }
  }
  return fromUrl;
}

// Une partes base (`link=`, `ref=`) y UTM respetando el contrato. Si `utm` es undefined no se
// anade nada (firma antigua). Con `utm` y sin ninguno: utm_source=yoinit_web&utm_medium=landing.
function buildReferrer(baseParts, utm) {
  const parts = baseParts.slice();
  if (utm !== undefined) {
    const clean = cleanUtm(utm);
    if (!Object.keys(clean).length) {
      clean.utm_source = 'yoinit_web';
      clean.utm_medium = 'landing';
    }
    const utmParts = UTM_KEYS.filter((k) => clean[k]).map((k) => [k, `${k}=${clean[k]}`]);
    const join = () => parts.concat(utmParts.map((p) => p[1])).join('&');
    // Tope ~500: se recortan primero utm_term y luego utm_content.
    for (const drop of ['utm_term', 'utm_content']) {
      if (join().length <= REFERRER_MAX) break;
      const i = utmParts.findIndex((p) => p[0] === drop);
      if (i >= 0) utmParts.splice(i, 1);
    }
    return join();
  }
  return parts.join('&');
}

// Valor del parametro `referrer` (aun sin codificar). '' si no hay nada que recordar
// (salvo que se pasen `utm`, ver buildReferrer).
export function referrerValue({ matchId, code, groupCode, clubCode, utm } = {}) {
  const id = cleanMatchId(matchId);
  const group = cleanGroupCode(groupCode);
  const club = cleanClubCode(clubCode);
  const ref = cleanCode(code);
  const parts = [];
  if (id) parts.push(`link=/partidas/${id}`);
  else if (group) parts.push(`link=/grupos/${group}`);
  else if (club) parts.push(`link=/socios/${club}`);
  else if (ref) parts.push(`link=/r/${ref}`);
  if (ref && id) parts.push(`ref=${ref}`);
  return buildReferrer(parts, utm);
}

// URL de la ficha de Play con el referrer. `storeUrl` vacio => '' (boton no disponible).
export function playStoreUrl(storeUrl, params) {
  if (!storeUrl) return '';
  let url;
  try {
    url = new URL(storeUrl);
  } catch {
    return '';
  }
  const value = referrerValue(params);
  if (value) url.searchParams.set('referrer', value);
  return url.toString();
}

// Completa una URL de Play ya armada (p. ej. pintada en servidor) con los UTM, conservando
// el `link`/`ref` que ya lleve el referrer. Si ya trae utm_*, la deja como esta.
export function withUtm(playUrl, utm) {
  let url;
  try {
    url = new URL(playUrl);
  } catch {
    return playUrl;
  }
  const existing = url.searchParams.get('referrer') || '';
  if (/(^|&)utm_/.test(existing)) return playUrl;
  const base = existing.split('&').filter((p) => /^(link|ref)=/.test(p));
  url.searchParams.set('referrer', buildReferrer(base, utm));
  return url.toString();
}

// Intent de Chrome para Android: abre la app y, si no esta instalada, va a
// `fallbackUrl` (ficha de Play) en vez de no hacer nada. `path` es la ruta de la app,
// p. ej. `/partidas/<id>` o `/r/<codigo>`. Sin fallback, el intent no lo lleva.
export function androidIntentUrl(path, fallbackUrl) {
  const clean = String(path).replace(/^\/+/, '');
  const fallback = fallbackUrl ? `S.browser_fallback_url=${encodeURIComponent(fallbackUrl)};` : '';
  return `intent://open/${clean}#Intent;scheme=${PACKAGE_NAME};package=${PACKAGE_NAME};${fallback}end`;
}

export function isAndroid(userAgent) {
  return /\bAndroid\b/i.test(userAgent || '');
}

// --- iOS (APP-APPLE-003 / APP-SHARE-004) ---------------------------------------------
// iOS no tiene Install Referrer: en el mismo toque del boton de App Store la landing copia
// la URL canonica al portapapeles y, tras instalar, la app ofrece "Pegar enlace".

export const SHARE_ORIGIN = 'https://yoinit.app';

// iPadOS 13+ se presenta como Macintosh: se distingue por tener pantalla tactil.
export function isIos(userAgent, maxTouchPoints = 0) {
  const ua = userAgent || '';
  if (/\b(iPhone|iPad|iPod)\b/i.test(ua)) return true;
  return /\bMacintosh\b/i.test(ua) && maxTouchPoints > 1;
}

// URL que se copia: solo rutas validas; '' si no hay nada que recordar.
export function shareUrl({ matchId, code, groupCode, clubCode } = {}) {
  const id = cleanMatchId(matchId);
  if (id) return `${SHARE_ORIGIN}/partidas/${id}`;
  const group = cleanGroupCode(groupCode);
  if (group) return `${SHARE_ORIGIN}/grupos/${group}`;
  const club = cleanClubCode(clubCode);
  if (club) return `${SHARE_ORIGIN}/socios/${club}`;
  const ref = cleanCode(code);
  if (ref) return `${SHARE_ORIGIN}/r/${ref}`;
  return '';
}

// Copia `text` sin bloquear nunca la navegacion. Llamar dentro del handler de click (gesto
// de usuario). Devuelve true si se lanzo algun intento. `env` permite probarla sin navegador.
export function copyToClipboard(text, env = globalThis) {
  if (!text) return false;
  try {
    if (env.navigator && env.navigator.clipboard && typeof env.navigator.clipboard.writeText === 'function') {
      const p = env.navigator.clipboard.writeText(text);
      if (p && typeof p.catch === 'function') p.catch(() => legacyCopy(text, env));
      return true;
    }
  } catch {
    /* cae al metodo antiguo */
  }
  return legacyCopy(text, env);
}

function legacyCopy(text, env) {
  try {
    const doc = env.document;
    if (!doc || !doc.body || typeof doc.execCommand !== 'function') return false;
    const area = doc.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.opacity = '0';
    doc.body.appendChild(area);
    area.select();
    if (typeof area.setSelectionRange === 'function') area.setSelectionRange(0, text.length);
    const ok = doc.execCommand('copy');
    doc.body.removeChild(area);
    return !!ok;
  } catch {
    return false;
  }
}
