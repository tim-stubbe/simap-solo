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
let currentUser = null;
let deadlines = store.get('deadlines', {});
// Live-Zahlungslinks (Stripe Payment Links) — Default aus lib/stripe.js,
// vom Server per /api/auth/me überschreibbar (Env STRIPE_PAYMENT_LINK_*).
const DEFAULT_LINKS = {
  ch: 'https://buy.stripe.com/bJe9ASbj1fKD7r87wk2wU0g',
  eu: 'https://buy.stripe.com/6oUcN4evd1TN4eW7wk2wU0h',
};
let paymentLinks = { ...DEFAULT_LINKS };
let stripeConfigured = false;

async function api(path, payload) {
  const res = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error || data.message || `HTTP ${res.status}`), { data, status: res.status });
  return data;
}
function showError(el, msg) { if (!el) return; el.hidden = false; el.textContent = msg; }
function hideError(el) { if (el) { el.hidden = true; el.textContent = ''; } }

function renderCounter() {
  if (currentUser) {
    const active = currentUser.subscription?.status === 'active';
    $('#counterLine').innerHTML = active
      ? 'Abo aktiv: <strong>unbegrenzte Analysen</strong>.'
      : `Gratis-Analysen (pro Konto): <strong>${Math.min(currentUser.analysesUsed, 3)} von 3</strong> verwendet.` + (currentUser.analysesUsed >= 3 ? ' — <a href="#preise">Upgrade ansehen</a>' : '');
    return;
  }
  $('#counterLine').innerHTML = 'Gratis-Analysen: <strong>pro Konto</strong> — bitte einloggen, damit das Limit von 3 Analysen deinem Konto zugeordnet wird.';
}

function renderAccount() {
  const auth = $('#authArea'), area = $('#accountArea');
  if (!currentUser) { auth.hidden = false; area.hidden = true; renderCounter(); return; }
  auth.hidden = true; area.hidden = false;
  $('#accountEmail').textContent = currentUser.email;
  const active = currentUser.subscription?.status === 'active';
  const badge = $('#subscriptionBadge');
  badge.textContent = active ? 'aktiv' : 'inaktiv';
  badge.className = 'badge ' + (active ? 'badge-go' : 'badge-nogo');
  $('#subscriptionHint').textContent = active
    ? 'Dein Monatsabo ist aktiv. Unbegrenzte Analysen sind freigeschaltet.'
    : 'Noch kein aktives Abo. Mit dem Monatsabo hast du unbegrenzte Analysen.';
  $('#subscribeBtn').hidden = active;
  $('#billingRegionWrap').hidden = active;
  applyPaymentLinks();
  renderCounter();
}

async function refreshMe() {
  try {
    const res = await fetch('/api/auth/me');
    const data = await res.json().catch(() => ({}));
    currentUser = res.ok ? data.user : null;
    stripeConfigured = Boolean(data.stripeConfigured);
    if (data.paymentLinks) {
      paymentLinks = {
        ch: data.paymentLinks.ch?.url || DEFAULT_LINKS.ch,
        eu: data.paymentLinks.eu?.url || DEFAULT_LINKS.eu,
      };
    }
  } catch { currentUser = null; }
  renderAccount();
}

// Setzt die Zahlungslink-Hrefs (und das Button-Label) gemäss gewählter Region.
// Ohne Stripe-Keys führt der Klick direkt zum Zahlungslink; mit Keys läuft
// der Checkout über /api/billing/checkout (siehe startCheckout).
function applyPaymentLinks() {
  const priceLink = $('#priceSubscribeLink');
  if (priceLink) priceLink.href = paymentLinks[$('#priceRegion')?.value || 'ch'] || DEFAULT_LINKS.ch;
  const sub = $('#subscribeBtn');
  if (sub) {
    const region = $('#billingRegion')?.value || 'ch';
    sub.href = paymentLinks[region] || DEFAULT_LINKS[region];
    sub.textContent = `Monatlich abonnieren — ${region === 'eu' ? 'EUR 21' : 'CHF 19'}`;
  }
}

