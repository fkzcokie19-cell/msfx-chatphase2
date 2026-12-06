'use strict';
/**
 * GET /.netlify/functions/tp2-entitlement
 *   Header: Authorization: Bearer <ID token project msfx-terminal-pro2>
 *   Header: X-MSFX-Community-Token: <ID token project msfx-community>
 *
 * SATU-SATUNYA sumber kebenaran tentang "pengguna ini boleh apa".
 *
 * Frontend TIDAK memutuskan sendiri. Dulu keputusannya ada di
 * `isPremiumUser(){ return true; }` — satu baris di dalam HTML yang dikirim ke
 * browser, artinya siapa pun bisa mengubahnya lewat DevTools. Sekarang browser
 * bertanya ke endpoint ini, dan endpoint ini menjawab berdasarkan dua token
 * yang ditandatangani Google.
 *
 * ════════════════════════════════════════════════════════════════════════════
 * KENAPA DUA TOKEN — DAN KENAPA INI BUKAN KERUMITAN YANG SIA-SIA
 * ════════════════════════════════════════════════════════════════════════════
 * Masalah yang diselesaikan: PENCABUTAN IZIN SAAT SESI MASIH AKTIF
 * (persyaratan pengujian TAHAP 8 butir 5 & 6).
 *
 * Custom claim `role` ikut di dalam ID token Terminal, dan ID token Firebase
 * berlaku SATU JAM. Kalau endpoint ini mempercayai claim itu sebagai kata
 * akhir, maka member yang role-nya diturunkan atau akunnya dinonaktifkan di
 * Community masih memegang akses penuh sampai satu jam — dan selama itu
 * menarik data dari provider API berbayar. Itu lubang yang tidak bisa
 * diterima.
 *
 * Jadi role DIVALIDASI ULANG terhadap Community pada setiap panggilan
 * (dengan cache 60 detik per pengguna). Caranya: klien mengirim juga ID token
 * Community-nya, dan endpoint ini membaca `profiles/{uid}` MEMAKAI TOKEN
 * PENGGUNA ITU — tunduk Firestore Rules Community, tanpa service account.
 *
 * Tiga sifat yang didapat sekaligus:
 *   1. Role turun/akun dinonaktifkan → fitur tertutup dalam ≤ 60 detik,
 *      bukan ≤ 1 jam, tanpa pengguna perlu logout.
 *   2. Akun Community dihapus/dinonaktifkan di Firebase Auth → klien tidak
 *      bisa lagi menerbitkan ID token Community yang sah → endpoint ini
 *      menutup semua fitur. Fail closed tanpa jalur khusus.
 *   3. Endpoint ini TIDAK perlu kewenangan Admin di project Community.
 *      `FIREBASE_SERVICE_ACCOUNT` tidak dipakai di jalur ini sama sekali.
 *
 * Kalau token Community tidak dikirim: SELURUH fitur ditutup (bukan dibiarkan
 * terbuka berdasarkan claim). `needsCommunityToken: true` memberi tahu klien
 * untuk meminta token baru dari shell lalu memanggil ulang.
 *
 * ════════════════════════════════════════════════════════════════════════════
 * AKUN TERMINAL LAMA (tanpa prefix `c_`)
 * ════════════════════════════════════════════════════════════════════════════
 * Akun hasil registrasi mandiri Terminal (sebelum Phase 2) tidak punya UID
 * Community, jadi tidak bisa divalidasi. Akun itu mendapat NOL fitur dan
 * pesan yang menjelaskan cara migrasi — bukan diam-diam diberi akses.
 */

const { ok, guard } = require('../_lib/respond');
const {
  grantsFor, FEATURE_POLICY, ROLE_LABEL, VALID_ROLES,
  openAccessEnabled, effectiveRole, ADMIN_ONLY_FEATURES, OPEN_ACCESS_TIER,
} = require('../_lib/entitlements');
const { verifyIdToken, AuthError } = require('../_lib/auth');
const { readCommunityProfile, ProfileError } = require('../_lib/community-profile');
const { decideAccess, communityUidFrom } = require('../_lib/role-map');

