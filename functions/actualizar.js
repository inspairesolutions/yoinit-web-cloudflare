// /actualizar: enlace único para el botón «Actualizar YoinIt» de los correos. Redirige a la
// tienda según el dispositivo (Android a Google Play, iPhone o iPad al App Store). Si no es
// ninguno de los dos (un ordenador, un cliente raro), sirve actualizar.html, con los dos botones.
// Sin variables de entorno ni llamadas externas: nunca falla.

export const PLAY_URL = 'https://play.google.com/store/apps/details?id=com.yoinit.app';
export const APP_STORE_URL = 'https://apps.apple.com/ve/app/yoinit/id6824063226';

export function storeFor(userAgent) {
  const ua = String(userAgent || '');
  if (/android/i.test(ua)) return PLAY_URL;
  if (/iphone|ipad|ipod/i.test(ua)) return APP_STORE_URL;
  return null;
}

async function fallback(env, url) {
  // Se pide /actualizar.html sin seguir redirecciones: Pages puede reescribirlo a la ruta limpia.
  const res = await env.ASSETS.fetch(new Request(new URL('/actualizar.html', url), { redirect: 'manual' }));
  if (res.status >= 300 && res.status < 400) {
    return env.ASSETS.fetch(new Request(new URL('/actualizar.html', url).href.replace(/\.html$/, ''), { redirect: 'manual' }));
  }
  return res;
}

export async function onRequest({ request, env }) {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return new Response('Method Not Allowed', { status: 405, headers: { Allow: 'GET, HEAD' } });
  }
  const store = storeFor(request.headers.get('user-agent'));
  if (store) {
    return new Response(null, {
      status: 302,
      headers: { Location: store, 'Cache-Control': 'no-store', Vary: 'User-Agent' },
    });
  }
  const res = await fallback(env, request.url);
  const out = new Response(res.body, res);
  out.headers.set('Cache-Control', 'no-store');
  out.headers.set('Vary', 'User-Agent');
  return out;
}
