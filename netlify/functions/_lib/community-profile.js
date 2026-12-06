'use strict';
/**
 * BACA profiles/{uid} DARI PROJECT COMMUNITY — MEMAKAI ID TOKEN PENGGUNA
 * ============================================================================
 * Pembacaan ini sengaja TIDAK memakai service account.
 *
 * Firestore Rules Community sudah mengizinkan `match /profiles/{uid} { allow
 * read: if ok(); }` dengan `ok() = signedIn() && email_verified == true`.
 * Artinya ID token pengguna itu sendiri cukup untuk membaca profilnya, dan
 * pembacaan ini tetap TUNDUK pada Rules Community — persis seperti browser.
 *
 * Konsekuensinya, dan ini yang diinginkan:
 *   - Bridge TIDAK memegang kewenangan Admin di project Community.
 *     `FIREBASE_SERVICE_ACCOUNT` (service account Community) tidak dipakai di
 *     jalur ini sama sekali.
 *   - Kalau suatu hari Rules Community dipersempit sehingga member tidak boleh
 *     membaca profilnya sendiri, bridge akan GAGAL (fail closed) — bukan
 *     diam-diam tetap jalan dengan hak istimewa.
 *   - Satu-satunya kunci privat yang dipakai integrasi ini adalah service
 *     account project TERMINAL, dan itu hanya untuk MENANDATANGANI custom
 *     token (lihat bridge-mint.js) — tidak untuk membaca atau menulis data.
 *
 * Field yang dibaca: hanya `role`, `status`, dan `name`. Email TIDAK dibaca —
 * email ada di koleksi terpisah `members_private/{uid}` dan integrasi ini
 * tidak membutuhkannya (pemetaan identitas memakai UID, bukan email).
 */

const { fetchJson } = require('./http');

class ProfileError extends Error {
  constructor(message, code = 'profile_unreadable') {
    super(message);
    this.name = 'ProfileError';
    this.code = code;
  }
}

/** Ambil satu nilai skalar dari representasi Firestore REST. */
function scalar(field) {
  if (!field) return undefined;
  if ('stringValue' in field) return field.stringValue;
  if ('booleanValue' in field) return field.booleanValue;
  if ('integerValue' in field) return Number(field.integerValue);
  if ('doubleValue' in field) return field.doubleValue;
  if ('nullValue' in field) return null;
  return undefined;
}

/**
 * @param {string} uid UID Community (dari klaim `sub` token yang sudah diverifikasi)
 * @param {string} idToken ID token Community milik pengguna itu
 * @param {string} projectId project Community (`msfx-community`)
 * @returns {Promise<{role:string|undefined, status:string|undefined, name:string|undefined}|null>}
 *          null kalau dokumen profil tidak ada (404) — itu BUKAN error, itu
 *          fakta yang berarti "bukan member Community".
 */
async function readCommunityProfile(uid, idToken, projectId) {
  if (!uid) throw new ProfileError('UID kosong.', 'bad_request');
  if (!projectId) {
    throw new ProfileError(
      'COMMUNITY_PROJECT_ID belum diset — server tidak tahu project mana yang harus dibaca.',
      'not_configured'
    );
  }

  const base =
    process.env.COMMUNITY_FIRESTORE_REST_BASE ||
    `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/(default)/documents`;
  const url = `${base}/profiles/${encodeURIComponent(uid)}`;

  let doc;
  try {
    doc = await fetchJson(url, {
      timeoutMs: 8000,
      retries: 1,
      headers: { Authorization: 'Bearer ' + idToken },
    });
  } catch (e) {
    const msg = String((e && e.message) || e);
    // `fetchJson` menyetel e.status untuk respons HTTP non-OK; regex hanya
    // cadangan kalau error datang dari jalur lain.
    const status = e && typeof e.status === 'number' ? e.status : null;
    // 404 = profil tidak ada. Itu jawaban yang sah, bukan kegagalan.
    if (status === 404 || (status === null && /NOT_FOUND/i.test(msg))) return null;
    // 403/401 = Rules menolak. JANGAN diterjemahkan jadi "tidak ada profil",
    // karena itu akan terbaca sebagai penolakan biasa dan menyembunyikan
    // masalah konfigurasi Rules yang sebenarnya.
    if (status === 403 || status === 401 || (status === null && /PERMISSION_DENIED/i.test(msg))) {
      throw new ProfileError(
        'Firestore Community menolak pembacaan profil (403). Periksa Rules '
        + '`match /profiles/{uid} { allow read: if ok(); }` dan bahwa token '
        + 'membawa email_verified.',
        'rules_denied'
      );
    }
    throw new ProfileError('Profil Community tidak terbaca: ' + msg, 'profile_unreadable');
  }

  const f = (doc && doc.fields) || {};
  return {
    role: scalar(f.role),
    status: scalar(f.status),
    name: scalar(f.name),
  };
}

module.exports = { ProfileError, readCommunityProfile, scalar };
