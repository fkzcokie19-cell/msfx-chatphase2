// Uji STATIS Firestore Rules usulan v44 (= v43: blok Game Center gc* tidak berubah; hanya baris header yang diganti). BUKAN pengujian emulator: tidak mengeksekusi Rules di mesin Firestore.
// Yang diperiksa: (1) aturan lama TIDAK berubah (md5 sisa berkas == md5 Rules v42); (2) setiap match gc* hanya mengizinkan baca oleh admin() atau tidak sama sekali dan MENOLAK semua tulis;
// (3) definisi admin() tidak berubah; (4) tidak ada aturan catch-all; (5) matriks akses (anonim, member, lintas-UID, admin) dievaluasi terhadap ekspresi yang diparse.
// Pengujian penuh di emulator: tests/gc-rules.emulator.test.js (BELUM DIJALANKAN di lingkungan ini: emulator tidak tersedia).
// Jalankan: node tests/gc-rules.test.js
"use strict";
const fs = require("fs"), path = require("path"), crypto = require("crypto"), assert = require("assert");
const RULES = fs.readFileSync(path.join(__dirname, "..", "firestore.rules"), "utf8");
const V42_MD5 = "54e9573eab12939a0bb74b28fbafbac1";
let pass = 0, fail = 0; const bad = [];
const t = (n, f) => { try { f(); pass++; } catch (e) { fail++; bad.push(n + " :: " + String(e.message).split("\n")[0]); console.log("  GAGAL  " + n + "\n         " + String(e.message).split("\n")[0]); } };

const lines = RULES.split("\n");
const HDR = /^\/\/ MSFX Firestore Rules v4[34]\b/.test(lines[0]) ? 1 : 0;
const bi = lines.findIndex(l => l.includes("===== v43: MSFX GAME CENTER"));
const blockLines = []; for (let i = bi; i < lines.length; i++) { if (lines[i] === "  }" && lines[i + 1] === "}") break; blockLines.push(lines[i]); }

