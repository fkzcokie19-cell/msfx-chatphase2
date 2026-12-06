// Tes sisi SERVER notifikasi mention: handler ASLI netlify/functions/_impl/push.js (kind "mention" dan perubahan kind "room") dengan fetch TIRUAN
// untuk Google OAuth, Identity Toolkit, Firestore REST, dan FCM. BUKAN FCM/Firestore sungguhan dan BUKAN uji pengiriman ke perangkat.
// Membuktikan logika: siapa yang boleh memicu, siapa yang menerima (hanya UID yang dibaca SERVER dari pesan, aktif, preferensi mention, bukan pengirim), tanpa duplikat, isi dari database (bukan dari klien), tanpa kebocoran kredensial.
// Jalankan: node tests/mention-push.test.js
"use strict";
const assert = require("assert"), crypto = require("crypto"), path = require("path");
const { privateKey } = crypto.generateKeyPairSync("rsa", { modulusLength: 2048, privateKeyEncoding: { type: "pkcs8", format: "pem" }, publicKeyEncoding: { type: "spki", format: "pem" } });
process.env.FIREBASE_SERVICE_ACCOUNT = JSON.stringify({ client_email: "fake-sa@msfx-test.iam.example", private_key: privateKey });
const FS = "https://firestore.googleapis.com/v1/projects/msfx-community/databases/(default)/documents";
let pass = 0, fail = 0; const T = async (n, f) => { try { await f(); pass++; console.log("  ✔", n); } catch (e) { fail++; console.log("  ✘", n, "\n     ", e.message); } };

// ---------- dunia uji (FIXTURE) ----------
const U = { me: "uMe0000000000000000001", rin: "uRin000000000000000006", adm: "uAdm000000000000000002", off: "uOff000000000000000008", mod: "uMod000000000000000004", ghost: "uGhost00000000000000009", rn2: "uRn2000000000000000007" };
const F = v => v === null || v === undefined ? { nullValue: null } : typeof v === "string" ? { stringValue: v } : typeof v === "boolean" ? { booleanValue: v } : typeof v === "number" ? (Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v })
  : Array.isArray(v) ? { arrayValue: { values: v.map(F) } } : v.__ts ? { timestampValue: new Date(v.__ts).toISOString() } : { mapValue: { fields: Object.fromEntries(Object.entries(v).map(([k, x]) => [k, F(x)])) } };
