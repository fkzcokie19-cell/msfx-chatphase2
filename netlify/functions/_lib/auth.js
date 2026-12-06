'use strict';
/**
 * VERIFIKASI FIREBASE ID TOKEN DI SISI SERVER — tanpa Firebase Admin SDK.
 * ============================================================================
 * KENAPA TANPA ADMIN SDK:
 *   Admin SDK butuh service account private key. Menaruh private key itu di
 *   environment Netlify berarti satu kebocoran env var = akses penuh ke
 *   seluruh database, MELEWATI Firestore Rules. Untuk kebutuhan di sini
 *   (memverifikasi "siapa pengguna ini dan apa role-nya"), itu kekuasaan yang
 *   jauh melebihi kebutuhan.
 *
 *   Yang dilakukan di sini: memverifikasi tanda tangan RS256 pada ID token
 *   memakai KUNCI PUBLIK Google. Kunci publik tidak rahasia. Tidak ada
 *   private key di mana pun. Dan untuk membaca role, function memakai ID
 *   TOKEN MILIK PENGGUNA ITU SENDIRI terhadap Firestore REST API — artinya
 *   function tetap tunduk pada Firestore Rules, persis seperti browser.
 *
 *   Konsekuensi yang harus dipahami: function ini TIDAK bisa menulis data
 *   atas nama pengguna lain, TIDAK bisa membaca dokumen yang pengguna itu
 *   sendiri tidak boleh baca, dan TIDAK bisa menetapkan custom claim.
 *   Menetapkan custom claim memang butuh Admin SDK — prosedurnya
 *   didokumentasikan terpisah di docs/ROLE_SYSTEM.md, dijalankan sebagai
 *   skrip sekali-pakai dari mesin Founder, bukan dari server ini.
 *
 * YANG DIVERIFIKASI PADA SETIAP TOKEN (semua wajib lulus):
 *   - header.alg === 'RS256'  (token "alg":"none" atau HS256 ditolak)
 *   - header.kid ada dan cocok dengan salah satu sertifikat publik Google
 *   - tanda tangan RSA-SHA256 sah terhadap kunci publik tersebut
 *   - iss === https://securetoken.google.com/<projectId>
 *   - aud === <projectId>            (token dari project lain ditolak)
 *   - exp > sekarang                  (token kedaluwarsa ditolak)
 *   - iat <= sekarang + toleransi
 *   - auth_time <= sekarang + toleransi
 *   - sub (uid) tidak kosong
 */

const crypto = require('crypto');
const { fetchJson } = require('./http');
const { normalizeRole } = require('./entitlements');

const GOOGLE_CERTS_URL =
  'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';

// Toleransi selisih jam server (detik).
const CLOCK_SKEW_SEC = 60;

let certCache = { keys: null, expiresAt: 0 };
const roleCache = new Map(); // uid -> { value, expiresAt }
const ROLE_CACHE_MS = 60 * 1000;

function b64urlToBuffer(s) {
  const pad = s.length % 4 === 0 ? '' : '='.repeat(4 - (s.length % 4));
  return Buffer.from(s.replace(/-/g, '+').replace(/_/g, '/') + pad, 'base64');
}

function jsonFromB64url(s) {
  return JSON.parse(b64urlToBuffer(s).toString('utf8'));
}

class AuthError extends Error {
  constructor(message, code = 'invalid_token') {
    super(message);
    this.name = 'AuthError';
    this.code = code;
    this.statusCode = code === 'no_token' ? 401 : code === 'forbidden' ? 403 : 401;
  }
}

/**
 * Ambil sertifikat publik Google (x509 PEM, dipetakan per kid).
 * Di-cache sampai batas `max-age` dari header Cache-Control (Google mengirim
 * ~6 jam). Kalau header tidak terbaca, default 1 jam.
 */
async function getGoogleCerts() {
  const now = Date.now();
  if (certCache.keys && certCache.expiresAt > now) return certCache.keys;

  const url = process.env.FIREBASE_JWKS_URL || GOOGLE_CERTS_URL;
  const keys = await fetchJson(url, { timeoutMs: 8000, retries: 1 });
  if (!keys || typeof keys !== 'object' || !Object.keys(keys).length) {
    throw new AuthError('Gagal memuat kunci publik Google untuk verifikasi token.', 'key_fetch_failed');
  }
  certCache = { keys, expiresAt: now + 60 * 60 * 1000 };
  return keys;
}

