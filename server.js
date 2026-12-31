// Kleines Node-Backend, keine Dependencies. Statische Dateien + /api.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, resolve } from 'node:path';
import { parseTenderUrl, fetchTender, SOURCES } from './lib/sources.js';
import { analyze, FREE_LIMIT, PRICES } from './lib/analysis.js';
import { buildOfferDraft } from './lib/offer.js';
import {
  registerUser, authenticateUser, createSession, userForToken, destroySession,
  recordAnalysis, setSubscription, findUserById, findUserByEmail, findUserByCustomerId,
} from './lib/users.js';
import {
  stripeConfig, createCheckoutSession, verifyWebhookSignature, subscriptionStateFromEvent, paymentLinkFor,
} from './lib/stripe.js';

const PORT = Number(process.env.PORT || 3100);
const PUBLIC = resolve('public');
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.json': 'application/json' };

function json(res, code, body, extraHeaders = {}) {
  res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', ...extraHeaders });
  res.end(JSON.stringify(body));
}
async function rawBodyOf(req) { const chunks = []; for await (const c of req) chunks.push(c); return Buffer.concat(chunks).toString(); }
async function bodyOf(req) { try { return JSON.parse(await rawBodyOf(req) || '{}'); } catch { return {}; } }
function sessionToken(req) {
  const cookie = req.headers.cookie || '';
  const m = cookie.split(';').map(s => s.trim()).find(s => s.startsWith('simap_session='));
  return m ? decodeURIComponent(m.slice('simap_session='.length)) : null;
}
function setSessionCookie(res, token) {
  res.setHeader('Set-Cookie', `simap_session=${encodeURIComponent(token)}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${30 * 24 * 60 * 60}`);
}
function currentUser(req) { return userForToken(sessionToken(req)); }
function isActive(user) { return user?.subscription?.status === 'active'; }
function limitMessage() {
  return `Gratis-Limit von ${FREE_LIMIT} Analysen pro Konto erreicht. Solo: ${PRICES.solo}/Monat, Solo Pro: ${PRICES.soloPro}/Monat.`;
}

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname === '/api/sources' && req.method === 'GET') {
      return json(res, 200, { ok: true, sources: SOURCES.map(({ id, label, country, hosts, demoId }) => ({ id, label, country, hosts, demoId })) });
    }
    if (url.pathname === '/api/tender' && req.method === 'POST') {
      const { url: link, source } = await bodyOf(req);
      const parsed = parseTenderUrl(link, source);
      if (!parsed.ok) return json(res, 400, { ok: false, error: parsed.reason });
      const result = await fetchTender(link, { source });
      if (!result.ok && !result.fallback) return json(res, 502, { ok: false, error: result.error });
      return json(res, 200, result);
    }
    if (url.pathname === '/api/analyze' && req.method === 'POST') {
      const { tender, profile = {} } = await bodyOf(req);
      if (!tender?.title) return json(res, 400, { ok: false, error: 'Keine Ausschreibung übergeben.' });
      const user = currentUser(req);
      const used = user ? user.analysesUsed : 0;
      if (user && !isActive(user) && used >= FREE_LIMIT) {
        return json(res, 402, { ok: false, limit: true, freeLimit: FREE_LIMIT, prices: PRICES, message: limitMessage() });
      }
      const analysis = await analyze(tender, profile);
      if (user && !isActive(user)) recordAnalysis(user.id);
      return json(res, 200, { ok: true, analysis });
    }
    if (url.pathname === '/api/auth/register' && req.method === 'POST') {
      const result = registerUser(await bodyOf(req));
      if (!result.ok) return json(res, 400, { ok: false, error: result.error });
      const token = createSession(result.user.id);
      return json(res, 201, { ok: true, user: result.user }, { 'Set-Cookie': `simap_session=${encodeURIComponent(token)}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${30 * 24 * 60 * 60}` });
    }
    if (url.pathname === '/api/auth/login' && req.method === 'POST') {
      const result = authenticateUser(await bodyOf(req));
      if (!result.ok) return json(res, 401, { ok: false, error: result.error });
      const token = createSession(result.user.id);
      return json(res, 200, { ok: true, user: result.user }, { 'Set-Cookie': `simap_session=${encodeURIComponent(token)}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${30 * 24 * 60 * 60}` });
    }
    if (url.pathname === '/api/auth/logout' && req.method === 'POST') {
      destroySession(sessionToken(req));
      res.setHeader('Set-Cookie', 'simap_session=; HttpOnly; Path=/; SameSite=Lax; Max-Age=0');
      return json(res, 200, { ok: true });
    }
    if (url.pathname === '/api/auth/me' && req.method === 'GET') {
      const user = currentUser(req);
      const cfg = stripeConfig();
      return json(res, user ? 200 : 401, {
        ok: Boolean(user), user: user || null, freeLimit: FREE_LIMIT,
        stripeConfigured: cfg.configured,
        paymentLinks: { ch: cfg.paymentLinkChf, eu: cfg.paymentLinkEur },
      });
    }
    if (url.pathname === '/api/billing/checkout' && req.method === 'POST') {
      const user = currentUser(req);
      if (!user) return json(res, 401, { ok: false, error: 'Bitte zuerst einloggen.' });
      const { region } = await bodyOf(req);
      const cfg = stripeConfig();
      if (!cfg.configured) {
        // Ohne Keys: Live-Zahlungslink als Fallback statt „nicht konfiguriert".
        const link = paymentLinkFor(region);
        if (link) return json(res, 200, { ok: true, url: link.url, paymentLink: true, region: link.region, amount: link.amount });
        return json(res, 503, { ok: false, stripeConfigured: false, error: 'Unbekannte Region. Erlaubt: ch oder eu.' });
      }
      try {
        const origin = `${req.headers['x-forwarded-proto'] || 'http'}://${req.headers.host}`;
        const session = await createCheckoutSession({ secretKey: cfg.secretKey, priceId: cfg.priceId, origin, user });
        return json(res, 200, { ok: true, url: session.url });
      } catch (e) {
        return json(res, 502, { ok: false, error: `Stripe Checkout fehlgeschlagen: ${e.message}` });
      }
    }
    if (url.pathname === '/stripe/webhook' && req.method === 'POST') {
      const cfg = stripeConfig();
      if (!cfg.webhookConfigured) return json(res, 503, { ok: false, error: 'Stripe-Webhook nicht konfiguriert: STRIPE_WEBHOOK_SECRET fehlt.' });
      const raw = await rawBodyOf(req);
      if (!verifyWebhookSignature(raw, req.headers['stripe-signature'], cfg.webhookSecret)) {
        return json(res, 400, { ok: false, error: 'Ungültige Webhook-Signatur.' });
      }
      let event;
      try { event = JSON.parse(raw); } catch { return json(res, 400, { ok: false, error: 'Ungültiger JSON-Body.' }); }
      const state = subscriptionStateFromEvent(event);
      if (state) {
        const resolved = (state.userId && findUserById(state.userId))
          || (state.email && findUserByEmail(state.email))
          || (state.customerId && findUserByCustomerId(state.customerId));
        if (resolved) {
          setSubscription(resolved.id, {
            status: state.status,
            stripeCustomerId: state.customerId || resolved.subscription?.stripeCustomerId || null,
            stripeSubscriptionId: state.subscriptionId || resolved.subscription?.stripeSubscriptionId || null,
          });
        }
      }
      return json(res, 200, { ok: true });
    }
    if (url.pathname === '/api/offer' && req.method === 'POST') {
      const { tender, references = [], company = {} } = await bodyOf(req);
      if (!tender?.title) return json(res, 400, { ok: false, error: 'Keine Ausschreibung übergeben.' });
      return json(res, 200, { ok: true, draft: buildOfferDraft({ tender, references, company }) });
    }
    if (url.pathname === '/api/health') return json(res, 200, { ok: true, service: 'simap-solo', version: '0.1.0' });
    if (req.method !== 'GET') return json(res, 405, { error: 'Method not allowed' });
    const file = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
    const path = join(PUBLIC, file);
    if (!path.startsWith(PUBLIC)) return json(res, 403, { error: 'Forbidden' });
    const data = await readFile(path);
    res.writeHead(200, { 'content-type': TYPES[extname(path)] || 'application/octet-stream' });
    res.end(data);
  } catch (e) {
    if (!res.headersSent) json(res, 404, { error: 'Nicht gefunden' });
  }
});
server.listen(PORT, '0.0.0.0', () => console.log(`SIMAP Solo läuft auf http://0.0.0.0:${PORT}/`));
export default server;