async function authSubmit(form, path, errorEl, fields) {
  hideError(errorEl);
  try {
    const res = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(fields) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) { showError(errorEl, data.error || `HTTP ${res.status}`); return; }
    currentUser = data.user;
    form.reset();
    renderAccount();
  } catch (e) { showError(errorEl, e.message || 'Anmeldung fehlgeschlagen.'); }
}
function renderTender(t) {
  const el = $('#tenderResult'); el.hidden = false;
  const label = t.sourceLabel || (t.source === 'demo' ? 'Demo' : 'Quelle');
  el.innerHTML = `<h3>${t.source === 'demo' ? `Demo-Ausschreibung — ${escapeHtml(label)} (nicht von der Quelle abgerufen)` : `Abgerufene Ausschreibung — ${escapeHtml(label)}`}</h3>
    <p><strong>${escapeHtml(t.title)}</strong></p>
    <p>Nummer: ${escapeHtml(t.id)} · ${escapeHtml(t.authority || '')} · ${escapeHtml(t.procedure || '')}</p>
    ${t.deadline ? `<p>Eingabefrist: ${escapeHtml(t.deadline)}</p>` : ''}
    ${t.questionDeadline ? `<p>Fragen bis: ${escapeHtml(t.questionDeadline)}</p>` : ''}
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
  const source = $('#sourceSelect')?.value || 'simap';
  if (!url) { showError($('#tenderError'), 'Bitte einen Link zur Ausschreibung einfügen.'); return; }
  try {
    const data = await api('/api/tender', { url, source });
    currentTender = data.tender;
    if (data.error) showError($('#tenderError'), data.error + ' Demo-Daten werden angezeigt.');
    renderTender(data.tender);
    if (data.tender.deadline) deadlines.submit = data.tender.deadline;
    if (data.tender.questionDeadline) deadlines.question = data.tender.questionDeadline;
    store.set('deadlines', deadlines); renderDeadlines();
    $('#analyse').scrollIntoView({ behavior: 'smooth' });
  } catch (err) { showError($('#tenderError'), err.message || 'Abruf fehlgeschlagen.'); }
});
const DEMO_URLS = {
  simap: 'https://www.simap.ch/show?entity=DEMO-47836',
  subreport: 'https://www.subreport.de/ausschreibung/DEMO-DE-1042',
  ted: 'https://ted.europa.eu/notice/DEMO-TED-2027-001',
  vmp: 'https://vmp-bund.de/ausschreibung/DEMO-VMP-7781',
};
$$('[data-demo-source]').forEach(b => b.addEventListener('click', () => {
  const source = b.dataset.demoSource;
  if ($('#sourceSelect')) $('#sourceSelect').value = source;
  $('#simapUrl').value = DEMO_URLS[source] || DEMO_URLS.simap;
  $('#tenderForm').requestSubmit();
}));
$('#profileForm').addEventListener('submit', async e => {
  e.preventDefault(); hideError($('#analyzeError'));
  if (!currentTender) { showError($('#analyzeError'), 'Zuerst eine Ausschreibung laden.'); return; }
  const skills = $('#skills').value.split(',').map(s => s.trim()).filter(Boolean);
  try {
    const data = await api('/api/analyze', { tender: currentTender, profile: { skills, references } });
    await refreshMe();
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
async function startCheckout() {
  hideError($('#billingError'));
  if (!currentUser) { $('#konto').scrollIntoView({ behavior: 'smooth' }); return; }
  try {
    const res = await fetch('/api/billing/checkout', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ region: $('#billingRegion')?.value || 'ch' }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      showError($('#billingError'), data.error || `HTTP ${res.status}`);
      const note = $('#upgradeNote'); note.hidden = false; note.textContent = data.error || 'Stripe ist nicht konfiguriert.';
      return;
    }
    window.location.href = data.url;
  } catch (e) { showError($('#billingError'), e.message || 'Checkout fehlgeschlagen.'); }
}

$$('[data-upgrade]').forEach(b => b.addEventListener('click', () => {
  if (!currentUser) {
    $('#konto').scrollIntoView({ behavior: 'smooth' });
    const note = $('#upgradeNote'); note.hidden = false;
    note.textContent = 'Bitte zuerst ein Konto erstellen oder einloggen — dann kannst du monatlich abonnieren.';
    return;
  }
  // Ohne Stripe-Keys: direkt zum Zahlungslink (kein Checkout-Call nötig).
  if (!stripeConfigured) {
    window.location.href = paymentLinks[$('#billingRegion')?.value || 'ch'];
    return;
  }
  startCheckout();
}));
$('#registerForm').addEventListener('submit', e => {
  e.preventDefault();
  authSubmit(e.target, '/api/auth/register', $('#registerError'), {
    name: $('#regName').value.trim(), email: $('#regEmail').value.trim(), password: $('#regPassword').value,
  });
});
$('#loginForm').addEventListener('submit', e => {
  e.preventDefault();
  authSubmit(e.target, '/api/auth/login', $('#loginError'), {
    email: $('#loginEmail').value.trim(), password: $('#loginPassword').value,
  });
});
$('#logoutBtn').addEventListener('click', async () => {
  await fetch('/api/auth/logout', { method: 'POST' });
  currentUser = null; renderAccount();
});
// Ohne Keys: direkter Klick auf den Zahlungslink (Anchor navigiert selbst).
// Mit Keys: Checkout-Session-Route statt Direkt-Link.
$('#subscribeBtn').addEventListener('click', e => {
  if (stripeConfigured && currentUser) { e.preventDefault(); startCheckout(); }
});
$('#billingRegion').addEventListener('change', applyPaymentLinks);
$('#priceRegion').addEventListener('change', applyPaymentLinks);

if (new URLSearchParams(location.search).get('checkout') === 'success') {
  const note = $('#upgradeNote'); note.hidden = false;
  note.textContent = 'Zahlung erhalten — dein Abo wird über den Stripe-Webhook aktiviert. Falls der Status noch „inaktiv“ zeigt, bitte kurz warten oder neu einloggen.';
}
refreshMe(); renderDeadlines(); renderRefs();
