import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn } from 'node:child_process';
import { setTimeout as wait } from 'node:timers/promises';

const PORT = 3199;
const BASE = `http://127.0.0.1:${PORT}`;
let server;
const dataDir = mkdtempSync(join(tmpdir(), 'simap-http-'));

before(async () => {
  server = spawn('node', ['server.js'], {
    env: { ...process.env, PORT: String(PORT), SIMAP_DEMO: '1', SIMAP_USERS_FILE: join(dataDir, 'users.json') },
    stdio: 'pipe',
  });
  await wait(800);
});

after(() => server.kill());

async function post(path, body, headers = {}) {
  const res = await fetch(`${BASE}${path}`, {
    method: 'POST', headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });
  return { res, data: await res.json().catch(() => ({})) };
}

test('Registrierung setzt Session-Cookie und /api/auth/me liefert Konto', async () => {
  const { res, data } = await post('/api/auth/register', { email: 'http@test.ch', password: 'passwort-1', name: 'Test' });
  assert.equal(res.status, 201);
  assert.equal(data.user.email, 'http@test.ch');
  assert.match(res.headers.get('set-cookie'), /simap_session=/);
  const cookie = res.headers.get('set-cookie').split(';')[0];
  const me = await fetch(`${BASE}/api/auth/me`, { headers: { cookie } });
  assert.equal(me.status, 200);
  assert.equal((await me.json()).user.subscription.status, 'inactive');
});

test('Freemium pro Konto: 3 Analysen ok, 4. → 402', async () => {
  const { res } = await post('/api/auth/login', { email: 'http@test.ch', password: 'passwort-1' });
  const cookie = res.headers.get('set-cookie').split(';')[0];
  const tender = { title: 'Demo-Ausschreibung', criteria: [], source: 'demo' };
  for (let i = 0; i < 3; i++) {
    const { res: r } = await post('/api/analyze', { tender }, { cookie });
    assert.equal(r.status, 200, `Analyse ${i + 1}`);
  }
  const { res: blocked } = await post('/api/analyze', { tender }, { cookie });
  assert.equal(blocked.status, 402);
});

test('Checkout ohne Keys → Live-Zahlungslink als Fallback (CH/EU); Webhook ohne Secret → 503', async () => {
  const { res } = await post('/api/auth/login', { email: 'http@test.ch', password: 'passwort-1' });
  const cookie = res.headers.get('set-cookie').split(';')[0];
  const ch = await post('/api/billing/checkout', {}, { cookie });
  assert.equal(ch.res.status, 200);
  assert.equal(ch.data.url, 'https://buy.stripe.com/bJe9ASbj1fKD7r87wk2wU0g');
  assert.equal(ch.data.paymentLink, true);
  const eu = await post('/api/billing/checkout', { region: 'eu' }, { cookie });
  assert.equal(eu.res.status, 200);
  assert.equal(eu.data.url, 'https://buy.stripe.com/6oUcN4evd1TN4eW7wk2wU0h');
  const bad = await post('/api/billing/checkout', { region: 'xx' }, { cookie });
  assert.equal(bad.res.status, 503);
  const webhook = await post('/stripe/webhook', { type: 'checkout.session.completed' });
  assert.equal(webhook.res.status, 503);
  const me = await fetch(`${BASE}/api/auth/me`, { headers: { cookie } });
  const meData = await me.json();
  assert.equal(meData.stripeConfigured, false);
  assert.equal(meData.paymentLinks.ch.url, 'https://buy.stripe.com/bJe9ASbj1fKD7r87wk2wU0g');
  assert.equal(meData.paymentLinks.eu.amount, 'EUR 21');
});
