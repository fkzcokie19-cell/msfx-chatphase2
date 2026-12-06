#!/usr/bin/env node
// MSFX — pembuat BUNDEL STAGING (v47.1). Membuat SALINAN terpisah dari project dengan konfigurasi Firebase STAGING, tanpa mengubah satu berkas pun di project sumber.
// MENGAPA ADA: project ID produksi + API key Firebase web ter-hard-code di index.html, firebase-messaging-sw.js, dan 6 berkas backend (fsx, fsrest, push, points, ai, turn).
// Men-deploy v47 apa adanya ke "staging" TETAP memakai Auth/Firestore produksi. Alat ini mengganti semua pengenal itu dengan milik proyek staging, MENYISIPKAN penjaga runtime
// (service account yang bukan milik proyek staging ditolak), lalu MEMVERIFIKASI bahwa tidak ada pengenal produksi tersisa. Gagal tertutup (exit code 2) pada kejanggalan apa pun.
//
// Pakai:   node tools/make-staging-bundle.js --src . --out ../msfx-staging --config staging-firebase.json [--with-tests] [--force]
// Berkas konfigurasi (contoh: tools/staging-firebase.example.json) diisi dari Firebase Console PROYEK STAGING (Project settings > General > Your apps > Web app; Cloud Messaging > Web Push).
// Tidak ada jaringan, tidak ada deploy, tidak ada penulisan di luar --out. Hanya Node bawaan.
"use strict";
const fs = require("fs"), path = require("path"), cp = require("child_process");

const A = (() => { const a = process.argv.slice(2), o = {}; for (let i = 0; i < a.length; i++) { const k = a[i]; if (k === "--with-tests" || k === "--force" || k === "--help") o[k.slice(2)] = true; else if (k.startsWith("--")) o[k.slice(2)] = a[++i]; } return o; })();
const die = (m, code) => { console.error("GAGAL: " + m); process.exit(code || 2); };
if (A.help || !A.src || !A.out || !A.config) { console.log("Pakai: node tools/make-staging-bundle.js --src <project> --out <folder-baru> --config <staging-firebase.json> [--with-tests] [--force]"); process.exit(A.help ? 0 : 1); }
const SRC = path.resolve(A.src), OUT = path.resolve(A.out);
if (!fs.existsSync(path.join(SRC, "index.html")) || !fs.existsSync(path.join(SRC, "netlify"))) die("--src bukan root project MSFX (index.html / netlify tidak ditemukan).", 1);
if (OUT === SRC || OUT.startsWith(SRC + path.sep) || SRC.startsWith(OUT + path.sep)) die("--out tidak boleh sama dengan / di dalam / membungkus --src.", 1);
if (fs.existsSync(OUT)) { if (!A.force) die("--out sudah ada. Pakai folder baru atau --force (menghapus isinya).", 1); if (!fs.existsSync(path.join(OUT, "STAGING-MANIFEST.json"))) die("--force hanya boleh menimpa folder yang dibuat alat ini (STAGING-MANIFEST.json tidak ada).", 1); fs.rmSync(OUT, { recursive: true, force: true }); }

