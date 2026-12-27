// Go/No-Go: regelbasierte Analyse (immer verfügbar) + optionaler LLM-Call über
// konfigurierbare Route (LLM_BASE_URL / LLM_API_KEY / LLM_MODEL). Ohne Key:
// Demo-/Fallback-Analyse, klar als "Entwurf" gekennzeichnet.
export const FREE_LIMIT = 3;
export const PRICES = { solo: 'CHF 9', soloPro: 'CHF 19' };

export function ruleBasedAnalysis(tender, profile = {}) {
  const criteria = tender.criteria || [];
  const hasRefs = (profile.references || []).length > 0;
  const skills = new Set((profile.skills || []).map(s => String(s).toLowerCase()));
  const checks = criteria.map(c => {
    const ok = c.key === 'ref' ? hasRefs : c.key === 'cert' ? skills.has('zertifizierung') || skills.has('fachausweis') : c.key === 'ins' ? true : true;
    return { key: c.key, label: c.label, required: c.required, status: ok ? 'erfüllt (vorläufig)' : 'offen', source: 'Regel-Analyse (Entwurf)' };
  });
  const missingRequired = checks.filter(c => c.required && c.status.startsWith('offen'));
  const decision = missingRequired.length ? 'NO-GO' : 'GO';
  const effort = tender.effortDays ? `${tender.effortDays} Tage Aufwand (Schätzung, Entwurf)` : 'Aufwand aus Ausschreibung zu prüfen';
  return {
    source: 'rule', isDraft: true,
    decision,
    reasons: [
      decision === 'GO' ? 'Alle Pflichtkriterien sind vorläufig erfüllt.' : `${missingRequired.length} Pflichtkriterium/Kriterien fehlen: ${missingRequired.map(c => c.label).join('; ')}.`,
      tender.source === 'demo' ? `Demo-Ausschreibung (${tender.sourceLabel || 'Demo'}) — keine echten Daten der Quelle.` : `Abgerufene Ausschreibung (${tender.sourceLabel || 'Quelle'}) — Angaben aus dem HTML, bitte verifizieren.`,
      effort,
    ],
    effort,
    checks,
    disclaimer: `Entwurf — keine Garantie und keine Zusage. Prüfe die Original-Ausschreibung auf ${tender.sourceLabel || 'der Quelle'}.`,
  };
}

export async function llmAnalysis(tender, profile = {}, { fetchImpl = fetch } = {}) {
  const base = process.env.LLM_BASE_URL, key = process.env.LLM_API_KEY, model = process.env.LLM_MODEL || 'gpt-4o-mini';
  if (!base || !key) return null;
  const prompt = `Analysiere diese Ausschreibung für einen Solo-Freelancer. Antworte NUR als JSON: {"decision":"GO|NO-GO","reasons":["..."],"effort":"...","checks":[{"key":"...","label":"...","required":true,"status":"erfüllt (vorläufig)|offen"}]}. Titel: ${tender.title}. Kriterien: ${(tender.criteria || []).map(c => c.label).join(' | ') || 'keine bekannt'}. Profil-Fähigkeiten: ${(profile.skills || []).join(', ') || 'nicht angegeben'}.`;
  try {
    const res = await fetchImpl(`${base.replace(/\/$/, '')}/chat/completions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` },
      body: JSON.stringify({ model, messages: [{ role: 'user', content: prompt }], temperature: 0.2 }),
    });
    if (!res.ok) return null;
    const data = await res.json();
    const parsed = JSON.parse(data.choices?.[0]?.message?.content || '{}');
    if (!['GO', 'NO-GO'].includes(parsed.decision)) return null;
    return { ...parsed, source: 'llm', isDraft: true, checks: Array.isArray(parsed.checks) ? parsed.checks : [], disclaimer: `Entwurf aus LLM-Analyse — keine Garantie und keine Zusage. Prüfe die Original-Ausschreibung auf ${tender.sourceLabel || 'der Quelle'}.` };
  } catch { return null; }
}

export async function analyze(tender, profile, deps = {}) {
  const llm = await llmAnalysis(tender, profile, deps);
  return llm || ruleBasedAnalysis(tender, profile);
}
