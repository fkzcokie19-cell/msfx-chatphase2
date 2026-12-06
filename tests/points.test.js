// Uji backend points.js terhadap Firestore REST TIRUAN (in-memory, mendukung transaksi + deteksi konflik + precondition exists=false).
// Menguji LOGIKA backend. TIDAK menguji Security Rules (itu butuh Firebase Emulator / Rules Playground).
// Jalankan: node tests/points.test.js
const crypto = require("crypto"), assert = require("assert");
const { privateKey } = crypto.generateKeyPairSync("rsa", { modulusLength: 2048, privateKeyEncoding: { type: "pkcs8", format: "pem" }, publicKeyEncoding: { type: "spki", format: "pem" } });
process.env.FIREBASE_SERVICE_ACCOUNT = JSON.stringify({ client_email: "t@t.iam", private_key: privateKey });
const ROOT = "projects/msfx-community/databases/(default)/documents", BASE = "https://firestore.googleapis.com/v1/" + ROOT;

// ---- Firestore tiruan ----
const DB = new Map(), VER = new Map(), TX = new Map(); let txn = 0;
const enc = v => v === null ? { nullValue: null } : typeof v === "boolean" ? { booleanValue: v } : typeof v === "number" ? { integerValue: String(v) } : typeof v === "string" ? { stringValue: v } : v instanceof Date ? { timestampValue: v.toISOString() } : Array.isArray(v) ? { arrayValue: { values: v.map(enc) } } : { mapValue: { fields: Object.fromEntries(Object.entries(v).map(([k, x]) => [k, enc(x)])) } };
const seed = (path, o) => { DB.set(`${ROOT}/${path}`, Object.fromEntries(Object.entries(o).map(([k, v]) => [k, enc(v)]))); VER.set(`${ROOT}/${path}`, 1); };
const doc = n => ({ name: n, fields: DB.get(n) });
const J = (status, body) => ({ ok: status < 300, status, json: async () => body, text: async () => JSON.stringify(body) });
const TOK = {};   // idToken -> {localId, emailVerified}
global.fetch = async (url, o = {}) => {
  const body = o.body && typeof o.body === "string" && o.body[0] === "{" ? JSON.parse(o.body) : o.body;
  if (url.startsWith("https://oauth2.googleapis.com")) return J(200, { access_token: "x", expires_in: 3600 });
  if (url.includes("identitytoolkit")) { const u = TOK[body.idToken]; return u ? J(200, { users: [u] }) : J(400, { error: {} }); }
  if (url.startsWith("https://fcm.googleapis.com")) return J(200, {});
  if (!url.startsWith(BASE)) throw new Error("URL tak terduga " + url);
  const s = url.slice(BASE.length);
  if (s === ":beginTransaction") { const id = "tx" + ++txn; TX.set(id, new Map()); return J(200, { transaction: id }); }
  if (s === ":rollback") return J(200, {});
  const track = (t, n) => t && TX.get(t).set(n, VER.get(n) || 0);
  if (s === ":batchGet") return J(200, body.documents.map(n => { track(body.transaction, n); return DB.has(n) ? { found: doc(n) } : { missing: n }; }));
  if (s === ":runQuery") { const sq = body.structuredQuery, col = sq.from[0].collectionId, f = sq.where.fieldFilter, out = [];
    for (const [n, fl] of DB) { const rel = n.slice(ROOT.length + 1).split("/"); if (rel[0] !== col || rel.length !== 2) continue; const v = fl[f.field.fieldPath]; if (v && v.stringValue === f.value.stringValue) { track(body.transaction, n); out.push({ document: doc(n) }); } }
    return J(200, out.length ? out : [{ readTime: "x" }]); }
  if (s === ":commit") { const rd = TX.get(body.transaction);
    for (const [n, v] of rd) if ((VER.get(n) || 0) !== v) return J(409, { error: { status: "ABORTED" } });   // konflik: dokumen yang dibaca sudah berubah
    for (const w of body.writes) if (w.currentDocument && w.currentDocument.exists === false && DB.has(w.update.name)) return J(409, { error: { status: "ALREADY_EXISTS" } });
    for (const w of body.writes) { const n = w.update.name; if (w.updateMask) DB.set(n, { ...(DB.get(n) || {}), ...Object.fromEntries(w.updateMask.fieldPaths.map(k => [k, w.update.fields[k]])) }); else DB.set(n, w.update.fields || {}); VER.set(n, (VER.get(n) || 0) + 1); }
    return J(200, {}); }
  if (!o.method || o.method === "GET") { const rel = s.slice(1).split("?")[0]; if (rel.includes("/")) return DB.has(`${ROOT}/${rel}`) ? J(200, doc(`${ROOT}/${rel}`)) : J(404, {});
    return J(200, { documents: [...DB].filter(([n]) => n.startsWith(`${ROOT}/${rel}/`)).map(([n]) => doc(n)) }); }
  return J(200, {});
};
const { handler } = require("../netlify/functions/_impl/points.js");
const call = async (tok, b) => { const r = await handler({ httpMethod: "POST", headers: tok ? { authorization: "Bearer " + tok } : {}, body: JSON.stringify(b) }); return { code: r.statusCode, ...JSON.parse(r.body) }; };
const get = (p, k) => { const f = DB.get(`${ROOT}/${p}`); if (!f) return undefined; const v = f[k]; return v && (v.integerValue !== undefined ? +v.integerValue : v.stringValue !== undefined ? v.stringValue : v.booleanValue); };
const cnt = col => [...DB.keys()].filter(n => n.startsWith(`${ROOT}/${col}/`)).length;

