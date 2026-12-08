import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { applyPreview, PRIVATE_CLUB_TEXT, escapeHtml, ogDescription, skillToCategory, ogTitle, parseSummary } from '../functions/_lib/matchPreview.js';

// APP-SHARE-003: etiquetas OG y bloque de resumen. node --test tests/
const landing = readFileSync(new URL('../partidas.html', import.meta.url), 'utf8');
const raw = {
  sport: 'Pádel', sport_slug: 'padel',
  starts_at: '2026-10-08T23:00:00.000Z', // jue 19:00 en Venezuela (UTC-4)
  venue_name: 'Club Altamira', zone: 'Caracas',
  level_min: 3, level_max: 5.9999, match_type: 'competitive',
  total_slots: 4, free_slots: 1, status: 'open',
};
const ctx = { pageUrl: 'https://yoinit.app/partidas/abc', origin: 'https://yoinit.app' };

test('titulo y descripcion siguen el formato del brief', () => {
  const s = parseSummary(raw);
  assert.equal(ogTitle(s), 'Falta 1 · jue 19:00');
  assert.equal(ogDescription(s), 'Pádel · Categorías 3 a 5 · Club Altamira');
});

test('plurales, completa y terminada', () => {
  assert.equal(ogTitle(parseSummary({ ...raw, free_slots: 3 })), 'Faltan 3 · jue 19:00');
  assert.equal(ogTitle(parseSummary({ ...raw, free_slots: 0, status: 'full' })), 'Partida completa · jue 19:00');
  assert.equal(ogTitle(parseSummary({ ...raw, status: 'completed' })), 'Partida terminada · jue 19:00');
});

test('hora de Venezuela (UTC-4) en 24 h, incluido el cambio de dia', () => {
  assert.equal(ogTitle(parseSummary({ ...raw, starts_at: '2026-10-09T02:30:00Z' })), 'Falta 1 · jue 22:30');
  assert.equal(ogTitle(parseSummary({ ...raw, starts_at: '2026-10-09T03:59:00Z' })), 'Falta 1 · jue 23:59');
  assert.equal(ogTitle(parseSummary({ ...raw, starts_at: '2026-10-09T04:00:00Z' })), 'Falta 1 · vie 00:00');
});

test('categoria: conversion de habilidad (8 - h, ceil con 4 decimales)', () => {
  assert.equal(skillToCategory(4.8), 4);
  assert.equal(skillToCategory(5), 3);
  assert.equal(skillToCategory(3.5), 5);
  assert.equal(skillToCategory(1), 7);
  assert.equal(skillToCategory(7), 1);
  assert.equal(skillToCategory(5.9999), 3);
  assert.equal(skillToCategory(6), 2);
  assert.equal(skillToCategory(0.5), 7); // se acota
  assert.equal(skillToCategory(9), 1);
});

test('categoria: rango, mismo valor, solo min, solo max, nulls, 5.9999 y 6.0', () => {
  const d = (min, max) => ogDescription(parseSummary({ ...raw, level_min: min, level_max: max }));
  assert.equal(d(3, 5.9999), 'Pádel · Categorías 3 a 5 · Club Altamira');
  assert.equal(d(4, 4.9999), 'Pádel · Categoría 4 · Club Altamira');
  assert.equal(d(3, 3.9999), 'Pádel · Categoría 5 · Club Altamira');
  assert.equal(d(5, null), 'Pádel · Categoría 3 o mejor · Club Altamira');
  assert.equal(d(null, 3.9999), 'Pádel · Categoría 5 o peor · Club Altamira');
  assert.equal(d(null, null), 'Pádel · Club Altamira');
  assert.equal(d(1, 7), 'Pádel · Club Altamira');
  assert.equal(d(1, 5.9999), 'Pádel · Categoría 3 o peor · Club Altamira');
  assert.equal(d(3, 6), 'Pádel · Categorías 2 a 5 · Club Altamira');
  assert.equal(d(5, 3), 'Pádel · Club Altamira'); // rango imposible
});

