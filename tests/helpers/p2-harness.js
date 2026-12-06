'use strict';
/**
 * HARNESS BERSAMA UNTUK UJI PHASE 2
 * ============================================================================
 * Menyediakan kriptografi NYATA (keypair RSA + sertifikat X.509 sungguhan,
 * token ditandatangani RS256) dan jaringan tiruan untuk dua project Firebase
 * sekaligus:
 *
 *   - sertifikat publik Google  → endpoint x509 tiruan
 *   - profiles/{uid} Community  → Firestore REST tiruan (project Community)
 *   - users/{uid} Terminal      → Firestore REST tiruan (project Terminal)
 *
 * Yang DIUJI adalah kode produksi; yang ditiru hanya jaringan. Tidak ada
 * fungsi perizinan yang di-stub — kalau sebuah tes lulus, yang lulus adalah
 * `_lib/auth.js`, `_lib/role-map.js`, `_lib/bridge-mint.js`, dan
 * `_lib/entitlements.js` yang asli.
 */

const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..');
// Logika function ada di _impl/ sejak migrasi runtime 18 Okt 2026; modul
// bersama _lib/ TIDAK ikut pindah, jadi namanya dibiarkan apa adanya.
const FN = (n) => path.join(ROOT, 'netlify', 'functions', n.startsWith('_') ? '' : '_impl', n);

const COMMUNITY_PROJECT = 'msfx-community';
const TERMINAL_PROJECT = 'msfx-terminal-pro2';
const KID = 'googlekid1';

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'msfx-p2h-'));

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

const KP_GOOGLE = makeCertKeyPair('securetoken-google');
const KP_ATTACKER = makeCertKeyPair('penyerang');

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

const b64url = (x) =>
  Buffer.from(typeof x === 'string' ? x : JSON.stringify(x)).toString('base64url');

/**
 * Bangun ID token Firebase sungguhan.
 * @param {object} claims klaim tambahan / penimpa
 * @param {object} opts { project, alg, signWith, tamper, header }
 */
function makeToken(claims = {}, opts = {}) {
  const project = opts.project || COMMUNITY_PROJECT;
  const now = Math.floor(Date.now() / 1000);
  const header = { alg: 'RS256', kid: KID, typ: 'JWT', ...(opts.header || {}) };
  const payload = {
    iss: 'https://securetoken.google.com/' + project,
    aud: project,
    sub: 'cuid-abc123',
    auth_time: now - 10,
    iat: now - 10,
    exp: now + 3600,
    email: 'member@msfx.test',
    email_verified: true,
    ...claims,
  };
  const si = b64url(header) + '.' + b64url(payload);
  if (opts.alg === 'none') return si + '.';
  if (opts.alg === 'HS256') {
    const h = b64url({ alg: 'HS256', kid: KID, typ: 'JWT' });
    const s2 = h + '.' + b64url(payload);
    return s2 + '.' + crypto.createHmac('sha256', 'x').update(s2).digest('base64url');
  }
  const key = opts.signWith === 'attacker' ? KP_ATTACKER.privateKey : KP_GOOGLE.privateKey;
  const sig = crypto.createSign('RSA-SHA256').update(si).sign(key, 'base64url');
  if (opts.tamper) {
    return b64url(header) + '.' + b64url({ ...payload, sub: 'cuid-penyusup' }) + '.' + sig;
  }
  return si + '.' + sig;
}

/** Token Community (default) dan token Terminal (project Terminal). */
const communityToken = (claims, opts) =>
  makeToken(claims, { ...opts, project: COMMUNITY_PROJECT });
const terminalToken = (claims, opts) =>
  makeToken(claims, { ...opts, project: TERMINAL_PROJECT });

// ───────────────────────────────────────────────────── jaringan tiruan ────
const state = {
  profiles: {},        // uid Community -> dokumen | 'DENIED' | undefined(404)
  terminalUsers: {},   // uid Terminal  -> dokumen | 'DENIED' | undefined(404)
  calls: [],           // riwayat panggilan Firestore
};

let realFetch = null;

function installFetch() {
  realFetch = global.fetch;
  global.fetch = async (url, init = {}) => {
    const u = String(url);
    const res = (status, obj) => ({
      ok: status >= 200 && status < 300,
      status,
      headers: { get: (h) => (String(h).toLowerCase() === 'content-type' ? 'application/json' : null) },
      text: async () => JSON.stringify(obj),
    });
    const authHeader =
      (init.headers && (init.headers.Authorization || init.headers.authorization)) || '';

    if (u.includes('x509') || u.includes('CERTS')) {
      return res(200, { [KID]: KP_GOOGLE.certificate });
    }

    const serveDoc = (store, uid, kind) => {
      state.calls.push({ kind, uid, auth: authHeader });
      const doc = store[uid];
      if (doc === undefined) return res(404, { error: { status: 'NOT_FOUND' } });
      if (doc === 'DENIED') return res(403, { error: { status: 'PERMISSION_DENIED' } });
      const fields = {};
      for (const [k, v] of Object.entries(doc)) {
        fields[k] = typeof v === 'boolean' ? { booleanValue: v } : { stringValue: String(v) };
      }
      return res(200, { fields });
    };

    if (u.includes('/profiles/')) {
      const uid = decodeURIComponent(u.split('/profiles/')[1].split('?')[0]);
      return serveDoc(state.profiles, uid, 'community_profile');
    }
    if (u.includes('/users/')) {
      const uid = decodeURIComponent(u.split('/users/')[1].split('?')[0]);
      return serveDoc(state.terminalUsers, uid, 'terminal_user');
    }
    throw new Error('fetch tak terduga dalam uji: ' + u);
  };
}
const restoreFetch = () => { if (realFetch) global.fetch = realFetch; };