const doc = (name, o) => ({ name: `${FS}/${name}`, fields: Object.fromEntries(Object.entries(o).map(([k, v]) => [k, F(v)])) });
let W;
function reset() {
  W = { profiles: {}, messages: {}, tokens: [], logs: new Set(), fcm: [], deleted: [], lookup: {}, urls: [], badTok: new Set(), oauth: 0 };
  W.profiles[U.me] = { name: "Uji Member", role: "MEMBER", status: "active" }; W.profiles[U.rin] = { name: "Rina Trader", role: "MEMBER", status: "active" }; W.profiles[U.adm] = { name: "Aldo Founder", role: "FOUNDER", status: "active" };
  W.profiles[U.off] = { name: "Doni Nonaktif", role: "MEMBER", status: "suspended" }; W.profiles[U.mod] = { name: "Budi Moderator", role: "MODERATOR", status: "active" }; W.profiles[U.rn2] = { name: "Rina Trader", role: "MEMBER", status: "active" };
  W.tokens = [["tk-me", U.me, {}], ["tk-rin", U.rin, {}], ["tk-adm", U.adm, { mention: 0 }], ["tk-off", U.off, {}], ["tk-mod", U.mod, {}], ["tk-rn2", U.rn2, { push: 0 }], ["tk-rin2", U.rin, {}]].map(([id, uid, prefs]) => ({ id, uid, prefs }));
  ["me", "rin", "adm", "mod", "off"].forEach(k => { W.lookup["IDT-" + k] = { uid: U[k], ev: true }; }); W.lookup["IDT-unverified"] = { uid: U.me, ev: false };
}
const tokOf = who => { const tok = "IDT-" + who, uid = (W.lookup[tok] || {}).uid || U.me; return `h.${Buffer.from(JSON.stringify({ user_id: uid, w: who })).toString("base64url")}.s`; };
const R = (s, b) => ({ ok: s >= 200 && s < 300, status: s, json: async () => (typeof b === "string" ? JSON.parse(b) : b), text: async () => (typeof b === "string" ? b : JSON.stringify(b)) });
const idtMap = {};   // token JWT-palsu -> pengguna
global.fetch = async (url, o = {}) => {
  url = String(url); W.urls.push((o.method || "GET") + " " + url.replace(FS, "").slice(0, 90));
  if (url === "https://oauth2.googleapis.com/token") { W.oauth++; return R(200, { access_token: "AT-FAKE-TOKEN", expires_in: 3600 }); }
  if (url.includes("identitytoolkit.googleapis.com")) { const t = JSON.parse(o.body).idToken, u = idtMap[t]; return u ? R(200, { users: [{ localId: u.uid, emailVerified: u.ev }] }) : R(400, { error: "bad" }); }
  if (url.startsWith("https://fcm.googleapis.com/")) { const m = JSON.parse(o.body).message; if (W.badTok.has(m.token)) return R(404, "UNREGISTERED"); W.fcm.push({ token: m.token, data: m.data, ttl: m.webpush.headers.TTL, auth: o.headers.Authorization }); return R(200, {}); }
  if (!url.startsWith(FS)) throw new Error("fetch tak terduga: " + url);
  const p = url.slice(FS.length), m = (o.method || "GET").toUpperCase();
  let x;
  if (m === "GET" && (x = /^\/profiles\/([A-Za-z0-9]+)$/.exec(p))) { const d = W.profiles[x[1]]; return d ? R(200, doc("profiles/" + x[1], d)) : R(404, "{}"); }
  if (m === "GET" && (x = /^\/rooms\/([a-z]+)\/messages\/([A-Za-z0-9]+)$/.exec(p))) { const d = W.messages[x[1] + "/" + x[2]]; return d ? R(200, doc(`rooms/${x[1]}/messages/${x[2]}`, d)) : R(404, "{}"); }
  if (m === "GET" && p.startsWith("/pushTokens?")) return R(200, { documents: W.tokens.map(t => doc("pushTokens/" + t.id, { uid: t.uid, prefs: t.prefs })) });
  if (m === "POST" && (x = /^\/alertLogs\?documentId=(.+)$/.exec(p))) { const k = decodeURIComponent(x[1]); if (W.logs.has(k)) return R(409, "{}"); W.logs.add(k); return R(200, {}); }
  if (m === "PATCH" && p.startsWith("/alertLogs/")) return R(200, {});
  if (m === "DELETE" && (x = /^\/pushTokens\/(.+)$/.exec(p))) { W.deleted.push(decodeURIComponent(x[1])); return R(200, {}); }
  throw new Error("Firestore route tak terduga: " + m + " " + p);
};
function load() { Object.keys(require.cache).filter(k => k.includes(path.join("netlify", "functions", "_impl", "push.js"))).forEach(k => delete require.cache[k]); return require("../netlify/functions/_impl/push").handler; }
let handler;
const call = async (body, who = "me", extraHeaders) => {
  const tok = tokOf(who); if (!idtMap[tok]) idtMap[tok] = W.lookup["IDT-" + who] || { uid: U.me, ev: true };
  const r = await handler({ httpMethod: "POST", headers: { authorization: "Bearer " + tok, ...(extraHeaders || {}) }, body: JSON.stringify(body) }); return { s: r.statusCode, b: r.body };
};
const msg = (room, mid, o) => { W.messages[room + "/" + mid] = Object.assign({ uid: U.me, name: "Uji Member", body: "tes", likes: [], likeCount: 0, createdAt: { __ts: Date.now() - 30000 } }, o); };
const MID = "Mid0000000001", sentTo = () => W.fcm.map(x => x.token).sort();
const fresh = () => { reset(); handler = load(); };

