import { loadDirectory, loadLive, loadProfile, isValidSlug } from '../_lib/clubData.js';
import {
  CACHE_DIRECTORY, CACHE_PAGE_DEGRADED, CACHE_PAGE_OK, CACHE_PRIVATE, CACHE_STATE, CSP, CLUBS_PATH,
  renderClubPage, renderDirectory, renderGone, renderIntermediate, renderNotFound, renderUnavailable,
} from '../_lib/clubPage.js';

// Landing publica por club: /clubes/<slug>/ y las paginas intermedias /clubes/<slug>/reservar|crear/.
// Especificacion: docs/club-landing.md. Las Pages Functions no reciben _headers: cabeceras y CSP van aqui.
//
// Variables de entorno (Pages > Settings > Environment variables, por entorno):
//   CLUB_PAGE_API_URL   URL de la edge function, p. ej. https://<ref>.supabase.co/functions/v1/public-club-page
//   CLUB_PAGE_API_KEY   valor del secret PUBLIC_WEB_KEY de Supabase (cabecera x-yoinit-web). Marcar como secret.
//   CLUB_DEEP_LINKS     '1' activa los enlaces profundos (/clubes/... dentro de la app). Vacio = la app se abre sin ruta
//                       (Q-4 = A: la web sale antes que la version de la app que los entiende; tarea W3).
// Sin CLUB_PAGE_API_URL/CLUB_PAGE_API_KEY, o si la API falla o tarda, la pagina responde 503 (nunca un 404 por un fallo nuestro).

function baseHeaders(cache, extra = {}) {
  return {
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': cache,
    'Content-Security-Policy': CSP,
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
    ...extra,
  };
}

const NOINDEX = { 'X-Robots-Tag': 'noindex' };
const html = (request, body, status, cache, extra) =>
  new Response(request.method === 'HEAD' ? null : body, { status, headers: baseHeaders(cache, extra) });
const redirect = (location, status = 301, cache = 'public, max-age=0, s-maxage=300') =>
  new Response(null, { status, headers: { Location: location, 'Cache-Control': cache } });

const edgeCache = () => (typeof caches !== 'undefined' && caches.default ? caches.default : null);

export async function onRequest({ request, env, params, waitUntil }) {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return new Response('Método no permitido', { status: 405, headers: { Allow: 'GET, HEAD' } });
  }
  const url = new URL(request.url);
  const now = new Date();
  const deepLinks = env && env.CLUB_DEEP_LINKS === '1';

  // Canonica: minusculas y barra final (301, con la query).
  const lower = url.pathname.toLowerCase();
  if (lower !== url.pathname || !url.pathname.endsWith('/')) {
    return redirect(`${lower}${lower.endsWith('/') ? '' : '/'}${url.search}`);
  }

  const parts = [].concat(params.path ?? []).filter(Boolean);
  if (!parts.length) {
    // Directorio /clubes/ (§7.9). Si la API falla: 503 sin cache (nunca un directorio vacio que parezca real).
    const dir = await loadDirectory(env, { cache: edgeCache() });
    if (!dir.ok) return html(request, renderUnavailable({ directory: true }), 503, 'no-store', { ...NOINDEX, 'Retry-After': '30' });
    return html(request, renderDirectory(dir.directory), 200, CACHE_DIRECTORY);
  }
  const slug = parts[0];
  const action = parts[1] ?? null;
  if (parts.length > 2 || (action && action !== 'reservar' && action !== 'crear') || !isValidSlug(slug)) {
    return html(request, renderNotFound(), 404, CACHE_STATE, NOINDEX);
  }

  const cache = edgeCache();
  const pageKey = action ? null : new Request(`${url.origin}${url.pathname}`);
  if (pageKey && cache) {
    try {
      const hit = await cache.match(pageKey);
      if (hit) return request.method === 'HEAD' ? new Response(null, hit) : hit;
    } catch {
      /* sin cache */
    }
  }

  const prof = await loadProfile(env, slug, { cache });
  if (!prof.ok) {
    return html(request, renderUnavailable(), 503, 'no-store', { ...NOINDEX, 'Retry-After': '30' });
  }
  const profile = prof.profile;
  if (profile.state === 'redirect') return redirect(`${profile.slug ? `/clubes/${profile.slug}/` : CLUBS_PATH}${action ? `${action}/` : ''}${url.search}`);
  if (profile.state === 'not_found') return html(request, renderNotFound(), 404, CACHE_STATE, NOINDEX);
  if (profile.state === 'gone') return html(request, renderGone(profile), 410, CACHE_STATE, NOINDEX);
  // state ok con otro slug (p. ej. la API resolvio un slug viejo): se manda al vigente.
  if (profile.slug !== slug) return redirect(`/clubes/${profile.slug}/${action ? `${action}/` : ''}${url.search}`);

  if (action) {
    // Intermedias: solo si el club admite la accion; si no, a la landing (302). Nunca se cachean en comun.
    const allowed = action === 'crear' ? profile.kind === 'active' || profile.kind === 'unclaimed' : profile.kind === 'active' || profile.kind === 'private';
    if (!allowed) return redirect(`/clubes/${slug}/`, 302, CACHE_PRIVATE);
    const body = renderIntermediate(profile, action, { fecha: url.searchParams.get('fecha'), hora: url.searchParams.get('hora'), now, deepLinks });
    return html(request, body, 200, CACHE_PRIVATE, NOINDEX);
  }

  let live = null;
  let liveOk = true;
  if (profile.kind === 'active' || profile.kind === 'unclaimed') {
    const l = await loadLive(env, slug, { cache, now });
    live = l.ok ? l.live : null;
    liveOk = l.ok;
  }
  const body = renderClubPage(profile, live, { liveOk, now, deepLinks });
  const res = html(request, body, 200, liveOk ? CACHE_PAGE_OK : CACHE_PAGE_DEGRADED, profile.indexable ? {} : NOINDEX);
  if (cache && pageKey && request.method === 'GET') {
    const put = cache.put(pageKey, res.clone());
    if (typeof waitUntil === 'function') waitUntil(put.catch(() => {}));
    else await put.catch(() => {});
  }
  return res;
}
