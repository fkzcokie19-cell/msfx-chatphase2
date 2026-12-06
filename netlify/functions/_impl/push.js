// MSFX push sender (Netlify Function, tanpa dependency, tanpa Blaze). v48: kind "mention" (push khusus member yang di-@mention di room; penerima dari field mentions pesan yang DIBACA SERVER, bukan dari klien).
const crypto = require("crypto");
// Normalisasi PEM: private key yang kehilangan baris barunya saat disalin
// tetap bisa dipakai. Lihat netlify/lib/pem.js.
const PEM = require("../../lib/pem.js");
const PID = "msfx-community", API_KEY = "AIzaSyA8FyxQToOsh5qcP2XI2Xj6gtCR-vWW-a4";
const FS = `https://firestore.googleapis.com/v1/projects/${PID}/databases/(default)/documents`;
const STAFF = ["ADMIN", "ANALYST", "FOUNDER"], POSTERS = ["ADMIN", "MODERATOR", "FOUNDER"],
  ROOM_PUSH = { umum: ["🌐", "Diskusi Umum"], general: ["👑", "Diskusi Eksklusif"], profit: ["💰", "Pamer Profit Member MSFX"], gold: ["🥇", "Gold / XAUUSD"], forex: ["💱", "Forex"], fundamental: ["📰", "Fundamental & News"], setup: ["📈", "Market Setup"],
    announcement: ["📢", "MSFX Announcement"], journal: ["📓", "Jurnal Trading"], astro: ["🔮", "Astrology Signal"], lunar: ["🌙", "Lunar Cycle"],
    research: ["🔬", "Research"], calendar: ["🗓️", "Economic Calendar"], brief: ["🌅", "Daily Market Brief"], yinyang: ["☯️", "YinYang Signal"] },
  STAFF_ONLY = ["announcement", "journal", "astro", "lunar", "calendar", "brief", "yinyang"], CHAT_GAP = 5000,   // room obrolan: maks. 1 push per room per 5 detik (anti-banjir, tetap terasa instan)
  VOICE_ROOMS = { umum: "Diskusi Umum", general: "Diskusi Eksklusif", gold: "Gold / XAUUSD", forex: "Forex", fundamental: "Fundamental & News" }, ST = { TP1: "TP1 HIT", TP2: "TP2 HIT", TP3: "TP3 HIT", SL: "STOP LOSS HIT", CANCELLED: "Setup cancelled.", ACTIVE: "Setup ACTIVE" };
const MENT_ID = /^[A-Za-z0-9]{20,40}$/;   // v48: UID Firebase Auth
const mentionIds = (m, self) => Array.isArray(m.mentions) ? [...new Set(m.mentions.filter(x => typeof x === "string" && MENT_ID.test(x) && x !== self))].slice(0, 5) : [];
const b64 = o => Buffer.from(typeof o === "string" ? o : JSON.stringify(o)).toString("base64url");
let cache = { t: "", exp: 0 }, statsCache = { b: "", exp: 0 }, tokCache = { l: [], exp: 0 };
async function accessToken() {
  if (cache.exp > Date.now() + 60000) return cache.t;
  const sa = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT), now = Math.floor(Date.now() / 1000);
  const un = b64({ alg: "RS256", typ: "JWT" }) + "." + b64({ iss: sa.client_email, scope: "https://www.googleapis.com/auth/cloud-platform", aud: "https://oauth2.googleapis.com/token", iat: now, exp: now + 3600 });
  const sig = crypto.createSign("RSA-SHA256").update(un).sign(PEM.normalizePrivateKey(sa.private_key), "base64url");
  const r = await fetch("https://oauth2.googleapis.com/token", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: un + "." + sig }) });
  const j = await r.json(); if (!r.ok) throw new Error("oauth " + JSON.stringify(j));
  cache = { t: j.access_token, exp: Date.now() + j.expires_in * 1000 }; return cache.t;
}
const fs = async (path, o = {}) => fetch(FS + path, { ...o, headers: { Authorization: "Bearer " + await accessToken(), "Content-Type": "application/json" } });
const val = f => !f ? undefined : "stringValue" in f ? f.stringValue : "integerValue" in f ? +f.integerValue : "doubleValue" in f ? f.doubleValue : "booleanValue" in f ? f.booleanValue : "timestampValue" in f ? Date.parse(f.timestampValue) : "mapValue" in f ? obj(f.mapValue) : "arrayValue" in f ? (f.arrayValue.values || []).map(val) : undefined;
const obj = d => Object.fromEntries(Object.entries(d.fields || {}).map(([k, v]) => [k, val(v)]));
const fm = v => Number(v).toLocaleString("en-US", { maximumFractionDigits: 5 });

