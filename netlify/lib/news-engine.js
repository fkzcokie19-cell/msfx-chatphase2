// MSFX AI News Predictor — engine murni (tanpa jaringan, tanpa Firestore) supaya bisa diuji.
// PRINSIP: tidak ada angka karangan. Bila data tidak cukup, hasilnya status "insufficient" — bukan perkiraan.
// Semua ambang di CFG bersifat PARAMETER AWAL yang BELUM di-backtest; ubah setelah ada data riil (lihat README-NEWS.md).
"use strict";

const CFG = {
  MIN_HISTORY_PRE: 12,      // minimal sampel historis (forecast vs actual tersimpan) untuk probabilitas pre-news
  MIN_HISTORY_STUDY: 8,     // minimal sampel untuk Historical News Study
  MIN_BACKTEST: 10,         // minimal evaluasi tersimpan untuk menampilkan akurasi / win rate
  PRICE_THR_PCT: 0.10,      // reaksi harga (%) yang dianggap bermakna pada XAUUSD
  USD_THR_PCT: 0.05,        // reaksi proxy USD (%) yang dianggap bermakna
  YIELD_THR_BP: 3,          // perubahan yield 10Y harian (bp) yang dianggap bermakna
  BIAS_GAP: 0.15,           // selisih probabilitas hawkish vs dovish minimum agar bias tidak "Neutral"
  REACT_MIN: [1, 5, 15, 30, 60],
};

// ---- Katalog indikator. tol = toleransi "in-line" (satuan dasar). pol = +1: di atas forecast = hawkish/USD+ ; -1: kebalikannya.
const IND = [
  { key: "nfp",     re: /non-?farm|nfp/i,                          label: "NFP",                 unit: "K", tol: 15e3,  pol: 1,  cat: "Ketenagakerjaan" },
  { key: "unemp",   re: /unemployment rate/i,                      label: "Unemployment Rate",   unit: "%", tol: 0.05,  pol: -1, cat: "Ketenagakerjaan" },
  { key: "ahe",     re: /average hourly earnings/i,                label: "Avg Hourly Earnings", unit: "%", tol: 0.05,  pol: 1,  cat: "Ketenagakerjaan" },
  { key: "claims",  re: /unemployment claims|jobless claims/i,     label: "Initial Jobless Claims", unit: "K", tol: 5e3, pol: -1, cat: "Ketenagakerjaan" },
  { key: "jolts",   re: /jolts/i,                                  label: "JOLTS",               unit: "M", tol: 0.1e6, pol: 1,  cat: "Ketenagakerjaan" },
  { key: "corecpi", re: /core cpi|core inflation rate/i,                               label: "Core CPI",            unit: "%", tol: 0.05,  pol: 1,  cat: "Inflasi" },
  { key: "cpi",     re: /\bcpi\b|inflation rate/i,                                label: "CPI",                 unit: "%", tol: 0.05,  pol: 1,  cat: "Inflasi" },
  { key: "corepce", re: /core pce/i,                               label: "Core PCE",            unit: "%", tol: 0.05,  pol: 1,  cat: "Inflasi" },
  { key: "pce",     re: /\bpce\b/i,                                label: "PCE",                 unit: "%", tol: 0.05,  pol: 1,  cat: "Inflasi" },
  { key: "corepp",  re: /core ppi/i,                               label: "Core PPI",            unit: "%", tol: 0.05,  pol: 1,  cat: "Inflasi" },
  { key: "ppi",     re: /\bppi\b/i,                                label: "PPI",                 unit: "%", tol: 0.05,  pol: 1,  cat: "Inflasi" },
  { key: "gdp",     re: /\bgdp\b/i,                                label: "GDP",                 unit: "%", tol: 0.1,   pol: 1,  cat: "Pertumbuhan" },
  { key: "retail",  re: /retail sales/i,                           label: "Retail Sales",        unit: "%", tol: 0.1,   pol: 1,  cat: "Pertumbuhan" },
  { key: "ism",     re: /\bism\b.*pmi|pmi.*\bism\b|ism (manufacturing|services)/i, label: "ISM PMI", unit: "", tol: 0.3, pol: 1, cat: "Pertumbuhan" },
  { key: "fomc_rate", re: /federal funds rate|fomc rate|interest rate decision/i, label: "FOMC Rate Decision", unit: "%", tol: 0, pol: 1, cat: "Bank Sentral" },
  { key: "fomc_stmt", re: /fomc statement/i,                       label: "FOMC Statement",      unit: "", tol: 0, pol: 0, cat: "Bank Sentral", event: true },
  { key: "fomc_pc", re: /fomc press conference/i,                  label: "FOMC Press Conference", unit: "", tol: 0, pol: 0, cat: "Bank Sentral", event: true },
  { key: "fomc_min", re: /fomc (meeting )?minutes/i,               label: "FOMC Minutes",        unit: "", tol: 0, pol: 0, cat: "Bank Sentral", event: true },
];
const classify = title => { const t = String(title || ""); const hit = IND.find(i => i.re.test(t)); return hit ? { ...hit } : null; };

