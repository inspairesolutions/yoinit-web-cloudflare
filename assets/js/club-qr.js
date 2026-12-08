// Codificador QR de la landing de club: envuelve assets/js/vendor/qrcode.js (qrcode-generator 2.0.4, MIT).
// Lo importan la Function (pagina intermedia y aside, en servidor) y club-landing.js (dialogo, solo bajo demanda).
// Devuelve un <svg> con viewBox en modulos y un solo <path>; los colores salen de variables --yo-qr-* (club.css).
import qrcode from './vendor/qrcode.js';

export function qrSvg(text) {
  const qr = qrcode(0, 'M');
  qr.addData(String(text));
  qr.make();
  const n = qr.getModuleCount();
  let d = '';
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (qr.isDark(r, c)) d += `M${c} ${r}h1v1h-1z`;
    }
  }
  return `<svg viewBox="0 0 ${n} ${n}" shape-rendering="crispEdges" aria-hidden="true" focusable="false"><path class="cl-qr__fg" d="${d}"/></svg>`;
}
