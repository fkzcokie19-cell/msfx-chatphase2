// MSFX Points / Store backend (v26). Satu-satunya jalur yang boleh mengubah saldo, ledger, stok, dan redemption.
// v26b: setelah transaksi sukses, kirim push FCM best-effort ke penerima (reward masuk, redemption disetujui/diproses/selesai/ditolak, hasil final, verifikasi peserta).
// Memakai transaksi Firestore REST (atomik) dengan service account yang sama seperti push.js (env FIREBASE_SERVICE_ACCOUNT).
const crypto = require("crypto");
// Normalisasi PEM: private key yang kehilangan baris barunya saat disalin
// tetap bisa dipakai. Lihat netlify/lib/pem.js.
const PEM = require("../../lib/pem.js");
const PID = "msfx-community", API_KEY = "AIzaSyA8FyxQToOsh5qcP2XI2Xj6gtCR-vWW-a4";
const ROOT = `projects/${PID}/databases/(default)/documents`, FS = `https://firestore.googleapis.com/v1/${ROOT}`;
const ADMINS = ["FOUNDER", "ADMIN"], MAXPTS = 1000000;
const b64 = o => Buffer.from(typeof o === "string" ? o : JSON.stringify(o)).toString("base64url");
let cache = { t: "", exp: 0 };
async function accessToken() {
  if (cache.exp > Date.now() + 60000) return cache.t;
  const sa = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT), now = Math.floor(Date.now() / 1000);
  const un = b64({ alg: "RS256", typ: "JWT" }) + "." + b64({ iss: sa.client_email, scope: "https://www.googleapis.com/auth/cloud-platform", aud: "https://oauth2.googleapis.com/token", iat: now, exp: now + 3600 });
  const sig = crypto.createSign("RSA-SHA256").update(un).sign(PEM.normalizePrivateKey(sa.private_key), "base64url");
  const r = await fetch("https://oauth2.googleapis.com/token", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: un + "." + sig }) });
  const j = await r.json(); if (!r.ok) throw new Error("oauth");
  cache = { t: j.access_token, exp: Date.now() + j.expires_in * 1000 }; return cache.t;
}
const fs = async (p, o = {}) => fetch(FS + p, { ...o, headers: { Authorization: "Bearer " + await accessToken(), "Content-Type": "application/json" } });
const val = f => !f ? undefined : "stringValue" in f ? f.stringValue : "integerValue" in f ? +f.integerValue : "doubleValue" in f ? f.doubleValue : "booleanValue" in f ? f.booleanValue : "nullValue" in f ? null : "timestampValue" in f ? Date.parse(f.timestampValue) : "mapValue" in f ? obj(f.mapValue) : "arrayValue" in f ? (f.arrayValue.values || []).map(val) : undefined;
const obj = d => Object.fromEntries(Object.entries(d.fields || {}).map(([k, v]) => [k, val(v)]));
const enc = v => v === null || v === undefined ? { nullValue: null } : typeof v === "boolean" ? { booleanValue: v } : typeof v === "number" ? (Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v })
  : typeof v === "string" ? { stringValue: v } : v instanceof Date ? { timestampValue: v.toISOString() } : Array.isArray(v) ? { arrayValue: { values: v.map(enc) } } : { mapValue: { fields: Object.fromEntries(Object.entries(v).filter(([, x]) => x !== undefined).map(([k, x]) => [k, enc(x)])) } };
const wrm = (path, data) => ({ update: { name: `${ROOT}/${path}`, fields: obj0(data) }, updateMask: { fieldPaths: Object.keys(data) } });   // v33: update sebagian (tidak merusak tipe timestamp field lain)
const wr = (path, data, create) => ({ update: { name: `${ROOT}/${path}`, fields: obj0(data) }, ...(create ? { currentDocument: { exists: false } } : {}) });
const obj0 = d => Object.fromEntries(Object.entries(d).filter(([, x]) => x !== undefined).map(([k, x]) => [k, enc(x)]));
class Err extends Error { constructor(c, m) { super(m); this.c = c; } }

// Transaksi atomik: semua baca & tulis dalam satu commit; ABORTED (konflik) diulang otomatis.
async function tx(fn) {
  for (let i = 0; i < 6; i++) {
    const b = await fs(":beginTransaction", { method: "POST", body: "{}" }); if (!b.ok) throw new Error("begin");
    const t = (await b.json()).transaction, writes = [];
    const get = async paths => {
      const r = await fs(":batchGet", { method: "POST", body: JSON.stringify({ documents: paths.map(p => `${ROOT}/${p}`), transaction: t }) });
      const j = await r.json(); if (!r.ok) throw new Error("get");
      const m = {}; j.forEach(x => { if (x.found) m[x.found.name.slice(ROOT.length + 1)] = obj(x.found); }); return m;
    };
    const q = async (col, field, value) => {   // v33: query di dalam transaksi (read-lock)
      const r = await fs(":runQuery", { method: "POST", body: JSON.stringify({ structuredQuery: { from: [{ collectionId: col }], where: { fieldFilter: { field: { fieldPath: field }, op: "EQUAL", value: { stringValue: value } } }, limit: 500 }, transaction: t }) });
      const j = await r.json(); if (!r.ok) throw new Error("query"); return j.filter(x => x.document).map(x => obj(x.document));
    };
    const res = await fn(get, writes, q);
    if (!writes.length) { await fs(":rollback", { method: "POST", body: JSON.stringify({ transaction: t }) }); return res; }
    const r = await fs(":commit", { method: "POST", body: JSON.stringify({ transaction: t, writes }) });
    if (r.ok) return res;
    const j = await r.json(), st = j.error && j.error.status;
    if (st === "ABORTED") { await new Promise(s => setTimeout(s, 80 * (i + 1))); continue; }
    if (st === "ALREADY_EXISTS") throw new Err(409, "duplicate");
    throw new Error("commit " + JSON.stringify(j).slice(0, 200));
  }
  throw new Err(503, "busy, coba lagi");
}

