// Uji STATIS Firestore Rules untuk koleksi Store v47. BUKAN pengujian emulator: tidak mengeksekusi Rules di mesin Firebase.
// Yang dibuktikan (analisis teks Rules + pencocokan pola path, setara cara Firestore memilih blok `match`):
//   (1) Rules v47 USULAN identik dengan Rules yang sudah dikirim (md5) — Tahap 4/validasi TIDAK menambah/mengubah aturan.
//   (2) Tidak ada catch-all ({document=**}) dan tidak ada segmen koleksi berupa variabel ({col}) di blok mana pun.
//   (3) Koleksi tulis-server-saja Store (storeOrders, storeIdem, storeCatalog, storeMeta, storeProofs, storeProofData,
//       storeEntitlements) TIDAK dicocokkan oleh blok match mana pun (termasuk subkoleksi) => ditolak bawaan (default deny).
//   (4) storeProducts (hadiah poin, lama) read: ok() / write: false; adminAudit read: admin() / write: false.
//   (5) Klien (index.html, store/*.js) tidak pernah membaca/menulis koleksi tulis-server-saja => tidak bergantung pada Rules.
//   (6) Backend tidak memakai koleksi store* yang belum diperiksa.
//   (7) Penganalisis diuji sendiri (mutasi pada salinan teks Rules harus terdeteksi).
// Pengujian penuh di emulator: tests/store-rules.emulator.test.js (BELUM DIJALANKAN di lingkungan ini: emulator tidak tersedia).
// Jalankan: node tests/store-rules.test.js
"use strict";
// Penjaga harness: bila proses berhenti sebelum ringkasan akhir tercetak (mis. satu tes macet menunggu sesuatu yang tak pernah datang), keluar dengan kode GAGAL, bukan 0.
let __selesai = false; process.on("exit", () => { if (!__selesai) { process.exitCode = 1; process.stderr.write("\nGAGAL: pengujian berhenti sebelum selesai (ada tes yang macet / tidak pernah selesai)\n"); } });

const fs = require("fs"), path = require("path"), crypto = require("crypto"), assert = require("assert");
const ROOT = path.join(__dirname, "..");
const RULES = fs.readFileSync(path.join(ROOT, "firestore.rules"), "utf8");
const RULES_MD5 = "d9b24afe229ae3108df6eee475b1e19f";
const SERVER_ONLY = ["storeOrders", "storeIdem", "storeCatalog", "storeMeta", "storeProofs", "storeProofData", "storeEntitlements"];
const KNOWN_STORE = SERVER_ONLY.concat(["storeProducts"]);
let pass = 0, fail = 0; const bad = [];
const t = (n, f) => { try { f(); pass++; } catch (e) { fail++; bad.push(n + " :: " + String(e.message).split("\n")[0]); console.log("  GAGAL  " + n + "\n         " + String(e.message).split("\n")[0]); } };

