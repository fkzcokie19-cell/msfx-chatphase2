// Uji Security Rules v43 di FIREBASE EMULATOR (Firestore). >>> BELUM DIJALANKAN di lingkungan pengembangan ini (emulator & paket npm tidak dapat diunduh di sana). <<<
// Jalankan sendiri sebelum menerapkan Rules ke produksi:
//   npm i -D @firebase/rules-unit-testing firebase-tools
//   npx firebase emulators:exec --only firestore --project msfx-rules-test "node tests/gc-rules.emulator.test.js"
// Berkas Rules yang diuji: ../firestore.rules (usulan v43). Tidak menyentuh proyek produksi (emulator lokal, project id uji).
"use strict";
const fs = require("fs"), path = require("path"), assert = require("assert");
const { initializeTestEnvironment, assertSucceeds, assertFails } = require("@firebase/rules-unit-testing");
const { doc, getDoc, setDoc, updateDoc, deleteDoc, getDocs, collection, serverTimestamp } = require("firebase/firestore");

let pass = 0, fail = 0; const bad = [];
const t = async (name, fn) => { try { await fn(); pass++; } catch (e) { fail++; bad.push(name + " :: " + String(e.message).split("\n")[0]); console.log("  GAGAL  " + name + "\n         " + String(e.message).split("\n")[0]); } };

