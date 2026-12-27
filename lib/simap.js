// SIMAP-Abruf: echte Fetch-Route + robustes Fallback. Keine Dependencies.
export function parseSimapUrl(raw) {
  let u;
  try { u = new URL(String(raw || '').trim()); } catch { return { ok: false, reason: 'Kein gültiger Link.' }; }
  if (!/simap\.ch$/i.test(u.hostname) && !/\.simap\.ch$/i.test(u.hostname)) {
    return { ok: false, reason: 'Der Link muss auf simap.ch zeigen.' };
  }
  const id = u.searchParams.get('entity') || u.searchParams.get('id') || u.searchParams.get('no') || (u.pathname.match(/(\d{4,})|(\d{4,})/)?.[1] || '');
  if (!id) return { ok: false, reason: 'Im Link wurde keine Ausschreibungs-Nummer gefunden.' };
  return { ok: true, id: String(id), url: u.toString() };
}

export function extractTitle(html) {
  const m = String(html).match(/<h1[^>]*>([\s\S]*?)<\/h1>/i) || String(html).match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  if (!m) return null;
  return m[1].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 160) || null;
}

export function extractDates(html) {
  const text = String(html).replace(/<[^>]+>/g, ' ');
  const dates = [...text.matchAll(/(\d{1,2})\.(\d{1,2})\.(\d{4})/g)].map(m => `${m[1].padStart(2, '0')}.${m[2].padStart(2, '0')}.${m[3]}`);
  return [...new Set(dates)].slice(0, 4);
}

// Demo-Ausschreibung (klar gekennzeichnet). Wird genutzt, wenn der Abruf scheitert
// oder SIMAP_DEMO=1 gesetzt ist — niemals als echte SIMAP-Daten ausgegeben.
export function demoTender(id) {
  return {
    source: 'demo', id,
    title: 'Wartung und Unterhalt der kommunalen Strassenbeleuchtung (Demo-Ausschreibung)',
    authority: 'Stadtwerke (Beispiel, Demo-Daten)',
    procedure: 'Offenes Verfahren',
    deadline: '2027-02-15',
    questionDeadline: '2027-02-08',
    criteria: [
      { key: 'ref', label: 'Mindestens zwei vergleichbare Referenzen aus den letzten drei Jahren', required: true },
      { key: 'cert', label: 'Fachausweis / Zertifizierung im Bereich Strassenbeleuchtung', required: true },
      { key: 'ins', label: 'Nachweis einer Betriebshaftpflichtversicherung', required: true },
      { key: 'loc', label: 'Ausführungslokalität im Kanton (max. 40 km)', required: false },
      { key: 'price', label: 'Preis je nach Aufwand, Pauschalen möglich', required: false },
    ],
    effortDays: 3,
    notes: 'Demo-Daten: Diese Ausschreibung ist ein Beispiel und wurde nicht von SIMAP abgerufen.',
  };
}

export async function fetchTender(url, { fetchImpl = fetch, timeoutMs = 12000 } = {}) {
  const parsed = parseSimapUrl(url);
  if (!parsed.ok) return { ok: false, error: parsed.reason };
  if (process.env.SIMAP_DEMO === '1') return { ok: true, tender: demoTender(parsed.id), demo: true };
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), timeoutMs);
    const res = await fetchImpl(url, { signal: ctrl.signal, headers: { 'user-agent': 'SIMAP-Solo/0.1 (Demo; kein automatisierter Abruf)' } });
    clearTimeout(t);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const html = await res.text();
    const title = extractTitle(html);
    if (!title) throw new Error('Kein Titel gefunden');
    return {
      ok: true, demo: false,
      tender: {
        source: 'simap', id: parsed.id, title, authority: 'SIMAP (Quelle: Link)',
        procedure: 'Unbekannt (aus HTML nicht sicher ableitbar)', deadline: null, questionDeadline: null,
        criteria: [], effortDays: null, datesFound: extractDates(html),
        notes: 'Abgerufen von SIMAP. Kriterien und Fristen bitte in der Ausschreibung prüfen — die Analyse ist ein Entwurf.',
      },
    };
  } catch (e) {
    return {
      ok: false, demo: true, fallback: true,
      error: `SIMAP-Abruf nicht möglich (${e.name === 'AbortError' ? 'Zeitüberschreitung' : e.message}). Es wird eine klar gekennzeichnete Demo-Ausschreibung geladen.`,
      tender: demoTender(parsed.id),
    };
  }
}
