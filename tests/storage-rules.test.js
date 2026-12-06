// Uji STATIS usulan Storage Rules v46 (storage-rules-v46-USULAN.txt). BUKAN pengujian emulator: Rules TIDAK dijalankan di mesin Firebase.
// Yang dilakukan: (1) struktur blok (tanpa catch-all / `if true`, hanya path storeImages, list & update = false); (2) setiap ekspresi `allow` DITERJEMAHKAN ke JavaScript dan dievaluasi
// terhadap matriks akses (anonim, member, email belum terverifikasi, admin, founder, profil hilang, nama/ukuran/tipe berkas aneh). Penerjemah kecil ini hanya mengenal sintaks yang dipakai blok;
// sintaks lain -> tes GAGAL (supaya perubahan Rules tidak lolos diam-diam). Pengujian sebenarnya: tests/storage-rules.emulator.test.js (BELUM DIJALANKAN di lingkungan ini).
// Jalankan: node tests/storage-rules.test.js
"use strict";
const fs = require("fs"), path = require("path"), assert = require("assert");
const TXT = fs.readFileSync(path.join(__dirname, "..", "storage-rules-v46-USULAN.txt"), "utf8");
let pass = 0, fail = 0; const bad = [];
const t = (n, f) => { try { f(); pass++; } catch (e) { fail++; bad.push(n + " :: " + String(e.message).split("\n")[0]); console.log("  GAGAL  " + n + "\n         " + String(e.message).split("\n")[0]); } };

