// Uji alat bundel STAGING (tools/make-staging-bundle.js, v47.1): isolasi dari Firebase produksi.
// Membuktikan (lokal, tanpa jaringan): semua pengenal produksi diganti; penjaga service account menolak SA produksi; konfigurasi berbahaya (sama dengan produksi, contoh, salah format) DITOLAK;
// sumber yang tidak konsisten ditolak; folder --out tidak aman ditolak; project sumber TIDAK berubah. Nilai konfigurasi staging di sini = FIXTURE ("msfx-testbed-fixture"), bukan proyek sungguhan.
// Jalankan: node tests/staging-bundle.test.js
"use strict";
// Penjaga harness: bila proses berhenti sebelum ringkasan akhir tercetak (mis. satu tes macet menunggu sesuatu yang tak pernah datang), keluar dengan kode GAGAL, bukan 0.
let __selesai = false; process.on("exit", () => { if (!__selesai) { process.exitCode = 1; process.stderr.write("\nGAGAL: pengujian berhenti sebelum selesai (ada tes yang macet / tidak pernah selesai)\n"); } });

const fs = require("fs"), os = require("os"), path = require("path"), cp = require("child_process"), crypto = require("crypto");
const ROOT = path.resolve(__dirname, ".."), TOOL = path.join(ROOT, "tools", "make-staging-bundle.js");
let pass = 0, fail = 0; const ok = (c, m) => { c ? pass++ : fail++; console.log((c ? "PASS " : "FAIL ") + m); };
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "stgb-")); process.on("exit", () => { try { fs.rmSync(tmp, { recursive: true, force: true }); } catch {} });
const AL = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-", k = n => Array.from({ length: n }, (_, i) => AL[(i * 7 + 3) % AL.length]).join("");
// Deret kedua: pengenal staging TERMINAL harus berbeda dari staging Community.
const k2 = n => Array.from({ length: n }, (_, i) => AL[(i * 11 + 17) % AL.length]).join("");
/* PHASE 2: bundel memuat DUA aplikasi dari dua project Firebase. Config
   staging karena itu punya blok `terminal` sendiri — tanpa itu situs staging
   akan memakai Firebase PRODUKSI Terminal dan menulis ke jurnal/portofolio
   member sungguhan. Nilai di sini FIXTURE, bukan proyek sungguhan. */
const TCFG = (o) => Object.assign({ projectId: "msfx-tp2-testbed-fx", apiKey: "AIza" + k2(35), authDomain: "msfx-tp2-testbed-fx.firebaseapp.com", storageBucket: "msfx-tp2-testbed-fx.firebasestorage.app", messagingSenderId: "900000000002", appId: "1:900000000002:web:fedcba9876543210fedc" }, o || {});
const CFG = (o) => Object.assign({ projectId: "msfx-testbed-fixture", apiKey: "AIza" + k(35), authDomain: "msfx-testbed-fixture.firebaseapp.com", storageBucket: "msfx-testbed-fixture.firebasestorage.app", messagingSenderId: "900000000001", appId: "1:900000000001:web:0123456789abcdef0123", vapidKey: "B" + k(86), terminal: TCFG() }, o || {});
const W = (n, o) => { const p = path.join(tmp, n + ".json"); fs.writeFileSync(p, JSON.stringify(o)); return p; };
const run = (args) => cp.spawnSync(process.execPath, [TOOL, ...args], { encoding: "utf8", timeout: 60000 });
const sha = p => crypto.createHash("sha256").update(fs.readFileSync(p)).digest("hex");
const tree = d => { const o = {}; const w = (r) => fs.readdirSync(path.join(d, r), { withFileTypes: true }).forEach(e => { const x = path.join(r, e.name); if (e.isDirectory()) { if (!["node_modules", "__pycache__", "shots", "shots3", "shots4"].includes(e.name)) w(x); } else o[x] = fs.statSync(path.join(d, x)).size + ":" + e.name; }); w(""); return o; };

