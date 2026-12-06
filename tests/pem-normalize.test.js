// Uji normalisasi private key PEM (netlify/lib/pem.js).
//
// Menutup kejadian 17 Okt 2026: `private_key` kehilangan baris barunya saat
// JSON service account dirampingkan (batas 4 KB env var AWS Lambda). JSON
// tetap sah, client_email tetap benar, awalan penanda PEM-nya
// tetap ada — lalu penandatanganan gagal dengan `DECODER routines::unsupported`
// dan SELURUH backend Community (Store, push, points, game, recruit) mati
// bersama Terminal.
//
// Kunci RSA di sini DIBUAT SUNGGUHAN dengan crypto.generateKeyPairSync, dan
// setiap bentuk rusak benar-benar dipakai menandatangani lalu diverifikasi
// dengan kunci publiknya. Jadi yang dibuktikan bukan "stringnya mirip",
// melainkan "tanda tangannya sah".
//
// Jalankan: node tests/pem-normalize.test.js
"use strict";
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const path = require("node:path");

const PEM = require(path.join(__dirname, "..", "netlify", "lib", "pem.js"));

let pass = 0, fail = 0; const fails = [];
const ok = (c, m) => { if (c) { pass++; console.log("PASS " + m); } else { fail++; fails.push(m); console.log("FAIL " + m); } };

const { privateKey: GOOD, publicKey: PUB } = crypto.generateKeyPairSync("rsa", {
  modulusLength: 2048,
  privateKeyEncoding: { type: "pkcs8", format: "pem" },
  publicKeyEncoding: { type: "spki", format: "pem" },
});

/** Bisakah PEM hasil normalisasi benar-benar dipakai menandatangani? */
function canSign(pem) {
  try {
    const sig = crypto.createSign("RSA-SHA256").update("uji-msfx").sign(pem, "base64url");
    return crypto.verify("RSA-SHA256", Buffer.from("uji-msfx"), PUB, Buffer.from(sig, "base64url"));
  } catch (e) { return false; }
}

console.log("\n====================================================================");
console.log("UJI NORMALISASI PRIVATE KEY PEM");
console.log("====================================================================\n");

console.log("--- A. kunci yang sudah benar tidak dirusak ---");
ok(canSign(GOOD), "prasyarat: kunci uji memang bisa menandatangani");
ok(canSign(PEM.normalizePrivateKey(GOOD)), "PEM normal tetap bisa menandatangani setelah dinormalisasi");
ok(PEM.normalizePrivateKey(GOOD).trim() === GOOD.trim(), "PEM normal tidak berubah isinya");

console.log("\n--- B. bentuk rusak yang nyata terjadi ---");

// B1. Inilah kejadian 17 Okt: semua baris baru hilang.
const satuBaris = GOOD.replace(/\n/g, "");
ok(!canSign(satuBaris), "prasyarat: kunci satu baris MEMANG gagal tanpa normalisasi");
ok(canSign(PEM.normalizePrivateKey(satuBaris)), "kunci satu baris (baris baru hilang) -> dipulihkan");

// B2. `\n` ter-escape ikut tersalin sebagai teks.
const escaped = GOOD.replace(/\n/g, "\\n");
ok(!canSign(escaped), "prasyarat: `\\n` ter-escape MEMANG gagal tanpa normalisasi");
ok(canSign(PEM.normalizePrivateKey(escaped)), "`\\n` ter-escape -> dipulihkan");

// B3. Baris baru berubah jadi spasi (sering terjadi saat teks melewati form).
const spasi = GOOD.replace(/\n/g, " ");
ok(canSign(PEM.normalizePrivateKey(spasi)), "baris baru berubah jadi spasi -> dipulihkan");

// B4. CRLF (salin lewat Windows).
ok(canSign(PEM.normalizePrivateKey(GOOD.replace(/\n/g, "\r\n"))), "CRLF -> dipulihkan");

// B5. `\r\n` ter-escape.
ok(canSign(PEM.normalizePrivateKey(GOOD.replace(/\n/g, "\\r\\n"))), "`\\r\\n` ter-escape -> dipulihkan");

// B6. Spasi berlebih di tepi.
ok(canSign(PEM.normalizePrivateKey("   \n" + GOOD + "  \n  ")), "spasi/baris kosong di tepi -> dipulihkan");