(async () => {
  console.log("KIND MENTION — PENERIMA & ISI");
  await T("hanya UID yang di-mention (aktif, pref mention aktif, bukan pengirim, bukan duplikat) menerima push", async () => {
    fresh(); msg("general", MID, { body: "Halo @Rina Trader @Aldo Founder @Doni Nonaktif cek ini", mentions: [U.rin, U.rin, U.adm, U.off, U.me, "bukan-uid!", U.ghost], mnames: ["Rina Trader", "Rina Trader", "Aldo Founder", "Doni Nonaktif", "Uji Member", "x", "Hantu"] });
    const r = await call({ kind: "mention", room: "general", mid: MID }); assert.equal(r.s, 200, r.b);
    // rin punya 2 perangkat (tk-rin, tk-rin2) → keduanya menerima; adm pref mention:0 → tidak; off ditangguhkan → tidak; me = pengirim → tidak; ghost tidak punya profil → tidak; mod tidak di-mention → tidak
    assert.deepEqual(sentTo(), ["tk-rin", "tk-rin2"]);
    const j = JSON.parse(r.b); assert.equal(j.devices, 2); assert.equal(j.sent, 2); assert.equal(j.failed, 0);
  });
  await T("isi notifikasi dibangun SERVER dari database: judul, cuplikan, tag, room, mid (tanpa data dari klien)", async () => {
    fresh(); msg("general", MID, { body: "Halo @Rina Trader cek", mentions: [U.rin], mnames: ["Rina Trader"] });
    await call({ kind: "mention", room: "general", mid: MID, text: "SPOOF", to: [U.adm], title: "SPOOF", mentions: [U.adm] });
    assert.deepEqual(sentTo(), ["tk-rin", "tk-rin2"], "penerima spoof dari badan permintaan harus diabaikan");
    const d = W.fcm[0].data; assert.equal(d.title, "👑 Uji Member menyebut Anda"); assert.equal(d.body, "Diskusi Eksklusif: Halo @Rina Trader cek"); assert.equal(d.tag, `mention:general:${MID}`); assert.equal(d.room, "general"); assert.equal(d.mid, MID);
    assert.ok(!JSON.stringify(d).includes("SPOOF")); assert.equal(W.fcm[0].ttl, "900"); assert.equal(W.fcm[0].auth, "Bearer AT-FAKE-TOKEN");
  });
  await T("nama pengirim di judul diambil dari PROFIL pengirim (bukan dari field name pesan yang bisa dipalsukan)", async () => {
    fresh(); msg("general", MID, { name: "Founder Palsu", body: "@Rina", mentions: [U.rin], mnames: ["Rina Trader"] }); await call({ kind: "mention", room: "general", mid: MID });
    assert.equal(W.fcm[0].data.title, "👑 Uji Member menyebut Anda");
  });
  await T("cuplikan dipotong 120 karakter + elipsis; voice note & foto punya label sendiri", async () => {
    fresh(); msg("general", MID, { body: "@Rina " + "x".repeat(300), mentions: [U.rin], mnames: ["Rina Trader"] }); await call({ kind: "mention", room: "general", mid: MID });
    const b = W.fcm[0].data.body; assert.ok(b.startsWith("Diskusi Eksklusif: @Rina xxx") && b.endsWith("…") && b.length === "Diskusi Eksklusif: ".length + 121, b.length);
    fresh(); msg("general", MID, { body: "", voice: "data:audio/mp4;base64,AAAA", mentions: [U.rin], mnames: ["Rina Trader"] }); await call({ kind: "mention", room: "general", mid: MID }); assert.equal(W.fcm[0].data.body, "Diskusi Eksklusif: 🎤 Voice note");
    fresh(); msg("general", MID, { body: "", img: "data:image/jpeg;base64,AAAA", mentions: [U.rin], mnames: ["Rina Trader"] }); await call({ kind: "mention", room: "general", mid: MID }); assert.equal(W.fcm[0].data.body, "Diskusi Eksklusif: 📷 Gambar");
  });
  await T("maksimal 5 UID diproses (profil ke-6 dst. tidak dibaca)", async () => {
    fresh(); const ids = ["uA00000000000000000001", "uA00000000000000000002", "uA00000000000000000003", "uA00000000000000000004", "uA00000000000000000005", U.rin, U.adm];
    ids.forEach(i => { W.profiles[i] = W.profiles[i] || { name: "n", role: "MEMBER", status: "active" }; W.tokens.push({ id: "t-" + i, uid: i, prefs: {} }); });
    msg("general", MID, { body: "banyak", mentions: ids, mnames: ids.map(() => "n") }); await call({ kind: "mention", room: "general", mid: MID });
    const profReads = W.urls.filter(u => /GET \/profiles\//.test(u) && !u.includes(U.me)).length; assert.equal(profReads, 5, "profil penerima dibaca: " + profReads);
    assert.ok(!sentTo().includes("t-" + U.rin) && !sentTo().includes("t-" + U.adm));
  });
  await T("pref push=0 (semua notifikasi mati) → tidak dikirimi walau di-mention", async () => {
    fresh(); msg("general", MID, { body: "@Rina", mentions: [U.rn2], mnames: ["Rina Trader"] }); const r = await call({ kind: "mention", room: "general", mid: MID }); assert.equal(JSON.parse(r.b).devices, 0); assert.deepEqual(sentTo(), []);
  });
  await T("pesan tanpa field mentions / hanya mention diri sendiri / hanya UID rusak → 200 skip, tanpa FCM", async () => {
    for (const mn of [undefined, [], [U.me], ["bukan-uid!", "<script>"]]) { fresh(); msg("general", MID, mn === undefined ? { body: "tanpa" } : { body: "x", mentions: mn, mnames: mn.map(() => "x") }); const r = await call({ kind: "mention", room: "general", mid: MID }); assert.equal(r.s, 200); assert.equal(r.b, "skip"); assert.equal(W.fcm.length, 0); }
  });
  await T("semua yang di-mention tidak aktif/tidak ada → 200 skip", async () => {
    fresh(); msg("general", MID, { body: "x", mentions: [U.off, U.ghost], mnames: ["a", "b"] }); const r = await call({ kind: "mention", room: "general", mid: MID }); assert.equal(r.b, "skip"); assert.equal(W.fcm.length, 0);
  });
  await T("token FCM kedaluwarsa (UNREGISTERED) dihapus dari database; perangkat lain tetap menerima", async () => {
    fresh(); W.badTok.add("tk-rin"); msg("general", MID, { body: "@Rina", mentions: [U.rin], mnames: ["Rina Trader"] }); const r = await call({ kind: "mention", room: "general", mid: MID }); const j = JSON.parse(r.b);
    assert.deepEqual(sentTo(), ["tk-rin2"]); assert.deepEqual(W.deleted, ["tk-rin"]); assert.equal(j.sent, 1); assert.equal(j.failed, 1);
  });

  console.log("KIND MENTION — KEAMANAN & PENOLAKAN");
  const NO_FCM = () => assert.equal(W.fcm.length, 0, "tidak boleh ada FCM");
  await T("tanpa token → 401; token tidak dikenal → 401; email belum terverifikasi → 401", async () => {
    fresh(); msg("general", MID, { body: "@R", mentions: [U.rin], mnames: ["R"] });
    assert.equal((await handler({ httpMethod: "POST", headers: {}, body: JSON.stringify({ kind: "mention", room: "general", mid: MID }) })).statusCode, 401);
    assert.equal((await handler({ httpMethod: "POST", headers: { authorization: "Bearer asal.bukan.token" }, body: JSON.stringify({ kind: "mention", room: "general", mid: MID }) })).statusCode, 401);
    W.lookup["IDT-unverified"] = { uid: U.me, ev: false }; assert.equal((await call({ kind: "mention", room: "general", mid: MID }, "unverified")).s, 401); NO_FCM();
  });
  await T("pengirim bukan pemilik pesan → 403 (member lain tidak bisa memicu push atas nama orang)", async () => {
    fresh(); msg("general", MID, { uid: U.mod, body: "@R", mentions: [U.rin], mnames: ["R"] }); const r = await call({ kind: "mention", room: "general", mid: MID }, "me"); assert.equal(r.s, 403); NO_FCM();
  });
  await T("pesan lebih dari 10 menit → 403 (tidak bisa memutar ulang push lama)", async () => {
    fresh(); msg("general", MID, { body: "@R", mentions: [U.rin], mnames: ["R"], createdAt: { __ts: Date.now() - 11 * 60000 } }); const r = await call({ kind: "mention", room: "general", mid: MID }); assert.equal(r.s, 403); NO_FCM();
  });
  await T("pengirim ditangguhkan/tidak aktif → 403 'not active'", async () => {
    fresh(); W.profiles[U.me].status = "suspended"; msg("general", MID, { body: "@R", mentions: [U.rin], mnames: ["R"] }); const r = await call({ kind: "mention", room: "general", mid: MID }); assert.equal(r.s, 403); assert.equal(r.b, "not active"); NO_FCM();
  });
  await T("room tidak dikenal / mid rusak / kind tidak dikenal → 400", async () => {
    fresh(); msg("general", MID, { body: "@R", mentions: [U.rin], mnames: ["R"] });
    for (const b of [{ kind: "mention", room: "../x", mid: MID }, { kind: "mention", room: "aipred", mid: MID }, { kind: "mention", room: "general", mid: "a/b" }, { kind: "mention", room: "general" }, { kind: "mentions", room: "general", mid: MID }]) assert.equal((await call(b)).s, 400, JSON.stringify(b));
    NO_FCM();
  });
  await T("room khusus staf: MEMBER tidak bisa memicu push mention; MODERATOR bisa", async () => {
    fresh(); msg("announcement", MID, { body: "@R", mentions: [U.rin], mnames: ["R"] }); assert.equal((await call({ kind: "mention", room: "announcement", mid: MID })).s, 403); NO_FCM();
    fresh(); msg("announcement", MID, { uid: U.mod, body: "@R", mentions: [U.rin], mnames: ["R"] }); const r = await call({ kind: "mention", room: "announcement", mid: MID }, "mod"); assert.equal(r.s, 200, r.b); assert.deepEqual(sentTo(), ["tk-rin", "tk-rin2"]);
  });
  await T("pesan tidak ada → 404", async () => { fresh(); const r = await call({ kind: "mention", room: "general", mid: "Tidakada0001" }); assert.equal(r.s, 404); NO_FCM(); });
  await T("permintaan ganda untuk pesan yang sama → 'duplicate', tidak ada push kedua", async () => {
    fresh(); msg("general", MID, { body: "@R", mentions: [U.rin], mnames: ["R"] }); await call({ kind: "mention", room: "general", mid: MID }); const n = W.fcm.length; assert.equal(n, 2);
    const r2 = await call({ kind: "mention", room: "general", mid: MID }); assert.equal(r2.b, "duplicate"); assert.equal(W.fcm.length, n);
    assert.ok(W.logs.has(`mention_general_${MID}`));
  });
  await T("GET ditolak 405", async () => { fresh(); assert.equal((await handler({ httpMethod: "GET", headers: {} })).statusCode, 405); });
  await T("respons & URL tidak membocorkan kunci privat / token akses / ID token", async () => {
    fresh(); msg("general", MID, { body: "@R", mentions: [U.rin], mnames: ["R"] }); const r = await call({ kind: "mention", room: "general", mid: MID });
    const all = r.b + JSON.stringify(W.urls); assert.ok(!/PRIVATE KEY|AT-FAKE-TOKEN|fake-sa@/.test(all), "kebocoran"); assert.ok(!all.includes(tokOf("me")));
  });
  await T("klien tidak mengirim kredensial: push.js adalah SATU-SATUNYA pemanggil FCM (cek sumber index.html)", async () => {
    const html = require("fs").readFileSync(path.join(__dirname, "..", "index.html"), "utf8");
    assert.ok(!/fcm\.googleapis\.com|FIREBASE_SERVICE_ACCOUNT|private_key|BEGIN PRIVATE KEY/.test(html), "index.html tidak boleh memuat kredensial/endpoint FCM server");
    assert.ok(!/fcm\.googleapis\.com|private_key/.test(require("fs").readFileSync(path.join(__dirname, "..", "firebase-messaging-sw.js"), "utf8")));
  });

  console.log("KIND ROOM — TIDAK DOBEL DENGAN MENTION");
  await T("push room: yang di-mention (pref mention aktif) dikecualikan; yang mematikan mention tetap dapat push room; pengirim tidak", async () => {
    fresh(); msg("general", MID, { body: "@Rina @Aldo", mentions: [U.rin, U.adm], mnames: ["Rina Trader", "Aldo Founder"] });
    const r = await call({ kind: "room", room: "general", mid: MID }); assert.equal(r.s, 200, r.b);
    // rin (2 perangkat) di-mention + pref aktif → dikecualikan; adm pref mention:0 → tetap menerima push room; me pengirim → tidak; off/mod/rn2... rn2 push:0 → tidak
    assert.deepEqual(sentTo(), ["tk-adm", "tk-mod", "tk-off"]);
  });
  await T("push room untuk pesan tanpa mention tidak berubah (semua selain pengirim & yang menonaktifkan)", async () => {
    fresh(); msg("general", MID, { body: "halo semua" }); const r = await call({ kind: "room", room: "general", mid: MID }); assert.equal(r.s, 200);
    assert.deepEqual(sentTo(), ["tk-adm", "tk-off", "tk-mod", "tk-rin", "tk-rin2"].sort()); assert.equal(W.fcm[0].data.body, "Uji Member: halo semua");
  });
  await T("balasan (replyTo) tetap tidak mengirim push room", async () => {
    fresh(); msg("general", MID, { body: "balas", replyTo: "Parent000001" }); const r = await call({ kind: "room", room: "general", mid: MID }); assert.equal(r.b, "skip"); NO_FCM();
  });
  await T("pesan dengan mention + balasan: tetap bisa memicu push mention (klien mengirim hanya mention)", async () => {
    fresh(); msg("general", MID, { body: "@Rina", replyTo: "Parent000001", mentions: [U.rin], mnames: ["Rina Trader"] });
    assert.equal((await call({ kind: "room", room: "general", mid: MID })).b, "skip"); assert.equal(W.fcm.length, 0);
    const r = await call({ kind: "mention", room: "general", mid: MID }); assert.equal(r.s, 200); assert.deepEqual(sentTo(), ["tk-rin", "tk-rin2"]);
  });
  await T("room & mention untuk pesan yang sama memakai kunci anti-duplikat BERBEDA (keduanya bisa jalan, tidak saling menghapus)", async () => {
    fresh(); msg("general", MID, { body: "@Rina", mentions: [U.rin], mnames: ["Rina Trader"] }); await call({ kind: "room", room: "general", mid: MID }); await call({ kind: "mention", room: "general", mid: MID });
    const ks = [...W.logs]; assert.ok(ks.some(k => k.startsWith("chat_general_")) && ks.includes(`mention_general_${MID}`), ks.join(","));
    assert.ok(!sentTo().filter(t => t.startsWith("tk-rin")).length || W.fcm.filter(x => x.token === "tk-rin").length === 1, "rin tidak boleh menerima dua push untuk satu pesan");
  });

  console.log(`\nHASIL: ${pass} lulus, ${fail} gagal`); process.exit(fail ? 1 : 0);
})();