const a = TXT.indexOf("// ===== MSFX STORE (v46) — mulai blok"), b = TXT.indexOf("// ===== MSFX STORE (v46) — akhir blok");
const BLOCK = a >= 0 && b > a ? TXT.slice(a, b) : "";
const CODE = BLOCK.split("\n").filter(l => !/^\s*\/\//.test(l)).join("\n");

t("blok ditemukan (penanda mulai & akhir)", () => { assert(BLOCK.length > 300); });
t("kurung kurawal/kurung/kutip seimbang", () => { for (const [o, c] of [["{", "}"], ["(", ")"], ["[", "]"]]) assert.strictEqual(CODE.split(o).length, CODE.split(c).length, o); assert.strictEqual((CODE.match(/'/g) || []).length % 2, 0); });
t("tidak ada catch-all, tidak ada `if true`, tidak ada `allow write`, tidak ada `read: if` longgar", () => {
  assert(!/\{[a-zA-Z_]+=\*\*\}/.test(CODE), "catch-all"); assert(!/if\s+true\b/.test(CODE), "if true"); assert(!/allow\s+write\b/.test(CODE)); assert(!/allow\s+read\b/.test(CODE));
});
t("hanya SATU match (storeImages/{folder}/{file}); tidak menyentuh path lain (mis. wallpapers, chat, file digital)", () => {
  const m = [...CODE.matchAll(/match\s+(\S+)\s*\{/g)].map(x => x[1]); assert.deepStrictEqual(m, ["/storeImages/{folder}/{file}"]); assert(!/wallpapers|digital|download|private|secret/i.test(CODE));
});
t("operasi: get, list, create, update, delete — masing-masing tepat sekali", () => { const ops = [...CODE.matchAll(/allow\s+([a-z, ]+?)\s*:/g)].map(x => x[1].trim()); assert.deepStrictEqual(ops.sort(), ["create", "delete", "get", "list", "update"]); });

/* ---- penerjemah ekspresi (hanya sintaks yang dipakai) ---- */
function parse() {
  const fns = {}; for (const m of CODE.matchAll(/function\s+(\w+)\(\)\s*\{\s*return\s+([\s\S]*?);\s*\}/g)) fns[m[1]] = m[2];
  const rules = {}; for (const m of CODE.matchAll(/allow\s+([a-z]+)\s*:\s*if\s+([\s\S]*?);/g)) rules[m[1]] = m[2];
  return { fns, rules };
}
const P = parse();
function tr(expr) {
  let e = expr.replace(/\s+/g, " ").trim();
  e = e.replace(/firestore\.exists\(\/databases\/\(default\)\/documents\/profiles\/\$\(request\.auth\.uid\)\)/g, "ctx.fs.exists(request.auth.uid)");
  e = e.replace(/firestore\.get\(\/databases\/\(default\)\/documents\/profiles\/\$\(request\.auth\.uid\)\)\.data\.role in (\[[^\]]*\])/g, "$1.includes(ctx.fs.role(request.auth.uid))");
  e = e.replace(/(\w+(?:\.\w+)*)\.matches\('((?:[^'\\]|\\.)*)'\)/g, (_, v, re) => `new RegExp(${JSON.stringify(re)}).test(${v})`);
  e = e.replace(/\b(msfx\w+)\(\)/g, (_, n) => { if (!P.fns[n]) throw new Error("função desconhecida " + n); return "(" + tr(P.fns[n]) + ")"; });
  e = e.replace(/request\.auth != null/g, "(request.auth != null)");
  if (/firestore\./.test(e) || /\$\(/.test(e)) throw new Error("sintaks belum dikenal penerjemah: " + e);
  return e;
}
const compiled = {}; for (const [op, ex] of Object.entries(P.rules)) { const js = tr(ex); compiled[op] = new Function("request", "folder", "file", "ctx", "return !!(" + js + ");"); }
t("semua ekspresi berhasil diterjemahkan", () => { assert.deepStrictEqual(Object.keys(compiled).sort(), ["create", "delete", "get", "list", "update"]); });

const PROFILES = { adm: "ADMIN", fnd: "FOUNDER", mod: "MODERATOR", ana: "ANALYST", vip: "VIP", mem: "MEMBER" };
const ctx = { fs: { exists: uid => uid in PROFILES, role: uid => { if (!(uid in PROFILES)) throw new Error("profil tidak ada -> evaluasi gagal -> ditolak"); return PROFILES[uid]; } } };
const AUTH = { anon: null, adm: { uid: "adm", token: { email_verified: true } }, fnd: { uid: "fnd", token: { email_verified: true } }, mem: { uid: "mem", token: { email_verified: true } }, mod: { uid: "mod", token: { email_verified: true } }, ana: { uid: "ana", token: { email_verified: true } }, vip: { uid: "vip", token: { email_verified: true } },
  unv: { uid: "adm", token: { email_verified: false } }, ghost: { uid: "ghost", token: { email_verified: true } }, noClaim: { uid: "adm", token: {} } };
const GOOD = { folder: "Pabc123xyz", file: "aB3_-xyz90.jpg", size: 500000, ct: "image/jpeg" };
const run = (op, who, o) => {
  const x = Object.assign({}, GOOD, o || {}), req = { auth: AUTH[who], resource: { size: x.size, contentType: x.ct } };
  try { return compiled[op](req, x.folder, x.file, ctx); } catch { return false; }   // galat evaluasi = ditolak (perilaku Firebase)
};
const WHO = Object.keys(AUTH);

t("BACA (get): hanya login + email terverifikasi; anonim & email belum terverifikasi ditolak", () => {
  assert.strictEqual(run("get", "anon"), false); assert.strictEqual(run("get", "unv"), false); assert.strictEqual(run("get", "noClaim"), false);
  for (const w of ["mem", "adm", "fnd", "mod", "vip", "ana", "ghost"]) assert.strictEqual(run("get", w), true, w);
});
t("LIST: ditolak untuk SEMUA (termasuk admin & founder)", () => { for (const w of WHO) assert.strictEqual(run("list", w), false, w); });
t("UPDATE (menimpa): ditolak untuk SEMUA (nama acak sekali pakai)", () => { for (const w of WHO) assert.strictEqual(run("update", w), false, w); });
t("CREATE: hanya ADMIN dan FOUNDER yang terverifikasi; member/VIP/moderator/analis/anonim/profil hilang/email belum terverifikasi ditolak", () => {
  for (const w of ["adm", "fnd"]) assert.strictEqual(run("create", w), true, w);
  for (const w of ["anon", "mem", "mod", "ana", "vip", "unv", "ghost", "noClaim"]) assert.strictEqual(run("create", w), false, w);
});
t("DELETE: hanya ADMIN/FOUNDER terverifikasi", () => { for (const w of ["adm", "fnd"]) assert.strictEqual(run("delete", w), true); for (const w of ["anon", "mem", "mod", "ana", "vip", "unv", "ghost", "noClaim"]) assert.strictEqual(run("delete", w), false, w); });
t("CREATE: batas ukuran (0 B ditolak; 2 MB tepat boleh; 2 MB + 1 ditolak)", () => {
  assert.strictEqual(run("create", "adm", { size: 0 }), false); assert.strictEqual(run("create", "adm", { size: 1 }), true); assert.strictEqual(run("create", "adm", { size: 2 * 1024 * 1024 }), true); assert.strictEqual(run("create", "adm", { size: 2 * 1024 * 1024 + 1 }), false); assert.strictEqual(run("create", "adm", { size: 50 * 1024 * 1024 }), false);
});
t("CREATE: contentType harus persis image/jpeg (png, svg, html, js, pdf, kosong, huruf besar, parameter tambahan ditolak)", () => {
  for (const ct of ["image/png", "image/svg+xml", "text/html", "application/javascript", "application/pdf", "", "image/JPEG", "image/jpeg; charset=utf-8", "image/jpg", "application/octet-stream", undefined]) assert.strictEqual(run("create", "adm", { ct }), false, String(ct));
});
t("CREATE: nama berkas (ekstensi .jpg wajib; 8–48 karakter aman; tanpa spasi, titik ganda, slash, null)", () => {
  const g = f => run("create", "adm", { file: f }); assert.strictEqual(g("aB3_-xyz90.jpg"), true); assert.strictEqual(g("12345678.jpg"), true); assert.strictEqual(g("a".repeat(48) + ".jpg"), true);
  for (const f of ["short.jpg", "a".repeat(49) + ".jpg", "aB3_-xyz90.png", "aB3_-xyz90.jpeg", "aB3_-xyz90.JPG", "aB3_-xyz90.jpg.html", "aB3_-xyz90.html", "aB3 xyz90.jpg", "../aB3_-xyz90.jpg", "aB3.-xyz90.jpg", "aB3_-xyz90jpg", "aB3_-xyz90.jpg\n", "aB3_-xyz90.jpg.exe", ".jpg", "", "aB3_-xyz90.jpgX"]) assert.strictEqual(g(f), false, JSON.stringify(f));
});
t("CREATE: nama folder (4–40 [A-Za-z0-9_-]; titik, spasi, '..' ditolak)", () => {
  const g = f => run("create", "adm", { folder: f }); assert.strictEqual(g("Pabc"), true); assert.strictEqual(g("N" + "x".repeat(39)), true);
  for (const f of ["abc", "x".repeat(41), "a.b.c.d", "..", "../x", "a b c d", "", "ab\ncd", "Pabc/def"]) assert.strictEqual(g(f), false, JSON.stringify(f));
});
t("SATU-SATUNYA kombinasi yang membuat berkas: admin/founder + folder & berkas valid + jpeg + ≤2 MB (pencacahan ratusan kombinasi)", () => {
  let allowed = 0, total = 0; const folders = ["Pabc123", "ab", "a.b.c.d", "N" + "z".repeat(10)], files = ["aB3_-xyz90.jpg", "x.jpg", "aB3_-xyz90.png"], sizes = [0, 1, 2097152, 2097153], cts = ["image/jpeg", "image/png"];
  for (const w of WHO) for (const f of folders) for (const fl of files) for (const s of sizes) for (const c of cts) { total++; if (run("create", w, { folder: f, file: fl, size: s, ct: c })) { allowed++; assert(["adm", "fnd"].includes(w)); assert(/^[A-Za-z0-9_-]{4,40}$/.test(f)); assert(/^[A-Za-z0-9_-]{8,48}\.jpg$/.test(fl)); assert(s >= 1 && s <= 2097152); assert.strictEqual(c, "image/jpeg"); } }
  assert(allowed > 0 && allowed < total / 4, allowed + "/" + total);
});
t("konsistensi dengan backend: pola nama di Rules identik dengan STORAGE_REF di st-rules.js (folder 4–40, berkas 8–48, .jpg)", () => {
  const src = fs.readFileSync(path.join(__dirname, "..", "netlify", "lib", "st-rules.js"), "utf8"); const m = src.match(/STORAGE_REF = \/\^storage:storeImages\\\/\[A-Za-z0-9_-\]\{(\d+),(\d+)\}\\\/\[A-Za-z0-9_-\]\{(\d+),(\d+)\}\\\.jpg\$\//); assert(m, "STORAGE_REF tidak ditemukan");
  assert.deepStrictEqual(m.slice(1).map(Number), [4, 40, 8, 48]); assert(/\{4,40\}/.test(CODE) && /\{8,48\}/.test(CODE));
});
t("berkas usulan TIDAK bernama storage.rules / tidak ada firebase.json yang dapat men-deploy-nya otomatis", () => {
  const root = path.join(__dirname, ".."); assert(!fs.existsSync(path.join(root, "storage.rules"))); assert(!fs.existsSync(path.join(root, "firebase.json"))); assert(!fs.existsSync(path.join(root, ".firebaserc")));
  assert(/BELUM DITERAPKAN KE PRODUKSI/.test(TXT) && /BUKAN PENGGANTI SELURUH BERKAS/.test(TXT));
});

console.log((fail ? "GAGAL" : "LULUS") + `  ${pass} lulus, ${fail} gagal   (STATIS — bukan emulator)`);
if (fail) { console.log(bad.join("\n")); process.exit(1); }
