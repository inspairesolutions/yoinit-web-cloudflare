// Logica pura de Google Analytics 4 (sin DOM), testeable con node --test.
// El consentimiento (CONSENT_KEY, shouldLoadPixel...) se comparte con meta-pixel-logic.js.
import { ga4Config } from './config.js';

// Consent Mode v2: todo denegado por defecto; al aceptar pasan a granted medicion y publicidad.
export const CONSENT_DEFAULT = { analytics_storage: 'denied', ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied' };
export const CONSENT_GRANTED = { analytics_storage: 'granted', ad_storage: 'granted', ad_user_data: 'granted', ad_personalization: 'granted' };
export const CONSENT_DENIED = CONSENT_DEFAULT;

// ID de medicion segun el hostname; null si esta apagado o el host no es de produccion.
export function ga4IdForHost(hostname, cfg = ga4Config) {
  if (!cfg || !cfg.enabled || !cfg.measurementId) return null;
  const host = String(hostname || '').toLowerCase();
  return Array.isArray(cfg.hosts) && cfg.hosts.includes(host) ? String(cfg.measurementId) : null;
}

// Parametros del evento join_match_click al pulsar «Unirme» en una tarjeta de partida. Sin categoria: 'all'.
export function joinMatchClickParams(category) {
  const c = typeof category === 'string' ? category.trim() : '';
  return { category: c || 'all' };
}

// Parametros del evento store_click al pulsar un boton de tienda.
export function storeClickParams(store) {
  if (store !== 'ios' && store !== 'android') return null;
  return { platform: store };
}

// Landing de club (docs/club-landing.md §6.4): evento club_cta_click con el slug y el CTA. Lista cerrada de CTA.
export const CLUB_CTAS = ['reservar', 'reservar_hora', 'unirme', 'evento', 'crear', 'pedir_acceso', 'como_llegar', 'whatsapp', 'llamar', 'instagram', 'qr_abrir'];
export function clubCtaParams(cta, slug) {
  if (!CLUB_CTAS.includes(cta)) return null;
  const s = typeof slug === 'string' && /^[a-z0-9-]{1,60}$/.test(slug) ? slug : '';
  return { club_slug: s, cta };
}
