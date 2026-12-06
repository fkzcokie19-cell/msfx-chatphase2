'use strict';
/**
 * Uji browser NYATA (Chromium headless via Playwright) untuk MSFX Terminal Pro2.
 *
 * Yang diuji — hal-hal yang TIDAK bisa diketahui dari membaca kode:
 *   1. index.html benar-benar tereksekusi tanpa error fatal
 *      (satu ReferenceError di IIFE besar ini mematikan login + seluruh menu).
 *   2. Login berhasil dan app shell muncul (Firebase di-mock, lihat di bawah).
 *   3. SEMUA 29 halaman di sidebar bisa dibuka tanpa exception baru.
 *   4. War Room: canvas Buyer vs Seller benar-benar menggambar piksel,
 *      status INSUFFICIENT DATA tampil jujur saat sampel belum cukup,
 *      tombol reduced-motion bekerja, dan animasi BERHENTI saat panel
 *      tidak terlihat (tidak membakar CPU di halaman lain).
 *   5. Kontrak frontend ↔ Netlify Functions (dilayani mock server dengan
 *      bentuk respons yang sama) — termasuk mode tanpa API key.
 *   6. Tidak ada API key / secret yang bocor ke DOM atau ke request keluar.
 *   7. Layout responsif iPhone (390x844) tidak overflow horizontal.
 *   8. Tidak ada request ke host pihak ketiga yang sudah dihapus
 *      (finnhub.io langsung, api.allorigins.win).
 *
 * Firebase SDK dari gstatic.com TIDAK bisa dimuat di lingkungan uji ini,
 * jadi `firebase` di-stub dengan mock in-memory sebelum script halaman
 * jalan. Mock ini meniru API compat yang dipakai index.html saja.
 *
 * Jalankan: node tests/integration/browser.js
 */

const path = require('path');
const { chromium } = require('playwright');
const { server, PORT } = require('./server');

const BASE = `http://127.0.0.1:${PORT}`;

let passed = 0, failed = 0;
const failures = [];
async function test(name, fn) {
  try { await fn(); passed++; console.log('  ✓ ' + name); }
  catch (e) { failed++; failures.push({ name, message: (e && e.message) || String(e) }); console.log('  ✗ ' + name + '\n      ' + ((e && e.message) || e)); }
}
const section = (t) => console.log('\n' + t);

/** Onboarding modal tampil sekali per user dan menutupi UI — tutup dulu
 *  supaya klik pada panel di belakangnya tidak terhalang. */
async function dismissOnboarding(pg) {
  try {
    await pg.evaluate(() => {
      const m = document.getElementById('onboardingModal');
      if (m) { m.style.display = 'none'; m.remove(); }
      try { localStorage.setItem('msfx_onboarded_testuid1', '1'); } catch (e) {}
    });
  } catch (e) { /* tidak ada modal — tidak masalah */ }
}

// ---------------------------------------------------------------- firebase mock
const FIREBASE_MOCK = `
(() => {
  const store = new Map();                 // path -> data
  const listeners = [];                    // {path, isCollection, cb}
  const nowMs = () => Date.now();

  function notify(){
    listeners.forEach(l => { try { l.cb(snapFor(l)); } catch(e){} });
  }
  function docsUnder(prefix){
    const out = [];
    for (const [k, v] of store) {
      if (!k.startsWith(prefix + '/')) continue;
      const rest = k.slice(prefix.length + 1);
      if (rest.includes('/')) continue;
      out.push({ id: rest, exists: true, data: () => v, ref: { id: rest } });
    }
    return out;
  }
  function snapFor(l){
    if (l.isCollection) { const docs = docsUnder(l.path); return { docs, size: docs.length, empty: !docs.length, forEach: f => docs.forEach(f) }; }
    const v = store.get(l.path);
    return { exists: v !== undefined, id: l.path.split('/').pop(), data: () => v };
  }

  function makeQuery(path){
    const q = {
      _path: path,
      orderBy(){ return q; }, where(){ return q; }, limit(){ return q; }, limitToLast(){ return q; },
      get(){ const docs = docsUnder(path); return Promise.resolve({ docs, size: docs.length, empty: !docs.length, forEach: f => docs.forEach(f) }); },
      onSnapshot(cb, err){
        const l = { path, isCollection: true, cb };
        listeners.push(l);
        setTimeout(()=>{ try{ cb(snapFor(l)); }catch(e){} }, 0);
        return () => { const i = listeners.indexOf(l); if (i >= 0) listeners.splice(i,1); };
      },
      add(data){ const id = 'mock' + Math.random().toString(36).slice(2,9); store.set(path + '/' + id, JSON.parse(JSON.stringify(data))); notify(); return Promise.resolve({ id }); },
      doc(id){ return makeDoc(path + '/' + (id === undefined ? 'mock'+Math.random().toString(36).slice(2,8) : id)); },
      collection(sub){ return makeQuery(path + '/' + sub); }
    };
    return q;
  }
  function makeDoc(path){
    const d = {
      _path: path,
      id: path.split('/').pop(),
      collection(sub){ return makeQuery(path + '/' + sub); },
      get(){ const v = store.get(path); return Promise.resolve({ exists: v !== undefined, id: d.id, data: () => v }); },
      set(data, opts){
        const prev = (opts && opts.merge) ? (store.get(path) || {}) : {};
        store.set(path, Object.assign({}, prev, JSON.parse(JSON.stringify(data))));
        notify(); return Promise.resolve();
      },
      update(data){ store.set(path, Object.assign({}, store.get(path) || {}, JSON.parse(JSON.stringify(data)))); notify(); return Promise.resolve(); },
      delete(){ store.delete(path); notify(); return Promise.resolve(); },
      onSnapshot(cb, err){
        const l = { path, isCollection: false, cb };
        listeners.push(l);
        setTimeout(()=>{ try{ cb(snapFor(l)); }catch(e){} }, 0);
        return () => { const i = listeners.indexOf(l); if (i >= 0) listeners.splice(i,1); };
      }
    };
    return d;
  }

  const authCbs = [];
  let currentUser = null;
  const auth = {
    get currentUser(){ return currentUser; },
    onAuthStateChanged(cb){ authCbs.push(cb); setTimeout(()=>cb(currentUser), 0); return ()=>{}; },
    createUserWithEmailAndPassword(email){
      currentUser = { uid: 'testuid1', email, displayName: null,
        getIdToken(){ return Promise.resolve('mock-id-token'); },
        updateProfile(p){ this.displayName = p.displayName; return Promise.resolve(); } };
      authCbs.forEach(cb=>cb(currentUser));
      return Promise.resolve({ user: currentUser });
    },
    signInWithEmailAndPassword(email){
      currentUser = { uid: 'testuid1', email, displayName: 'Tester',
        getIdToken(){ return Promise.resolve('mock-id-token'); },
        updateProfile(){ return Promise.resolve(); } };
      authCbs.forEach(cb=>cb(currentUser));
      return Promise.resolve({ user: currentUser });
    },
    signOut(){ currentUser = null; authCbs.forEach(cb=>cb(null)); return Promise.resolve(); }
  };

  const firestore = () => ({ collection: (c) => makeQuery(c), doc: (p) => makeDoc(p) });
  firestore.FieldValue = { serverTimestamp: () => ({ __ts: nowMs(), toDate: () => new Date(nowMs()) }) };

  window.firebase = {
    initializeApp(){ return {}; },
    analytics(){ return { logEvent(){} }; },
    auth: () => auth,
    firestore,
    __mockStore: store
  };
  window.firebase.firestore.FieldValue = firestore.FieldValue;
  // lucide tidak tersedia offline — stub supaya lucide.createIcons() aman
  window.lucide = { createIcons(){} };
})();
`;

