// SIMAP Solo — Frontend. Lokale Daten in localStorage; Analysen über /api.
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const store = {
  get(k, d) { try { return JSON.parse(localStorage.getItem('simap-solo:' + k)) ?? d; } catch { return d; } },
  set(k, v) { localStorage.setItem('simap-solo:' + k, JSON.stringify(v)); },
};
let currentTender = null;
let currentAnalysis = null;
let references = store.get('references', []);
let usedCount = store.get('used', 0);
let deadlines = store.get('deadlines', {});

async function api(path, payload) {
  const res = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error || data.message || `HTTP ${res.status}`), { data, status: res.status });
  return data;
}
function showError(el, msg) { if (!el) return; el.hidden = false; el.textContent = msg; }
function hideError(el) { if (el) { el.hidden = true; el.textContent = ''; } }

function renderCounter() {
  $('#counterLine').innerHTML = `Gratis-Analysen: <strong>${Math.min(usedCount, 3)} von 3</strong> verwendet.` + (usedCount >= 3 ? ' — <a href="#preise">Upgrade ansehen</a>' : '');
}
function renderTender(t) {
  const el = $('#tenderResult'); el.hidden = false;
  el.innerHTML = `<h3>${t.source === 'demo' ? 'Demo-Ausschreibung (nicht von SIMAP abgerufen)' : 'Abgerufene Ausschreibung'}</h3>
    <p><strong>${escapeHtml(t.title)}</strong></p>
    <p>Nummer: ${escapeHtml(t.id)} · ${escapeHtml(t.authority || '')} · ${escapeHtml(t.procedure || '')}</p>
    ${t.deadline ? `<p>Eingabefrist: ${escapeHtml(t.deadline)}</p>` : ''}
    ${t.datesFound?.length ? `<p>Im HTML gefundene Daten: ${t.datesFound.map(escapeHtml).join(', ')}</p>` : ''}
    <p class="disclaimer">${escapeHtml(t.notes || '')}</p>`;
  $('#profileForm').hidden = false;
}
function escapeHtml(s) { return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }

function renderAnalysis(a) {
  const el = $('#analysisResult'); el.hidden = false;
  el.innerHTML = `<h3>Entscheidung: <span class="badge ${a.decision === 'GO' ? 'badge-go' : 'badge-nogo'}">${a.decision}</span></h3>
    <p><strong>Aufwand:</strong> ${escapeHtml(a.effort || '—')}</p>
    <ul>${(a.reasons || []).map(r => `<li>${escapeHtml(r)}</li>`).join('')}</ul>
    <p class="disclaimer">${escapeHtml(a.disclaimer || 'Entwurf — keine Garantie.')}</p>
    <p class="hint">Quelle: ${a.source === 'llm' ? 'LLM-Analyse (konfigurierte Route)' : 'Regel-Analyse (lokal, ohne LLM-Schlüssel)'}. Immer Entwurf.</p>`;
  renderChecklist(a.checks || []);
}
function renderChecklist(checks) {
  const area = $('#checklistArea');
  if (!checks.length) { area.innerHTML = '<p class="empty">Keine Kriterien in der Analyse gefunden — bitte in der Ausschreibung prüfen.</p>'; return; }
  const saved = store.get('checks', {});
  area.innerHTML = checks.map((c, i) => `<div class="check-item">
    <input type="checkbox" id="chk-${i}" data-key="${escapeHtml(c.key || i)}" ${saved[c.key || i] ? 'checked' : ''}>
    <label for="chk-${i}"><strong>${c.required ? 'Pflicht: ' : ''}</strong>${escapeHtml(c.label)}<br><span class="status">${escapeHtml(c.status || 'offen')} · ${escapeHtml(c.source || 'Analyse')}</span></label>
  </div>`).join('');
  $$('input[type=checkbox]', area).forEach(cb => cb.addEventListener('change', () => {
    const all = store.get('checks', {}); all[cb.dataset.key] = cb.checked; store.set('checks', all);
  }));
}
function daysUntil(dateStr) {
  if (!dateStr) return null;
  const d = Math.ceil((new Date(dateStr + 'T12:00:00') - new Date()) / 86400000);
  return d;
}
function renderDeadlines() {
  const items = [['submit', 'Eingabefrist'], ['question', 'Fragen bis'], ['reject', 'Absage / Rückmeldung bis']]
    .filter(([k]) => deadlines[k]).map(([k, label]) => {
      const d = daysUntil(deadlines[k]);
      const label2 = d === null ? '' : d < 0 ? `überfällig (${Math.abs(d)} Tage)` : d === 0 ? 'heute fällig' : `in ${d} Tagen`;
      return `<li><span><strong>${label}</strong>: ${deadlines[k]}</span><span class="${d !== null && d <= 7 ? 'urgent' : ''}">${label2}</span></li>`;
    });
  $('#deadlineList').innerHTML = items.join('') || '<li>Keine Fristen gespeichert.</li>';
  $('#dlSubmit').value = deadlines.submit || ''; $('#dlQuestion').value = deadlines.question || ''; $('#dlReject').value = deadlines.reject || '';
}
function renderRefs() {
  const area = $('#refList');
  if (!references.length) { area.innerHTML = '<p class="empty">Noch keine Referenzen angelegt.</p>'; $('#toOfferBtn').hidden = true; return; }
  area.innerHTML = references.map((r, i) => `<article class="ref-card">
    <h3>${escapeHtml(r.title)}</h3>
    <p>${escapeHtml(r.client || '')} ${r.year ? '· ' + escapeHtml(r.year) : ''}</p>
    <p>${escapeHtml(r.description || '')}</p>
    <label><input type="checkbox" data-ref="${i}" ${r.selected ? 'checked' : ''}> Für Offerte auswählen</label>
  </article>`).join('');
  $$('input[data-ref]', area).forEach(cb => cb.addEventListener('change', () => {
    references[Number(cb.dataset.ref)].selected = cb.checked; store.set('references', references); syncOfferBtn();
  }));
  $('#toOfferBtn').hidden = !references.some(r => r.selected);
}
function syncOfferBtn() { $('#toOfferBtn').hidden = !references.some(r => r.selected); }