/** Env standar: kondisi PRODUKSI Phase 2 (gate membership tertutup). */
function baseEnv() {
  process.env.FIREBASE_JWKS_URL = 'https://example.test/CERTS';
  process.env.COMMUNITY_FIRESTORE_REST_BASE = 'https://example.test/c/documents';
  process.env.FIRESTORE_REST_BASE = 'https://example.test/t/documents';
  process.env.COMMUNITY_PROJECT_ID = COMMUNITY_PROJECT;
  process.env.FIREBASE_PROJECT_ID = TERMINAL_PROJECT;
  process.env.TERMINAL_PROJECT_ID = TERMINAL_PROJECT;
  process.env.TERMINAL_SERVICE_ACCOUNT = FAKE_SA;
  process.env.TERMINAL_OPEN_ACCESS = 'false';
  process.env.REQUIRE_AUTH = 'true';
  delete process.env.ALLOWED_ORIGINS;
  state.profiles = {};
  state.terminalUsers = {};
  state.calls = [];
}

function fresh(p) {
  for (const k of Object.keys(require.cache)) {
    if (k.includes(path.join('netlify', 'functions'))) delete require.cache[k];
  }
  return require(p);
}

let ipSeq = 0;
/** Event Netlify untuk GET endpoint Terminal. */
function GET(terminalTok, communityTok, qs) {
  ipSeq++;
  return {
    httpMethod: 'GET',
    headers: {
      ...(terminalTok ? { authorization: 'Bearer ' + terminalTok } : {}),
      ...(communityTok ? { 'x-msfx-community-token': communityTok } : {}),
      'x-nf-client-connection-ip': '198.51.100.' + ((ipSeq % 250) + 1),
    },
    queryStringParameters: qs || null,
  };
}

/** Event Netlify untuk POST bridge. */
function POST(communityTok, body, qs) {
  ipSeq++;
  return {
    httpMethod: 'POST',
    headers: {
      ...(communityTok ? { authorization: 'Bearer ' + communityTok } : {}),
      'x-nf-client-connection-ip': '198.51.100.' + ((ipSeq % 250) + 1),
    },
    body: body === undefined ? '' : JSON.stringify(body),
    queryStringParameters: qs || null,
  };
}

const bodyOf = (res) => JSON.parse(res.body);

/** Verifikasi custom token dengan kunci publik pasangan service account. */
function verifyCustomToken(token) {
  const [h, p, s] = String(token).split('.');
  const okSig = crypto.verify(
    'RSA-SHA256',
    Buffer.from(h + '.' + p, 'utf8'),
    SA_KEYS.publicKey,
    Buffer.from(s, 'base64url')
  );
  if (!okSig) throw new Error('tanda tangan custom token tidak sah');
  return {
    header: JSON.parse(Buffer.from(h, 'base64url').toString()),
    payload: JSON.parse(Buffer.from(p, 'base64url').toString()),
  };
}

function cleanup() {
  restoreFetch();
  try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (e) {}
}

/** Runner tes minimal yang sama gayanya dengan suite Terminal yang ada. */
function makeRunner() {
  const st = { passed: 0, failed: 0, failures: [] };
  async function test(name, fn) {
    try { await fn(); st.passed++; console.log('  ✓ ' + name); }
    catch (e) {
      st.failed++; st.failures.push({ name, message: (e && e.message) || String(e) });
      console.log('  ✗ ' + name + '\n      ' + ((e && e.message) || e));
    }
  }
  const section = (t) => console.log('\n' + t);
  function finish(title) {
    console.log('\n====================================================================');
    console.log(title + ' — ' + st.passed + ' lulus, ' + st.failed + ' gagal');
    console.log('====================================================================');
    if (st.failed) {
      console.log('\nGAGAL:');
      for (const f of st.failures) console.log(' - ' + f.name + ': ' + f.message);
      process.exitCode = 1;
    }
  }
  return { test, section, finish, st };
}

module.exports = {
  ROOT, FN, COMMUNITY_PROJECT, TERMINAL_PROJECT, KID,
  KP_GOOGLE, KP_ATTACKER, SA_KEYS, FAKE_SA,
  makeToken, communityToken, terminalToken,
  state, installFetch, restoreFetch, baseEnv, fresh,
  GET, POST, bodyOf, verifyCustomToken, cleanup, makeRunner,
};