const before = JSON.stringify(tree(ROOT)), srcHash = ["index.html", "firebase-messaging-sw.js", "netlify/lib/fsx.js", "netlify/functions/_impl/push.js", "version.json"].map(f => sha(path.join(ROOT, f)));
const PRODID = /const firebaseConfig\s*=\s*\{[\s\S]*?projectId:\s*"([^"]+)"/.exec(fs.readFileSync(path.join(ROOT, "index.html"), "utf8"))[1];
/* PHASE 2: pengenal PRODUKSI Terminal dibaca dari sumber, bukan di-hard-code,
   supaya tes ini tidak perlu diubah kalau project Terminal berganti. */
const TERM_SRC = path.join(ROOT, "terminal", "index.html");
const HAS_TERM = fs.existsSync(TERM_SRC);
const tTxt = HAS_TERM ? fs.readFileSync(TERM_SRC, "utf8") : "";
const tBlk = HAS_TERM ? (tTxt.match(/const MSFX_FIREBASE_CONFIG\s*=\s*\{([\s\S]*?)\}/) || [])[1] || "" : "";
const tGrab = (key) => (tBlk.match(new RegExp(key + '\\s*:\\s*"([^"]+)"')) || [])[1] || "";
const TPRODID = HAS_TERM ? tGrab("projectId") : "", TPROD_API = HAS_TERM ? tGrab("apiKey") : "", TPROD_SENDER = HAS_TERM ? tGrab("messagingSenderId") : "";

// 1. bangun normal
const OUT = path.join(tmp, "out1"), r1 = run(["--src", ROOT, "--out", OUT, "--config", W("ok", CFG())]);
ok(r1.status === 0 && /OK  bundel staging dibuat/.test(r1.stdout), `bangun normal berhasil (exit ${r1.status}) ${r1.status ? r1.stderr.slice(0, 200) : ""}`);
const all = []; (function w(d) { fs.readdirSync(d, { withFileTypes: true }).forEach(e => { const p = path.join(d, e.name); e.isDirectory() ? w(p) : all.push(p); }); })(OUT);
const texts = all.filter(p => /\.(js|html|json|toml|webmanifest|css)$/.test(p)),
  prodTokens = [PRODID, "AIzaSyA8FyxQToOsh5qcP2XI2Xj6gtCR-vWW-a4", "223450751846", "BL0iHOevN3dTjW"]
    .concat(TPRODID ? [TPRODID, TPROD_API, TPROD_SENDER] : []);
/* Pemeriksaan kebocoran dibedakan per jenis pengenal:
     - KREDENSIAL (API key, sender ID, VAPID): substring apa pun = kebocoran.
     - PROJECT ID: harus TOKEN UTUH. `msfx-community` di dalam nama header
       `x-msfx-community-token` bukan kebocoran project — itu nama header,
       dan alat bundel memang (benar) tidak menggantinya karena batas kata
       tidak terpenuhi. Memakai `includes` di sini menghasilkan positif palsu
       yang menyamarkan kebocoran sungguhan di antara kebisingan. */
