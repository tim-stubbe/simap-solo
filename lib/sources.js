// Quellen-Registry: SIMAP (CH) + deutsche Vergabeportale (SubReport, TED, Vergabeplattform Bund).
// Generischer Abruf mit robustem HTML-/PDF-Fallback: Bei Fehler, PDF oder fehlendem Titel
// wird eine klar gekennzeichnete Demo-Ausschreibung der Quelle geladen. Keine Zugangsdaten.
export const SOURCES = [
  {
    id: 'simap', label: 'SIMAP (Schweiz)', country: 'CH',
    hosts: ['simap.ch'], hostPattern: /(^|\.)simap\.ch$/i,
    idParams: ['entity', 'id', 'no'], demoId: 'DEMO-47836',
  },
  {
    id: 'subreport', label: 'SubReport (Deutschland)', country: 'DE',
    hosts: ['subreport.de'], hostPattern: /(^|\.)subreport\.de$/i,
    idParams: ['id', 'notice', 'noticeId', 'ausschreibung'], demoId: 'DEMO-DE-1042',
  },
  {
    id: 'ted', label: 'TED – Tenders Electronic Daily (EU)', country: 'EU',
    hosts: ['ted.europa.eu'], hostPattern: /(^|\.)ted\.europa\.eu$/i,
    idParams: ['notice', 'id', 'docId', 'documentId', 'ref'], demoId: 'DEMO-TED-2027-001',
  },
  {
    id: 'vmp', label: 'Vergabeplattform Bund (Deutschland)', country: 'DE',
    hosts: ['vmp-bund.de', 'vergabeplattform.de'], hostPattern: /(^|\.)(vmp-bund|vergabeplattform)\.de$/i,
    idParams: ['id', 'notice', 'ausschreibung', 'no'], demoId: 'DEMO-VMP-7781',
  },
];

export function sourceById(id) { return SOURCES.find(s => s.id === id) || null; }
export function detectSource(hostname) { return SOURCES.find(s => s.hostPattern.test(hostname)) || null; }

const GENERIC_SEGMENTS = new Set(['notice', 'notices', 'show', 'detail', 'details', 'ausschreibung', 'search', 'home', 'index', '']);

export function parseTenderUrl(raw, sourceId) {
  let u;
  try { u = new URL(String(raw || '').trim()); } catch { return { ok: false, reason: 'Kein gültiger Link.' }; }
  const source = sourceId ? sourceById(sourceId) : detectSource(u.hostname);
  if (sourceId && !source) return { ok: false, reason: `Unbekannte Quelle „${sourceId}".` };
  if (!source) return { ok: false, reason: 'Der Link gehört zu keiner unterstützten Quelle (SIMAP, SubReport, TED, Vergabeplattform Bund).' };
  if (!source.hostPattern.test(u.hostname)) {
    return { ok: false, reason: `Der Link muss auf ${source.hosts.join(' / ')} zeigen (${source.label}).` };
  }
  let id = '';
  for (const p of source.idParams) { const v = u.searchParams.get(p); if (v) { id = v; break; } }
  if (!id) {
    const seg = u.pathname.split('/').filter(Boolean).pop() || '';
    if (seg.length >= 4 && !GENERIC_SEGMENTS.has(seg.toLowerCase())) id = seg;
  }
  if (!id) id = u.pathname.match(/(\d{4,})/)?.[1] || '';
  if (!id) return { ok: false, reason: 'Im Link wurde keine Ausschreibungs-Nummer gefunden.' };
  return { ok: true, source: source.id, sourceLabel: source.label, country: source.country, id: String(id), url: u.toString() };
}

export function extractTitle(html) {
  const m = String(html).match(/<h1[^>]*>([\s\S]*?)<\/h1>/i) || String(html).match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  if (!m) return null;
  return m[1].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 160) || null;
}

export function extractDates(html) {
  const text = String(html).replace(/<[^>]+>/g, ' ');
  const de = [...text.matchAll(/(\d{1,2})\.(\d{1,2})\.(\d{4})/g)].map(m => `${m[1].padStart(2, '0')}.${m[2].padStart(2, '0')}.${m[3]}`);
  const iso = [...text.matchAll(/\b(\d{4})-(\d{2})-(\d{2})\b/g)].map(m => `${m[3]}.${m[2]}.${m[1]}`);
  return [...new Set([...de, ...iso])].slice(0, 4);
}

function baseCriteria() {
  return [
    { key: 'ref', label: 'Mindestens zwei vergleichbare Referenzen aus den letzten drei Jahren', required: true },
    { key: 'cert', label: 'Fachausweis / Zertifizierung im relevanten Bereich', required: true },
    { key: 'ins', label: 'Nachweis einer Betriebshaftpflichtversicherung', required: true },
    { key: 'loc', label: 'Ausführungslokalität / Erreichbarkeit im relevanten Gebiet', required: false },
    { key: 'price', label: 'Preis je nach Aufwand, Pauschalen möglich', required: false },
  ];
}

