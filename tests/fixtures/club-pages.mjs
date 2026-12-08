// Respuestas de ejemplo de `public-club-page` (contrato: docs/club-landing.md §9.4). Las usan los tests y el servidor de
// desarrollo local. Los campos con nombre de "prohibido" (payout_, created_by, ...) estan puestos a proposito: la Function
// debe ignorarlos y los tests comprueban que no llegan al HTML.

export const CLUB_ID = '0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d';
export const NEAR_ID = '1b2c3d4e-5f6a-4b7c-8d9e-0f1a2b3c4d5e';
const photo = (n) => `${CLUB_ID}/${String(n).padStart(8, '0')}-aaaa-4bbb-8ccc-dddddddddddd.webp`;
export const MATCH_ID = '123e4567-e89b-12d3-a456-426614174000';
export const MATCH_ID_2 = '123e4567-e89b-12d3-a456-426614174001';
export const EVENT_ID = '223e4567-e89b-12d3-a456-426614174002';

// Reloj fijo de los tests: lunes 8 de diciembre de 2026, 18:42 en Caracas (22:42 UTC).
export const NOW = new Date('2026-12-08T22:42:00Z');

export const nearby = [
  { slug: 'padel-altamira', name: 'Pádel Altamira', city: 'Caracas', cover: `${NEAR_ID}/00000001-aaaa-4bbb-8ccc-dddddddddddd.webp`, courts: 3, from_hour_usd: 18, internal_id: 'no-debe-salir' },
  { slug: 'la-castellana-padel', name: 'La Castellana Pádel', city: 'Caracas', cover: null, courts: 6, from_hour_usd: 24 },
];

export const activeProfile = {
  state: 'ok',
  slug: 'ccs-padel-club',
  kind: 'active',
  indexable: true,
  club: {
    id: CLUB_ID, // prohibido
    payout_account: 'ES00-SECRETA', // prohibido
    created_by: 'user-uuid-secreto', // prohibido
    name: 'CCS Pádel Club',
    description: 'Abrimos en 2024 con canchas de cristal panorámico, dos techadas para que la lluvia no te cancele el partido.\nHay cafetín, vestuarios y estacionamiento vigilado.',
    address: 'Av. Andrés Bello, edificio Torre Norte, nivel PB',
    city: 'Caracas',
    state: 'Miranda',
    lat: 10.4969,
    lng: -66.8495,
    phone: '+584121234567',
    whatsapp: '0414-1234567',
    google_place_id: 'ChIJabcdefghijklmnop',
    photos: [1, 2, 3, 4, 5, 6, 7, 8].map(photo),
    timezone: 'America/Caracas',
    opening_hours: {
      mon: { open: '07:00', close: '23:00', closed: false },
      tue: { open: '07:00', close: '23:00', closed: false },
      wed: { open: '07:00', close: '23:00', closed: false },
      thu: { open: '07:00', close: '23:00', closed: false },
      fri: { open: '07:00', close: '00:00', closed: false },
      sat: { open: '08:00', close: '22:00', closed: false },
      sun: { open: '08:00', close: '22:00', closed: true },
    },
    updated_at: '2026-12-08T15:00:00Z',
  },
  page: { tagline: 'Cuatro canchas a cinco minutos de Altamira', amenities: ['estacionamiento', 'vestuarios', 'cafetin', 'venta_pelotas', 'iluminacion', 'inventado'], instagram: 'ccspadel', show_availability: true },
  courts: { total: 4, by_sport: [{ slug: 'padel', name: 'Pádel', count: 4 }], by_coverage: { outdoor: 2, covered: 2, indoor: 0 } },
  price: { from_hour_usd: 20, to_hour_usd: 32 },
  nearby,
};

