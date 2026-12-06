'use strict';
/**
 * IDENTITY BRIDGE — MSFX Private Chat Community → MSFX Terminal Pro2
 * ============================================================================
 * POST /.netlify/functions/terminal-session
 *   Header : Authorization: Bearer <ID token Firebase project msfx-community>
 *   Balasan: { ok, customToken, expiresIn, role, communityRole, features, ... }
 *
 * FUNGSI INI ADALAH SATU-SATUNYA PINTU MASUK KE TERMINAL.
 * Tidak ada registrasi Terminal, tidak ada login Terminal, tidak ada jalur
 * lain. Kalau function ini menolak, tidak ada sesi Terminal yang terbentuk.
 *
 * ────────────────────────────────────────────────────────────────────────────
 * URUTAN PEMERIKSAAN (semuanya wajib lulus, berurutan, fail closed)
 * ────────────────────────────────────────────────────────────────────────────
 *  1. Metode wajib POST                                        → 405
 *  2. Rate limit per IP                                        → 429
 *  3. Header Authorization ada                                 → 401
 *  4. Verifikasi KRIPTOGRAFIS ID token Community:              → 401
 *       alg wajib RS256 ('none'/HS256 ditolak), kid cocok
 *       sertifikat publik Google, tanda tangan RSA-SHA256 sah,
 *       iss = https://securetoken.google.com/msfx-community,
 *       aud = msfx-community  ← token project LAIN ditolak di sini,
 *       exp belum lewat, iat/auth_time wajar, sub tidak kosong
 *  5. email_verified === true pada token                       → 403
 *  6. Baca profiles/{sub} di Community DENGAN TOKEN PENGGUNA   → 403/502
 *       (tunduk Firestore Rules Community; bukan service account)
 *  7. Kebijakan akses `decideAccess()` (_lib/role-map.js):     → 403
 *       MEMBER ditolak · status != active ditolak ·
 *       role tak dikenal ditolak · tanpa profil ditolak
 *  8. Mint custom token project Terminal, exp 5 menit          → 500 bila
 *       uid = "c_" + <uid Community>  (deterministik, bukan email)   SA belum
 *       claims = { role, src:"community", cuid, crole }             dipasang
 *
 * ────────────────────────────────────────────────────────────────────────────
 * YANG TIDAK PERNAH DIPERCAYA DARI PERMINTAAN
 * ────────────────────────────────────────────────────────────────────────────
 *   uid, role, email, tier, dan field apa pun di body atau query string.
 *   Body permintaan TIDAK DIBACA SAMA SEKALI. Identitas hanya dari klaim
 *   `sub` token yang tanda tangannya sudah diverifikasi; role hanya dari
 *   Firestore Community. Mengirim `?role=admin` atau `{"uid":"..."}` tidak
 *   punya efek apa pun — diuji di tests/bridge-token.test.js §D.
 *
 * ────────────────────────────────────────────────────────────────────────────
 * KENAPA exp 5 MENIT
 * ────────────────────────────────────────────────────────────────────────────
 *   Custom token hanya perlu hidup selama satu panggilan
 *   signInWithCustomToken di browser. Firebase mengizinkan 1 jam; jendela
 *   sepanjang itu tidak memberi manfaat, hanya memperpanjang masa berlaku
 *   token yang kalau bocor bisa dipakai membuat sesi Terminal.
 *
 * ────────────────────────────────────────────────────────────────────────────
 * PENCABUTAN IZIN SAAT SESI MASIH AKTIF
 * ────────────────────────────────────────────────────────────────────────────
 *   Function ini hanya menjaga PINTU MASUK. Setelah sesi terbentuk, ID token
 *   Terminal berlaku 1 jam, jadi custom claim `role` di dalamnya bisa basi.
 *   Karena itu `tp2-entitlement.js` TIDAK memakai claim itu sebagai kata
 *   akhir: ia membaca ulang role Community (cache 60 detik). Jendela maksimum
 *   role yang sudah dicabut masih berlaku = 60 detik, bukan 1 jam.
 *   Lihat docs/IDENTITY-BRIDGE-P2.md §5.
 */

const { verifyIdToken, bearerFrom, AuthError } = require('../_lib/auth');
const { readCommunityProfile, ProfileError } = require('../_lib/community-profile');
const { decideAccess, terminalUidFor } = require('../_lib/role-map');
const { mintCustomToken, MintError, TOKEN_TTL_SEC } = require('../_lib/bridge-mint');
const { grantsFor, ROLE_LABEL, openAccessEnabled } = require('../_lib/entitlements');
const { json, fail, rateLimit, clientIp, corsHeaders } = require('../_lib/respond');

/** Project Community. Di-env supaya staging bisa menunjuk project lain. */
const communityProjectId = () => process.env.COMMUNITY_PROJECT_ID || 'msfx-community';