const read = p => fs.readFileSync(path.join(SRC, p), "utf8");
const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/* ---------- 1. pengenal PRODUKSI dibaca dari sumber (bukan di-hard-code di alat ini) ---------- */
const idx = read("index.html");
const cfgBlock = (idx.match(/const firebaseConfig\s*=\s*\{([\s\S]*?)\}/) || [])[1];
if (!cfgBlock) die("firebaseConfig tidak ditemukan di index.html (format berubah?).");
const grab = (blk, k) => { const m = blk.match(new RegExp(`\\b${k}\\s*:\\s*"([^"]+)"`)); return m ? m[1] : null; };
const KEYS = ["apiKey", "authDomain", "projectId", "storageBucket", "messagingSenderId", "appId"];
const PROD = {}; for (const k of KEYS) { PROD[k] = grab(cfgBlock, k); if (!PROD[k]) die(`firebaseConfig.${k} tidak ditemukan di index.html.`); }
const vm = idx.match(/const VAPID_KEY\s*=\s*"([^"]+)"/); if (!vm) die("VAPID_KEY tidak ditemukan di index.html."); PROD.vapidKey = vm[1];
// konsistensi lintas berkas: SW dan backend harus memakai pengenal yang SAMA dengan index.html, bila tidak sumber ambigu -> berhenti.
const sw = read("firebase-messaging-sw.js"), swBlk = (sw.match(/initializeApp\(\{([\s\S]*?)\}\)/) || [])[1] || "";
for (const k of KEYS) if (grab(swBlk, k) !== PROD[k]) die(`firebase-messaging-sw.js: ${k} tidak sama dengan index.html (sumber tidak konsisten).`);
// Migrasi runtime 18 Okt 2026: logika function pindah ke netlify/functions/_impl/.
// Jalur di bawah mengikuti. walk() sudah rekursif, jadi penggantian pengenal
// tetap menjangkau _impl/ — yang perlu disesuaikan hanya jalur yang disebut
// eksplisit di sini dan pada peta `must` di bawah.
for (const f of ["netlify/lib/fsx.js", "netlify/lib/fsrest.js", "netlify/functions/_impl/push.js", "netlify/functions/_impl/points.js", "netlify/functions/_impl/ai.js"]) {
  const t = read(f); if (!t.includes(`PID = "${PROD.projectId}"`) || !t.includes(`API_KEY = "${PROD.apiKey}"`)) die(`${f}: PID/API_KEY tidak sama dengan index.html (sumber tidak konsisten).`);
}

/* ---------- 1b. pengenal PRODUKSI TERMINAL (Phase 2) ----------
   Sejak integrasi Phase 2, bundel ini memuat DUA aplikasi dari dua project
   Firebase: Community (index.html) dan Terminal (terminal/index.html).
   Kalau hanya Community yang diisolasi, situs STAGING akan tetap menulis ke
   Firestore PRODUKSI Terminal — jurnal, portofolio, dan alert member
   sungguhan. Karena itu Terminal WAJIB ikut diisolasi, dan alat ini BERHENTI
   kalau konfigurasi staging Terminal tidak diberikan. */
const TERM_REL = path.join("terminal", "index.html");
const HAS_TERM = fs.existsSync(path.join(SRC, TERM_REL));
let TPROD = null;
if (HAS_TERM) {
  const tIdx = read(TERM_REL);
  const tBlock = (tIdx.match(/const MSFX_FIREBASE_CONFIG\s*=\s*\{([\s\S]*?)\}/) || [])[1];
  if (!tBlock) die("MSFX_FIREBASE_CONFIG tidak ditemukan di terminal/index.html (format berubah?).");
  TPROD = {};
  for (const k of KEYS) { TPROD[k] = grab(tBlock, k); if (!TPROD[k]) die(`terminal/index.html: MSFX_FIREBASE_CONFIG.${k} tidak ditemukan.`); }
  if (TPROD.projectId === PROD.projectId) die("terminal/index.html memakai project yang sama dengan Community — sumber tidak konsisten.");
}

/* ---------- 2. konfigurasi STAGING + penjaga ---------- */
let ST; try { ST = JSON.parse(fs.readFileSync(path.resolve(A.config), "utf8")); } catch (e) { die("--config tidak terbaca / bukan JSON: " + e.message, 1); }
const need = [...KEYS, "vapidKey"];
for (const k of need) if (typeof ST[k] !== "string" || !ST[k].trim()) die(`config staging: "${k}" wajib diisi (teks).`);
for (const k of Object.keys(ST)) if (!need.includes(k) && k !== "terminal") die(`config staging: field tak dikenal "${k}".`);

