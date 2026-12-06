'use strict';
/**
 * UJI SISTEM ROLE & AUTENTIKASI — kriptografi nyata, bukan stub.
 *
 * Yang membedakan suite ini dari sekadar mock: keypair RSA dan sertifikat
 * X.509 di bawah DIBUAT SUNGGUHAN dengan openssl, dan setiap ID token
 * benar-benar ditandatangani RS256 lalu diverifikasi oleh kode produksi
 * (`_lib/auth.js`) memakai `crypto.verify`. Token yang dipalsukan ditolak
 * karena tanda tangannya memang tidak sah — bukan karena test bilang begitu.
 *
 * Menutup temuan audit: `isPremiumUser(){ return true; }`
 *
 * Skenario yang diminta direktif (Prioritas 1):
 *   - pengguna belum login
 *   - Member biasa
 *   - Premium
 *   - VIP
 *   - pengguna yang mencoba memalsukan role
 *
 * Jalankan: node tests/unit/role-auth.js   (atau `npm test`)
 */

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

/* PHASE 2: function Terminal pindah ke site Community dengan prefix `tp2-`.
   Lihat catatan yang sama di tests/unit/run.js. */
const P2_ROOT = path.join(__dirname, '..', '..', '..');
const TP2_PREFIXED = new Set([
  'quote.js', 'cryptoquote.js', 'news.js', 'intelfeed.js',
  'fedwatch.js', 'entitlement.js', 'health.js',
]);
const FN = (n) =>
  path.join(P2_ROOT, 'netlify', 'functions', TP2_PREFIXED.has(n) ? 'tp2-' + n : n);

let passed = 0, failed = 0;
const failures = [];
async function test(name, fn) {
  try { await fn(); passed++; console.log('  ✓ ' + name); }
  catch (e) { failed++; failures.push({ name, message: (e && e.message) || String(e) });
    console.log('  ✗ ' + name + '\n      ' + ((e && e.message) || e)); }
}
const section = (t) => console.log('\n' + t);

// ---------------------------------------------------------------- kunci uji
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'msfx-auth-'));
const KEY_PEM = path.join(TMP, 'key.pem');
const CERT_PEM = path.join(TMP, 'cert.pem');

function makeKeyPair() {
  // Sertifikat X.509 sungguhan — bentuknya sama dengan yang disajikan Google
  // di endpoint securetoken@system.gserviceaccount.com
  execFileSync('openssl', [
    'req', '-x509', '-newkey', 'rsa:2048', '-nodes',
    '-keyout', KEY_PEM, '-out', CERT_PEM,
    '-days', '1', '-subj', '/CN=msfx-test',
  ], { stdio: 'ignore' });
  return {
    privateKey: fs.readFileSync(KEY_PEM, 'utf8'),
    certificate: fs.readFileSync(CERT_PEM, 'utf8'),
  };
}
const KP = makeKeyPair();
const KID = 'testkid1';
const PROJECT = 'msfx-terminal-test';

// Keypair KEDUA — dipakai untuk mensimulasikan token yang ditandatangani
// pihak lain (percobaan pemalsuan paling realistis).
const KP2 = (() => {
  const k2 = path.join(TMP, 'k2.pem'), c2 = path.join(TMP, 'c2.pem');
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes',
    '-keyout', k2, '-out', c2, '-days', '1', '-subj', '/CN=penyerang'], { stdio: 'ignore' });
  return { privateKey: fs.readFileSync(k2, 'utf8'), certificate: fs.readFileSync(c2, 'utf8') };
})();

const b64url = (buf) => Buffer.from(buf).toString('base64')
  .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

/** Bangun ID token bergaya Firebase, ditandatangani sungguhan. */
function makeToken(overrides = {}, opts = {}) {
  const now = Math.floor(Date.now() / 1000);
  const header = Object.assign({ alg: 'RS256', kid: KID, typ: 'JWT' }, opts.header || {});
  const payload = Object.assign({
    iss: 'https://securetoken.google.com/' + PROJECT,
    aud: PROJECT,
    sub: 'uid-member',
    auth_time: now - 10,
    iat: now - 10,
    exp: now + 3600,
    email: 'member@msfx.test',
    email_verified: true,
  }, overrides);

  const h = b64url(JSON.stringify(header));
  const p = b64url(JSON.stringify(payload));
  const signingInput = h + '.' + p;

  if (opts.alg === 'none') return signingInput + '.';
  if (opts.alg === 'HS256') {
    const mac = crypto.createHmac('sha256', 'rahasia').update(signingInput).digest();
    return signingInput + '.' + b64url(mac);
  }
  const key = opts.privateKey || KP.privateKey;
  const sig = crypto.sign('RSA-SHA256', Buffer.from(signingInput), key);
  return signingInput + '.' + b64url(sig);
}

// ------------------------------------------------------------- stub jaringan
const realFetch = global.fetch;
let fsDocs = {};        // uid -> fields dokumen users/{uid}
let fsShouldFail = false;
let jwksKeys = null;

