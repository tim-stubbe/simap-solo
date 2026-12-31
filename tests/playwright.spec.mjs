// E2E mit Playwright (chromium aus dem lokalen Playwright-Cache, sonst System-Chromium).
import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';

const PORT = process.env.PORT || 3100;
const BASE = `http://127.0.0.1:${PORT}`;
const dataDir = mkdtempSync(join(tmpdir(), 'simap-e2e-'));
const server = spawn('node', ['server.js'], { env: { ...process.env, PORT, SIMAP_DEMO: '1', SIMAP_USERS_FILE: join(dataDir, 'users.json') }, stdio: 'pipe' });
let browser;
const results = [];
function check(name, ok, extra = '') { results.push([name, ok, extra]); console.log(`${ok ? 'PASS' : 'FAIL'} ${name} ${extra}`); }

async function launch() {
  try { return await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox'] }); }
  catch { return await chromium.launch({ executablePath: '/usr/bin/chromium', args: ['--no-sandbox'] }); }
}

try {
  await wait(1200);
  const health = await fetch(`${BASE}/api/health`).then(r => r.json());
  check('health', health.ok === true);
  browser = await launch();
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await page.goto(BASE, { waitUntil: 'networkidle' });
  check('hero sichtbar', await page.locator('h1').isVisible());
  check('kein horizontaler Overflow (Desktop)', await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));

  // Quellenwahl vorhanden
  check('Quellenwahl vorhanden (SIMAP, SubReport, TED, VMP)', await page.locator('#sourceSelect option').count() === 4);
  // Demo laden
  await page.click('[data-demo-source="simap"]');
  await page.waitForSelector('#tenderResult:not([hidden])');
  check('Demo-Tender angezeigt', (await page.locator('#tenderResult').innerText()).includes('Demo'));
  // DE-Demo (SubReport) laden + analysieren
  await page.click('[data-demo-source="subreport"]');
  await page.waitForFunction(() => document.querySelector('#tenderResult').innerText.includes('SubReport'));
  const deText = await page.locator('#tenderResult').innerText();
  check('DE-Demo (SubReport) angezeigt', deText.includes('Demo') && deText.includes('2027-03-01'));
  await page.fill('#skills', 'Zertifizierung, Fachausweis');
  await page.click('#profileForm button[type=submit]');
  await page.waitForSelector('#analysisResult:not([hidden])');
  const deAnalysis = await page.locator('#analysisResult').innerText();
  check('DE-Demo-Analyse GO mit Entwurf-Kennzeichnung', /GO/.test(deAnalysis) && /Entwurf/.test(deAnalysis));
  check('DE-Demo-Checkliste gerendert', await page.locator('#checklistArea input[type=checkbox]').count() > 0);
  // Analyse (CH-Demo erneut laden, dann analysieren)
  await page.click('[data-demo-source="simap"]');
  await page.waitForFunction(() => document.querySelector('#tenderResult').innerText.includes('SIMAP'));
  await page.fill('#skills', 'Zertifizierung, Fachausweis');
  await page.click('#profileForm button[type=submit]');
  await page.waitForSelector('#analysisResult:not([hidden])');
  const analysisText = await page.locator('#analysisResult').innerText();
  check('Analyse GO mit Entwurf-Kennzeichnung', /GO/.test(analysisText) && /Entwurf/.test(analysisText));
  check('Checkliste gerendert', await page.locator('#checklistArea input[type=checkbox]').count() > 0);
  // Fallback-Hinweis: ungültiger Link für gewählte Quelle → klare Fehlermeldung
  await page.selectOption('#sourceSelect', 'ted');
  await page.fill('#simapUrl', 'https://www.simap.ch/show?entity=1');
  await page.click('#tenderForm button[type=submit]');
  await page.waitForFunction(() => !document.querySelector('#tenderError').hidden);
  check('Fallback-/Fehlerhinweis bei falscher Quelle', (await page.locator('#tenderError').innerText()).includes('ted.europa.eu'));
  // Fristen
  await page.fill('#dlSubmit', '2027-02-15'); await page.fill('#dlQuestion', '2027-02-08');
  await page.click('#deadlineForm button[type=submit]');
  await page.waitForSelector('#deadlineList li');
  check('Fristen gespeichert', (await page.locator('#deadlineList').innerText()).includes('2027-02-15'));
  // Referenz + Offerte
  await page.fill('#refTitle', 'Strassenbeleuchtung Gemeinde X');
  await page.fill('#refClient', 'Gemeinde X'); await page.fill('#refYear', '2024');
  await page.fill('#refDesc', 'Wartung 40 Laternen.');
  await page.click('#refForm button[type=submit]');
  await page.waitForSelector('#refList .ref-card');
  await page.check('#refList input[type=checkbox]');
  await page.click('#toOfferBtn');
  await page.waitForSelector('#offerArea pre');
  check('Offerte-Entwurf enthält Referenz', (await page.locator('#offerArea').innerText()).includes('Strassenbeleuchtung Gemeinde X'));
  check('Freemium-Zähler pro Konto sichtbar', (await page.locator('#counterLine').innerText()).includes('pro Konto'));
  await page.screenshot({ path: 'shots/desktop.png', fullPage: true });

  // Konto: Registrierung, Abo-Status, Abonnieren ohne Keys → Live-Zahlungslink
  await page.goto(BASE + '#konto', { waitUntil: 'networkidle' });
  await page.fill('#regEmail', 'e2e@test.ch');
  await page.fill('#regPassword', 'passwort-1');
  await page.click('#registerForm button[type=submit]');
  await page.waitForFunction(() => document.querySelector('#accountEmail').textContent.includes('e2e@test.ch'), null, { timeout: 10000 });
  check('Registrierung meldet Konto an', (await page.locator('#accountEmail').innerText()).includes('e2e@test.ch'));
  check('Abo-Status inaktiv', (await page.locator('#subscriptionBadge').innerText()).includes('inaktiv'));
  check('Zähler pro Konto nach Registrierung', (await page.locator('#counterLine').innerText()).includes('0 von 3'));
  check('Abo-Button zeigt CHF-Zahlungslink (Default)', (await page.locator('#subscribeBtn').getAttribute('href')) === 'https://buy.stripe.com/bJe9ASbj1fKD7r87wk2wU0g');
  check('Manuell-geprüft-Hinweis bei fehlenden Keys', (await page.locator('#billingHint').innerText()).includes('manuell geprüft'));
  await page.selectOption('#billingRegion', 'eu');
  await page.waitForFunction(() => document.querySelector('#subscribeBtn').href === 'https://buy.stripe.com/6oUcN4evd1TN4eW7wk2wU0h');
  check('Region EU → EUR-Zahlungslink', (await page.locator('#subscribeBtn').getAttribute('href')) === 'https://buy.stripe.com/6oUcN4evd1TN4eW7wk2wU0h');
  await page.selectOption('#billingRegion', 'ch');
  await page.waitForFunction(() => document.querySelector('#subscribeBtn').href === 'https://buy.stripe.com/bJe9ASbj1fKD7r87wk2wU0g');
  check('Region CH → CHF-Zahlungslink', (await page.locator('#subscribeBtn').getAttribute('href')) === 'https://buy.stripe.com/bJe9ASbj1fKD7r87wk2wU0g');
  // Preisbereich: Region-Auswahl wechselt den Direkt-Link
  await page.selectOption('#priceRegion', 'eu');
  await page.waitForFunction(() => document.querySelector('#priceSubscribeLink').href === 'https://buy.stripe.com/6oUcN4evd1TN4eW7wk2wU0h');
  check('Preisbereich EU → EUR-Zahlungslink', (await page.locator('#priceSubscribeLink').getAttribute('href')) === 'https://buy.stripe.com/6oUcN4evd1TN4eW7wk2wU0h');
  await page.click('#logoutBtn');
  await page.waitForFunction(() => document.querySelector('#authArea').hidden === false, null, { timeout: 10000 });
  check('Ausloggen zeigt Login-Formular', await page.locator('#loginForm').isVisible());
  await page.fill('#loginEmail', 'e2e@test.ch');
  await page.fill('#loginPassword', 'passwort-1');
  await page.click('#loginForm button[type=submit]');
  await page.waitForFunction(() => document.querySelector('#accountEmail').textContent.includes('e2e@test.ch'), null, { timeout: 10000 });
  check('Login wiederhergestellt', (await page.locator('#accountEmail').innerText()).includes('e2e@test.ch'));
  await page.screenshot({ path: 'shots/desktop-konto.png', fullPage: true });

  // Mobile + Drawer
  const m = await browser.newPage({ viewport: { width: 390, height: 844 } });
  await m.goto(BASE, { waitUntil: 'networkidle' });
  check('kein horizontaler Overflow (Mobile)', await m.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
  await m.click('#menuBtn');
  check('Drawer öffnet', await m.locator('#mainNav').isVisible());
  await m.click('#mainNav a[href="#fristen"]');
  check('Drawer-Link navigiert', await m.evaluate(() => location.hash === '#fristen'));
  await m.screenshot({ path: 'shots/mobile.png', fullPage: true });
} finally {
  await browser?.close().catch(() => {});
  server.kill();
}
const failed = results.filter(r => !r[1]);
console.log(`\n${results.length - failed.length}/${results.length} Checks bestanden`);
if (failed.length) process.exit(1);
