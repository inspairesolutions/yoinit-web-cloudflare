// Complete these values when the public destinations are ready.
// Empty values keep the corresponding action visibly unavailable.
export const siteConfig = {
  downloads: { ios: 'https://apps.apple.com/ve/app/yoinit/id6824063226', android: 'https://play.google.com/store/apps/details?id=com.yoinit.app' },
  contact: { email: 'hello@yoinit.app', whatsapp: '' }, // WhatsApp: international digits, no + or spaces.
  legal: { terms: '', privacy: '', cookies: '' },
  // Paths are relative to index.html. Use real app captures for UI slots.
  images: {
    '01': 'assets/images/01-hero-app-draft.webp', '02': 'assets/images/02-explorar-v2.webp', '03': 'assets/images/03-crear-partido.webp', '04': 'assets/images/04-invitar.webp', '05': 'assets/images/05-perfil.webp', '06': 'assets/images/06-pago-individual.webp',
    '07': 'assets/images/07-jugadora.webp', '08': 'assets/images/08-comunidad-v2.webp', '09': 'assets/images/09-panel-club.webp', '10': 'assets/images/10-cobros.webp', '11': 'assets/images/11-panel-movil.webp',
  },
};

// CRED-004: compra de pelotas por web (/pelotas/). Los pone Freddy; vacios o enabled:false
// dejan la pagina en "Proximamente" sin pintar el checkout. La anon key es publica por diseno.
export const pelotasConfig = {
  supabaseUrl: '', // https://<ref>.supabase.co (produccion)
  anonKey: '',
  enabled: false,
};

// APP-SEC-002: site keys publicas de Cloudflare Turnstile, por hostname. Host que no
// esta en la tabla = sin captcha (la pagina sigue funcionando sin widget).
export const turnstileConfig = {
  prod: '0x4AAAAAAFoOB9AoraeQQoPG',
  dev: '0x4AAAAAAFoN5z-Z2V-FxJfj',
  // TEMPORAL (QA general de develop): clave de PRUEBA de Cloudflare, siempre pasa. Solo dev.yoinit.app.
  // Exige la secret de prueba 1x0000000000000000000000000000000AA en Supabase Auth de dev. Revertir a 'dev' al terminar.
  test: '1x00000000000000000000AA',
  hosts: {
    'yoinit.app': 'prod',
    'www.yoinit.app': 'prod',
    'panel.yoinit.app': 'prod',
    'localhost': 'dev',
    '127.0.0.1': 'dev',
    'yoinit-web-cloudflare-pages-dev.pages.dev': 'dev',
    'dev.yoinit.app': 'test',
    'yoinit-backend-dev.vercel.app': 'dev',
  },
};

// Pixel de Meta (dataset web de Events Manager). Solo se carga en produccion, tras aceptar
// las cookies de medicion (assets/js/consent.js). enabled:false lo apaga sin tocar el HTML.
export const metaPixelConfig = {
  pixelId: '2119366832274596',
  enabled: true,
  hosts: ['yoinit.app', 'www.yoinit.app'],
};

// Google Analytics 4 (flujo web "Yoinit Web" de la propiedad yoinit-e36ce, la misma de las apps).
// Mismas reglas que el Pixel: solo produccion y solo tras aceptar las cookies de medicion.
export const ga4Config = {
  measurementId: 'G-L26QPPWL11',
  enabled: true,
  hosts: ['yoinit.app', 'www.yoinit.app'],
};