// ---- penganalisis ----
function stripComments(s) {
  let out = "", q = null;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) { out += c; if (c === "\\") { out += s[++i] || ""; continue; } if (c === q) q = null; continue; }
    if (c === "'" || c === '"') { q = c; out += c; continue; }
    if (c === "/" && s[i + 1] === "/") { while (i < s.length && s[i] !== "\n") i++; out += "\n"; continue; }
    out += c;
  }
  return out;
}
// Penganalisis berbasis tumpukan: merekam setiap match saat DIBUKA (pola penuh = gabungan induk + anak) beserta pernyataan `allow`-nya.
function collect(text) {
  const s = stripComments(text), out = [], stack = [];
  let i = 0;
  const wordBefore = k => k === 0 || !/[\w$]/.test(s[k - 1]);
  while (i < s.length) {
    if (s.startsWith("match", i) && wordBefore(i)) {
      const m = /^match\s+((?:[^\s{]|\{[^}]*\})+)\s*\{/.exec(s.slice(i, i + 400));
      if (m) {
        const segs = m[1].split("/").filter(Boolean);
        const parentSegs = stack.filter(x => x.type === "match").reduce((a, x) => a.concat(x.segs), []);
        const node = { type: "match", segs, full: parentSegs.concat(segs), allows: [] };
        stack.push(node); out.push(node); i += m[0].length; continue;
      }
    }
    if (s.startsWith("allow", i) && wordBefore(i) && /\s/.test(s[i + 5] || "")) {
      const j = s.indexOf(";", i); const stmt = s.slice(i + 5, j < 0 ? s.length : j).trim();
      const top = stack[stack.length - 1];
      if (top && top.type === "match") {
        const mm = /^([\w\s,]+?)\s*(?::\s*if\s+([\s\S]*))?$/.exec(stmt);
        top.allows.push({ ops: (mm ? mm[1] : stmt).split(",").map(x => x.trim()).filter(Boolean), expr: mm && mm[2] ? mm[2].trim().replace(/\s+/g, " ") : "(tanpa-if)" });
      }
      i = (j < 0 ? s.length : j) + 1; continue;
    }
    const c = s[i];
    if (c === "{") { stack.push({ type: "other" }); i++; continue; }
    if (c === "}") { stack.pop(); i++; continue; }
    i++;
  }
  // buang pembungkus /databases/{database}/documents
  return out.filter(n => !(n.full.length === 3 && n.full[0] === "databases")).map(n => Object.assign(n, { rel: n.full.slice(3) }));
}
// Apakah pola (relatif) mencocokkan path dokumen/koleksi konkret? Segmen {x} = tepat satu segmen; {x=**} = sisa path.
function matches(rel, pathSegs) {
  for (let k = 0; k < rel.length; k++) {
    const p = rel[k];
    if (/^\{[^}]+=\*\*\}$/.test(p)) return pathSegs.length >= k;   // sisa path (nol atau lebih)
    if (k >= pathSegs.length) return false;
    if (/^\{[^}=]+\}$/.test(p)) continue;
    if (p !== pathSegs[k]) return false;
  }
  return rel.length === pathSegs.length;
}
// "Hanya blok yang polanya benar-benar cocok dengan path dokumen berlaku" — untuk koleksi tulis-server-saja HARUS kosong.
const coveredBy = (nodes, docPath) => nodes.filter(n => n.rel.length && matches(n.rel, docPath.split("/")));

const NODES = collect(RULES);

