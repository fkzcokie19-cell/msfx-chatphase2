// Uji Security Rules Store v47 di FIREBASE EMULATOR (Firestore). >>> BELUM DIJALANKAN di lingkungan pengembangan ini (emulator & paket npm tidak dapat diunduh di sana). <<<
// Status pada laporan: NOT TESTED. Jangan dikutip sebagai lulus sampai Anda menjalankannya sendiri dan semua uji LULUS.
// Jalankan di komputer Anda / CI yang punya akses npm + Java:
//   npm i -D @firebase/rules-unit-testing firebase firebase-tools
//   npx firebase emulators:exec --only firestore --project msfx-rules-test "node tests/store-rules.emulator.test.js"
// Berkas Rules yang diuji: ../firestore.rules (usulan v47 = v44, md5 473872ae...). Hanya emulator lokal dengan project id uji; TIDAK menyentuh proyek produksi/staging.
// Data uji sepenuhnya rekaan (uid "m1", "adm1", rekening "000-FIKTIF"): tidak ada rekening/transaksi nyata.
"use strict";
const fs = require("fs"), path = require("path");
const { initializeTestEnvironment, assertSucceeds, assertFails } = require("@firebase/rules-unit-testing");
const { doc, getDoc, setDoc, updateDoc, deleteDoc, getDocs, collection, query, where } = require("firebase/firestore");

let pass = 0, fail = 0; const bad = [];
const t = async (name, fn) => { try { await fn(); pass++; } catch (e) { fail++; bad.push(name + " :: " + String(e.message).split("\n")[0]); console.log("  GAGAL  " + name + "\n         " + String(e.message).split("\n")[0]); } };

// koleksi tulis-server-saja Store + satu dokumen contoh (dan satu subpath) untuk masing-masing
const SERVER_ONLY = [
  ["storeOrders", "o1", { uid: "m1", status: "pending_payment", total: 100000, items: [{ pid: "p1", qty: 1 }] }],
  ["storeIdem", "i1", { uid: "m1", orderId: "o1" }],
  ["storeCatalog", "p1", { title: "Produk Uji", price: 100000, stock: 5, status: "published" }],
  ["storeMeta", "payment", { bank: "BCA", account: "000-FIKTIF", holder: "NAMA FIKTIF" }],
  ["storeMeta", "catalog", { rev: 1 }],
  ["storeProofs", "pr1", { orderId: "o1", uid: "m1", status: "pending" }],
  ["storeProofData", "pr1", { b64: "AAAA", mime: "image/jpeg" }],
  ["storeEntitlements", "e1", { uid: "m1", pid: "p1" }],
];