function stubNetwork() {
  jwksKeys = { [KID]: KP.certificate };
  global.fetch = async (url) => {
    const u = String(url);
    const reply = (status, obj) => ({
      ok: status >= 200 && status < 300,
      status,
      headers: { get: (k) => (String(k).toLowerCase() === 'content-type' ? 'application/json' : null) },
      text: async () => JSON.stringify(obj),
    });
    if (u.includes('jwks') || u.includes('x509')) return reply(200, jwksKeys);
    if (u.includes('firestore')) {
      if (fsShouldFail) return reply(503, { error: 'firestore down' });
      const m = /\/users\/([^/?]+)/.exec(u);
      const uid = m ? decodeURIComponent(m[1]) : '';
      const doc = fsDocs[uid];
      if (!doc) return reply(404, { error: { message: 'NOT_FOUND' } });
      const fields = {};
      if (doc.role !== undefined) fields.role = { stringValue: doc.role };
      if (doc.isAdmin !== undefined) fields.isAdmin = { booleanValue: doc.isAdmin };
      if (doc.disabled !== undefined) fields.disabled = { booleanValue: doc.disabled };
      return reply(200, { name: 'projects/x/documents/users/' + uid, fields });
    }
    throw new Error('STUB: URL tak terduga ' + u);
  };
}
function restoreNetwork() { global.fetch = realFetch; }

function fresh(mod) {
  for (const k of Object.keys(require.cache)) {
    if (k.includes(path.join('netlify', 'functions'))) delete require.cache[k];
  }
  return require(mod);
}

const EVENT = (token, qs = {}) => ({
  httpMethod: 'GET',
  queryStringParameters: qs,
  headers: Object.assign(
    { 'x-nf-client-connection-ip': '198.51.100.' + Math.floor(Math.random() * 250) },
    token ? { authorization: 'Bearer ' + token } : {}
  ),
});
const bodyOf = (res) => JSON.parse(res.body);

function setEnv() {
  process.env.FIREBASE_PROJECT_ID = PROJECT;
  process.env.FIREBASE_JWKS_URL = 'https://jwks.test/keys';
  process.env.FIRESTORE_REST_BASE = 'https://firestore.test/v1/projects/p/databases/(default)/documents';
  delete process.env.REQUIRE_AUTH;
}