// "162K" "1.2%" "-0.3%" "4.2M" "49.5" "<0.1%" -> { n, raw }  (n dalam satuan dasar: K=1e3, M=1e6, B=1e9). Tidak valid -> null.
function parseNum(s) {
  if (s === null || s === undefined) return null; const raw = String(s).trim(); if (!raw) return null;
  const m = /^[<>≈~]?\s*(-?\d+(?:[.,]\d+)?)\s*([KMBT%])?$/i.exec(raw.replace(/\s+/g, " ")); if (!m) return null;
  let n = parseFloat(m[1].replace(",", ".")); const u = (m[2] || "").toUpperCase();
  if (u === "K") n *= 1e3; else if (u === "M") n *= 1e6; else if (u === "B") n *= 1e9; else if (u === "T") n *= 1e12;
  return Number.isFinite(n) ? { n, raw } : null;
}
function fmtNum(n, unit) {
  if (n === null || n === undefined || !Number.isFinite(n)) return "—";
  const r = x => (Math.round(x * 100) / 100).toString();
  if (unit === "K") return r(n / 1e3) + "K"; if (unit === "M") return r(n / 1e6) + "M"; if (unit === "%") return r(n) + "%"; return r(n);
}

// ---- Surprise. Aturan per indikator: selisih mutlak actual - forecast terhadap toleransi indikator tsb.
function surprise(ind, forecast, actual) {
  const f = typeof forecast === "number" ? forecast : (parseNum(forecast) || {}).n, a = typeof actual === "number" ? actual : (parseNum(actual) || {}).n;
  if (!ind || ind.event || f === undefined || a === undefined || f === null || a === null) return { ok: false };
  const diff = a - f, cls = Math.abs(diff) <= ind.tol ? "inline" : diff > 0 ? "above" : "below";
  const sgn = cls === "inline" ? 0 : (diff > 0 ? 1 : -1) * ind.pol;          // +1 hawkish/USD+, -1 dovish/USD-
  return { ok: true, diff, cls, sgn, usd: sgn > 0 ? "USD+" : sgn < 0 ? "USD−" : "netral", gold: sgn > 0 ? "tekanan turun" : sgn < 0 ? "dukungan naik" : "netral", bias: sgn > 0 ? "Hawkish" : sgn < 0 ? "Dovish" : "Neutral" };
}
// Revisi previous: revisi searah polaritas hawkish/dovish. Bila berlawanan dengan headline -> "Mixed".
function revision(ind, prevOld, prevNew) {
  const a = parseNum(prevOld), b = parseNum(prevNew); if (!a || !b || !ind) return { ok: false };
  const d = b.n - a.n; return { ok: true, diff: d, changed: Math.abs(d) > 1e-9, sgn: Math.abs(d) <= 1e-9 ? 0 : (d > 0 ? 1 : -1) * ind.pol };
}
function headlineBias(sur, rev) {
  if (!sur || !sur.ok) return null;
  if (rev && rev.ok && rev.changed && sur.sgn !== 0 && rev.sgn !== 0 && rev.sgn !== sur.sgn) return "Mixed";
  return sur.bias;
}

