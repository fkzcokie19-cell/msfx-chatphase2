'use strict';
/**
 * KEBIJAKAN ROLE & ENTITLEMENT — SATU SUMBER KEBENARAN
 * ============================================================================
 * File ini adalah SATU-SATUNYA tempat kebijakan membership didefinisikan.
 * Frontend TIDAK punya salinan kebijakan ini — frontend hanya merender apa
 * yang dikembalikan function `entitlement`. Itu disengaja: kalau kebijakan
 * ada di dua tempat, cepat atau lambat keduanya berbeda, dan yang di browser
 * bisa diubah siapa pun lewat DevTools.
 *
 * TEMUAN AUDIT YANG DIPERBAIKI:
 *   isPremiumUser(){ return true; }
 * Fungsi itu memberi akses penuh ke SEMUA pengguna tanpa pengecekan apa pun.
 *
 * DARI MANA ROLE BERASAL (urutan prioritas):
 *   1. Firebase Auth CUSTOM CLAIM `role` — paling kuat. Ikut di dalam ID
 *      token yang ditandatangani Google, jadi backend bisa memverifikasinya
 *      secara kriptografis tanpa membaca database sama sekali.
 *   2. Field Firestore `users/{uid}.role` — dibaca server-side memakai ID
 *      token pengguna. Field ini TIDAK BISA ditulis oleh pengguna
 *      (lihat firestore.rules: `role` ada di daftar field terkunci).
 *   3. Default: 'member'.
 *
 * Yang TIDAK PERNAH dipercaya: nilai apa pun yang dikirim browser —
 * query string, header selain Authorization, body, atau localStorage.
 */

/** Urutan hak akses. Angka lebih besar = hak lebih luas. */
const ROLE_RANK = {
  disabled: -1, // akun dinonaktifkan admin — di bawah member
  member: 0,    // hanya akun Terminal LAMA (legacy). Bridge Community tidak
                // pernah menghasilkan role ini — MEMBER Community ditolak
                // masuk di bridge (lihat _lib/role-map.js keputusan #1).
  premium: 1,
  vip: 2,
  priority: 3,  // Phase 2: tier membership PRIORITY Community (di atas VIP)
  admin: 4,
};

const VALID_ROLES = Object.keys(ROLE_RANK);

/**
 * Peta fitur → role minimum.
 *
 * Kebijakan saat ini sengaja KONSERVATIF: hanya fitur yang memang dirancang
 * sebagai premium di file asli (AI Auto Signal Feed, dengan lock-overlay
 * "Fitur Premium" yang sudah ada di HTML) yang dibatasi. Modul lain tetap
 * terbuka untuk member supaya tidak ada fitur yang hilang.
 *
 * Menambah pembatasan di masa depan = tambahkan baris di sini saja. Frontend
 * dan backend otomatis ikut, tanpa perubahan kode lain.
 */
const FEATURE_POLICY = {
  // --- fitur sinyal otomatis: VIP ke atas ---
  ai_auto_signal: 'vip',       // AI Auto Signal Feed — pemilihan setup otomatis
  telegram_alerts: 'vip',      // kirim sinyal otomatis ke Telegram pribadi

  // --- fitur dasar Terminal ---
  // PHASE 2: minimum naik dari 'member' ke 'premium'.
  //
  // Kenapa: sejak integrasi Community, MEMBER umum tidak pernah mendapat sesi
  // Terminal sama sekali (ditolak di bridge). Tier terendah yang benar-benar
  // bisa masuk adalah 'premium' (= MODERATOR Community). Membiarkan baris ini
  // di 'member' berarti akun Terminal LAMA — yang role-nya default 'member' —
  // tetap bisa menarik data pasar memakai kuota API berbayar meskipun tidak
  // punya membership Community. Itu lubang yang ditutup di sini.
  market_data: 'premium',      // harga, chart, intelligence modules
  macro_data: 'premium',       // FRED, FedWatch, kalender
  news_feed: 'premium',
  journal: 'premium',
  portfolio: 'premium',
  community_chat: 'premium',
  war_room: 'premium',

  // --- khusus admin ---
  admin_panel: 'admin',
  publish_research: 'admin',
  manage_news_events: 'admin',
};

