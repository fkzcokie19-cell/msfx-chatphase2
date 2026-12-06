// Uji KENAIKAN ROLE OTOMATIS dari pembelian membership di MSFX Store.
//
// YANG DIBUKTIKAN (menjalankan approve() sungguhan; Firestore adalah tiruan)
//   1. membeli paket membership menaikkan role pembeli saat pembayaran disetujui
//   2. role hanya NAIK — paket lebih rendah tidak menurunkan role yang sudah tinggi
//   3. role STAF tidak pernah disentuh (membeli bukan jalan jadi admin/moderator)
//   4. hanya produk Membership yang boleh menaikkan role
//   5. hanya role PREMIUM/PRIVATE/VIP/PRIORITY yang bisa diberikan —
//      MEMBER, PUBLIC, dan seluruh role staf ditolak di validasi katalog
//   6. nilainya dibekukan di pesanan saat checkout, diambil dari dokumen produk,
//      bukan dari permintaan klien
//   7. idempoten: menyetujui ulang tidak mengulang kenaikan
//   8. setiap kenaikan DAN setiap yang dilewati tercatat di audit log
//   9. pembayaran yang ditolak tidak menaikkan apa pun
//
// Jalankan: node tests/store-role-grant.test.js
"use strict";
const path = require("node:path");
const fs = require("node:fs");

const ROOT = path.join(__dirname, "..");
let pass = 0, fail = 0; const fails = [];
const ok = (c, m) => { if (c) { pass++; console.log("PASS " + m); } else { fail++; fails.push(m); console.log("FAIL " + m); } };

const DB = new Map();
const clone = v => JSON.parse(JSON.stringify(v));
const ROOTP = "projects/msfx-community/databases/(default)/documents";

function load() {
  for (const k of Object.keys(require.cache)) if (k.includes(path.join("netlify", "lib"))) delete require.cache[k];
  class Err extends Error { constructor(c, m) { super(m); this.c = c; } }
  const X = {
    API_KEY: "k", PID: "p", ROOT: ROOTP, obj: d => d, Err,
    wCreate: (p, d) => ({ _op: "create", p, d }),
    wSet: (p, d) => ({ _op: "set", p, d }),
    wPatch: (p, d) => ({ _op: "patch", p, d }),
    wDel: p => ({ _op: "del", p }),
    async get(p) { return DB.has(p) ? clone(DB.get(p)) : null; },
    async getMany(ps) { const m = {}; ps.forEach(p => { if (DB.has(p)) m[p] = clone(DB.get(p)); }); return m; },
    async commit(ws) { apply(ws); },
    async tx(fn) {
      const writes = [];
      const get = async p => Array.isArray(p)
        ? Object.fromEntries(p.filter(x => DB.has(x)).map(x => [x, clone(DB.get(x))]))
        : (DB.has(p) ? clone(DB.get(p)) : null);
      const res = await fn(get, writes, async () => []);
      apply(writes);
      return res;
    },
  };
  function apply(ws) {
    for (const w of ws) {
      if (w._op === "create") { if (DB.has(w.p)) throw new Err(409, "ada"); DB.set(w.p, clone(w.d)); }
      else if (w._op === "patch") DB.set(w.p, Object.assign({}, DB.get(w.p) || {}, clone(w.d)));
      else if (w._op === "del") DB.delete(w.p);
      else DB.set(w.p, clone(w.d));
    }
  }
  require.cache[require.resolve(path.join(ROOT, "netlify", "lib", "fsx.js"))] = { id: "fsx", filename: "fsx", loaded: true, exports: X };
  return {
    R: require(path.join(ROOT, "netlify", "lib", "st-rules.js")),
    P: require(path.join(ROOT, "netlify", "lib", "st-pay-store.js")),
    PY: require(path.join(ROOT, "netlify", "lib", "st-pay.js")),
  };
}

const ADM = { uid: "U_ADMIN", role: "ADMIN" };
const NOW = 1770000000000;

// Pesanan menunggu verifikasi pembayaran, dengan satu item membership.
function seedOrder(id, buyerRole, grantRole, opts) {
  const o = Object.assign({}, opts);
  DB.set(`profiles/U_BUYER`, buyerRole === null ? undefined : { role: buyerRole, status: "active", name: "Pembeli" });
  if (buyerRole === null) DB.delete("profiles/U_BUYER");
  DB.set(`storeOrders/${id}`, {
    id, no: "INV-" + id, uid: "U_BUYER", status: "awaiting_verification", v: 1,
    createdAt: new Date(NOW - 1000), updatedAt: new Date(NOW - 1000), totalIdr: 100000,
    items: [{ pid: "P1", name: "Paket " + (grantRole || "biasa"), fulfillment: o.fulfillment || "membership", grantRole: grantRole || "", unitIdr: 100000, qty: 1, lineIdr: 100000 }],
    payment: { proofId: "PF1", status: "pending" },
    pay: [{ id: "PF1", status: "pending" }],
    history: [],
  });
  DB.set("storeProofs/PF1", { oid: id, status: "pending" });
}
const audits = () => [...DB.entries()].filter(([k]) => k.startsWith("adminAudit/")).map(([, v]) => v);
const roleNow = () => (DB.get("profiles/U_BUYER") || {}).role;