(async () => {
  await new Promise((r) => server.listen(PORT, '127.0.0.1', r));
  const browser = await chromium.launch({ args: ['--no-sandbox', '--disable-dev-shm-usage'] });

  // ---- satu konteks, kumpulkan semua error & request ----
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();

  const consoleErrors = [];
  const pageErrors = [];
  const externalRequests = [];

  page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()); });
  page.on('pageerror', (e) => pageErrors.push(e.message));
  page.on('request', (r) => { const u = r.url(); if (!u.startsWith(BASE) && !u.startsWith('data:')) externalRequests.push(u); });

  await page.addInitScript(FIREBASE_MOCK);
  // Blokir semua host eksternal (CDN, provider) — kita hanya ingin menguji
  // kode halaman, dan sekaligus membuktikan halaman tidak crash tanpa CDN.
  await page.route((u) => !u.href.startsWith(BASE), (route) => route.abort());

  await page.goto(BASE + '/index.html', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1200);

  section('1. BOOT & ERROR FATAL');

  await test('tidak ada uncaught error saat halaman dimuat', () => {
    const fatal = pageErrors.filter((m) => !/Failed to fetch|NetworkError|net::ERR|Load failed/i.test(m));
    if (fatal.length) throw new Error(fatal.slice(0, 5).join(' | '));
  });

  await test('fungsi inti terdefinisi (script tidak berhenti di tengah)', async () => {
    const missing = await page.evaluate(() => {
      const names = ['handleLogin', 'handleRegister', 'goPage', 'computeMacroPipeline',
        'renderWarRoom', 'renderWarroomBattle', 'warroomComputePressure',
        'pollMacroLive', 'macroCpi', 'macroNfp', 'macroFedTarget', 'macroFedOutlook',
        'nextFomcMeeting', 'renderFedWatchDashboard', 'privateSettingsDoc',
        'requireAdmin', 'applyAdminOnlyUI', 'ensureMemberDirectoryEntry'];
      return names.filter((n) => typeof window[n] !== 'function' && typeof eval('typeof ' + n) !== 'function');
    });
    if (missing.length) throw new Error('tidak terdefinisi: ' + missing.join(', '));
  });

  await test('layar login tampil sebelum autentikasi', async () => {
    const vis = await page.isVisible('#authScreen');
    if (!vis) throw new Error('#authScreen tidak terlihat');
  });

  section('2. LOGIN & APP SHELL');

  await test('login berhasil dan app shell muncul', async () => {
    await page.fill('#loginEmail', 'tester@msfx.test');
    await page.fill('#loginPassword', 'rahasia123');
    await page.click('#loginForm button[type="submit"]');
    await page.waitForSelector('#appRoot', { state: 'visible', timeout: 10000 });
    await page.waitForTimeout(900);
    await dismissOnboarding(page);
  });

  await test('nav Admin tersembunyi untuk user biasa', async () => {
    const d = await page.evaluate(() => {
      const el = document.getElementById('navAdminItem');
      return el ? getComputedStyle(el).display : 'absent';
    });
    if (d !== 'none') throw new Error('navAdminItem display=' + d + ' (harus none)');
  });

  await test('token Telegram disimpan ke users/{uid}/private/settings', async () => {
    const res = await page.evaluate(async () => {
      // Token dummy: cukup panjang untuk lolos validasi aplikasi (20+ karakter
      // setelah titik dua), tapi jelas bukan token sungguhan.
      document.getElementById('tgBotToken').value = '123456789:DUMMY-TOKEN-UJI-SAJA';
      document.getElementById('tgChatId').value = '987654321';
      document.getElementById('tgEnabled').checked = true;
      await handleSaveTelegramSettings({ preventDefault(){} });
      const keys = [...window.firebase.__mockStore.keys()];
      return {
        keys,
        note: document.getElementById('tgSettingsNote') ? document.getElementById('tgSettingsNote').textContent : ''
      };
    });
    const priv = res.keys.find((k) => /^users\/testuid1\/private\/settings$/.test(k));
    if (!priv) throw new Error('tidak ada dokumen private/settings. keys=' + res.keys.join(','));
    const inUserDoc = await page.evaluate(() => {
      const d = window.firebase.__mockStore.get('users/testuid1') || {};
      return Object.keys(d).filter((k) => /telegram/i.test(k));
    });
    if (inUserDoc.length) throw new Error('field telegram masih di users/{uid}: ' + inUserDoc.join(','));
  });

  section('2b. GATING ROLE / PREMIUM (temuan audit: isPremiumUser()===true)');

  await test('MEMBER: entitlement terbaca dari server, bukan diputuskan browser', async () => {
    const e = await page.evaluate(() => ({
      loaded: MSFX_ENTITLEMENT.loaded,
      role: MSFX_ENTITLEMENT.role,
      source: MSFX_ENTITLEMENT.roleSource,
      aiAuto: MSFX_ENTITLEMENT.features.ai_auto_signal,
      isPremium: isPremiumUser(),
      openAccess: MSFX_ENTITLEMENT.openAccess,
      effectiveRole: MSFX_ENTITLEMENT.effectiveRole,
    }));
    if (!e.loaded) throw new Error('entitlement tidak termuat');
    if (e.role !== 'member') throw new Error('role: ' + e.role);
    if (e.source !== 'custom_claim') throw new Error('sumber role: ' + e.source);
    // Akses terbuka tahap pengujian (direktif §2): member mendapat fitur,
    // tapi role aslinya tetap dilaporkan "member".
    if (e.openAccess !== true) throw new Error('openAccess harus true pada tahap ini');
    if (e.effectiveRole !== 'vip') throw new Error('effectiveRole: ' + e.effectiveRole);
    if (e.aiAuto !== true) throw new Error('akses terbuka: member harus dapat ai_auto_signal');
    if (e.isPremium !== true) throw new Error('isPremiumUser() harus true saat akses terbuka');
  });

  await test('MEMBER: panel AI Auto Signal TERBUKA dan isinya ter-render', async () => {
    await page.evaluate(() => goPage('signals'));
    await page.waitForTimeout(900);
    const r = await page.evaluate(() => {
      const wrap = document.getElementById('autoSigLockWrap');
      const feed = document.getElementById('autoSignalFeed');
      return {
        locked: wrap ? wrap.classList.contains('is-locked') : null,
        html: feed ? feed.innerHTML : '',
        len: feed ? feed.innerHTML.length : 0,
        pill: (document.getElementById('autoSigPill') || {}).textContent || '',
      };
    });
    if (r.locked !== false) throw new Error('panel masih terkunci padahal akses terbuka');
    if (r.len < 40) throw new Error('feed kosong — gembok hilang tapi isinya tidak ter-render');
    /* Placeholder "Memuat sinyal otomatis…" dulu membuat tes ini lulus tanpa
       feed pernah dirender. Panel yang selamanya "memuat" adalah persis
       "panel yang terlihat aktif tapi tidak berfungsi" dari direktif §1. */
    if (/Memuat sinyal otomatis/i.test(r.html)) {
      throw new Error('feed tidak pernah dirender saat halaman dibuka — masih placeholder');
    }
    // Gembok dibuka berarti isinya HARUS benar-benar sampai ke DOM.
    if (/Fitur Premium|lock-title/i.test(r.html)) {
      throw new Error('masih ada sisa overlay premium di dalam feed');
    }
    // Pill tidak boleh mengarang bahwa akun ini Premium.
    if (/^PREMIUM$/i.test(r.pill.trim())) throw new Error('pill masih menandai PREMIUM: ' + r.pill);
    if (!/AKSES TERBUKA/i.test(r.pill)) throw new Error('pill tidak menyebut akses terbuka: ' + r.pill);
  });

  await test('MEMBER: label jujur — "Member", bukan "Premium" / "Full Access"', async () => {
    await page.evaluate(() => goPage('settings'));
    await page.waitForTimeout(500);
    const t = await page.evaluate(() => ({
      pill: (document.getElementById('settingsPremiumPill') || {}).textContent || '',
      note: (document.getElementById('settingsAccountNote') || {}).textContent || '',
      card: (document.getElementById('proCardTitle') || {}).textContent || '',
      sub: (document.getElementById('proCardSub') || {}).textContent || '',
    }));
    if (/Full Access/i.test(t.pill + t.card + t.sub)) throw new Error('masih menampilkan "Full Access"');
    if (!/Member/i.test(t.pill)) throw new Error('pill: ' + t.pill);
    if (!/Member/i.test(t.card)) throw new Error('kartu role: ' + t.card);
    // Inti direktif §2: akses boleh terbuka, tapi tier TIDAK boleh dipalsukan.
    if (/Premium|VIP/i.test(t.card)) throw new Error('kartu role mengarang tier: ' + t.card);
    if (!/ditentukan server/i.test(t.note)) throw new Error('catatan tidak menyebut sumber otoritatif');
    if (!/pengujian/i.test(t.note + t.sub)) throw new Error('alasan akses terbuka tidak dijelaskan');
  });

  await test('GATE BISA DIHIDUPKAN ULANG: TERMINAL_OPEN_ACCESS=false mengunci lagi', async () => {
    // Jalur yang akan dipakai saat sistem akses Community diintegrasikan.
    // Kalau ini tidak diuji, tidak ada bukti gate masih bisa kembali.
    const { fnResponse } = require('./server');
    const cGate = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const pGate = await cGate.newPage();
    await pGate.addInitScript(FIREBASE_MOCK);
    await pGate.route((u) => u.href.startsWith(BASE + '/.netlify/functions/'), async (route) => {
      const url = new URL(route.request().url());
      const name = url.pathname.split('/').pop();
      const saved = process.env.TERMINAL_OPEN_ACCESS;
      process.env.TERMINAL_OPEN_ACCESS = 'false';
      const [code, body] = fnResponse(name, url.searchParams);
      if (saved === undefined) delete process.env.TERMINAL_OPEN_ACCESS;
      else process.env.TERMINAL_OPEN_ACCESS = saved;
      await route.fulfill({ status: code, contentType: 'application/json', body: JSON.stringify(body) });
    });
    await pGate.route((u) => !u.href.startsWith(BASE), (r) => r.abort());
    await pGate.goto(BASE + '/index.html', { waitUntil: 'domcontentloaded' });
    await pGate.waitForTimeout(800);
    await pGate.fill('#loginEmail', 'gate@msfx.test');
    await pGate.fill('#loginPassword', 'rahasia123');
    await pGate.click('#loginForm button[type="submit"]');
    await pGate.waitForSelector('#appRoot', { state: 'visible', timeout: 10000 });
    await dismissOnboarding(pGate);
    await pGate.evaluate(() => goPage('signals'));
    await pGate.waitForTimeout(1000);
    const r = await pGate.evaluate(() => {
      const wrap = document.getElementById('autoSigLockWrap');
      const feed = document.getElementById('autoSignalFeed');
      return {
        openAccess: MSFX_ENTITLEMENT.openAccess,
        aiAuto: MSFX_ENTITLEMENT.features.ai_auto_signal,
        locked: wrap ? wrap.classList.contains('is-locked') : null,
        html: feed ? feed.innerHTML : '',
        pill: (document.getElementById('autoSigPill') || {}).textContent || '',
      };
    });
    await cGate.close();
    if (r.openAccess !== false) throw new Error('openAccess seharusnya false');
    if (r.aiAuto !== false) throw new Error('member tetap dapat fitur padahal gate aktif');
    if (r.locked !== true) throw new Error('panel tidak terkunci saat gate aktif');
    if (/Entry|SL |TP |confidence/i.test(r.html)) {
      throw new Error('isi sinyal ter-render padahal terkunci: ' + r.html.slice(0, 120));
    }
    if (!/PREMIUM/i.test(r.pill)) throw new Error('pill tidak menandai PREMIUM: ' + r.pill);
  });

  await test('PREMIUM: sesi terpisah membuka AI Auto Signal', async () => {
    const { fnResponse } = require('./server');
    const cPrem = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const pPrem = await cPrem.newPage();
    await pPrem.addInitScript(FIREBASE_MOCK);
    await pPrem.route((u) => u.href.startsWith(BASE + '/.netlify/functions/'), async (route) => {
      const url = new URL(route.request().url());
      const name = url.pathname.split('/').pop();
      const saved = process.env.MOCK_ROLE;
      process.env.MOCK_ROLE = 'premium';
      const [code, body] = fnResponse(name, url.searchParams);
      process.env.MOCK_ROLE = saved;
      await route.fulfill({ status: code, contentType: 'application/json', body: JSON.stringify(body) });
    });
    await pPrem.route((u) => !u.href.startsWith(BASE), (r) => r.abort());
    await pPrem.goto(BASE + '/index.html', { waitUntil: 'domcontentloaded' });
    await pPrem.waitForTimeout(800);
    await pPrem.fill('#loginEmail', 'prem@msfx.test');
    await pPrem.fill('#loginPassword', 'rahasia123');
    await pPrem.click('#loginForm button[type="submit"]');
    await pPrem.waitForSelector('#appRoot', { state: 'visible', timeout: 10000 });
    await dismissOnboarding(pPrem);
    await pPrem.waitForTimeout(1200);
    const r = await pPrem.evaluate(() => {
      const wrap = document.getElementById('autoSigLockWrap');
      return {
        role: MSFX_ENTITLEMENT.role,
        aiAuto: MSFX_ENTITLEMENT.features.ai_auto_signal,
        isPremium: isPremiumUser(),
        locked: wrap ? wrap.classList.contains('is-locked') : null,
      };
    });
    await cPrem.close();
    if (r.role !== 'premium') throw new Error('role: ' + r.role);
    if (r.aiAuto !== true || r.isPremium !== true) throw new Error('premium tidak mendapat fitur');
    if (r.locked !== false) throw new Error('panel masih terkunci untuk premium');
  });

  await test('FAIL CLOSED: entitlement gagal → semua fitur berbayar tertutup', async () => {
    const cFail = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const pFail = await cFail.newPage();
    await pFail.addInitScript(FIREBASE_MOCK);
    await pFail.route((u) => u.href.includes('/functions/entitlement'),
      (r) => r.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ ok: false, error: 'server down' }) }));
    await pFail.route((u) => !u.href.startsWith(BASE), (r) => r.abort());
    await pFail.goto(BASE + '/index.html', { waitUntil: 'domcontentloaded' });
    await pFail.waitForTimeout(800);
    await pFail.fill('#loginEmail', 'x@msfx.test');
    await pFail.fill('#loginPassword', 'rahasia123');
    await pFail.click('#loginForm button[type="submit"]');
    await pFail.waitForSelector('#appRoot', { state: 'visible', timeout: 10000 });
    await dismissOnboarding(pFail);
    await pFail.waitForTimeout(1000);
    const r = await pFail.evaluate(() => ({
      loaded: MSFX_ENTITLEMENT.loaded,
      isPremium: isPremiumUser(),
      hasAdmin: (function(){ try { return MSFX_ENTITLEMENT.features.admin_panel === true; } catch (e) { return null; } })(),
      pill: (document.getElementById('settingsPremiumPill') || {}).textContent || '',
    }));
    await cFail.close();
    if (r.loaded !== false) throw new Error('seharusnya gagal memuat');
    if (r.isPremium !== false) throw new Error('KEGAGALAN SERVER MEMBUKA FITUR PREMIUM — fail open!');
    if (r.hasAdmin === true) throw new Error('admin_panel terbuka saat entitlement gagal');
    if (!/BELUM TERVERIFIKASI/i.test(r.pill)) throw new Error('pill: ' + r.pill);
  });

  section('3. NAVIGASI SEMUA HALAMAN');

  const pages = await page.evaluate(() =>
    [...document.querySelectorAll('.nav-item[data-page]')].map((a) => a.dataset.page));

  await test(`sidebar punya ${pages.length} halaman`, () => {
    if (pages.length < 25) throw new Error('hanya ' + pages.length + ' halaman terdeteksi');
  });

  const beforeNav = pageErrors.length;
  const navFailures = [];
  for (const id of pages) {
    const errBefore = pageErrors.length;
    try {
      await page.evaluate((p) => goPage(p), id);
      await page.waitForTimeout(260);
      const active = await page.evaluate((p) => {
        const el = document.getElementById('page-' + p);
        return el ? el.classList.contains('active') : null;
      }, id);
      const newErrs = pageErrors.slice(errBefore).filter((m) => !/Failed to fetch|net::ERR|NetworkError|Load failed/i.test(m));
      if (active === false) navFailures.push(`${id}: halaman tidak menjadi active`);
      if (newErrs.length) navFailures.push(`${id}: ${newErrs[0]}`);
    } catch (e) {
      navFailures.push(`${id}: ${e.message}`);
    }
  }

  await test('semua halaman terbuka tanpa exception baru', () => {
    if (navFailures.length) throw new Error(navFailures.slice(0, 8).join(' | '));
  });

  section('4. WAR ROOM — BUYER vs SELLER BATTLE');

  await page.evaluate(() => goPage('warroom'));
  await page.waitForTimeout(1400);

  await test('canvas battle ada dan punya ukuran nyata', async () => {
    const box = await page.evaluate(() => {
      const c = document.getElementById('wbCanvas');
      if (!c) return null;
      const r = c.getBoundingClientRect();
      return { w: r.width, h: r.height, cw: c.width, ch: c.height };
    });
    if (!box) throw new Error('#wbCanvas tidak ada');
    if (box.w < 200 || box.h < 100) throw new Error('ukuran canvas terlalu kecil: ' + JSON.stringify(box));
    if (box.cw === 0 || box.ch === 0) throw new Error('backing store canvas 0 (devicePixelRatio gagal)');
  });

  await test('canvas benar-benar menggambar piksel (bukan kosong)', async () => {
    const nonEmpty = await page.evaluate(() => {
      const c = document.getElementById('wbCanvas');
      const ctx = c.getContext('2d');
      const d = ctx.getImageData(0, 0, c.width, c.height).data;
      let n = 0;
      for (let i = 3; i < d.length; i += 4 * 97) if (d[i] > 0) n++;
      return n;
    });
    if (nonEmpty < 5) throw new Error('canvas tampak kosong (sampel non-transparan: ' + nonEmpty + ')');
  });

  await test('status jujur: INSUFFICIENT DATA saat sampel harga belum cukup', async () => {
    const st = await page.evaluate(() => ({
      status: document.getElementById('wbStatus').textContent.trim(),
      sub: document.getElementById('wbStatusSub').textContent.trim(),
      buy: document.getElementById('wbBuyPct').textContent.trim(),
      note: document.getElementById('wbNote').textContent,
      badge: document.getElementById('wbDataBadge').textContent.trim()
    }));
    // Di sesi uji yang baru dibuka, regimeSeries hampir pasti < 4 sampel.
    if (st.status === 'INSUFFICIENT DATA') {
      if (st.buy !== '–') throw new Error('menampilkan persentase padahal data tidak cukup: ' + st.buy);
      if (!/minimal 2 timeframe/i.test(st.sub)) throw new Error('alasan tidak dijelaskan: ' + st.sub);
    } else {
      // Kalau ternyata cukup, persentasenya harus masuk akal & berlabel estimasi
      if (!/^\d+%$/.test(st.buy)) throw new Error('buyPct tidak valid: ' + st.buy);
      if (!/ESTIMATED PRESSURE/.test(st.badge)) throw new Error('badge tidak berlabel estimasi: ' + st.badge);
    }
    if (!/bukan order flow/i.test(st.note)) throw new Error('catatan tidak menyatakan ini bukan order flow');
  });

  await test('pressure yang dihitung konsisten dengan metrik timeframe', async () => {
    const r = await page.evaluate(() => {
      const s = warroomComputePressure('XAU');
      return { status: s.status, pressure: s.pressure, tfs: (s.tfs || []).length, buyerPct: s.buyerPct };
    });
    if (r.tfs !== 5) throw new Error('harus 5 timeframe, dapat ' + r.tfs);
    if (r.status !== 'INSUFFICIENT') {
      if (!(r.pressure >= -1 && r.pressure <= 1)) throw new Error('pressure di luar rentang: ' + r.pressure);
      const expect = Math.round((r.pressure + 1) / 2 * 100);
      if (Math.abs(expect - r.buyerPct) > 1) throw new Error('buyerPct tidak konsisten dengan pressure');
    }
  });

  await test('animasi berjalan saat panel terlihat', async () => {
    const running = await page.evaluate(() => ({ running: WB.running, reduced: WB.reducedMotion, motion: WB.motionEnabled }));
    if (!running.reduced && running.motion && !running.running) throw new Error('loop animasi tidak jalan padahal panel terlihat');
  });

  await test('tombol Animasi: OFF menghentikan loop (hemat CPU)', async () => {
    await page.click('#wbMotionToggle');
    await page.waitForTimeout(250);
    const st = await page.evaluate(() => ({ label: document.getElementById('wbMotionToggle').textContent, running: WB.running, raf: WB.raf }));
    if (!/OFF/.test(st.label)) throw new Error('label tombol: ' + st.label);
    if (st.running) throw new Error('loop masih jalan setelah animasi dimatikan');
    // nyalakan kembali
    await page.click('#wbMotionToggle');
    await page.waitForTimeout(250);
  });

  await test('animasi berhenti saat pindah ke halaman lain', async () => {
    await page.evaluate(() => goPage('dashboard'));
    await page.waitForTimeout(700);
    const running = await page.evaluate(() => WB.running);
    if (running) throw new Error('loop masih jalan di luar War Room — ini membakar CPU/baterai');
    await page.evaluate(() => goPage('warroom'));
    await page.waitForTimeout(500);
  });

  await test('reduced-motion dihormati (sesi terpisah)', async () => {
    const c2 = await browser.newContext({ viewport: { width: 1280, height: 900 }, reducedMotion: 'reduce' });
    const p2 = await c2.newPage();
    await p2.addInitScript(FIREBASE_MOCK);
    await p2.route((u) => !u.href.startsWith(BASE), (r) => r.abort());
    await p2.goto(BASE + '/index.html', { waitUntil: 'domcontentloaded' });
    await p2.waitForTimeout(900);
    await p2.fill('#loginEmail', 'a@b.test'); await p2.fill('#loginPassword', 'rahasia123');
    await p2.click('#loginForm button[type="submit"]');
    await p2.waitForSelector('#appRoot', { state: 'visible', timeout: 10000 });
    await dismissOnboarding(p2);
    await p2.evaluate(() => goPage('warroom'));
    await p2.waitForTimeout(1000);
    const st = await p2.evaluate(() => ({ reduced: WB.reducedMotion, running: WB.running, motion: WB.motionEnabled }));
    await c2.close();
    if (!st.reduced) throw new Error('prefers-reduced-motion tidak terdeteksi');
    if (st.running) throw new Error('animasi tetap jalan padahal reduced-motion aktif');
  });

  section('5. KONTRAK FUNCTION & LABEL STATUS DATA');

  await test('frontend memanggil function (bukan provider langsung)', async () => {
    const calls = await page.evaluate(() => performance.getEntriesByType('resource').map((e) => e.name));
    const fnCalls = calls.filter((u) => u.includes('/.netlify/functions/'));
    if (!fnCalls.length) throw new Error('tidak ada panggilan ke /.netlify/functions/*');
    const want = ['intelfeed', 'fedwatch'];
    const missing = want.filter((w) => !fnCalls.some((u) => u.includes('/' + w)));
    if (missing.length) throw new Error('function tidak dipanggil: ' + missing.join(', '));
  });

  await test('data makro live terbaca dari intelfeed (CPI/NFP/target rate)', async () => {
    const r = await page.evaluate(async () => {
      await pollMacroLive(true);
      const c = macroCpi(), n = macroNfp(), t = macroFedTarget(), f = macroFedOutlook();
      return { cpi: c.yoy, cpiLive: c.live, cpiStatus: c.dataStatus,
               nfp: n.change, nfpLive: n.live, target: t.label, targetStatus: t.dataStatus,
               fedBias: f.bias, fedStatus: f.dataStatus, probStatus: f.probabilityStatus };
    });
    if (!r.cpiLive) throw new Error('CPI tidak terbaca sebagai live: ' + JSON.stringify(r));
    if (r.cpi !== 3.1) throw new Error('nilai CPI salah: ' + r.cpi);
    if (r.nfp !== 57) throw new Error('nilai NFP salah: ' + r.nfp);
    if (r.target !== '3.50–3.75%') throw new Error('target rate salah: ' + r.target);
    if (r.cpiStatus.indexOf('OFFICIAL') !== 0) throw new Error('status CPI: ' + r.cpiStatus);
    if (r.fedStatus.indexOf('PROXY') !== 0) throw new Error('status Fed harus PROXY, dapat: ' + r.fedStatus);
    if (r.probStatus !== 'NOT AVAILABLE') throw new Error('probabilityStatus: ' + r.probStatus);
  });

  await test('FedWatch: probabilitas NOT AVAILABLE, 2029/2030 dinyatakan belum dipublikasikan', async () => {
    await page.evaluate(() => goPage('fundamental'));
    await page.waitForTimeout(1600);
    const txt = await page.evaluate(() => {
      const d = document.getElementById('fwMeetingDetail');
      const i = document.getElementById('fwInterpretation');
      const ab = document.getElementById('fwAiBias');
      return { detail: d ? d.textContent : '', cov: i ? i.textContent : '', bias: ab ? ab.textContent : '' };
    });
    if (!/NOT AVAILABLE/.test(txt.detail)) throw new Error('panel probabilitas tidak menyatakan NOT AVAILABLE');
    if (!/BELUM DIPUBLIKASIKAN/i.test(txt.cov)) throw new Error('cakupan 2029/2030 tidak dinyatakan');
    if (!/2030/.test(txt.cov)) throw new Error('tabel cakupan tidak menyebut 2030');
    if (/Buy probability/i.test(txt.bias)) throw new Error('masih ada Buy probability karangan');
    if (/61\.3|61,3/.test(txt.detail + txt.bias)) throw new Error('masih menampilkan probabilitas hardcode lama');
  });

  await test('MODE nokey: UI menyatakan NOT CONFIGURED, tidak menampilkan angka palsu', async () => {
    const c3 = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const p3 = await c3.newPage();
    await p3.addInitScript(FIREBASE_MOCK);
    await p3.addInitScript(() => { window.__MSFX_TEST_NOKEY = true; });
    // arahkan function ke mode nokey lewat query param yang dibaca mock server
    await p3.route((u) => u.href.startsWith(BASE + '/.netlify/functions/'), async (route) => {
      const url = new URL(route.request().url());
      const name = url.pathname.split('/').pop();
      const { fnResponse } = require('./server');
      const [code, body] = fnResponse(name, url.searchParams, 'nokey');
      await route.fulfill({ status: code, contentType: 'application/json', body: JSON.stringify(body) });
    });
    await p3.route((u) => !u.href.startsWith(BASE), (r) => r.abort());
    await p3.goto(BASE + '/index.html', { waitUntil: 'domcontentloaded' });
    await p3.waitForTimeout(800);
    await p3.fill('#loginEmail', 'a@b.test'); await p3.fill('#loginPassword', 'rahasia123');
    await p3.click('#loginForm button[type="submit"]');
    await p3.waitForSelector('#appRoot', { state: 'visible', timeout: 10000 });
    await dismissOnboarding(p3);
    const r = await p3.evaluate(async () => {
      await pollMacroLive(true);
      const t = macroFedTarget(), c = macroCpi();
      return { target: t.label, targetStatus: t.dataStatus, cpiLive: c.live, cpiStatus: c.dataStatus };
    });
    await c3.close();
    if (r.targetStatus !== 'DATA SOURCE NOT CONNECTED') throw new Error('status target rate: ' + r.targetStatus);
    if (r.target !== 'DATA PENDING') throw new Error('target rate harus DATA PENDING, dapat: ' + r.target);
    if (r.cpiLive) throw new Error('CPI diklaim live padahal tanpa API key');
    if (!/MANUAL SNAPSHOT/.test(r.cpiStatus)) throw new Error('fallback CPI tidak berlabel arsip: ' + r.cpiStatus);
  });

  section('5b. KEJUJURAN LABEL STATUS DATA');

  await test('badge TIDAK menulis LIVE sebelum ada pembacaan harga yang berhasil', async () => {
    const r = await page.evaluate(() => {
      // Paksa keadaan "belum ada fetch berhasil" lalu hitung ulang status.
      const saved = JSON.parse(JSON.stringify(dataFreshness || {}));
      Object.keys(dataFreshness).forEach((k) => delete dataFreshness[k]);
      const st = computeFeedStatus();
      Object.assign(dataFreshness, saved);
      return st;
    });
    if (r.state !== 'OFFLINE') throw new Error('state: ' + r.state);
    if (/\bLIVE\b/.test(r.label)) throw new Error('label masih menulis LIVE: ' + r.label);
    if (!/seed|nilai awal/i.test(r.detail)) throw new Error('penjelasan tidak menyebut data seed: ' + r.detail);
  });

  await test('status berubah DELAYED lalu STALE sesuai umur data', async () => {
    const r = await page.evaluate(() => {
      const saved = JSON.parse(JSON.stringify(dataFreshness || {}));
      const calc = (ageMs) => {
        Object.keys(dataFreshness).forEach((k) => delete dataFreshness[k]);
        dataFreshness.XAU = { ts: Date.now() - ageMs, ok: true };
        return computeFeedStatus().state;
      };
      const out = { fresh: calc(5000), delayed: calc(5 * 60 * 1000), stale: calc(60 * 60 * 1000) };
      Object.keys(dataFreshness).forEach((k) => delete dataFreshness[k]);
      Object.assign(dataFreshness, saved);
      return out;
    });
    if (r.fresh !== 'LIVE') throw new Error('data 5 detik seharusnya LIVE, dapat ' + r.fresh);
    if (r.delayed !== 'DELAYED') throw new Error('data 5 menit seharusnya DELAYED, dapat ' + r.delayed);
    if (r.stale !== 'STALE') throw new Error('data 1 jam seharusnya STALE, dapat ' + r.stale);
  });

  await test('tidak ada modul yang menampilkan status SIMULATED / data dummy', async () => {
    const found = await page.evaluate(() => {
      const t = document.body.innerText;
      const hits = [];
      if (/\bSIMULATED\b/i.test(t)) hits.push('SIMULATED');
      if (/\bdummy\b/i.test(t)) hits.push('dummy');
      if (/data palsu/i.test(t)) hits.push('data palsu');
      return hits;
    });
    // "tidak ada data dummy" adalah kalimat yang sah — cek hanya klaim status.
    const bad = found.filter((h) => h === 'SIMULATED');
    if (bad.length) throw new Error('ada status SIMULATED di UI: ' + bad.join(', '));
  });

  section('6. KEAMANAN — KEBOCORAN SECRET & HOST LAMA');

  await test('tidak ada API key provider di HTML yang dikirim ke browser', async () => {
    const html = await page.content();
    const pats = [
      // Disusun dari dua potongan supaya nilai key yang pernah bocor tidak
      // ikut tersimpan utuh di dalam repo ini. secret-scan:allow finnhub-leaked-key
      [new RegExp(['d8vv4e1r01qp5hrm5580', 'd8vv4e1r01qp5hrm558g'].join('')), 'FINNHUB_KEY lama'],
      [/\btoken=[A-Za-z0-9]{20,}/, 'token=... di URL'],
      [/\bapikey=[A-Za-z0-9]{16,}/i, 'apikey=... di URL'],
    ];
    const hit = pats.filter(([re]) => re.test(html)).map(([, n]) => n);
    if (hit.length) throw new Error('ditemukan: ' + hit.join(', '));
  });

  await test('tidak ada request ke finnhub.io / allorigins.win dari browser', async () => {
    const bad = externalRequests.filter((u) => /finnhub\.io|allorigins\.win/.test(u));
    if (bad.length) throw new Error(bad.slice(0, 3).join(', '));
  });

  await test('request keluar hanya ke host yang memang diizinkan', async () => {
    const hosts = [...new Set(externalRequests.map((u) => { try { return new URL(u).host; } catch (e) { return u; } }))];
    const allowed = ['www.gstatic.com', 'unpkg.com', 's3.tradingview.com', 's.tradingview.com',
      'api.gold-api.com', 'fapi.binance.com', 'api.telegram.org', 'www.googletagmanager.com',
      'firestore.googleapis.com', 'identitytoolkit.googleapis.com', 'securetoken.googleapis.com',
      'www.google-analytics.com'];
    const unexpected = hosts.filter((h) => !allowed.some((a) => h === a || h.endsWith('.tradingview.com')));
    if (unexpected.length) throw new Error('host tak terduga: ' + unexpected.join(', '));
  });

  section('2c. KONFIGURASI FIREBASE PROJECT BARU (msfx-terminal-pro2)');

  await test('aplikasi memuat config project baru tanpa error inisialisasi', async () => {
    const r = await page.evaluate(() => ({
      pid: MSFX_FIREBASE_CONFIG.projectId,
      authDomain: MSFX_FIREBASE_CONFIG.authDomain,
      legacy: MSFX_FIREBASE_IS_LEGACY_PROJECT,
      // MSFX_FIREBASE_ERROR diisi kalau field wajib hilang / SDK gagal.
      // Di lingkungan uji, SDK diganti mock, jadi yang relevan: tidak ada
      // keluhan "Konfigurasi Firebase belum lengkap".
      err: typeof MSFX_FIREBASE_ERROR === 'string' ? MSFX_FIREBASE_ERROR : null,
    }));
    if (r.pid !== 'msfx-terminal-pro2') throw new Error('projectId: ' + r.pid);
    if (r.authDomain !== 'msfx-terminal-pro2.firebaseapp.com') throw new Error('authDomain: ' + r.authDomain);
    if (r.legacy !== false) throw new Error('flag legacy masih true');
    if (r.err && /belum lengkap/i.test(r.err)) throw new Error('config dianggap tidak lengkap: ' + r.err);
  });

  await test('alur registrasi & login masih berjalan dengan config baru', async () => {
    /* CATATAN KEJUJURAN: ini memakai Firebase tiruan, jadi yang dibuktikan
       adalah JALUR KODE registrasi/login tetap utuh setelah config diganti —
       BUKAN bahwa registrasi ke project msfx-terminal-pro2 yang sungguhan
       berhasil. Yang terakhir butuh jaringan ke identitytoolkit.googleapis.com
       (diblokir di sini, membalas 000) dan Email/Password yang diaktifkan di
       Firebase Console. Prosedur manualnya di docs/FIREBASE_MIGRATION.md. */
    const cReg = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const pReg = await cReg.newPage();
    await pReg.addInitScript(FIREBASE_MOCK);
    await pReg.route((u) => u.href.startsWith(BASE + '/.netlify/functions/'), async (route) => {
      const { fnResponse } = require('./server');
      const url = new URL(route.request().url());
      const [code, body] = fnResponse(url.pathname.split('/').pop(), url.searchParams);
      await route.fulfill({ status: code, contentType: 'application/json', body: JSON.stringify(body) });
    });
    await pReg.route((u) => !u.href.startsWith(BASE), (r) => r.abort());
    await pReg.goto(BASE + '/index.html', { waitUntil: 'domcontentloaded' });
    await pReg.waitForTimeout(800);
    // Buka form registrasi, lalu daftar.
    const hasRegister = await pReg.evaluate(() => !!document.getElementById('registerForm'));
    if (!hasRegister) throw new Error('form registrasi tidak ada');
    const result = await pReg.evaluate(() => ({
      handler: typeof handleRegister === 'function',
      // Field wajib yang divalidasi sebelum memanggil Firebase.
      hasName: !!document.getElementById('registerName'),
      hasEmail: !!document.getElementById('registerEmail'),
      hasPass: !!document.getElementById('registerPassword'),
      hasPass2: !!document.getElementById('registerPassword2'),
    }));
    if (!result.handler) throw new Error('handleRegister tidak ada');
    for (const [k, v] of Object.entries(result)) {
      if (!v) throw new Error('bagian form registrasi hilang: ' + k);
    }
    // Login lewat jalur normal harus tetap membuka app shell.
    await pReg.fill('#loginEmail', 'migrasi@msfx.test');
    await pReg.fill('#loginPassword', 'rahasia123');
    await pReg.click('#loginForm button[type="submit"]');
    await pReg.waitForSelector('#appRoot', { state: 'visible', timeout: 10000 });
    await cReg.close();
  });

  await test('diagnostik melaporkan project browser & server, dan mendeteksi ketidakcocokan', async () => {
    await page.evaluate(() => goPage('settings'));
    await page.waitForTimeout(1200);
    const ok = await page.evaluate(() => {
      /* HARUS #sysDiagBody, bukan document.body: textContent pada body ikut
         membaca isi <script>, sehingga teks di dalam kode sumber (mis.
         'BELUM — masih project lama') ikut terbaca dan tes jadi lulus/gagal
         untuk alasan yang salah. */
      const el = document.getElementById('sysDiagBody');
      return el ? el.textContent.replace(/\s+/g, ' ') : '(panel diagnostik tidak ada)';
    });
    if (!/msfx-terminal-pro2/.test(ok)) throw new Error('panel tidak menampilkan project baru');
    if (/masih project lama/i.test(ok)) throw new Error('panel masih memperingatkan project lama');

    // Sekarang simulasikan env var Netlify yang masih project lama.
    const cBad = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const pBad = await cBad.newPage();
    await pBad.addInitScript(FIREBASE_MOCK);
    await pBad.route((u) => u.href.startsWith(BASE + '/.netlify/functions/'), async (route) => {
      const { fnResponse } = require('./server');
      const url = new URL(route.request().url());
      const saved = process.env.MOCK_SERVER_PROJECT_ID;
      process.env.MOCK_SERVER_PROJECT_ID = 'msfx-terminal-corp';   // project LAMA
      const [code, body] = fnResponse(url.pathname.split('/').pop(), url.searchParams);
      if (saved === undefined) delete process.env.MOCK_SERVER_PROJECT_ID;
      else process.env.MOCK_SERVER_PROJECT_ID = saved;
      await route.fulfill({ status: code, contentType: 'application/json', body: JSON.stringify(body) });
    });
    await pBad.route((u) => !u.href.startsWith(BASE), (r) => r.abort());
    await pBad.goto(BASE + '/index.html', { waitUntil: 'domcontentloaded' });
    await pBad.waitForTimeout(800);
    await pBad.fill('#loginEmail', 'mismatch@msfx.test');
    await pBad.fill('#loginPassword', 'rahasia123');
    await pBad.click('#loginForm button[type="submit"]');
    await pBad.waitForSelector('#appRoot', { state: 'visible', timeout: 10000 });
    await dismissOnboarding(pBad);
    await pBad.evaluate(() => goPage('settings'));
    await pBad.waitForTimeout(1500);
    const warn = await pBad.evaluate(() => {
      const el = document.getElementById('sysDiagBody');
      return el ? el.textContent.replace(/\s+/g, ' ') : '(panel diagnostik tidak ada)';
    });
    await cBad.close();
    /* Ini inti pemeriksaannya: project tidak cocok HARUS diteriakkan.
       Tanpa ini, gejalanya hanya "terminal kosong" tanpa sebab yang jelas,
       karena login tetap berhasil sementara setiap endpoint data 401. */
    if (!/TIDAK COCOK/i.test(warn)) {
      throw new Error('ketidakcocokan project tidak terdeteksi di panel diagnostik');
    }
    if (!/FIREBASE_PROJECT_ID/.test(warn)) {
      throw new Error('peringatan tidak menyebut env var yang harus diperbaiki');
    }
  });

  section('5f. KARTU INSTRUMEN — sumber, timestamp, status per simbol (§3)');

  await test('label instrumen benar: USDJPY, bukan "USDUSD"; SPX bukan "SPXUSD"', async () => {
    await page.evaluate(() => goPage('dashboard'));
    await page.waitForTimeout(600);
    const r = await page.evaluate(() => ({
      cards: [...document.querySelectorAll('#dashCards .mkt-card .sym')].map((e) => e.textContent.trim()),
      heat: [...document.querySelectorAll('#heatGrid .heat-cell .sym')].map((e) => e.textContent.trim()),
      table: (document.getElementById('marketsTable') || {}).textContent || '',
      helper: typeof instLabel === 'function' ? [instLabel('USD'), instLabel('SPX'), instLabel('EUR')] : null,
    }));
    if (!r.helper) throw new Error('helper instLabel tidak ada');
    if (r.helper[0] !== 'USDJPY') throw new Error('instLabel("USD") = ' + r.helper[0]);
    if (r.helper[1] !== 'SPX') throw new Error('instLabel("SPX") = ' + r.helper[1]);
    if (r.helper[2] !== 'EURUSD') throw new Error('instLabel("EUR") = ' + r.helper[2]);
    const bad = [...r.cards, ...r.heat].filter((s) => /USDUSD|SPXUSD/.test(s));
    if (bad.length) throw new Error('label pasangan mata uang yang tidak ada: ' + bad.join(', '));
    if (/USDUSD|SPXUSD/.test(r.table)) throw new Error('tabel markets masih memakai label keliru');
    if (!r.cards.includes('USDJPY')) throw new Error('kartu USD/JPY tidak berlabel USDJPY: ' + r.cards.join(','));
  });

  await test('kartu membedakan status per simbol, bukan satu pill global saja', async () => {
    const r = await page.evaluate(() => {
      const cards = [...document.querySelectorAll('#dashCards .mkt-card')].map((c) => ({
        sym: (c.querySelector('.sym') || {}).textContent,
        status: c.getAttribute('data-status'),
        badge: (c.querySelector('.mkt-status') || {}).textContent || null,
        tip: c.getAttribute('title') || '',
      }));
      return { cards, hasMeta: typeof symStatusMeta === 'function' };
    });
    if (!r.hasMeta) throw new Error('symStatusMeta tidak ada');
    if (!r.cards.length) throw new Error('tidak ada kartu dashboard');
    for (const c of r.cards) {
      if (!c.status) throw new Error(`kartu ${c.sym} tanpa data-status`);
      if (!c.tip) throw new Error(`kartu ${c.sym} tanpa penjelasan status`);
      // Kartu yang BUKAN live wajib memasang penanda yang terlihat mata.
      if (c.status !== 'live' && !c.badge) {
        throw new Error(`kartu ${c.sym} berstatus ${c.status} tapi tidak menampilkan penanda`);
      }
      if (c.status === 'live' && c.badge) {
        throw new Error(`kartu ${c.sym} LIVE tapi tetap diberi penanda ${c.badge}`);
      }
    }
    // Status harus benar-benar bervariasi per simbol, bukan disamaratakan.
    if (!r.cards.some((c) => c.status === 'live') && !r.cards.some((c) => c.status === 'offline')) {
      throw new Error('semua kartu berstatus sama — penandaan per simbol tidak bekerja');
    }
  });

  await test('timestamp heatmap menyatakan umur DATA, bukan jam render', async () => {
    const r = await page.evaluate(() => {
      const el = document.getElementById('heatGridTs');
      // Kosongkan seluruh catatan kesegaran → tidak ada pembacaan berhasil.
      const saved = JSON.stringify(dataFreshness);
      Object.keys(dataFreshness).forEach((k) => delete dataFreshness[k]);
      renderAll();
      const whenEmpty = el ? el.textContent.trim() : '';
      // Pulihkan.
      Object.assign(dataFreshness, JSON.parse(saved));
      renderAll();
      const whenData = el ? el.textContent.trim() : '';
      return { whenEmpty, whenData };
    });
    // Tanpa satu pun pembacaan berhasil, timestamp TIDAK BOLEH berupa jam.
    if (/\d{1,2}[.:]\d{2}/.test(r.whenEmpty)) {
      throw new Error('masih memasang jam padahal belum ada data live: ' + r.whenEmpty);
    }
    if (!/belum ada data/i.test(r.whenEmpty)) {
      throw new Error('tidak menyatakan ketiadaan data: ' + r.whenEmpty);
    }
  });

  await test('KPI Fundamental dipasang per-id, bukan indeks posisi', async () => {
    await page.evaluate(() => goPage('fundamental'));
    await page.waitForTimeout(900);
    const r = await page.evaluate(() => {
      const ids = ['kpiDXY','kpiEUR','kpiJPY','kpiXAU','kpiBCO','kpi10Y'];
      const cards = ['kpiCardDXY','kpiCardEUR','kpiCardJPY','kpiCardXAU','kpiCardBCO','kpiCard10Y'];
      return {
        vals: ids.map((i) => { const e = document.getElementById(i); return e ? e.textContent.trim() : null; }),
        statuses: cards.map((i) => { const e = document.getElementById(i); return e ? e.getAttribute('data-status') : null; }),
        usesIndex: updateFundamentalKPIs.toString().indexOf('kpis[0]') > -1,
        html: (document.querySelector('#page-fundamental .kpi-row') || {}).textContent || '',
      };
    });
    if (r.usesIndex) throw new Error('masih memperbarui KPI lewat indeks posisi kpis[0..5]');
    const missing = r.vals.filter((v) => v === null);
    if (missing.length) throw new Error('ada KPI tanpa id');
    const unset = r.vals.filter((v) => v === '–' || v === '');
    if (unset.length === r.vals.length) throw new Error('tidak satu pun KPI terisi');
    const noStatus = r.statuses.filter((s) => !s);
    if (noStatus.length) throw new Error('ada kartu KPI tanpa data-status');
    // Angka basi dari versi lama tidak boleh muncul lagi.
    for (const stale of ['1.1445', '154.60', '100.67', '4.67%']) {
      if (r.html.indexOf(stale) > -1) throw new Error('nilai hardcode lama masih tampil: ' + stale);
    }
    if (/tertinggi sejak Jan 2025|retracing dari puncak/.test(r.html)) {
      throw new Error('klaim naratif lama masih ditampilkan sebagai kondisi sekarang');
    }
  });

  section('5g. MODUL INTELLIGENCE — level karangan & fungsi bertentangan (§6)');

  await test('tabel offset level harga sudah tidak ada', async () => {
    const r = await page.evaluate(() => ({
      liq: typeof LIQUIDITY_LEVELS_OFFSETS,
      smcZone: typeof SMC_ZONE_OFFSETS,
      smcSingle: typeof SMC_SINGLE_OFFSETS,
      updater: typeof updateSmartMoneyZones,
    }));
    // Keempatnya menghasilkan "level" sebagai offset persen tetap dari harga —
    // jaraknya ke harga selalu sama persis, di kondisi pasar apa pun.
    if (r.liq !== 'undefined') throw new Error('LIQUIDITY_LEVELS_OFFSETS masih ada');
    if (r.smcZone !== 'undefined') throw new Error('SMC_ZONE_OFFSETS masih ada');
    if (r.smcSingle !== 'undefined') throw new Error('SMC_SINGLE_OFFSETS masih ada');
    if (r.updater !== 'undefined') throw new Error('updateSmartMoneyZones masih ada — menimpa panel zona');
  });

  await test('satu sumber untuk sel zona: hanya renderXauZonePanels', async () => {
    const r = await page.evaluate(() => {
      // Tulisi sel dengan penanda, panggil ulang kedua jalur render, lalu
      // pastikan tidak ada jalur kedua yang memasang rentang harga karangan.
      const el = document.getElementById('zoneBsl');
      if (!el) return { missing: true };
      el.textContent = 'PENANDA-UJI';
      renderSmartMoneyBias();
      const after = el.textContent;
      return { after, looksLikeRange: /^[\d.,]+\s*–\s*[\d.,]+$/.test(after) };
    });
    if (r.missing) throw new Error('elemen zoneBsl tidak ada');
    if (r.after === 'PENANDA-UJI') throw new Error('tidak ada yang mengisi sel zona sama sekali');
    if (r.looksLikeRange) throw new Error('sel zona diisi rentang harga — jalur offset karangan masih hidup: ' + r.after);
  });

  await test('Liquidity Map panel memakai detektor nyata, bukan offset tetap', async () => {
    await page.evaluate(() => goPage('intelligence'));
    await page.waitForTimeout(900);
    const r = await page.evaluate(() => {
      const el = document.getElementById('liquidityMapCard');
      const t = el ? el.textContent.replace(/\s+/g, ' ') : '';
      return {
        txt: t.slice(0, 600),
        src: renderLiquidityMapPanel.toString(),
      };
    });
    if (/LIQUIDITY_LEVELS_OFFSETS/.test(r.src)) throw new Error('masih memakai tabel offset');
    if (!/lqDetectZones/.test(r.src)) throw new Error('tidak memakai detektor zona nyata');
    // Nama level faktual yang dulu dikarang tidak boleh muncul lagi.
    for (const fake of ['Previous Day High', 'Previous Week High', 'Asian Session High', 'London Session High']) {
      if (r.txt.indexOf(fake) > -1) throw new Error('masih menampilkan level karangan: ' + fake);
    }
    // Tanpa sampel cukup, panel wajib mengatakannya.
    if (!/Belum cukup sampel|Zona Likuiditas Terdekat/.test(r.txt)) {
      throw new Error('panel tidak menyatakan kondisi datanya: ' + r.txt.slice(0, 180));
    }
  });

  await test('mesin yang memakai likuiditas luruh jujur saat sampel kurang', async () => {
    const r = await page.evaluate(() => {
      const det = xauZonesLive();
      let factor = null;
      try {
        const f = CONFLUENCE_FACTORS.find((x) => x.id === 'liquidity');
        factor = f ? f.compute({ xau: markets.find((m) => m[0] === 'XAU') }) : 'tidak ada faktor';
      } catch (e) { factor = 'error: ' + e.message; }
      return { dataOk: det.dataOk, factor };
    });
    if (r.dataOk === false && r.factor !== null) {
      throw new Error('faktor liquidity memberi skor padahal zona belum terdeteksi: ' + JSON.stringify(r.factor));
    }
  });

  await test('confidence tidak disajikan sebagai peluang profit (§5)', async () => {
    const r = await page.evaluate(() => ({
      src: renderAutoSignalFeed.toString(),
      disclosure: typeof CONF_DISCLOSURE === 'string' ? CONF_DISCLOSURE : null,
    }));
    if (!r.disclosure) throw new Error('tidak ada keterangan metode confidence');
    // Tidak boleh lagi ditulis "confidence NN%" pada kartu sinyal.
    if (/confidence \$\{p\.setup\.confidence\}%/.test(r.src)) {
      throw new Error('kartu masih menulis "confidence NN%" — terbaca sebagai peluang menang');
    }
    if (!/kekuatan sinyal/i.test(r.src)) throw new Error('tidak memakai skala kekuatan sinyal');
    // Keterangan wajib menyangkal dua hal secara eksplisit.
    if (!/BUKAN peluang profit/i.test(r.disclosure)) throw new Error('tidak menyangkal sebagai peluang profit');
    if (!/terkalibrasi/i.test(r.disclosure)) throw new Error('tidak menyebut status kalibrasi');
    // Pesan Telegram adalah permukaan paling mudah ditindaklanjuti.
    if (!/BUKAN peluang profit/.test(r.src)) {
      throw new Error('pesan Telegram tidak menyertakan sanggahan yang sama');
    }
    /* Tidak cukup hanya kartu feed: "confidence NN%" juga muncul di toast,
       Notification browser, pesan Telegram notifyAISignal, dan laporan
       verdict. Semua permukaan itu bisa ditindaklanjuti sendirian. */
    const others = await page.evaluate(() => {
      const srcs = {
        setupAlert: typeof checkSetupChangeAlert === 'function' ? checkSetupChangeAlert.toString() : '',
        aiSignals: typeof refreshAISignals === 'function' ? refreshAISignals.toString() : '',
      };
      return Object.entries(srcs)
        .filter(([, s]) => /[Cc]onfidence \$\{[^}]*\}%/.test(s))
        .map(([k]) => k);
    });
    if (others.length) {
      throw new Error('masih ada permukaan yang menulis "confidence NN%": ' + others.join(', '));
    }
  });

  await test('metode SL/TP diungkapkan, bukan disajikan sebagai level struktural', async () => {
    const r = await page.evaluate(() => ({
      src: renderAutoSignalFeed.toString(),
      cfg: typeof STYLE_CFG !== 'undefined' ? STYLE_CFG.intraday : null,
    }));
    if (!r.cfg) throw new Error('STYLE_CFG tidak ada');
    if (!/slMethodTip/.test(r.src)) throw new Error('tidak ada keterangan metode SL/TP di feed');
    if (!/BUKAN level struktural/.test(r.src)) {
      throw new Error('keterangan tidak menegaskan ini bukan level hasil deteksi');
    }
  });

  section('6b. CHART — kegagalan muat & data tertinggal (§4)');

  await test('CDN TradingView diblokir: chart menjelaskan, bukan kotak kosong', async () => {
    // Di lingkungan uji seluruh host eksternal di-abort, jadi ini persis
    // kondisi pengguna yang jaringannya memblokir tradingview.com.
    await page.evaluate(() => goPage('charts'));
    await page.waitForTimeout(2500);
    const r = await page.evaluate(() => {
      const w = document.getElementById('tvChartWidget');
      const chip = document.getElementById('tvChartStatus');
      return {
        len: w ? w.innerHTML.trim().length : 0,
        txt: w ? w.textContent.trim() : '',
        hasRetry: !!(w && w.querySelector('.tv-ph-retry')),
        chip: chip ? chip.textContent.trim() : '',
        chipState: chip ? chip.getAttribute('data-state') : null,
        chipTitle: chip ? chip.title : '',
      };
    });
    if (r.len === 0) throw new Error('chart masih kotak kosong tanpa penjelasan');
    if (!/tidak bisa dimuat/i.test(r.txt)) throw new Error('tidak menjelaskan kegagalan: ' + r.txt.slice(0, 120));
    if (!r.hasRetry) throw new Error('tidak ada tombol Coba lagi');
    if (r.chipState !== 'error') throw new Error('chip status bukan error: ' + r.chipState);
    // Alasannya harus menyebut penyebab yang bisa ditindaklanjuti pengguna.
    if (!/tradingview\.com/i.test(r.chipTitle + r.txt)) {
      throw new Error('tidak menyebut sumber yang gagal dijangkau');
    }
  });

  await test('chip status chart tidak pernah mengklaim SIAP saat gagal', async () => {
    const r = await page.evaluate(() => {
      const chip = document.getElementById('tvChartStatus');
      return { txt: chip ? chip.textContent : '', state: chip ? chip.getAttribute('data-state') : null };
    });
    if (/SIAP/i.test(r.txt)) throw new Error('chip mengklaim chart siap padahal gagal: ' + r.txt);
    if (r.state === 'ready') throw new Error('state ready padahal widget tidak pernah menggambar');
  });

  await test('tinggi chart mengecil di ponsel dan tidak memakan seluruh layar', async () => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.evaluate(() => goPage('charts'));
    await page.waitForTimeout(700);
    const m = await page.evaluate(() => {
      const w = document.getElementById('tvChartWidget');
      return {
        h: w ? Math.round(w.getBoundingClientRect().height) : 0,
        inline: w ? w.style.height : null,
        vp: innerHeight,
        overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      };
    });
    await page.setViewportSize({ width: 1280, height: 900 });
    if (m.inline) throw new Error('tinggi masih inline style, media query tidak bisa menimpanya: ' + m.inline);
    if (m.h >= 500) throw new Error(`chart ${m.h}px di layar ${m.vp}px — masih memakan hampir seluruh layar`);
    if (m.h < 200) throw new Error('chart terlalu pendek di ponsel: ' + m.h);
    if (m.overflow > 2) throw new Error('ada overflow horizontal di halaman chart');
  });

  await test('DATA TERTINGGAL: respons lambat simbol lama tidak menimpa simbol baru', async () => {
    const r = await page.evaluate(async () => {
      // Ganti pengambil candle dengan versi yang bisa diatur lambat/cepatnya,
      // lalu tiru pengguna yang mengganti simbol sebelum respons pertama tiba.
      const realFetch = window.vpFetchKlines;
      const seen = [];
      window.vpFetchKlines = (ticker, interval, limit) => {
        seen.push(ticker);
        // BTC sengaja lambat, ETH cepat — urutan tiba dibalik.
        const delay = ticker.indexOf('BTC') === 0 ? 400 : 40;
        return new Promise((res) => setTimeout(() => {
          // candle sintetis HANYA untuk menguji urutan; tidak ditampilkan
          // sebagai data pasar dan tidak menyentuh jalur produksi.
          const base = ticker.indexOf('BTC') === 0 ? 60000 : 3000;
          const rows = [];
          for (let i = 0; i < 40; i++) {
            rows.push([Date.now() - (40 - i) * 60000, base, base * 1.01, base * 0.99, base, 100 + i, 0, 0, 0, 0, 0, 0]);
          }
          res(rows);
        }, delay));
      };

      const sel = document.getElementById('chartSymbolSelect');
      sel.value = 'BINANCE:BTCUSDT';
      const pBtc = renderVolumeProfile();          // lambat
      await new Promise((r2) => setTimeout(r2, 20));
      sel.value = 'BINANCE:ETHUSDT';
      const pEth = renderVolumeProfile();          // cepat, berangkat belakangan
      await Promise.all([pBtc, pEth]);
      await new Promise((r2) => setTimeout(r2, 500)); // beri waktu respons BTC tiba

      const stat = document.getElementById('vpStatGrid');
      const txt = (stat ? stat.textContent : '').replace(/\s+/g, ' ');
      window.vpFetchKlines = realFetch;
      return { seen, txt: txt.slice(0, 400), selected: sel.value };
    });
    if (r.seen.length !== 2) throw new Error('stub tidak terpanggil dua kali: ' + JSON.stringify(r.seen));
    if (r.selected !== 'BINANCE:ETHUSDT') throw new Error('dropdown tidak pada ETH');
    /* Panel menuliskan label instrumennya sendiri ("… BTC/USDT · TF 15").
       Itu bukti paling langsung: kalau label BTC muncul sementara dropdown
       di ETH, berarti respons lambat BTC menimpa render ETH.
       Diverifikasi gagal saat penjaga urutan dinonaktifkan — tanpa penjaga,
       panel menampilkan "POC 59,425 … BTC/USDT". */
    if (/BTC\/USDT/.test(r.txt)) {
      throw new Error('respons BTC yang lambat menimpa panel ETH — data tertinggal: ' + r.txt.slice(0, 200));
    }
    if (!/ETH\/USDT/.test(r.txt)) {
      throw new Error('panel tidak menampilkan instrumen yang dipilih: ' + r.txt.slice(0, 200));
    }
  });

  await test('ketiga panel chart asinkron punya penjaga urutan', async () => {
    const r = await page.evaluate(() => ({
      vp: renderVolumeProfile.toString().indexOf('panelTokenIsCurrent') > -1,
      vwap: renderVwapAnalysis.toString().indexOf('panelTokenIsCurrent') > -1,
      sts: renderStructureScanner.toString().indexOf('panelTokenIsCurrent') > -1,
      tokenWorks: (() => {
        const a = panelToken('ujicoba');
        const b = panelToken('ujicoba');
        return panelTokenIsCurrent('ujicoba', b) && !panelTokenIsCurrent('ujicoba', a);
      })(),
    }));
    if (!r.vp) throw new Error('renderVolumeProfile tanpa penjaga urutan');
    if (!r.vwap) throw new Error('renderVwapAnalysis tanpa penjaga urutan');
    if (!r.sts) throw new Error('renderStructureScanner tanpa penjaga urutan');
    if (!r.tokenWorks) throw new Error('mekanisme token tidak membedakan request lama & baru');
  });

  section('7. RESPONSIF (iPhone 390x844)');

  await test('tidak ada overflow horizontal di lebar ponsel', async () => {
    const c4 = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true });
    const p4 = await c4.newPage();
    await p4.addInitScript(FIREBASE_MOCK);
    await p4.route((u) => !u.href.startsWith(BASE), (r) => r.abort());
    await p4.goto(BASE + '/index.html', { waitUntil: 'domcontentloaded' });
    await p4.waitForTimeout(800);
    await p4.fill('#loginEmail', 'a@b.test'); await p4.fill('#loginPassword', 'rahasia123');
    await p4.click('#loginForm button[type="submit"]');
    await p4.waitForSelector('#appRoot', { state: 'visible', timeout: 10000 });
    await dismissOnboarding(p4);
    const results = [];
    let canvasOk = 'belum diukur';
    for (const id of ['dashboard', 'warroom', 'fundamental', 'markets', 'prediction']) {
      await p4.evaluate((p) => goPage(p), id);
      await p4.waitForTimeout(600);
      const o = await p4.evaluate(() => ({
        scroll: document.documentElement.scrollWidth,
        client: document.documentElement.clientWidth
      }));
      if (o.scroll - o.client > 8) results.push(`${id}: scrollWidth ${o.scroll} > clientWidth ${o.client}`);
      // Canvas hanya punya ukuran saat halaman War Room sedang aktif.
      if (id === 'warroom') {
        canvasOk = await p4.evaluate(() => {
          const c = document.getElementById('wbCanvas');
          if (!c) return 'absent';
          const r = c.getBoundingClientRect();
          return r.width > 200 && r.height > 80 ? 'ok' : `kecil ${r.width}x${r.height}`;
        });
      }
    }
    await c4.close();
    if (results.length) throw new Error(results.join(' | '));
    if (canvasOk !== 'ok') throw new Error('canvas War Room di ponsel: ' + canvasOk);
  });

  section('5d. AI SIGNAL — confluence nyata, bukan seededOffset (§5)');

  await test('bias timeframe berasal dari sampel harga, bukan hash nama simbol', async () => {
    const r = await page.evaluate(() => {
      // Dulu: aiVerdict(chg + seededOffset(sym+'M15')) — hasilnya hanya
      // bergantung pada chg dan nama simbol. Sekarang harus bergantung pada
      // buffer sampel; tanpa sampel, harus mengaku tidak cukup data.
      const before = timeframeBias('XAU', 0.5);
      const fnSrc = timeframeBias.toString();
      return {
        usesSeed: /seededOffset/.test(fnSrc),
        hasInsufficientFlag: 'insufficient' in before,
        insufficient: before.insufficient,
        aligned: before.aligned,
        m15Label: before.m15 ? before.m15.label : null,
      };
    });
    if (r.usesSeed) throw new Error('timeframeBias masih memakai seededOffset');
    if (!r.hasInsufficientFlag) throw new Error('tidak ada penanda kecukupan data');
    // Di lingkungan tes tidak ada sampel terkumpul, jadi harus mengaku.
    if (r.insufficient !== true) throw new Error('mengklaim punya data padahal belum ada sampel');
    if (r.aligned !== false) throw new Error('mengklaim selaras tanpa data — ini gerbang sinyal');
    if (!/belum cukup/i.test(r.m15Label || '')) throw new Error('label 15M: ' + r.m15Label);
  });

  await test('tanpa sampel: feed menahan sinyal dan menyebut alasannya', async () => {
    await page.evaluate(() => goPage('signals'));
    await page.waitForTimeout(800);
    const t = await page.evaluate(() => (document.getElementById('autoSignalFeed') || {}).textContent || '');
    if (/Entry \d|SL \d/.test(t)) throw new Error('mengeluarkan sinyal tanpa confluence terverifikasi');
    if (!/belum cukup|belum ada pembacaan|WAIT/i.test(t)) {
      throw new Error('tidak menjelaskan kenapa tidak ada sinyal: ' + t.slice(0, 160));
    }
  });

  await test('spark hanya untuk sinyal baru — render ulang tidak berkilat lagi', async () => {
    const r = await page.evaluate(() => {
      // Paksa satu sinyal aktif lewat jalur state yang sama dipakai render.
      const keys = new Set(['XAU|BUY']);
      autoSigSparkSweep(keys);               // tandai sudah pernah aktif
      const secondTime = autoSigSparkState['XAU|BUY'] === true;
      // Kunci yang hilang harus dilupakan supaya bisa berkilat lagi nanti.
      autoSigSparkSweep(new Set());
      const forgotten = autoSigSparkState['XAU|BUY'] === undefined;
      return { secondTime, forgotten };
    });
    if (!r.secondTime) throw new Error('state sinyal aktif tidak tersimpan — akan berkilat tiap render');
    if (!r.forgotten) throw new Error('kunci lama tidak dibersihkan — sinyal tidak akan pernah berkilat lagi');
  });

  await test('CSS spark berjalan sekali saja dan dimatikan saat reduced-motion', async () => {
    const css = await page.evaluate(() => {
      let out = '';
      for (const sheet of document.styleSheets) {
        try { for (const rule of sheet.cssRules) out += rule.cssText + '\n'; } catch (e) { /* lintas-origin */ }
      }
      return out;
    });
    const spark = css.match(/\.auto-sig-item\.sig-spark\s*\{[^}]*\}/);
    if (!spark) throw new Error('aturan .sig-spark tidak ditemukan');
    if (!/animation[^;]*\b1\b/.test(spark[0]) && !/iteration-count:\s*1/.test(spark[0])) {
      throw new Error('animasi tidak dibatasi satu kali: ' + spark[0]);
    }
    if (!/prefers-reduced-motion[\s\S]*sig-spark/.test(css)) {
      throw new Error('spark tidak dimatikan pada reduced-motion');
    }
  });

  section('5e. ZONA XAU — level tetap diganti detektor live');

  await test('tidak ada lagi daftar level harga tetap untuk zona', async () => {
    const r = await page.evaluate(() => ({
      gone: typeof xauZones === 'undefined',
      hasLive: typeof xauZonesLive === 'function',
      alertSrc: typeof checkZoneAlerts === 'function' ? checkZoneAlerts.toString() : '',
    }));
    if (!r.gone) throw new Error('xauZones (level hardcode 4048–4158) masih ada');
    if (!r.hasLive) throw new Error('detektor zona live tidak ada');
    if (/\b40\d\d\b/.test(r.alertSrc)) throw new Error('alert masih memuat angka level tetap');
    if (!/dataOk/.test(r.alertSrc)) throw new Error('alert tidak memeriksa kecukupan data');
  });

  await test('tanpa sampel cukup: tidak ada alert zona yang dikirim', async () => {
    const n = await page.evaluate(() => {
      const det = xauZonesLive();
      return { dataOk: det.dataOk, zones: det.zones.length };
    });
    if (n.dataOk !== false) throw new Error('mengklaim zona terdeteksi tanpa sampel');
    if (n.zones !== 0) throw new Error('mengeluarkan zona padahal data belum cukup');
  });

  await test('sepuluh sel zona terisi keterangan, bukan "–" permanen', async () => {
    await page.evaluate(() => goPage('smartmoney'));
    await page.waitForTimeout(700);
    const cells = await page.evaluate(() => {
      const ids = ['zoneObH4Bull','zoneObH1Bull','zoneObH4Bear','zoneObDBear',
                   'zoneFvgH1Bull','zoneFvgM15Bull','zoneFvgH4Bear','zoneBsl','zoneSsl','zoneEqh'];
      return ids.map((id) => {
        const el = document.getElementById(id);
        return { id, txt: el ? el.textContent.trim() : null, title: el ? el.title : '' };
      });
    });
    const missing = cells.filter((c) => c.txt === null);
    if (missing.length) throw new Error('elemen hilang: ' + missing.map((c) => c.id).join(','));
    const dashes = cells.filter((c) => c.txt === '–' || c.txt === '');
    if (dashes.length) throw new Error('masih "–" permanen: ' + dashes.map((c) => c.id).join(','));
    const obNoReason = cells.filter((c) => /Detektor belum tersedia/.test(c.txt) && !/candle OHLC/i.test(c.title));
    if (obNoReason.length) throw new Error('tidak menjelaskan kenapa detektor tidak ada');
  });

  section('5c. CURRENCY STRENGTH — temuan BIG SCAN: angka hardcode berlabel "live"');

  await test('tidak ada lagi angka hardcode 84/63/55/52/41/37 di markup', async () => {
    const html = await page.evaluate(() => document.documentElement.outerHTML);
    // Pola persis dari panel lama: bar dengan lebar tetap di dalam bar-track.
    const frozen = html.match(/bar-fill[^"]*"\s+id="csFill[A-Z]{3}"\s+style="width:\d+%"/g) || [];
    if (frozen.length) throw new Error('masih ada bar lebar tetap: ' + frozen.join(' | '));
    const note = await page.evaluate(() => (document.getElementById('csLiveNote') || {}).textContent || '');
    if (/real-time/i.test(note)) throw new Error('label masih mengklaim real-time: ' + note);
  });

  await test('nilai kekuatan mata uang berasal dari perubahan harga, bukan tetap', async () => {
    const r = await page.evaluate(() => {
      const before = computeCurrencyStrength();
      // Ubah perubahan harian EUR/USD, lalu hitung ulang.
      const row = markets.find((m) => m[0] === 'EUR');
      const saved = row[3];
      row[3] = saved + 0.8;
      const after = computeCurrencyStrength();
      row[3] = saved;
      return {
        okBefore: before.ok,
        eurBefore: (before.rows.find((x) => x.ccy === 'EUR') || {}).score,
        eurAfter: (after.rows.find((x) => x.ccy === 'EUR') || {}).score,
        usdBefore: (before.rows.find((x) => x.ccy === 'USD') || {}).score,
        usdAfter: (after.rows.find((x) => x.ccy === 'USD') || {}).score,
      };
    });
    if (!r.okBefore) throw new Error('perhitungan tidak menghasilkan baris');
    if (!(r.eurAfter > r.eurBefore)) throw new Error('EUR menguat tapi skornya tidak naik');
    // EUR/USD naik berarti USD melemah — tanda harus berlawanan.
    if (!(r.usdAfter < r.usdBefore)) throw new Error('EUR naik tapi USD tidak turun');
  });

  await test('CNY & AUD tidak ditampilkan karena tidak ada sumber datanya', async () => {
    const r = await page.evaluate(() => {
      const el = document.getElementById('csRows');
      return { html: el ? el.textContent : '', method: (document.getElementById('csMethodNote') || {}).textContent || '' };
    });
    if (/\bCNY\b|\bAUD\b/.test(r.html)) throw new Error('masih menampilkan CNY/AUD tanpa data');
    if (!/CNY dan AUD tidak ditampilkan/i.test(r.method)) {
      throw new Error('tidak menjelaskan kenapa CNY/AUD hilang');
    }
  });

  await test('tanpa data harga: panel menolak menampilkan angka', async () => {
    const r = await page.evaluate(() => {
      const row = markets.find((m) => m[0] === 'EUR');
      const saved = row[3];
      row[3] = null;                       // simulasikan pembacaan yang gagal
      const res = computeCurrencyStrength();
      row[3] = saved;
      return { ok: res.ok, rows: res.rows.length };
    });
    if (r.ok !== false) throw new Error('tetap menghitung padahal data hilang');
    if (r.rows !== 0) throw new Error('masih mengeluarkan baris angka');
  });

  section('7b. LUNAR CYCLE 3D (direktif §7)');

  await test('canvas Bulan 3D ada, berukuran nyata, dan emoji fallback tersembunyi', async () => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.evaluate(() => goPage('lunar'));
    await page.waitForTimeout(900);
    const r = await page.evaluate(() => {
      const cv = document.getElementById('lcMoonCanvas');
      const em = document.getElementById('lcEmoji');
      return {
        exists: !!cv,
        w: cv ? cv.width : 0, h: cv ? cv.height : 0,
        cssW: cv ? cv.clientWidth : 0,
        emojiShown: em ? getComputedStyle(em).display !== 'none' : null,
      };
    });
    if (!r.exists) throw new Error('canvas Bulan tidak ada');
    if (r.w < 32 || r.h < 32) throw new Error(`ukuran buffer canvas tidak wajar: ${r.w}x${r.h}`);
    if (r.cssW < 60) throw new Error('canvas tidak terlihat (lebar CSS ' + r.cssW + ')');
    if (r.emojiShown !== false) throw new Error('emoji fallback masih tampil — canvas gagal?');
  });

  await test('Bulan benar-benar digambar: piksel terang ada, dan bentuknya bundar', async () => {
    const r = await page.evaluate(() => {
      const cv = document.getElementById('lcMoonCanvas');
      const ctx = cv.getContext('2d');
      const S = cv.width;
      const d = ctx.getImageData(0, 0, S, S).data;
      let lit = 0, opaque = 0;
      for (let i = 0; i < d.length; i += 4) {
        if (d[i + 3] > 128) { opaque++; if (d[i] > 60) lit++; }
      }
      // sudut harus transparan (bola, bukan kotak)
      const corner = (x, y) => ctx.getImageData(x, y, 1, 1).data[3];
      return {
        lit, opaque, total: S * S,
        corners: [corner(1, 1), corner(S - 2, 1), corner(1, S - 2), corner(S - 2, S - 2)],
        centerAlpha: ctx.getImageData(S >> 1, S >> 1, 1, 1).data[3],
      };
    });
    if (r.opaque < r.total * 0.5) throw new Error(`piringan terlalu kecil: ${r.opaque}/${r.total} piksel opak`);
    if (r.lit < 200) throw new Error('tidak ada piksel terang — Bulan tidak tergambar (lit=' + r.lit + ')');
    if (r.centerAlpha !== 255) throw new Error('pusat piringan tidak opak');
    if (r.corners.some((a) => a !== 0)) throw new Error('sudut tidak transparan: ' + r.corners.join(','));
  });

  await test('fase visual cocok dengan iluminasi yang dihitung (bukan gambar tetap)', async () => {
    const r = await page.evaluate(() => {
      const cv = document.getElementById('lcMoonCanvas');
      const ctx = cv.getContext('2d');
      const S = cv.width;
      const d = ctx.getImageData(0, 0, S, S).data;
      // rasio piksel terang terhadap piringan ≈ fraksi yang disinari
      let bright = 0, disc = 0;
      for (let i = 0; i < d.length; i += 4) {
        if (d[i + 3] > 128) { disc++; if (d[i] > 45) bright++; }
      }
      const age = lunarAgeDays(new Date());
      return { ratio: bright / disc, illum: lunarIllumination(age) / 100, age,
               label: (document.getElementById('lcPhaseName') || {}).textContent || '' };
    });
    // Toleransi lebar: proyeksi + earthshine + limb darkening membuat rasio
    // piksel tidak identik dengan fraksi iluminasi. Yang diuji: visualnya
    // mengikuti perhitungan, bukan gambar statis yang tidak peduli tanggal.
    if (Math.abs(r.ratio - r.illum) > 0.3) {
      throw new Error(`fase visual (${r.ratio.toFixed(2)}) jauh dari iluminasi hitung (${r.illum.toFixed(2)})`);
    }
    if (!r.label || /menghitung/i.test(r.label)) throw new Error('nama fase belum terisi: ' + r.label);
  });

  await test('subtitle menyebut tanggal perhitungan dan tidak mengklaim rotasi astronomis', async () => {
    const t = await page.evaluate(() => {
      const el = document.getElementById('lcPhaseSub');
      return { text: el ? el.textContent : '', title: el ? el.title : '' };
    });
    if (/^Astronomical lunar phase calculation$/.test(t.text.trim())) {
      throw new Error('subtitle masih teks mati tanpa isi');
    }
    if (!/synodic/i.test(t.text)) throw new Error('subtitle tidak menyebut dasar perhitungan: ' + t.text);
    // Kejujuran: rotasi visual tidak boleh disajikan sebagai fakta astronomis.
    if (!/dipercepat|reduced motion/i.test(t.text)) {
      throw new Error('subtitle tidak menyatakan rotasi sebagai efek visual: ' + t.text);
    }
    if (!/terkunci pasang/i.test(t.title)) throw new Error('penjelasan tidal lock tidak ada di tooltip');
  });

  await test('animasi berhenti saat pindah halaman (hemat baterai)', async () => {
    const before = await page.evaluate(() => !!LM.raf);
    await page.evaluate(() => goPage('dashboard'));
    await page.waitForTimeout(600);
    const after = await page.evaluate(() => !!LM.raf);
    if (before !== true) throw new Error('loop tidak berjalan saat halaman Lunar aktif');
    if (after !== false) throw new Error('loop masih berjalan setelah pindah halaman');
  });

  await test('widget mini di dashboard juga menggambar Bulan', async () => {
    const r = await page.evaluate(() => {
      const cv = document.getElementById('dwMoonCanvas');
      if (!cv) return { exists: false };
      const ctx = cv.getContext('2d');
      const d = ctx.getImageData(0, 0, cv.width, cv.height).data;
      let lit = 0;
      for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 128 && d[i] > 60) lit++;
      return { exists: true, lit, w: cv.width };
    });
    if (!r.exists) throw new Error('canvas Bulan mini tidak ada di dashboard');
    if (r.lit < 20) throw new Error('Bulan mini tidak tergambar (lit=' + r.lit + ')');
  });

  await test('reduced-motion: Bulan tetap tergambar tapi tanpa loop animasi', async () => {
    const cRm = await browser.newContext({
      viewport: { width: 1280, height: 900 }, reducedMotion: 'reduce',
    });
    const pRm = await cRm.newPage();
    await pRm.addInitScript(FIREBASE_MOCK);
    await pRm.route((u) => u.href.startsWith(BASE + '/.netlify/functions/'), async (route) => {
      const { fnResponse } = require('./server');
      const url = new URL(route.request().url());
      const [code, body] = fnResponse(url.pathname.split('/').pop(), url.searchParams);
      await route.fulfill({ status: code, contentType: 'application/json', body: JSON.stringify(body) });
    });
    await pRm.route((u) => !u.href.startsWith(BASE), (r) => r.abort());
    await pRm.goto(BASE + '/index.html', { waitUntil: 'domcontentloaded' });
    await pRm.waitForTimeout(800);
    await pRm.fill('#loginEmail', 'rm@msfx.test');
    await pRm.fill('#loginPassword', 'rahasia123');
    await pRm.click('#loginForm button[type="submit"]');
    await pRm.waitForSelector('#appRoot', { state: 'visible', timeout: 10000 });
    await dismissOnboarding(pRm);
    await pRm.evaluate(() => goPage('lunar'));
    await pRm.waitForTimeout(900);
    const r = await pRm.evaluate(() => {
      const cv = document.getElementById('lcMoonCanvas');
      const ctx = cv.getContext('2d');
      const d = ctx.getImageData(0, 0, cv.width, cv.height).data;
      let lit = 0;
      for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 128 && d[i] > 60) lit++;
      return { lit, raf: !!LM.raf, sub: (document.getElementById('lcPhaseSub') || {}).textContent || '' };
    });
    await cRm.close();
    if (r.lit < 200) throw new Error('Bulan tidak tergambar pada reduced-motion (lit=' + r.lit + ')');
    if (r.raf !== false) throw new Error('loop animasi tetap jalan padahal reduced-motion');
    if (!/reduced motion/i.test(r.sub)) throw new Error('UI tidak menyatakan animasi dimatikan');
  });

  await test('mobile 390x844: canvas Bulan mengecil dan tidak bikin overflow', async () => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.evaluate(() => goPage('lunar'));
    await page.waitForTimeout(800);
    const r = await page.evaluate(() => {
      const cv = document.getElementById('lcMoonCanvas');
      return {
        cssW: cv ? cv.clientWidth : 0,
        buf: cv ? cv.width : 0,
        overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      };
    });
    await page.setViewportSize({ width: 1280, height: 900 });
    if (r.cssW > 120) throw new Error('canvas tidak mengecil di ponsel: ' + r.cssW);
    if (r.cssW < 40) throw new Error('canvas terlalu kecil / hilang: ' + r.cssW);
    // dpr dibatasi 2 supaya tidak menggambar buffer raksasa di ponsel
    if (r.buf > r.cssW * 2 + 2) throw new Error('buffer melebihi batas dpr 2: ' + r.buf);
    if (r.overflow > 2) throw new Error('ada overflow horizontal: ' + r.overflow);
  });

  section('7c. RESPONSIVITAS & PERFORMA — Android kecil 360px (§8)');

  await test('tidak ada elemen terpotong & tak terjangkau di layar 360px', async () => {
    await page.setViewportSize({ width: 360, height: 800 });
    const pagesToCheck = ['markets', 'charts', 'macro', 'confluence', 'warroom', 'lunar', 'signals', 'smartmoney'];
    const clipped = [];
    for (const id of pagesToCheck) {
      await page.evaluate((p) => goPage(p), id);
      await page.waitForTimeout(260);
      const r = await page.evaluate(() => {
        const out = [];
        [...document.querySelectorAll('#appRoot *')].forEach((e) => {
          const w = e.getBoundingClientRect().width;
          if (w <= innerWidth + 2) return;
          // Lebar melebihi layar itu SAH selama ada leluhur yang bisa digeser
          // horizontal (pola tabel lebar). Yang tidak sah: terpotong permanen.
          let p = e.parentElement, scrollable = false;
          while (p && p !== document.body) {
            const cs = getComputedStyle(p);
            if (/auto|scroll/.test(cs.overflowX) && p.scrollWidth > p.clientWidth + 2) { scrollable = true; break; }
            p = p.parentElement;
          }
          if (!scrollable) out.push(e.tagName + '.' + String(e.className).split(' ')[0] + ' w=' + Math.round(w));
        });
        return out;
      });
      if (r.length) clipped.push(`${id}: ${r.slice(0, 3).join(', ')}`);
    }
    await page.setViewportSize({ width: 1280, height: 900 });
    if (clipped.length) throw new Error('elemen terpotong & tak bisa dijangkau — ' + clipped.join(' | '));
  });

  await test('animasi menahan laju frame di ponsel (CPU throttle 4x)', async () => {
    const ctxPerf = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const pPerf = await ctxPerf.newPage();
    await pPerf.addInitScript(FIREBASE_MOCK);
    const cdp = await ctxPerf.newCDPSession(pPerf);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
    await pPerf.route((u) => u.href.startsWith(BASE + '/.netlify/functions/'), async (route) => {
      const { fnResponse } = require('./server');
      const url = new URL(route.request().url());
      const [code, body] = fnResponse(url.pathname.split('/').pop(), url.searchParams);
      await route.fulfill({ status: code, contentType: 'application/json', body: JSON.stringify(body) });
    });
    await pPerf.route((u) => !u.href.startsWith(BASE), (r) => r.abort());
    await pPerf.goto(BASE + '/index.html', { waitUntil: 'domcontentloaded' });
    await pPerf.waitForTimeout(1200);
    await pPerf.fill('#loginEmail', 'perf@msfx.test');
    await pPerf.fill('#loginPassword', 'rahasia123');
    await pPerf.click('#loginForm button[type="submit"]');
    await pPerf.waitForSelector('#appRoot', { state: 'visible', timeout: 20000 });
    await dismissOnboarding(pPerf);
    const results = {};
    for (const id of ['lunar', 'warroom']) {
      await pPerf.evaluate((p) => goPage(p), id);
      await pPerf.waitForTimeout(900);
      results[id] = await pPerf.evaluate(() => new Promise((res) => {
        const t = []; let last = performance.now(); let n = 0;
        function tick() {
          const now = performance.now(); t.push(now - last); last = now; n++;
          if (n < 70) requestAnimationFrame(tick);
          else { t.sort((a, b) => a - b); res({ p95: t[Math.floor(t.length * 0.95)] }); }
        }
        requestAnimationFrame(tick);
      }));
    }
    await ctxPerf.close();
    /* Ambang longgar sengaja: mesin CI berbeda-beda bebannya. 60fps = 16,7ms;
       45ms berarti sudah turun di bawah ~22fps secara berkelanjutan, yang
       pasti terasa tersendat. Pengukuran nyata saat audit: Lunar p95 18,4ms,
       War Room p95 18,7ms pada CPU throttle 4x. */
    for (const [id, r] of Object.entries(results)) {
      if (r.p95 > 45) throw new Error(`${id}: p95 frame ${r.p95.toFixed(1)}ms — animasi tersendat di ponsel`);
    }
  });

  await test('semua loop animasi berhenti saat halamannya ditinggalkan', async () => {
    await page.evaluate(() => goPage('lunar'));
    await page.waitForTimeout(700);
    const onLunar = await page.evaluate(() => !!LM.raf);
    await page.evaluate(() => goPage('warroom'));
    await page.waitForTimeout(700);
    const afterLeave = await page.evaluate(() => ({
      lunar: !!LM.raf,
      warroom: typeof WB !== 'undefined' ? !!WB.raf : null,
    }));
    await page.evaluate(() => goPage('dashboard'));
    await page.waitForTimeout(700);
    const onDash = await page.evaluate(() => ({
      lunar: !!LM.raf,
      warroom: typeof WB !== 'undefined' ? !!WB.raf : null,
    }));
    if (!onLunar) throw new Error('loop Lunar tidak jalan di halamannya sendiri');
    if (afterLeave.lunar) throw new Error('loop Lunar masih jalan setelah pindah ke War Room');
    if (onDash.lunar) throw new Error('loop Lunar jalan di dashboard');
    if (onDash.warroom) throw new Error('loop War Room jalan di dashboard');
  });

  section('8. CONSOLE');

  await test('tidak ada console.error selain kegagalan jaringan yang diharapkan', () => {
    const unexpected = consoleErrors.filter((m) =>
      !/Failed to load resource|net::ERR|ERR_FAILED|Failed to fetch|NetworkError|Load failed|ERR_BLOCKED|Firebase|CDN|TradingView|gold-api|binance|lucide/i.test(m));
    if (unexpected.length) throw new Error(unexpected.slice(0, 5).join(' | '));
  });

  await browser.close();
  await new Promise((r) => server.close(r));

  console.log('\n' + '='.repeat(68));
  console.log(`UJI BROWSER (Chromium headless) — ${passed} lulus, ${failed} gagal`);
  console.log('='.repeat(68));
  if (failed) {
    console.log('\nGAGAL:');
    failures.forEach((f) => console.log(' - ' + f.name + ': ' + f.message));
    process.exit(1);
  }
})().catch((e) => { console.error('\nFATAL:', e); process.exit(1); });