const esc2 = (x) => String(x).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const pidIds = [PRODID].concat(TPRODID ? [TPRODID] : []);
const credTokens = prodTokens.filter(t => !pidIds.includes(t));
const pidRes = pidIds.map(id => new RegExp(`(?<![a-z0-9-])${esc2(id)}(?![a-z0-9-])`));
const leaks = texts.filter(p => {
  const t = fs.readFileSync(p, "utf8");
  return credTokens.some(s => t.includes(s)) || pidRes.some(re => re.test(t));
});
ok(leaks.length === 0, `tidak ada pengenal produksi (project ID, API key, sender ID, VAPID) di ${texts.length} berkas teks bundel ${leaks.map(p => path.relative(OUT, p)).join(",")}`);
ok(!fs.existsSync(path.join(OUT, "tests")) && !fs.existsSync(path.join(OUT, "tools")) && !all.some(p => /\.(md|zip|py)$/.test(p)), "bundel hanya berisi berkas deploy (tanpa tests/tools/dokumen/zip)");
{ const probe = path.join(OUT, "device-probe.html"), mf = JSON.parse(fs.readFileSync(path.join(OUT, "STAGING-MANIFEST.json"), "utf8"));
  ok(fs.existsSync(probe) && mf.extras.includes("device-probe.html") && /noindex/.test(fs.readFileSync(probe, "utf8")) && !/https?:\/\//.test(fs.readFileSync(probe, "utf8").replace(/<!doctype[^>]*>/i, "")), "halaman probe perangkat ada di bundel STAGING (noindex, tanpa permintaan ke host luar) dan tercatat di manifes"); }
const idx = fs.readFileSync(path.join(OUT, "index.html"), "utf8");
ok(idx.includes('projectId: "msfx-testbed-fixture"') && /<title>\[STAGING\] /.test(idx) && idx.includes('id="msfx-stg"'), "index.html: config staging + judul [STAGING] + pita STAGING terpasang");
const sw = fs.readFileSync(path.join(OUT, "firebase-messaging-sw.js"), "utf8"); ok(sw.includes('projectId: "msfx-testbed-fixture"') && sw.includes("900000000001"), "service worker FCM memakai config staging");
const ver = JSON.parse(fs.readFileSync(path.join(OUT, "version.json"), "utf8")); ok(ver.staging === true && ver.stagingProject === "msfx-testbed-fixture" && /STAGING$/.test(ver.name) && ver.version === JSON.parse(fs.readFileSync(path.join(ROOT, "version.json"), "utf8")).version, "version.json menandai staging (version asli tetap)");
const man = JSON.parse(fs.readFileSync(path.join(OUT, "STAGING-MANIFEST.json"), "utf8")); ok(/JANGAN di-deploy ke situs Netlify produksi/.test(man.warning) && man.stagingProject === "msfx-testbed-fixture", "STAGING-MANIFEST.json berisi peringatan & proyek");
/* ---------- PHASE 2: isolasi Firebase TERMINAL ----------
   Tanpa bagian ini, bundel staging bisa lolos semua uji di atas dan tetap
   menulis ke Firestore PRODUKSI Terminal — jurnal, portofolio, dan alert
   member sungguhan. Itu kelas kegagalan yang paling mahal di sini, karena
   tidak terlihat sampai ada data produksi yang berubah. */
if (HAS_TERM) {
  const tOut = fs.readFileSync(path.join(OUT, "terminal", "index.html"), "utf8");
  const tPidRe0 = new RegExp(`(?<![a-z0-9-])${esc2(TPRODID)}(?![a-z0-9-])`);
  ok(tOut.includes('projectId: "msfx-tp2-testbed-fx"') && tOut.includes("AIza" + k2(35)),
    "terminal/index.html: config Firebase Terminal diganti ke project STAGING Terminal");
  ok(!tPidRe0.test(tOut) && !tOut.includes(TPROD_API) && !tOut.includes(TPROD_SENDER),
    "terminal/index.html: tidak ada satu pun pengenal produksi Terminal tersisa");
  ok(/<title>\[STAGING\] /.test(tOut), "terminal/index.html: judul ditandai [STAGING]");
  ok(!new RegExp(`(?<![a-z0-9-])${esc2(PRODID)}(?![a-z0-9-])`).test(tOut),
    "terminal/index.html: project ID produksi Community juga tidak tersisa");
  ok(tOut.includes('projectId: "msfx-tp2-testbed-fx"') && !tOut.includes('projectId: "msfx-testbed-fixture"'),
    "terminal/index.html memakai project staging TERMINAL, bukan project staging Community (dua project terpisah seperti di produksi)");

  // Project ID produksi Terminal juga muncul di kode backend (nilai default,
  // pesan galat project_mismatch). Kalau tertinggal, situs staging menuntut
  // service account PRODUKSI dan menolak yang staging.
  // Project ID: token utuh (lihat catatan pada pemeriksaan kebocoran di atas).
  const tPidRe = new RegExp(`(?<![a-z0-9-])${esc2(TPRODID)}(?![a-z0-9-])`);
  const leakT = texts.filter(p2 => tPidRe.test(fs.readFileSync(p2, "utf8")));
  ok(leakT.length === 0, `tidak ada project ID produksi Terminal di kode backend ${leakT.map(p2 => path.relative(OUT, p2)).join(",")}`);

  const bm = fs.readFileSync(path.join(OUT, "netlify", "functions", "_lib", "bridge-mint.js"), "utf8");
  ok(bm.includes("sa.project_id") && bm.includes("project_mismatch"),
    "bridge-mint.js: penjaga project service account masih ada setelah penggantian (service account project lain ditolak sebelum menandatangani)");

  const ts = fs.readFileSync(path.join(OUT, "netlify", "functions", "_impl", "terminal-session.js"), "utf8");
  ok(ts.includes("msfx-testbed-fixture")
     && !new RegExp(`(?<![a-z0-9-])${esc2(PRODID)}(?![a-z0-9-])`).test(ts),
    "terminal-session.js: default COMMUNITY_PROJECT_ID menunjuk project staging Community");

  // bundel tidak boleh memuat sumber Terminal (Rules, docs, tests)
  ok(!fs.existsSync(path.join(OUT, "terminal-src")),
    "terminal-src/ (Rules, docs, tests Terminal) TIDAK ikut bundel deploy");

  // Penolakan: tanpa blok `terminal`, alat harus BERHENTI, bukan diam-diam
  // menerbitkan bundel yang menunjuk Firebase produksi Terminal.
  {
    const cNoTerm = CFG(); delete cNoTerm.terminal;
    const o = path.join(tmp, "bad-noterm");
    const r = run(["--src", ROOT, "--out", o, "--config", W("b-noterm", cNoTerm)]);
    ok(r.status === 2 && /blok "terminal" WAJIB ada/.test(r.stderr) && !fs.existsSync(o),
      "config staging tanpa blok terminal -> DITOLAK (exit 2, tidak ada folder keluaran)");
  }
  {
    const o = path.join(tmp, "bad-tprod");
    const r = run(["--src", ROOT, "--out", o, "--config", W("b-tprod", CFG({ terminal: TCFG({ projectId: TPRODID, authDomain: TPRODID + ".firebaseapp.com", storageBucket: TPRODID + ".firebasestorage.app" }) }))]);
    ok(r.status === 2 && !fs.existsSync(o), "terminal.projectId = produksi Terminal -> ditolak");
  }
  {
    const o = path.join(tmp, "bad-tsame");
    const r = run(["--src", ROOT, "--out", o, "--config", W("b-tsame", CFG({ terminal: TCFG({ projectId: "msfx-testbed-fixture", authDomain: "msfx-testbed-fixture.firebaseapp.com", storageBucket: "msfx-testbed-fixture.firebasestorage.app" }) }))]);
    ok(r.status === 2 && /project terpisah/.test(r.stderr) && !fs.existsSync(o),
      "terminal.projectId sama dengan projectId staging Community -> ditolak");
  }
  {
    const o = path.join(tmp, "bad-tapi");
    const r = run(["--src", ROOT, "--out", o, "--config", W("b-tapi", CFG({ terminal: TCFG({ apiKey: TPROD_API }) }))]);
    ok(r.status === 2 && !fs.existsSync(o), "terminal.apiKey = API key produksi Terminal -> ditolak");
  }
  {
    const o = path.join(tmp, "bad-tfmt");
    const r = run(["--src", ROOT, "--out", o, "--config", W("b-tfmt", CFG({ terminal: TCFG({ apiKey: "bukan-api-key" }) }))]);
    ok(r.status === 2 && /terminal\.apiKey/.test(r.stderr), "terminal.apiKey salah format -> ditolak");
  }
  {
    const o = path.join(tmp, "bad-textra");
    const r = run(["--src", ROOT, "--out", o, "--config", W("b-textra", CFG({ terminal: TCFG({ vapidKey: "x" }) }))]);
    ok(r.status === 2 && /terminal: field tak dikenal/.test(r.stderr), "terminal: field tak dikenal -> ditolak");
  }
}

// 2. penjaga runtime
const g = (file, sa) => cp.spawnSync(process.execPath, ["-e", `process.env.FIREBASE_SERVICE_ACCOUNT=${JSON.stringify(JSON.stringify(sa))}; globalThis.fetch=async()=>{throw new Error("no-net")}; const X=require(${JSON.stringify(path.join(OUT, file))}); (X.accessToken?X.accessToken():X.get("uji/a")).then(()=>console.log("LOLOS"),e=>console.log("TOLAK:"+e.message.slice(0,40)));`], { encoding: "utf8", timeout: 20000 }).stdout.trim();
const fakePk = ["-----BEGIN ", "PRIVATE KEY-----\nAAAA\n-----END ", "PRIVATE KEY-----"].join(""); // dirakit saat jalan agar pemindai rahasia paket tidak menandai berkas tes ini
for (const f of ["netlify/lib/fsx.js", "netlify/lib/fsrest.js"]) {
  ok(/^TOLAK:staging_guard/.test(g(f, { project_id: PRODID, client_email: "a@b", private_key: fakePk })), `${f}: service account PRODUKSI ditolak oleh penjaga (sebelum jaringan apa pun)`);
  ok(/^TOLAK:staging_guard/.test(g(f, { client_email: "a@b", private_key: fakePk })), `${f}: service account tanpa project_id ditolak`);
  ok(!/^TOLAK:staging_guard/.test(g(f, { project_id: "msfx-testbed-fixture", client_email: "a@b", private_key: fakePk })), `${f}: service account milik proyek staging melewati penjaga`);
}
for (const f of ["netlify/functions/_impl/push.js", "netlify/functions/_impl/points.js", "netlify/functions/_impl/ai.js"]) { const t = fs.readFileSync(path.join(OUT, f), "utf8"); ok(t.includes("staging_guard") && !t.includes("JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT)\n") && /PID = "msfx-testbed-fixture"/.test(t), `${f}: penjaga SA terpasang dan PID = staging`); }
// 3. penolakan konfigurasi berbahaya (exit 2, tanpa folder keluaran)
const bad = (name, cfg, extra) => { const o = path.join(tmp, "bad-" + name), r = run(["--src", ROOT, "--out", o, "--config", W("b-" + name, cfg), ...(extra || [])]); return { r, exists: fs.existsSync(o) }; };
const prodCfg = { projectId: PRODID, apiKey: "AIzaSyA8FyxQToOsh5qcP2XI2Xj6gtCR-vWW-a4", authDomain: PRODID + ".firebaseapp.com", storageBucket: PRODID + ".firebasestorage.app", messagingSenderId: "223450751846", appId: "1:223450751846:web:a2f2987ea34413071bdea7", vapidKey: "BL0iHOevN3dTjWdWjHVt9csg8Sk9xK8vscDQK7WkxqDt0yOF6w1qkWMCqxtktLJHAmy4UX_b0bCE9o3AJkE0RbU" };
let b = bad("prod", prodCfg); ok(b.r.status === 2 && !b.exists, "config = nilai PRODUKSI ditolak (exit 2, tidak ada folder keluaran)");
b = bad("apikey", CFG({ apiKey: prodCfg.apiKey })); ok(b.r.status === 2 && /SAMA dengan nilai PRODUKSI/.test(b.r.stderr) && !b.exists, "hanya apiKey produksi dicampur ke config staging -> ditolak");
b = bad("vapid", CFG({ vapidKey: prodCfg.vapidKey })); ok(b.r.status === 2 && !b.exists, "hanya VAPID produksi -> ditolak");
b = bad("sender", CFG({ messagingSenderId: "223450751846", appId: "1:223450751846:web:0123456789abcdef0123" })); ok(b.r.status === 2 && !b.exists, "sender ID produksi -> ditolak");
b = bad("pid", CFG({ projectId: PRODID })); ok(b.r.status === 2 && !b.exists, "projectId produksi -> ditolak");
b = bad("example", JSON.parse(fs.readFileSync(path.join(ROOT, "tools", "staging-firebase.example.json"), "utf8"))); ok(b.r.status === 2 && !b.exists, "berkas contoh yang belum diisi -> ditolak");
b = bad("fmt", CFG({ apiKey: "bukan-api-key" })); ok(b.r.status === 2 && /apiKey/.test(b.r.stderr), "API key salah format -> ditolak");
b = bad("appid", CFG({ appId: "1:111:web:abc" })); ok(b.r.status === 2 && /appId/.test(b.r.stderr), "appId tidak cocok dengan messagingSenderId -> ditolak");
b = bad("bucket", CFG({ storageBucket: PRODID + ".firebasestorage.app" })); ok(b.r.status === 2 && !b.exists, "storageBucket produksi -> ditolak");
b = bad("extra", CFG({ foo: "x" })); ok(b.r.status === 2 && /tak dikenal/.test(b.r.stderr), "field tak dikenal -> ditolak");
b = bad("missing", (() => { const c = CFG(); delete c.vapidKey; return c; })()); ok(b.r.status === 2 && /vapidKey/.test(b.r.stderr), "field wajib hilang -> ditolak");
// nama staging yang diawali nama produksi tetapi BUKAN token yang sama: boleh, dan tidak ada kebocoran
{ const pid = PRODID + "-stg", o = path.join(tmp, "out-prefix"), r = run(["--src", ROOT, "--out", o, "--config", W("pfx", CFG({ projectId: pid, authDomain: pid + ".firebaseapp.com", storageBucket: pid + ".firebasestorage.app" }))]);
  ok(r.status === 0 && fs.readFileSync(path.join(o, "index.html"), "utf8").includes(`projectId: "${pid}"`), "projectId staging berawalan nama produksi (…-stg) diterima & dipakai penuh"); }
// 4. penjaga lokasi/folder
b = run(["--src", ROOT, "--out", ROOT, "--config", W("same", CFG())]); ok(b.status !== 0, "--out = --src ditolak");
b = run(["--src", ROOT, "--out", path.join(ROOT, "tmp-out"), "--config", W("inside", CFG())]); ok(b.status !== 0 && !fs.existsSync(path.join(ROOT, "tmp-out")), "--out di dalam --src ditolak");
b = run(["--src", ROOT, "--out", OUT, "--config", W("again", CFG())]); ok(b.status === 1 && /sudah ada/.test(b.stderr), "--out yang sudah ada ditolak tanpa --force");
fs.mkdirSync(path.join(tmp, "milik-orang")); fs.writeFileSync(path.join(tmp, "milik-orang", "penting.txt"), "x");
b = run(["--src", ROOT, "--out", path.join(tmp, "milik-orang"), "--config", W("force1", CFG()), "--force"]); ok(b.status === 1 && fs.existsSync(path.join(tmp, "milik-orang", "penting.txt")), "--force menolak menghapus folder yang bukan buatan alat ini");
b = run(["--src", ROOT, "--out", OUT, "--config", W("force2", CFG()), "--force"]); ok(b.status === 0, "--force pada folder buatan alat ini diizinkan");
// 5. sumber tidak konsisten -> berhenti
{ const S2 = path.join(tmp, "src2"); fs.mkdirSync(S2); for (const f of ["index.html", "firebase-messaging-sw.js", "version.json", "netlify.toml"]) fs.copyFileSync(path.join(ROOT, f), path.join(S2, f));
  fs.cpSync(path.join(ROOT, "netlify"), path.join(S2, "netlify"), { recursive: true }); fs.cpSync(path.join(ROOT, "store"), path.join(S2, "store"), { recursive: true });
  const f = path.join(S2, "netlify/lib/fsx.js"); fs.writeFileSync(f, fs.readFileSync(f, "utf8").replace(`PID = "${PRODID}"`, 'PID = "proyek-lain"'));
  const r = run(["--src", S2, "--out", path.join(tmp, "out-inc"), "--config", W("inc", CFG())]); ok(r.status === 2 && /tidak sama dengan index\.html/.test(r.stderr), "backend dengan PID berbeda dari index.html -> sumber tidak konsisten, berhenti");
  // pengenal produksi tersisa di berkas baru (mis. berkas fungsi baru yang menulis ulang PID) -> verifikasi pasca-bangun menggagalkan
  fs.writeFileSync(f, fs.readFileSync(f, "utf8").replace('PID = "proyek-lain"', `PID = "${PRODID}"`)); fs.writeFileSync(path.join(S2, "netlify/functions/baru.js"), `const P = "projects/${PRODID}/databases";\nmodule.exports = {};\n`.replace(`${PRODID}/`, `${PRODID}/`));
  const rr = run(["--src", S2, "--out", path.join(tmp, "out-ok2"), "--config", W("ok2", CFG())]); ok(rr.status === 0 && !/msfx-community\//.test(fs.readFileSync(path.join(tmp, "out-ok2", "netlify/functions/baru.js"), "utf8")), "pengenal produksi di berkas baru ikut diganti (tidak lolos begitu saja)");
  fs.writeFileSync(path.join(S2, "netlify/functions/baru2.js"), `const P = ["msfx", "community"].join("-");\nconst Q = "AIzaSyA8FyxQToOsh5qcP2XI2Xj6gtCR-vWW-a4".replace("A", "A");\nmodule.exports = {};\n`);
  // pengenal produksi di berkas yang TIDAK diproses penggantian (mis. manifest) -> verifikasi pasca-bangun harus menggagalkan dan menghapus keluaran
  fs.writeFileSync(path.join(S2, "manifest.webmanifest"), JSON.stringify({ name: "x", note: "AIzaSyA8FyxQToOsh5qcP2XI2Xj6gtCR-vWW-a4" }));
  { const o = path.join(tmp, "out-leak"), r = run(["--src", S2, "--out", o, "--config", W("leak", CFG())]); ok(r.status === 2 && /masih memuat pengenal produksi/.test(r.stderr) && !fs.existsSync(o), "kebocoran pengenal produksi di berkas yang tak diproses -> verifikasi pasca-bangun GAGAL & keluaran dihapus"); }
  fs.rmSync(path.join(S2, "manifest.webmanifest"));
  const r3 = run(["--src", S2, "--out", path.join(tmp, "out-ok3"), "--config", W("ok3", CFG())]); ok(r3.status === 0, "(catatan) pengenal yang dirakit dinamis tidak bisa dideteksi statis — alat hanya menjamin literal; runtime dijaga penjaga service account");
}
// 6. project sumber tidak berubah
const after = JSON.stringify(tree(ROOT)), srcHash2 = ["index.html", "firebase-messaging-sw.js", "netlify/lib/fsx.js", "netlify/functions/_impl/push.js", "version.json"].map(f => sha(path.join(ROOT, f)));
ok(before === after && srcHash.join() === srcHash2.join(), "project sumber TIDAK berubah (daftar berkas/ukuran & hash berkas kunci identik)");
__selesai = true; console.log(`\nHASIL: ${pass} lulus, ${fail} gagal`); process.exit(fail ? 1 : 0);
