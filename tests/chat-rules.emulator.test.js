// Uji Security Rules chat v48 (mention UID + sematkan hanya Founder/Admin) di FIREBASE EMULATOR (Firestore).
// >>> BELUM DIJALANKAN di lingkungan pengembangan ini (emulator Firestore & paket npm tidak dapat diunduh di sana: unduhan ditolak 403). <<<
// Status pada laporan: NOT TESTED. Jangan dikutip sebagai lulus sampai Anda menjalankannya sendiri dan semua uji LULUS.
// Jalankan di komputer Anda / CI yang punya akses npm + Java (staging/emulator lokal; TIDAK menyentuh proyek produksi):
//   npm i -D @firebase/rules-unit-testing firebase firebase-tools
//   npx firebase emulators:exec --only firestore --project msfx-rules-test "node tests/chat-rules.emulator.test.js"
// Dua set Rules diuji berdampingan dan hasilnya DIBANDINGKAN dengan ekspektasi masing-masing:
//   "v44"  = firestore.rules (yang berjalan sekarang di produksi)       → mention UID DITOLAK (field baru), MODERATOR BISA menyematkan.
//   "v48"  = firestore-rules-v48-USULAN.txt (menunggu persetujuan Founder) → mention UID dengan syarat, sematan hanya Founder/Admin.
// Data uji sepenuhnya rekaan. UID dibuat 23 karakter alfanumerik agar memenuhi pola UID Firebase Auth.
"use strict";
const fs = require("fs"), path = require("path");
const { initializeTestEnvironment, assertSucceeds, assertFails } = require("@firebase/rules-unit-testing");
const { doc, getDoc, setDoc, addDoc, updateDoc, collection, serverTimestamp } = require("firebase/firestore");

let pass = 0, fail = 0; const bad = [];
const SETS = [["v44 (produksi)", "firestore.rules"], ["v48 (usulan)", "firestore-rules-v48-USULAN.txt"]];
const U = { fnd: "uFnd0000000000000000001", adm: "uAdm0000000000000000002", mod: "uMod0000000000000000003", a: "uMemA000000000000000004", b: "uMemB000000000000000005", c: "uMemC000000000000000006",
  d: "uMemD000000000000000007", e: "uMemE000000000000000008", f: "uMemF000000000000000009", g: "uMemG000000000000000010", off: "uOff0000000000000000011" };
const PROFILES = { [U.fnd]: ["Founder Uji", "FOUNDER"], [U.adm]: ["Admin Uji", "ADMIN"], [U.mod]: ["Mod Uji", "MODERATOR"], [U.a]: ["Member A", "MEMBER"], [U.b]: ["Member B", "MEMBER"], [U.c]: ["Member C", "MEMBER"],
  [U.d]: ["Member D", "MEMBER"], [U.e]: ["Member E", "MEMBER"], [U.f]: ["Member F", "MEMBER"], [U.g]: ["Member G", "MEMBER"], [U.off]: ["Member Off", "MEMBER"] };

