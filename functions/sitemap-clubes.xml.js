import { loadDirectory } from './_lib/clubData.js';
import { CACHE_SITEMAP, renderSitemap } from './_lib/clubPage.js';

// /sitemap-clubes.xml (docs/club-landing.md §5.6): /clubes/ y un <url> por club indexable, con imagenes.
// Variables de entorno: las de la landing (CLUB_PAGE_API_URL, CLUB_PAGE_API_KEY). Si la API falla: 503 sin cache
// (un sitemap vacio le diria a Google que los clubes ya no existen).
export async function onRequest({ request, env }) {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return new Response('Método no permitido', { status: 405, headers: { Allow: 'GET, HEAD' } });
  }
  const cache = typeof caches !== 'undefined' && caches.default ? caches.default : null;
  const dir = await loadDirectory(env, { cache });
  if (!dir.ok) return new Response('No disponible', { status: 503, headers: { 'Cache-Control': 'no-store', 'Retry-After': '30', 'X-Robots-Tag': 'noindex' } });
  return new Response(request.method === 'HEAD' ? null : renderSitemap(dir.directory), {
    status: 200,
    headers: { 'Content-Type': 'application/xml; charset=utf-8', 'Cache-Control': CACHE_SITEMAP, 'X-Content-Type-Options': 'nosniff' },
  });
}