// Ledger: id turunan dari idempotency key → request ulang tidak bisa menulis dua kali (dicek di dalam transaksi + precondition exists=false).
const lid = key => "L" + crypto.createHash("sha256").update(key).digest("hex").slice(0, 31);
const WZ = { available: 0, earned: 0, spent: 0, held: 0 };
// d = { uid, type, dAvail, dHeld, dEarned, dSpent, refType, refId, reason, by, idem, relatesTo }
async function post(get, writes, wallets, d) {
  const id = lid(d.idem), path = `pointLedger/${id}`;
  const ex = await get([path]); if (ex[path]) return { dup: true, id };
  const w = wallets[d.uid] || (wallets[d.uid] = { ...WZ });
  const n = { available: w.available + (d.dAvail || 0), held: w.held + (d.dHeld || 0), earned: w.earned + (d.dEarned || 0), spent: w.spent + (d.dSpent || 0) };
  if (n.available < 0 || n.held < 0 || n.available > MAXPTS * 10) throw new Err(422, "saldo tidak mencukupi");
  Object.assign(w, n);
  writes.push(wr(path, { id, uid: d.uid, type: d.type, amount: d.dAvail || 0, dAvail: d.dAvail || 0, dHeld: d.dHeld || 0, dEarned: d.dEarned || 0, dSpent: d.dSpent || 0, refType: d.refType || "", refId: d.refId || "", reason: String(d.reason || "").slice(0, 300), by: d.by, idem: d.idem, relatesTo: d.relatesTo || "", balAfter: n.available, createdAt: new Date() }, true));
  return { dup: false, id };
}
const flush = (writes, wallets, by) => Object.entries(wallets).forEach(([uid, w]) => writes.push(wr(`pointWallets/${uid}`, { ...w, uid, updatedAt: new Date() })));
const loadW = async (get, uids) => { const p = uids.map(u => `pointWallets/${u}`), r = await get(p); return Object.fromEntries(uids.map((u, i) => [u, r[p[i]] ? { available: r[p[i]].available || 0, earned: r[p[i]].earned || 0, spent: r[p[i]].spent || 0, held: r[p[i]].held || 0 } : { ...WZ }])); };
const int = (v, lo, hi) => { if (!Number.isInteger(v) || v < lo || v > hi) throw new Err(400, "nilai tidak valid"); return v; };
const str = (v, max, req = true) => { v = String(v == null ? "" : v).trim(); if ((req && !v) || v.length > max) throw new Err(400, "teks tidak valid"); return v; };
const idp = v => { v = str(v, 40); if (!/^[A-Za-z0-9_-]+$/.test(v)) throw new Err(400, "id tidak valid"); return v; };   // v33: id dipakai di path dokumen → whitelist karakter
const audit = (writes, u, action, ref, detail) => { const id = "A" + crypto.randomBytes(10).toString("hex"); writes.push(wr(`adminAudit/${id}`, { id, action, ref: String(ref || "").slice(0, 90), by: u.uid, role: u.role, detail: String(detail || "").slice(0, 400), at: new Date() }, true)); };   // v33: audit log aksi admin
const rankScores = a => [...a].sort((x, y) => y.score - x.score || (x.scoredAt || 0) - (y.scoredAt || 0) || (x.entryAt || 0) - (y.entryAt || 0) || (x.uid < y.uid ? -1 : 1));   // skor ↓, seri → skor tercapai lebih dulu, lalu daftar lebih awal, lalu uid (urutan total, deterministik)
const idemOk = k => { if (!/^[A-Za-z0-9:_-]{8,80}$/.test(k || "")) throw new Err(400, "idempotency key tidak valid"); return k; };