/* ============================================================================
 * TAHAP PENGUJIAN TERMINAL MANDIRI — GATE PREMIUM INTERNAL DIMATIKAN
 * ============================================================================
 * Direktif §2: paywall/premium lock internal Terminal dimatikan supaya fitur
 * tidak terkunci akibat konfigurasi membership lama, DAN akun owner bisa
 * memakai seluruh fitur Terminal untuk pengujian.
 *
 * CARA KERJANYA — dan mengapa BUKAN `return true`:
 *   Yang dinaikkan adalah ROLE EFEKTIF pengguna, bukan hasil pemeriksaannya.
 *   Setiap pengguna terautentikasi diperlakukan sebagai tier tertinggi
 *   NON-ADMIN (`vip`). Sesudah itu seluruh mesin perizinan berjalan apa
 *   adanya: rank tetap dihitung, tingkat admin tetap ditegakkan, akun
 *   disabled tetap ditolak.
 *
 *   Konsekuensinya — ini yang membedakannya dari `return true` membabi buta:
 *     - `admin_panel`, `publish_research`, `manage_news_events` TETAP
 *       admin-only. Membuka ini berarti memberi akses tidak sah ke data dan
 *       endpoint terlindungi, yang dilarang direktif §2 dan §10.
 *     - Akun yang dinonaktifkan admin (`disabled`) TETAP tidak dapat apa pun.
 *       Kalau ini ikut dibuka, fungsi penonaktifan akun jadi tidak ada artinya.
 *     - Autentikasi TETAP wajib di semua endpoint data. Gate yang dimatikan
 *       adalah gate MEMBERSHIP, bukan gate IDENTITAS. Pengguna anonim tetap
 *       dapat 401 — endpoint ini memakai kuota API berbayar.
 *     - Satu titik balik: set env `TERMINAL_OPEN_ACCESS=false` dan kebijakan
 *       membership lama kembali berlaku tanpa mengubah kode.
 *
 * KEJUJURAN LABEL (direktif §2: "Hapus status premium palsu"):
 *   Role asli pengguna TIDAK diubah di database maupun di custom claim —
 *   hanya role efektif untuk sesi ini. `entitlement` mengembalikan keduanya
 *   (`role` = asli, `effectiveRole` + `openAccess` = kondisi pengujian),
 *   sehingga UI menampilkan keadaan sebenarnya ("Member — akses terbuka
 *   tahap pengujian") dan tidak pernah mengarang label "Premium"/"Full
 *   Access" untuk akun yang sebenarnya member.
 *
 * INTEGRASI COMMUNITY (direktif §2: "Catat seluruh perubahan"):
 *   Seluruh perubahan akses tercatat di docs/ACCESS_CHANGES.md. Tidak ada
 *   role, membership, atau data MSFX Private Chat Community yang disentuh —
 *   file ini hanya mengatur perizinan Terminal.
 * ========================================================================= */

/** Tier tertinggi yang diberikan akses terbuka. Sengaja di bawah `admin`. */
const OPEN_ACCESS_TIER = 'vip';

/** Fitur yang TIDAK pernah ikut dibuka, berapa pun tier efektifnya. */
const ADMIN_ONLY_FEATURES = Object.freeze(
  Object.entries(FEATURE_POLICY).filter(([, r]) => r === 'admin').map(([f]) => f)
);

/**
 * Apakah gate premium internal sedang dimatikan?
 * Default: YA (tahap pengujian Terminal mandiri).
 * Matikan mode ini dengan env `TERMINAL_OPEN_ACCESS=false` / `0` / `off`.
 */
function openAccessEnabled() {
  const raw = String(process.env.TERMINAL_OPEN_ACCESS == null ? '' : process.env.TERMINAL_OPEN_ACCESS)
    .trim().toLowerCase();
  if (raw === 'false' || raw === '0' || raw === 'off' || raw === 'no') return false;
  return true;
}

function normalizeRole(raw) {
  const r = String(raw == null ? '' : raw).trim().toLowerCase();
  return VALID_ROLES.includes(r) ? r : null;
}

function rankOf(role) {
  const r = normalizeRole(role);
  return r === null ? ROLE_RANK.member : ROLE_RANK[r];
}

/**
 * Role yang dipakai untuk memutuskan perizinan.
 *
 * Dengan akses terbuka, pengguna terautentikasi dinaikkan ke OPEN_ACCESS_TIER.
 * DUA pengecualian yang TIDAK pernah dinaikkan:
 *   - `disabled` — akun dinonaktifkan admin, tetap tidak dapat apa pun
 *   - `admin`    — sudah di atas tier itu, jangan sampai malah diturunkan
 */
function effectiveRole(role) {
  const r = normalizeRole(role) || 'member';
  if (!openAccessEnabled()) return r;
  if (r === 'disabled') return r;
  if (rankOf(r) >= rankOf(OPEN_ACCESS_TIER)) return r;
  return OPEN_ACCESS_TIER;
}

/** Apakah `role` memenuhi minimum `required`? */
function satisfies(role, required) {
  const have = rankOf(role);
  const need = rankOf(required);
  if (have < 0) return false; // disabled tidak pernah memenuhi apa pun
  return have >= need;
}

/**
 * Hitung seluruh grant fitur untuk satu role.
 *
 * Memakai role EFEKTIF, kecuali fitur admin-only yang selalu diukur dengan
 * role ASLI — supaya akses terbuka tidak pernah menjadi jalan masuk ke
 * admin panel.
 */
function grantsFor(role) {
  const real = normalizeRole(role) || 'member';
  const eff = effectiveRole(real);
  const out = {};
  for (const [feature, required] of Object.entries(FEATURE_POLICY)) {
    const basis = ADMIN_ONLY_FEATURES.includes(feature) ? real : eff;
    out[feature] = satisfies(basis, required);
  }
  return out;
}

/** Keterangan yang ditampilkan di UI (label kartu "Status Akun"). */
const ROLE_LABEL = {
  disabled: 'Akun Dinonaktifkan',
  member: 'Member (akun lama)',
  premium: 'Staf MSFX',
  vip: 'VIP',
  priority: 'Priority',
  admin: 'Admin',
};

module.exports = {
  ROLE_RANK,
  VALID_ROLES,
  FEATURE_POLICY,
  ROLE_LABEL,
  OPEN_ACCESS_TIER,
  ADMIN_ONLY_FEATURES,
  openAccessEnabled,
  effectiveRole,
  normalizeRole,
  rankOf,
  satisfies,
  grantsFor,
};