// ---- data uji (hanya di memori) ----
const U = { adm: ["tA", "uA", "ADMIN"], m1: ["t1", "u1", "MEMBER"], m2: ["t2", "u2", "MEMBER"], m3: ["t3", "u3", "MEMBER"], m4: ["t4", "u4", "MEMBER"] };
for (const [k, [t, id, role]] of Object.entries(U)) { TOK[t] = { localId: id, emailVerified: true }; seed(`profiles/${id}`, { role, status: "active", name: "Nama-" + k }); }
TOK.tUnv = { localId: "uX", emailVerified: false }; TOK.tNoProf = { localId: "uN", emailVerified: true };
let pass = 0, fail = 0; const T = async (name, fn) => { try { await fn(); pass++; console.log("  ✔", name); } catch (e) { fail++; console.log("  ✘", name, "\n     ", e.message); } };

(async () => {
  console.log("AKSES & OTORISASI");
  await T("tanpa token → 401", async () => assert.equal((await call("", { action: "time" })).code, 401));
  await T("email belum terverifikasi → 401", async () => assert.equal((await call("tUnv", { action: "time" })).code, 401));
  await T("action tak dikenal / 'constructor' → 400", async () => { assert.equal((await call("tA", { action: "nope" })).code, 400); assert.equal((await call("tA", { action: "constructor" })).code, 400); });
  await T("member tidak bisa adjust poin → 403 & tidak ada ledger", async () => { const r = await call("t1", { action: "adjust", uid: "u1", amount: 999, reason: "hack", key: "key-member-01" }); assert.equal(r.code, 403); assert.equal(cnt("pointLedger"), 0); });
  await T("member tidak bisa score / finalize / product / reconcile → 403", async () => { for (const b of [{ action: "score", cid: "c1", uid: "u1", score: 5, reason: "x", key: "key-xxxxxxxx" }, { action: "finalize", cid: "c1", rewards: [] }, { action: "product", name: "x", price: 1, stock: 1 }, { action: "reconcile" }]) assert.equal((await call("t1", b)).code, 403, b.action); });
  await T("jam server tersedia", async () => { const r = await call("t1", { action: "time" }); assert.equal(r.code, 200); assert.ok(Math.abs(r.now - Date.now()) < 5000); });
  await T("id dengan '/' ditolak (path injection) → 400", async () => assert.equal((await call("tA", { action: "adjust", uid: "u1/../x", amount: 5, reason: "r", key: "key-inject-01" })).code, 400));

  console.log("POIN: ADJUST & IDEMPOTENSI");
  await T("admin +500 untuk u1 → saldo 500, 1 ledger, 1 audit", async () => { const r = await call("tA", { action: "adjust", uid: "u1", amount: 500, reason: "Bonus uji", key: "key-adj-0001" }); assert.equal(r.code, 200); assert.equal(get("pointWallets/u1", "available"), 500); assert.equal(cnt("pointLedger"), 1); assert.equal(cnt("adminAudit"), 1); });
  await T("request sama diulang (key sama) → tidak dobel", async () => { const r = await call("tA", { action: "adjust", uid: "u1", amount: 500, reason: "Bonus uji", key: "key-adj-0001" }); assert.equal(r.code, 200); assert.equal(r.dup, true); assert.equal(get("pointWallets/u1", "available"), 500); assert.equal(cnt("pointLedger"), 1); });
  await T("10 request paralel dengan key sama → hanya 1 ledger", async () => { await Promise.all(Array.from({ length: 10 }, () => call("tA", { action: "adjust", uid: "u2", amount: 700, reason: "paralel", key: "key-par-0001" }))); assert.equal(get("pointWallets/u2", "available"), 700); });
  await T("alasan kosong / jumlah 0 / key pendek ditolak → 400", async () => { for (const b of [{ amount: 5, reason: "", key: "key-adj-0002" }, { amount: 0, reason: "r", key: "key-adj-0003" }, { amount: 5, reason: "r", key: "x" }]) assert.equal((await call("tA", { action: "adjust", uid: "u1", ...b })).code, 400); });
  await T("pengurangan melebihi saldo → 422, saldo tetap", async () => { const r = await call("tA", { action: "adjust", uid: "u1", amount: -9999, reason: "uji", key: "key-adj-0004" }); assert.equal(r.code, 422); assert.equal(get("pointWallets/u1", "available"), 500); });
  await T("adjust untuk member yang tidak ada → 404", async () => assert.equal((await call("tA", { action: "adjust", uid: "ghost", amount: 5, reason: "r", key: "key-adj-0005" })).code, 404));

  console.log("STORE: REDEEM");
  seed("storeProducts/pStok1", { name: "Hadiah A", price: 300, stock: 1, perUser: 0, active: true, category: "Uji" });
  seed("storeProducts/pBanyak", { name: "Hadiah B", price: 100, stock: 2, perUser: 0, active: true });
  seed("storeProducts/pMati", { name: "Hadiah C", price: 10, stock: 5, perUser: 0, active: false });
  await T("saldo tidak cukup → 422, stok & saldo tidak berubah", async () => { const r = await call("t4", { action: "redeem", pid: "pStok1", key: "key-red-m4-01" }); assert.equal(r.code, 422); assert.equal(get("storeProducts/pStok1", "stock"), 1); });
  await T("produk nonaktif → 404", async () => assert.equal((await call("t1", { action: "redeem", pid: "pMati", key: "key-red-m1-00" })).code, 404));
  await T("redeem sukses: saldo 500→200, held 300, stok 1→0, redemption PENDING", async () => { const r = await call("t1", { action: "redeem", pid: "pStok1", key: "key-red-m1-01" }); assert.equal(r.code, 200); assert.equal(get("pointWallets/u1", "available"), 200); assert.equal(get("pointWallets/u1", "held"), 300); assert.equal(get("storeProducts/pStok1", "stock"), 0); assert.equal(get(`redemptions/${r.id}`, "status"), "PENDING"); globalThis.RID = r.id; });
  await T("request redeem diulang (key sama) → tidak dipotong dua kali", async () => { const r = await call("t1", { action: "redeem", pid: "pStok1", key: "key-red-m1-01" }); assert.equal(r.code, 200); assert.equal(r.dup, true); assert.equal(get("pointWallets/u1", "available"), 200); assert.equal(get("pointWallets/u1", "held"), 300); });
  await T("stok habis → 409 (member lain, saldo cukup)", async () => assert.equal((await call("t2", { action: "redeem", pid: "pStok1", key: "key-red-m2-01" })).code, 409));
  await T("harga dari klien diabaikan (field price dikirim 1)", async () => { const r = await call("t2", { action: "redeem", pid: "pBanyak", key: "key-red-m2-02", price: 1 }); assert.equal(r.code, 200); assert.equal(get("pointWallets/u2", "available"), 600); });
  await T("5 redeem paralel (key beda) pada stok tersisa 1 → tepat 1 sukses, stok tak negatif", async () => { for (const u of ["u3", "u4"]) await call("tA", { action: "adjust", uid: u, amount: 1000, reason: "uji", key: "key-seed-" + u }); const rs = await Promise.all([["t3", "a"], ["t4", "b"], ["t3", "c"], ["t4", "d"], ["t3", "e"]].map(([t, k]) => call(t, { action: "redeem", pid: "pBanyak", key: "key-par-red-" + k }))); assert.equal(rs.filter(r => r.code === 200).length, 1); assert.equal(get("storeProducts/pBanyak", "stock"), 0); });

  console.log("STORE: STATUS REDEMPTION");
  await T("member tidak bisa menyetujui redemption sendiri → 403", async () => assert.equal((await call("t1", { action: "rstatus", rid: RID, to: "APPROVED" })).code, 403));
  await T("admin APPROVED → COMPLETED: held→spent, tanpa refund", async () => { assert.equal((await call("tA", { action: "rstatus", rid: RID, to: "APPROVED" })).code, 200); assert.equal((await call("tA", { action: "rstatus", rid: RID, to: "COMPLETED" })).code, 200); assert.equal(get("pointWallets/u1", "held"), 0); assert.equal(get("pointWallets/u1", "spent"), 300); assert.equal(get("pointWallets/u1", "available"), 200); });
  await T("transisi tidak valid (COMPLETED → REJECTED) → 409, tidak ada refund", async () => { assert.equal((await call("tA", { action: "rstatus", rid: RID, to: "REJECTED" })).code, 409); assert.equal(get("pointWallets/u1", "available"), 200); });
  await T("REJECT: poin kembali TEPAT sekali + stok kembali; ulang → 409", async () => { const r = await call("t3", { action: "redeem", pid: "pMati".replace("pMati", "pStok1"), key: "key-stok-habis-01" }); /* stok 0 → 409 */ assert.equal(r.code, 409);
    await call("tA", { action: "product", pid: "pStok1", name: "Hadiah A", price: 300, stock: 1, active: true }); const q = await call("t3", { action: "redeem", pid: "pStok1", key: "key-red-m3-02" }); assert.equal(q.code, 200); const before = get("pointWallets/u3", "available");
    assert.equal((await call("tA", { action: "rstatus", rid: q.id, to: "REJECTED", note: "uji" })).code, 200); assert.equal(get("pointWallets/u3", "available"), before + 300); assert.equal(get("storeProducts/pStok1", "stock"), 1);
    assert.equal((await call("tA", { action: "rstatus", rid: q.id, to: "REJECTED" })).code, 409); assert.equal(get("pointWallets/u3", "available"), before + 300); });
  await T("member bisa batalkan redemption PENDING miliknya sendiri, tapi bukan milik orang lain", async () => { const q = await call("t3", { action: "redeem", pid: "pStok1", key: "key-red-m3-03" }); assert.equal(q.code, 200); assert.equal((await call("t4", { action: "rstatus", rid: q.id, to: "CANCELLED" })).code, 403); assert.equal((await call("t3", { action: "rstatus", rid: q.id, to: "CANCELLED" })).code, 200); });

  console.log("KOMPETISI: SKOR, RANKING, FINALIZE");
  seed("competitions/c1", { title: "Weekly Uji", status: "LIVE" });
  for (const [u, t] of [["u1", 1000], ["u2", 2000], ["u3", 3000], ["u4", 4000]]) seed(`compEntries/c1_${u}`, { cid: "c1", uid: u, name: "Nama-" + u, xmId: "123456", status: u === "u4" ? "PENDING" : "VERIFIED", createdAt: new Date(1700000000000 + t) });
  const sc = (u, s, k) => call("tA", { action: "score", cid: "c1", uid: u, score: s, reason: "sumber uji", key: "key-sc-" + k });
  await T("member tidak bisa memberi skor ke diri sendiri → 403", async () => assert.equal((await call("t1", { action: "score", cid: "c1", uid: "u1", score: 9999, reason: "x", key: "key-self-001" })).code, 403));
  await T("peserta PENDING tidak bisa diberi skor → 409", async () => assert.equal((await sc("u4", 50, "p4")).code, 409));
  await T("skor diterima untuk verified; key sama tidak menulis ulang", async () => { assert.equal((await sc("u1", 80, "a1")).code, 200); assert.equal((await sc("u1", 80, "a1")).dup, true); await new Promise(r => setTimeout(r, 15)); assert.equal((await sc("u2", 80, "a2")).code, 200); await new Promise(r => setTimeout(r, 15)); assert.equal((await sc("u3", 95, "a3")).code, 200); });
  await T("finalize saat status LIVE ditolak → 409 (tak ada pemenang otomatis)", async () => { assert.equal((await call("tA", { action: "finalize", cid: "c1", rewards: [] })).code, 409); assert.equal(cnt("compResults"), 0); });
  seed("competitions/c1", { title: "Weekly Uji", status: "VERIFICATION" });
  await T("finalize: rank dari server — u3(95) #1; seri 80: u1 (skor lebih dulu) #2, u2 #3; u4 PENDING tidak masuk", async () => {
    const bal = get("pointWallets/u3", "available"); const r = await call("tA", { action: "finalize", cid: "c1", rewards: [{ uid: "u3", points: 100 }, { uid: "u1", points: 50 }, { uid: "u4", points: 999 }], rank: { u4: 1 } });
    assert.equal(r.code, 200); assert.equal(r.ranked, 3); assert.equal(r.given, 2); assert.equal(r.skipped, 1);
    assert.equal(get("compResults/c1_u3", "rank"), 1); assert.equal(get("compResults/c1_u1", "rank"), 2); assert.equal(get("compResults/c1_u2", "rank"), 3); assert.equal(get("compResults/c1_u4", "rank"), undefined);
    assert.equal(get("pointWallets/u3", "available"), bal + 100); assert.equal(get("competitions/c1", "status"), "COMPLETED"); });
  await T("finalize diulang → dup, reward tidak dobel", async () => { const bal = get("pointWallets/u3", "available"); const r = await call("tA", { action: "finalize", cid: "c1", rewards: [{ uid: "u3", points: 100 }] }); assert.equal(r.code, 200); assert.equal(r.dup, true); assert.equal(get("pointWallets/u3", "available"), bal); });
  await T("skor tidak bisa diubah setelah COMPLETED → 409", async () => assert.equal((await sc("u1", 9999, "late")).code, 409));

  console.log("REKONSILIASI");
  await T("saldo dompet == jumlah ledger, tanpa duplikat idem", async () => { const r = await call("tA", { action: "reconcile" }); assert.equal(r.code, 200); assert.deepEqual(r.issues, []); console.log(`      (ledger=${r.ledger}, wallet=${r.wallets}, redemption=${r.redemptions}, audit=${cnt("adminAudit")})`); });

  console.log(`\nHASIL: ${pass} lulus, ${fail} gagal`); process.exit(fail ? 1 : 0);
})();