(async () => {
  for (const [label, file] of SETS) {
    const isNew = file.includes("v48");
    const env = await initializeTestEnvironment({ projectId: "msfx-rules-test", firestore: { rules: fs.readFileSync(path.join(__dirname, "..", file), "utf8"), host: "127.0.0.1", port: 8080 } });
    await env.clearFirestore();
    await env.withSecurityRulesDisabled(async ctx => {
      const db = ctx.firestore();
      for (const [uid, [name, role]] of Object.entries(PROFILES)) await setDoc(doc(db, "profiles", uid), { name, role, status: uid === U.off ? "suspended" : "active", joinedAt: new Date(), lastSeen: new Date() });
      await setDoc(doc(db, "rooms/general/messages/pin1"), { uid: U.a, name: "Member A", body: "pesan untuk disematkan", likes: [], likeCount: 0, createdAt: new Date() });
      await setDoc(doc(db, "rooms/general/messages/pin2"), { uid: U.a, name: "Member A", body: "pesan sudah disematkan", likes: [], likeCount: 0, createdAt: new Date(), pinned: true });
    });
    const as = (uid, claims) => env.authenticatedContext(uid, Object.assign({ email_verified: true }, claims || {})).firestore();
    const t = async (name, fn) => { try { await fn(); pass++; } catch (e) { fail++; bad.push(`[${label}] ${name} :: ${String(e.message).split("\n")[0]}`); console.log(`  GAGAL  [${label}] ${name}\n         ${String(e.message).split("\n")[0]}`); } };
    const M = (uid, name, extra) => Object.assign({ uid, name, body: "Halo semua", likes: [], likeCount: 0, createdAt: serverTimestamp() }, extra || {});
    const post = (db, room, data) => addDoc(collection(db, "rooms", room, "messages"), data);
    const okIf = (c, p) => c ? assertSucceeds(p) : assertFails(p);
    const mn = (...us) => ({ mentions: us, mnames: us.map(u => PROFILES[u][0]) });
    const A = as(U.a);
    // dokumen sematan dipulihkan sebelum SETIAP uji sematan (penulisan tanpa perubahan oleh pemilik bisa lolos aturan edit dan menyesatkan hasil)
    const resetPins = () => env.withSecurityRulesDisabled(async ctx => { const db = ctx.firestore();
      await setDoc(doc(db, "rooms/general/messages/pin1"), { uid: U.a, name: "Member A", body: "pesan untuk disematkan", likes: [], likeCount: 0, createdAt: new Date() });
      await setDoc(doc(db, "rooms/general/messages/pin2"), { uid: U.a, name: "Member A", body: "pesan sudah disematkan", likes: [], likeCount: 0, createdAt: new Date(), pinned: true }); });
    const tp = (name, fn) => t(name, async () => { await resetPins(); await fn(); });

    // ----- kirim pesan biasa & lama tetap berjalan (kedua set) -----
    await t("pesan biasa tanpa mention: member boleh kirim", () => assertSucceeds(post(A, "general", M(U.a, "Member A"))));
    await t("pesan balasan + foto/voice lama tidak terpengaruh (field lama)", () => assertSucceeds(post(A, "general", M(U.a, "Member A", { replyTo: "pin1", replyName: "Member A" }))));
    await t("field tak dikenal ditolak (hasOnly)", () => assertFails(post(A, "general", M(U.a, "Member A", { foo: 1 }))));
    await t("room khusus staf: member tetap ditolak", () => assertFails(post(A, "announcement", M(U.a, "Member A"))));
    await t("anonim ditolak", () => assertFails(post(env.unauthenticatedContext().firestore(), "general", M(U.a, "Member A"))));

    // ----- mention UID -----
    await t(`mention 1 UID aktif dengan nama profil: ${isNew ? "DIIZINKAN" : "ditolak (field baru belum dikenal)"}`, () => okIf(isNew, post(A, "general", M(U.a, "Member A", mn(U.b)))));
    await t(`mention 5 UID aktif: ${isNew ? "DIIZINKAN" : "ditolak"}`, () => okIf(isNew, post(A, "general", M(U.a, "Member A", mn(U.b, U.c, U.d, U.e, U.f)))));
    await t("mention 6 UID ditolak", () => assertFails(post(A, "general", M(U.a, "Member A", mn(U.b, U.c, U.d, U.e, U.f, U.g)))));
    await t("mention akun TIDAK AKTIF (suspended) ditolak", () => assertFails(post(A, "general", M(U.a, "Member A", mn(U.off)))));
    await t("mention UID tanpa profil ditolak", () => assertFails(post(A, "general", M(U.a, "Member A", { mentions: ["uHantu000000000000000099"], mnames: ["Hantu"] }))));
    await t("mention dengan nama tidak sama dengan nama profil ditolak", () => assertFails(post(A, "general", M(U.a, "Member A", { mentions: [U.b], mnames: ["Nama Palsu"] }))));
    await t("mention diri sendiri ditolak", () => assertFails(post(A, "general", M(U.a, "Member A", mn(U.a)))));
    await t("mention duplikat ditolak", () => assertFails(post(A, "general", M(U.a, "Member A", { mentions: [U.b, U.b], mnames: ["Member B", "Member B"] }))));
    await t("mentions tanpa mnames ditolak", () => assertFails(post(A, "general", M(U.a, "Member A", { mentions: [U.b] }))));
    await t("mnames tanpa mentions ditolak", () => assertFails(post(A, "general", M(U.a, "Member A", { mnames: ["Member B"] }))));
    await t("mentions bukan list ditolak", () => assertFails(post(A, "general", M(U.a, "Member A", { mentions: U.b, mnames: "Member B" }))));
    await t("mentions kosong ditolak", () => assertFails(post(A, "general", M(U.a, "Member A", { mentions: [], mnames: [] }))));
    await t("UID berformat salah ditolak", () => assertFails(post(A, "general", M(U.a, "Member A", { mentions: ["../profiles/x"], mnames: ["x"] }))));
    await t("panjang mnames != panjang mentions ditolak", () => assertFails(post(A, "general", M(U.a, "Member A", { mentions: [U.b, U.c], mnames: ["Member B"] }))));
    await t("mnames lebih dari 30 karakter ditolak", () => assertFails(post(A, "general", M(U.a, "Member A", { mentions: [U.b], mnames: ["x".repeat(31)] }))));
    await t("member tidak bisa menulis atas nama orang lain walau mention valid", () => assertFails(post(A, "general", M(U.b, "Member B", mn(U.c)))));
    await t("room khusus staf + mention oleh member tetap ditolak", () => assertFails(post(A, "announcement", M(U.a, "Member A", mn(U.b)))));
    await t("moderator di room khusus staf + mention " + (isNew ? "DIIZINKAN" : "ditolak"), () => okIf(isNew, post(as(U.mod), "announcement", M(U.mod, "Mod Uji", mn(U.b)))));

    // ----- sematkan -----
    const pin = (db, id, v) => updateDoc(doc(db, "rooms/general/messages", id), { pinned: v });
    await tp("FOUNDER boleh menyematkan", () => assertSucceeds(pin(as(U.fnd), "pin1", true)));
    await tp("ADMIN boleh menyematkan", () => assertSucceeds(pin(as(U.adm), "pin1", true)));
    await tp("ADMIN boleh melepas sematan", () => assertSucceeds(pin(as(U.adm), "pin2", false)));
    await tp(`MODERATOR menyematkan: ${isNew ? "DITOLAK (v48)" : "diizinkan (perilaku v44 saat ini)"}`, () => okIf(!isNew, pin(as(U.mod), "pin1", true)));
    await tp(`MODERATOR melepas sematan: ${isNew ? "DITOLAK (v48)" : "diizinkan (v44)"}`, () => okIf(!isNew, pin(as(U.mod), "pin2", false)));
    await tp("MEMBER pemilik pesan TIDAK boleh menyematkan pesannya sendiri", () => assertFails(pin(A, "pin1", true)));
    await tp("MEMBER lain TIDAK boleh menyematkan / melepas", async () => { await assertFails(pin(as(U.b), "pin1", true)); await assertFails(pin(as(U.b), "pin2", false)); });
    await tp("anonim & admin tanpa verifikasi email ditolak", async () => { await assertFails(pin(env.unauthenticatedContext().firestore(), "pin1", true)); await assertFails(pin(as(U.adm, { email_verified: false }), "pin1", true)); });
    await tp(`nilai pinned bukan boolean oleh ADMIN: ${isNew ? "DITOLAK" : "diizinkan (v44 tidak memeriksa tipe)"}`, () => okIf(!isNew, updateDoc(doc(as(U.adm), "rooms/general/messages/pin1"), { pinned: "ya" })));
    await tp("ADMIN tidak bisa mengubah isi pesan orang lain bersamaan dengan sematan", () => assertFails(updateDoc(doc(as(U.adm), "rooms/general/messages/pin1"), { pinned: true, body: "diubah admin" })));
    await tp("pemilik tetap boleh mengedit isi pesannya (tidak berubah)", () => assertSucceeds(updateDoc(doc(A, "rooms/general/messages/pin1"), { body: "diedit", editedAt: serverTimestamp() })));
    await tp("pemilik tidak bisa menyisipkan pinned lewat edit", () => assertFails(updateDoc(doc(A, "rooms/general/messages/pin1"), { body: "x", pinned: true, editedAt: serverTimestamp() })));
    await tp("member lain tetap boleh menyukai pesan (tidak berubah)", () => assertSucceeds(updateDoc(doc(as(U.b), "rooms/general/messages/pin1"), { likes: [U.b], likeCount: 1 })));
    await tp("semua member terverifikasi tetap bisa membaca pesan (tidak berubah)", () => assertSucceeds(getDoc(doc(as(U.b), "rooms/general/messages/pin1"))));
    await tp("anonim tidak bisa membaca pesan room", () => assertFails(getDoc(doc(env.unauthenticatedContext().firestore(), "rooms/general/messages/pin1"))));
    await env.cleanup();
  }
  console.log(`\nHASIL: ${pass} lulus, ${fail} gagal`); if (fail) { bad.forEach(b => console.log("GAGAL: " + b)); process.exit(1); }
})().catch(e => { console.error(e); process.exit(1); });