test('applyPreview inyecta og:title, og:description, og:image, og:url y el resumen', () => {
  const html = applyPreview(landing, parseSummary(raw), ctx);
  assert.match(html, /<meta property="og:title" content="Falta 1 · jue 19:00">/);
  assert.match(html, /<meta property="og:description" content="Pádel · Categorías 3 a 5 · Club Altamira">/);
  assert.match(html, /<meta property="og:image" content="https:\/\/yoinit\.app\/assets\/images\/og-yoinit-1200x630\.png">/);
  assert.match(html, /<meta property="og:url" content="https:\/\/yoinit\.app\/partidas\/abc">/);
  assert.match(html, /<title>Falta 1 · jue 19:00 — YoinIt<\/title>/);
  assert.match(html, /class="partida-summary-when">jue 8 oct · 19:00</);
  assert.match(html, /1 plaza libre de 4/);
  assert.match(html, /Pádel · Categorías 3 a 5 · Competitivo/);
  assert.match(html, /Club Altamira · Caracas/);
  assert.equal((html.match(/property="og:title"/g) || []).length, 1, 'sin og:title duplicado (el generico se sustituye)');
  assert.ok(!html.includes('Te invitaron a una partida'), 'el og generico no debe quedar');
  assert.ok(!html.includes('<!--MATCH-SUMMARY-->'));
});

test('el nombre del sitio es texto libre del jugador: se escapa', () => {
  const evil = '"><script>alert(1)</script><b x="';
  const html = applyPreview(landing, parseSummary({ ...raw, venue_name: evil }), ctx);
  assert.ok(!html.includes('<script>alert(1)'), 'no debe colarse markup');
  assert.ok(html.includes(escapeHtml(evil)));
});

test('la landing estatica ya trae og generico y marcadores', () => {
  assert.match(landing, /<!--OG-START-->[\s\S]*og:image[\s\S]*<!--OG-END-->/);
  assert.ok(landing.includes('<!--MATCH-SUMMARY-->'));
});

test('parseSummary descarta formas invalidas', () => {
  assert.equal(parseSummary(null), null);
  assert.equal(parseSummary({}), null);
  assert.equal(parseSummary({ ...raw, starts_at: 'nunca' }), null);
  assert.equal(parseSummary({ ...raw, status: 'cancelled' }), null);
  assert.equal(parseSummary({ ...raw, total_slots: '4' }), null);
});

// APP-SHARE-009: americanas
const am = { ...raw, format: 'americana', total_slots: 12, free_slots: 3 };

test('americana: titulo con jugadores en lugar de "Falta N"; descripcion igual', () => {
  const s = parseSummary(am);
  assert.equal(s.format, 'americana');
  assert.equal(ogTitle(s), 'Americana · 12 jugadores · jue 19:00');
  assert.equal(ogDescription(s), 'Pádel · Categorías 3 a 5 · Club Altamira');
  assert.equal(ogTitle(parseSummary({ ...am, free_slots: 0, status: 'full' })), 'Americana completa · jue 19:00');
  assert.equal(ogTitle(parseSummary({ ...am, status: 'completed' })), 'Americana terminada · jue 19:00');
});

test('americana: etiquetas OG y bloque de resumen', () => {
  const html = applyPreview(landing, parseSummary(am), ctx);
  assert.match(html, /<meta property="og:title" content="Americana · 12 jugadores · jue 19:00">/);
  assert.match(html, /Americana · Pádel · Categorías 3 a 5 · Competitivo/);
  assert.match(html, /12 jugadores · 3 cupos libres/);
  assert.doesNotMatch(html, /Faltan?\s/);
  assert.doesNotMatch(ogTitle(parseSummary(am)), /!/);
});

test('sin format (funcion sin desplegar) o format desconocido: partida normal', () => {
  for (const f of [undefined, null, 'standard', 'otra']) {
    const s = parseSummary({ ...raw, format: f });
    assert.equal(s.format, 'standard');
    assert.equal(ogTitle(s), 'Falta 1 · jue 19:00');
  }
  assert.match(applyPreview(landing, parseSummary(raw), ctx), /1 plaza libre de 4/);
});