$('#menuBtn').addEventListener('click', () => {
  const nav = $('#mainNav'); const open = nav.classList.toggle('open');
  $('#menuBtn').setAttribute('aria-expanded', String(open));
  $('#menuBtn').textContent = open ? '✕ Schliessen' : '☰ Menü';
});
$$('#mainNav a').forEach(a => a.addEventListener('click', () => { $('#mainNav').classList.remove('open'); $('#menuBtn').setAttribute('aria-expanded', 'false'); $('#menuBtn').textContent = '☰ Menü'; }));

$('#tenderForm').addEventListener('submit', async e => {
  e.preventDefault(); hideError($('#tenderError'));
  const url = $('#simapUrl').value.trim();
  if (!url) { showError($('#tenderError'), 'Bitte einen SIMAP-Link einfügen.'); return; }
  try {
    const data = await api('/api/tender', { url });
    currentTender = data.tender;
    if (data.error) showError($('#tenderError'), data.error + ' Demo-Daten werden angezeigt.');
    renderTender(data.tender);
    if (data.tender.deadline) deadlines.submit = data.tender.deadline;
    if (data.tender.questionDeadline) deadlines.question = data.tender.questionDeadline;
    store.set('deadlines', deadlines); renderDeadlines();
    $('#analyse').scrollIntoView({ behavior: 'smooth' });
  } catch (err) { showError($('#tenderError'), err.message || 'Abruf fehlgeschlagen.'); }
});
$('#demoLink').addEventListener('click', () => {
  $('#simapUrl').value = 'https://www.simap.ch/show?entity=DEMO-47836';
  $('#tenderForm').requestSubmit();
});
$('#profileForm').addEventListener('submit', async e => {
  e.preventDefault(); hideError($('#analyzeError'));
  if (!currentTender) { showError($('#analyzeError'), 'Zuerst eine Ausschreibung laden.'); return; }
  const skills = $('#skills').value.split(',').map(s => s.trim()).filter(Boolean);
  try {
    const data = await api('/api/analyze', { tender: currentTender, profile: { skills, references }, used: usedCount });
    usedCount++; store.set('used', usedCount); renderCounter();
    currentAnalysis = data.analysis; renderAnalysis(data.analysis);
    $('#checkliste').scrollIntoView({ behavior: 'smooth' });
  } catch (err) {
    if (err.status === 402) { showError($('#analyzeError'), err.data.message); $('#preise').scrollIntoView({ behavior: 'smooth' }); }
    else showError($('#analyzeError'), err.message || 'Analyse fehlgeschlagen.');
  }
});
$('#deadlineForm').addEventListener('submit', e => {
  e.preventDefault();
  deadlines = { submit: $('#dlSubmit').value, question: $('#dlQuestion').value, reject: $('#dlReject').value };
  store.set('deadlines', deadlines); renderDeadlines();
});
$('#refForm').addEventListener('submit', e => {
  e.preventDefault(); hideError($('#refError'));
  const title = $('#refTitle').value.trim();
  if (!title) { showError($('#refError'), 'Bitte einen Titel angeben.'); return; }
  references.push({ title, client: $('#refClient').value.trim(), year: $('#refYear').value.trim(), description: $('#refDesc').value.trim(), selected: false });
  store.set('references', references); e.target.reset(); renderRefs();
});
$('#toOfferBtn').addEventListener('click', async () => {
  if (!currentTender) { $('#offerArea').innerHTML = '<p class="empty">Bitte zuerst eine Ausschreibung laden.</p>'; return; }
  const data = await api('/api/offer', { tender: currentTender, references: references.filter(r => r.selected) });
  $('#offerArea').innerHTML = `<pre class="offer">${escapeHtml(data.draft)}</pre>`;
  $('#offerte').scrollIntoView({ behavior: 'smooth' });
});
$$('[data-upgrade]').forEach(b => b.addEventListener('click', () => {
  const note = $('#upgradeNote'); note.hidden = false;
  note.textContent = 'Upgrade ist ein Platzhalter: Es wird keine Zahlung ausgeführt. Das Zahlungs-Backend ist offen.';
}));

renderCounter(); renderDeadlines(); renderRefs();