async function notify(n) {
  try {
    const q = await fs(":runQuery", { method: "POST", body: JSON.stringify({ structuredQuery: { from: [{ collectionId: "pushTokens" }], where: { fieldFilter: { field: { fieldPath: "uid" }, op: "EQUAL", value: { stringValue: n.uid } } }, limit: 25 } }) });
    const toks = (await q.json()).filter(x => x.document).map(x => ({ id: x.document.name.split("/").pop(), p: obj(x.document).prefs || {} })).filter(t => t.p.push !== 0).map(t => t.id), at = await accessToken();
    await Promise.all(toks.map(async t => { const r = await fetch(`https://fcm.googleapis.com/v1/projects/${PID}/messages:send`, { method: "POST", headers: { Authorization: "Bearer " + at, "Content-Type": "application/json" }, body: JSON.stringify({ message: { token: t, data: { title: n.title, body: n.body, tag: n.tag, prio: "NORMAL" }, webpush: { headers: { Urgency: "high", TTL: "86400" } } } }) });
      if (!r.ok && /UNREGISTERED|not a valid FCM registration token/.test(await r.text())) await fs(`/pushTokens/${encodeURIComponent(t)}`, { method: "DELETE" }); }));
  } catch (e) { console.error("notify", e.message); }   // notifikasi tidak boleh menggagalkan transaksi poin
}
const RN = { APPROVED: ["Penukaran disetujui", "Permintaan penukaranmu disetujui."], PROCESSING: ["Penukaran diproses", "Hadiahmu sedang diproses tim MSFX."], COMPLETED: ["Penukaran selesai", "Hadiahmu telah selesai diproses."], REJECTED: ["Penukaran ditolak", "Poinmu dikembalikan."], CANCELLED: ["Penukaran dibatalkan", "Poinmu dikembalikan."] };
const FLOW = { PENDING: ["APPROVED", "REJECTED", "CANCELLED"], APPROVED: ["PROCESSING", "COMPLETED", "REJECTED", "CANCELLED"], PROCESSING: ["COMPLETED", "REJECTED", "CANCELLED"] };

