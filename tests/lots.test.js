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
// ===== v36: uji poin berbasis lot (0,01 lot = 0,5 poin) =====
const gv = (p, k) => { const f = DB.get(`${ROOT}/${p}`); if (!f || !f[k]) return undefined; const v = f[k]; return v.integerValue !== undefined ? +v.integerValue : v.doubleValue !== undefined ? +v.doubleValue : v.stringValue !== undefined ? v.stringValue : v.booleanValue; };
const { _t } = require("../netlify/functions/_impl/points.js");
const imp = (batch, rows, tok = "tA") => call(tok, { action: "tradeImport", batch, rows });
const row = (txId, xmId, lots, o = {}) => ({ txId, xmId, symbol: "XAUUSD", lots, closedAt: "2026-10-10T10:00:00Z", status: "closed", ...o });
const wallet = (u, k) => gv(`pointWallets/${u}`, k) || 0;
(async () => {
  console.log("PERHITUNGAN LOT → POIN (murni)");
  await T("0,01 / 0,02 / 0,10 / 1 / 10 / 100 / 1000 lot → 0,5 / 1 / 5 / 50 / 500 / 5.000 / 50.000 poin", async () => {
    for (const [lot, pts] of [["0.01", 0.5], ["0.02", 1], ["0.10", 5], ["1.00", 50], ["10", 500], ["100", 5000], ["1000", 50000]]) assert.equal(_t.lotPoints(0, _t.parseMilli(lot)).pts, pts, lot); });
  await T("volume < 0,01 lot tidak dibulatkan ke atas (0,009 → 0 poin, sisa 9)", async () => { const c = _t.lotPoints(0, _t.parseMilli("0.009")); assert.equal(c.pts, 0); assert.equal(c.rem, 9); });
  await T("lot tidak valid ditolak: 0, negatif, teks, >3 desimal, >10.000 lot", async () => { for (const v of [0, "0", -1, "abc", "0.0001", "100000", "", null, NaN, "1e3"]) assert.equal(_t.parseMilli(v), null, String(v)); });
  await T("periode bulanan memakai Asia/Jakarta (batas 31 Okt 17:00 UTC → November)", async () => { assert.equal(_t.jakartaPeriod(Date.parse("2026-10-31T16:59:59Z")), "2026-10"); assert.equal(_t.jakartaPeriod(Date.parse("2026-10-31T17:00:00Z")), "2026-11"); });

  console.log("AKSES & TAUTAN XM");
  await T("member tidak bisa linkXm / import / approve / reject → 403", async () => { for (const b of [{ action: "linkXm", uid: "u1", xmId: "1001" }, { action: "tradeImport", batch: "bx", rows: [row("t-001", "1001", "0.01")] }, { action: "tradeApprove", batch: "bx" }, { action: "tradeReject", batch: "bx", reason: "x" }]) assert.equal((await call("t1", b)).code, 403, b.action); });
  await T("linkXm: u1→1001, u2→1002, u3→1003, u4→1004; ulang = dup; XM ID milik member lain → 409", async () => {
    for (const [u, x] of [["u1", "1001"], ["u2", "1002"], ["u3", "1003"], ["u4", "1004"]]) assert.equal((await call("tA", { action: "linkXm", uid: u, xmId: x })).code, 200);
    assert.equal((await call("tA", { action: "linkXm", uid: "u1", xmId: "1001" })).dup, true);
    assert.equal((await call("tA", { action: "linkXm", uid: "u2", xmId: "1001" })).code, 409); });

  console.log("IMPOR & VALIDASI");
  await T("campuran: valid, simbol salah, belum closed, duplikat dalam file, XM ID tak dikenal, closedAt masa depan, lot 4 desimal", async () => {
    const r = await imp("bA", [row("tx-a1", "1001", "0.01"), row("tx-a2", "1001", "0.01", { symbol: "EURUSD" }), row("tx-a3", "1001", "0.01", { status: "open" }), row("tx-a1", "1001", "0.01"), row("tx-a5", "9999", "0.01"), row("tx-a6", "1001", "0.01", { closedAt: "2099-01-01T00:00:00Z" }), row("tx-a7", "1001", "0.0001")]);
    assert.equal(r.code, 200); assert.equal(r.valid, 1); assert.equal(r.invalid, 4); assert.equal(r.unmatched, 1); assert.equal(r.duplicate, 1); assert.equal(cnt("tradeRows"), 1); assert.equal(wallet("u1", "available"), 0); });
  await T("belum disetujui → tidak ada poin & tidak ada ledger", async () => { assert.equal(cnt("pointLedger"), 0); assert.equal(cnt("monthlyScores"), 0); });
  await T("lebih dari 80 baris / kosong → 400", async () => { assert.equal((await imp("bZ", Array.from({ length: 81 }, (_, i) => row("tx-z" + i, "1001", "0.01")))).code, 400); assert.equal((await imp("bZ", [])).code, 400); });

  console.log("APPROVE → POIN");
  await T("approve 0,01 lot → u1 +0,5 poin (available & earned), 1 ledger, skor bulanan 2026-10 = 0,5", async () => {
    const r = await call("tA", { action: "tradeApprove", batch: "bA" }); assert.equal(r.code, 200); assert.equal(r.issued, 0.5); assert.equal(r.remaining, 0);
    assert.equal(wallet("u1", "available"), 0.5); assert.equal(wallet("u1", "earned"), 0.5); assert.equal(cnt("pointLedger"), 1); assert.equal(gv("monthlyScores/2026-10_u1", "points"), 0.5); assert.equal(gv("tradeBatches/bA", "status"), "APPROVED"); });
  await T("approve diulang & import file yang sama dua kali → tidak ada poin ganda", async () => {
    assert.equal((await call("tA", { action: "tradeApprove", batch: "bA" })).dup, true);
    const r = await imp("bA", [row("tx-a1", "1001", "0.01")]); assert.equal(r.code, 409);          // batch sudah ditutup
    const r2 = await imp("bA2", [row("tx-a1", "1001", "0.01")]); assert.equal(r2.valid, 0); assert.equal(r2.duplicate, 1);
    assert.equal(wallet("u1", "available"), 0.5); assert.equal(cnt("pointLedger"), 1); });
  await T("10 approve paralel pada batch baru → poin hanya terbit sekali", async () => {
    await imp("bP", [row("tx-p1", "1001", "0.10")]); await Promise.all(Array.from({ length: 10 }, () => call("tA", { action: "tradeApprove", batch: "bP" })));
    assert.equal(wallet("u1", "available"), 5.5); assert.equal(gv("monthlyScores/2026-10_u1", "points"), 5.5); });
  await T("partial close: 3×0,004 lot → 0,5 poin, sisa 2 milli-lot; lalu 0,008 → +0,5 poin (total 1)", async () => {
    await imp("bQ", [row("tx-q1", "1002", "0.004"), row("tx-q2", "1002", "0.004"), row("tx-q3", "1002", "0.004")]);
    const r = await call("tA", { action: "tradeApprove", batch: "bQ" }); assert.equal(r.issued, 0.5); assert.equal(gv("volumeAccum/2026-10_u2", "remMilli"), 2);
    await imp("bQ2", [row("tx-q4", "1002", "0.008")]); const r2 = await call("tA", { action: "tradeApprove", batch: "bQ2" }); assert.equal(r2.issued, 0.5);
    assert.equal(wallet("u2", "available"), 1); assert.equal(gv("volumeAccum/2026-10_u2", "totalMilli"), 20); assert.equal(gv("volumeAccum/2026-10_u2", "remMilli"), 0); });
  await T("1.000 lot → 50.000 poin", async () => { await imp("bBig", [row("tx-big1", "1003", "1000")]); const r = await call("tA", { action: "tradeApprove", batch: "bBig" }); assert.equal(r.issued, 50000); assert.equal(wallet("u3", "available"), 50000); });
  await T("beberapa transaksi dalam 1 batch dijumlah per member: 0,01+0,02+0,10 = 0,13 lot → 6,5 poin", async () => {
    await imp("bSum", [row("tx-s1", "1004", "0.01"), row("tx-s2", "1004", "0.02"), row("tx-s3", "1004", "0.10")]); const r = await call("tA", { action: "tradeApprove", batch: "bSum" }); assert.equal(r.issued, 6.5); assert.equal(wallet("u4", "available"), 6.5); });

  console.log("RESET BULANAN & LIFETIME");
  await T("transaksi 30 Sep 16:59:59Z → September, 17:00:00Z → Oktober; skor bulanan terpisah, saldo lifetime = jumlah keduanya", async () => {
    await imp("bM", [row("tx-m1", "1004", "0.20", { closedAt: "2026-09-30T16:59:59Z" }), row("tx-m2", "1004", "0.30", { closedAt: "2026-09-30T17:00:00Z" })]);
    const r = await call("tA", { action: "tradeApprove", batch: "bM" }); assert.equal(r.issued, 25);
    assert.equal(gv("monthlyScores/2026-09_u4", "points"), 10); assert.equal(gv("monthlyScores/2026-10_u4", "points"), 6.5 + 15);
    assert.equal(wallet("u4", "available"), 6.5 + 25); assert.equal(wallet("u4", "earned"), 6.5 + 25); });

  console.log("TOLAK, KOREKSI, SKALA");
  await T("batch ditolak → tidak ada poin; baris yang ditolak boleh diimpor ulang", async () => {
    const before = wallet("u1", "available"); await imp("bR", [row("tx-r1", "1001", "0.50")]); const r = await call("tA", { action: "tradeReject", batch: "bR", reason: "file salah" });
    assert.equal(r.code, 200); assert.equal(r.remaining, 0); assert.equal(gv("tradeBatches/bR", "status"), "REJECTED"); assert.equal(wallet("u1", "available"), before);
    assert.equal((await call("tA", { action: "tradeApprove", batch: "bR" })).code, 409);
    const r2 = await imp("bR2", [row("tx-r1", "1001", "0.50")]); assert.equal(r2.valid, 1); });
  await T("batch yang sudah disetujui tidak bisa ditolak → 409", async () => assert.equal((await call("tA", { action: "tradeReject", batch: "bA", reason: "x" })).code, 409));
  await T("reversal ledger TRADE_REWARD → saldo & skor bulanan turun; rekonsiliasi bersih", async () => {
    const led = [...DB.keys()].filter(n => n.startsWith(`${ROOT}/pointLedger/`)).map(n => n.split("/").pop()).find(id => gv(`pointLedger/${id}`, "type") === "TRADE_REWARD" && gv(`pointLedger/${id}`, "uid") === "u3");
    const r = await call("tA", { action: "reverse", txId: led, reason: "koreksi uji" }); assert.equal(r.code, 200);
    assert.equal(wallet("u3", "available"), 0); assert.equal(gv("monthlyScores/2026-10_u3", "points"), 0);
    const rc = await call("tA", { action: "reconcile" }); assert.equal(rc.code, 200); assert.deepEqual(rc.issues, []); });
  await T("120 baris (2 impor) → approve 80 lalu 40; batch jadi APPROVED hanya setelah semua baris diproses; poin = 120 × 0,5 = 60", async () => {
    const mk = (a, b) => Array.from({ length: b - a }, (_, i) => row("tx-c" + (a + i), "1002", "0.01", { closedAt: "2026-09-15T05:00:00Z" }));
    assert.equal((await imp("bC", mk(0, 80))).valid, 80); assert.equal((await imp("bC", mk(80, 120))).valid, 40);
    const r1 = await call("tA", { action: "tradeApprove", batch: "bC" }); assert.equal(r1.code, 200); assert.equal(r1.rows, 80); assert.equal(r1.remaining, 40); assert.equal(gv("tradeBatches/bC", "status"), "PENDING");
    const r2 = await call("tA", { action: "tradeApprove", batch: "bC" }); assert.equal(r2.rows, 40); assert.equal(r2.remaining, 0); assert.equal(gv("tradeBatches/bC", "status"), "APPROVED");
    assert.equal(gv("monthlyScores/2026-09_u2", "points"), 60); assert.equal(wallet("u2", "available"), 1 + 60); });
  await T("rekonsiliasi akhir: saldo dompet == jumlah ledger", async () => { const rc = await call("tA", { action: "reconcile" }); assert.equal(rc.code, 200); assert.deepEqual(rc.issues, []); });

  console.log(`\nHASIL: ${pass} lulus, ${fail} gagal`); process.exit(fail ? 1 : 0);
})();
