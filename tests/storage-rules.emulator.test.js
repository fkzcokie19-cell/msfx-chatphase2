// Uji usulan Storage Rules v46 di FIREBASE EMULATOR (Storage + Firestore untuk aturan lintas-layanan). >>> BELUM DIJALANKAN di lingkungan pengembangan ini <<<
// (paket npm & unduhan emulator tidak dapat diakses dari sana; tes statis tests/storage-rules.test.js SUDAH dijalankan tetapi itu bukan emulator).
// Jalankan sendiri SEBELUM menerapkan Rules ke produksi (di komputer yang punya internet + Java):
//   npm i -D @firebase/rules-unit-testing firebase firebase-tools
//   npx firebase emulators:exec --only firestore,storage --project msfx-rules-test "node tests/storage-rules.emulator.test.js"
// Menguji BLOK dari storage-rules-v46-USULAN.txt yang dibungkus `service firebase.storage { match /b/{bucket}/o { ... } }` + firestore.rules (untuk profiles/{uid}.role).
// Tidak menyentuh proyek produksi (emulator lokal, project id uji, data hanya di memori emulator).
"use strict";
const fs = require("fs"), path = require("path");
const { initializeTestEnvironment, assertSucceeds, assertFails } = require("@firebase/rules-unit-testing");
const { ref, uploadBytes, getBytes, getDownloadURL, deleteObject, listAll, updateMetadata } = require("firebase/storage");
const { doc, setDoc } = require("firebase/firestore");

const TXT = fs.readFileSync(path.join(__dirname, "..", "storage-rules-v46-USULAN.txt"), "utf8");
const a = TXT.indexOf("// ===== MSFX STORE (v46) — mulai blok"), b = TXT.indexOf("// ===== MSFX STORE (v46) — akhir blok");
if (a < 0 || b < a) throw new Error("blok Rules tidak ditemukan");
const STORAGE_RULES = "rules_version = '2';\nservice firebase.storage {\n  match /b/{bucket}/o {\n" + TXT.slice(a, b) + "\n  }\n}\n";

let pass = 0, fail = 0; const bad = [];
const t = async (name, fn) => { try { await fn(); pass++; } catch (e) { fail++; bad.push(name + " :: " + String(e.message).split("\n")[0]); console.log("  GAGAL  " + name + "\n         " + String(e.message).split("\n")[0]); } };
const JPG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0, 0xff, 0xd9]);