// Demo-Ausschreibungen je Quelle — immer klar als Demo gekennzeichnet, niemals echte Daten.
export function demoTenderFor(sourceId, id) {
  const source = sourceById(sourceId) || sourceById('simap');
  const common = { source: 'demo', sourceId: source.id, sourceLabel: `${source.label} (Demo)`, country: source.country, id, criteria: baseCriteria() };
  switch (source.id) {
    case 'subreport':
      return { ...common, title: 'Wartung und Unterhalt von Straßenbeleuchtung und Verkehrszeichen (Demo-Ausschreibung)',
        authority: 'Stadtverwaltung (Beispiel, Demo-Daten)', procedure: 'Offenes Verfahren (DE)',
        deadline: '2027-03-01', questionDeadline: '2027-02-20', effortDays: 4,
        notes: 'Demo-Daten: Diese Ausschreibung ist ein Beispiel und wurde nicht von SubReport abgerufen.' };
    case 'ted':
      return { ...common, title: 'IT services – cloud migration and support (Demo-Ausschreibung)',
        authority: 'Public authority (Example, demo data)', procedure: 'Open procedure (TED)',
        deadline: '2027-04-01', questionDeadline: '2027-03-15', effortDays: 5,
        notes: 'Demo data: This notice is an example and was not fetched from TED.' };
    case 'vmp':
      return { ...common, title: 'Dienstleistungen zur Pflege von Grünflächen und Wegen (Demo-Ausschreibung)',
        authority: 'Bundesbehörde (Beispiel, Demo-Daten)', procedure: 'Offenes Verfahren (DE)',
        deadline: '2027-03-15', questionDeadline: '2027-03-01', effortDays: 3,
        notes: 'Demo-Daten: Diese Ausschreibung ist ein Beispiel und wurde nicht von der Vergabeplattform Bund abgerufen.' };
    default:
      return { ...common, title: 'Wartung und Unterhalt der kommunalen Strassenbeleuchtung (Demo-Ausschreibung)',
        authority: 'Stadtwerke (Beispiel, Demo-Daten)', procedure: 'Offenes Verfahren',
        deadline: '2027-02-15', questionDeadline: '2027-02-08', effortDays: 3,
        notes: 'Demo-Daten: Diese Ausschreibung ist ein Beispiel und wurde nicht von SIMAP abgerufen.' };
  }
}

function fallbackResult(parsed, reason) {
  return {
    ok: false, demo: true, fallback: true,
    error: `${parsed.sourceLabel}-Abruf nicht möglich (${reason}). Es wird eine klar gekennzeichnete Demo-Ausschreibung geladen.`,
    tender: demoTenderFor(parsed.source, parsed.id),
  };
}

export async function fetchTender(url, { source, fetchImpl = fetch, timeoutMs = 12000 } = {}) {
  const parsed = parseTenderUrl(url, source);
  if (!parsed.ok) return { ok: false, error: parsed.reason };
  if (process.env.SIMAP_DEMO === '1') return { ok: true, demo: true, source: parsed.source, tender: demoTenderFor(parsed.source, parsed.id) };
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), timeoutMs);
    const res = await fetchImpl(url, { signal: ctrl.signal, headers: { 'user-agent': 'SIMAP-Solo/0.1 (Demo; kein automatisierter Abruf)' } });
    clearTimeout(t);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const contentType = res.headers?.get?.('content-type') || '';
    const body = await res.text();
    if (/pdf/i.test(contentType) || body.trimStart().startsWith('%PDF')) {
      return fallbackResult(parsed, 'PDF-Dokument erkannt — PDFs werden nicht geparst');
    }
    const title = extractTitle(body);
    if (!title) return fallbackResult(parsed, 'kein Titel im HTML gefunden');
    return {
      ok: true, demo: false, source: parsed.source,
      tender: {
        source: parsed.source, sourceId: parsed.source, sourceLabel: parsed.sourceLabel, country: parsed.country,
        id: parsed.id, title, authority: `${parsed.sourceLabel} (Quelle: Link)`,
        procedure: 'Unbekannt (aus HTML nicht sicher ableitbar)', deadline: null, questionDeadline: null,
        criteria: [], effortDays: null, datesFound: extractDates(body),
        notes: `Abgerufen von ${parsed.sourceLabel}. Kriterien und Fristen bitte in der Ausschreibung prüfen — die Analyse ist ein Entwurf.`,
      },
    };
  } catch (e) {
    return fallbackResult(parsed, e.name === 'AbortError' ? 'Zeitüberschreitung' : e.message);
  }
}
