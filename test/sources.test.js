import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SOURCES, parseTenderUrl, demoTenderFor, fetchTender, detectSource } from '../lib/sources.js';
import { ruleBasedAnalysis } from '../lib/analysis.js';

test('Quellen-Registry enthält SIMAP, SubReport, TED und Vergabeplattform Bund', () => {
  assert.deepEqual(SOURCES.map(s => s.id), ['simap', 'subreport', 'ted', 'vmp']);
  assert.equal(detectSource('www.subreport.de').id, 'subreport');
  assert.equal(detectSource('ted.europa.eu').id, 'ted');
  assert.equal(detectSource('vmp-bund.de').id, 'vmp');
  assert.equal(detectSource('example.com'), null);
});

test('parseTenderUrl: DE- und CH-Quellen, Host- und ID-Prüfung', () => {
  assert.equal(parseTenderUrl('https://www.subreport.de/ausschreibung/DEMO-DE-1042').id, 'DEMO-DE-1042');
  assert.equal(parseTenderUrl('https://www.subreport.de/ausschreibung/DEMO-DE-1042').source, 'subreport');
  assert.equal(parseTenderUrl('https://ted.europa.eu/notice/DEMO-TED-2027-001').source, 'ted');
  assert.equal(parseTenderUrl('https://vmp-bund.de/ausschreibung/DEMO-VMP-7781').source, 'vmp');
  assert.equal(parseTenderUrl('https://www.simap.ch/show?entity=47836').source, 'simap');
  assert.equal(parseTenderUrl('https://www.subreport.de/ausschreibung/DEMO-DE-1042', 'simap').ok, false);
  assert.equal(parseTenderUrl('https://example.com/x').ok, false);
  assert.equal(parseTenderUrl('https://www.subreport.de/').ok, false);
  assert.equal(parseTenderUrl('kaputt').ok, false);
});

test('Demo-Tender je Quelle: gekennzeichnet, quellenspezifisch', () => {
  const de = demoTenderFor('subreport', 'DEMO-DE-1042');
  assert.equal(de.source, 'demo'); assert.equal(de.sourceId, 'subreport'); assert.equal(de.country, 'DE');
  assert.match(de.notes, /SubReport/); assert.equal(de.deadline, '2027-03-01');
  const ted = demoTenderFor('ted', 'DEMO-TED-2027-001');
  assert.equal(ted.sourceId, 'ted'); assert.match(ted.title, /cloud migration/);
  const vmp = demoTenderFor('vmp', 'DEMO-VMP-7781');
  assert.equal(vmp.sourceId, 'vmp'); assert.equal(vmp.deadline, '2027-03-15');
  const ch = demoTenderFor('simap', '47836');
  assert.equal(ch.sourceId, 'simap'); assert.equal(ch.country, 'CH');
});

test('DE-Demo-Analyse: Regel-Analyse GO mit Referenzen, NO-GO ohne', () => {
  const de = demoTenderFor('subreport', 'DEMO-DE-1042');
  assert.equal(ruleBasedAnalysis(de, { references: [], skills: [] }).decision, 'NO-GO');
  const a = ruleBasedAnalysis(de, { references: [{ title: 'x' }], skills: ['Zertifizierung'] });
  assert.equal(a.decision, 'GO'); assert.equal(a.isDraft, true);
  assert.match(a.reasons.join(' '), /SubReport/);
});

test('fetchTender Fallback bei Fehler: Demo der gewählten Quelle + klarer Fehler', async () => {
  const r = await fetchTender('https://www.subreport.de/ausschreibung/DEMO-DE-1042', { source: 'subreport', fetchImpl: async () => { throw new Error('offline'); } });
  assert.equal(r.fallback, true); assert.equal(r.tender.source, 'demo'); assert.equal(r.tender.sourceId, 'subreport');
  assert.match(r.error, /SubReport.*Abruf nicht möglich/);
});

test('fetchTender Fallback bei PDF: Demo statt Crash', async () => {
  const r = await fetchTender('https://ted.europa.eu/notice/DEMO-TED-2027-001', { source: 'ted', fetchImpl: async () => ({ ok: true, headers: { get: () => 'application/pdf' }, text: async () => '%PDF-1.7' }) });
  assert.equal(r.fallback, true); assert.equal(r.tender.sourceId, 'ted');
  assert.match(r.error, /PDF/);
});

test('fetchTender SIMAP_DEMO=1 gibt Demo der Quelle zurück', async () => {
  process.env.SIMAP_DEMO = '1';
  try {
    const r = await fetchTender('https://www.subreport.de/ausschreibung/DEMO-DE-1042', { source: 'subreport' });
    assert.equal(r.demo, true); assert.equal(r.tender.id, 'DEMO-DE-1042'); assert.equal(r.tender.sourceId, 'subreport');
  } finally { delete process.env.SIMAP_DEMO; }
});

test('fetchTender mit HTML: Titel und Daten extrahiert', async () => {
  const r = await fetchTender('https://www.subreport.de/ausschreibung/DEMO-DE-1042', { source: 'subreport', fetchImpl: async () => ({ ok: true, headers: { get: () => 'text/html' }, text: async () => '<h1>Straßenbeleuchtung</h1><p>Frist 01.03.2027</p>' }) });
  assert.equal(r.ok, true); assert.equal(r.demo, false);
  assert.equal(r.tender.title, 'Straßenbeleuchtung'); assert.deepEqual(r.tender.datesFound, ['01.03.2027']);
});
