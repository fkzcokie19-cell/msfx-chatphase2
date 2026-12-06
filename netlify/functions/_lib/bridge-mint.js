'use strict';
/**
 * MINT FIREBASE CUSTOM TOKEN UNTUK PROJECT TERMINAL
 * ============================================================================
 * Dipakai HANYA oleh netlify/functions/terminal-session.js.
 *
 * KENAPA CUSTOM TOKEN DAN BUKAN "PERCAYA SAJA TOKEN COMMUNITY":
 *   Terminal menulis dan membaca Firestore project `msfx-terminal-pro2` dari
 *   browser (journal, portfolio, alerts, settings privat). Operasi itu
 *   ditegakkan Firestore Security Rules, yang menuntut `request.auth` dari
 *   project ITU. ID token `msfx-community` punya `aud: "msfx-community"` dan
 *   akan ditolak Firestore Terminal. Jadi satu-satunya cara yang sah adalah
 *   menukar identitas Community yang sudah terverifikasi menjadi sesi Firebase
 *   Auth yang sah di project Terminal. Itulah custom token.
 *
 * KENAPA TANPA firebase-admin:
 *   Pola yang sama dengan netlify/functions/push.js dan netlify/lib/fsrest.js
 *   yang sudah berjalan di produksi Community: tanda tangan JWT RS256 dengan
 *   `crypto` bawaan Node. Tidak ada dependency baru untuk dipasang, diaudit,
 *   atau di-bundle, dan perilakunya bisa diuji tanpa jaringan.
 *
 * BATAS KEWENANGAN KUNCI INI:
 *   Service account Terminal di sini HANYA dipakai untuk menandatangani custom
 *   token. Ia tidak membaca, menulis, atau menghapus satu dokumen pun. Peran
 *   IAM minimum yang dibutuhkan: `Service Account Token Creator` (untuk
 *   menandatangani) — lihat docs/ENV-VARS-P2.md.
 *
 * YANG TIDAK BOLEH BERUBAH TANPA PERTIMBANGAN ULANG:
 *   - exp 5 menit. Firebase mengizinkan sampai 1 jam. Kita sengaja jauh lebih
 *     pendek: token ini hanya perlu hidup selama satu panggilan
 *     signInWithCustomToken. Jendela replay yang lebih panjang tidak memberi
 *     manfaat apa pun, hanya risiko.
 *   - `aud` wajib persis endpoint Identity Toolkit. Firebase menolak nilai
 *     lain, dan itu memang audience yang benar untuk token ini.
 */

const crypto = require('crypto');
// Normalisasi PEM dipakai bersama dengan backend Community (satu sumber),
// supaya kedua sisi memperlakukan private key dengan cara yang sama persis.
const PEM = require('../../lib/pem.js');

/** Audience yang DIWAJIBKAN Firebase untuk custom token. Jangan diubah. */
const CUSTOM_TOKEN_AUD =
  'https://identitytoolkit.googleapis.com/google.identity.identitytoolkit.v1.IdentityToolkit';

/** Masa berlaku custom token (detik). Firebase maksimum 3600; kita 300. */
const TOKEN_TTL_SEC = 300;

/** Nama claim yang DILARANG Firebase pada custom token (reserved). */
const RESERVED_CLAIMS = new Set([
  'acr', 'amr', 'at_hash', 'aud', 'auth_time', 'azp', 'cnf', 'c_hash', 'exp',
  'iat', 'iss', 'jti', 'nbf', 'nonce', 'sub', 'firebase', 'user_id',
]);

class MintError extends Error {
  constructor(message, code = 'mint_failed') {
    super(message);
    this.name = 'MintError';
    this.code = code;
  }
}

const b64url = (o) =>
  Buffer.from(typeof o === 'string' ? o : JSON.stringify(o)).toString('base64url');

/**
 * Baca & validasi service account dari environment.
 * Dipisah supaya kegagalan konfigurasi menghasilkan pesan yang menyebut
 * variabelnya, bukan "undefined is not an object" di tengah penandatanganan.
 */
