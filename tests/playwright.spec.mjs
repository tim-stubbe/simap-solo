// E2E mit Playwright (chromium aus dem lokalen Playwright-Cache, sonst System-Chromium).
import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import { setTimeout as wait } from 'node:timers/promises';

const PORT = process.env.PORT || 3100;
const BASE = `http://127.0.0.1:${PORT}`;
const server = spawn('node', ['server.js'], { env: { ...process.env, PORT, SIMAP_DEMO: '1' }, stdio: 'pipe' });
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

  // Demo laden
  await page.click('#demoLink');
  await page.waitForSelector('#tenderResult:not([hidden])');
  check('Demo-Tender angezeigt', (await page.locator('#tenderResult').innerText()).includes('Demo'));
  // Analyse
  await page.fill('#skills', 'Zertifizierung, Fachausweis');
  await page.click('#profileForm button[type=submit]');
  await page.waitForSelector('#analysisResult:not([hidden])');
  const analysisText = await page.locator('#analysisResult').innerText();
  check('Analyse GO mit Entwurf-Kennzeichnung', /GO/.test(analysisText) && /Entwurf/.test(analysisText));
  check('Checkliste gerendert', await page.locator('#checklistArea input[type=checkbox]').count() > 0);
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
  check('Freemium-Zähler sichtbar', (await page.locator('#counterLine').innerText()).includes('1 von 3'));
  await page.screenshot({ path: 'shots/desktop.png', fullPage: true });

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
