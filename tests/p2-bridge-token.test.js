'use strict';
/**
 * UJI IDENTITY BRIDGE — MSFX Ecosystem Phase 2
 * ============================================================================
 * Kriptografi NYATA, bukan stub. Keypair RSA dibuat sungguhan di sini, setiap
 * ID token Community benar-benar ditandatangani RS256, dan kode produksi
 * (`netlify/functions/_lib/auth.js`) memverifikasinya dengan `crypto.verify`.
 * Token palsu ditolak karena tanda tangannya memang tidak sah — bukan karena
 * test ini mengatakannya.
 *
 * Custom token yang diterbitkan `_lib/bridge-mint.js` juga diverifikasi
 * ulang di sini dengan kunci publik pasangannya, jadi yang diuji adalah
 * tanda tangan sungguhan, bukan bentuk string.
 *
 * Yang TIDAK bisa diuji di sini (dan ditandai BLOCKED di laporan, bukan PASS):
 *   - bahwa Firebase sungguhan menerima custom token ini
 *     (signInWithCustomToken butuh jaringan ke identitytoolkit)
 *   - bahwa service account produksi benar
 *     (service account Terminal belum dibuat — blocker I-1)
 *   - perilaku Firestore Rules sungguhan (butuh emulator — blocker B-2)
 *
 * Jalankan: node tests/p2/bridge-token.test.js
 */

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
// Logika function ada di _impl/ sejak migrasi runtime 18 Okt 2026; modul
// bersama _lib/ TIDAK ikut pindah, jadi namanya dibiarkan apa adanya.
const FN = (n) => path.join(ROOT, 'netlify', 'functions', n.startsWith('_') ? '' : '_impl', n);

let passed = 0, failed = 0;
const failures = [];
async function test(name, fn) {
  try { await fn(); passed++; console.log('  ✓ ' + name); }
  catch (e) {
    failed++; failures.push({ name, message: (e && e.message) || String(e) });
    console.log('  ✗ ' + name + '\n      ' + ((e && e.message) || e));
  }
}
const section = (t) => console.log('\n' + t);

function fresh(p) {
  for (const k of Object.keys(require.cache)) {
    if (k.includes(path.join('netlify', 'functions'))) delete require.cache[k];
  }
  return require(p);
}

// ───────────────────────────────────────────────────── kunci & token uji ───
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'msfx-p2-'));
const COMMUNITY_PROJECT = 'msfx-community';
const TERMINAL_PROJECT = 'msfx-terminal-pro2';
const KID = 'communitykid1';

/** Sertifikat X.509 sungguhan — bentuk yang sama dengan yang Google sajikan. */
function makeCertKeyPair(cn) {
  const key = path.join(TMP, cn + '.key'), cert = path.join(TMP, cn + '.crt');
  execFileSync('openssl', [
    'req', '-x509', '-newkey', 'rsa:2048', '-nodes',
    '-keyout', key, '-out', cert, '-days', '1', '-subj', '/CN=' + cn,
  ], { stdio: 'ignore' });
  return {
    privateKey: fs.readFileSync(key, 'utf8'),
    certificate: fs.readFileSync(cert, 'utf8'),
  };
}

const KP_GOOGLE = makeCertKeyPair('securetoken-google');   // penandatangan sah
const KP_ATTACKER = makeCertKeyPair('penyerang');           // pihak lain

/** Service account Terminal palsu, TAPI dengan keypair RSA sungguhan. */
const SA_KEYS = crypto.generateKeyPairSync('rsa', {
  modulusLength: 2048,
  publicKeyEncoding: { type: 'spki', format: 'pem' },
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
});
const FAKE_SA = JSON.stringify({
  type: 'service_account',
  project_id: TERMINAL_PROJECT,
  client_email: 'bridge@' + TERMINAL_PROJECT + '.iam.gserviceaccount.com',
  private_key: SA_KEYS.privateKey,
});

const b64url = (x) => Buffer.from(typeof x === 'string' ? x : JSON.stringify(x)).toString('base64url');