function loadServiceAccount(envName = 'TERMINAL_SERVICE_ACCOUNT') {
  const raw = process.env[envName];
  if (!raw || !String(raw).trim()) {
    throw new MintError(
      `${envName} belum diset. Identity bridge tidak bisa menandatangani sesi Terminal. ` +
      'Lihat docs/ENV-VARS-P2.md — ini blocker I-1, bukan bug kode.',
      'not_configured'
    );
  }
  let sa;
  try {
    sa = JSON.parse(raw);
  } catch (e) {
    throw new MintError(`${envName} bukan JSON yang sah.`, 'not_configured');
  }
  if (!sa.client_email || !sa.private_key) {
    throw new MintError(
      `${envName} tidak memuat client_email dan/atau private_key.`,
      'not_configured'
    );
  }
  /* Private key dinormalisasi lewat netlify/lib/pem.js: `\n` ter-escape,
     CRLF, kunci satu baris tanpa pemisah sama sekali, dan kunci berspasi
     semuanya dirapikan jadi PEM yang sah.

     Kenapa ini penting dan bukan kemewahan: nilai ini disalin-tempel manusia
     ke dashboard Netlify, sering dari ponsel, dan sering dirampingkan karena
     batas 4 KB environment variable AWS Lambda. Begitu baris barunya hilang,
     JSON tetap sah dan pemeriksaan awalan di bawah tetap lolos — lalu
     penandatanganan gagal dengan `DECODER routines::unsupported`, pesan yang
     tidak menyebut sebabnya sama sekali. Itu terjadi sungguhan pada
     17 Okt 2026 dan sekaligus mematikan seluruh backend Community.

     Normalisasi ini TIDAK membuat kunci yang salah jadi diterima — ia hanya
     merapikan spasi dan baris baru. */
  const privateKey = PEM.normalizePrivateKey(sa.private_key);
  if (!/^-----BEGIN (RSA )?PRIVATE KEY-----/.test(privateKey.trim())) {
    throw new MintError(`${envName}.private_key bukan kunci privat PEM.`, 'not_configured');
  }
  // project_id opsional untuk menandatangani, tapi kalau ada kita periksa
  // supaya kunci project yang SALAH tidak lolos diam-diam.
  const expected = process.env.TERMINAL_PROJECT_ID || process.env.FIREBASE_PROJECT_ID;
  if (sa.project_id && expected && sa.project_id !== expected) {
    throw new MintError(
      `${envName} milik project "${sa.project_id}", padahal Terminal berjalan di ` +
      `"${expected}". Custom token dari project yang salah akan ditolak Firebase ` +
      'saat signInWithCustomToken.',
      'project_mismatch'
    );
  }
  return { clientEmail: sa.client_email, privateKey, projectId: sa.project_id || null };
}

/** Pastikan claim yang kita kirim tidak memakai nama reserved Firebase. */
function assertClaimsSafe(claims) {
  for (const k of Object.keys(claims || {})) {
    if (RESERVED_CLAIMS.has(k)) {
      throw new MintError(
        `Claim "${k}" adalah nama reserved Firebase dan akan membuat ` +
        'signInWithCustomToken gagal.',
        'reserved_claim'
      );
    }
  }
}

/**
 * Terbitkan custom token untuk satu uid.
 *
 * @param {string} uid uid di project Terminal (selalu berprefix `c_`)
 * @param {object} claims custom claims (role, cuid, crole, src)
 * @param {object} [opts] { now, ttlSec, envName } — untuk pengujian
 * @returns {{ token:string, expiresIn:number, expiresAt:number }}
 */
function mintCustomToken(uid, claims = {}, opts = {}) {
  if (!uid || typeof uid !== 'string' || uid.length > 128) {
    throw new MintError('uid custom token tidak sah (wajib string, maks 128 karakter).', 'bad_uid');
  }
  assertClaimsSafe(claims);

  const { clientEmail, privateKey } = loadServiceAccount(opts.envName);
  const nowSec = Math.floor((opts.now != null ? opts.now : Date.now()) / 1000);
  const ttl = Math.min(Math.max(Number(opts.ttlSec) || TOKEN_TTL_SEC, 60), 3600);

  const header = { alg: 'RS256', typ: 'JWT' };
  const payload = {
    iss: clientEmail,
    sub: clientEmail,
    aud: CUSTOM_TOKEN_AUD,
    iat: nowSec,
    exp: nowSec + ttl,
    uid,
    claims,
  };

  const signingInput = b64url(header) + '.' + b64url(payload);
  let signature;
  try {
    signature = crypto
      .createSign('RSA-SHA256')
      .update(signingInput)
      .sign(privateKey, 'base64url');
  } catch (e) {
    throw new MintError(
      'Gagal menandatangani custom token: ' + (e && e.message ? e.message : String(e)),
      'sign_failed'
    );
  }

  return {
    token: signingInput + '.' + signature,
    expiresIn: ttl,
    expiresAt: (nowSec + ttl) * 1000,
  };
}

module.exports = {
  MintError,
  CUSTOM_TOKEN_AUD,
  TOKEN_TTL_SEC,
  RESERVED_CLAIMS,
  loadServiceAccount,
  mintCustomToken,
};
