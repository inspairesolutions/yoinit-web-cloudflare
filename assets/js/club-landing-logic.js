// Logica pura (sin DOM) de la landing de club: plataforma, enlaces a la app y textos del dialogo QR.
// Se prueba con `node --test tests/`. El DOM vive en club-landing.js.
import { androidIntentUrl, cleanUtm, currentUtm, isAndroid, isIos, playStoreUrl } from './deferred-link.js';

export const ORIGIN = 'https://yoinit.app';
const WEEKDAYS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

export function platformOf(userAgent, maxTouchPoints = 0) {
  if (isAndroid(userAgent)) return 'android';
  return isIos(userAgent, maxTouchPoints) ? 'ios' : 'desktop';
}

// UTM de la visita; sin ninguno, los de la landing de club (§6.4).
export function clubUtm(slug, search, storage) {
  const utm = cleanUtm(currentUtm(search, storage));
  if (Object.keys(utm).length) return utm;
  return { utm_source: 'yoinit_web', utm_medium: 'club_landing', utm_campaign: `club-${String(slug).slice(0, 74)}` };
}

// Ficha de Play con el referrer de la visita. TODO(W3): `link=/clubes/<slug>...` cuando la app lo entienda (referrerValue).
export function clubPlayUrl(storeUrl, slug, search, storage) {
  return playStoreUrl(storeUrl, { utm: clubUtm(slug, search, storage) });
}

// Intent de Android. Con enlaces profundos apagados (Q-4 = A) abre la app sin ruta; la ruta solo se pasa si estan activos.
export function clubIntent({ path, deepLinks, playUrl }) {
  return androidIntentUrl(deepLinks && path ? path : '', playUrl);
}

// URL absoluta que codifica el QR: la de la accion mas UTM de QR.
export function qrTarget(href, slug, origin = ORIGIN) {
  const u = new URL(href, origin);
  u.searchParams.set('utm_source', 'yoinit_web');
  u.searchParams.set('utm_medium', 'qr');
  u.searchParams.set('utm_campaign', `club-${String(slug).slice(0, 74)}`);
  return u.toString();
}

export function longDay(fecha) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(fecha || '');
  if (!m) return '';
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return `${WEEKDAYS[d.getUTCDay()]} ${+m[3]} de ${MONTHS[+m[2] - 1]}`;
}

// Texto del dialogo QR segun la accion (§7.4).
export function dialogText({ cta, club, fecha, hora, title }) {
  if (cta === 'reservar_hora' && fecha && hora) return `Escanea el código para reservar el ${longDay(fecha)} a las ${hora}.`;
  if (cta === 'evento') return `Escanea el código para inscribirte en ${title || 'este evento'}.`;
  if (cta === 'crear') return `Escanea el código para armar una partida en ${club}.`;
  return `Escanea el código para reservar en ${club} desde la app.`;
}
