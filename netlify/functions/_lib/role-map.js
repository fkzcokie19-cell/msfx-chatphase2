'use strict';
/**
 * PEMETAAN ROLE COMMUNITY → TERMINAL — SATU SUMBER KEBENARAN
 * ============================================================================
 * MSFX Private Chat Community adalah SUMBER IDENTITAS DAN MEMBERSHIP UTAMA.
 * Terminal tidak punya sistem membership sendiri lagi. File ini satu-satunya
 * tempat pemetaan itu ditulis; dipakai oleh:
 *
 *   - netlify/functions/terminal-session.js  (bridge: boleh masuk atau tidak)
 *   - netlify/functions/tp2-entitlement.js   (fitur apa yang didapat)
 *
 * Kalau pemetaan ada di dua tempat, cepat atau lambat keduanya berbeda, dan
 * yang berbeda itu jadi lubang perizinan. Karena itu: satu file.
 *
 * KEPUTUSAN FOUNDER YANG DIKODEKAN DI SINI (17 Okt 2026):
 *   1. MEMBER umum TIDAK boleh membuka Terminal sama sekali (tafsir harfiah
 *      direktif TAHAP 4: "Member umum tidak otomatis memperoleh akses
 *      Terminal"). Bukan "boleh masuk tapi fitur terkunci" — ditolak di
 *      bridge, sebelum sesi Terminal dibuat.
 *   2. PRIORITY adalah tier membership BARU di atas VIP, di bawah ADMIN.
 *   3. Akun tanpa profil Community → DITOLAK (fail closed), bukan diturunkan
 *      ke member. Dalam arsitektur ini, tidak punya profil Community berarti
 *      bukan member MSFX.
 *
 * YANG TIDAK PERNAH DIPERCAYA: nilai role apa pun yang dikirim browser.
 * Role SELALU dibaca server dari profiles/{uid} milik project Community.
 */

/** Role Community yang dikenal, beserta peringkat tampilannya di Community. */
const COMMUNITY_ROLES = {
  FOUNDER: 6,
  ADMIN: 5,
  ANALYST: 4,
  MODERATOR: 3,
  PRIORITY: 2, // ← tier baru (di atas VIP, di bawah ADMIN)
  VIP: 1,
  MEMBER: 0,
};

/** Data lama: PREMIUM sudah lama ditampilkan sebagai VIP di Community. */
const COMMUNITY_ALIAS = { PREMIUM: 'VIP' };

/**
 * Pemetaan role Community → role Terminal.
 *
 * `null` berarti DITOLAK MASUK — bukan "role terendah". Itu perbedaan penting:
 * role terendah tetap mendapat sesi Terminal dan tetap memakai kuota API;
 * ditolak berarti tidak ada sesi sama sekali.
 */
const ROLE_MAP = {
  FOUNDER: 'admin',
  ADMIN: 'admin',
  ANALYST: 'priority',
  MODERATOR: 'premium',
  PRIORITY: 'priority',
  VIP: 'vip',
  MEMBER: null, // ← keputusan Founder #1: ditolak
};

/** Status profil Community yang dianggap sah untuk masuk Terminal. */
const ACTIVE_STATUS = 'active';

/** Normalisasi role Community (huruf besar, alias, nilai tak dikenal → null). */
function normCommunityRole(raw) {
  const k = String(raw == null ? '' : raw).toUpperCase().trim();
  if (!k) return null;
  const a = COMMUNITY_ALIAS[k] || k;
  return Object.prototype.hasOwnProperty.call(COMMUNITY_ROLES, a) ? a : null;
}

/**
 * Keputusan akses Terminal untuk satu profil Community.
 *
 * @param {object|null} profile dokumen profiles/{uid} apa adanya, atau null
 *        kalau dokumennya tidak ada / tidak terbaca
 * @returns {{allowed:boolean, terminalRole:string, communityRole:string|null,
 *            reason:string|null, code:string|null}}
 *
 * Setiap jalur penolakan mengembalikan `terminalRole: 'disabled'` supaya kalau
 * pemanggil lupa memeriksa `allowed`, perhitungan fitur tetap menghasilkan
 * NOL fitur (rank disabled = -1, tidak pernah memenuhi apa pun). Fail closed
 * secara struktural, bukan karena pemanggilnya ingat memeriksa.
 */
function decideAccess(profile) {
  const deny = (code, reason) => ({
    allowed: false, terminalRole: 'disabled', communityRole: null, reason, code,
  });

  if (!profile || typeof profile !== 'object') {
    return deny('no_profile',
      'Akun ini tidak punya profil di MSFX Private Chat Community. Terminal hanya untuk member Community.');
  }

  const cRole = normCommunityRole(profile.role);
  if (cRole === null) {
    // Role ngawur / kosong / nilai yang tidak kita kenal → JANGAN menebak.
    return deny('unknown_role',
      'Role akun tidak dikenal oleh kebijakan akses Terminal. Hubungi admin MSFX.');
  }

  const status = String(profile.status == null ? '' : profile.status).toLowerCase().trim();
  if (status !== ACTIVE_STATUS) {
    return { ...deny('inactive',
      'Akun Community ini tidak aktif (status: ' + (status || 'kosong') + '). Akses Terminal ditolak.'),
      communityRole: cRole };
  }

  const tRole = ROLE_MAP[cRole];
  if (!tRole) {
    return {
      allowed: false, terminalRole: 'disabled', communityRole: cRole, code: 'tier_too_low',
      reason: 'MSFX Terminal Pro2 tersedia untuk member VIP, PRIORITY, dan staf MSFX. '
            + 'Role Anda saat ini: ' + cRole + '.',
    };
  }

  return { allowed: true, terminalRole: tRole, communityRole: cRole, reason: null, code: null };
}

/** UID Terminal diturunkan dari UID Community — deterministik, bukan email. */
const TERMINAL_UID_PREFIX = 'c_';
const terminalUidFor = (communityUid) => TERMINAL_UID_PREFIX + String(communityUid);
/** Kebalikannya; null kalau UID itu bukan akun jembatan (mis. akun lama). */
const communityUidFrom = (terminalUid) => {
  const s = String(terminalUid == null ? '' : terminalUid);
  return s.startsWith(TERMINAL_UID_PREFIX) ? s.slice(TERMINAL_UID_PREFIX.length) : null;
};

module.exports = {
  COMMUNITY_ROLES,
  COMMUNITY_ALIAS,
  ROLE_MAP,
  ACTIVE_STATUS,
  TERMINAL_UID_PREFIX,
  normCommunityRole,
  decideAccess,
  terminalUidFor,
  communityUidFrom,
};