(async () => {
  stubNetwork();
  setEnv();

  // =========================================================================
  section('A. KEBIJAKAN ENTITLEMENT (_lib/entitlements.js)');

  await test('peringkat role: member < premium < vip < admin', async () => {
    const e = fresh(FN('_lib/entitlements.js'));
    assert.ok(e.rankOf('member') < e.rankOf('premium'));
    assert.ok(e.rankOf('premium') < e.rankOf('vip'));
    assert.ok(e.rankOf('vip') < e.rankOf('admin'));
  });

  await test('role "disabled" tidak pernah memenuhi apa pun', async () => {
    const e = fresh(FN('_lib/entitlements.js'));
    assert.equal(e.satisfies('disabled', 'member'), false);
    assert.equal(e.satisfies('disabled', 'premium'), false);
  });

  await test('role tak dikenal diperlakukan sebagai member (bukan ditolak diam-diam jadi admin)', async () => {
    const e = fresh(FN('_lib/entitlements.js'));
    assert.equal(e.normalizeRole('superadmin'), null);
    assert.equal(e.normalizeRole('ADMIN'), 'admin'); // case-insensitive utk nilai sah
    assert.equal(e.rankOf('entah-apa'), e.rankOf('member'));
  });

  // Kebijakan membership LAMA tetap diuji, dijalankan dengan gate dinyalakan
  // ulang (TERMINAL_OPEN_ACCESS=false). Ini jalur yang dipakai nanti saat
  // sistem akses Community diintegrasikan — kalau tes ini hilang, tidak ada
  // yang membuktikan gate masih bisa dihidupkan kembali.
  // PHASE 2: kebijakan berubah — ai_auto_signal & telegram_alerts naik dari
  // 'premium' ke 'vip', dan fitur dasar naik dari 'member' ke 'premium'.
  // Alasannya ada di _lib/entitlements.js (FEATURE_POLICY) dan
  // docs/ROLE-MATRIX-P2.md: MEMBER Community tidak pernah mendapat sesi
  // Terminal, dan akun Terminal lama (role default 'member') tidak boleh lagi
  // menarik data pasar berbayar tanpa membership Community.
  await test('gate AKTIF: ai_auto_signal butuh vip — member & premium ditolak', async () => {
    const prev = process.env.TERMINAL_OPEN_ACCESS;
    process.env.TERMINAL_OPEN_ACCESS = 'false';
    try {
      const e = fresh(FN('_lib/entitlements.js'));
      assert.equal(e.openAccessEnabled(), false);
      assert.equal(e.grantsFor('member').ai_auto_signal, false);
      assert.equal(e.grantsFor('premium').ai_auto_signal, false, 'premium tidak lagi cukup');
      assert.equal(e.grantsFor('vip').ai_auto_signal, true);
      assert.equal(e.grantsFor('priority').ai_auto_signal, true);
      assert.equal(e.grantsFor('admin').ai_auto_signal, true);
      // fitur dasar: member (akun lama) tidak dapat, premium ke atas dapat
      assert.equal(e.grantsFor('member').market_data, false, 'akun lama tanpa membership ditutup');
      assert.equal(e.grantsFor('premium').market_data, true);
      assert.equal(e.grantsFor('vip').market_data, true);
      // disabled tetap nol apa pun kebijakannya
      assert.equal(e.grantsFor('disabled').market_data, false);
      assert.equal(e.grantsFor('disabled').ai_auto_signal, false);
    } finally {
      if (prev === undefined) delete process.env.TERMINAL_OPEN_ACCESS;
      else process.env.TERMINAL_OPEN_ACCESS = prev;
    }
  });

  await test('gate AKTIF: nilai env yang mematikan akses terbuka dikenali', async () => {
    const prev = process.env.TERMINAL_OPEN_ACCESS;
    const e = fresh(FN('_lib/entitlements.js'));
    try {
      for (const v of ['false', 'FALSE', '0', 'off', 'no', ' False ']) {
        process.env.TERMINAL_OPEN_ACCESS = v;
        assert.equal(e.openAccessEnabled(), false, `"${v}" harus mematikan akses terbuka`);
      }
      for (const v of ['', 'true', '1', 'on', 'apa-saja']) {
        process.env.TERMINAL_OPEN_ACCESS = v;
        assert.equal(e.openAccessEnabled(), true, `"${v}" harus membiarkan akses terbuka`);
      }
    } finally {
      if (prev === undefined) delete process.env.TERMINAL_OPEN_ACCESS;
      else process.env.TERMINAL_OPEN_ACCESS = prev;
    }
  });

  await test('grant: market_data terbuka untuk member, admin_panel tidak', async () => {
    const e = fresh(FN('_lib/entitlements.js'));
    assert.equal(e.grantsFor('member').market_data, true);
    assert.equal(e.grantsFor('member').admin_panel, false);
    assert.equal(e.grantsFor('vip').admin_panel, false);
    assert.equal(e.grantsFor('admin').admin_panel, true);
  });

  // =========================================================================
  section('A2. AKSES TERBUKA TAHAP PENGUJIAN (direktif §2) — dan batasnya');
  // Yang diuji di sini bukan hanya "gembok hilang", tapi terutama bahwa
  // mematikan gate TIDAK membuka hal-hal yang dilarang dibuka direktif §2/§10.

  await test('terbuka: member dapat ai_auto_signal tanpa upgrade', async () => {
    const e = fresh(FN('_lib/entitlements.js'));
    assert.equal(e.openAccessEnabled(), true, 'default tahap ini = akses terbuka');
    assert.equal(e.grantsFor('member').ai_auto_signal, true);
    assert.equal(e.grantsFor('member').telegram_alerts, true);
  });

  await test('terbuka: BUKAN return true — admin_panel tetap khusus admin', async () => {
    const e = fresh(FN('_lib/entitlements.js'));
    for (const role of ['member', 'premium', 'vip']) {
      const g = e.grantsFor(role);
      assert.equal(g.admin_panel, false, `${role} tidak boleh dapat admin_panel`);
      assert.equal(g.publish_research, false, `${role} tidak boleh dapat publish_research`);
      assert.equal(g.manage_news_events, false, `${role} tidak boleh dapat manage_news_events`);
    }
    assert.equal(e.grantsFor('admin').admin_panel, true);
  });

  await test('terbuka: akun disabled TETAP tidak dapat apa pun', async () => {
    const e = fresh(FN('_lib/entitlements.js'));
    const g = e.grantsFor('disabled');
    assert.equal(Object.values(g).some(Boolean), false,
      'penonaktifan akun oleh admin harus tetap berfungsi saat akses terbuka');
    assert.equal(e.effectiveRole('disabled'), 'disabled', 'disabled tidak pernah dinaikkan');
  });

  await test('terbuka: role admin tidak diturunkan jadi vip', async () => {
    const e = fresh(FN('_lib/entitlements.js'));
    assert.equal(e.effectiveRole('admin'), 'admin');
    assert.equal(e.effectiveRole('member'), 'vip');
    assert.equal(e.effectiveRole('premium'), 'vip');
    assert.equal(e.effectiveRole('vip'), 'vip');
  });

  await test('terbuka: tidak ada fitur admin yang bocor ke OPEN_ACCESS_TIER', async () => {
    const e = fresh(FN('_lib/entitlements.js'));
    // Tier akses terbuka harus berada DI BAWAH admin. Kalau suatu saat
    // seseorang mengubahnya jadi 'admin', tes ini yang menangkapnya.
    assert.ok(e.rankOf(e.OPEN_ACCESS_TIER) < e.rankOf('admin'),
      `OPEN_ACCESS_TIER (${e.OPEN_ACCESS_TIER}) harus di bawah admin`);
    assert.deepEqual(e.ADMIN_ONLY_FEATURES.slice().sort(),
      ['admin_panel', 'manage_news_events', 'publish_research']);
  });

  await test('terbuka: role asli tidak dipalsukan (tidak ada label Premium karangan)', async () => {
    const e = fresh(FN('_lib/entitlements.js'));
    // normalizeRole/ROLE_LABEL tetap memetakan role ASLI. Label "Premium"
    // hanya boleh muncul untuk akun yang memang premium.
    // PHASE 2: label member diperjelas menjadi "Member (akun lama)" supaya
    // pengguna tahu akunnya bukan akun jembatan Community. Yang tidak boleh
    // berubah: label tidak pernah mengarang tier berbayar.
    assert.equal(e.ROLE_LABEL[e.normalizeRole('member')], 'Member (akun lama)');
    assert.notEqual(e.ROLE_LABEL[e.normalizeRole('member')], 'Premium');
    assert.notEqual(e.ROLE_LABEL[e.normalizeRole('member')], 'VIP');
    assert.notEqual(e.ROLE_LABEL[e.normalizeRole('member')], 'Priority');
  });

  // =========================================================================
  section('B. VERIFIKASI ID TOKEN (_lib/auth.js) — tanda tangan sungguhan');

  await test('token sah terverifikasi', async () => {
    const { verifyIdToken } = fresh(FN('_lib/auth.js'));
    const p = await verifyIdToken(makeToken(), { projectId: PROJECT });
    assert.equal(p.sub, 'uid-member');
    assert.equal(p.aud, PROJECT);
  });

  await test('alg "none" DITOLAK', async () => {
    const { verifyIdToken } = fresh(FN('_lib/auth.js'));
    await assert.rejects(
      () => verifyIdToken(makeToken({}, { alg: 'none', header: { alg: 'none', kid: KID } }), { projectId: PROJECT }),
      /Algoritma token tidak diizinkan/);
  });

  await test('alg HS256 (symmetric) DITOLAK', async () => {
    const { verifyIdToken } = fresh(FN('_lib/auth.js'));
    await assert.rejects(
      () => verifyIdToken(makeToken({}, { alg: 'HS256', header: { alg: 'HS256', kid: KID } }), { projectId: PROJECT }),
      /Algoritma token tidak diizinkan/);
  });

  await test('token ditandatangani kunci lain DITOLAK  [pemalsuan]', async () => {
    const { verifyIdToken } = fresh(FN('_lib/auth.js'));
    await assert.rejects(
      () => verifyIdToken(makeToken({ role: 'admin' }, { privateKey: KP2.privateKey }), { projectId: PROJECT }),
      /Tanda tangan ID token tidak sah/);
  });

  await test('payload diubah setelah ditandatangani DITOLAK  [pemalsuan]', async () => {
    const { verifyIdToken } = fresh(FN('_lib/auth.js'));
    const t = makeToken({ role: 'member' });
    const [h, p, s] = t.split('.');
    const tampered = JSON.parse(Buffer.from(p.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString());
    tampered.role = 'admin';
    const forged = h + '.' + b64url(JSON.stringify(tampered)) + '.' + s;
    await assert.rejects(() => verifyIdToken(forged, { projectId: PROJECT }), /Tanda tangan ID token tidak sah/);
  });

  await test('audience project lain DITOLAK', async () => {
    const { verifyIdToken } = fresh(FN('_lib/auth.js'));
    await assert.rejects(
      () => verifyIdToken(makeToken({ aud: 'project-lain' }), { projectId: PROJECT }), /Audience/);
  });

  await test('issuer salah DITOLAK', async () => {
    const { verifyIdToken } = fresh(FN('_lib/auth.js'));
    await assert.rejects(
      () => verifyIdToken(makeToken({ iss: 'https://evil.test/' + PROJECT }), { projectId: PROJECT }), /Issuer/);
  });

  await test('token kedaluwarsa DITOLAK', async () => {
    const { verifyIdToken } = fresh(FN('_lib/auth.js'));
    const now = Math.floor(Date.now() / 1000);
    await assert.rejects(
      () => verifyIdToken(makeToken({ exp: now - 600, iat: now - 1200 }), { projectId: PROJECT }), /kedaluwarsa/);
  });

  await test('iat di masa depan DITOLAK', async () => {
    const { verifyIdToken } = fresh(FN('_lib/auth.js'));
    const now = Math.floor(Date.now() / 1000);
    await assert.rejects(
      () => verifyIdToken(makeToken({ iat: now + 9999, exp: now + 99999 }), { projectId: PROJECT }), /masa depan/);
  });

  await test('kid tidak dikenal DITOLAK', async () => {
    const { verifyIdToken } = fresh(FN('_lib/auth.js'));
    await assert.rejects(
      () => verifyIdToken(makeToken({}, { header: { alg: 'RS256', kid: 'kid-palsu' } }), { projectId: PROJECT }),
      /kid pada token tidak cocok/);
  });

  await test('tanpa FIREBASE_PROJECT_ID di mana pun → not_configured (fail closed)', async () => {
    const { verifyIdToken } = fresh(FN('_lib/auth.js'));
    // Harus dikosongkan di env JUGA: kode produksi sengaja jatuh ke
    // process.env.FIREBASE_PROJECT_ID kalau opsi tidak diberikan.
    const saved = process.env.FIREBASE_PROJECT_ID;
    delete process.env.FIREBASE_PROJECT_ID;
    try {
      await assert.rejects(() => verifyIdToken(makeToken(), {}), /FIREBASE_PROJECT_ID/);
    } finally {
      process.env.FIREBASE_PROJECT_ID = saved;
    }
  });

  // =========================================================================
  section('C. PENENTUAN ROLE (_lib/auth.js resolveRole)');

  await test('custom claim role=premium dipakai, sumber custom_claim', async () => {
    const a = fresh(FN('_lib/auth.js'));
    const t = makeToken({ sub: 'u1', role: 'premium' });
    const p = await a.verifyIdToken(t, { projectId: PROJECT });
    const r = await a.resolveRole(p, t, PROJECT);
    assert.equal(r.role, 'premium');
    assert.equal(r.source, 'custom_claim');
  });

  await test('tanpa claim → role dari Firestore users/{uid}.role', async () => {
    const a = fresh(FN('_lib/auth.js'));
    fsDocs = { u2: { role: 'vip' } };
    const t = makeToken({ sub: 'u2' });
    const p = await a.verifyIdToken(t, { projectId: PROJECT });
    const r = await a.resolveRole(p, t, PROJECT);
    assert.equal(r.role, 'vip');
    assert.equal(r.source, 'firestore');
  });

  await test('isAdmin:true lama tetap dihormati → admin', async () => {
    const a = fresh(FN('_lib/auth.js'));
    fsDocs = { u3: { isAdmin: true } };
    const t = makeToken({ sub: 'u3' });
    const p = await a.verifyIdToken(t, { projectId: PROJECT });
    const r = await a.resolveRole(p, t, PROJECT);
    assert.equal(r.role, 'admin');
  });

  await test('dokumen tanpa role → member (default, bukan premium)', async () => {
    const a = fresh(FN('_lib/auth.js'));
    fsDocs = { u4: { isAdmin: false } };
    const t = makeToken({ sub: 'u4' });
    const p = await a.verifyIdToken(t, { projectId: PROJECT });
    const r = await a.resolveRole(p, t, PROJECT);
    assert.equal(r.role, 'member');
  });

  await test('akun disabled → role disabled', async () => {
    const a = fresh(FN('_lib/auth.js'));
    fsDocs = { u5: { role: 'premium', disabled: true } };
    const t = makeToken({ sub: 'u5' });
    const p = await a.verifyIdToken(t, { projectId: PROJECT });
    const r = await a.resolveRole(p, t, PROJECT);
    assert.equal(r.role, 'disabled');
  });

  await test('Firestore gagal dibaca → member + peringatan (FAIL CLOSED)', async () => {
    const a = fresh(FN('_lib/auth.js'));
    fsShouldFail = true;
    const t = makeToken({ sub: 'u6' });
    const p = await a.verifyIdToken(t, { projectId: PROJECT });
    const r = await a.resolveRole(p, t, PROJECT);
    fsShouldFail = false;
    assert.equal(r.role, 'member', 'kegagalan baca TIDAK BOLEH jadi akses lebih tinggi');
    assert.match(r.source, /read_failed/);
    assert.ok(r.warning);
  });

  await test('claim role ngawur ("superadmin") diabaikan, jatuh ke Firestore  [pemalsuan]', async () => {
    const a = fresh(FN('_lib/auth.js'));
    fsDocs = { u7: { role: 'member' } };
    const t = makeToken({ sub: 'u7', role: 'superadmin' });
    const p = await a.verifyIdToken(t, { projectId: PROJECT });
    const r = await a.resolveRole(p, t, PROJECT);
    assert.equal(r.role, 'member');
  });

  // =========================================================================
  section('D. GATING ENDPOINT (guard + requireFeature)');

  async function callEntitlement(token) {
    const { handler } = fresh(FN('entitlement.js'));
    return handler(EVENT(token));
  }

  await test('BELUM LOGIN: tanpa Authorization → 401 no_token', async () => {
    const res = await callEntitlement(null);
    assert.equal(res.statusCode, 401);
    const b = bodyOf(res);
    assert.equal(b.ok, false);
    assert.equal(b.code, 'no_token');
  });

  await test('BELUM LOGIN: token sampah → 401', async () => {
    const res = await callEntitlement('bukan.token.sama.sekali');
    assert.equal(res.statusCode, 401);
  });

  /* ══════════════════════════════════════════════════════════════════════
     PHASE 2 — KONTRAK `entitlement` BERUBAH
     ──────────────────────────────────────────────────────────────────────
     Terminal tidak lagi punya membership sendiri. Role berasal dari MSFX
     Private Chat Community dan DIVALIDASI ULANG setiap ≤60 detik, sehingga
     endpoint ini sekarang menuntut header X-MSFX-Community-Token.

     Suite ini menguji sisi PENOLAKANNYA (yang bisa diuji tanpa harness dua
     token): tanpa validasi Community, SIAPA PUN mendapat NOL fitur — termasuk
     token yang membawa custom claim `role: admin`. Matriks role-feature penuh
     dan perilaku pencabutan izin diuji di tests/p2/entitlement-revalidate.test.js
     yang punya harness dua token lengkap.
     ══════════════════════════════════════════════════════════════════════ */

  await test('akun Terminal LAMA (uid tanpa prefix c_) → NOL fitur, dijelaskan apa adanya', async () => {
    fsDocs = { 'uid-member': { role: 'member' } };
    const res = await callEntitlement(makeToken({ sub: 'uid-member' }));
    const b = bodyOf(res);
    assert.equal(res.statusCode, 200);
    assert.equal(b.code, 'legacy_terminal_account');
    assert.equal(b.revalidated, false);
    assert.equal(b.role, 'disabled');
    for (const [f, v] of Object.entries(b.features)) {
      assert.equal(v, false, 'fitur ' + f + ' bocor untuk akun lama');
    }
    assert.match(b.accessNote, /Community/, 'pengguna harus diberi tahu cara masuk yang benar');
  });

  await test('akun jembatan TANPA token Community → NOL fitur (fail closed), bukan pakai claim', async () => {
    const res = await callEntitlement(makeToken({ sub: 'c_cuid-1', role: 'vip' }));
    const b = bodyOf(res);
    assert.equal(res.statusCode, 200);
    assert.equal(b.code, 'community_token_required');
    assert.equal(b.needsCommunityToken, true);
    assert.equal(b.revalidated, false);
    for (const [f, v] of Object.entries(b.features)) {
      assert.equal(v, false, 'fitur ' + f + ' diberikan hanya berdasarkan claim token');
    }
  });

  await test('claim role:"admin" TANPA validasi Community tetap NOL fitur', async () => {
    // Ini inti perubahan Phase 2: claim di dalam ID token berlaku 1 jam, jadi
    // claim TIDAK boleh jadi kata akhir. Kalau tes ini gagal, pencabutan izin
    // saat sesi aktif tidak berfungsi.
    const res = await callEntitlement(makeToken({ sub: 'c_cuid-1', role: 'admin' }));
    const b = bodyOf(res);
    assert.equal(b.features.admin_panel, false, 'admin_panel dibuka hanya dari claim');
    assert.equal(b.features.market_data, false);
    assert.equal(b.code, 'community_token_required');
  });

  await test('akses terbuka TIDAK membatalkan kewajiban validasi Community', async () => {
    const prev = process.env.TERMINAL_OPEN_ACCESS;
    process.env.TERMINAL_OPEN_ACCESS = 'true';
    try {
      const res = await callEntitlement(makeToken({ sub: 'c_cuid-1', role: 'vip' }));
      const b = bodyOf(res);
      assert.equal(b.openAccess, true, 'kondisi gate dilaporkan apa adanya');
      assert.equal(b.code, 'community_token_required');
      for (const [f, v] of Object.entries(b.features)) {
        assert.equal(v, false, 'akses terbuka tidak boleh melewati validasi identitas');
      }
    } finally {
      if (prev === undefined) delete process.env.TERMINAL_OPEN_ACCESS;
      else process.env.TERMINAL_OPEN_ACCESS = prev;
    }
  });

  await test('DISABLED (terbuka): tetap ditolak di guard, tidak sampai ke fitur', async () => {
    fsDocs = { 'uid-dis': { role: 'disabled' } };
    const res = await callEntitlement(makeToken({ sub: 'uid-dis' }));
    // Akun yang dinonaktifkan admin ditolak lebih awal — di guard, sebelum
    // perhitungan fitur. Akses terbuka tidak mengubah ini sama sekali.
    assert.equal(res.statusCode, 403, 'akun dinonaktifkan harus tetap 403 saat akses terbuka');
    const b = bodyOf(res);
    assert.equal(b.ok, false);
    assert.equal(b.features, undefined, 'tidak ada daftar fitur yang dibocorkan');
  });

  // PREMIUM / VIP / PRIORITY / ADMIN melalui entitlement: dipindahkan ke
  // tests/p2/entitlement-revalidate.test.js karena sejak Phase 2 jawabannya
  // bergantung pada role Community, bukan pada claim token. Kebijakan
  // fiturnya sendiri tetap diuji langsung di §A2 lewat grantsFor().
  await test('kebijakan fitur per role tetap diuji langsung (tanpa jaringan)', async () => {
    const e = fresh(FN('_lib/entitlements.js'));
    const prev = process.env.TERMINAL_OPEN_ACCESS;
    process.env.TERMINAL_OPEN_ACCESS = 'false';
    try {
      assert.equal(e.grantsFor('premium').ai_auto_signal, false);
      assert.equal(e.grantsFor('premium').market_data, true);
      assert.equal(e.grantsFor('vip').ai_auto_signal, true);
      assert.equal(e.grantsFor('vip').telegram_alerts, true);
      assert.equal(e.grantsFor('vip').admin_panel, false);
      assert.equal(e.grantsFor('priority').ai_auto_signal, true);
      assert.equal(e.grantsFor('priority').admin_panel, false);
      assert.equal(e.grantsFor('admin').admin_panel, true);
      assert.equal(e.grantsFor('admin').publish_research, true);
    } finally {
      if (prev === undefined) delete process.env.TERMINAL_OPEN_ACCESS;
      else process.env.TERMINAL_OPEN_ACCESS = prev;
    }
  });

  await test('DISABLED: ditolak 403 walau role premium', async () => {
    fsDocs = { 'uid-ban': { role: 'premium', disabled: true } };
    const res = await callEntitlement(makeToken({ sub: 'uid-ban' }));
    assert.equal(res.statusCode, 403);
    assert.match(bodyOf(res).error, /dinonaktifkan/i);
  });

  await test('PEMALSUAN: role dikirim lewat query string diabaikan', async () => {
    fsDocs = { 'uid-member': { role: 'member' } };
    const { handler } = fresh(FN('entitlement.js'));
    const res = await handler(EVENT(makeToken({ sub: 'uid-member' }), { role: 'admin', premium: 'true' }));
    const b = bodyOf(res);
    assert.equal(b.features.admin_panel, false);
    assert.notEqual(b.role, 'admin', 'role dari query string tidak boleh berpengaruh');
  });

  await test('PEMALSUAN: header X-Role / X-Premium diabaikan', async () => {
    fsDocs = { 'uid-member': { role: 'member' } };
    const { handler } = fresh(FN('entitlement.js'));
    const ev = EVENT(makeToken({ sub: 'uid-member' }));
    ev.headers['x-role'] = 'admin';
    ev.headers['x-premium'] = 'true';
    const res = await handler(ev);
    const b = bodyOf(res);
    assert.notEqual(b.role, 'admin', 'role dari header tidak boleh berpengaruh');
    assert.equal(b.features.admin_panel, false);
    // PHASE 2: satu-satunya header tambahan yang punya makna adalah
    // X-MSFX-Community-Token, dan isinya diverifikasi secara kriptografis.
    assert.equal(b.code, 'legacy_terminal_account');
  });

  // =========================================================================
  section('E. ENDPOINT DATA — bukan lagi open proxy');

  await test('quote TANPA token → 401 (dulu terbuka untuk siapa pun)', async () => {
    process.env.TWELVE_DATA_API_KEY = 'TEST';
    const { handler } = fresh(FN('quote.js'));
    const res = await handler(EVENT(null, { symbol: 'EUR/USD' }));
    assert.equal(res.statusCode, 401);
    assert.equal(bodyOf(res).authRequired, true);
  });

  // PHASE 2: `market_data` minimum naik ke 'premium'. Dua tes menggantikan
  // satu tes lama supaya perubahan ini punya bukti di KEDUA arah: tier yang
  // cukup tetap lolos, tier yang tidak cukup benar-benar ditolak.
  await test('quote DENGAN token premium → lolos ke jalur data', async () => {
    process.env.TWELVE_DATA_API_KEY = 'TEST';
    fsDocs = { 'uid-prem': { role: 'premium' } };
    const { handler } = fresh(FN('quote.js'));
    const prev = global.fetch;
    global.fetch = async (url) => {
      const u = String(url);
      if (u.includes('twelvedata')) {
        return { ok: true, status: 200,
          headers: { get: () => 'application/json' },
          text: async () => JSON.stringify({ symbol: 'EUR/USD', close: '1.1', previous_close: '1.0' }) };
      }
      return prev(url);
    };
    const res = await handler(EVENT(makeToken({ sub: 'uid-prem' }), { symbol: 'EUR/USD' }));
    global.fetch = prev;
    assert.equal(res.statusCode, 200);
    assert.equal(bodyOf(res).ok, true);
  });

  await test('quote DENGAN token member (akun lama) → 403, kuota API tidak terpakai', async () => {
    const prevGate = process.env.TERMINAL_OPEN_ACCESS;
    process.env.TERMINAL_OPEN_ACCESS = 'false';   // kondisi produksi Phase 2
    process.env.TWELVE_DATA_API_KEY = 'TEST';
    fsDocs = { 'uid-member': { role: 'member' } };
    try {
      const { handler } = fresh(FN('quote.js'));
      const prev = global.fetch;
      let providerCalled = false;
      global.fetch = async (url) => {
        if (String(url).includes('twelvedata')) { providerCalled = true; }
        return prev(url);
      };
      const res = await handler(EVENT(makeToken({ sub: 'uid-member' }), { symbol: 'EUR/USD' }));
      global.fetch = prev;
      assert.equal(res.statusCode, 403);
      assert.equal(bodyOf(res).code, 'insufficient_role');
      // Yang terpenting: penolakan terjadi SEBELUM provider dipanggil, jadi
      // akun tanpa membership tidak bisa menghabiskan kuota API berbayar.
      assert.equal(providerCalled, false, 'provider tidak boleh dipanggil untuk role yang ditolak');
    } finally {
      if (prevGate === undefined) delete process.env.TERMINAL_OPEN_ACCESS;
      else process.env.TERMINAL_OPEN_ACCESS = prevGate;
    }
  });

  await test('intelfeed TANPA token → 401', async () => {
    const { handler } = fresh(FN('intelfeed.js'));
    const res = await handler(EVENT(null));
    assert.equal(res.statusCode, 401);
  });

  await test('fedwatch TANPA token → 401', async () => {
    const { handler } = fresh(FN('fedwatch.js'));
    const res = await handler(EVENT(null));
    assert.equal(res.statusCode, 401);
  });

  await test('news TANPA token → 401', async () => {
    const { handler } = fresh(FN('news.js'));
    const res = await handler(EVENT(null, { topic: 'forex' }));
    assert.equal(res.statusCode, 401);
  });

  await test('health TETAP publik (diagnostik), tanpa membocorkan nilai env', async () => {
    process.env.FINNHUB_API_KEY = 'RAHASIA_UJI_123';
    const { handler } = fresh(FN('health.js'));
    const res = await handler(EVENT(null));
    assert.equal(res.statusCode, 200);
    assert.ok(!res.body.includes('RAHASIA_UJI_123'));
    assert.equal(bodyOf(res).auth.enforced, true);
  });

  await test('REQUIRE_AUTH=false membuka gerbang DAN dilaporkan sebagai peringatan', async () => {
    process.env.REQUIRE_AUTH = 'false';
    const { handler: h1 } = fresh(FN('intelfeed.js'));
    const res1 = await h1(EVENT(null));
    assert.notEqual(res1.statusCode, 401, 'dengan REQUIRE_AUTH=false seharusnya tidak 401');
    const { handler: h2 } = fresh(FN('health.js'));
    const b = bodyOf(await h2(EVENT(null)));
    assert.equal(b.auth.enforced, false);
    assert.match(b.auth.warning, /open proxy|terbuka untuk publik/i);
    delete process.env.REQUIRE_AUTH;
  });

  // =========================================================================
  section('F. KEBOCORAN & KETAHANAN');

  await test('respons entitlement tidak memuat ID token maupun env var', async () => {
    process.env.TWELVE_DATA_API_KEY = 'SECRET_TD_999';
    const t = makeToken({ sub: 'uid-prem', role: 'premium' });
    const res = await callEntitlement(t);
    assert.ok(!res.body.includes(t), 'ID token ikut dikembalikan ke client');
    assert.ok(!res.body.includes('SECRET_TD_999'));
  });

  await test('pesan 403 menyebut role yang dibutuhkan, bukan detail internal', async () => {
    const { guard } = fresh(FN('_lib/respond.js'));
    const h = guard(async () => ({ statusCode: 200, body: '{}' }), {
      requireAuth: true, requireFeature: 'ai_auto_signal', capacity: 50, refillPerSec: 10,
    });
    fsDocs = { 'uid-member': { role: 'member' } };
    const res = await h(EVENT(makeToken({ sub: 'uid-member' })));
    assert.equal(res.statusCode, 403);
    const b = bodyOf(res);
    assert.equal(b.code, 'insufficient_role');
    assert.equal(b.requiredRole, 'vip');
    assert.equal(b.currentRole, 'member');
    assert.ok(!/at Object|node_modules|\.js:\d+/.test(res.body), 'stack trace bocor');
  });

  await test('requireFeature untuk fitur tak dikenal → 500, bukan diloloskan', async () => {
    const { guard } = fresh(FN('_lib/respond.js'));
    const h = guard(async () => ({ statusCode: 200, body: '{}' }), {
      requireAuth: true, requireFeature: 'fitur_yang_tidak_ada', capacity: 50, refillPerSec: 10,
    });
    const res = await h(EVENT(makeToken({ sub: 'uid-prem', role: 'premium' })));
    assert.equal(res.statusCode, 500);
  });

  restoreNetwork();
  try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (e) {}

  console.log('\n' + '='.repeat(68));
  console.log(`UJI ROLE & AUTENTIKASI — ${passed} lulus, ${failed} gagal`);
  console.log('='.repeat(68));
  if (failed) {
    console.log('\nGAGAL:');
    failures.forEach((f) => console.log(' - ' + f.name + ': ' + f.message));
    process.exit(1);
  }
})().catch((e) => { console.error('\nFATAL:', e); process.exit(1); });