export const activeLive = {
  generated_at: '2026-12-08T22:42:00Z',
  days: [
    { date: '2026-12-08', closed: false, price_from_hour_usd: 20, slots: [
      { start: '19:00', courts_free: 2 }, { start: '20:30', courts_free: 1 }, { start: '21:00', courts_free: 1 }, { start: '22:00', courts_free: 2 },
    ] },
    { date: '2026-12-09', closed: false, price_from_hour_usd: 20, slots: [
      { start: '07:00', courts_free: 2 }, { start: '08:30', courts_free: 1 }, { start: '09:00', courts_free: 3 }, { start: '10:30', courts_free: 2 },
      { start: '15:00', courts_free: 4 }, { start: '16:30', courts_free: 2 },
      { start: '18:00', courts_free: 1 }, { start: '18:30', courts_free: 1 }, { start: '19:00', courts_free: 2 }, { start: '19:30', courts_free: 1 }, { start: '20:00', courts_free: 1 },
      { start: '20:30', courts_free: 1 }, { start: '21:00', courts_free: 1 }, { start: '21:30', courts_free: 1 }, { start: '22:00', courts_free: 2 },
    ] },
    { date: '2026-12-10', closed: false, price_from_hour_usd: 22.5, slots: [{ start: '08:00', courts_free: 1 }] },
    { date: '2026-12-11', closed: false, price_from_hour_usd: null, slots: [] },
    { date: '2026-12-12', closed: false, price_from_hour_usd: 20, slots: [{ start: '09:00', courts_free: 2 }, { start: '10:00', courts_free: 1 }] },
    { date: '2026-12-13', closed: false, price_from_hour_usd: 20, slots: [{ start: '09:00', courts_free: 2 }] },
    { date: '2026-12-14', closed: true, price_from_hour_usd: null, slots: [] },
  ],
  matches: [
    { id: MATCH_ID, starts_at: '2026-12-08T23:00:00Z', ends_at: '2026-12-09T00:30:00Z', format: 'standard', match_type: 'friendly', court_name: 'Cancha 2', category_min: 5, category_max: 6, slots_total: 4, slots_left: 2, price_per_player_usd: null, organizer: 'Pedro Pérez', players: ['Ana'] },
    { id: MATCH_ID_2, starts_at: '2026-12-10T00:30:00Z', ends_at: '2026-12-10T02:00:00Z', format: 'standard', match_type: 'competitive', court_name: 'Cancha 1', category_min: 4, category_max: 4, slots_total: 4, slots_left: 1, price_per_player_usd: 8 },
  ],
  events: [
    { id: EVENT_ID, kind: 'class', title: 'Clínica de bandeja', description_excerpt: 'Trabajamos la bandeja desde cero.', starts_at: '2026-12-13T13:00:00Z', ends_at: '2026-12-13T14:30:00Z', price_usd: 15, price_mode: 'per_person', category_min: 5, category_max: 7, gender: 'any', spots_left: 4, registration_open: true, instructor_name: 'Andrés M.', registrations: ['secreto'] },
  ],
};

export const unclaimedProfile = {
  state: 'ok', slug: 'canchas-el-cafetal', kind: 'unclaimed', indexable: true,
  club: { name: 'Canchas El Cafetal', description: null, address: 'Calle Principal de El Cafetal', city: 'Caracas', state: 'Miranda', lat: 10.4767, lng: -66.8337, phone: null, whatsapp: null, google_place_id: null, photos: [], timezone: 'America/Caracas', opening_hours: null, updated_at: '2026-12-01T10:00:00Z' },
  page: { tagline: null, amenities: [], instagram: null, show_availability: true },
  courts: { total: 0, by_sport: [], by_coverage: { outdoor: 0, covered: 0, indoor: 0 } },
  price: null,
  nearby,
};
export const unclaimedLive = { generated_at: '2026-12-08T22:42:00Z', days: [{ date: '2026-12-08', closed: false, price_from_hour_usd: 20, slots: [{ start: '19:00', courts_free: 1 }] }], matches: [], events: [{ id: EVENT_ID, kind: 'class', title: 'No debe salir', starts_at: '2026-12-13T13:00:00Z', registration_open: true }] };

export const privateProfile = {
  state: 'ok', slug: 'valle-arriba-athletic-club', kind: 'private', indexable: true,
  club: { name: 'Valle Arriba Athletic Club', description: 'Club social con canchas para socios.', address: 'Urb. Valle Arriba', city: 'Caracas', state: 'Miranda', lat: 10.4521, lng: -66.8702, phone: '+582125551234', whatsapp: null, google_place_id: null, photos: [1, 2, 3].map(photo), timezone: 'America/Caracas', opening_hours: { mon: { open: '06:00', close: '21:00', closed: false } }, updated_at: '2026-12-02T10:00:00Z' },
  page: { tagline: null, amenities: ['estacionamiento'], instagram: null, show_availability: true },
  courts: { total: 5, by_sport: [{ slug: 'padel', name: 'Pádel', count: 5 }], by_coverage: { outdoor: 5, covered: 0, indoor: 0 } },
  price: { from_hour_usd: 40, to_hour_usd: 60 }, // no debe pintarse en privados
  nearby,
};
export const privateLive = { generated_at: '2026-12-08T22:42:00Z', days: activeLive.days, matches: activeLive.matches, events: activeLive.events };

export const goneProfile = { state: 'gone', club: { name: 'Pádel Las Mercedes', city: 'Caracas' }, nearby };
export const notFoundProfile = { state: 'not_found' };
export const redirectProfile = { state: 'redirect', slug: 'ccs-padel-club' };