exports.handler = async event => {
  const out = (c, m) => ({ statusCode: c, body: m });
  try {
    if (event.httpMethod !== "POST") return out(405, "POST only");
    const idt = (event.headers.authorization || "").replace(/^Bearer /, ""); if (!idt) return out(401, "no token");
    const { setupId, kind, room, mid, cid } = JSON.parse(event.body || "{}"), isSetup = kind === "new" || kind === "status";
    if (!["new", "status", "room", "mention", "voice", "dm", "test", "stats", "call"].includes(kind)) return out(400, "bad request");
    if (isSetup && !/^[A-Za-z0-9]{10,40}$/.test(setupId || "")) return out(400, "bad request");
    // 1) verifikasi identitas dari ID token Firebase
    let cuid = ""; try { cuid = JSON.parse(Buffer.from(idt.split(".")[1], "base64url").toString()).user_id || ""; } catch {}
    const lkP = fetch(`https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${API_KEY}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ idToken: idt }) }),
      prP = cuid ? fs(`/profiles/${cuid}`).catch(() => null) : null;   // dibaca paralel; hasilnya dipakai hanya jika uid terbukti cocok dengan token yang terverifikasi
    const lk = await lkP;
    const u = ((await lk.json()).users || [])[0]; if (!lk.ok || !u || !u.emailVerified) return out(401, "invalid token");
    // 2) role dibaca dari Firestore (bukan dari klien)
    const pr = prP && cuid === u.localId ? await prP : await fs(`/profiles/${u.localId}`); const prof = pr && pr.ok ? obj(await pr.json()) : {}, role = prof.role;
    if (kind === "stats") {   // jumlah member dihitung di server (tidak bergantung pada SDK di HP); cache 30 dtk
      if (statsCache.exp > Date.now()) return out(200, statsCache.b);
      const r = await fs(":runAggregationQuery", { method: "POST", body: JSON.stringify({ structuredAggregationQuery: { structuredQuery: { from: [{ collectionId: "profiles" }] }, aggregations: [{ alias: "n", count: {} }] } }) });
      const j = await r.json(); if (!r.ok) return out(500, "stats failed " + JSON.stringify(j).slice(0, 200));
      const n = +((((j[0] || {}).result || {}).aggregateFields || {}).n || {}).integerValue || 0, b = JSON.stringify({ members: n });
      statsCache = { b, exp: Date.now() + 30000 }; return out(200, b);
    }
    if (isSetup && !STAFF.includes(role)) return out(403, "not staff");
    // 3) isi alert diambil dari database (setup / pesan room / peer call), bukan dari klien
    let x = {}, key, need, urgent = false, data, dmTo, dmHide, dmAt = 0, mTo = [], mSkip = new Set(); const dmPrev = {};
    if (isSetup) {
      const sr = await fs(`/marketSetups/${setupId}`); if (!sr.ok) return out(404, "no setup"); x = obj(await sr.json());
      if (kind === "new" && (x.uid !== u.localId || Date.now() - (x.createdAt || 0) > 600000)) return out(403, "not allowed");
      if (kind === "status" && !ST[x.status]) return out(200, "skip");
      key = `${setupId}_${kind}_${kind === "new" ? "" : x.status}`;
    } else if (kind === "room") {
      if (!ROOM_PUSH[room] || !/^[A-Za-z0-9]{10,40}$/.test(mid || "")) return out(400, "bad request");
      if (STAFF_ONLY.includes(room) && !POSTERS.includes(role)) return out(403, "not staff");
      const mr = await fs(`/rooms/${room}/messages/${mid}`); if (!mr.ok) return out(404, "no message"); const m = obj(await mr.json());
      if (m.uid !== u.localId || Date.now() - (m.createdAt || 0) > 600000) return out(403, "not allowed");
      mentionIds(m, u.localId).forEach(id => mSkip.add(id));   // v48: yang di-@mention mendapat push "mention" (bukan push room biasa) agar tidak dobel
      if (m.replyTo) return out(200, "skip");
      const txt = String(m.body || "").replace(/\s+/g, " ").trim(), chat = !STAFF_ONLY.includes(room), who = String(m.name || "Member").slice(0, 30);
      key = chat ? `chat_${room}_${Math.floor(Date.now() / CHAT_GAP)}` : `room_${room}_${mid}`; need = "r_" + room;
      data = { title: `${ROOM_PUSH[room][0]} ${ROOM_PUSH[room][1]}`, body: (chat ? who + ": " : "") + (txt ? txt.slice(0, 140) + (txt.length > 140 ? "…" : "") : (m.voice ? "🎤 Voice note" : "📷 Gambar")), tag: chat ? `room:${room}` : `room:${room}:${mid}`, room };
    } else if (kind === "mention") {   // v48: hanya perangkat member yang di-@mention; daftar penerima, isi, dan pengirim diverifikasi dari database
      if (!ROOM_PUSH[room] || !/^[A-Za-z0-9]{10,40}$/.test(mid || "")) return out(400, "bad request");
      if (prof.status !== "active") return out(403, "not active");
      if (STAFF_ONLY.includes(room) && !POSTERS.includes(role)) return out(403, "not staff");
      const mr = await fs(`/rooms/${room}/messages/${mid}`); if (!mr.ok) return out(404, "no message"); const m = obj(await mr.json());
      if (m.uid !== u.localId || Date.now() - (m.createdAt || 0) > 600000) return out(403, "not allowed");
      const ids = mentionIds(m, u.localId); if (!ids.length) return out(200, "skip");
      const pf = await Promise.all(ids.map(id => fs(`/profiles/${id}`).then(async r => r.ok ? obj(await r.json()) : null).catch(() => null)));
      mTo = ids.filter((id, i) => pf[i] && pf[i].status === "active"); if (!mTo.length) return out(200, "skip");   // akun tidak ada / tidak aktif: tidak dikirimi
      const txt = String(m.body || "").replace(/\s+/g, " ").trim(), who = String(prof.name || m.name || "Member").slice(0, 30);
      key = `mention_${room}_${mid}`; need = "mention";
      data = { title: `${ROOM_PUSH[room][0]} ${who} menyebut Anda`, body: `${ROOM_PUSH[room][1]}: ` + (txt ? txt.slice(0, 120) + (txt.length > 120 ? "…" : "") : (m.voice ? "🎤 Voice note" : "📷 Gambar")), tag: `mention:${room}:${mid}`, room, mid };
    } else if (kind === "dm") {   // pesan pribadi: hanya perangkat milik lawan bicara; isi diambil dari database, bukan dari klien
      if (!/^[A-Za-z0-9]{10,40}_[A-Za-z0-9]{10,40}$/.test(cid || "") || !/^[A-Za-z0-9]{10,40}$/.test(mid || "")) return out(400, "bad request");
      if (prof.status !== "active") return out(403, "not active");
      const cr = await fs(`/conversations/${cid}`); if (!cr.ok) return out(404, "no conversation"); const cv = obj(await cr.json());
      if (!Array.isArray(cv.members) || cv.members.length !== 2 || !cv.members.includes(u.localId)) return out(403, "not allowed");
      dmTo = cv.members.find(m => m !== u.localId);
      const [mr, br] = await Promise.all([fs(`/conversations/${cid}/messages/${mid}`), fs(`/blocks/${dmTo}/users/${u.localId}`)]);
      if (br.ok) return out(200, "skip");   // penerima memblokir pengirim: tidak ada push
      if (!mr.ok) return out(404, "no message"); const m = obj(await mr.json());
      if (m.uid !== u.localId || m.deleted || Date.now() - (m.createdAt || 0) > 600000) return out(403, "not allowed");
      dmAt = m.createdAt || 0;
      const who = String(prof.name || "Member").slice(0, 30), txt = String(m.body || "").replace(/\s+/g, " ").trim();
      key = `dm_${cid}_${mid}`; need = "dm";
      data = { title: who, body: (m.fwd ? "↪ " : "") + (txt ? txt.slice(0, 100) + (txt.length > 100 ? "…" : "") : (m.type === "image" ? "📷 Foto" : m.file && /^audio\//.test(String(m.file.mime || "")) ? "🎤 Voice note" : "📎 File")), tag: `dm:${cid}`, cid };
      dmHide = { title: who, body: "Pesan baru", tag: `dm:${cid}`, cid, prio: "NORMAL" };
    } else if (kind === "call") {
      // v49: panggilan pribadi masuk. Penerima dan isi notifikasi DIAMBIL DARI
      // DATABASE — klien hanya menyebut cid, jadi tidak ada yang bisa mengirim
      // notifikasi "panggilan masuk" palsu ke orang lain.
      //
      // Catatan jujur tentang batasnya: ini notifikasi biasa, BUKAN dering.
      // Di iOS Safari/PWA tidak ada CallKit maupun VoIP push, sehingga aplikasi
      // yang tertutup tidak bisa dibangunkan untuk berdering. Notifikasi ini
      // memberi tahu bahwa seseorang menelepon; deringnya hanya terjadi bila
      // aplikasinya terbuka.
      if (!/^[A-Za-z0-9]{10,40}_[A-Za-z0-9]{10,40}$/.test(cid || "")) return out(400, "bad request");
      if (prof.status !== "active") return out(403, "not active");
      const kr = await fs(`/dmCalls/${cid}`); if (!kr.ok) return out(404, "no call");
      const k = obj(await kr.json());
      if (k.from !== u.localId) return out(403, "not allowed");            // hanya pemanggil
      if (k.status !== "ringing") return out(200, "skip");                 // sudah dijawab/berakhir
      if (Date.now() - (k.startedAt || 0) > 60000) return out(403, "not allowed");   // panggilan basi tidak boleh dipakai ulang
      dmTo = k.to;
      const br2 = await fs(`/blocks/${dmTo}/users/${u.localId}`);
      if (br2.ok) return out(200, "skip");                                 // diblokir: tidak ada notifikasi
      const who2 = String(prof.name || "Member").slice(0, 30);
      // Kunci anti-duplikat memuat waktu mulai, sehingga satu panggilan hanya
      // menghasilkan satu notifikasi walau klien mengirim ulang permintaannya.
      key = `call_${cid}_${k.startedAt || 0}`; need = "call";
      data = { title: who2, body: k.video === true ? "\uD83D\uDCF9 Panggilan video masuk" : "\uD83D\uDCDE Panggilan suara masuk", tag: `call:${cid}`, cid, kind: "call", prio: "HIGH" };
    } else if (kind === "test") {   // tes ke perangkat milik sendiri (diagnosa)
      key = `test_${u.localId}_${Math.floor(Date.now() / 10000)}`;
      data = { title: "MSFX · Tes notifikasi", body: "Notifikasi di perangkat ini berfungsi ✅", tag: "test" };
    } else {   // voice: siapa pun yang sedang di call, tapi hanya pemanggil pertama
      if (!VOICE_ROOMS[room]) return out(400, "bad request");
      const me = await fs(`/calls/${room}/peers/${u.localId}`); if (!me.ok) return out(403, "not in call");
      const mp = obj(await me.json()); if (Date.now() - (mp.ts || 0) > 90000) return out(403, "not in call");
      const pr2 = await (await fs(`/calls/${room}/peers?pageSize=50`)).json();
      if ((pr2.documents || []).some(d => d.name.split("/").pop() !== u.localId && Date.now() - (obj(d).ts || 0) < 90000)) return out(200, "skip");
      key = `voice_${room}_${Math.floor(Date.now() / 600000)}`; need = "call";
      data = { title: "🎙 Voice room aktif", body: `${String(mp.name || "Member").slice(0, 30)} memulai voice di ${VOICE_ROOMS[room]}`, tag: `voice:${room}`, room };
    }
    // 4+5) anti-duplikat (log) dan pengumpulan token penerima dijalankan bersamaan agar lebih cepat
    if (isSetup) { urgent = x.priority === "URGENT"; need = kind === "new" ? (urgent ? "urgent" : "setup") : "status"; }
    const allToks = async () => { if (kind !== "test" && tokCache.exp > Date.now()) return tokCache.l; const l = []; let pt = "";   // cache 45 dtk: hemat kuota baca
      do { const r = await fs(`/pushTokens?pageSize=300${pt ? "&pageToken=" + pt : ""}`), j = await r.json();
        (j.documents || []).forEach(d => { const o = obj(d); l.push({ id: d.name.split("/").pop(), uid: o.uid, p: o.prefs || {} }); });
        pt = j.nextPageToken || ""; } while (pt); tokCache = { l, exp: Date.now() + 45000 }; return l; };
    const listToks = async () => {
      if (kind === "dm" || kind === "test") {   // v19: cari token langsung per pengguna (selalu terbaru, tanpa cache) — token baru di HP langsung terpakai
        const target = kind === "dm" ? dmTo : u.localId;
        const r = await fs(":runQuery", { method: "POST", body: JSON.stringify({ structuredQuery: { from: [{ collectionId: "pushTokens" }], where: { fieldFilter: { field: { fieldPath: "uid" }, op: "EQUAL", value: { stringValue: target } } }, limit: 25 } }) });
        const j = await r.json(); if (!r.ok) throw new Error("tokens " + JSON.stringify(j).slice(0, 160));
        return (Array.isArray(j) ? j : []).filter(x => x.document).map(x => { const o = obj(x.document); return { id: x.document.name.split("/").pop(), p: o.prefs || {} }; })
          .filter(t => kind === "test" || (t.p.push !== 0 && t.p.dm !== 0)).map(t => { if (kind === "dm") dmPrev[t.id] = t.p.dmp !== 0; return t.id; }); }
      const l = await allToks(); return l.filter(t => kind === "test" ? t.uid === u.localId : kind === "dm" ? (t.uid === dmTo && t.p.push !== 0 && t.p.dm !== 0) : kind === "call" ? (t.uid === dmTo && t.p.push !== 0 && t.p.call !== 0) : kind === "mention" ? (mTo.includes(t.uid) && t.p.push !== 0 && t.p.mention !== 0) : (t.uid !== u.localId && t.p.push !== 0 && t.p[need] !== 0 && !(kind === "room" && mSkip.has(t.uid) && t.p.mention !== 0))).map(t => { if (kind === "dm") dmPrev[t.id] = t.p.dmp !== 0; return t.id; }); };
    const [cl, toks] = await Promise.all([fs(`/alertLogs?documentId=${encodeURIComponent(key)}`, { method: "POST", body: JSON.stringify({ fields: { setupId: { stringValue: setupId || key }, kind: { stringValue: kind }, by: { stringValue: u.localId }, createdAt: { timestampValue: new Date().toISOString() } } }) }), listToks()]);
    if (cl.status === 409) return out(200, "duplicate"); if (!cl.ok) return out(500, "log failed " + await cl.text());
    if (isSetup) {
    const entry = x.entryHi != null ? `${fm(x.entryLo)}–${fm(x.entryHi)}` : fm(x.entryLo);
    data = kind === "new"
      ? { title: `${urgent ? "🚨 MSFX URGENT" : "MSFX ALERT"} • ${x.symbol} ${x.side}`, body: `${x.side} setup published\nEntry ${entry}\nTP ${fm(x.tp1)} • SL ${fm(x.sl)}`, tag: setupId + ":new" }
      : { title: `MSFX UPDATE • ${x.symbol} ${x.side}`, body: ST[x.status], tag: setupId + ":" + x.status };
    Object.assign(data, { setupId, prio: x.priority || "NORMAL" }); }
    data.prio = data.prio || "NORMAL"; Object.keys(data).forEach(k => { if (data[k] === undefined) delete data[k]; });
    /* TTL panggilan sengaja 45 detik. Notifikasi "Panggilan masuk" yang baru
       sampai beberapa menit kemudian bukan membantu, melainkan membingungkan:
       penelepon sudah lama menutup. Lewat 45 detik, FCM membuangnya sendiri. */
    // 6) kirim via FCM
    const at = await accessToken(); let ok = 0, bad = 0, lastErr = "";
    for (let i = 0; i < toks.length; i += 40) await Promise.all(toks.slice(i, i + 40).map(async t => {
      const r = await fetch(`https://fcm.googleapis.com/v1/projects/${PID}/messages:send`, { method: "POST", headers: { Authorization: "Bearer " + at, "Content-Type": "application/json" }, body: JSON.stringify({ message: { token: t, data: kind === "dm" && dmPrev[t] === false ? dmHide : data, webpush: { headers: { Urgency: "high", TTL: kind === "call" ? "45" : kind === "voice" ? "300" : kind === "room" || kind === "mention" ? "900" : kind === "dm" ? "86400" : "3600" } } } }) });
      if (r.ok) ok++; else { bad++; const e = await r.text(); lastErr = e.slice(0, 220); if (/UNREGISTERED|not a valid FCM registration token/.test(e)) await fs(`/pushTokens/${encodeURIComponent(t)}`, { method: "DELETE" }); } }));
    // v19: pesan pribadi diterima FCM untuk minimal 1 perangkat penerima → tandai "terkirim" (centang 2) dari server,
    // sehingga centang tidak lagi tertahan di 1 saat aplikasi penerima sedang di latar belakang / terkunci.
    let delivered = false;
    if (kind === "dm" && ok > 0) { try { const dt = new Date(Math.max(Date.now(), dmAt + 1)).toISOString();
      const pr3 = await fs(`/conversations/${cid}?currentDocument.exists=true&updateMask.fieldPaths=${encodeURIComponent("deliveredAt.`" + dmTo + "`")}`, { method: "PATCH", body: JSON.stringify({ fields: { deliveredAt: { mapValue: { fields: { [dmTo]: { timestampValue: dt } } } } } }) });
      delivered = pr3.ok; } catch {} }
    await fs(`/alertLogs/${encodeURIComponent(key)}?updateMask.fieldPaths=recipients&updateMask.fieldPaths=success&updateMask.fieldPaths=failure`, { method: "PATCH", body: JSON.stringify({ fields: { recipients: { integerValue: String(toks.length) }, success: { integerValue: String(ok) }, failure: { integerValue: String(bad) } } }) });
    return out(200, JSON.stringify({ devices: toks.length, sent: ok, failed: bad, delivered: kind === "dm" ? delivered : undefined, error: lastErr || undefined }));
  } catch (e) { return out(500, String(e.message || e).slice(0, 300)); }
};