// B7. Pembungkusan baris yang tidak standar (misal 40 karakter).
// Penanda dirakit saat jalan supaya pemindai rahasia paket tidak menandai
// berkas tes ini (konvensi yang sama dengan tests/staging-bundle.test.js).
const D = "-".repeat(5), BEGIN = D + "BEGIN PRIVATE KEY" + D, END = D + "END PRIVATE KEY" + D;
const body40 = GOOD.replace(/-{5}[A-Z ]+-{5}/g, "").replace(/\s/g, "").replace(/(.{40})/g, "$1\n");
ok(canSign(PEM.normalizePrivateKey(BEGIN + "\n" + body40 + "\n" + END)),
  "pembungkusan baris tidak standar -> dirapikan ulang");

console.log("\n--- C. TIDAK melonggarkan apa pun ---");

ok(!canSign(PEM.normalizePrivateKey("")), "string kosong tetap tidak bisa menandatangani");
ok(PEM.normalizePrivateKey("") === "", "string kosong -> string kosong");
ok(!canSign(PEM.normalizePrivateKey("bukan kunci sama sekali")), "teks sembarang tetap gagal");
ok(PEM.normalizePrivateKey("bukan kunci") === "bukan kunci", "teks bukan PEM dikembalikan apa adanya (tidak dikarang jadi PEM)");

// Kunci dari keypair LAIN tetap tidak cocok dengan kunci publik kita.
const { privateKey: LAIN } = crypto.generateKeyPairSync("rsa", {
  modulusLength: 2048, privateKeyEncoding: { type: "pkcs8", format: "pem" },
  publicKeyEncoding: { type: "spki", format: "pem" },
});
ok(!canSign(PEM.normalizePrivateKey(LAIN.replace(/\n/g, ""))),
  "kunci milik keypair LAIN tetap ditolak walau dinormalisasi — normalisasi bukan pelonggaran");

// Badan base64 yang rusak tetap gagal.
const rusak = GOOD.replace(/\n/g, "").replace(/[A-Za-z]/g, (c, i) => (i % 97 === 0 ? "!" : c));
ok(!canSign(PEM.normalizePrivateKey(rusak)), "badan kunci yang rusak tetap gagal menandatangani");

console.log("\n--- D. serviceAccountFromEnv ---");

const ENV = "UJI_SA_PEM";
const base = { project_id: "p", client_email: "a@b.iam.gserviceaccount.com" };

process.env[ENV] = JSON.stringify(Object.assign({}, base, { private_key: satuBaris }));
{
  const sa = PEM.serviceAccountFromEnv(ENV);
  ok(canSign(sa.private_key), "serviceAccountFromEnv memulihkan kunci satu baris");
  ok(sa.client_email === base.client_email && sa.project_id === "p", "field lain ikut terbawa apa adanya");
}

delete process.env[ENV];
assert.throws(() => PEM.serviceAccountFromEnv(ENV), (e) => /UJI_SA_PEM belum diset/.test(e.message));
ok(true, "env var tidak ada -> pesan menyebut NAMA variabelnya");

process.env[ENV] = "{bukan json";
assert.throws(() => PEM.serviceAccountFromEnv(ENV), (e) => /bukan JSON yang sah/.test(e.message));
ok(true, "JSON rusak -> pesan menyebut JSON tidak sah (jebakan koma menggantung)");

process.env[ENV] = JSON.stringify({ project_id: "p" });
assert.throws(() => PEM.serviceAccountFromEnv(ENV), (e) => /client_email/.test(e.message));
ok(true, "field wajib hilang -> pesan menyebut field yang kurang");
delete process.env[ENV];

console.log("\n--- E. terpasang di semua pemakai ---");
{
  const fs = require("node:fs");
  const ROOT = path.join(__dirname, "..");
  const USERS = [
    "netlify/lib/fsrest.js", "netlify/lib/fsx.js",
    "netlify/functions/_impl/push.js", "netlify/functions/_impl/points.js", "netlify/functions/_impl/ai.js",
    "netlify/functions/_lib/bridge-mint.js",
  ];
  for (const f of USERS) {
    const src = fs.readFileSync(path.join(ROOT, f), "utf8");
    ok(/normalizePrivateKey/.test(src), `${f} memakai normalizePrivateKey`);
    ok(!/private_key\.replace\(/.test(src), `${f} tidak lagi memakai .replace(/\\\\n/g) sendiri`);
  }
}

console.log("\n====================================================================");
console.log(`UJI NORMALISASI PEM — ${pass} lulus, ${fail} gagal`);
console.log("====================================================================");
if (fail) { fails.forEach((m) => console.log(" - " + m)); process.exit(1); }