/** Bangun ID token Community bergaya Firebase, ditandatangani sungguhan. */
function makeCommunityToken(overrides = {}, opts = {}) {
  const now = Math.floor(Date.now() / 1000);
  const header = { alg: 'RS256', kid: KID, typ: 'JWT', ...(opts.header || {}) };
  const payload = {
    iss: 'https://securetoken.google.com/' + (opts.project || COMMUNITY_PROJECT),
    aud: opts.project || COMMUNITY_PROJECT,
    sub: 'cuid-abc123',
    auth_time: now - 10,
    iat: now - 10,
    exp: now + 3600,
    email: 'member@msfx.test',
    email_verified: true,
    ...overrides,
  };
  const signingInput = b64url(header) + '.' + b64url(payload);
  if (opts.alg === 'none') return signingInput + '.';
  if (opts.alg === 'HS256') {
    const h = b64url({ alg: 'HS256', kid: KID, typ: 'JWT' });
    const si = h + '.' + b64url(payload);
    return si + '.' + crypto.createHmac('sha256', 'rahasia').update(si).digest('base64url');
  }
  const key = opts.signWith === 'attacker' ? KP_ATTACKER.privateKey : KP_GOOGLE.privateKey;
  const sig = crypto.createSign('RSA-SHA256').update(signingInput).sign(key, 'base64url');
  if (opts.tamper) {
    // ubah payload SETELAH ditandatangani — tanda tangan harus jadi tidak sah
    const bad = b64url({ ...payload, sub: 'cuid-penyusup' });
    return b64url(header) + '.' + bad + '.' + sig;
  }
  return signingInput + '.' + sig;
}

// ─────────────────────────────────────── jaringan tiruan (certs + Firestore) ─
let PROFILES = {};          // uid -> dokumen profiles/{uid} (atau 404 bila absen)
let firestoreCalls = [];    // untuk memastikan token pengguna yang dipakai
let realFetch;

function installFetch() {
  realFetch = global.fetch;
  global.fetch = async (url, init = {}) => {
    const u = String(url);
    const jsonRes = (status, obj) => ({
      ok: status >= 200 && status < 300,
      status,
      headers: { get: (h) => (h.toLowerCase() === 'content-type' ? 'application/json' : null) },
      text: async () => JSON.stringify(obj),
    });

    if (u.includes('x509') || u.includes('CERTS')) {
      return jsonRes(200, { [KID]: KP_GOOGLE.certificate });
    }
    if (u.includes('/profiles/')) {
      const uid = decodeURIComponent(u.split('/profiles/')[1].split('?')[0]);
      firestoreCalls.push({
        uid,
        auth: (init.headers && (init.headers.Authorization || init.headers.authorization)) || '',
      });
      const doc = PROFILES[uid];
      if (doc === undefined) return jsonRes(404, { error: { status: 'NOT_FOUND' } });
      if (doc === 'DENIED') return jsonRes(403, { error: { status: 'PERMISSION_DENIED' } });
      const fields = {};
      for (const [k, v] of Object.entries(doc)) fields[k] = { stringValue: String(v) };
      return jsonRes(200, { name: 'projects/x/documents/profiles/' + uid, fields });
    }
    throw new Error('fetch tak terduga dalam uji: ' + u);
  };
}
const restoreFetch = () => { global.fetch = realFetch; };

function baseEnv() {
  process.env.FIREBASE_JWKS_URL = 'https://example.test/CERTS';
  process.env.COMMUNITY_FIRESTORE_REST_BASE = 'https://example.test/v1/documents';
  process.env.COMMUNITY_PROJECT_ID = COMMUNITY_PROJECT;
  process.env.FIREBASE_PROJECT_ID = TERMINAL_PROJECT;
  process.env.TERMINAL_PROJECT_ID = TERMINAL_PROJECT;
  process.env.TERMINAL_SERVICE_ACCOUNT = FAKE_SA;
  process.env.TERMINAL_OPEN_ACCESS = 'false';   // kondisi produksi Phase 2
  delete process.env.ALLOWED_ORIGINS;
}

const POST = (token, body) => ({
  httpMethod: 'POST',
  headers: {
    ...(token ? { authorization: 'Bearer ' + token } : {}),
    'x-nf-client-connection-ip': '10.0.0.' + Math.floor(Math.random() * 250 + 1),
  },
  body: body === undefined ? '' : JSON.stringify(body),
  queryStringParameters: null,
});

const bodyOf = (res) => JSON.parse(res.body);