(async () => {
  const env = await initializeTestEnvironment({ projectId: "msfx-rules-test", firestore: { rules: fs.readFileSync(path.join(__dirname, "..", "firestore.rules"), "utf8"), host: "127.0.0.1", port: 8080 } });
  await env.withSecurityRulesDisabled(async ctx => {
    const db = ctx.firestore();
    await setDoc(doc(db, "profiles/adm1"), { role: "ADMIN", status: "active", name: "Admin Uji" });
    await setDoc(doc(db, "profiles/fnd1"), { role: "FOUNDER", status: "active", name: "Founder Uji" });
    await setDoc(doc(db, "profiles/mod1"), { role: "MODERATOR", status: "active", name: "Mod Uji" });
    await setDoc(doc(db, "profiles/m1"), { role: "MEMBER", status: "active", name: "Member Satu" });
    await setDoc(doc(db, "profiles/m2"), { role: "MEMBER", status: "active", name: "Member Dua" });
    for (const [c, id, d] of SERVER_ONLY) await setDoc(doc(db, c, id), d);
    await setDoc(doc(db, "storeOrders/o1/events/ev1"), { note: "subkoleksi uji" });
    await setDoc(doc(db, "storeProducts/rw1"), { title: "Hadiah Uji", stock: 3, cost: 100 });
    await setDoc(doc(db, "adminAudit/a1"), { action: "uji", by: "adm1" });
  });
  const ctxOf = (uid, claims) => env.authenticatedContext(uid, Object.assign({ email_verified: true }, claims || {})).firestore();
  const actors = {
    "anonim": env.unauthenticatedContext().firestore(),
    "member pemilik (m1)": ctxOf("m1"),
    "member lain (m2)": ctxOf("m2"),
    "moderator": ctxOf("mod1"),
    "admin": ctxOf("adm1"),
    "founder": ctxOf("fnd1"),
    "admin TANPA verifikasi email": ctxOf("adm1", { email_verified: false }),
  };

  for (const [col, id] of SERVER_ONLY.map(([c, i]) => [c, i])) {
    for (const [who, db] of Object.entries(actors)) {
      await t(`${who}: get ${col}/${id} DITOLAK`, async () => { await assertFails(getDoc(doc(db, col, id))); });
      await t(`${who}: create/update/delete ${col}/${id} DITOLAK`, async () => {
        await assertFails(setDoc(doc(db, col, id + "_baru"), { uid: "m1", x: 1 }));
        await assertFails(updateDoc(doc(db, col, id), { x: 1 }));
        await assertFails(deleteDoc(doc(db, col, id)));
      });
    }
    await t(`list ${col} DITOLAK untuk semua aktor (termasuk admin/founder)`, async () => { for (const db of Object.values(actors)) await assertFails(getDocs(collection(db, col))); });
  }
  await t("query storeOrders where uid==m1 oleh pemilik DITOLAK (member tidak membaca pesanan lewat Firestore; hanya lewat /api/store)", async () => { await assertFails(getDocs(query(collection(actors["member pemilik (m1)"], "storeOrders"), where("uid", "==", "m1")))); });
  await t("subkoleksi storeOrders/o1/events/ev1 DITOLAK untuk semua aktor", async () => { for (const db of Object.values(actors)) { await assertFails(getDoc(doc(db, "storeOrders/o1/events/ev1"))); await assertFails(setDoc(doc(db, "storeOrders/o1/events/ev2"), { x: 1 })); } });
  await t("koleksi store* tak terduga (storeBaru/x) DITOLAK", async () => { for (const db of Object.values(actors)) { await assertFails(getDoc(doc(db, "storeBaru/x"))); await assertFails(setDoc(doc(db, "storeBaru/x"), { a: 1 })); } });

  // storeProducts (hadiah poin lama): baca oleh akun terverifikasi, tidak ada tulis
  await t("storeProducts: member terverifikasi MEMBACA; anonim & admin-tanpa-verifikasi ditolak", async () => {
    await assertSucceeds(getDoc(doc(actors["member pemilik (m1)"], "storeProducts/rw1"))); await assertSucceeds(getDocs(collection(actors["member pemilik (m1)"], "storeProducts")));
    await assertFails(getDoc(doc(actors["anonim"], "storeProducts/rw1"))); await assertFails(getDoc(doc(actors["admin TANPA verifikasi email"], "storeProducts/rw1")));
  });
  await t("storeProducts: TIDAK ada yang bisa menulis (bahkan admin/founder)", async () => { for (const db of Object.values(actors)) { await assertFails(setDoc(doc(db, "storeProducts/rw1"), { stock: 9999 })); await assertFails(updateDoc(doc(db, "storeProducts/rw1"), { stock: 9999 })); await assertFails(deleteDoc(doc(db, "storeProducts/rw1"))); } });
  // adminAudit
  await t("adminAudit: admin & founder MEMBACA; member/moderator/anonim/admin-tanpa-verifikasi ditolak; tak ada yang menulis", async () => {
    await assertSucceeds(getDoc(doc(actors["admin"], "adminAudit/a1"))); await assertSucceeds(getDoc(doc(actors["founder"], "adminAudit/a1")));
    for (const k of ["anonim", "member pemilik (m1)", "moderator", "admin TANPA verifikasi email"]) await assertFails(getDoc(doc(actors[k], "adminAudit/a1")));
    for (const db of Object.values(actors)) { await assertFails(setDoc(doc(db, "adminAudit/a2"), { x: 1 })); await assertFails(deleteDoc(doc(db, "adminAudit/a1"))); }
  });
  // Poin & Rewards lama tidak terganggu (tulis klien tetap tertutup)
  await t("pointWallets / pointLedger / redemptions: member tidak bisa menulis (saldo/ledger/penukaran hanya lewat Function)", async () => {
    const m1 = actors["member pemilik (m1)"];
    await assertFails(setDoc(doc(m1, "pointWallets/m1"), { balance: 999999 })); await assertFails(setDoc(doc(m1, "pointLedger/x1"), { uid: "m1", delta: 999999 })); await assertFails(setDoc(doc(m1, "redemptions/x1"), { uid: "m1", pid: "rw1" }));
  });

  await env.cleanup();
  console.log((fail ? "GAGAL" : "LULUS") + `  ${pass} lulus, ${fail} gagal   (EMULATOR)`);
  if (fail) { console.log(bad.join("\n")); process.exit(1); }
})().catch(e => { console.error("Emulator tidak dapat dijalankan:", e.message); process.exit(2); });