// Ola 5: partidas sembradas
const seeded = { ...raw, is_seeded: true, price_per_player_usd: 8, first_free_alive: true, free_slots: 2 };

test('sembrada: titulo con precio, descripcion con "Organiza YoinIt", sin signos de admiracion', () => {
  const s = parseSummary(seeded);
  assert.equal(s.seeded, true);
  assert.equal(ogTitle(s), 'Faltan 2 · $8 · jue 19:00');
  assert.equal(ogDescription(s), 'Pádel · Categorías 3 a 5 · Club Altamira · Organiza YoinIt');
  assert.equal(ogTitle(parseSummary({ ...seeded, price_per_player_usd: 12.5 })), 'Faltan 2 · $12,50 · jue 19:00');
  assert.equal(ogTitle(parseSummary({ ...seeded, free_slots: 0, status: 'full' })), 'Partida completa · jue 19:00');
  assert.doesNotMatch(ogTitle(s) + ogDescription(s), /!/);
});

test('sembrada: bloque con organizador, precio, plazas, campana y aviso de version', () => {
  const html = applyPreview(landing, parseSummary(seeded), ctx);
  assert.match(html, /Organiza YoinIt · \$8 por plaza/);
  assert.match(html, /2 plazas libres de 4/);
  assert.match(html, /El primero que se una juega gratis/);
  assert.match(html, /Necesitas la última versión de la app para unirte\./);
  assert.match(html, /<meta property="og:title" content="Faltan 2 · \$8 · jue 19:00">/);
  assert.match(html, /<meta name="twitter:title" content="Faltan 2 · \$8 · jue 19:00">/);
});

test('sembrada: sin campana viva (o llena) no hay guino; precio 0 no pinta "$0 por plaza"', () => {
  assert.doesNotMatch(applyPreview(landing, parseSummary({ ...seeded, first_free_alive: false }), ctx), /juega gratis/);
  assert.doesNotMatch(applyPreview(landing, parseSummary({ ...seeded, free_slots: 0, status: 'full' }), ctx), /juega gratis/);
  const free = applyPreview(landing, parseSummary({ ...seeded, price_per_player_usd: 0 }), ctx);
  assert.doesNotMatch(free, /por plaza/);
  assert.equal(parseSummary({ ...seeded, price_per_player_usd: 'x' }).pricePerPlayer, null);
});

test('partida normal o resumen viejo: sin nada de sembradas', () => {
  for (const r of [raw, { ...raw, is_seeded: false }, { ...raw, is_seeded: 'true', price_per_player_usd: 8 }]) {
    const s = parseSummary(r);
    assert.equal(s.seeded, undefined);
    assert.equal(ogTitle(s), 'Falta 1 · jue 19:00');
    assert.equal(ogDescription(s), 'Pádel · Categorías 3 a 5 · Club Altamira');
    const html = applyPreview(landing, s, ctx);
    assert.doesNotMatch(html, /Organiza YoinIt|última versión|juega gratis/);
  }
});

test('partida de un club privado: aviso sin datos, sin OG con datos y noindex', () => {
  const s = parseSummary({ private_club: true });
  assert.deepEqual(s, { privateClub: true });
  const out = applyPreview(landing, s, ctx);
  assert.ok(out.includes('Esta partida es de un club privado'));
  assert.ok(out.includes(PRIVATE_CLUB_TEXT));
  assert.ok(out.includes('data-action="open-app"'));
  assert.ok(out.includes('<meta name="robots" content="noindex, nofollow">'));
  assert.equal(out.includes('Te estamos llevando a tu partida'), false);
  assert.equal(out.includes('<div class="partida-summary">'), false);
  assert.equal(out.includes('<!--MATCH-SUMMARY-->'), false);
  assert.match(out, /og:title" content="Esta partida es de un club privado"/);
  // el cuerpo sin la clave ni campos sigue siendo "no disponible" (landing generica)
  assert.equal(parseSummary({}), null);
});