exports.handler = async function (event) {
  if (event.httpMethod === 'OPTIONS') {
    return { statusCode: 204, headers: corsHeaders(event), body: '' };
  }
  if (event.httpMethod !== 'POST') {
    return fail(event, 405, 'Method tidak diizinkan — gunakan POST.');
  }

  // Rate limit lebih ketat daripada endpoint data: satu sesi Terminal per
  // beberapa detik sudah lebih dari cukup, dan ini jalur penandatanganan.
  const ip = clientIp(event);
  const rl = rateLimit(ip, { capacity: 10, refillPerSec: 0.2 });
  if (!rl.allowed) {
    return fail(event, 429, 'Terlalu banyak permintaan sesi Terminal. Coba lagi sebentar.', {
      retryAfterSeconds: rl.retryAfter,
    });
  }

  const cProject = communityProjectId();

  // ---- 3 & 4: token Community wajib ada dan sah secara kriptografis -------
  const idToken = bearerFrom(event);
  if (!idToken) {
    return fail(event, 401, 'Perlu login MSFX Private Chat Community terlebih dahulu.', {
      code: 'no_token',
    });
  }

  let payload;
  try {
    payload = await verifyIdToken(idToken, { projectId: cProject });
  } catch (e) {
    if (e instanceof AuthError) {
      // Token dari project yang salah berakhir di sini juga — pesannya dibuat
      // spesifik karena ini kesalahan konfigurasi yang paling sering terjadi.
      return fail(event, e.statusCode || 401, e.message, {
        code: e.code,
        expectedAudience: cProject,
      });
    }
    return fail(event, 500, 'Verifikasi token gagal: ' + ((e && e.message) || e));
  }

  // ---- 5: email wajib terverifikasi (sama seperti seluruh Community) ------
  if (payload.email_verified !== true) {
    return fail(
      event,
      403,
      'Email akun Community belum diverifikasi. Verifikasi email dulu, lalu buka Terminal.',
      { code: 'email_unverified' }
    );
  }

  const cuid = payload.sub;

  // ---- 6: role & status dibaca dari Community, bukan dari klien -----------
  let profile;
  try {
    profile = await readCommunityProfile(cuid, idToken, cProject);
  } catch (e) {
    if (e instanceof ProfileError) {
      // rules_denied / not_configured = masalah server, bukan salah pengguna.
      const status = e.code === 'rules_denied' ? 403 : 502;
      return fail(event, status, e.message, { code: e.code });
    }
    return fail(event, 502, 'Profil Community tidak terbaca: ' + ((e && e.message) || e));
  }

  // ---- 7: kebijakan akses (satu sumber kebenaran: _lib/role-map.js) -------
  const decision = decideAccess(profile);
  if (!decision.allowed) {
    return json(event, 403, {
      ok: false,
      error: decision.reason,
      code: decision.code,
      communityRole: decision.communityRole,
      servedAt: new Date().toISOString(),
    });
  }

  // ---- 8: mint custom token project Terminal ------------------------------
  const tuid = terminalUidFor(cuid);
  let minted;
  try {
    minted = mintCustomToken(
      tuid,
      {
        role: decision.terminalRole,   // role Terminal hasil pemetaan
        src: 'community',              // penanda akun jembatan
        cuid,                          // UID Community (untuk audit & entitlement)
        crole: decision.communityRole,  // role Community apa adanya
      },
      { ttlSec: TOKEN_TTL_SEC }
    );
  } catch (e) {
    if (e instanceof MintError) {
      // not_configured = blocker I-1 (service account belum dipasang).
      // Dibedakan dari bug supaya operator tahu ini tindakan dashboard.
      const status = e.code === 'not_configured' || e.code === 'project_mismatch' ? 503 : 500;
      return fail(event, status, e.message, { code: e.code, blocker: 'I-1' });
    }
    return fail(event, 500, 'Gagal menerbitkan sesi Terminal: ' + ((e && e.message) || e));
  }

  // Grant fitur disertakan supaya frontend tidak perlu satu bolak-balik lagi
  // hanya untuk tahu apa yang boleh dirender. Ini TETAP keputusan server;
  // `tp2-entitlement` yang berwenang dan akan memeriksa ulang setiap ≤60 dtk.
  const features = grantsFor(decision.terminalRole);

  return json(event, 200, {
    ok: true,
    customToken: minted.token,
    expiresIn: minted.expiresIn,
    terminalUid: tuid,
    role: decision.terminalRole,
    roleLabel: ROLE_LABEL[decision.terminalRole] || decision.terminalRole,
    communityRole: decision.communityRole,
    features,
    // Transparansi: kalau gate membership masih terbuka, katakan apa adanya.
    // Jangan pernah menampilkan label "Premium" untuk kondisi pengujian.
    openAccess: openAccessEnabled(),
    accessNote: openAccessEnabled()
      ? 'PERINGATAN: TERMINAL_OPEN_ACCESS masih aktif — fitur dinaikkan ke tier '
        + 'uji, bukan hasil membership. Set TERMINAL_OPEN_ACCESS=false sebelum rilis.'
      : null,
    servedAt: new Date().toISOString(),
  });
};