t("(1) Rules v47 USULAN identik (md5) dengan Rules yang dikirim — validasi tidak mengubah aturan", () => {
  if (process.env.STORE_RULES_SKIP_MD5 === "1") return;   // HANYA untuk tests/store-rules-mutation.py (agar pemeriksaan struktural diuji tanpa terbantu md5)
  const md = crypto.createHash("md5").update(RULES).digest("hex"); assert.strictEqual(md, RULES_MD5, "md5 " + md);
});
t("(1b) kurung kurawal seimbang; rules_version 2; service cloud.firestore", () => {
  const code = stripComments(RULES); assert.strictEqual((code.match(/\{/g) || []).length, (code.match(/\}/g) || []).length);
  assert(/rules_version\s*=\s*'2'/.test(code)); assert(/service\s+cloud\.firestore\s*\{/.test(code));
});
t("(2) tidak ada catch-all ({document=**}, {path=**}, dll.) di mana pun", () => { assert(!/\{[A-Za-z_]\w*=\*\*\}/.test(stripComments(RULES))); });
t("(2b) penganalisis menemukan blok match dengan jumlah wajar (parser sehat) dan blok kunci dikenal", () => {
  assert(NODES.length >= 60, "hanya " + NODES.length); const flat = NODES.map(n => n.rel.join("/"));
  for (const k of ["profiles/{uid}", "storeProducts/{pid}", "adminAudit/{aid}", "pointWallets/{uid}", "pointLedger/{lid}", "redemptions/{rid}", "conversations/{cid}/messages/{mid}"]) assert(flat.includes(k), "tidak ditemukan " + k);
});
t("(2c) segmen koleksi tingkat atas SELALU literal (tidak ada match /{col}/{id} yang menelan koleksi apa pun)", () => {
  for (const n of NODES) { assert(n.rel.length > 0, "match kosong"); assert(!/^\{/.test(n.rel[0]), "segmen koleksi variabel: /" + n.rel.join("/")); }
});
t("(3) koleksi tulis-server-saja Store tidak punya blok match sendiri", () => {
  for (const c of SERVER_ONLY) assert(!NODES.some(n => n.rel[0] === c), c + " punya blok match");
});
t("(3b) path dokumen & subkoleksi tiap koleksi tulis-server-saja TIDAK dicocokkan blok mana pun (default deny) — kedalaman 1–4", () => {
  for (const c of SERVER_ONLY) for (const p of [`${c}/x`, `${c}/x/sub/y`, `${c}/x/sub/y/z/w`, `${c}/${"a".repeat(30)}`, `${c}/x/messages/y`, `${c}/x/items/y`]) {
    const hit = coveredBy(NODES, p); assert.strictEqual(hit.length, 0, `${p} dicocokkan oleh /${(hit[0] || { rel: [] }).rel.join("/")}`);
  }
});
t("(3c) tidak ada pola match (di tingkat mana pun) yang memuat nama koleksi tulis-server-saja sebagai segmen", () => {
  for (const c of SERVER_ONLY) assert(!NODES.some(n => n.rel.includes(c)), c + " muncul di pola " + (NODES.find(n => n.rel.includes(c)) || { rel: [] }).rel.join("/"));
});
t("(4) storeProducts (hadiah poin, lama): read hanya ok(); write false — tidak berubah", () => {
  const n = NODES.find(x => x.rel.join("/") === "storeProducts/{pid}"); assert(n);
  const r = n.allows.find(a => a.ops.includes("read")), w = n.allows.find(a => a.ops.includes("write"));
  assert(r && r.expr === "ok()", "read: " + (r && r.expr)); assert(w && w.expr === "false", "write: " + (w && w.expr)); assert.strictEqual(n.allows.length, 2);
});
t("(4b) adminAudit (jejak audit Store ditulis server): read hanya admin(); write false", () => {
  const n = NODES.find(x => x.rel.join("/") === "adminAudit/{aid}"); assert(n);
  const r = n.allows.find(a => a.ops.includes("read")), w = n.allows.find(a => a.ops.includes("write"));
  assert(r && r.expr === "admin()"); assert(w && w.expr === "false"); assert.strictEqual(n.allows.length, 2);
});
t("(4c) poin & penukaran lama (pointWallets, pointLedger, redemptions): tulis klien tidak ada — tidak ada `allow create/update/delete/write` yang bukan false", () => {
  for (const c of ["pointWallets", "pointLedger", "redemptions"]) {
    const n = NODES.find(x => x.rel[0] === c); assert(n, c);
    for (const a of n.allows) for (const op of a.ops) if (["create", "update", "delete", "write"].includes(op)) assert.strictEqual(a.expr, "false", `${c}: ${op} -> ${a.expr}`);
  }
});
t("(4d) definisi admin()/ok() tidak berubah (admin = FOUNDER/ADMIN terverifikasi email; peran dibaca dari profiles)", () => {
  assert(/function ok\(\) \{ return signedIn\(\) && request\.auth\.token\.email_verified == true; \}/.test(RULES));
  assert(/function admin\(\) \{ return ok\(\) && role\(\) in \['FOUNDER', 'ADMIN'\]; \}/.test(RULES));
});

// ---- (5) klien tidak bergantung pada Rules untuk koleksi Store tulis-server-saja ----
const files = [path.join(ROOT, "index.html"), path.join(ROOT, "firebase-messaging-sw.js")].concat(fs.readdirSync(path.join(ROOT, "store")).filter(f => /\.(js|css|html)$/.test(f)).map(f => path.join(ROOT, "store", f)));
t("(5) index.html, SW, store/* tidak menyebut koleksi tulis-server-saja (klien lewat /api/store, bukan Firestore langsung)", () => {
  for (const f of files) { const src = fs.readFileSync(f, "utf8"); for (const c of SERVER_ONLY) { const m = new RegExp("[\"'`]" + c + "[\"'`/]").exec(src); assert(!m, `${path.basename(f)} menyebut ${c}`); } }
});
t("(5b) satu-satunya akses Firestore langsung klien ke koleksi store* adalah storeProducts (baca, hadiah poin lama)", () => {
  const src = fs.readFileSync(path.join(ROOT, "index.html"), "utf8"); const refs = [...src.matchAll(/(?:collection|doc)\(\s*db\s*,\s*["'`](store\w*)["'`]/g)].map(m => m[1]);
  assert(refs.length >= 1); for (const r of refs) assert.strictEqual(r, "storeProducts", r);
  assert(!/(?:setDoc|addDoc|updateDoc|deleteDoc)\(\s*doc\(\s*db\s*,\s*["'`]store/.test(src), "klien menulis ke koleksi store*");
});
// ---- (6) backend tidak memakai koleksi store* di luar daftar yang telah dianalisis ----
t("(6) backend (netlify/**) hanya memakai koleksi store* yang dikenal — koleksi baru wajib dianalisis dulu", () => {
  const seen = new Set(); (function walk(d) { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else if (/\.js$/.test(e.name)) for (const m of fs.readFileSync(p, "utf8").matchAll(/["'`]((?:store)[A-Z]\w*)(?=["'`\/])/g)) seen.add(m[1]); } })(path.join(ROOT, "netlify"));
  for (const s of seen) assert(KNOWN_STORE.includes(s), "koleksi tak dikenal: " + s);
  for (const c of SERVER_ONLY) assert(seen.has(c), c + " tidak dipakai backend? (daftar uji usang)");
});

// ---- (7) uji-diri penganalisis: mutasi pada SALINAN teks harus terdeteksi ----
const MUT = [
  ["blok match storeOrders baca oleh member", "\n    match /storeOrders/{oid} { allow read: if ok(); }\n"],
  ["blok match storeProofData baca oleh admin", "\n    match /storeProofData/{pid} { allow read: if admin(); }\n"],
  ["blok subkoleksi di bawah storeEntitlements", "\n    match /storeEntitlements/{uid}/items/{i} { allow read: if request.auth.uid == uid; }\n"],
  ["catch-all", "\n    match /{document=**} { allow read: if ok(); }\n"],
  ["segmen koleksi variabel", "\n    match /{col}/{id} { allow read: if ok(); }\n"],
  ["storeIdem tertulis dalam wildcard rekursif", "\n    match /storeIdem/{rest=**} { allow write: if ok(); }\n"],
];
for (const [name, inj] of MUT) {
  t("(7) uji-diri: mutasi \"" + name + "\" terdeteksi oleh penganalisis", () => {
    const i = RULES.lastIndexOf("\n  }\n}"); assert(i > 0); const mutated = RULES.slice(0, i) + inj + RULES.slice(i);
    const nodes = collect(mutated); let caught = false;
    if (/\{[A-Za-z_]\w*=\*\*\}/.test(stripComments(mutated))) caught = true;
    if (nodes.some(n => /^\{/.test(n.rel[0] || ""))) caught = true;
    if (SERVER_ONLY.some(c => nodes.some(n => n.rel.includes(c)))) caught = true;
    for (const c of SERVER_ONLY) if (coveredBy(nodes, c + "/x").length || coveredBy(nodes, c + "/x/sub/y").length) caught = true;
    assert(caught, "mutasi lolos");
  });
}
t("(7b) uji-diri: pencocok pola benar (literal, {var}, {x=**}, panjang berbeda)", () => {
  assert(matches(["a", "{id}"], ["a", "z"])); assert(!matches(["a", "{id}"], ["a"])); assert(!matches(["a", "{id}"], ["a", "z", "y"]));
  assert(matches(["a", "{r=**}"], ["a", "z", "y"])); assert(!matches(["a", "{id}"], ["b", "z"])); assert(matches(["{c}", "{id}"], ["storeOrders", "x"]));
});

__selesai = true; console.log((fail ? "GAGAL" : "LULUS") + `  ${pass} lulus, ${fail} gagal   (uji STATIS — bukan emulator; emulator: NOT TESTED)`);
if (fail) process.exit(1);
