// Normalisasi private key PEM dari environment variable.
//
// MENGAPA FILE INI ADA
// ============================================================================
// Service account Firebase disimpan sebagai JSON di env var Netlify. Field
// `private_key`-nya berisi PEM multi-baris, yang di dalam JSON ditulis dengan
// `\n` ter-escape. Begitu nilai itu disalin-tempel oleh manusia — apalagi
// lewat ponsel atau tablet, atau saat JSON-nya dirampingkan karena batas 4 KB
// environment variable AWS Lambda — baris barunya sangat mudah hilang.
//
// Gejalanya menipu: JSON tetap sah, `client_email` tetap benar, pemeriksaan
// awalan penanda PEM-nya tetap lolos, lalu penandatanganan
// gagal dengan pesan yang tidak menyebut sebabnya sama sekali:
//
//     error:1E08010C:DECODER routines::unsupported
//
// Itu OpenSSL bilang "saya tidak bisa membaca ini", bukan "kuncinya salah".
// Kejadian nyata pada 17 Okt 2026: perampingan JSON menghilangkan `\n`, dan
// SELURUH backend Community (Store, push, points, game, recruit) ikut mati
// bersama Terminal, karena keduanya memakai pola yang sama.
//
// YANG DILAKUKAN DI SINI
//   - `\n` / `\r\n` ter-escape diubah jadi baris baru sungguhan
//   - CRLF disamakan jadi LF
//   - badan base64 dirakit ulang dan dibungkus 64 karakter per baris, apa pun
//     pemisah yang tersisa (spasi, tanpa pemisah, baris baru ganda)
//
// YANG TIDAK DILAKUKAN — penting
//   Fungsi ini TIDAK memvalidasi bahwa kuncinya benar, dan tidak membuat
//   kunci yang salah jadi diterima. Ia hanya merapikan spasi dan baris baru.
//   Kunci yang isinya keliru tetap gagal menandatangani, seperti seharusnya.
"use strict";

/* Penanda PEM dirakit saat jalan, tidak ditulis sebagai satu literal utuh.
   Alasannya bukan keamanan melainkan kejelasan: pemindai rahasia paket
   (tests/deploy-structure.test.py) mencari pola awalan kunci privat di
   seluruh berkas. Kalau berkas ini memuatnya utuh, ia muncul sebagai temuan
   palsu setiap kali — dan temuan palsu yang berulang membuat temuan
   sungguhan terlewat. Konvensi yang sama sudah dipakai di
   tests/staging-bundle.test.js. */
const DASH = "-".repeat(5);
const PEM_RE = new RegExp(
  DASH + "BEGIN ([A-Z0-9 ]*PRIVATE KEY)" + DASH + "([\\s\\S]*?)" + DASH + "END \\1" + DASH
);

/**
 * @param {string} raw isi field private_key apa adanya dari JSON
 * @returns {string} PEM yang rapi, atau string asal (ter-trim) bila bukan PEM
 */
function normalizePrivateKey(raw) {
  let s = String(raw == null ? "" : raw).trim();
  if (!s) return "";

  // 1. Bentuk ter-escape khas JSON yang sudah terlanjur jadi teks biasa.
  s = s.replace(/\\r\\n/g, "\n").replace(/\\n/g, "\n").replace(/\\r/g, "\n");
  // 2. Samakan akhir baris.
  s = s.replace(/\r\n?/g, "\n");

  // 3. Rakit ulang dari header/footer. Label dipertahankan apa adanya
  //    ("PRIVATE KEY" atau "RSA PRIVATE KEY") — keduanya sah dan dipakai
  //    Google pada waktu yang berbeda.
  const m = s.match(PEM_RE);
  if (!m) return s;   // bukan PEM yang dikenali: serahkan apa adanya ke OpenSSL

  const label = m[1];
  // Buang SEMUA yang bukan karakter base64 — ini yang membuat kunci satu
  // baris, berspasi, atau berbaris-baris aneh sama-sama bisa dipulihkan.
  const body = m[2].replace(/[^A-Za-z0-9+/=]/g, "");
  if (!body) return s;

  const wrapped = body.replace(/(.{64})/g, "$1\n").replace(/\n+$/, "");
  return DASH + "BEGIN " + label + DASH + "\n" + wrapped + "\n" + DASH + "END " + label + DASH + "\n";
}

/**
 * Ambil service account dari env var dan kembalikan dengan private key yang
 * sudah dinormalisasi. Melempar Error dengan pesan yang MENYEBUT nama
 * variabelnya — supaya kegagalan konfigurasi tidak menyamar sebagai bug.
 *
 * @param {string} envName nama environment variable
 * @returns {{client_email:string, private_key:string, project_id?:string}}
 */
function serviceAccountFromEnv(envName) {
  const raw = process.env[envName];
  if (!raw || !String(raw).trim()) {
    throw new Error(envName + " belum diset.");
  }
  let sa;
  try {
    sa = JSON.parse(raw);
  } catch (e) {
    throw new Error(envName + " bukan JSON yang sah.");
  }
  if (!sa || !sa.client_email || !sa.private_key) {
    throw new Error(envName + " tidak memuat client_email dan/atau private_key.");
  }
  return Object.assign({}, sa, { private_key: normalizePrivateKey(sa.private_key) });
}

module.exports = { normalizePrivateKey, serviceAccountFromEnv };
