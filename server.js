// Kleines Node-Backend, keine Dependencies. Statische Dateien + /api.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, resolve } from 'node:path';
import { parseSimapUrl, fetchTender } from './lib/simap.js';
import { analyze, FREE_LIMIT, PRICES } from './lib/analysis.js';
import { buildOfferDraft } from './lib/offer.js';

const PORT = Number(process.env.PORT || 3100);
const PUBLIC = resolve('public');
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.json': 'application/json' };

function json(res, code, body) { res.writeHead(code, { 'content-type': 'application/json; charset=utf-8' }); res.end(JSON.stringify(body)); }
async function bodyOf(req) { const chunks = []; for await (const c of req) chunks.push(c); try { return JSON.parse(Buffer.concat(chunks).toString() || '{}'); } catch { return {}; } }

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname === '/api/tender' && req.method === 'POST') {
      const { url: link } = await bodyOf(req);
      const parsed = parseSimapUrl(link);
      if (!parsed.ok) return json(res, 400, { ok: false, error: parsed.reason });
      const result = await fetchTender(link);
      if (!result.ok && !result.fallback) return json(res, 502, { ok: false, error: result.error });
      return json(res, 200, result);
    }
    if (url.pathname === '/api/analyze' && req.method === 'POST') {
      const { tender, profile = {}, used = 0 } = await bodyOf(req);
      if (!tender?.title) return json(res, 400, { ok: false, error: 'Keine Ausschreibung übergeben.' });
      if (used >= FREE_LIMIT) return json(res, 402, { ok: false, limit: true, freeLimit: FREE_LIMIT, prices: PRICES, message: `Gratis-Limit von ${FREE_LIMIT} Analysen erreicht. Solo: ${PRICES.solo}/Monat, Solo Pro: ${PRICES.soloPro}/Monat.` });
      return json(res, 200, { ok: true, analysis: await analyze(tender, profile) });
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
