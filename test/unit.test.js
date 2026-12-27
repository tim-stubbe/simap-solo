import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseSimapUrl, extractTitle, extractDates, demoTender, fetchTender } from '../lib/simap.js';
import { ruleBasedAnalysis, analyze, FREE_LIMIT, PRICES } from '../lib/analysis.js';
import { buildOfferDraft } from '../lib/offer.js';

test('parseSimapUrl akzeptiert simap.ch mit ID', () => {
  assert.equal(parseSimapUrl('https://www.simap.ch/show?entity=47836').ok, true);
  assert.equal(parseSimapUrl('https://www.simap.ch/show?entity=47836').id, '47836');
});
test('parseSimapUrl lehnt fremde Domains und fehlende ID ab', () => {
  assert.equal(parseSimapUrl('https://example.com/x').ok, false);
  assert.equal(parseSimapUrl('https://www.simap.ch/').ok, false);
  assert.equal(parseSimapUrl('kaputt').ok, false);
});
test('extractTitle und extractDates', () => {
  assert.equal(extractTitle('<h1>Strassenbeleuchtung</h1>'), 'Strassenbeleuchtung');
  assert.deepEqual(extractDates('Frist 15.02.2027, Frage 08.02.2027'), ['15.02.2027', '08.02.2027']);
});
test('Demo-Tender ist gekennzeichnet', () => {
  const t = demoTender('1');
  assert.equal(t.source, 'demo');
  assert.ok(t.notes.includes('Demo'));
});
test('fetchTender Fallback bei Fehler: Demo + klarer Fehler', async () => {
  const r = await fetchTender('https://www.simap.ch/show?entity=99', { fetchImpl: async () => { throw new Error('offline'); } });
  assert.equal(r.fallback, true); assert.equal(r.tender.source, 'demo'); assert.match(r.error, /Abruf/);
});
test('fetchTender SIMAP_DEMO=1 gibt Demo zurück', async () => {
  process.env.SIMAP_DEMO = '1';
  const r = await fetchTender('https://www.simap.ch/show?entity=42');
  assert.equal(r.demo, true); assert.equal(r.tender.id, '42');
  delete process.env.SIMAP_DEMO;
});
test('Regel-Analyse: ohne Referenzen NO-GO, mit Referenzen GO', () => {
  const t = demoTender('1');
  assert.equal(ruleBasedAnalysis(t, { references: [] }).decision, 'NO-GO');
  assert.equal(ruleBasedAnalysis(t, { references: [{ title: 'x' }], skills: ['Zertifizierung'] }).decision, 'GO');
  assert.equal(ruleBasedAnalysis(t, {}).isDraft, true);
});
test('analyze ohne LLM-Key fällt auf Regel zurück', async () => {
  delete process.env.LLM_BASE_URL; delete process.env.LLM_API_KEY;
  const a = await analyze(demoTender('1'), {});
  assert.equal(a.source, 'rule'); assert.equal(a.isDraft, true);
});
test('Offerte-Entwurf enthält Referenzen und Entwurf-Kennzeichnung', () => {
  const d = buildOfferDraft({ tender: demoTender('1'), references: [{ title: 'Ref A', client: 'Gemeinde X', year: '2024', description: 'Beleuchtung' }] });
  assert.match(d, /OFFERTENENTWURF/); assert.match(d, /Ref A/); assert.match(d, /Demo-Ausschreibung/);
});
test('Freemium-Konstanten', () => {
  assert.equal(FREE_LIMIT, 3); assert.equal(PRICES.solo, 'CHF 9'); assert.equal(PRICES.soloPro, 'CHF 19');
});