// ---- Pre-news. history = [{ cls: "below|inline|above" }] dari data tersimpan MILIK KITA (bukan karangan). Tidak cukup -> insufficient.
function preNews(ind, ev, history) {
  const base = { analyzedAt: new Date().toISOString(), indicator: ind ? ind.label : null, forecast: ev.forecast ?? null, previous: ev.previous ?? null, forecastSource: ev.source || null, estimateBy: "model statistik historis internal (BUKAN konsensus)" };
  if (!ind || ind.event) return { ...base, status: "not_applicable", note: "Event non-numerik (pernyataan/konferensi pers/risalah): tidak ada forecast angka untuk diprediksi." };
  if (parseNum(ev.forecast) === null) return { ...base, status: "insufficient", reason: "forecast konsensus belum tersedia dari provider", note: "Estimasi AI tidak dibuat tanpa forecast konsensus." };
  const h = (history || []).filter(x => x && ["below", "inline", "above"].includes(x.cls)), n = h.length;
  if (n < CFG.MIN_HISTORY_PRE) return { ...base, status: "insufficient", reason: `sampel historis ${n}/${CFG.MIN_HISTORY_PRE}`, n, note: "Data historis belum cukup. Probabilitas & tingkat keyakinan sengaja tidak ditampilkan." };
  const c = { below: 0, inline: 0, above: 0 }; h.forEach(x => c[x.cls]++);
  const p = { below: (c.below + 1) / (n + 3), inline: (c.inline + 1) / (n + 3), above: (c.above + 1) / (n + 3) };   // smoothing Laplace
  const pHawk = ind.pol > 0 ? p.above : p.below, pDove = ind.pol > 0 ? p.below : p.above;
  const gap = pHawk - pDove, bias = Math.abs(gap) < CFG.BIAS_GAP ? (p.inline > 0.5 ? "Neutral" : "Mixed") : gap > 0 ? "Hawkish" : "Dovish";
  const maxP = Math.max(p.below, p.inline, p.above), sizeF = 1 - Math.exp(-n / 30), concF = Math.max(0, (maxP - 1 / 3) / (2 / 3)), conf = Math.round(100 * sizeF * concF);
  const pct = x => Math.round(x * 1000) / 10;
  return { ...base, status: "ok", n, probs: { below: pct(p.below), inline: pct(p.inline), above: pct(p.above) }, bias,
    usdImpact: bias === "Hawkish" ? "USD berpotensi menguat" : bias === "Dovish" ? "USD berpotensi melemah" : "tidak ada arah jelas",
    goldImpact: bias === "Hawkish" ? "Gold berpotensi tertekan" : bias === "Dovish" ? "Gold berpotensi didukung" : "tidak ada arah jelas",
    confidence: conf, confidenceFormula: `keyakinan = (1−e^(−n/30)) × (P_maks−1/3)/(2/3) = ${sizeF.toFixed(2)} × ${concF.toFixed(2)}`,
    supports: [`Frekuensi historis ${ind.label}: di bawah ${c.below}/${n}, sesuai ${c.inline}/${n}, di atas ${c.above}/${n}`],
    invalidates: ["Revisi besar pada previous", "Komponen rilis bertentangan dengan headline", "Kejutan dari event lain pada hari yang sama"] };
}

// ---- Reaksi harga. candles ascending [{t(ms), o,h,l,c}] interval 1 menit. relMs = waktu rilis (ms epoch).
function reaction(candles, relMs) {
  const cs = (candles || []).filter(c => c && [c.t, c.o, c.h, c.l, c.c].every(Number.isFinite)).sort((a, b) => a.t - b.t);
  const out = { ok: false, points: {}, base: null };
  const pre = cs.filter(c => c.t < relMs); if (!pre.length || !cs.some(c => c.t >= relMs)) return { ...out, reason: "belum ada candle setelah rilis" };
  const lastPre = pre[pre.length - 1]; if (relMs - lastPre.t > 3 * 60e3) return { ...out, reason: "tidak ada candle sesaat sebelum rilis" };
  const base = lastPre.c; out.base = base; out.ok = true;
  for (const m of CFG.REACT_MIN) {
    const c = cs.find(x => x.t === relMs + (m - 1) * 60e3);          // candle yang menutup di T+m menit
    out.points[m] = c ? { price: c.c, chg: c.c - base, pct: (c.c - base) / base * 100 } : null;
  }
  const post5 = cs.filter(c => c.t >= relMs && c.t < relMs + 5 * 60e3);
  if (post5.length >= 3) {
    const hi = Math.max(...post5.map(c => c.h)), lo = Math.min(...post5.map(c => c.l)); out.range5 = { hi, lo };
    const p15 = out.points[15] || out.points[5]; if (p15) out.structure = p15.price > hi ? "breakout_up" : p15.price < lo ? "breakdown" : "inside";
  }
  const av = a => a.length ? a.reduce((s, x) => s + (x.h - x.l), 0) / a.length : null;
  const pre30 = av(pre.slice(-30)), post15 = av(cs.filter(c => c.t >= relMs && c.t < relMs + 15 * 60e3));
  out.volRatio = pre30 && post15 ? post15 / pre30 : null;
  const p1 = out.points[1], p5 = out.points[5], p15 = out.points[15], p60 = out.points[60];
  out.momentum = p5 && p15 ? (Math.sign(p5.chg) === Math.sign(p15.chg) && p5.chg !== 0 ? (Math.sign(p15.chg) > 0 ? "naik" : "turun") : "campur") : null;
  out.path = p1 && p15 ? (Math.sign(p1.chg) === Math.sign(p15.chg) ? "continuation" : "reversal") : null;
  out.high = Math.max(...cs.filter(c => c.t >= relMs).map(c => c.h)); out.low = Math.min(...cs.filter(c => c.t >= relMs).map(c => c.l));
  out.last = cs[cs.length - 1];
  return out;
}