function publicKeyFromCert(pem) {
  // Node >= 15.6: X509Certificate. Sertifikat Google berbentuk PEM 'CERTIFICATE'.
  const cert = new crypto.X509Certificate(pem);
  return cert.publicKey;
}

/**
 * Verifikasi ID token Firebase.
 * @returns payload token (berisi sub/uid, email, dan custom claim bila ada)
 */
async function verifyIdToken(token, opts = {}) {
  const projectId = opts.projectId || process.env.FIREBASE_PROJECT_ID;
  if (!projectId) {
    throw new AuthError(
      'FIREBASE_PROJECT_ID belum diset — server tidak bisa memverifikasi token milik project mana.',
      'not_configured'
    );
  }
  if (!token || typeof token !== 'string') throw new AuthError('ID token tidak ada.', 'no_token');

  const parts = token.split('.');
  if (parts.length !== 3) throw new AuthError('Format ID token tidak valid.');

  let header, payload;
  try {
    header = jsonFromB64url(parts[0]);
    payload = jsonFromB64url(parts[1]);
  } catch (e) {
    throw new AuthError('ID token tidak bisa diurai.');
  }

  // --- algoritma: HARUS RS256. Menolak 'none' dan HMAC secara eksplisit. ---
  if (header.alg !== 'RS256') {
    throw new AuthError(`Algoritma token tidak diizinkan: ${header.alg}. Hanya RS256.`);
  }
  if (!header.kid) throw new AuthError('ID token tanpa key id (kid).');

  // --- tanda tangan ---
  const certs = await getGoogleCerts();
  const pem = certs[header.kid];
  if (!pem) throw new AuthError('kid pada token tidak cocok dengan kunci publik Google mana pun.');

  let pub;
  try {
    pub = publicKeyFromCert(pem);
  } catch (e) {
    throw new AuthError('Sertifikat publik tidak bisa dibaca.', 'key_fetch_failed');
  }

  const signed = Buffer.from(parts[0] + '.' + parts[1], 'utf8');
  const sig = b64urlToBuffer(parts[2]);
  const okSig = crypto.verify('RSA-SHA256', signed, pub, sig);
  if (!okSig) throw new AuthError('Tanda tangan ID token tidak sah.');

  // --- klaim ---
  const nowSec = Math.floor(Date.now() / 1000);
  const expectedIss = 'https://securetoken.google.com/' + projectId;

  if (payload.iss !== expectedIss) {
    throw new AuthError('Issuer token tidak cocok dengan project ini.');
  }
  if (payload.aud !== projectId) {
    throw new AuthError('Audience token tidak cocok dengan project ini.');
  }
  if (typeof payload.exp !== 'number' || payload.exp <= nowSec - CLOCK_SKEW_SEC) {
    throw new AuthError('ID token sudah kedaluwarsa. Muat ulang halaman untuk memperbarui sesi.', 'expired');
  }
  if (typeof payload.iat !== 'number' || payload.iat > nowSec + CLOCK_SKEW_SEC) {
    throw new AuthError('ID token diterbitkan di masa depan.');
  }
  if (payload.auth_time != null && payload.auth_time > nowSec + CLOCK_SKEW_SEC) {
    throw new AuthError('auth_time token tidak wajar.');
  }
  if (!payload.sub || typeof payload.sub !== 'string') {
    throw new AuthError('ID token tanpa subject (uid).');
  }

  return payload;
}

/**
 * Baca dokumen users/{uid} lewat Firestore REST API MEMAKAI ID TOKEN
 * PENGGUNA ITU SENDIRI.
 *
 * Artinya: pembacaan ini tunduk pada Firestore Rules. Kalau Rules melarang
 * pengguna membaca dokumennya sendiri, function ini pun tidak bisa. Tidak ada
 * hak istimewa di sini — itu memang yang diinginkan.
 */
