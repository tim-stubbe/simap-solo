// Rückwärtskompatible SIMAP-Fassade über die Quellen-Registry (lib/sources.js).
// Bestehende Aufrufer (parseSimapUrl, demoTender, fetchTender) bleiben unverändert gültig.
import { parseTenderUrl, extractTitle, extractDates, demoTenderFor, fetchTender as fetchFromSource } from './sources.js';

export { extractTitle, extractDates };

export function parseSimapUrl(raw) {
  const r = parseTenderUrl(raw, 'simap');
  if (!r.ok) return r;
  return { ok: true, id: r.id, url: r.url };
}

export function demoTender(id) { return demoTenderFor('simap', id); }

export async function fetchTender(url, opts = {}) {
  return fetchFromSource(url, { ...opts, source: 'simap' });
}