(async () => {
  const env = await initializeTestEnvironment({
    projectId: "msfx-rules-test",
    firestore: { rules: fs.readFileSync(path.join(__dirname, "..", "firestore.rules"), "utf8"), host: "127.0.0.1", port: 8080 },
    storage: { rules: STORAGE_RULES, host: "127.0.0.1", port: 9199 },
  });
  await env.withSecurityRulesDisabled(async ctx => {
    const db = ctx.firestore();
    await setDoc(doc(db, "profiles/admin1"), { role: "ADMIN", status: "active", name: "Admin" });
    await setDoc(doc(db, "profiles/founder1"), { role: "FOUNDER", status: "active", name: "Founder" });
    await setDoc(doc(db, "profiles/mod1"), { role: "MODERATOR", status: "active", name: "Mod" });
    await setDoc(doc(db, "profiles/m1"), { role: "MEMBER", status: "active", name: "Member Satu" });
    await uploadBytes(ref(ctx.storage(), "storeImages/Pseed1234/seedimage01.jpg"), JPG, { contentType: "image/jpeg" });
  });
  const st = (uid, claims) => (uid ? env.authenticatedContext(uid, Object.assign({ email_verified: true }, claims || {})) : env.unauthenticatedContext()).storage();
  const anon = st(null), m1 = st("m1"), adm = st("admin1"), fnd = st("founder1"), mod = st("mod1"), unv = st("admin1", { email_verified: false }), ghost = st("ghost");
  const P = n => "storeImages/Pnew12345/" + n, J = { contentType: "image/jpeg" };

  await t("admin & founder boleh mengunggah JPEG ≤2 MB ke storeImages/<folder>/<acak>.jpg", async () => { await assertSucceeds(uploadBytes(ref(adm, P("adminup0001.jpg")), JPG, J)); await assertSucceeds(uploadBytes(ref(fnd, P("founderup01.jpg")), JPG, J)); });
  await t("member, moderator, anonim, email belum terverifikasi, profil tidak ada: unggah ditolak", async () => { for (const [n, s] of [["m1", m1], ["mod", mod], ["anon", anon], ["unv", unv], ["ghost", ghost]]) await assertFails(uploadBytes(ref(s, P("tolak-" + n + "-1.jpg")), JPG, J)); });
  await t("menimpa berkas yang sudah ada (update) ditolak, juga oleh admin", async () => { await assertFails(uploadBytes(ref(adm, "storeImages/Pseed1234/seedimage01.jpg"), JPG, J)); await assertFails(updateMetadata(ref(adm, "storeImages/Pseed1234/seedimage01.jpg"), { cacheControl: "x" })); });
  await t("contentType selain image/jpeg, ekstensi selain .jpg, nama pendek, folder pendek, path bersarang: ditolak", async () => {
    await assertFails(uploadBytes(ref(adm, P("contohpng01.jpg")), JPG, { contentType: "image/png" })); await assertFails(uploadBytes(ref(adm, P("contohhtml1.html")), JPG, { contentType: "text/html" })); await assertFails(uploadBytes(ref(adm, P("contohpng02.png")), JPG, J));
    await assertFails(uploadBytes(ref(adm, P("pendek.jpg")), JPG, J)); await assertFails(uploadBytes(ref(adm, "storeImages/abc/panjangnama01.jpg"), JPG, J)); await assertFails(uploadBytes(ref(adm, "storeImages/Pnew12345/sub/panjangnama02.jpg"), JPG, J));
  });
  await t("ukuran >2 MB ditolak; berkas 0 byte ditolak", async () => { await assertFails(uploadBytes(ref(adm, P("besar-sekali1.jpg")), new Uint8Array(2 * 1024 * 1024 + 1), J)); await assertFails(uploadBytes(ref(adm, P("kosong-nol-01.jpg")), new Uint8Array(0), J)); });
  await t("path di luar storeImages (mis. produk-digital/…, wallpapers/…) ditolak untuk admin", async () => { await assertFails(uploadBytes(ref(adm, "produk-digital/ea-contoh01.jpg"), JPG, J)); await assertFails(uploadBytes(ref(adm, "lain/folder/panjangnama01.jpg"), JPG, J)); });
  await t("membaca: member & admin login terverifikasi boleh (getBytes/getDownloadURL); anonim & email belum terverifikasi ditolak", async () => {
    await assertSucceeds(getBytes(ref(m1, "storeImages/Pseed1234/seedimage01.jpg"))); await assertSucceeds(getDownloadURL(ref(m1, "storeImages/Pseed1234/seedimage01.jpg"))); await assertSucceeds(getBytes(ref(adm, "storeImages/Pseed1234/seedimage01.jpg")));
    await assertFails(getBytes(ref(anon, "storeImages/Pseed1234/seedimage01.jpg"))); await assertFails(getDownloadURL(ref(anon, "storeImages/Pseed1234/seedimage01.jpg"))); await assertFails(getBytes(ref(unv, "storeImages/Pseed1234/seedimage01.jpg")));
  });
  await t("list folder ditolak untuk semua termasuk admin", async () => { await assertFails(listAll(ref(adm, "storeImages/Pseed1234"))); await assertFails(listAll(ref(m1, "storeImages"))); });
  await t("hapus: hanya admin/founder", async () => { await assertFails(deleteObject(ref(m1, P("adminup0001.jpg")))); await assertFails(deleteObject(ref(anon, P("adminup0001.jpg")))); await assertSucceeds(deleteObject(ref(adm, P("adminup0001.jpg")))); await assertSucceeds(deleteObject(ref(fnd, P("founderup01.jpg")))); });
  await t("admin yang diturunkan perannya (profil diubah jadi MEMBER) kehilangan hak unggah/hapus segera", async () => {
    await env.withSecurityRulesDisabled(async ctx => { await setDoc(doc(ctx.firestore(), "profiles/admin1"), { role: "MEMBER", status: "active", name: "Admin" }); });
    await assertFails(uploadBytes(ref(adm, P("setelahturun01.jpg")), JPG, J)); await assertFails(deleteObject(ref(adm, "storeImages/Pseed1234/seedimage01.jpg")));
  });

  await env.cleanup();
  console.log((fail ? "GAGAL" : "LULUS") + `  ${pass} lulus, ${fail} gagal   (emulator)`);
  if (fail) { console.log(bad.join("\n")); process.exit(1); }
})().catch(e => { console.error(e); process.exit(2); });
