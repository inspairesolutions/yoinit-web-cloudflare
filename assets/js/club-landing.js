// Mejora progresiva de la landing de club. Sin JS la pagina es completa. Especificacion: docs/club-landing.md §5.8, §6.2.
import { copyToClipboard } from './deferred-link.js';
import { siteConfig } from './config.js';
import { clubIntent, clubPlayUrl, dialogText, platformOf, qrTarget } from './club-landing-logic.js';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const body = document.body;
const slug = body.dataset.slug || '';
const deep = body.dataset.deepLinks === '1';
const platform = platformOf(navigator.userAgent, navigator.maxTouchPoints);
const playUrl = clubPlayUrl(siteConfig.downloads.android, slug, location.search);

// Pestañas de dias: los enlaces ancla pasan a ser tabs y solo se ve el panel activo.
const tabs = $$('.cl-chip');
if (tabs.length) {
  const bar = tabs[0].parentElement;
  bar.setAttribute('role', 'tablist');
  const pick = (t, focus) => {
    tabs.forEach((x) => {
      const on = x === t;
      x.classList.toggle('is-active', on);
      x.setAttribute('aria-selected', String(on));
      x.tabIndex = on ? 0 : -1;
      $(x.getAttribute('href')).classList.toggle('is-active', on);
    });
    if (focus) t.focus();
    t.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  };
  tabs.forEach((t) => {
    t.setAttribute('role', 'tab');
    t.setAttribute('aria-controls', t.getAttribute('href').slice(1));
    $(t.getAttribute('href')).setAttribute('role', 'tabpanel');
    t.addEventListener('click', (e) => { e.preventDefault(); pick(t); });
    t.addEventListener('keydown', (e) => {
      const i = tabs.indexOf(t) + (e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0);
      if (i !== tabs.indexOf(t) && tabs[i]) { e.preventDefault(); pick(tabs[i], true); }
    });
  });
  pick(tabs.find((t) => t.classList.contains('is-active')) || tabs[0]);
}

// Barra fija: aparece cuando el CTA de portada sale de la vista.
const sticky = $('[data-sticky]');
const heroCta = $('[data-hero-cta]');
if (sticky && heroCta && 'IntersectionObserver' in window) {
  new IntersectionObserver(([en]) => sticky.classList.toggle('is-on', !en.isIntersecting), { threshold: 0 }).observe(heroCta);
} else if (sticky) sticky.classList.add('is-on');

// Dialogos <dialog>: foco atrapado por el navegador, Esc cierra, el foco vuelve al boton.
function dialog(cls, html) {
  const d = document.createElement('dialog');
  d.className = cls;
  d.innerHTML = html;
  document.body.appendChild(d);
  const from = document.activeElement;
  d.addEventListener('close', () => { d.remove(); if (from && from.focus) from.focus(); });
  d.addEventListener('click', (e) => { if (e.target === d || e.target.closest('[data-close]')) d.close(); });
  d.showModal();
  return d;
}

async function openQr(a) {
  const { qrSvg } = await import('./club-qr.js');
  const href = qrTarget(a.getAttribute('href'), slug);
  const text = dialogText({ cta: a.dataset.clubCta, club: $('h1').textContent, fecha: a.dataset.fecha, hora: a.dataset.hora, title: a.getAttribute('aria-label') });
  dialog('cl-dlg', `<h2 class="cl-h2">Sigue en tu teléfono</h2><p class="cl-txt"></p><span class="cl-qr" role="img" aria-label="Código QR">${qrSvg(href)}</span><p class="cl-mc__m">¿No tienes la app?</p><div class="cl-dlg__stores"><a class="cl-btn cl-btn--s" data-store="ios" href="${siteConfig.downloads.ios}" rel="noopener">iPhone</a><a class="cl-btn cl-btn--s" data-store="android" href="${siteConfig.downloads.android}" rel="noopener">Android</a></div><button class="cl-btn cl-btn--g" type="button" data-close>Cerrar</button>`).querySelector('p').textContent = text;
}

// Botones hacia la app: Android intent con caida a Play, escritorio QR, iPhone sigue el enlace (pagina intermedia).
document.addEventListener('click', (e) => {
  const a = e.target.closest && e.target.closest('a[data-app-link]');
  if (!a || e.defaultPrevented || e.metaKey || e.ctrlKey) return;
  if (platform === 'android') {
    e.preventDefault();
    location.href = clubIntent({ path: a.dataset.appPath, deepLinks: deep, playUrl });
  } else if (platform === 'desktop') {
    e.preventDefault();
    openQr(a);
  } else if (!/\/(reservar|crear)\//.test(a.getAttribute('href'))) {
    // iPhone y evento (no tiene pagina intermedia): se lleva a las tiendas de la propia pagina.
    e.preventDefault();
    location.hash = 'app';
  }
});

// Copiar direccion.
const copyBtn = $('[data-copy-address]');
if (copyBtn) {
  copyBtn.hidden = false;
  copyBtn.addEventListener('click', () => {
    if (!copyToClipboard($('[data-address]').textContent)) return;
    const n = $('[data-copied]');
    n.hidden = false;
    setTimeout(() => { n.hidden = true; }, 2500);
  });
}

// Visor de fotos.
const shots = [...new Set($$('a[data-gallery]').map((a) => a.getAttribute('href')))];
document.addEventListener('click', (e) => {
  const a = e.target.closest && e.target.closest('a[data-gallery]');
  if (!a || e.metaKey || e.ctrlKey) return;
  e.preventDefault();
  let i = Math.max(0, shots.indexOf(a.getAttribute('href')));
  const d = dialog('cl-lb', `<img class="cl-lb__img" alt=""><div class="cl-lb__bar"><button class="cl-btn cl-btn--t" type="button" data-prev aria-label="Anterior">‹</button><span class="cl-micro" aria-live="polite"></span><button class="cl-btn cl-btn--t" type="button" data-next aria-label="Siguiente">›</button><button class="cl-btn cl-btn--t" type="button" data-close aria-label="Cerrar">×</button></div>`);
  const show = () => {
    i = (i + shots.length) % shots.length;
    d.querySelector('img').src = shots[i];
    d.querySelector('img').alt = `${$('h1').textContent}, foto ${i + 1} de ${shots.length}`;
    d.querySelector('span').textContent = `Foto ${i + 1} de ${shots.length}`;
  };
  d.querySelector('[data-prev]').onclick = () => { i--; show(); };
  d.querySelector('[data-next]').onclick = () => { i++; show(); };
  d.addEventListener('keydown', (k) => { if (k.key === 'ArrowLeft') { i--; show(); } if (k.key === 'ArrowRight') { i++; show(); } });
  show();
});

// Pagina intermedia: iPhone prueba el esquema y a los 1,8 s enseña las tiendas; Android abre el intent.
if (body.dataset.page === 'inter') {
  const fb = $('[data-fallback]');
  const note = $('[data-ios-note]');
  if (note && platform !== 'ios') note.hidden = true;
  if (platform === 'android') location.href = clubIntent({ path: body.dataset.appPath, deepLinks: deep, playUrl });
  else if (platform === 'ios') setTimeout(() => { location.href = body.dataset.scheme; }, 50);
  setTimeout(() => fb.classList.add('is-on'), 1800);
  $$('[data-store="ios"]', fb).forEach((s) => s.addEventListener('click', () => copyToClipboard(location.href)));
}