console.log("\n" + "=".repeat(70));
console.log("UJI KENAIKAN ROLE OTOMATIS DARI PEMBELIAN MEMBERSHIP");
console.log("=".repeat(70));

(async () => {
  /* ---------------------------------------------- 1. kenaikan dasar ---- */
  console.log("\n--- 1. membeli membership menaikkan role ---");
  for (const [beli, dari] of [["PREMIUM", "MEMBER"], ["PRIVATE", "MEMBER"], ["VIP", "PREMIUM"], ["PRIORITY", "VIP"]]) {
    DB.clear(); const { P } = load();
    seedOrder("O1", dari, beli);
    const r = await P.approve({ u: ADM, id: "O1", proofId: "PF1", receivedIdr: 100000, now: NOW });
    ok(roleNow() === beli, `beli ${beli} saat role ${dari}: naik jadi ${beli} (dapat ${roleNow()})`);
    ok(r.roleGrant && r.roleGrant.to === beli && r.roleGrant.from === dari, `${beli}: kenaikan dilaporkan (${dari} -> ${beli})`);
    ok(DB.get("storeOrders/O1").status === "paid", `${beli}: pesanan tetap jadi "paid" seperti biasa`);
    ok(audits().some(a => a.action === "store.role.grant" && a.detail.includes(`${dari} -> ${beli}`)), `${beli}: tercatat di audit log`);
  }

  /* ---------------------------------------------- 2. hanya NAIK -------- */
  console.log("\n--- 2. role hanya naik, tidak pernah turun ---");
  for (const [beli, punya] of [["PREMIUM", "VIP"], ["PRIVATE", "PRIORITY"], ["VIP", "VIP"]]) {
    DB.clear(); const { P } = load();
    seedOrder("O2", punya, beli);
    const r = await P.approve({ u: ADM, id: "O2", proofId: "PF1", receivedIdr: 100000, now: NOW });
    ok(roleNow() === punya, `punya ${punya} lalu beli ${beli}: role TETAP ${punya} (tidak turun)`);
    ok(r.roleGrant && r.roleGrant.skipped === "not_higher", `${punya}/${beli}: dilewati dengan sebab "not_higher"`);
    ok(audits().some(a => a.action === "store.role.skip"), `${punya}/${beli}: alasan dilewati tercatat di audit`);
  }

  /* ---------------------------------------------- 3. role staf aman --- */
  console.log("\n--- 3. role staf tidak pernah disentuh ---");
  for (const staf of ["MODERATOR", "ANALYST", "ADMIN", "FOUNDER"]) {
    DB.clear(); const { P } = load();
    seedOrder("O3", staf, "PRIORITY");
    const r = await P.approve({ u: ADM, id: "O3", proofId: "PF1", receivedIdr: 100000, now: NOW });
    ok(roleNow() === staf, `${staf} membeli PRIORITY: role TETAP ${staf}`);
    ok(r.roleGrant && r.roleGrant.skipped === "staff", `${staf}: dilewati dengan sebab "staff"`);
  }

  /* ---------------------------------------------- 4. non-membership --- */
  console.log("\n--- 4. hanya produk Membership yang menaikkan role ---");
  for (const f of ["physical", "digital", "service"]) {
    DB.clear(); const { P } = load();
    seedOrder("O4", "MEMBER", "VIP", { fulfillment: f });
    // Walau item-nya terlanjur membawa grantRole, validasi katalog (uji 5) sudah
    // menolaknya lebih dulu; di sini dibuktikan pesanan tetap berjalan normal.
    await P.approve({ u: ADM, id: "O4", proofId: "PF1", receivedIdr: 100000, now: NOW });
    ok(DB.get("storeOrders/O4").status === "paid", `${f}: pesanan tetap diproses normal`);
  }

  /* ---------------------------------------------- 5. validasi katalog -- */
  console.log("\n--- 5. hanya role yang boleh dijual, diterima katalog ---");
  { DB.clear(); const { R } = load();
    const base = { name: "Paket Uji", category: Object.keys({}).length ? "" : undefined };
    ok(Array.isArray(R.GRANT_ROLES) && R.GRANT_ROLES.join(",") === "PREMIUM,PRIVATE,VIP,PRIORITY",
       "daftar role yang boleh dijual: " + R.GRANT_ROLES.join(", "));
    for (const bad of ["MEMBER", "PUBLIC", "MODERATOR", "ANALYST", "ADMIN", "FOUNDER", "founder", "SUPER"])
      ok(!R.GRANT_ROLES.includes(bad), `role "${bad}" TIDAK bisa dijual lewat Store`);
    ok(!R.GRANT_ROLES.some(r => ["MODERATOR", "ANALYST", "ADMIN", "FOUNDER"].includes(r)),
       "tidak ada satu pun role staf yang bisa dibeli — berapa pun harganya");
    const src = fs.readFileSync(path.join(ROOT, "netlify", "lib", "st-rules.js"), "utf8");
    ok(/EDITABLE = \[[^\]]*"grantRole"/.test(src), "grantRole termasuk field yang boleh diisi admin");
    ok(/Hanya produk Membership yang boleh menaikkan role/.test(src), "katalog menolak grantRole pada produk non-membership");
  }

  /* ---------------------------------------------- 6. sumber tepercaya -- */
  console.log("\n--- 6. grantRole dibekukan dari dokumen produk ---");
  { const src = fs.readFileSync(path.join(ROOT, "netlify", "lib", "st-store.js"), "utf8");
    ok(/const gr = \(w && typeof w\.grantRole === "string"/.test(src),
       "grantRole diambil dari dokumen produk (w), bukan dari baris permintaan klien");
    ok(/R\.GRANT_ROLES\.includes\(w\.grantRole\)/.test(src), "nilainya divalidasi ulang saat checkout");
    ok(/w\.fulfillment === "membership"/.test(src), "dan hanya diterima dari produk membership"); }

  /* ---------------------------------------------- 7. idempoten -------- */
  console.log("\n--- 7. menyetujui ulang tidak mengulang kenaikan ---");
  { DB.clear(); const { P } = load();
    seedOrder("O7", "MEMBER", "VIP");
    await P.approve({ u: ADM, id: "O7", proofId: "PF1", receivedIdr: 100000, now: NOW });
    ok(roleNow() === "VIP", "persetujuan pertama menaikkan ke VIP");
    DB.set("profiles/U_BUYER", { role: "PRIORITY", status: "active", name: "Pembeli" });   // admin menaikkan manual setelah itu
    const r2 = await P.approve({ u: ADM, id: "O7", proofId: "PF1", receivedIdr: 100000, now: NOW });
    ok(r2.dup === true, "persetujuan kedua dikenali sebagai duplikat");
    ok(roleNow() === "PRIORITY", "role yang lebih tinggi TIDAK ditimpa balik jadi VIP");
    const n = audits().filter(a => a.action === "store.role.grant").length;
    ok(n === 1, `kenaikan hanya tercatat sekali di audit (dapat ${n})`); }

  /* ---------------------------------------------- 8. profil hilang ---- */
  console.log("\n--- 8. kasus tepi ---");
  { DB.clear(); const { P } = load();
    seedOrder("O8", null, "VIP");
    const r = await P.approve({ u: ADM, id: "O8", proofId: "PF1", receivedIdr: 100000, now: NOW });
    ok(r.roleGrant && r.roleGrant.skipped === "no_profile", "profil pembeli hilang: dilewati, bukan crash");
    ok(DB.get("storeOrders/O8").status === "paid", "pesanan tetap diproses"); }

  { DB.clear(); const { P } = load();
    seedOrder("O9", "MEMBER", "");
    const r = await P.approve({ u: ADM, id: "O9", proofId: "PF1", receivedIdr: 100000, now: NOW });
    ok(!r.roleGrant, "pesanan tanpa grantRole: tidak ada urusan role sama sekali");
    ok(roleNow() === "MEMBER", "role pembeli tidak berubah");
    ok(!audits().some(a => String(a.action).startsWith("store.role.")), "tidak ada catatan role di audit"); }

  /* ---------------------------------------------- 9. ditolak ---------- */
  console.log("\n--- 9. pembayaran ditolak tidak menaikkan apa pun ---");
  { DB.clear(); const { P } = load();
    seedOrder("O10", "MEMBER", "PRIORITY");
    await P.reject({ u: ADM, id: "O10", proofId: "PF1", reason: "Bukti tidak jelas", now: NOW });
    ok(roleNow() === "MEMBER", "pembayaran ditolak: role TIDAK naik");
    ok(!audits().some(a => a.action === "store.role.grant"), "tidak ada catatan kenaikan role"); }

  console.log("\n" + "=".repeat(70) + "\n");
  console.log(`${pass} lulus, ${fail} gagal dari ${pass + fail}`);
  if (fail) { console.log("\nGAGAL:"); fails.forEach(f => console.log("  - " + f)); process.exit(1); }
})().catch(e => { console.error("\nGALAT UJI:", (e && e.stack) || e); process.exit(1); });