(async () => {
  const env = await initializeTestEnvironment({ projectId: "msfx-rules-test", firestore: { rules: fs.readFileSync(path.join(__dirname, "..", "firestore.rules"), "utf8"), host: "127.0.0.1", port: 8080 } });
  await env.withSecurityRulesDisabled(async ctx => {
    const db = ctx.firestore();
    await setDoc(doc(db, "profiles/admin1"), { role: "ADMIN", status: "active", name: "Admin" });
    await setDoc(doc(db, "profiles/founder1"), { role: "FOUNDER", status: "active", name: "Founder" });
    await setDoc(doc(db, "profiles/mod1"), { role: "MODERATOR", status: "active", name: "Mod" });
    await setDoc(doc(db, "profiles/m1"), { role: "MEMBER", status: "active", name: "Member Satu" });
    await setDoc(doc(db, "profiles/m2"), { role: "MEMBER", status: "active", name: "Member Dua" });
    await setDoc(doc(db, "gcProgress/m1"), { uid: "m1", xp: 100, lvl: 1 });
    await setDoc(doc(db, "gcProgress/m2"), { uid: "m2", xp: 50, lvl: 1 });
    await setDoc(doc(db, "gcResults/Gabc"), { uid: "m1", game: "gold", score: 500 });
    await setDoc(doc(db, "gcXpLedger/XGabc"), { uid: "m1", delta: 25 });
    await setDoc(doc(db, "gcSessions/Gabc"), { uid: "m1", st: "verified" });
    await setDoc(doc(db, "gcBoards/xp"), { all: { e: [{ u: "m1", n: "Member Satu", s: 100 }] } });
    await setDoc(doc(db, "gcRate/m1_20261015"), { uid: "m1", sd: 3 });
  });
  const ctxOf = (uid, claims) => env.authenticatedContext(uid, Object.assign({ email_verified: true }, claims || {})).firestore();
  const anon = env.unauthenticatedContext().firestore(), m1 = ctxOf("m1"), m2 = ctxOf("m2"), adm = ctxOf("admin1"), fnd = ctxOf("founder1"), mod = ctxOf("mod1"), unv = ctxOf("admin1", { email_verified: false });
  const COLS = [["gcSessions", "Gabc"], ["gcResults", "Gabc"], ["gcProgress", "m1"], ["gcXpLedger", "XGabc"], ["gcBoards", "xp"], ["gcRate", "m1_20261015"]];

  for (const [col, id] of COLS) {
    await t(`anonim tidak bisa baca/tulis ${col}`, async () => { await assertFails(getDoc(doc(anon, col, id))); await assertFails(setDoc(doc(anon, col, id), { x: 1 })); });
    await t(`member (pemilik) tidak bisa baca langsung ${col}`, async () => { await assertFails(getDoc(doc(m1, col, id))); });
    await t(`member TIDAK bisa membuat/mengubah/menghapus ${col}`, async () => { await assertFails(setDoc(doc(m1, col, id), { uid: "m1", xp: 999999, score: 999999 })); await assertFails(setDoc(doc(m1, col, "baru-" + Date.now()), { uid: "m1", xp: 999999 })); await assertFails(deleteDoc(doc(m1, col, id))); });
    await t(`admin/founder TIDAK bisa menulis ${col}`, async () => { await assertFails(setDoc(doc(adm, col, id), { x: 1 })); await assertFails(updateDoc(doc(fnd, col, id), { x: 1 })); await assertFails(deleteDoc(doc(adm, col, id))); });
    await t(`moderator & admin belum terverifikasi tidak bisa baca ${col}`, async () => { await assertFails(getDoc(doc(mod, col, id))); await assertFails(getDoc(doc(unv, col, id))); });
    if (col !== "gcRate") await t(`admin & founder boleh MEMBACA ${col}`, async () => { await assertSucceeds(getDoc(doc(adm, col, id))); await assertSucceeds(getDoc(doc(fnd, col, id))); });
    else await t("admin pun tidak bisa membaca gcRate", async () => { await assertFails(getDoc(doc(adm, col, id))); });
  }
  await t("member lain tidak bisa membaca progres member lain (lintas-UID) / mengubah XP-nya", async () => { await assertFails(getDoc(doc(m2, "gcProgress", "m1"))); await assertFails(updateDoc(doc(m2, "gcProgress", "m1"), { xp: 1 })); await assertFails(updateDoc(doc(m1, "gcProgress", "m1"), { xp: 99999 })); });
  await t("list koleksi gc* ditolak untuk member", async () => { for (const [col] of COLS) await assertFails(getDocs(collection(m1, col))); });
  await t("klaim ganda dari klien: membuat ledger/hasil duplikat ditolak", async () => { await assertFails(setDoc(doc(m1, "gcXpLedger", "XGdup"), { uid: "m1", delta: 9999 })); await assertFails(setDoc(doc(m1, "gcResults", "Gdup"), { uid: "m1", score: 99999 })); });

  // ---- regresi fitur lama (aturan lama tidak boleh berubah perilakunya) ----
  await t("REGRESI: member aktif tetap bisa membaca profiles dan mengirim pesan di room general", async () => {
    await assertSucceeds(getDoc(doc(m1, "profiles", "m2")));
    await assertSucceeds(setDoc(doc(m1, "rooms/general/messages/regresi1"), { uid: "m1", name: "Member Satu", body: "halo", createdAt: serverTimestamp(), likes: [], likeCount: 0 }));
    await assertSucceeds(getDoc(doc(m1, "rooms/general/messages/regresi1")));
  });
  await t("REGRESI: pesan room dengan uid orang lain tetap ditolak; anonim tetap tidak bisa membaca room", async () => {
    await assertFails(setDoc(doc(m1, "rooms/general/messages/regresi2"), { uid: "m2", name: "Member Satu", body: "palsu", createdAt: serverTimestamp(), likes: [], likeCount: 0 }));
    await assertFails(getDoc(doc(anon, "rooms/general/messages/regresi1")));
  });
  await t("REGRESI: MSFX Points tetap tidak bisa ditulis klien (pointWallets/pointLedger)", async () => { await assertFails(setDoc(doc(m1, "pointWallets", "m1"), { balance: 99999 })); await assertFails(setDoc(doc(m1, "pointLedger", "x1"), { uid: "m1", delta: 100 })); });

  await env.cleanup();
  console.log((fail ? "GAGAL" : "LULUS") + `  ${pass} lulus, ${fail} gagal   (emulator)`);
  if (fail) { console.log(bad.join("\n")); process.exit(1);} 
})().catch(e => { console.error(e); process.exit(2); });