async function readUserDoc(uid, idToken, projectId) {
  const base =
    process.env.FIRESTORE_REST_BASE ||
    `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/(default)/documents`;
  const url = `${base}/users/${encodeURIComponent(uid)}`;
  const doc = await fetchJson(url, {
    timeoutMs: 8000,
    retries: 1,
    headers: { Authorization: 'Bearer ' + idToken },
  });
  const f = (doc && doc.fields) || {};
  const pick = (name) => {
    const v = f[name];
    if (!v) return undefined;
    if ('stringValue' in v) return v.stringValue;
    if ('booleanValue' in v) return v.booleanValue;
    if ('integerValue' in v) return Number(v.integerValue);
    return undefined;
  };
  return { role: pick('role'), isAdmin: pick('isAdmin'), disabled: pick('disabled') };
}

/**
 * Tentukan role final beserta ASAL-USULNYA (dicantumkan di respons supaya
 * bisa diaudit dari luar: Anda bisa melihat role ini berasal dari custom
 * claim atau dari Firestore).
 */
async function resolveRole(payload, idToken, projectId) {
  // 1. Custom claim — paling kuat, sudah ikut terverifikasi lewat tanda tangan.
  const claimRole = normalizeRole(payload.role);
  if (claimRole) {
    return { role: claimRole, source: 'custom_claim', disabled: false };
  }

  // 2. Firestore (dibaca dengan token pengguna, tunduk Rules).
  const cached = roleCache.get(payload.sub);
  if (cached && cached.expiresAt > Date.now()) return cached.value;

  let result;
  try {
    const doc = await readUserDoc(payload.sub, idToken, projectId);
    if (doc.disabled === true) {
      result = { role: 'disabled', source: 'firestore', disabled: true };
    } else {
      const fsRole = normalizeRole(doc.role);
      if (fsRole) result = { role: fsRole, source: 'firestore', disabled: false };
      else if (doc.isAdmin === true) result = { role: 'admin', source: 'firestore:isAdmin', disabled: false };
      else result = { role: 'member', source: 'default', disabled: false };
    }
  } catch (e) {
    // Gagal membaca profil TIDAK boleh berarti "beri akses". Fail closed.
    result = {
      role: 'member',
      source: 'default:read_failed',
      disabled: false,
      warning: 'Profil pengguna tidak terbaca — role diturunkan ke member (fail closed).',
    };
  }

  roleCache.set(payload.sub, { value: result, expiresAt: Date.now() + ROLE_CACHE_MS });
  if (roleCache.size > 2000) roleCache.clear();
  return result;
}

/** Ambil bearer token dari header Authorization. */
function bearerFrom(event) {
  const h = (event && event.headers) || {};
  const raw = h.authorization || h.Authorization || '';
  const m = /^Bearer\s+(.+)$/i.exec(String(raw).trim());
  return m ? m[1].trim() : null;
}

/**
 * Autentikasi satu request. Mengembalikan { uid, email, role, source, token }.
 * Melempar AuthError kalau gagal — pemanggil mengubahnya jadi 401/403.
 */
async function authenticate(event) {
  const projectId = process.env.FIREBASE_PROJECT_ID;
  const token = bearerFrom(event);
  if (!token) throw new AuthError('Perlu login: header Authorization tidak ada.', 'no_token');

  const payload = await verifyIdToken(token, { projectId });
  const resolved = await resolveRole(payload, token, projectId);

  if (resolved.disabled || resolved.role === 'disabled') {
    throw new AuthError('Akun ini telah dinonaktifkan oleh admin.', 'forbidden');
  }

  return {
    uid: payload.sub,
    email: payload.email || null,
    emailVerified: payload.email_verified === true,
    role: resolved.role,
    roleSource: resolved.source,
    roleWarning: resolved.warning || null,
    token,
  };
}

function _resetForTests() {
  certCache = { keys: null, expiresAt: 0 };
  roleCache.clear();
}

module.exports = {
  AuthError,
  verifyIdToken,
  resolveRole,
  authenticate,
  bearerFrom,
  getGoogleCerts,
  _resetForTests,
};
