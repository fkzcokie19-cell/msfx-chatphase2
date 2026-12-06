'use strict';
/**
 * Mengambil screenshot halaman kunci untuk review visual.
 * Jalankan: node tests/integration/screenshot.js [outDir]
 *
 * Firebase & CDN di-stub (sama seperti browser.js), jadi hasilnya
 * merefleksikan layout + panel yang digerakkan data, bukan chart TradingView
 * (iframe eksternal tidak dimuat di lingkungan uji).
 */
const path = require('path');
const fs = require('fs');
const { chromium } = require('playwright');
const { server, PORT } = require('./server');

const BASE = `http://127.0.0.1:${PORT}`;
const OUT = process.argv[2] || path.join(__dirname, '..', '..', 'docs', 'screenshots');

const MOCK = fs.readFileSync(path.join(__dirname, 'browser.js'), 'utf8')
  .match(/const FIREBASE_MOCK = `([\s\S]*?)`;/)[1];

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  await new Promise((r) => server.listen(PORT, '127.0.0.1', r));
  const browser = await chromium.launch({ args: ['--no-sandbox', '--disable-dev-shm-usage'] });

  async function shoot(label, viewport, pages, opts = {}) {
    const ctx = await browser.newContext({ viewport, deviceScaleFactor: opts.dsr || 2, isMobile: !!opts.mobile, hasTouch: !!opts.mobile });
    const page = await ctx.newPage();
    await page.addInitScript(MOCK);
    await page.route((u) => !u.href.startsWith(BASE), (r) => r.abort());
    await page.goto(BASE + '/index.html', { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(900);
    await page.fill('#loginEmail', 'founder@msfx.test');
    await page.fill('#loginPassword', 'rahasia123');
    await page.click('#loginForm button[type="submit"]');
    await page.waitForSelector('#appRoot', { state: 'visible', timeout: 15000 });
    await page.evaluate(() => {
      const m = document.getElementById('onboardingModal');
      if (m) m.remove();
    });
    for (const p of pages) {
      await page.evaluate((x) => goPage(x), p);
      await page.waitForTimeout(2200); // beri waktu animasi & fetch function
      const file = path.join(OUT, `${label}-${p}.png`);
      await page.screenshot({ path: file, fullPage: !opts.mobile });
      console.log('  ' + path.relative(process.cwd(), file));
    }
    await ctx.close();
  }

  console.log('Desktop 1440x900 — MEMBER (fitur premium terkunci):');
  process.env.MOCK_ROLE = 'member';
  await shoot('member', { width: 1440, height: 900 }, ['signals', 'settings']);

  console.log('Desktop 1440x900 — PREMIUM (terbuka):');
  process.env.MOCK_ROLE = 'premium';
  await shoot('premium', { width: 1440, height: 900 }, ['signals']);

  console.log('Desktop 1440x900:');
  process.env.MOCK_ROLE = 'member';
  await shoot('desktop', { width: 1440, height: 900 }, ['warroom', 'fundamental', 'prediction', 'msfxintel']);
  console.log('iPhone 390x844:');
  await shoot('mobile', { width: 390, height: 844 }, ['warroom'], { mobile: true, dsr: 3 });

  await browser.close();
  await new Promise((r) => server.close(r));
  console.log('\nSelesai → ' + OUT);
})().catch((e) => { console.error(e); process.exit(1); });