async function callBridge(token, body, qs) {
  const { handler } = fresh(FN('terminal-session.js'));
  const ev = POST(token, body);
  if (qs) ev.queryStringParameters = qs;
  return handler(ev);
}

/** Verifikasi custom token memakai kunci PUBLIK pasangan service account. */
function verifyCustomToken(token) {
  const [h, p, s] = token.split('.');
  assert.ok(h && p && s, 'custom token tidak berbentuk JWT 3 bagian');
  const okSig = crypto.verify(
    'RSA-SHA256',
    Buffer.from(h + '.' + p, 'utf8'),
    SA_KEYS.publicKey,
    Buffer.from(s, 'base64url')
  );
  assert.equal(okSig, true, 'tanda tangan custom token tidak sah');
  return {
    header: JSON.parse(Buffer.from(h, 'base64url').toString()),
    payload: JSON.parse(Buffer.from(p, 'base64url').toString()),
  };
}

// ══════════════════════════════════════════════════════════════════════════
(async function run() {
  console.log('\n====================================================================');
  console.log('UJI IDENTITY BRIDGE — Community → Terminal (Phase 2)');
  console.log('====================================================================');

  installFetch();
  baseEnv();

  // ────────────────────────────────────────────────────────────────────────
  section('A. KEBIJAKAN AKSES (_lib/role-map.js) — keputusan Founder');

  await test('MEMBER ditolak masuk Terminal (keputusan Founder #1, tafsir harfiah)', async () => {
    const { decideAccess } = fresh(FN('_lib/role-map.js'));
    const d = decideAccess({ role: 'MEMBER', status: 'active' });
    assert.equal(d.allowed, false);
    assert.equal(d.code, 'tier_too_low');
    assert.equal(d.communityRole, 'MEMBER');
    // Penting: ditolak, BUKAN diturunkan ke tier terendah yang tetap dapat sesi
    assert.equal(d.terminalRole, 'disabled');
  });

  await test('pemetaan role Community → Terminal sesuai matriks yang disetujui', async () => {
    const { decideAccess } = fresh(FN('_lib/role-map.js'));
    const want = {
      FOUNDER: 'admin', ADMIN: 'admin', ANALYST: 'priority',
      MODERATOR: 'premium', PRIORITY: 'priority', VIP: 'vip',
    };
    for (const [cRole, tRole] of Object.entries(want)) {
      const d = decideAccess({ role: cRole, status: 'active' });
      assert.equal(d.allowed, true, cRole + ' seharusnya boleh masuk');
      assert.equal(d.terminalRole, tRole, cRole + ' → ' + tRole);
    }
  });

  await test('PRIORITY berperingkat di atas VIP dan di bawah ADMIN', async () => {
    const e = fresh(FN('_lib/entitlements.js'));
    assert.ok(e.ROLE_RANK.priority > e.ROLE_RANK.vip, 'priority harus di atas vip');
    assert.ok(e.ROLE_RANK.priority < e.ROLE_RANK.admin, 'priority harus di bawah admin');
  });

  await test('alias lama PREMIUM diperlakukan sebagai VIP (data lama tidak rusak)', async () => {
    const { decideAccess, normCommunityRole } = fresh(FN('_lib/role-map.js'));
    assert.equal(normCommunityRole('PREMIUM'), 'VIP');
    assert.equal(decideAccess({ role: 'PREMIUM', status: 'active' }).terminalRole, 'vip');
  });

  await test('status bukan active ditolak, apa pun role-nya', async () => {
    const { decideAccess } = fresh(FN('_lib/role-map.js'));
    for (const st of ['banned', 'suspended', 'inactive', '', undefined]) {
      const d = decideAccess({ role: 'FOUNDER', status: st });
      assert.equal(d.allowed, false, 'status ' + st + ' seharusnya ditolak');
      assert.equal(d.code, 'inactive');
    }
  });

  await test('tanpa profil Community → ditolak (fail closed, bukan jadi member)', async () => {
    const { decideAccess } = fresh(FN('_lib/role-map.js'));
    for (const p of [null, undefined]) {
      const d = decideAccess(p);
      assert.equal(d.allowed, false);
      assert.equal(d.code, 'no_profile');
    }
  });

  await test('role tak dikenal / ngawur ditolak, tidak ditebak', async () => {
    const { decideAccess } = fresh(FN('_lib/role-map.js'));
    for (const r of ['SUPERADMIN', 'root', '', 'ADMINISTRATOR', null, 123]) {
      const d = decideAccess({ role: r, status: 'active' });
      assert.equal(d.allowed, false, 'role ' + r + ' seharusnya ditolak');
      assert.equal(d.code, 'unknown_role');
    }
  });

  await test('setiap jalur penolakan menghasilkan NOL fitur (fail closed struktural)', async () => {
    const { decideAccess } = fresh(FN('_lib/role-map.js'));
    const { grantsFor } = fresh(FN('_lib/entitlements.js'));
    const denied = [
      decideAccess({ role: 'MEMBER', status: 'active' }),
      decideAccess({ role: 'FOUNDER', status: 'banned' }),
      decideAccess({ role: 'SUPERADMIN', status: 'active' }),
      decideAccess(null),
    ];
    for (const d of denied) {
      const g = grantsFor(d.terminalRole);
      for (const [f, v] of Object.entries(g)) {
        assert.equal(v, false, 'fitur ' + f + ' bocor pada jalur yang ditolak');
      }
    }
  });

  await test('UID Terminal diturunkan dari UID Community, bukan dari email', async () => {
    const { terminalUidFor, communityUidFrom } = fresh(FN('_lib/role-map.js'));
    assert.equal(terminalUidFor('cuid-abc123'), 'c_cuid-abc123');
    assert.equal(communityUidFrom('c_cuid-abc123'), 'cuid-abc123');
    // akun Terminal lama (hasil registrasi mandiri) bukan akun jembatan
    assert.equal(communityUidFrom('A1b2C3randomFirebaseUid'), null);
  });

  // ────────────────────────────────────────────────────────────────────────
  section('B. VERIFIKASI TOKEN COMMUNITY — tanda tangan sungguhan');

  await test('token Community yang sah → 200 + custom token', async () => {
    baseEnv();
    PROFILES = { 'cuid-abc123': { role: 'VIP', status: 'active', name: 'Budi' } };
    const res = await callBridge(makeCommunityToken());
    assert.equal(res.statusCode, 200, res.body);
    const b = bodyOf(res);
    assert.equal(b.ok, true);
    assert.equal(b.role, 'vip');
    assert.equal(b.communityRole, 'VIP');
    assert.equal(b.terminalUid, 'c_cuid-abc123');
    assert.ok(b.customToken, 'customToken tidak ada');
  });

  await test('token project LAIN ditolak 401 (aud tidak cocok)', async () => {
    baseEnv();
    PROFILES = { 'cuid-abc123': { role: 'VIP', status: 'active' } };
    const t = makeCommunityToken({}, { project: 'msfx-terminal-pro2' });
    const res = await callBridge(t);
    assert.equal(res.statusCode, 401);
    assert.equal(bodyOf(res).expectedAudience, COMMUNITY_PROJECT);
  });

  await test('alg:"none" ditolak', async () => {
    baseEnv();
    PROFILES = { 'cuid-abc123': { role: 'VIP', status: 'active' } };
    const res = await callBridge(makeCommunityToken({}, { alg: 'none' }));
    assert.equal(res.statusCode, 401);
  });

  await test('HS256 (kunci simetris) ditolak', async () => {
    baseEnv();
    PROFILES = { 'cuid-abc123': { role: 'VIP', status: 'active' } };
    const res = await callBridge(makeCommunityToken({}, { alg: 'HS256' }));
    assert.equal(res.statusCode, 401);
  });

  await test('token ditandatangani kunci lain ditolak', async () => {
    baseEnv();
    PROFILES = { 'cuid-abc123': { role: 'VIP', status: 'active' } };
    const res = await callBridge(makeCommunityToken({}, { signWith: 'attacker' }));
    assert.equal(res.statusCode, 401);
  });

  await test('payload diubah setelah ditandatangani ditolak', async () => {
    baseEnv();
    PROFILES = { 'cuid-penyusup': { role: 'FOUNDER', status: 'active' } };
    const res = await callBridge(makeCommunityToken({}, { tamper: true }));
    assert.equal(res.statusCode, 401);
  });

  await test('token kedaluwarsa ditolak', async () => {
    baseEnv();
    PROFILES = { 'cuid-abc123': { role: 'VIP', status: 'active' } };
    const now = Math.floor(Date.now() / 1000);
    const res = await callBridge(makeCommunityToken({ iat: now - 7200, exp: now - 3600 }));
    assert.equal(res.statusCode, 401);
    assert.equal(bodyOf(res).code, 'expired');
  });

  await test('tanpa header Authorization → 401', async () => {
    baseEnv();
    const res = await callBridge(null);
    assert.equal(res.statusCode, 401);
    assert.equal(bodyOf(res).code, 'no_token');
  });

  await test('email belum terverifikasi → 403, sesi tidak diterbitkan', async () => {
    baseEnv();
    PROFILES = { 'cuid-abc123': { role: 'FOUNDER', status: 'active' } };
    const res = await callBridge(makeCommunityToken({ email_verified: false }));
    assert.equal(res.statusCode, 403);
    assert.equal(bodyOf(res).code, 'email_unverified');
    assert.ok(!res.body.includes('customToken'), 'custom token bocor pada penolakan');
  });

  await test('metode selain POST → 405', async () => {
    baseEnv();
    const { handler } = fresh(FN('terminal-session.js'));
    for (const m of ['GET', 'PUT', 'DELETE']) {
      const res = await handler({ httpMethod: m, headers: {}, body: '' });
      assert.equal(res.statusCode, 405, m + ' seharusnya 405');
    }
  });

  // ────────────────────────────────────────────────────────────────────────
  section('C. PEMBACAAN ROLE — dari Firestore Community, bukan dari klien');

  await test('role dibaca dengan ID TOKEN PENGGUNA (tunduk Rules, bukan service account)', async () => {
    baseEnv();
    firestoreCalls = [];
    PROFILES = { 'cuid-abc123': { role: 'VIP', status: 'active' } };
    const t = makeCommunityToken();
    await callBridge(t);
    assert.equal(firestoreCalls.length, 1, 'profil harus dibaca tepat sekali');
    assert.equal(firestoreCalls[0].uid, 'cuid-abc123', 'uid dari klaim sub token');
    assert.equal(firestoreCalls[0].auth, 'Bearer ' + t,
      'pembacaan WAJIB memakai token pengguna — bukan kredensial istimewa');
  });

  await test('Rules Community menolak baca (403) dilaporkan apa adanya, bukan "bukan member"', async () => {
    baseEnv();
    PROFILES = { 'cuid-abc123': 'DENIED' };
    const res = await callBridge(makeCommunityToken());
    assert.equal(res.statusCode, 403);
    assert.equal(bodyOf(res).code, 'rules_denied');
  });

  await test('profil tidak ada (404) → 403 no_profile', async () => {
    baseEnv();
    PROFILES = {};
    const res = await callBridge(makeCommunityToken());
    assert.equal(res.statusCode, 403);
    assert.equal(bodyOf(res).code, 'no_profile');
  });

  await test('MEMBER Community: 403 dan TIDAK ada custom token di respons', async () => {
    baseEnv();
    PROFILES = { 'cuid-abc123': { role: 'MEMBER', status: 'active' } };
    const res = await callBridge(makeCommunityToken());
    assert.equal(res.statusCode, 403);
    assert.equal(bodyOf(res).code, 'tier_too_low');
    assert.ok(!res.body.includes('customToken'));
  });

  // ────────────────────────────────────────────────────────────────────────
  section('D. PEMALSUAN — nilai dari browser tidak pernah dipercaya');

  await test('role di BODY permintaan diabaikan sepenuhnya', async () => {
    baseEnv();
    PROFILES = { 'cuid-abc123': { role: 'VIP', status: 'active' } };
    const res = await callBridge(makeCommunityToken(), {
      role: 'admin', uid: 'cuid-founder', crole: 'FOUNDER', tier: 'admin',
    });
    assert.equal(res.statusCode, 200);
    const b = bodyOf(res);
    assert.equal(b.role, 'vip', 'role dari body tidak boleh berpengaruh');
    assert.equal(b.terminalUid, 'c_cuid-abc123', 'uid dari body tidak boleh berpengaruh');
    assert.equal(verifyCustomToken(b.customToken).payload.claims.role, 'vip');
  });

  await test('role di QUERY STRING diabaikan sepenuhnya', async () => {
    baseEnv();
    PROFILES = { 'cuid-abc123': { role: 'VIP', status: 'active' } };
    const res = await callBridge(makeCommunityToken(), undefined, { role: 'admin', uid: 'x' });
    assert.equal(res.statusCode, 200);
    assert.equal(bodyOf(res).role, 'vip');
  });

  await test('custom claim role PALSU di token Community diabaikan', async () => {
    baseEnv();
    // Penyerang tidak bisa membuat claim ini (butuh service account Community),
    // tapi kalaupun ada, bridge TIDAK membacanya — role selalu dari Firestore.
    PROFILES = { 'cuid-abc123': { role: 'VIP', status: 'active' } };
    const res = await callBridge(makeCommunityToken({ role: 'FOUNDER' }));
    assert.equal(res.statusCode, 200);
    assert.equal(bodyOf(res).communityRole, 'VIP');
    assert.equal(bodyOf(res).role, 'vip');
  });

  await test('body JSON rusak tidak membuat bridge gagal terbuka', async () => {
    baseEnv();
    PROFILES = { 'cuid-abc123': { role: 'VIP', status: 'active' } };
    const { handler } = fresh(FN('terminal-session.js'));
    const ev = POST(makeCommunityToken());
    ev.body = '{ ini bukan json';
    const res = await handler(ev);
    assert.equal(res.statusCode, 200, 'body tidak dibaca sama sekali, jadi tidak relevan');
    assert.equal(bodyOf(res).role, 'vip');
  });

  // ────────────────────────────────────────────────────────────────────────
  section('E. CUSTOM TOKEN — bentuk, audience, masa berlaku, tanda tangan');

  await test('custom token ditandatangani service account Terminal (verifikasi kunci publik)', async () => {
    baseEnv();
    PROFILES = { 'cuid-abc123': { role: 'PRIORITY', status: 'active' } };
    const res = await callBridge(makeCommunityToken());
    const { header, payload } = verifyCustomToken(bodyOf(res).customToken);
    assert.equal(header.alg, 'RS256');
    assert.equal(payload.iss, 'bridge@' + TERMINAL_PROJECT + '.iam.gserviceaccount.com');
    assert.equal(payload.sub, payload.iss, 'iss dan sub wajib sama untuk custom token');
  });

  await test('audience custom token persis endpoint Identity Toolkit', async () => {
    baseEnv();
    const { CUSTOM_TOKEN_AUD } = fresh(FN('_lib/bridge-mint.js'));
    PROFILES = { 'cuid-abc123': { role: 'VIP', status: 'active' } };
    const res = await callBridge(makeCommunityToken());
    assert.equal(verifyCustomToken(bodyOf(res).customToken).payload.aud, CUSTOM_TOKEN_AUD);
    assert.equal(CUSTOM_TOKEN_AUD,
      'https://identitytoolkit.googleapis.com/google.identity.identitytoolkit.v1.IdentityToolkit');
  });

  await test('masa berlaku 5 menit — jauh di bawah batas 1 jam Firebase', async () => {
    baseEnv();
    PROFILES = { 'cuid-abc123': { role: 'VIP', status: 'active' } };
    const res = await callBridge(makeCommunityToken());
    const b = bodyOf(res);
    const { payload } = verifyCustomToken(b.customToken);
    assert.equal(b.expiresIn, 300);
    assert.equal(payload.exp - payload.iat, 300);
    assert.ok(payload.exp - payload.iat <= 3600, 'melebihi batas Firebase');
    assert.ok(payload.exp - payload.iat < 3600, 'tidak boleh memakai batas maksimum');
  });

  await test('claims memuat role, cuid, crole, src — dan tidak memuat email', async () => {
    baseEnv();
    PROFILES = { 'cuid-abc123': { role: 'ANALYST', status: 'active' } };
    const res = await callBridge(makeCommunityToken());
    const { payload } = verifyCustomToken(bodyOf(res).customToken);
    assert.equal(payload.uid, 'c_cuid-abc123');
    assert.deepEqual(
      Object.keys(payload.claims).sort(),
      ['crole', 'cuid', 'role', 'src']
    );
    assert.equal(payload.claims.role, 'priority');
    assert.equal(payload.claims.crole, 'ANALYST');
    assert.equal(payload.claims.cuid, 'cuid-abc123');
    assert.equal(payload.claims.src, 'community');
    assert.ok(!JSON.stringify(payload).includes('@msfx.test'), 'email tidak boleh masuk token');
  });

  await test('claim dengan nama reserved Firebase ditolak, bukan dikirim', async () => {
    baseEnv();
    const { mintCustomToken, MintError } = fresh(FN('_lib/bridge-mint.js'));
    for (const bad of ['sub', 'aud', 'iss', 'exp', 'firebase', 'user_id']) {
      assert.throws(
        () => mintCustomToken('c_x', { [bad]: 'y' }),
        (e) => e instanceof MintError && e.code === 'reserved_claim',
        'claim reserved "' + bad + '" seharusnya ditolak'
      );
    }
  });

  await test('service account belum dipasang → 503 + kode blocker, bukan 500 misterius', async () => {
    baseEnv();
    delete process.env.TERMINAL_SERVICE_ACCOUNT;
    PROFILES = { 'cuid-abc123': { role: 'VIP', status: 'active' } };
    const res = await callBridge(makeCommunityToken());
    assert.equal(res.statusCode, 503);
    const b = bodyOf(res);
    assert.equal(b.code, 'not_configured');
    assert.equal(b.blocker, 'I-1');
    assert.ok(!res.body.includes('customToken'));
  });

  await test('service account project SALAH ditolak sebelum menandatangani', async () => {
    baseEnv();
    process.env.TERMINAL_SERVICE_ACCOUNT = JSON.stringify({
      project_id: 'project-lain',
      client_email: 'x@project-lain.iam.gserviceaccount.com',
      private_key: SA_KEYS.privateKey,
    });
    PROFILES = { 'cuid-abc123': { role: 'VIP', status: 'active' } };
    const res = await callBridge(makeCommunityToken());
    assert.equal(res.statusCode, 503);
    assert.equal(bodyOf(res).code, 'project_mismatch');
  });

  await test('private key bukan PEM → ditolak dengan pesan yang menyebut variabelnya', async () => {
    baseEnv();
    process.env.TERMINAL_SERVICE_ACCOUNT = JSON.stringify({
      project_id: TERMINAL_PROJECT,
      client_email: 'x@' + TERMINAL_PROJECT + '.iam.gserviceaccount.com',
      private_key: 'bukan-kunci',
    });
    PROFILES = { 'cuid-abc123': { role: 'VIP', status: 'active' } };
    const res = await callBridge(makeCommunityToken());
    assert.equal(res.statusCode, 503);
    assert.ok(/TERMINAL_SERVICE_ACCOUNT/.test(bodyOf(res).error));
  });

  await test('private key dengan \\n ter-escape (bentuk khas Netlify) tetap bekerja', async () => {
    baseEnv();
    process.env.TERMINAL_SERVICE_ACCOUNT = JSON.stringify({
      project_id: TERMINAL_PROJECT,
      client_email: 'bridge@' + TERMINAL_PROJECT + '.iam.gserviceaccount.com',
      private_key: SA_KEYS.privateKey.replace(/\n/g, '\\n'),
    });
    PROFILES = { 'cuid-abc123': { role: 'VIP', status: 'active' } };
    const res = await callBridge(makeCommunityToken());
    assert.equal(res.statusCode, 200, res.body);
    verifyCustomToken(bodyOf(res).customToken);
  });

  await test('TTL dijepit ke rentang aman walau diminta ekstrem', async () => {
    baseEnv();
    const { mintCustomToken } = fresh(FN('_lib/bridge-mint.js'));
    assert.equal(mintCustomToken('c_x', {}, { ttlSec: 1 }).expiresIn, 60);
    assert.equal(mintCustomToken('c_x', {}, { ttlSec: 999999 }).expiresIn, 3600);
  });

  await test('uid tidak sah ditolak sebelum menandatangani', async () => {
    baseEnv();
    const { mintCustomToken, MintError } = fresh(FN('_lib/bridge-mint.js'));
    for (const bad of ['', null, undefined, 'x'.repeat(129)]) {
      assert.throws(() => mintCustomToken(bad, {}),
        (e) => e instanceof MintError && e.code === 'bad_uid');
    }
  });

  // ────────────────────────────────────────────────────────────────────────
  section('F. KEBOCORAN & KEJUJURAN LABEL');

  await test('respons tidak memuat ID token Community maupun isi service account', async () => {
    baseEnv();
    PROFILES = { 'cuid-abc123': { role: 'VIP', status: 'active' } };
    const t = makeCommunityToken();
    const res = await callBridge(t);
    assert.ok(!res.body.includes(t), 'ID token Community ikut dikembalikan');
    assert.ok(!res.body.includes('PRIVATE KEY'), 'private key bocor');
    assert.ok(!res.body.includes('iam.gserviceaccount.com'), 'identitas service account bocor');
  });

  await test('pesan penolakan tidak membocorkan stack trace / jalur file', async () => {
    baseEnv();
    PROFILES = { 'cuid-abc123': { role: 'MEMBER', status: 'active' } };
    const res = await callBridge(makeCommunityToken());
    assert.ok(!/at Object|node_modules|\.js:\d+/.test(res.body), 'stack trace bocor');
  });

  await test('gate terbuka dilaporkan sebagai PERINGATAN, bukan disebut "Premium"', async () => {
    baseEnv();
    process.env.TERMINAL_OPEN_ACCESS = 'true';
    PROFILES = { 'cuid-abc123': { role: 'MODERATOR', status: 'active' } };
    const res = await callBridge(makeCommunityToken());
    const b = bodyOf(res);
    assert.equal(b.openAccess, true);
    assert.ok(/PERINGATAN/.test(b.accessNote), 'kondisi uji harus dinyatakan terang-terangan');
    assert.equal(b.role, 'premium', 'role hasil pemetaan tetap dilaporkan apa adanya');
    assert.ok(!/Premium ✓|Full Access/i.test(res.body), 'label tier palsu');
  });

  await test('gate tertutup (produksi): matriks role-feature benar-benar berlaku', async () => {
    baseEnv();   // TERMINAL_OPEN_ACCESS=false
    const cases = [
      ['MODERATOR', 'premium', { market_data: true, ai_auto_signal: false, admin_panel: false }],
      ['VIP', 'vip', { market_data: true, ai_auto_signal: true, admin_panel: false }],
      ['PRIORITY', 'priority', { market_data: true, ai_auto_signal: true, admin_panel: false }],
      ['ANALYST', 'priority', { market_data: true, ai_auto_signal: true, admin_panel: false }],
      ['ADMIN', 'admin', { market_data: true, ai_auto_signal: true, admin_panel: true }],
      ['FOUNDER', 'admin', { market_data: true, ai_auto_signal: true, admin_panel: true }],
    ];
    for (const [cRole, tRole, want] of cases) {
      PROFILES = { 'cuid-abc123': { role: cRole, status: 'active' } };
      const res = await callBridge(makeCommunityToken());
      assert.equal(res.statusCode, 200, cRole + ': ' + res.body);
      const b = bodyOf(res);
      assert.equal(b.role, tRole, cRole + ' → ' + tRole);
      for (const [f, v] of Object.entries(want)) {
        assert.equal(b.features[f], v, cRole + '.' + f + ' seharusnya ' + v);
      }
      assert.equal(b.openAccess, false);
    }
  });

  await test('rate limit bekerja: permintaan sesi beruntun dari satu IP ditahan', async () => {
    baseEnv();
    PROFILES = { 'cuid-abc123': { role: 'VIP', status: 'active' } };
    const { handler } = fresh(FN('terminal-session.js'));
    const ip = '203.0.113.77';
    let limited = false;
    for (let i = 0; i < 15; i++) {
      const ev = POST(makeCommunityToken());
      ev.headers['x-nf-client-connection-ip'] = ip;
      const res = await handler(ev);
      if (res.statusCode === 429) { limited = true; break; }
    }
    assert.equal(limited, true, 'tidak ada rate limit pada jalur penandatanganan');
  });

  // ────────────────────────────────────────────────────────────────────────
  restoreFetch();
  try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (e) {}

  console.log('\n====================================================================');
  console.log('UJI IDENTITY BRIDGE — ' + passed + ' lulus, ' + failed + ' gagal');
  console.log('====================================================================');
  if (failed) {
    console.log('\nGAGAL:');
    for (const f of failures) console.log(' - ' + f.name + ': ' + f.message);
    process.exit(1);
  }
})();
