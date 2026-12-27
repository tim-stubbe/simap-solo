import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHmac } from 'node:crypto';
import {
  hashPassword, verifyPassword, registerUser, authenticateUser, createSession,
  userForToken, destroySession, recordAnalysis, setSubscription, findUserByEmail,
} from '../lib/users.js';
import {
  stripeConfig, createCheckoutSession, verifyWebhookSignature, subscriptionStateFromEvent,
  paymentLinkFor, PAYMENT_LINKS,
} from '../lib/stripe.js';

function envWithFile() {
  const dir = mkdtempSync(join(tmpdir(), 'simap-users-'));
  return { SIMAP_USERS_FILE: join(dir, 'users.json') };
}

test('Passwort-Hash: scrypt, Verify stimmt, Klartext nicht gespeichert', () => {
  const hash = hashPassword('geheim-123');
  assert.match(hash, /^scrypt:16384:8:1:/);
  assert.equal(verifyPassword('geheim-123', hash), true);
  assert.equal(verifyPassword('falsch', hash), false);
  assert.ok(!hash.includes('geheim'));
});

test('Registrierung + Login, Session-Token, Logout', () => {
  const env = envWithFile();
  const reg = registerUser({ email: 'Test@Example.ch', password: 'passwort-1', name: 'Tim' }, env);
  assert.equal(reg.ok, true);
  assert.equal(reg.user.email, 'test@example.ch');
  assert.equal(reg.user.analysesUsed, 0);
  assert.equal(reg.user.subscription.status, 'inactive');
  assert.equal(registerUser({ email: 'test@example.ch', password: 'passwort-1' }, env).ok, false);
  assert.equal(registerUser({ email: 'x@y.ch', password: 'kurz' }, env).ok, false);
  assert.equal(authenticateUser({ email: 'test@example.ch', password: 'falsch' }, env).ok, false);
  const login = authenticateUser({ email: 'test@example.ch', password: 'passwort-1' }, env);
  assert.equal(login.ok, true);
  const token = createSession(login.user.id, env);
  assert.equal(userForToken(token, env).email, 'test@example.ch');
  destroySession(token, env);
  assert.equal(userForToken(token, env), null);
});

test('Freemium-Zähler pro Konto und Abo-Statuswechsel', () => {
  const env = envWithFile();
  const { user } = registerUser({ email: 'a@b.ch', password: 'passwort-1' }, env);
  assert.equal(recordAnalysis(user.id, env).analysesUsed, 1);
  assert.equal(recordAnalysis(user.id, env).analysesUsed, 2);
  const updated = setSubscription(user.id, { status: 'active', stripeCustomerId: 'cus_1' }, env);
  assert.equal(updated.subscription.status, 'active');
  assert.equal(updated.subscription.stripeCustomerId, 'cus_1');
  assert.equal(findUserByEmail('a@b.ch', env).analysesUsed, 2);
});

test('Zahlungslinks: Live-Defaults CH/EU, Env-Override, unbekannte Region null', () => {
  assert.equal(PAYMENT_LINKS.ch.url, 'https://buy.stripe.com/bJe9ASbj1fKD7r87wk2wU0g');
  assert.equal(PAYMENT_LINKS.eu.url, 'https://buy.stripe.com/6oUcN4evd1TN4eW7wk2wU0h');
  assert.equal(PAYMENT_LINKS.ch.priceId, 'price_1UrKeLB4b0OuxBqKcSRjk6vz');
  assert.equal(PAYMENT_LINKS.eu.priceId, 'price_1UrKeLB4b0OuxBqKljK9Umha');
  assert.equal(paymentLinkFor('ch').amount, 'CHF 19');
  assert.equal(paymentLinkFor(undefined).region, 'ch');
  assert.equal(paymentLinkFor('eu', { STRIPE_PAYMENT_LINK_EUR: 'https://buy.stripe.com/override' }).url, 'https://buy.stripe.com/override');
  assert.equal(paymentLinkFor('xx'), null);
  const cfg = stripeConfig({});
  assert.equal(cfg.paymentLinkChf.url, PAYMENT_LINKS.ch.url);
  assert.equal(cfg.paymentLinkEur.url, PAYMENT_LINKS.eu.url);
});

test('Stripe-Config: ohne Keys nicht konfiguriert, Test-Modus erkannt', () => {
  assert.equal(stripeConfig({}).configured, false);
  assert.equal(stripeConfig({ STRIPE_SECRET_KEY: 'sk_test_x', STRIPE_PRICE_ID: 'price_1' }).configured, true);
  assert.equal(stripeConfig({ STRIPE_SECRET_KEY: 'sk_test_x', STRIPE_PRICE_ID: 'price_1' }).testMode, true);
  assert.equal(stripeConfig({ STRIPE_SECRET_KEY: 'sk_live_x', STRIPE_PRICE_ID: 'price_1' }).testMode, false);
});

test('Checkout-Session: mode subscription + Preis + Redirects', async () => {
  let seen;
  const fetchImpl = async (url, opts) => {
    seen = { url, opts };
    return { ok: true, json: async () => ({ id: 'cs_1', url: 'https://checkout.stripe.test/cs_1' }) };
  };
  const { url } = await createCheckoutSession({
    secretKey: 'sk_test_x', priceId: 'price_1', origin: 'http://127.0.0.1:3100',
    user: { id: 'u1', email: 'a@b.ch' }, fetchImpl,
  });
  assert.equal(url, 'https://checkout.stripe.test/cs_1');
  assert.equal(seen.url, 'https://api.stripe.com/v1/checkout/sessions');
  const body = new URLSearchParams(seen.opts.body);
  assert.equal(body.get('mode'), 'subscription');
  assert.equal(body.get('line_items[0][price]'), 'price_1');
  assert.equal(body.get('success_url'), 'http://127.0.0.1:3100/?checkout=success');
  assert.equal(body.get('cancel_url'), 'http://127.0.0.1:3100/?checkout=cancelled');
  assert.equal(body.get('metadata[user_id]'), 'u1');
});

test('Webhook-Signatur: gültig, falsch und abgelaufen', () => {
  const secret = 'whsec_test';
  const body = '{"type":"checkout.session.completed"}';
  const ts = Math.floor(Date.now() / 1000);
  const v1 = createHmac('sha256', secret).update(`${ts}.${body}`).digest('hex');
  assert.equal(verifyWebhookSignature(body, `t=${ts},v1=${v1}`, secret), true);
  assert.equal(verifyWebhookSignature(body, `t=${ts},v1=${'0'.repeat(64)}`, secret), false);
  assert.equal(verifyWebhookSignature(body, `t=${ts - 1000},v1=${v1}`, secret), false);
  assert.equal(verifyWebhookSignature(body, `t=${ts},v1=${v1}`, ''), false);
});

test('Event → Abo-Status: completed aktiv, deleted inaktiv, unbekannt null', () => {
  assert.deepEqual(
    subscriptionStateFromEvent({ type: 'checkout.session.completed', data: { object: { mode: 'subscription', customer: 'cus_1', subscription: 'sub_1', customer_email: 'a@b.ch', metadata: { user_id: 'u1' } } } }),
    { userId: 'u1', email: 'a@b.ch', customerId: 'cus_1', subscriptionId: 'sub_1', status: 'active' });
  assert.equal(subscriptionStateFromEvent({ type: 'customer.subscription.deleted', data: { object: { id: 'sub_1', customer: 'cus_1', status: 'canceled' } } }).status, 'inactive');
  assert.equal(subscriptionStateFromEvent({ type: 'invoice.paid', data: { object: {} } }), null);
});