/** Semua fitur tertutup — dipakai setiap kali validasi tidak bisa dituntaskan. */
const NO_FEATURES = () => {
  const out = {};
  for (const f of Object.keys(FEATURE_POLICY)) out[f] = false;
  return out;
};

/** Cache role Community: uid Community → { decision, expiresAt }. */
const revalidateCache = new Map();
const REVALIDATE_MS = 60 * 1000;

function cacheGet(cuid) {
  const hit = revalidateCache.get(cuid);
  if (hit && hit.expiresAt > Date.now()) return hit.decision;
  return null;
}
function cacheSet(cuid, decision) {
  revalidateCache.set(cuid, { decision, expiresAt: Date.now() + REVALIDATE_MS });
  if (revalidateCache.size > 2000) revalidateCache.clear();
}

const communityProjectId = () => process.env.COMMUNITY_PROJECT_ID || 'msfx-community';

function communityTokenFrom(event) {
  const h = (event && event.headers) || {};
  const raw = h['x-msfx-community-token'] || h['X-MSFX-Community-Token'] || '';
  return String(raw).replace(/^Bearer\s+/i, '').trim() || null;
}

const handler = async (event) => {
  const auth = event.auth; // dijamin ada: guard dipanggil dengan requireAuth
  const openAccess = openAccessEnabled();

  /** Bentuk respons bersama, supaya setiap cabang melaporkan hal yang sama. */
  const respond = (extra) =>
    ok(event, {
      uid: auth.uid,
      email: auth.email,
      emailVerified: auth.emailVerified,
      openAccess,
      openAccessTier: OPEN_ACCESS_TIER,
      adminOnlyFeatures: ADMIN_ONLY_FEATURES,
      policy: FEATURE_POLICY,
      validRoles: VALID_ROLES,
      revalidateSeconds: REVALIDATE_MS / 1000,
      note:
        'Role ditentukan server dari MSFX Private Chat Community dan divalidasi '
        + 'ulang setiap ' + REVALIDATE_MS / 1000 + ' detik. Nilai apa pun yang '
        + 'dikirim browser diabaikan.',
      ...extra,
    });

  // ── Akun jembatan? UID Terminal selalu "c_" + UID Community ──────────────
  const cuid = communityUidFrom(auth.uid);
  if (!cuid) {
    return respond({
      role: 'disabled',
      roleLabel: ROLE_LABEL.disabled,
      roleSource: 'legacy_account',
      communityRole: null,
      revalidated: false,
      features: NO_FEATURES(),
      code: 'legacy_terminal_account',
      accessNote:
        'Akun ini dibuat lewat registrasi Terminal lama dan tidak terhubung ke '
        + 'MSFX Private Chat Community. Masuk melalui Community untuk memakai '
        + 'Terminal. Data jurnal/portofolio akun lama tidak dihapus — lihat '
        + 'prosedur klaim di docs/MIGRASI-AKUN-P2.md.',
    });
  }

  // ── Token Community wajib ada untuk validasi ulang ───────────────────────
  const cToken = communityTokenFrom(event);
  if (!cToken) {
    return respond({
      role: auth.role,
      roleLabel: ROLE_LABEL[auth.role] || auth.role,
      roleSource: 'unvalidated',
      communityRole: null,
      revalidated: false,
      needsCommunityToken: true,
      features: NO_FEATURES(),
      code: 'community_token_required',
      accessNote:
        'Izin belum bisa divalidasi terhadap Community pada permintaan ini, '
        + 'jadi seluruh fitur ditutup (fail closed). Klien harus mengirim '
        + 'header X-MSFX-Community-Token lalu memanggil ulang.',
    });
  }

  // ── Validasi ulang (cache 60 detik) ──────────────────────────────────────
  let decision = cacheGet(cuid);
  let fromCache = decision !== null;

  if (!decision) {
    const cProject = communityProjectId();
    let cPayload;
    try {
      cPayload = await verifyIdToken(cToken, { projectId: cProject });
    } catch (e) {
      const code = e instanceof AuthError ? e.code : 'invalid_token';
      return respond({
        role: 'disabled', roleLabel: ROLE_LABEL.disabled, roleSource: 'revalidation_failed',
        communityRole: null, revalidated: false, features: NO_FEATURES(),
        code: 'community_token_invalid', communityTokenError: code,
        expectedAudience: cProject,
        accessNote:
          'Token Community tidak sah atau kedaluwarsa, jadi izin tidak bisa '
          + 'divalidasi dan seluruh fitur ditutup. Muat ulang halaman Community.',
      });
    }

    // Token Community HARUS milik orang yang sama dengan sesi Terminal ini.
    // Tanpa pemeriksaan ini, siapa pun yang punya sesi Terminal bisa
    // menumpangkan token Community milik akun ber-role lebih tinggi.
    if (cPayload.sub !== cuid) {
      return respond({
        role: 'disabled', roleLabel: ROLE_LABEL.disabled, roleSource: 'identity_mismatch',
        communityRole: null, revalidated: false, features: NO_FEATURES(),
        code: 'identity_mismatch',
        accessNote:
          'Token Community yang dikirim bukan milik akun sesi Terminal ini. '
          + 'Seluruh fitur ditutup.',
      });
    }
    if (cPayload.email_verified !== true) {
      return respond({
        role: 'disabled', roleLabel: ROLE_LABEL.disabled, roleSource: 'email_unverified',
        communityRole: null, revalidated: false, features: NO_FEATURES(),
        code: 'email_unverified',
        accessNote: 'Email akun Community belum diverifikasi. Seluruh fitur ditutup.',
      });
    }

    let profile;
    try {
      profile = await readCommunityProfile(cuid, cToken, cProject);
    } catch (e) {
      const code = e instanceof ProfileError ? e.code : 'profile_unreadable';
      // Gagal membaca profil TIDAK boleh berarti "beri akses".
      return respond({
        role: 'disabled', roleLabel: ROLE_LABEL.disabled, roleSource: 'revalidation_failed',
        communityRole: null, revalidated: false, features: NO_FEATURES(),
        code,
        accessNote:
          'Status membership Community tidak terbaca, jadi seluruh fitur '
          + 'ditutup sampai bisa divalidasi (fail closed).',
      });
    }

    decision = decideAccess(profile);
    cacheSet(cuid, decision);
    fromCache = false;
  }

  // ── Izin dicabut / diturunkan di Community ───────────────────────────────
  if (!decision.allowed) {
    return respond({
      role: 'disabled',
      roleLabel: ROLE_LABEL.disabled,
      roleSource: 'community',
      communityRole: decision.communityRole,
      revalidated: true,
      revalidatedFromCache: fromCache,
      features: NO_FEATURES(),
      code: decision.code,
      accessNote: decision.reason,
    });
  }

  // ── Izin sah: fitur dihitung dari role Community TERBARU ─────────────────
  const role = decision.terminalRole;
  return respond({
    // `role` adalah role hasil pemetaan dari Community — bukan claim di token,
    // dan bukan nilai yang dikirim browser.
    role,
    roleLabel: ROLE_LABEL[role] || role,
    roleSource: 'community',
    communityRole: decision.communityRole,
    // Role di dalam claim token ikut dilaporkan supaya selisihnya terlihat
    // kalau role baru saja berubah dan token belum diperbarui. Transparan,
    // dan bukan yang dipakai untuk memutuskan.
    claimRole: auth.role,
    claimStale: auth.role !== role,
    revalidated: true,
    revalidatedFromCache: fromCache,
    effectiveRole: effectiveRole(role),
    features: grantsFor(role),
    accessNote: openAccess
      ? 'PERINGATAN: TERMINAL_OPEN_ACCESS masih aktif — fitur dinaikkan ke tier '
        + 'uji (' + OPEN_ACCESS_TIER + '), bukan hasil membership. Role asli Anda '
        + 'tidak diubah. Fitur admin tetap khusus admin. Set '
        + 'TERMINAL_OPEN_ACCESS=false sebelum rilis.'
      : 'Kebijakan membership MSFX Private Chat Community berlaku.',
  });
};

exports.handler = guard(handler, { requireAuth: true, capacity: 30, refillPerSec: 0.5 });
exports._resetCacheForTests = () => revalidateCache.clear();