// ---- v36: helper poin lot (murni, diuji terpisah) ----
const MILLI_PER_STEP = 10, PTS_PER_STEP = 0.5, MAX_ROWS = 80, MAX_LOT_MILLI = 10000000, GOLD_RE = /^(XAUUSD|GOLD)[A-Z0-9._#-]{0,6}$/, TXID_RE = /^[A-Za-z0-9:_.-]{3,60}$/;
const parseMilli = v => { const s = typeof v === "number" ? (Number.isFinite(v) ? String(v) : "") : String(v == null ? "" : v).trim(); if (!/^\d{1,5}(\.\d{1,3})?$/.test(s)) return null; const [i, f = ""] = s.split("."), m = +i * 1000 + +(f + "00").slice(0, 3); return m > 0 && m <= MAX_LOT_MILLI ? m : null; };
const jakartaPeriod = ts => new Date(ts + 7 * 3600e3).toISOString().slice(0, 7);
const lotPoints = (remMilli, addMilli) => { const t = remMilli + addMilli; return { pts: Math.floor(t / MILLI_PER_STEP) * PTS_PER_STEP, rem: t % MILLI_PER_STEP }; };
const rowId = txId => "T" + crypto.createHash("sha256").update(txId).digest("hex").slice(0, 31);

const A = {
  // ---- member: tukar poin. Harga/stok diambil dari produk di database, bukan dari klien ----
  async redeem(u, b) {
    const pid = idp(b.pid), key = idemOk(b.key), rid = "R" + crypto.createHash("sha256").update(u.uid + ":" + key).digest("hex").slice(0, 30);
    return tx(async (get, writes) => {
      const r = await get([`storeProducts/${pid}`, `redemptions/${rid}`, `profiles/${u.uid}`, `pointWallets/${u.uid}`]);
      if (r[`redemptions/${rid}`]) return { ok: true, id: rid, dup: true };
      const p = r[`storeProducts/${pid}`], prof = r[`profiles/${u.uid}`] || {};
      if (prof.status !== "active") throw new Err(403, "akun belum aktif");
      if (!p || !p.active) throw new Err(404, "produk tidak tersedia");
      if (!(p.stock > 0)) throw new Err(409, "stok habis");
      if (p.perUser > 0) {   // batas penukaran per member (dihitung dari redemption milik member yang masih berlaku)
        const q = await fs(":runQuery", { method: "POST", body: JSON.stringify({ structuredQuery: { from: [{ collectionId: "redemptions" }], where: { fieldFilter: { field: { fieldPath: "uid" }, op: "EQUAL", value: { stringValue: u.uid } } }, limit: 200 } }) });
        const used = (await q.json()).filter(x => x.document).map(x => obj(x.document)).filter(x => x.pid === pid && ["PENDING", "APPROVED", "PROCESSING", "COMPLETED"].includes(x.status)).length;
        if (used >= p.perUser) throw new Err(409, "batas penukaran tercapai");
      }
      const wallets = { [u.uid]: { ...WZ, ...(r[`pointWallets/${u.uid}`] ? Object.fromEntries(["available", "earned", "spent", "held"].map(k => [k, r[`pointWallets/${u.uid}`][k] || 0])) : {}) } };
      const price = p.price, now = new Date();
      await post(get, writes, wallets, { uid: u.uid, type: "REDEMPTION_HOLD", dAvail: -price, dHeld: price, refType: "redemption", refId: rid, reason: "Penukaran: " + p.name, by: u.uid, idem: "hold:" + rid });
      writes.push(wrm(`storeProducts/${pid}`, { stock: p.stock - 1, updatedAt: now }));
      writes.push(wr(`redemptions/${rid}`, { id: rid, uid: u.uid, name: String(prof.name || "Member").slice(0, 30), pid, productName: p.name, price, status: "PENDING", refunded: false, history: [{ s: "PENDING", by: u.uid, at: now, note: "" }], createdAt: now, updatedAt: now }, true));
      flush(writes, wallets, u.uid); return { ok: true, id: rid };
    });
  },
  // ---- admin / pemilik: ubah status redemption; refund otomatis & hanya sekali ----
  async rstatus(u, b) {
    const rid = idp(b.rid), to = str(b.to, 12), note = str(b.note, 200, false);
    return tx(async (get, writes) => {
      const r = await get([`redemptions/${rid}`]), d = r[`redemptions/${rid}`]; if (!d) throw new Err(404, "tidak ditemukan");
      const adm = ADMINS.includes(u.role);
      if (!adm && !(d.uid === u.uid && d.status === "PENDING" && to === "CANCELLED")) throw new Err(403, "tidak diizinkan");
      if (!(FLOW[d.status] || []).includes(to)) throw new Err(409, "transisi status tidak valid");
      const w = await loadW(get, [d.uid]), now = new Date(), upd = { ...d, status: to, updatedAt: now, history: [...(d.history || []), { s: to, by: u.uid, at: now, note }] };
      if (to === "COMPLETED") await post(get, writes, w, { uid: d.uid, type: "REDEMPTION_COMPLETED", dHeld: -d.price, dSpent: d.price, refType: "redemption", refId: rid, reason: "Hadiah selesai: " + d.productName, by: u.uid, idem: "done:" + rid });
      if (["REJECTED", "CANCELLED"].includes(to)) {
        if (d.refunded) throw new Err(409, "sudah di-refund");
        await post(get, writes, w, { uid: d.uid, type: "REDEMPTION_REFUND", dAvail: d.price, dHeld: -d.price, refType: "redemption", refId: rid, reason: (to === "REJECTED" ? "Ditolak: " : "Dibatalkan: ") + (note || d.productName), by: u.uid, idem: "refund:" + rid });
        upd.refunded = true;
        const pr = await get([`storeProducts/${d.pid}`]); const p = pr[`storeProducts/${d.pid}`]; if (p) writes.push(wrm(`storeProducts/${d.pid}`, { stock: p.stock + 1, updatedAt: now }));
      }
      writes.push(wrm(`redemptions/${rid}`, { status: to, updatedAt: now, history: upd.history, ...(upd.refunded ? { refunded: true } : {}) })); flush(writes, w, u.uid); if (adm) audit(writes, u, "rstatus", rid, d.status + " → " + to + (note ? " | " + note : ""));
      return { ok: true, _n: d.uid !== u.uid && RN[to] ? [{ uid: d.uid, title: RN[to][0] + " • " + d.productName, body: RN[to][1], tag: "rd:" + rid + ":" + to }] : [] };
    });
  },
  // ---- admin: penyesuaian poin (alasan wajib) / reversal transaksi ----
  async adjust(u, b) {
    if (!ADMINS.includes(u.role)) throw new Err(403, "admin only");
    const uid = idp(b.uid), amt = int(b.amount, -MAXPTS, MAXPTS), reason = str(b.reason, 300), key = idemOk(b.key); if (!amt) throw new Err(400, "jumlah 0");
    return tx(async (get, writes) => {
      const pr = await get([`profiles/${uid}`]); if (!pr[`profiles/${uid}`]) throw new Err(404, "member tidak ada");
      const w = await loadW(get, [uid]); const x = await post(get, writes, w, { uid, type: "ADMIN_ADJUSTMENT", dAvail: amt, dEarned: amt > 0 ? amt : 0, refType: "admin", reason, by: u.uid, idem: "adj:" + key });
      if (!x.dup) { flush(writes, w, u.uid); audit(writes, u, "adjust", uid, amt + " | " + reason); } return { ok: true, dup: x.dup, _n: !x.dup && amt > 0 ? [{ uid, title: "Poin masuk +" + amt, body: reason.slice(0, 100), tag: "pt:" + key }] : [] };
    });
  },
  async reverse(u, b) {
    if (!ADMINS.includes(u.role)) throw new Err(403, "admin only"); const id = idp(b.txId), reason = str(b.reason, 300);
    return tx(async (get, writes) => {
      const r = await get([`pointLedger/${id}`]), t = r[`pointLedger/${id}`]; if (!t) throw new Err(404, "transaksi tidak ada");
      if (["REVERSAL", "REDEMPTION_HOLD", "REDEMPTION_COMPLETED", "REDEMPTION_REFUND"].includes(t.type)) throw new Err(409, "jenis ini tidak bisa di-reversal (gunakan status redemption)");
      const w = await loadW(get, [t.uid]); const x = await post(get, writes, w, { uid: t.uid, type: "REVERSAL", dAvail: -t.dAvail, dEarned: -(t.dEarned || 0), refType: "ledger", refId: id, relatesTo: id, reason, by: u.uid, idem: "rev:" + id });
      if (!x.dup) {
        if (t.type === "TRADE_REWARD") {   // v36: skor kompetisi bulanan ikut dikoreksi (saldo lifetime dikoreksi lewat ledger di atas)
          const mp = `monthlyScores/${String(t.refId || "").split(":")[0]}_${t.uid}`, ms = (await get([mp]))[mp];
          if (ms) writes.push(wrm(mp, { points: Math.max(0, (ms.points || 0) - (t.dEarned || 0)), updatedAt: new Date() }));
        }
        flush(writes, w, u.uid); audit(writes, u, "reverse", id, reason);
      } return { ok: true, dup: x.dup };
    });
  },
  // ---- admin: kelola produk (harga & stok hanya lewat backend) ----
  async product(u, b) {
    if (!ADMINS.includes(u.role)) throw new Err(403, "admin only");
    const pid = b.pid ? idp(b.pid) : "P" + crypto.randomBytes(8).toString("hex");
    const f = { name: str(b.name, 80), desc: str(b.desc, 400, false), image: str(b.image, 400, false), category: str(b.category, 40, false), terms: str(b.terms, 400, false), price: int(b.price, 1, MAXPTS), stock: int(b.stock, 0, 100000), perUser: int(b.perUser || 0, 0, 1000), active: !!b.active };
    if (f.image && !/^https:\/\//.test(f.image)) throw new Err(400, "gambar harus https");
    return tx(async (get, writes) => { writes.push(wr(`storeProducts/${pid}`, { ...f, updatedAt: new Date(), updatedBy: u.uid })); audit(writes, u, "product", pid, f.name + " | harga " + f.price + " stok " + f.stock + " aktif " + f.active); return { ok: true, pid }; });
  },
  // ======== v36: POIN BERBASIS LOT — 0,01 lot closed valid = 0,5 poin (1 lot = 50 poin) ========
  // Volume disimpan sebagai bilangan bulat milli-lot (0,001 lot); tidak pernah dibulatkan ke atas. Sisa < 0,01 lot disimpan (volumeAccum.remMilli)
  // dan digabung dengan transaksi berikutnya pada bulan (Asia/Jakarta) yang sama. Poin terbit HANYA setelah admin menyetujui batch impor.
  async linkXm(u, b) {   // admin: hubungkan XM Account ID ke member (satu XM ID hanya boleh milik satu member)
    if (!ADMINS.includes(u.role)) throw new Err(403, "admin only"); const uid = idp(b.uid), xm = idp(b.xmId);
    return tx(async (get, writes) => {
      const P = [`profiles/${uid}`, `xmLinks/${xm}`], r = await get(P);
      if (!r[P[0]]) throw new Err(404, "member tidak ada");
      if (r[P[1]]) { if (r[P[1]].uid === uid) return { ok: true, dup: true }; throw new Err(409, "XM ID sudah terhubung ke member lain"); }
      writes.push(wr(P[1], { xmId: xm, uid, by: u.uid, createdAt: new Date() }, true)); audit(writes, u, "linkXm", xm, "→ " + uid); return { ok: true };
    });
  },
  async tradeImport(u, b) {   // admin: impor baris transaksi (maks 80/panggilan) ke batch PENDING. Belum ada poin yang terbit.
    if (!ADMINS.includes(u.role)) throw new Err(403, "admin only");
    const rows = Array.isArray(b.rows) ? b.rows : null; if (!rows || !rows.length || rows.length > MAX_ROWS) throw new Err(400, `rows harus 1–${MAX_ROWS} per panggilan`);
    const bid = b.batch ? idp(b.batch) : "B" + crypto.createHash("sha256").update(idemOk(b.key)).digest("hex").slice(0, 30), note = str(b.note, 200, false), nowMs = Date.now();
    const seen = new Set(), clean = [], errs = []; let invalid = 0, dupFile = 0;
    rows.forEach((x, i) => {
      const bad = m => { invalid++; if (errs.length < 20) errs.push({ row: i + 1, error: m }); };
      if (!x || typeof x !== "object") return bad("baris tidak valid");
      const txId = String(x.txId == null ? "" : x.txId).trim(); if (!TXID_RE.test(txId)) return bad("txId tidak valid");
      if (seen.has(txId)) { dupFile++; return; } seen.add(txId);
      if (!GOLD_RE.test(String(x.symbol || "").trim().toUpperCase())) return bad("simbol bukan Gold/XAUUSD");
      const milli = parseMilli(x.lots); if (!milli) return bad("lot tidak valid");
      if (x.status != null && String(x.status).trim().toLowerCase() !== "closed") return bad("transaksi belum closed");
      const ts = Date.parse(x.closedAt); if (!x.closedAt || !Number.isFinite(ts) || ts > nowMs + 300000 || ts < Date.UTC(2020, 0, 1)) return bad("closedAt tidak valid");
      const xm = String(x.xmId == null ? "" : x.xmId).trim(); if (!/^[A-Za-z0-9_-]{1,40}$/.test(xm)) return bad("xmId tidak valid");
      clean.push({ i, txId, sym: String(x.symbol).trim().toUpperCase(), milli, ts, xm });
    });
    return tx(async (get, writes) => {
      const bp = `tradeBatches/${bid}`, rp = clean.map(c => rowId(c.txId)).map(id => `tradeRows/${id}`), lk = [...new Set(clean.map(c => c.xm))].map(x => `xmLinks/${x}`);
      const r = await get([bp, ...rp, ...lk]), bt = r[bp]; if (bt && bt.status !== "PENDING") throw new Err(409, "batch sudah ditutup");
      const now = new Date(), er = errs.slice(); let valid = 0, unmatched = 0, dup = dupFile, milli = 0;
      clean.forEach((c, j) => {
        const link = r[`xmLinks/${c.xm}`]; if (!link) { unmatched++; if (er.length < 20) er.push({ row: c.i + 1, error: "XM ID belum terhubung ke member" }); return; }
        const ex = r[rp[j]]; if (ex && ex.state !== "REJECTED") { dup++; return; }
        valid++; milli += c.milli;
        writes.push(wr(rp[j], { id: rp[j].slice(10), txId: c.txId, batchId: bid, uid: link.uid, xmId: c.xm, symbol: c.sym, milli: c.milli, closedAt: new Date(c.ts), period: jakartaPeriod(c.ts), state: "PENDING", createdAt: now }, !ex));
      });
      if (valid) {
        const d = { id: bid, status: "PENDING", rows: (bt ? bt.rows || 0 : 0) + valid, milli: (bt ? bt.milli || 0 : 0) + milli, approvedRows: bt ? bt.approvedRows || 0 : 0, note: note || (bt ? bt.note || "" : ""), updatedAt: now };
        writes.push(bt ? wrm(bp, d) : wr(bp, { ...d, by: u.uid, createdAt: now }, true)); audit(writes, u, "tradeImport", bid, `+${valid} baris, ${milli / 1000} lot`);
      }
      return { ok: true, batch: valid || bt ? bid : null, valid, invalid, unmatched, duplicate: dup, lots: milli / 1000, errors: er };
    });
  },
  async tradeApprove(u, b) {   // admin: setujui batch → poin terbit. Diproses maks 80 baris/panggilan (ulangi sampai remaining = 0); tiap baris hanya bisa dihitung sekali.
    if (!ADMINS.includes(u.role)) throw new Err(403, "admin only"); const bid = idp(b.batch);
    return tx(async (get, writes, q) => {
      const bp = `tradeBatches/${bid}`, r = await get([bp]), bt = r[bp]; if (!bt) throw new Err(404, "batch tidak ada");
      if (bt.status === "APPROVED") return { ok: true, dup: true, issued: 0, remaining: 0, _n: [] }; if (bt.status !== "PENDING") throw new Err(409, "batch tidak bisa disetujui");
      const all = (await q("tradeRows", "batchId", bid)).filter(x => x.state === "PENDING").sort((x, y) => x.id < y.id ? -1 : 1), take = all.slice(0, MAX_ROWS);
      if (!take.length) throw new Err(409, "tidak ada baris pending");
      const g = {}; take.forEach(x => { const k = x.period + "|" + x.uid; (g[k] = g[k] || { period: x.period, uid: x.uid, milli: 0, first: x.id }).milli += x.milli; });
      const groups = Object.values(g), uids = [...new Set(groups.map(x => x.uid))], P = [];
      groups.forEach(x => P.push(`volumeAccum/${x.period}_${x.uid}`, `monthlyScores/${x.period}_${x.uid}`)); uids.forEach(id => P.push(`profiles/${id}`));
      const rr = await get(P), w = await loadW(get, uids), now = new Date(), _n = []; let issued = 0;
      for (const x of groups) {
        const ap = `volumeAccum/${x.period}_${x.uid}`, mp = `monthlyScores/${x.period}_${x.uid}`, acc = rr[ap] || {}, ms = rr[mp] || {}, c = lotPoints(acc.remMilli || 0, x.milli);
        if (c.pts > 0) {
          const k = await post(get, writes, w, { uid: x.uid, type: "TRADE_REWARD", dAvail: c.pts, dEarned: c.pts, refType: "trade", refId: `${x.period}:${bid}`, reason: `Volume Gold ${x.period}: ${x.milli / 1000} lot`, by: u.uid, idem: `trade:${bid}:${x.period}:${x.uid}:${x.first}` });
          if (k.dup) throw new Err(409, "ledger duplikat — jalankan rekonsiliasi");
          issued += c.pts; _n.push({ uid: x.uid, title: "Poin masuk +" + c.pts, body: `Volume Gold ${x.period} sudah diverifikasi.`, tag: `tr:${bid}:${x.period}:${x.uid}:${x.first}` });
        }
        writes.push(wr(ap, { period: x.period, uid: x.uid, totalMilli: (acc.totalMilli || 0) + x.milli, remMilli: c.rem, updatedAt: now }));
        writes.push(wr(mp, { id: `${x.period}_${x.uid}`, period: x.period, uid: x.uid, name: String((rr[`profiles/${x.uid}`] || {}).name || "Member").slice(0, 30), points: (ms.points || 0) + c.pts, milli: (ms.milli || 0) + x.milli, scoredAt: c.pts > 0 ? now : (ms.scoredAt ? new Date(ms.scoredAt) : now), updatedAt: now }));
      }
      take.forEach(x => writes.push(wrm(`tradeRows/${x.id}`, { state: "APPROVED", approvedBy: u.uid, approvedAt: now })));
      const remaining = all.length - take.length;
      writes.push(wrm(bp, { status: remaining ? "PENDING" : "APPROVED", approvedRows: (bt.approvedRows || 0) + take.length, updatedAt: now, ...(remaining ? {} : { approvedBy: u.uid, approvedAt: now }) }));
      flush(writes, w, u.uid); audit(writes, u, "tradeApprove", bid, `${take.length} baris, +${issued} poin, sisa ${remaining}`);
      return { ok: true, rows: take.length, issued, remaining, _n };
    });
  },
  async tradeReject(u, b) {   // admin: tolak batch (hanya jika belum ada baris yang disetujui). Maks 80 baris/panggilan; ulangi sampai remaining = 0.
    if (!ADMINS.includes(u.role)) throw new Err(403, "admin only"); const bid = idp(b.batch), reason = str(b.reason, 300);
    return tx(async (get, writes, q) => {
      const bp = `tradeBatches/${bid}`, r = await get([bp]), bt = r[bp]; if (!bt) throw new Err(404, "batch tidak ada");
      if (bt.status === "APPROVED" || (bt.approvedRows || 0) > 0) throw new Err(409, "batch sudah (sebagian) disetujui — gunakan koreksi/reversal"); 
      const all = (await q("tradeRows", "batchId", bid)).filter(x => x.state === "PENDING").sort((x, y) => x.id < y.id ? -1 : 1), take = all.slice(0, MAX_ROWS), now = new Date();
      take.forEach(x => writes.push(wrm(`tradeRows/${x.id}`, { state: "REJECTED", rejectedBy: u.uid, rejectedAt: now })));
      writes.push(wrm(bp, { status: "REJECTED", rejectReason: reason, updatedAt: now })); if (!take.length && bt.status === "REJECTED") return { ok: true, dup: true, remaining: 0 };
      audit(writes, u, "tradeReject", bid, `${take.length} baris | ${reason}`); return { ok: true, rows: take.length, remaining: all.length - take.length };
    });
  },
  async time() { return { ok: true, now: Date.now() }; },   // v33: jam server untuk countdown (menghindari jam perangkat yang salah)
  // ---- admin: input/ubah skor peserta VERIFIED saat kompetisi Live/Verification. Idempoten per key; tiap perubahan masuk audit log ----
  async score(u, b) {
    if (!ADMINS.includes(u.role)) throw new Err(403, "admin only");
    const cid = idp(b.cid), uid = idp(b.uid), score = int(b.score, 0, 1000000000), reason = str(b.reason, 300), key = idemOk(b.key);
    return tx(async (get, writes) => {
      const P = [`competitions/${cid}`, `compEntries/${cid}_${uid}`, `compScores/${cid}_${uid}`], r = await get(P), c = r[P[0]], e = r[P[1]], s = r[P[2]];
      if (!c) throw new Err(404, "kompetisi tidak ada");
      if (!["LIVE", "VERIFICATION"].includes(c.status)) throw new Err(409, "skor hanya bisa diubah saat status Live/Verification");
      if (!e || e.status !== "VERIFIED") throw new Err(409, "peserta belum verified");
      if (s && s.lastKey === key) return { ok: true, dup: true };
      const now = new Date();
      writes.push(wr(P[2], { cid, uid, name: e.name || "Member", score, scoredAt: s && s.score === score ? new Date(s.scoredAt) : now, entryAt: e.createdAt || 0, updatedAt: now, updatedBy: u.uid, reason, lastKey: key }));
      audit(writes, u, "score", P[2], (s ? s.score : "—") + " → " + score + " | " + reason);
      return { ok: true };
    });
  },
  // ---- admin: tetapkan hasil final. PERINGKAT DIHITUNG SERVER dari compScores (klien tidak bisa mengirim rank/skor). Hanya peserta VERIFIED; wajib status Verification; reward idempoten per (kompetisi, member) ----
  async finalize(u, b) {
    if (!ADMINS.includes(u.role)) throw new Err(403, "admin only"); const cid = idp(b.cid), rewards = {};
    (Array.isArray(b.rewards) ? b.rewards.slice(0, 100) : []).forEach(x => { rewards[idp(x.uid)] = int(x.points || 0, 0, MAXPTS); });
    return tx(async (get, writes, q) => {
      const r = await get([`competitions/${cid}`]), c = r[`competitions/${cid}`];
      if (!c) throw new Err(404, "kompetisi tidak ada"); if (c.status === "CANCELLED") throw new Err(409, "kompetisi dibatalkan");
      if (c.status === "COMPLETED") return { ok: true, dup: true, ranked: 0, given: 0, skipped: 0, _n: [] };
      if (c.status !== "VERIFICATION") throw new Err(409, "ubah status kompetisi ke Verification terlebih dulu");
      const okU = new Set((await q("compEntries", "cid", cid)).filter(e => e.status === "VERIFIED").map(e => e.uid));
      const ranked = rankScores((await q("compScores", "cid", cid)).filter(s => okU.has(s.uid))).slice(0, 100);
      if (!ranked.length) throw new Err(409, "belum ada skor peserta verified");
      const inR = new Set(ranked.map(s => s.uid)), w = await loadW(get, Object.keys(rewards).filter(x => inR.has(x))); let given = 0; const _n = [], now = new Date();
      for (let i = 0; i < ranked.length; i++) {
        const s = ranked[i], rank = i + 1, pts = rewards[s.uid] || 0;
        if (pts > 0) { const x = await post(get, writes, w, { uid: s.uid, type: "COMPETITION_REWARD", dAvail: pts, dEarned: pts, refType: "competition", refId: cid, reason: `Peringkat #${rank} — ${c.title || cid}`, by: u.uid, idem: `comp:${cid}:${s.uid}` }); if (!x.dup) { given++; _n.push({ uid: s.uid, title: "Hasil final diumumkan • #" + rank, body: `Reward +${pts} poin masuk — ${c.title || "kompetisi"}`, tag: `cr:${cid}:${s.uid}` }); } }
        writes.push(wr(`compResults/${cid}_${s.uid}`, { cid, uid: s.uid, name: s.name || "Member", rank, score: s.score, points: pts, by: u.uid, createdAt: now }));
      }
      writes.push(wrm(`competitions/${cid}`, { status: "COMPLETED", finalizedAt: now, finalizedBy: u.uid })); flush(writes, w, u.uid);
      audit(writes, u, "finalize", cid, `ranked ${ranked.length}, reward ${given}`);
      return { ok: true, ranked: ranked.length, given, skipped: Object.keys(rewards).filter(x => !inR.has(x)).length, _n };
    });
  },
  // ---- admin: beri tahu peserta bahwa pendaftarannya sudah diperiksa (status dibaca dari database, bukan dari klien) ----
  async notifyEntry(u, b) {
    if (!ADMINS.includes(u.role)) throw new Err(403, "admin only"); const eid = str(b.eid, 90), r = await fs(`/compEntries/${eid}`); if (!r.ok) throw new Err(404, "tidak ada"); const e = obj(await r.json());
    if (!["VERIFIED", "REJECTED"].includes(e.status) || Date.now() - (e.reviewedAt || 0) > 600000) return { ok: true, _n: [] };
    return { ok: true, _n: [{ uid: e.uid, title: e.status === "VERIFIED" ? "Verifikasi peserta selesai" : "Pendaftaran perlu perbaikan", body: e.status === "VERIFIED" ? "XM ID kamu terverifikasi. Kamu terdaftar di kompetisi." : (e.reviewNote || "Periksa catatan admin lalu kirim ulang.").slice(0, 100), tag: `ce:${eid}:${e.status}` }] };
  },
  // ---- admin: rekonsiliasi saldo vs ledger (laporan saja; tidak mengubah/menghapus riwayat) ----
  async reconcile(u) {
    if (!ADMINS.includes(u.role)) throw new Err(403, "admin only");
    const all = async col => { const out = []; let pt = ""; do { const r = await fs(`/${col}?pageSize=300${pt ? "&pageToken=" + pt : ""}`), j = await r.json(); (j.documents || []).forEach(d => out.push(obj(d))); pt = j.nextPageToken || ""; } while (pt); return out; };
    const [led, wal, red] = await Promise.all([all("pointLedger"), all("pointWallets"), all("redemptions")]);
    const sum = {}, idem = {}, issues = [];
    led.forEach(t => { const s = sum[t.uid] || (sum[t.uid] = { available: 0, held: 0, earned: 0, spent: 0 }); s.available += t.dAvail || 0; s.held += t.dHeld || 0; s.earned += t.dEarned || 0; s.spent += t.dSpent || 0; idem[t.idem] = (idem[t.idem] || 0) + 1; });
    Object.entries(idem).forEach(([k, n]) => n > 1 && issues.push({ kind: "duplicate_idem", ref: k }));
    const wm = Object.fromEntries(wal.map(w => [w.uid, w]));
    new Set([...Object.keys(sum), ...Object.keys(wm)]).forEach(uid => { const s = sum[uid] || { available: 0, held: 0, earned: 0, spent: 0 }, w = wm[uid] || {}; ["available", "held", "earned", "spent"].forEach(k => (w[k] || 0) !== s[k] && issues.push({ kind: "balance_mismatch", uid, field: k, wallet: w[k] || 0, ledger: s[k] })); });
    const holds = new Set(led.filter(t => t.type === "REDEMPTION_HOLD").map(t => t.refId));
    red.forEach(r => !holds.has(r.id) && issues.push({ kind: "redemption_without_ledger", ref: r.id }));
    return { ok: true, ledger: led.length, wallets: wal.length, redemptions: red.length, issues };
  },
};

exports.handler = async event => {
  const out = (c, o) => ({ statusCode: c, headers: { "Content-Type": "application/json" }, body: JSON.stringify(o) });
  try {
    if (event.httpMethod !== "POST") return out(405, { error: "POST only" });
    const idt = (event.headers.authorization || "").replace(/^Bearer /, ""); if (!idt) return out(401, { error: "no token" });
    const b = JSON.parse(event.body || "{}"); if (!Object.prototype.hasOwnProperty.call(A, b.action)) return out(400, { error: "bad request" });
    const lk = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${API_KEY}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ idToken: idt }) });
    const us = ((await lk.json()).users || [])[0]; if (!lk.ok || !us || !us.emailVerified) return out(401, { error: "invalid token" });
    const pr = await fs(`/profiles/${us.localId}`), prof = pr.ok ? obj(await pr.json()) : {};   // role dari Firestore, bukan dari klien
    const u = { uid: us.localId, role: prof.role, status: prof.status };
    const res = await A[b.action](u, b), ns = res._n || []; delete res._n; await Promise.all(ns.map(notify)); return out(200, res);
  } catch (e) { return e instanceof Err ? out(e.c, { error: e.message }) : (console.error(e), out(500, { error: "server error" })); }
};
exports._t = { parseMilli, jakartaPeriod, lotPoints, rowId };
