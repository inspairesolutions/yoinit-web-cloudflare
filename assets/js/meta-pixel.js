// Carga el Pixel de Meta. Solo se importa/ejecuta tras consentimiento (consent.js).
import { storeLeadParams, joinMatchParams, clubScheduleParams } from './meta-pixel-logic.js';

export const FBEVENTS_SRC = 'https://connect.facebook.net/en_US/fbevents.js';

let active = false;
const boundDocs = new WeakSet();

function newEventId(win) {
  const c = win.crypto || (typeof crypto !== 'undefined' ? crypto : null);
  if (c && typeof c.randomUUID === 'function') return c.randomUUID();
  return Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 12);
}

export function loadMetaPixel(pixelId, win = window, doc = document) {
  if (!pixelId || win.fbq) { active = Boolean(win.fbq); return; }
  const fbq = function () { fbq.callMethod ? fbq.callMethod.apply(fbq, arguments) : fbq.queue.push(arguments); };
  win.fbq = fbq;
  if (!win._fbq) win._fbq = fbq;
  fbq.push = fbq; fbq.loaded = true; fbq.version = '2.0'; fbq.queue = [];
  const s = doc.createElement('script');
  s.async = true;
  s.src = FBEVENTS_SRC;
  doc.head.appendChild(s);
  // Solo se llega aqui con consentimiento (medicion y publicidad) ya dado.
  win.fbq('consent', 'grant');
  win.fbq('init', pixelId);
  win.fbq('track', 'PageView');
  active = true;
  if (!boundDocs.has(doc)) {
    boundDocs.add(doc);
    doc.addEventListener('click', (e) => {
      if (!active) return;
      const a = e.target && e.target.closest ? e.target.closest('a[data-store]') : null;
      if (a && a.getAttribute('aria-disabled') !== 'true' && a.getAttribute('href')) {
        const sp = storeLeadParams(a.dataset.store);
        if (sp) { win.fbq('track', 'Lead', sp, { eventID: newEventId(win) }); return; }
      }
      const c = e.target && e.target.closest ? e.target.closest('a[data-club-cta]') : null;
      if (c && !c.dataset.store) {
        const cp = clubScheduleParams(c.dataset.clubCta);
        if (cp) { win.fbq('track', 'Schedule', cp, { eventID: newEventId(win) }); return; }
      }
      const j = e.target && e.target.closest ? e.target.closest('a[data-join-match]') : null;
      if (j && !j.dataset.store && j.getAttribute('aria-disabled') !== 'true' && j.getAttribute('href')) {
        win.fbq('track', 'Schedule', joinMatchParams(j.dataset.category), { eventID: newEventId(win) });
      }
    });
  }
}

// Si la persona retira el consentimiento tras haber aceptado: se deja de enviar eventos.
export function revokeMetaPixel(win = window) {
  active = false;
  if (win.fbq) win.fbq('consent', 'revoke');
}
