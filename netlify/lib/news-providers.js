// Adapter sumber data MSFX AI News Predictor. Semua fungsi menerima `env` & `fetchJson` (bisa diganti saat tes). Secret HANYA dari env (tidak pernah ke klien).
// STATUS INTEGRASI (jujur): adapter ditulis dari dokumentasi yang diketahui; BELUM diuji ke endpoint live dari lingkungan pengembangan (jaringan dibatasi).
"use strict";
const { classify, parseNum } = require("./news-engine");

async function fetchJson(url, opt = {}, ms = 8000) {
  const ac = new AbortController(), t = setTimeout(() => ac.abort(), ms);
  try { const r = await fetch(url, { ...opt, signal: ac.signal }); const txt = await r.text(); let j = null; try { j = JSON.parse(txt); } catch {}
    return { ok: r.ok, status: r.status, json: j }; }
  catch (e) { return { ok: false, status: 0, json: null, err: e.name === "AbortError" ? "timeout" : "network" }; } finally { clearTimeout(t); }
}
const hash = s => require("crypto").createHash("sha1").update(s).digest("hex").slice(0, 16);
const IMPACT = { high: "High", medium: "Medium", low: "Low", holiday: "Holiday" };

// ---- KALENDER. Aktif HANYA bila env CALENDAR_URL diisi (ketentuan layanan provider harus diperiksa pemilik). Format ForexFactory-style (title,country,date,impact,forecast,previous,actual?) atau "generic".
// Alasan gagal yang aman ditampilkan ke staf: status HTTP + pesan provider (apikey/token disamarkan, tanpa URL).
function describeErr(r) {
  if (r.err) return r.err === "timeout" ? "timeout (provider tidak merespons 8 dtk)" : "jaringan gagal";
  const j = r.json, m = j && !Array.isArray(j) && typeof j === "object" ? (j["Error Message"] || j.error || j.message || j.Message || "") : "", msg = (typeof m === "string" ? m : JSON.stringify(m)).replace(/(api[_-]?key|apikey|token)=?[^\s&"']*/gi, "$1=***").replace(/https?:\/\/\S+/g, "").replace(/\s+/g, " ").trim().slice(0, 160);
  const hint = r.status === 401 || r.status === 403 ? " — key ditolak atau endpoint tidak tersedia di paket Anda" : r.status === 404 ? " — path endpoint salah" : r.ok ? " — respons bukan daftar event (format tidak dikenali)" : "";
  return "http " + r.status + (msg ? ": " + msg : "") + hint;
}
async function calendar(env, fj = fetchJson) {
  const url = env.CALENDAR_URL; if (!url) return { state: "unconfigured", events: [], note: "CALENDAR_URL belum diisi" };
  const d = ms => new Date(ms).toISOString().slice(0, 10), fill = u => u.replace("{FROM}", d(Date.now() - 864e5)).replace("{TO}", d(Date.now() + 35 * 864e5));   // placeholder {FROM}/{TO} untuk provider yang butuh rentang tanggal (mis. FMP)
  const urls = [url, ...(env.CALENDAR_URL_2 ? [env.CALENDAR_URL_2] : [])].map(fill).map(u => env.CALENDAR_KEY && /financialmodelingprep\.com/i.test(u) && !/[?&]apikey=/i.test(u) ? u + (u.includes("?") ? "&" : "?") + "apikey=" + encodeURIComponent(env.CALENDAR_KEY) : u), headers = env.CALENDAR_KEY ? { Authorization: "Bearer " + env.CALENDAR_KEY, "X-API-Key": env.CALENDAR_KEY } : {};
  const all = []; let err = null;
  for (const u of urls) {
    const r = await fj(u, { headers }); if (r.status === 429) return { state: "rate_limited", events: all };
    if (!r.ok || !Array.isArray(r.json)) { err = describeErr(r); continue; }
    for (const x of r.json) { const e = normalizeEvent(x, env.CALENDAR_SOURCE || "calendar-provider"); if (e) all.push(e); }
  }
  if (!all.length) return { state: err ? "error" : "empty", events: [], note: err || "provider mengembalikan 0 event" };
  const seen = new Set(); return { state: "ok", events: all.filter(e => !seen.has(e.id) && seen.add(e.id)).sort((a, b) => a.ts - b.ts) };
}
// Tanggal tanpa zona waktu (mis. FMP "2025-06-06 12:30:00") dianggap UTC. Angka mentah dari provider (FMP) diberi satuan sesuai indikator (heuristik, lihat fmtRaw).
const hasTz = s => /([zZ]|[+-]\d{2}:?\d{2})$/.test(s);
function parseDate(v) { const s = String(v || "").trim(); if (!s) return NaN; return Date.parse(hasTz(s) ? s : s.replace(" ", "T") + "Z"); }
function fmtRaw(ind, v) {
  if (v === undefined || v === null || String(v).trim() === "") return null;
  if (typeof v !== "number") return String(v).trim();
  if (!ind) return String(v);
  if (ind.unit === "K") return (Math.abs(v) >= 1e4 ? v / 1e3 : v) + "K";      // 177000 (mentah) atau 177 (ribuan) -> "177K"
  if (ind.unit === "M") return (Math.abs(v) >= 1e5 ? v / 1e6 : v) + "M";
  if (ind.unit === "%") return v + "%";
  return String(v);
}
function normalizeEvent(x, source) {
  if (!x || typeof x !== "object") return null;
  const title = String(x.title || x.event || x.name || "").trim(), ts = parseDate(x.date || x.datetime || x.time), ctry = String(x.country || x.currency || "USD").toUpperCase();
  if (!title || !Number.isFinite(ts) || !["USD", "US"].includes(ctry)) return null;
  const ind = classify(title), imp = IMPACT[String(x.impact || "").toLowerCase()] || "Low";
  const fc = x.forecast !== undefined ? x.forecast : x.estimate;   // FMP memakai "estimate"
  return { id: "E" + hash(title + "|" + ts), title, key: ind ? ind.key : null, ts, impact: imp, previous: fmtRaw(ind, x.previous), forecast: fmtRaw(ind, fc), actual: fmtRaw(ind, x.actual), source };
}

// ---- Jadwal resmi FRED (hanya tanggal; tanpa forecast) untuk horizon bulan ini/depan. Butuh FRED_API_KEY.
const FRED_REL = [["CPI", 10, "cpi"], ["Employment Situation (NFP, Unemployment, AHE)", 50, "nfp"], ["PPI", 46, "ppi"], ["GDP", 53, "gdp"], ["Personal Income and Outlays (PCE)", 54, "pce"], ["Advance Retail Sales", 9, "retail"], ["JOLTS", 192, "jolts"]];
async function fredSchedule(env, fj = fetchJson, fromMs = Date.now(), days = 75) {
  if (!env.FRED_API_KEY) return { state: "unconfigured", events: [] };
  const a = new Date(fromMs).toISOString().slice(0, 10), b = new Date(fromMs + days * 864e5).toISOString().slice(0, 10), out = []; let bad = 0;
  for (const [label, id, key] of FRED_REL) {
    const r = await fj(`https://api.stlouisfed.org/fred/release/dates?release_id=${id}&realtime_start=${a}&realtime_end=${b}&include_release_dates_with_no_data=true&sort_order=asc&limit=20&file_type=json&api_key=${encodeURIComponent(env.FRED_API_KEY)}`);
    if (!r.ok || !r.json || !Array.isArray(r.json.release_dates)) { bad++; continue; }
    for (const d of r.json.release_dates) if (d.date >= a && d.date <= b) out.push({ id: "F" + hash(label + d.date), title: label, key, ts: Date.parse(d.date + "T00:00:00Z"), dateOnly: true, impact: "High", previous: null, forecast: null, actual: null, source: "FRED (jadwal resmi, hanya tanggal)" });
  }
  return { state: bad === FRED_REL.length ? "error" : "ok", events: out };
}

// ---- ACTUAL dari BLS (angka resmi). refMonth = "YYYY-MM" bulan referensi data. Mengembalikan angka dalam satuan dasar, atau null bila belum terbit.
const BLS = { nfp: { id: "CES0000000001", kind: "diff" }, unemp: { id: "LNS14000000", kind: "level" }, ahe: { id: "CES0500000003", kind: "pct" }, cpi: { id: "CUSR0000SA0", kind: "pct" }, corecpi: { id: "CUSR0000SA0L1E", kind: "pct" }, ppi: { id: "WPSFD4", kind: "pct" }, corepp: { id: "WPSFD49104", kind: "pct" } };
async function blsActual(env, fj, key, refMonth) {
  const s = BLS[key]; if (!s) return { state: "unsupported" };
  const y = +refMonth.slice(0, 4), body = { seriesid: [s.id], startyear: String(y - 1), endyear: String(y) }; if (env.BLS_API_KEY) body.registrationkey = env.BLS_API_KEY;
  const r = await fj(`https://api.bls.gov/publicAPI/${env.BLS_API_KEY ? "v2" : "v1"}/timeseries/data/`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  if (!r.ok || !r.json || r.json.status !== "REQUEST_SUCCEEDED") return { state: r.status === 429 ? "rate_limited" : "error" };
  const rows = (((r.json.Results || {}).series || [])[0] || {}).data || [], m = {};
  rows.forEach(d => { if (/^M(0[1-9]|1[0-2])$/.test(d.period) && Number.isFinite(parseFloat(d.value))) m[d.year + "-" + d.period.slice(1)] = parseFloat(d.value); });
  const prevM = mm => { const [yy, mo] = mm.split("-").map(Number); return mo === 1 ? `${yy - 1}-12` : `${yy}-${String(mo - 1).padStart(2, "0")}`; };
  const cur = m[refMonth]; if (cur === undefined) return { state: "not_released" };
  const p1 = m[prevM(refMonth)], p2 = p1 !== undefined ? m[prevM(prevM(refMonth))] : undefined;
  if (s.kind === "level") return { state: "ok", actual: cur, previous: p1 !== undefined ? p1 : null, unit: "%" };
  if (p1 === undefined) return { state: "no_prior" };
  if (s.kind === "diff") return { state: "ok", actual: Math.round((cur - p1)) * 1e3, previous: p2 !== undefined ? Math.round(p1 - p2) * 1e3 : null, unit: "K" };
  const pc = (a, b) => Math.round((a / b - 1) * 1000) / 10;
  return { state: "ok", actual: pc(cur, p1), previous: p2 !== undefined ? pc(p1, p2) : null, unit: "%" };
}

// ---- HARGA: Twelve Data time_series 1min. Butuh TWELVEDATA_KEY (env yang sama dengan ai.js).
async function candles(env, fj, symbol, relMs, minutesBefore = 40, minutesAfter = 75) {
  if (!env.TWELVEDATA_KEY) return { state: "unconfigured", candles: [] };
  const f = ms => new Date(ms).toISOString().slice(0, 19).replace("T", " "), now = Date.now();
  const q = new URLSearchParams({ symbol, interval: "1min", timezone: "UTC", outputsize: "150", order: "ASC", start_date: f(relMs - minutesBefore * 60e3), end_date: f(Math.min(now, relMs + minutesAfter * 60e3)), apikey: env.TWELVEDATA_KEY });
  const r = await fj("https://api.twelvedata.com/time_series?" + q.toString());
  if (r.status === 429 || (r.json && r.json.code === 429)) return { state: "rate_limited", candles: [] };
  if (!r.ok || !r.json || r.json.status === "error" || !Array.isArray(r.json.values)) return { state: "error", candles: [], note: r.json && r.json.message ? String(r.json.message).slice(0, 120) : (r.err || "http " + r.status) };
  const cs = r.json.values.map(v => ({ t: Date.parse(String(v.datetime).replace(" ", "T") + "Z"), o: +v.open, h: +v.high, l: +v.low, c: +v.close })).filter(c => Number.isFinite(c.t) && Number.isFinite(c.c));
  return { state: cs.length ? "ok" : "empty", candles: cs };
}
// ---- Yield 10Y (FRED DGS10, HARIAN — bukan intraday). Perubahan hari terakhir vs sebelumnya.
async function yield10(env, fj) {
  if (!env.FRED_API_KEY) return { state: "unconfigured" };
  const r = await fj(`https://api.stlouisfed.org/fred/series/observations?series_id=DGS10&sort_order=desc&limit=6&file_type=json&api_key=${encodeURIComponent(env.FRED_API_KEY)}`);
  if (!r.ok || !r.json || !Array.isArray(r.json.observations)) return { state: r.status === 429 ? "rate_limited" : "error" };
  const o = r.json.observations.filter(x => x.value !== "." && Number.isFinite(parseFloat(x.value)));
  if (o.length < 2) return { state: "empty" }; return { state: "ok", ok: true, bp: (parseFloat(o[0].value) - parseFloat(o[1].value)) * 100, level: parseFloat(o[0].value), date: o[0].date };
}
module.exports = { fetchJson, calendar, normalizeEvent, fredSchedule, blsActual, BLS, candles, yield10 };
