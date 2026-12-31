// Stripe-Integration ohne SDK: Checkout über die REST-API (fetch),
// Webhook-Signaturprüfung mit HMAC-SHA256. Ohne Keys: klarer „nicht
// konfiguriert"-Zustand statt Crash. Keine Live-Schreibzugriffe aus dem Worker.
//
// Live-Zahlungslinks (Stripe Payment Links, Konto „Tim Stubbe Marketing &
// Handel", Produkt prod_Vt6s8fpUebzFsR). Die Links sind öffentlich und können
// ohne Secret-Key verwendet werden; über STRIPE_PAYMENT_LINK_CHF /
// STRIPE_PAYMENT_LINK_EUR überschreibbar.
import { createHmac, timingSafeEqual } from 'node:crypto';

export const PAYMENT_LINKS = {
  ch: {
    region: 'ch', label: 'Schweiz CHF 19', amount: 'CHF 19',
    priceId: 'price_1UrKeLB4b0OuxBqKcSRjk6vz',
    url: 'https://buy.stripe.com/bJe9ASbj1fKD7r87wk2wU0g',
  },
  eu: {
    region: 'eu', label: 'EU EUR 21', amount: 'EUR 21',
    priceId: 'price_1UrKeLB4b0OuxBqKljK9Umha',
    url: 'https://buy.stripe.com/6oUcN4evd1TN4eW7wk2wU0h',
  },
};

// Gibt den Zahlungslink für 'ch' (Default) oder 'eu' zurück, oder null,
// wenn die Region unbekannt ist. Env überschreibt den Default-Link.
export function paymentLinkFor(region, env = process.env) {
  const key = (region || 'ch').toLowerCase();
  const base = PAYMENT_LINKS[key];
  if (!base) return null;
  const override = key === 'ch' ? env.STRIPE_PAYMENT_LINK_CHF : env.STRIPE_PAYMENT_LINK_EUR;
  return override ? { ...base, url: override } : { ...base };
}

export function stripeConfig(env = process.env) {
  const secretKey = env.STRIPE_SECRET_KEY || '';
  const priceId = env.STRIPE_PRICE_ID || '';
  const webhookSecret = env.STRIPE_WEBHOOK_SECRET || '';
  return {
    secretKey, priceId, webhookSecret,
    configured: Boolean(secretKey && priceId),
    webhookConfigured: Boolean(webhookSecret),
    testMode: secretKey.startsWith('sk_test_'),
    paymentLinkChf: paymentLinkFor('ch', env),
    paymentLinkEur: paymentLinkFor('eu', env),
  };
}

export async function createCheckoutSession({ secretKey, priceId, origin, user, fetchImpl = fetch }) {
  const params = new URLSearchParams({
    mode: 'subscription',
    'line_items[0][price]': priceId,
    'line_items[0][quantity]': '1',
    success_url: `${origin}/?checkout=success`,
    cancel_url: `${origin}/?checkout=cancelled`,
    'metadata[user_id]': user.id,
    customer_email: user.email,
    'subscription_data[metadata][user_id]': user.id,
  });
  const res = await fetchImpl('https://api.stripe.com/v1/checkout/sessions', {
    method: 'POST',
    headers: {
      authorization: `Bearer ${secretKey}`,
      'content-type': 'application/x-www-form-urlencoded',
    },
    body: params.toString(),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.url) throw new Error(data.error?.message || `Stripe Checkout fehlgeschlagen (HTTP ${res.status})`);
  return { url: data.url, sessionId: data.id };
}

// Prüft `Stripe-Signature: t=<ts>,v1=<hmac>` gegen den Roh-Body.
// Gibt true/false zurück; bei fehlendem Secret false.
export function verifyWebhookSignature(rawBody, signatureHeader, secret, { now = Date.now(), toleranceSec = 300 } = {}) {
  if (!secret || !signatureHeader) return false;
  const parts = Object.fromEntries(signatureHeader.split(',').map(p => p.split('=').map(s => s.trim())));
  const ts = Number(parts.t);
  if (!Number.isFinite(ts) || Math.abs(now / 1000 - ts) > toleranceSec) return false;
  const expected = createHmac('sha256', secret).update(`${parts.t}.${rawBody}`).digest('hex');
  try {
    return timingSafeEqual(Buffer.from(expected, 'hex'), Buffer.from(parts.v1 || '', 'hex'));
  } catch { return false; }
}

// Reine Übersetzung eines Stripe-Events in einen Abo-Statuswechsel.
// Liefert null, wenn das Event für uns irrelevant ist.
export function subscriptionStateFromEvent(event) {
  if (!event || typeof event.type !== 'string') return null;
  const obj = event.data?.object || {};
  if (event.type === 'checkout.session.completed') {
    if (obj.mode !== 'subscription') return null;
    return {
      userId: obj.metadata?.user_id || null, email: obj.customer_email || obj.customer_details?.email || null,
      customerId: obj.customer || null, subscriptionId: obj.subscription || null,
      status: obj.payment_status === 'unpaid' ? 'inactive' : 'active',
    };
  }
  if (event.type === 'customer.subscription.updated') {
    return {
      userId: obj.metadata?.user_id || null, email: null,
      customerId: obj.customer || null, subscriptionId: obj.id || null,
      status: ['active', 'trialing'].includes(obj.status) ? 'active' : 'inactive',
    };
  }
  if (event.type === 'customer.subscription.deleted') {
    return {
      userId: obj.metadata?.user_id || null, email: null,
      customerId: obj.customer || null, subscriptionId: obj.id || null,
      status: 'inactive',
    };
  }
  return null;
}
