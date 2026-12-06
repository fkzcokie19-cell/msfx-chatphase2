// MSFX AI News Predictor — logika backend (bergantung pada deps yang bisa diganti: db, fj, env, now) agar bisa diuji tanpa jaringan.
"use strict";
const E = require("./news-engine"), P = require("./news-providers");
const AUDIENCES = ["off", "internal", "vip", "all"], INTERNAL = ["FOUNDER", "ADMIN"], VIPS = ["FOUNDER", "ADMIN", "MODERATOR", "VIP", "PREMIUM"];
const CAL_TTL = 30 * 60e3, DASH_TTL = 45e3;
const WIB = ms => new Date(ms + 7 * 3600e3).toISOString().replace("T", " ").slice(0, 16);
class Err extends Error { constructor(c, m) { super(m); this.c = c; } }

function makeApi({ db, fj = P.fetchJson, env = process.env, now = Date.now }) {
  const mem = { dash: new Map(), last: new Map() };
  const cfgOf = async () => { let c = null; try { c = await db.get("appConfig/aiNews"); } catch {} const a = c && AUDIENCES.includes(c.audience) ? c.audience : "internal"; return { audience: a, updatedAt: c ? c.updatedAt || null : null }; };
  const allowed = (role, cfg) => cfg.audience === "all" ? true : cfg.audience === "vip" ? VIPS.includes(role) : cfg.audience === "internal" ? INTERNAL.includes(role) : false;
  const gate = async u => { if (u.status && u.status !== "active") throw new Err(403, "akun tidak aktif"); const cfg = await cfgOf(); if (!allowed(u.role, cfg)) throw new Err(403, cfg.audience === "off" ? "fitur dinonaktifkan" : "belum dibuka untuk akun ini"); return cfg; };
  const throttle = (uid, ms) => { const t = now(), l = mem.last.get(uid) || 0; if (t - l < ms) throw new Err(429, "terlalu sering, coba beberapa detik lagi"); mem.last.set(uid, t); if (mem.last.size > 2000) mem.last.clear(); };

  // ---------- kalender (cache persisten 30 menit supaya banyak member tidak memicu request berulang) ----------
  async function ensureCalendar(force) {
    let c = null; try { c = await db.get("newsCache/calendar"); } catch {}
    if (c && !force && now() - c.fetchedAt < CAL_TTL) return c;
    const [cal, fred] = await Promise.all([P.calendar(env, fj), P.fredSchedule(env, fj, now())]);
    let events = cal.events.slice();
    for (const f of fred.events) if (!events.some(e => e.key === f.key && Math.abs(e.ts - f.ts) < 2 * 864e5)) events.push(f);
    events.sort((a, b) => a.ts - b.ts);
    const states = { calendar: cal.state, fred: fred.state, calNote: cal.state === "error" || cal.state === "empty" ? String(cal.note || "").slice(0, 200) : "" };
    if (!events.length && c) return { ...c, stale: true, states };                          // gagal & ada cache lama -> pakai cache lama, tandai stale
    const doc = { fetchedAt: now(), events: events.slice(0, 400), states, source: cal.state === "ok" ? (env.CALENDAR_SOURCE || "calendar-provider") : null };
    try { await db.set("newsCache/calendar", doc); } catch {}
    return doc;
  }
  const pickEvent = (events, eid, t) => {
    if (eid) return events.find(e => e.id === eid) || null;
    const c = events.filter(e => e.key && !e.dateOnly && e.ts >= t - 2 * 3600e3), hi = c.filter(e => e.impact === "High");
    const rank = e => /core|ex[- ]?(food|energy)/i.test(e.title) ? 1 : 0, best = (hi.length ? hi : c).slice().sort((a, b) => a.ts - b.ts || rank(a) - rank(b))[0]; return best || events.filter(e => e.key && e.ts >= t - 864e5)[0] || null;
  };
  const refMonth = ts => { const d = new Date(ts); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() - 1); return d.toISOString().slice(0, 7); };

  async function resolveActual(ev, ind) {
    if (ev.actual && E.parseNum(ev.actual)) return { state: "ok", actual: E.parseNum(ev.actual).n, previous: null, from: ev.source || "provider kalender" };
    if (!ind || !P.BLS[ind.key] || /yoy|y\/y|annual/i.test(ev.title)) return { state: "unsupported" };   // BLS adapter hanya menghitung m/m; YoY hanya dari provider
    const r = await P.blsActual(env, fj, ind.key, refMonth(ev.ts)); return r.state === "ok" ? { ...r, from: "BLS (resmi)" } : r;
  }

  // ---------- inti: bangun view-model satu event ----------
  async function build(ev, cal) {
    const t = now(), ind = E.classify(ev.title), rel = t >= ev.ts, st = { calendar: cal.states.calendar, fred: cal.states.fred, actual: "n/a", price: "n/a", usd: "n/a", yield: "n/a" };
    let hist = []; try { hist = (await db.list("newsHistory", 300)).filter(h => h.key === ev.key); } catch {}
    // Snapshot prediksi: dibuat SEBELUM rilis, create-only. Tidak pernah ditimpa oleh data actual.
    const sid = ev.id; let snap = null; try { snap = await db.get("newsSnapshots/" + sid); } catch {}
    if (!snap && !rel && !ev.dateOnly) {
      const pn = E.preNews(ind, { forecast: ev.forecast, previous: ev.previous, source: ev.source }, hist);
      const doc = { id: sid, key: ev.key, title: ev.title, ts: ev.ts, createdAt: now(), forecast: ev.forecast, previous: ev.previous, pre: pn, predCls: pn.status === "ok" ? E.topClass(pn.probs) : null };
      try { await db.create("newsSnapshots/" + sid, doc); snap = doc; } catch { snap = null; }
    }
    const view = { id: ev.id, title: ev.title, label: ind ? ind.label : ev.title, category: ind ? ind.cat : "Lainnya", key: ev.key, ts: ev.ts, wib: WIB(ev.ts), utc: new Date(ev.ts).toISOString().slice(11, 16), impact: ev.impact, released: rel, dateOnly: !!ev.dateOnly, source: ev.source,
      previous: ev.previous, forecast: ev.forecast, forecastBy: ev.forecast ? "provider konsensus: " + (ev.source || "?") : null };
    view.pre = snap ? { ...snap.pre, snapshotAt: snap.createdAt, immutable: true } : (rel ? { status: "no_snapshot", note: "Tidak ada snapshot pra-rilis tersimpan; prediksi tidak dibuat setelah rilis (tidak ada backfill)." } : E.preNews(ind, { forecast: ev.forecast, previous: ev.previous, source: ev.source }, hist));
    view.fva = { forecast: ev.forecast, previous: ev.previous, actual: null, previousRevised: null, surprise: null };
    view.reaction = null; view.scenario = E.scenario({ ind, sur: null }); view.usd = null; view.yield = null;
    if (rel && ind && !ind.event) {
      const ac = await resolveActual(ev, ind); st.actual = ac.state;
      if (ac.state === "ok") {
        const unit = ind.unit, sur = E.surprise(ind, ev.forecast, ac.actual), rev = ac.previous !== null && ac.previous !== undefined && E.parseNum(ev.previous) ? E.revision(ind, ev.previous, E.fmtNum(ac.previous, unit)) : null;
        view.fva.actual = E.fmtNum(ac.actual, unit); view.fva.actualFrom = ac.from; view.fva.actualAt = now();
        if (rev && rev.ok && rev.changed) view.fva.previousRevised = E.fmtNum(ac.previous, unit);
        if (sur.ok) view.fva.surprise = { diff: sur.diff, text: (sur.diff >= 0 ? "+" : "−") + E.fmtNum(Math.abs(sur.diff), unit), cls: sur.cls, usd: sur.usd, gold: sur.gold, bias: E.headlineBias(sur, rev) };
        // harga
        const cs = await P.candles(env, fj, "XAU/USD", ev.ts); st.price = cs.state; const react = cs.state === "ok" ? E.reaction(cs.candles, ev.ts) : null;
        let usd = null; const eu = cs.state === "ok" ? await P.candles(env, fj, "EUR/USD", ev.ts) : { state: "skipped" }; st.usd = eu.state;
        if (eu.state === "ok") { const r = E.reaction(eu.candles, ev.ts), p = r.ok && (r.points[15] || r.points[5]); if (p) usd = { ok: true, pct: -p.pct, src: "EUR/USD (invers)" }; }
        const yl = await P.yield10(env, fj); st.yield = yl.state;
        view.usd = usd; view.yield = yl.state === "ok" ? { ok: true, bp: yl.bp, level: yl.level, date: yl.date, daily: true } : null;
        if (react && react.ok) view.reaction = { base: react.base, points: react.points, structure: react.structure || null, range5: react.range5 || null, volRatio: react.volRatio, momentum: react.momentum, path: react.path, last: react.last, candles: cs.candles.filter(c => c.t >= ev.ts - 20 * 60e3).map(c => [c.t, c.o, c.h, c.l, c.c]) };
        view.scenario = E.scenario({ ind, sur, bias: view.fva.surprise && view.fva.surprise.bias, react, usd, yld: view.yield });
        // finalisasi (history+eval) hanya setelah 60 menit penuh & data lengkap; create-only
        if (react && react.ok && react.points[60] && sur.ok && t >= ev.ts + 61 * 60e3) await finalize(ev, ind, sur, react, snap, view.scenario);
      }
    }
    const sample = hist.length;
    view.history = ind && view.fva.surprise ? E.historyStudy(ev.key, view.fva.surprise.cls, hist) : { status: "insufficient", n: sample, need: E.CFG.MIN_HISTORY_STUDY };
    view.status = st; view.builtAt = t; return view;
  }
  async function finalize(ev, ind, sur, react, snap, sc) {
    const row = { id: ev.id, key: ev.key, title: ev.title, ts: ev.ts, forecast: ev.forecast, diff: sur.diff, cls: sur.cls, ret5: react.points[5] ? react.points[5].pct : null, ret15: react.points[15] ? react.points[15].pct : null, ret60: react.points[60].pct, code: sc.code, at: now() };
    try { await db.create("newsHistory/" + ev.id, row); } catch {}
    if (snap && snap.predCls) try { await db.create("newsEvals/" + ev.id, { id: ev.id, key: ev.key, predCls: snap.predCls, actualCls: sur.cls, code: sc.code, ret60: row.ret60, at: now() }); } catch {}
  }

  async function backtestView() { let ev = []; try { ev = await db.list("newsEvals", 300); } catch {} return E.backtest(ev); }

  const actions = {
    // v40: `why` + `role` membantu diagnosis (hanya data milik pemanggil sendiri; keputusan akses TIDAK berubah). Pencocokan role tetap persis (FOUNDER/ADMIN), sama dengan Firestore Rules.
    async access(u) {
      const cfg = await cfgOf(), al = allowed(u.role, cfg), ad = INTERNAL.includes(u.role);
      const why = u.status && u.status !== "active" ? "account_inactive" : al ? "allowed" : cfg.audience === "off" ? "audience_off" : "role_not_permitted";
      return { ok: true, audience: cfg.audience, allowed: al, admin: ad, why, role: typeof u.role === "string" ? u.role.slice(0, 20) : null };
    },
    async dashboard(u, b) {
      const cfg = await gate(u); throttle(u.uid, 2000);
      if (b.demo) { if (!INTERNAL.includes(u.role)) throw new Err(403, "demo hanya internal"); return { ok: true, ...require("./news-demo").payload(now()), config: cfg }; }
      const eid = b.eid ? String(b.eid).slice(0, 40) : "", ck = "d:" + eid, hit = mem.dash.get(ck);
      if (hit && now() - hit.t < DASH_TTL) return hit.v;
      const cal = await ensureCalendar(false), upcoming = cal.events.filter(e => e.ts >= now() - 6 * 3600e3).slice(0, 40).map(e => { const i = E.classify(e.title); return { id: e.id, title: e.title, label: i ? i.label : e.title, cat: i ? i.cat : "Lainnya", ts: e.ts, wib: WIB(e.ts), dateOnly: !!e.dateOnly, impact: e.impact, previous: e.previous, forecast: e.forecast, actual: e.actual, source: e.source, state: now() >= e.ts ? "released" : "scheduled",
        data: e.dateOnly ? "jadwal saja (tanpa forecast)" : e.forecast ? "lengkap dari provider" : "forecast belum tersedia" }; });
      const ev = pickEvent(cal.events, eid, now());
      const v = { ok: true, demo: false, now: now(), config: cfg, calendar: { state: cal.states.calendar, fred: cal.states.fred, note: cal.states.calNote || "", fetchedAt: cal.fetchedAt, stale: !!cal.stale, source: cal.source || null, horizonNote: "Horizon mengikuti provider: provider kalender umumnya mencakup minggu berjalan; FRED menambah tanggal resmi hingga ±75 hari (tanpa forecast)." },
        upcoming, event: ev ? await build(ev, cal) : null, backtest: await backtestView(), sources: sourceList(env, cal) };
      mem.dash.set(ck, { t: now(), v }); if (mem.dash.size > 50) mem.dash.clear(); return v;
    },
    async setflag(u, b) {
      if (!INTERNAL.includes(u.role)) throw new Err(403, "admin only"); if (!AUDIENCES.includes(b.audience)) throw new Err(400, "audience tidak valid");
      await db.set("appConfig/aiNews", { audience: b.audience, updatedAt: now(), updatedBy: u.uid }); mem.dash.clear();
      try { await db.create("adminAudit/N" + now() + Math.random().toString(36).slice(2, 7), { action: "aiNewsFlag", ref: "aiNews", by: u.uid, role: u.role, detail: "audience=" + b.audience, at: new Date(now()) }); } catch {}
      return { ok: true, audience: b.audience };
    },
    async refresh(u) { if (!INTERNAL.includes(u.role)) throw new Err(403, "admin only"); throttle("rf:" + u.uid, 60e3); mem.dash.clear(); const c = await ensureCalendar(true); return { ok: true, events: c.events.length, states: c.states }; },
  };
  const sourceList = (env, cal) => [
    { name: "Kalender ekonomi", state: cal.states.calendar, by: env.CALENDAR_SOURCE || (env.CALENDAR_URL ? "provider terkonfigurasi" : "belum dikonfigurasi") },
    { name: "Jadwal resmi (FRED)", state: cal.states.fred, by: "St. Louis Fed FRED" },
    { name: "Actual (BLS/provider)", state: env.BLS_API_KEY ? "key ada" : "tanpa key (kuota publik kecil)", by: "BLS" },
    { name: "Harga XAUUSD", state: env.TWELVEDATA_KEY ? "key ada" : "unconfigured", by: "Twelve Data" },
    { name: "Yield 10Y (harian)", state: env.FRED_API_KEY ? "key ada" : "unconfigured", by: "FRED DGS10" }];
  // dipanggil scheduler: buat snapshot menjelang rilis & finalisasi setelah rilis tanpa menunggu member membuka dashboard
  async function tick() {
    const cal = await ensureCalendar(false), t = now(), out = { snap: 0, final: 0 };
    for (const ev of cal.events.filter(e => e.key && !e.dateOnly && e.ts > t - 3 * 3600e3 && e.ts < t + 24 * 3600e3)) { const v = await build(ev, cal); if (v.pre && v.pre.immutable) out.snap++; if (t >= ev.ts + 61 * 60e3 && v.scenario && v.scenario.code !== "NO_TRADE") out.final++; }
    return out;
  }
  return { actions, tick, cfgOf, allowed, ensureCalendar, build, Err };
}
module.exports = { makeApi, AUDIENCES, WIB };