/* Phase 2: blok `terminal` wajib ada bila bundel memuat terminal/index.html. */
let STT = null;
if (HAS_TERM) {
  STT = ST.terminal;
  if (!STT || typeof STT !== "object") {
    die('config staging: blok "terminal" WAJIB ada karena bundel memuat terminal/index.html.\n'
      + '      Tanpa itu, situs staging akan memakai Firebase PRODUKSI Terminal\n'
      + '      (' + TPROD.projectId + ') dan menulis ke data member sungguhan.\n'
      + '      Bentuknya: "terminal": { apiKey, authDomain, projectId, storageBucket, messagingSenderId, appId }');
  }
  for (const k of KEYS) if (typeof STT[k] !== "string" || !STT[k].trim()) die(`config staging: terminal."${k}" wajib diisi (teks).`);
  for (const k of Object.keys(STT)) if (!KEYS.includes(k)) die(`config staging: terminal: field tak dikenal "${k}".`);
}
const bad = [];
if (!/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(ST.projectId)) bad.push("projectId bukan ID proyek Firebase yang sah");
if (!/^AIza[0-9A-Za-z_-]{35}$/.test(ST.apiKey)) bad.push("apiKey bukan format API key Firebase web (AIza… 39 karakter)");
if (!/^[0-9]{6,20}$/.test(ST.messagingSenderId)) bad.push("messagingSenderId harus angka");
if (!new RegExp(`^1:${ST.messagingSenderId}:web:[0-9a-f]+$`).test(ST.appId)) bad.push("appId harus 1:<messagingSenderId>:web:<hex> dan memakai messagingSenderId yang sama");
if (ST.authDomain !== `${ST.projectId}.firebaseapp.com` && !/^[a-z0-9.-]+\.[a-z]{2,}$/.test(ST.authDomain)) bad.push("authDomain tidak valid");
if (!new RegExp(`^${esc(ST.projectId)}\\.(firebasestorage\\.app|appspot\\.com)$`).test(ST.storageBucket)) bad.push("storageBucket harus <projectId>.firebasestorage.app atau <projectId>.appspot.com");
if (!/^[A-Za-z0-9_-]{80,100}$/.test(ST.vapidKey)) bad.push("vapidKey bukan kunci Web Push (base64url ±87 karakter)");
if (bad.length) die("config staging tidak valid:\n  - " + bad.join("\n  - "));
const prodVals = new Set(Object.values(PROD));
for (const k of need) if (prodVals.has(ST[k])) die(`config staging: "${k}" SAMA dengan nilai PRODUKSI. Staging harus proyek Firebase yang berbeda.`);
if (ST.projectId === PROD.projectId) die("projectId staging sama dengan produksi.");
if (new RegExp(`(^|[^a-z0-9-])${esc(PROD.projectId)}([^a-z0-9-]|$)`).test(ST.projectId + " " + ST.authDomain + " " + ST.storageBucket)) die("config staging memuat ID proyek produksi sebagai token utuh.");
if (/example|isi|placeholder|your/i.test(ST.projectId + ST.apiKey)) die("config staging masih berisi nilai contoh.");

if (STT) {
  const tbad = [];
  if (!/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(STT.projectId)) tbad.push("terminal.projectId bukan ID proyek Firebase yang sah");
  if (!/^AIza[0-9A-Za-z_-]{35}$/.test(STT.apiKey)) tbad.push("terminal.apiKey bukan format API key Firebase web (AIza… 39 karakter)");
  if (!/^[0-9]{6,20}$/.test(STT.messagingSenderId)) tbad.push("terminal.messagingSenderId harus angka");
  if (!new RegExp(`^1:${STT.messagingSenderId}:web:[0-9a-f]+$`).test(STT.appId)) tbad.push("terminal.appId harus 1:<messagingSenderId>:web:<hex> dan memakai messagingSenderId yang sama");
  if (STT.authDomain !== `${STT.projectId}.firebaseapp.com` && !/^[a-z0-9.-]+\.[a-z]{2,}$/.test(STT.authDomain)) tbad.push("terminal.authDomain tidak valid");
  if (!new RegExp(`^${esc(STT.projectId)}\\.(firebasestorage\\.app|appspot\\.com)$`).test(STT.storageBucket)) tbad.push("terminal.storageBucket harus <projectId>.firebasestorage.app atau <projectId>.appspot.com");
  if (tbad.length) die("config staging terminal tidak valid:\n  - " + tbad.join("\n  - "));
  // Tidak boleh sama dengan produksi mana pun, dan tidak boleh sama dengan staging Community.
  const prodAll = new Set([...Object.values(PROD), ...Object.values(TPROD)]);
  for (const k of KEYS) if (prodAll.has(STT[k])) die(`config staging: terminal."${k}" SAMA dengan nilai PRODUKSI. Staging Terminal harus proyek Firebase yang berbeda.`);
  if (STT.projectId === ST.projectId) die("terminal.projectId staging sama dengan projectId staging Community — keduanya harus project terpisah, sama seperti di produksi.");
  if (STT.projectId === TPROD.projectId) die("terminal.projectId staging sama dengan produksi Terminal.");
  if (/example|isi|placeholder|your/i.test(STT.projectId + STT.apiKey)) die("config staging terminal masih berisi nilai contoh.");
}

