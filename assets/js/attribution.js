// Atribucion de adquisicion: captura los UTM de la primera pagina de la sesion y los pone en
// el referrer de todo enlace a Google Play de la pagina (home, landings SSR, etc.). Las paginas
// con script propio de tienda (partidas, grupos, r, crear) usan currentUtm() directamente.
import { currentUtm, withUtm } from './deferred-link.js';

try {
  const utm = currentUtm(window.location.search);
  document.querySelectorAll('a[href^="https://play.google.com/store/apps/details"]').forEach((a) => {
    a.href = withUtm(a.href, utm);
  });
} catch {
  /* la atribucion nunca rompe la pagina */
}