// ---- Skenario. Menolak mengubah surprise menjadi sinyal langsung: fundamental HARUS dikonfirmasi harga, USD/yield tidak boleh bertentangan.
function scenario({ ind, sur, bias, react, usd, yld }) {
  const sc = { status: "NO TRADE — INSUFFICIENT DATA", code: "NO_TRADE", fundamental: null, price: null, confirm: null, structure: null, supports: [], invalidation: [], reversalRisk: null, notes: [] };
  if (!ind || ind.event) { sc.notes.push("Event non-numerik: tidak ada penilaian angka."); return sc; }
  if (!sur || !sur.ok) { sc.notes.push("Actual atau forecast belum tersedia."); return sc; }
  sc.fundamental = `${bias || sur.bias} (${sur.cls === "inline" ? "sesuai forecast" : sur.cls === "above" ? "di atas forecast" : "di bawah forecast"}) → Gold: ${sur.gold}`;
  if (!react || !react.ok || !react.points[5]) { sc.notes.push("Data harga XAUUSD pasca-rilis belum cukup (butuh minimal candle 5 menit)."); return sc; }
  const ref = react.points[15] || react.points[5], dirP = Math.abs(ref.pct) < CFG.PRICE_THR_PCT ? 0 : Math.sign(ref.pct);
  sc.price = `${ref.pct >= 0 ? "+" : ""}${ref.pct.toFixed(2)}% pada ${react.points[15] ? "15" : "5"} menit${react.momentum ? `, momentum ${react.momentum}` : ""}${react.path ? `, ${react.path}` : ""}`;
  sc.structure = react.structure === "breakout_up" ? "harga di atas range 5 menit pertama" : react.structure === "breakdown" ? "harga di bawah range 5 menit pertama" : react.structure ? "harga masih di dalam range 5 menit pertama" : "struktur belum terbentuk";
  const goldF = -sur.sgn;                                                    // +1 mendukung naik, -1 menekan turun, 0 netral
  // konfirmasi USD (proxy intraday) & yield (harian) — bertentangan hanya jika datanya ADA
  const usdDir = usd && usd.ok && Math.abs(usd.pct) >= CFG.USD_THR_PCT ? Math.sign(usd.pct) : null, yDir = yld && yld.ok && Math.abs(yld.bp) >= CFG.YIELD_THR_BP ? Math.sign(yld.bp) : null;
  const conf = [];
  if (usd && usd.ok) conf.push(`USD (proxy ${usd.src}) ${usd.pct >= 0 ? "+" : ""}${usd.pct.toFixed(2)}%`); else conf.push("USD: data tidak tersedia");
  if (yld && yld.ok) conf.push(`yield 10Y ${yld.bp >= 0 ? "+" : ""}${yld.bp.toFixed(1)}bp (harian, bukan intraday)`); else conf.push("yield: data tidak tersedia");
  sc.confirm = conf.join(" · ");
  const usdAgainstGold = usdDir !== null && dirP !== 0 && usdDir === dirP, yAgainstGold = yDir !== null && dirP !== 0 && yDir === dirP;   // USD/yield naik biasanya menekan gold
  if (goldF === 0 || dirP === 0) {
    sc.status = "WAIT / NO CONFIRMATION"; sc.code = "WAIT";
    sc.notes.push(goldF === 0 ? "Hasil sesuai forecast: tidak ada bias fundamental yang tegas." : "Reaksi harga belum melewati ambang bermakna.");
  } else if (goldF !== dirP) {
    sc.status = "WAIT / NO CONFIRMATION"; sc.code = "WAIT";
    sc.notes.push("Fundamental dan harga BERTENTANGAN → tunggu konfirmasi. Penyebab pergerakan harga: unconfirmed" + ((usdDir !== null || yDir !== null) ? " (USD/yield mungkin faktor lain, mis. upah/inflasi)" : "") + ".");
  } else if (react.structure === "inside" || !react.structure) {
    sc.status = "WAIT / NO CONFIRMATION"; sc.code = "WAIT"; sc.notes.push("Arah searah fundamental, tetapi struktur belum konfirmasi (harga masih di dalam range awal).");
  } else if ((goldF > 0 && (usdDir === 1 || yDir === 1)) || (goldF < 0 && (usdDir === -1 || yDir === -1))) {
    sc.status = "WAIT / NO CONFIRMATION"; sc.code = "WAIT"; sc.notes.push("USD/yield bergerak melawan skenario → konflik konfirmasi.");
  } else {
    sc.code = goldF > 0 ? "BUY_WATCH" : "SELL_WATCH"; sc.status = goldF > 0 ? "BUY SETUP WATCH" : "SELL SETUP WATCH";
    sc.supports = ["Bias fundamental searah", "Reaksi harga searah dan melewati ambang", "Struktur menembus range awal", usdDir !== null || yDir !== null ? "USD/yield tidak bertentangan" : "USD/yield: tidak ada data (konfirmasi parsial)"];
    sc.notes.push("Ini skenario untuk dipantau, bukan sinyal entry. Tidak ada level entry/SL/TP.");
  }
  void usdAgainstGold; void yAgainstGold;
  if (react.range5) sc.invalidation = sc.code === "BUY_WATCH" ? [`Harga kembali menutup di bawah ${react.range5.lo.toFixed(2)} (dasar range 5 menit pertama)`, "USD/yield berbalik menguat"] : sc.code === "SELL_WATCH" ? [`Harga kembali menutup di atas ${react.range5.hi.toFixed(2)} (puncak range 5 menit pertama)`, "USD/yield berbalik melemah"] : [`Konfirmasi: close di luar range ${react.range5.lo.toFixed(2)}–${react.range5.hi.toFixed(2)} searah fundamental`];
  sc.reversalRisk = react.path === "reversal" ? "Tinggi: arah 1 menit dan 15 menit berlawanan (whipsaw)" : react.volRatio && react.volRatio > 2.5 ? "Meningkat: volatilitas pasca-rilis > 2,5× normal" : "Normal";
  return sc;
}

