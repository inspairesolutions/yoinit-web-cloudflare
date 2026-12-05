import { ACTIVE_CATEGORIES, CACHE_FAIL, CACHE_OK, CSP, categoryBySlug, loadOpenMatches, renderCategoryPage, renderHubPage } from '../_lib/openMatches.js';

// SEO — /partidas-de-padel/ (hub) y /partidas-de-padel/<categoria>/ (5ta, 6ta, 7ma): partidas abiertas
// renderizadas en el servidor. Las Pages Functions no reciben _headers, asi que las cabeceras van aqui.
//
// Variable de entorno (Pages > Settings > Environment variables, por entorno):
//   OPEN_MATCHES_API_URL  URL completa de la edge function, p. ej.
//                         https://<ref>.supabase.co/functions/v1/public-open-matches
// Sin ella (o si la API falla/tarda) la pagina sale con el estado vacio, 200 y cache de unos segundos.

function baseHeaders(cache) {
  return {
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': cache,
    'Content-Security-Policy': CSP,
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  };
}

async function notFound(env, url) {
  let body = 'Página no encontrada';
  try {
    const res = await env.ASSETS.fetch(new Request(new URL('/404.html', url), { redirect: 'manual' }));
    if (res.ok) body = await res.text();
  } catch {
    /* respuesta minima */
  }
  const headers = baseHeaders('public, max-age=0, s-maxage=60');
  headers['X-Robots-Tag'] = 'noindex';
  return new Response(body, { status: 404, headers });
}

export async function onRequest({ request, env, params }) {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return new Response('Método no permitido', { status: 405, headers: { Allow: 'GET, HEAD' } });
  }
  const url = new URL(request.url);
  const parts = [].concat(params.slug ?? []).filter(Boolean);

  // Canonica con barra final.
  if (!url.pathname.endsWith('/')) {
    return new Response(null, { status: 301, headers: { Location: `${url.pathname}/${url.search}` } });
  }

  let html;
  let cache = CACHE_OK;
  if (parts.length === 0) {
    const results = await Promise.all(ACTIVE_CATEGORIES.map((c) => loadOpenMatches(env, c.n)));
    const counts = {};
    ACTIVE_CATEGORIES.forEach((c, i) => {
      if (results[i].ok) counts[c.n] = results[i].matches.length;
    });
    if (results.some((r) => !r.ok)) cache = CACHE_FAIL;
    html = renderHubPage(counts);
  } else {
    const cat = parts.length === 1 ? categoryBySlug(parts[0]) : null;
    if (!cat) return notFound(env, url);
    const result = await loadOpenMatches(env, cat.n);
    if (!result.ok) cache = CACHE_FAIL;
    html = renderCategoryPage(cat, result.matches, { ok: result.ok });
  }
  return new Response(request.method === 'HEAD' ? null : html, { status: 200, headers: baseHeaders(cache) });
}