t("blok v43 ditemukan dan header (v43/v44) ada di baris pertama", () => { assert(bi > 0 && HDR === 1); assert(blockLines.length >= 6); });
t("aturan LAMA tidak berubah: sisa berkas (tanpa header & blok v43) identik dengan Rules v42 (md5)", () => {
  const body = lines.slice(HDR, bi).join("\n").replace(/\n+$/, "\n") + lines.slice(bi + blockLines.length).join("\n");
  const md = crypto.createHash("md5").update(body).digest("hex"); assert.strictEqual(md, V42_MD5, "md5 sisa berkas " + md);
});
t("Tahap 5 (v44): blok gc* IDENTIK dengan v43 (tidak ada koleksi/aturan baru) — md5 blok ff3309e0...", () => { const md = crypto.createHash("md5").update(blockLines.join("\n")).digest("hex"); assert.strictEqual(md, "ff3309e03f25a459321495ba39cdcee2", "md5 blok " + md); });
t("kurung kurawal seimbang & rules_version / service tetap", () => { const o = (RULES.match(/\{/g) || []).length, c = (RULES.match(/\}/g) || []).length; assert.strictEqual(o, c); assert(/rules_version = '2';/.test(RULES)); assert(/match \/databases\/\{database\}\/documents \{/.test(RULES)); });
t("tidak ada aturan catch-all ({document=**}) di mana pun", () => { assert(!/\{document=\*\*\}|\{path=\*\*\}|\{[a-z]+=\*\*\}/i.test(RULES)); });
t("definisi admin() / ok() tidak berubah", () => { assert(/function ok\(\) \{ return signedIn\(\) && request\.auth\.token\.email_verified == true; \}/.test(RULES)); assert(/function admin\(\) \{ return ok\(\) && role\(\) in \['FOUNDER', 'ADMIN'\]; \}/.test(RULES)); assert(/function role\(\) \{ return get\(\/databases\/\$\(database\)\/documents\/profiles\/\$\(request\.auth\.uid\)\)\.data\.role; \}/.test(RULES)); });

// ---- parse blok ----
const matches = []; for (const l of blockLines) { const m = l.match(/^\s*match \/(gc\w+)\/\{(\w+)\}\s*\{(.*)\}\s*(\/\/.*)?$/); if (m) matches.push({ col: m[1], rules: m[3].split(";").map(x => x.trim()).filter(Boolean).map(x => { const r = x.match(/^allow ([a-z, ]+): if (.+)$/); assert(r, "tak terparse: " + x); return { ops: r[1].split(",").map(o => o.trim()), expr: r[2].trim() }; }) }); }
const EXPECT = ["gcSessions", "gcResults", "gcProgress", "gcXpLedger", "gcBoards", "gcRate"];
t("tepat 6 koleksi gc* diatur, tanpa koleksi tak terduga", () => { assert.deepStrictEqual(matches.map(m => m.col).sort(), EXPECT.slice().sort()); });
t("setiap match gc*: hanya ekspresi 'false' atau 'admin()'; operasi tulis (create/update/delete/write) SELALU false", () => {
  for (const m of matches) for (const r of m.rules) {
    assert(["false", "admin()"].includes(r.expr), m.col + ": ekspresi tak diizinkan: " + r.expr);
    for (const op of r.ops) { assert(["read", "get", "list", "write", "create", "update", "delete"].includes(op), op); if (!["read", "get", "list"].includes(op)) assert.strictEqual(r.expr, "false", m.col + " " + op + " harus false"); }
  }
});
t("gcRate tertutup total (baca & tulis false)", () => { const m = matches.find(x => x.col === "gcRate"); assert(m.rules.every(r => r.expr === "false")); });
t("setiap koleksi gc* yang boleh dibaca admin tetap menolak tulis admin", () => { for (const m of matches) { const w = m.rules.find(r => r.ops.includes("write")); assert(w && w.expr === "false", m.col); } });

// ---- matriks akses terhadap ekspresi yang diparse ----
const evalExpr = (expr, ctx) => expr === "false" ? false : expr === "admin()" ? !!(ctx.auth && ctx.auth.email_verified === true && ["FOUNDER", "ADMIN"].includes(ctx.role)) : (() => { throw new Error("?"); })();
const allowed = (col, op, ctx) => { const m = matches.find(x => x.col === col); const rs = m.rules.filter(r => r.ops.includes(op) || (op === "get" && r.ops.includes("read")) || (op === "list" && r.ops.includes("read")) || (["create", "update", "delete"].includes(op) && r.ops.includes("write"))); return rs.some(r => evalExpr(r.expr, ctx)); };
const CTX = { anonim: { auth: null }, "anonim-firebase": { auth: { email_verified: false }, role: "ADMIN" }, "email belum verifikasi (peran ADMIN di profil)": { auth: { email_verified: false }, role: "ADMIN" }, member: { auth: { email_verified: true }, role: "MEMBER" }, "member lain (lintas-UID)": { auth: { email_verified: true }, role: "MEMBER" }, moderator: { auth: { email_verified: true }, role: "MODERATOR" }, analyst: { auth: { email_verified: true }, role: "ANALYST" }, admin: { auth: { email_verified: true }, role: "ADMIN" }, founder: { auth: { email_verified: true }, role: "FOUNDER" } };
t("matriks: anonim/member/moderator/analyst/akun belum terverifikasi TIDAK dapat membaca atau menulis koleksi gc* apa pun", () => {
  for (const who of ["anonim", "anonim-firebase", "email belum verifikasi (peran ADMIN di profil)", "member", "member lain (lintas-UID)", "moderator", "analyst"]) for (const col of EXPECT) for (const op of ["get", "list", "create", "update", "delete"]) assert.strictEqual(allowed(col, op, CTX[who]), false, who + " " + op + " " + col);
});
t("matriks: member tidak bisa mengubah XP / skor / ledger / hasil terverifikasi / klaim (tulis ditolak di semua koleksi)", () => { for (const col of ["gcProgress", "gcResults", "gcXpLedger", "gcSessions", "gcBoards"]) for (const op of ["create", "update", "delete"]) assert.strictEqual(allowed(col, op, CTX.member), false, col + " " + op); });
t("matriks: admin/founder hanya MEMBACA (get/list) — tidak ada tulis, bahkan oleh admin", () => { for (const who of ["admin", "founder"]) for (const col of EXPECT.filter(c => c !== "gcRate")) { assert.strictEqual(allowed(col, "get", CTX[who]), true, who + " get " + col); assert.strictEqual(allowed(col, "list", CTX[who]), true); for (const op of ["create", "update", "delete"]) assert.strictEqual(allowed(col, op, CTX[who]), false, who + " " + op + " " + col); } assert.strictEqual(allowed("gcRate", "get", CTX.admin), false); });

// ---- Rules lama: tidak ada kemungkinan blok baru memengaruhi match lain ----
t("blok v43 tidak memuat fungsi baru / aturan di luar koleksi gc* (tidak ada efek samping ke fitur lama)", () => { const nonGc = blockLines.filter(l => /^\s*(match|function|allow)\b/.test(l) && !/match \/gc\w+\//.test(l)); assert.deepStrictEqual(nonGc, []); });
t("koleksi lama kunci (profiles, rooms, conversations, pointWallets, pointLedger, adminAudit, recRate) masih punya aturan", () => { for (const c of ["profiles", "rooms/{room}/messages", "conversations", "pointWallets", "pointLedger", "adminAudit", "recRate", "tcEntries", "compScores"]) assert(RULES.includes("match /" + c), c); });

console.log((fail ? "GAGAL" : "LULUS") + `  ${pass} lulus, ${fail} gagal   (uji STATIS — bukan emulator)`);
if (fail) process.exit(1);