// ---- Studi historis & backtest dari data TERSIMPAN. Tidak cukup -> insufficient (tanpa angka).
function historyStudy(key, cls, rows) {
  const r = (rows || []).filter(x => x && x.key === key && x.cls === cls && Number.isFinite(x.ret15)), n = r.length;
  if (n < CFG.MIN_HISTORY_STUDY) return { status: "insufficient", n, need: CFG.MIN_HISTORY_STUDY };
  const avg = r.reduce((s, x) => s + Math.abs(x.ret15), 0) / n, withR = r.filter(x => Number.isFinite(x.ret5) && Number.isFinite(x.ret60) && x.ret5 !== 0), cont = withR.filter(x => Math.sign(x.ret60) === Math.sign(x.ret5)).length;
  return { status: "ok", n, avgMovePct: avg, continuePct: withR.length ? cont / withR.length * 100 : null, avgSurprise: r.reduce((s, x) => s + (x.diff || 0), 0) / n };
}
function backtest(evals) {
  const e = (evals || []).filter(x => x && x.predCls && x.actualCls), n = e.length;
  const sig = (evals || []).filter(x => x && ["BUY_WATCH", "SELL_WATCH"].includes(x.code) && Number.isFinite(x.ret60));
  const r = { n, nSignals: sig.length, minNeeded: CFG.MIN_BACKTEST };
  r.accuracy = n >= CFG.MIN_BACKTEST ? e.filter(x => x.predCls === x.actualCls).length / n * 100 : null;      // kelas prediksi tertinggi == kelas aktual
  r.dirHit = sig.length >= CFG.MIN_BACKTEST ? sig.filter(x => Math.sign(x.ret60) === (x.code === "BUY_WATCH" ? 1 : -1)).length / sig.length * 100 : null;
  r.status = r.accuracy === null && r.dirHit === null ? "insufficient" : "ok"; return r;
}
const topClass = p => p ? Object.entries({ below: p.below, inline: p.inline, above: p.above }).sort((a, b) => b[1] - a[1])[0][0] : null;

module.exports = { CFG, IND, classify, parseNum, fmtNum, surprise, revision, headlineBias, preNews, reaction, scenario, historyStudy, backtest, topClass };