/* ---------- 3. salin + ganti ---------- */
// Phase 2: terminal-src/ berisi Rules, docs, tests, dan tools Terminal —
// bukan aset browser. netlify.toml juga memblokirnya dengan 404 force.
const SKIP_DIR = new Set([".git", "node_modules", "__pycache__", "tools", "shots", "shots3", "shots4", "terminal-src"]), TEXT = /\.(js|mjs|html|json|toml|webmanifest|css|svg|txt|rules)$/i;
const DOC = /\.(md|zip|py)$|^(storage-rules|firestore-rules)-.*\.txt$/i;       // dokumen/riwayat tidak ikut bundel deploy
const walk = (d, rel = "") => fs.readdirSync(path.join(d, rel), { withFileTypes: true }).flatMap(e => {
  const r = path.join(rel, e.name);
  if (e.isDirectory()) { if (SKIP_DIR.has(e.name) || (e.name === "tests" && !A["with-tests"] && rel === "")) return []; return walk(d, r); }
  return DOC.test(e.name) && !(A["with-tests"] && r.startsWith("tests" + path.sep)) ? [] : [r];
});
const files = walk(SRC), counts = {}, bump = (f, n) => { if (n) counts[f] = (counts[f] || 0) + n; };
const PIDRE = new RegExp(`(?<![a-z0-9-])${esc(PROD.projectId)}(?![a-z0-9-])`, "g"), PIDTEST = new RegExp(PIDRE.source);
// Phase 2: project ID produksi Terminal juga tidak boleh tersisa di bundel.
const TPIDTEST = TPROD ? new RegExp(`(?<![a-z0-9-])${esc(TPROD.projectId)}(?![a-z0-9-])`) : null;
const SAPARSE = "JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT)";
const GUARD = `((s) => { if (!s || s.project_id !== ${JSON.stringify(ST.projectId)}) throw new Error("staging_guard: service account bukan milik proyek staging"); return s; })(${SAPARSE})`;
fs.mkdirSync(OUT, { recursive: true });
const isDeployCode = f => /^netlify[\\/]/.test(f) || f === "index.html" || f === "firebase-messaging-sw.js" || /^(store|game|terminal)[\\/]/.test(f);
for (const f of files) {
  const src = path.join(SRC, f), dst = path.join(OUT, f); fs.mkdirSync(path.dirname(dst), { recursive: true });
  if (!TEXT.test(f) || f.startsWith("tests" + path.sep)) { fs.copyFileSync(src, dst); continue; }
  let t = fs.readFileSync(src, "utf8");
  if (isDeployCode(f) || f === "deploy-check.html" || f === "version.json") {
    const order = [["authDomain"], ["storageBucket"], ["appId"], ["vapidKey"], ["apiKey"]];
    for (const [k] of order) { const n = t.split(PROD[k]).length - 1; if (n) { t = t.split(PROD[k]).join(ST[k]); bump(f, n); } }
    { const n = t.split(PROD.messagingSenderId).length - 1; if (n) { t = t.split(PROD.messagingSenderId).join(ST.messagingSenderId); bump(f, n); } }
    { const n = (t.match(PIDRE) || []).length; if (n) { t = t.replace(PIDRE, ST.projectId); bump(f, n); } }
    if (t.includes(SAPARSE)) { const n = t.split(SAPARSE).length - 1; t = t.split(SAPARSE).join(GUARD); bump(f + " [penjaga SA]", n); }
  }
  /* Phase 2: ganti pengenal Firebase PRODUKSI TERMINAL dengan pengenal
     staging Terminal, pada SELURUH kode deploy — bukan hanya
     terminal/index.html. Project ID Terminal juga muncul di kode backend
     (nilai default, komentar, pesan galat `project_mismatch`), dan kalau
     tertinggal, situs staging akan menuntut service account project
     PRODUKSI dan menolak yang staging.
     Urutan dari paling panjang ke paling pendek supaya
     appId/authDomain/storageBucket (yang MEMUAT projectId) tidak
     tersubstitusi sebagian lebih dulu. */
  if (STT && isDeployCode(f)) {
    for (const k of ["authDomain", "storageBucket", "appId", "apiKey", "messagingSenderId"]) {
      const n = t.split(TPROD[k]).length - 1; if (n) { t = t.split(TPROD[k]).join(STT[k]); bump(f, n); }
    }
    const TPIDRE_G = new RegExp(`(?<![a-z0-9-])${esc(TPROD.projectId)}(?![a-z0-9-])`, "g");
    const n = (t.match(TPIDRE_G) || []).length; if (n) { t = t.replace(TPIDRE_G, STT.projectId); bump(f, n); }
  }
  if (STT && f === TERM_REL) {
    t = t.replace(/<title>([^<]*)<\/title>/, (m, a) => `<title>[STAGING] ${a}</title>`);
  }

  if (f === "index.html") {
    t = t.replace(/<title>([^<]*)<\/title>/, (m, a) => `<title>[STAGING] ${a}</title>`);
    t = t.replace(/<\/body>/i, `<div id="msfx-stg" aria-hidden="true" style="position:fixed;left:0;top:0;z-index:2147483647;pointer-events:none;font:700 9px/1 system-ui,sans-serif;letter-spacing:.08em;color:#000;background:#ffd400;padding:2px 6px;border-bottom-right-radius:6px;opacity:.92">STAGING</div>\n</body>`);
  }
  if (f === "version.json") { const j = JSON.parse(t); j.staging = true; j.stagingProject = ST.projectId; j.name = String(j.name || "") + "-STAGING"; t = JSON.stringify(j); }
  fs.writeFileSync(dst, t);
}

