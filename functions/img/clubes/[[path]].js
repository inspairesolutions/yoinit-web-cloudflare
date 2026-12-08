// Proxy de fotos de club: /img/clubes/<club_id>/<archivo>?w=480|800|1200|1600
// Mantiene la CSP en `img-src 'self'` y permite redimensionar. Especificacion: docs/club-landing.md §3.6.
//
// Variables de entorno (por entorno de Pages):
//   CLUB_STORAGE_URL     base de Supabase, p. ej. https://<ref>.supabase.co (sin barra final). Sin ella, 503.
//   CLUB_IMG_TRANSFORM   '1' si el plan de Supabase tiene transformaciones de imagen: pide el ancho a /render/image.
//                        Otro valor = se sirve el archivo original para todas las anchuras.

export const WIDTHS = [480, 800, 1200, 1600];
export const PATH_RE = /^[0-9a-fA-F-]{36}\/[A-Za-z0-9._-]{1,80}$/;
export const MAX_BYTES = 8 * 1024 * 1024;
// Solo raster: un SVG servido desde nuestro origen seria un vector de XSS.
const OK_TYPES = /^image\/(jpeg|png|webp|avif|gif)$/;

export function upstreamUrl(env, path, width) {
  const base = String(env.CLUB_STORAGE_URL || '').replace(/\/+$/, '');
  if (!/^https:\/\/[a-z0-9.-]+$/i.test(base) && !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(base)) return null;
  if (env.CLUB_IMG_TRANSFORM === '1') return `${base}/storage/v1/render/image/public/club-photos/${path}?width=${width}&quality=75&resize=contain`;
  return `${base}/storage/v1/object/public/club-photos/${path}`;
}

// Supabase Storage responde un objeto inexistente con HTTP 400 y cuerpo {"statusCode":"404","error":"not_found"} (verificado en local).
async function storageSaysNotFound(res) {
  try {
    const body = await res.clone().json();
    return String(body?.statusCode) === '404';
  } catch {
    return false;
  }
}

const bad = (status, text) => new Response(text, { status, headers: { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex', 'X-Content-Type-Options': 'nosniff' } });

export async function onRequest({ request, env, params, waitUntil }) {
  if (request.method !== 'GET' && request.method !== 'HEAD') return new Response('Método no permitido', { status: 405, headers: { Allow: 'GET, HEAD' } });
  const url = new URL(request.url);
  const path = [].concat(params.path ?? []).join('/');
  const w = Number(url.searchParams.get('w'));
  if (!PATH_RE.test(path) || !WIDTHS.includes(w)) return bad(404, 'No encontrado');
  const upstream = upstreamUrl(env || {}, path, w);
  if (!upstream) return bad(503, 'No disponible');

  const cache = typeof caches !== 'undefined' && caches.default ? caches.default : null;
  const key = new Request(`${url.origin}${url.pathname}?w=${w}`);
  if (cache) {
    try {
      const hit = await cache.match(key);
      if (hit) return hit;
    } catch {
      /* sin cache */
    }
  }
  let res;
  try {
    res = await fetch(upstream, { headers: { accept: 'image/*' } });
  } catch {
    return bad(502, 'No disponible');
  }
  const type = (res.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
  const len = Number(res.headers.get('content-length') || 0);
  if (res.status === 404 || (res.status === 400 && (await storageSaysNotFound(res)))) return bad(404, 'No encontrado');
  if (res.status !== 200 || !OK_TYPES.test(type) || len > MAX_BYTES) return bad(502, 'No disponible');
  const body = await res.arrayBuffer();
  if (body.byteLength > MAX_BYTES) return bad(502, 'No disponible');
  const out = new Response(request.method === 'HEAD' ? null : body, {
    status: 200,
    headers: {
      'Content-Type': type,
      'Cache-Control': 'public, max-age=2592000, immutable',
      'X-Content-Type-Options': 'nosniff',
      'X-Robots-Tag': 'noindex',
    },
  });
  if (cache && request.method === 'GET') {
    const put = cache.put(key, out.clone());
    if (typeof waitUntil === 'function') waitUntil(put.catch(() => {}));
  }
  return out;
}