// Halaman probe perangkat (HANYA untuk situs staging): dipakai menguji iPhone Safari / WebView / Android pada perangkat nyata. Tidak ikut ke ZIP produksi sebagai halaman terbit.
const PROBE = path.join(SRC, "tools", "device-probe.html"); if (fs.existsSync(PROBE)) fs.copyFileSync(PROBE, path.join(OUT, "device-probe.html"));

/* ---------- 4. VERIFIKASI pasca-bangun (gagal tertutup) ---------- */
const problems = [];
const prodTok = [PROD.apiKey, PROD.appId, PROD.vapidKey, PROD.messagingSenderId, PROD.authDomain, PROD.storageBucket]
  .concat(TPROD ? [TPROD.apiKey, TPROD.appId, TPROD.messagingSenderId, TPROD.authDomain, TPROD.storageBucket] : []);
const outFiles = walk(OUT);
for (const f of outFiles) {
  if (!TEXT.test(f) || f.startsWith("tests" + path.sep)) continue;
  const t = fs.readFileSync(path.join(OUT, f), "utf8");
  for (const p of prodTok) if (t.includes(p)) problems.push(`${f}: masih memuat pengenal produksi (${p.slice(0, 6)}…)`);
  if (PIDTEST.test(t)) problems.push(`${f}: masih memuat project ID produksi`);
  if (TPIDTEST && TPIDTEST.test(t)) problems.push(`${f}: masih memuat project ID produksi TERMINAL`);
  if (t.includes(SAPARSE) && !t.includes(GUARD)) problems.push(`${f}: pembacaan service account tanpa penjaga`);
  if (/\.js$/.test(f) && /^netlify[\\/]/.test(f)) { const r = cp.spawnSync(process.execPath, ["--check", path.join(OUT, f)], { encoding: "utf8" }); if (r.status !== 0) problems.push(`${f}: sintaks rusak setelah penggantian`); }
  // Entri runtime modern (.mjs) diperiksa sebagai ESM. Tanpa baris ini entri
  // yang rusak lolos diam-diam dan baru ketahuan saat function dipanggil.
  if (/\.mjs$/.test(f) && /^netlify[\\/]/.test(f)) { const r = cp.spawnSync(process.execPath, ["--input-type=module", "--check"], { input: t, encoding: "utf8" }); if (r.status !== 0) problems.push(`${f}: sintaks modul rusak setelah penggantian`); }
  if (/\.js$/.test(f) && /^store[\\/]/.test(f)) { const r = cp.spawnSync(process.execPath, ["--input-type=module", "--check"], { input: t, encoding: "utf8" }); if (r.status !== 0) problems.push(`${f}: sintaks modul rusak`); }
}
const must = { "index.html": [ST.projectId, ST.apiKey, ST.vapidKey, "[STAGING]", 'id="msfx-stg"'], "firebase-messaging-sw.js": [ST.projectId, ST.apiKey], "netlify/lib/fsx.js": [`PID = "${ST.projectId}"`, "staging_guard"], "netlify/lib/fsrest.js": [`PID = "${ST.projectId}"`, "staging_guard"] };
if (STT) {
  must[TERM_REL] = [STT.projectId, STT.apiKey, "[STAGING]"];
  /* Penjaga service account Terminal TIDAK bisa disuntik seperti milik
     Community (bridge-mint membaca env var secara dinamis, bukan lewat
     literal JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT)). Yang menjaga
     di sana adalah pemeriksaan `sa.project_id` terhadap TERMINAL_PROJECT_ID /
     FIREBASE_PROJECT_ID — digerakkan env var, jadi di situs staging ia
     otomatis menuntut service account project staging. Verifikasi di sini
     memastikan pemeriksaan itu MASIH ADA di kode yang dibundel. */
  must[path.join("netlify", "functions", "_lib", "bridge-mint.js")] = ["project_mismatch", "sa.project_id"];
}
for (const [f, arr] of Object.entries(must)) { const t = fs.readFileSync(path.join(OUT, f), "utf8"); for (const s of arr) if (!t.includes(s)) problems.push(`${f}: tidak memuat ${s.slice(0, 24)}…`); }
const nGuard = Object.entries(counts).filter(([k]) => k.endsWith("[penjaga SA]")).reduce((s, [, n]) => s + n, 0);
if (nGuard !== 5) problems.push(`jumlah penjaga service account = ${nGuard} (diharapkan 5: fsx, fsrest, push, points, ai)`);
if (problems.length) { fs.rmSync(OUT, { recursive: true, force: true }); die("verifikasi bundel gagal (folder --out dihapus):\n  - " + problems.join("\n  - ")); }

fs.writeFileSync(path.join(OUT, "STAGING-MANIFEST.json"), JSON.stringify({ tool: "make-staging-bundle v47.1", stagingProject: ST.projectId, srcVersion: JSON.parse(read("version.json")).version, files: outFiles.length, replacements: counts, withTests: !!A["with-tests"], extras: fs.existsSync(path.join(OUT, "device-probe.html")) ? ["device-probe.html"] : [],
  warning: "BUNDEL STAGING — JANGAN di-deploy ke situs Netlify produksi. Gunakan situs Netlify TERPISAH dengan FIREBASE_SERVICE_ACCOUNT milik proyek staging." }, null, 2));
console.log(`OK  bundel staging dibuat: ${OUT}\n    proyek staging : ${ST.projectId}\n    berkas         : ${outFiles.length}\n    penggantian    :`);
for (const [f, n] of Object.entries(counts).sort()) console.log(`      ${String(n).padStart(3)}  ${f}`);
console.log("    verifikasi     : tidak ada pengenal produksi tersisa; 5 penjaga service account terpasang; sintaks fungsi & modul lolos.\n    Deploy HANYA ke situs Netlify staging terpisah (lihat STAGING-RUNBOOK-v47.1.md).");
