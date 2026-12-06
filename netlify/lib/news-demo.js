// DATA DEMO — hanya untuk menguji tampilan UI (internal). Semua angka ini FIKTIF dan diberi label DEMO di UI. Tidak dipakai untuk member biasa.
"use strict";
const E = require("./news-engine");
const REL = Date.UTC(2025, 5, 6, 12, 30);   // Jum 06 Jun 2025 12:30 UTC = 19:30 WIB (UTC+7)
function demoCandles() {
  let s = 7; const rnd = () => (s = (s * 1664525 + 1013904223) % 4294967296) / 4294967296, cs = []; let p = 2349.5;
  for (let i = -40; i < 66; i++) {
    const t = REL + i * 60e3; let drift = i < 0 ? 0.22 : i === 0 ? 0.9 : i < 3 ? -0.7 : i < 20 ? -0.28 : i < 45 ? -0.05 : 0.02; const o = p, c = o + drift + (rnd() - 0.5) * 1.1, h = Math.max(o, c) + rnd() * 0.6, l = Math.min(o, c) - rnd() * 0.6;
    cs.push([t, +o.toFixed(2), +h.toFixed(2), +l.toFixed(2), +c.toFixed(2)]); p = c;
  }
  return cs;
}
function payload(now) {
  const ind = E.classify("Non-Farm Employment Change"), cs = demoCandles(), react = E.reaction(cs.map(([t, o, h, l, c]) => ({ t, o, h, l, c })), REL);
  const hist = [...Array(16).fill({ cls: "below" }), ...Array(8).fill({ cls: "inline" })];
  const pre = E.preNews(ind, { forecast: "162K", previous: "177K", source: "DEMO" }, hist), sur = E.surprise(ind, "162K", "29K");
  const usd = { ok: true, pct: 0.18, src: "DEMO" }, yld = { ok: true, bp: 6.2, daily: true };
  const sc = E.scenario({ ind, sur, bias: sur.bias, react, usd, yld });
  const evals = [...Array(24)].map((_, i) => ({ predCls: "below", actualCls: i < 16 ? "below" : "inline", code: i % 3 === 0 ? "BUY_WATCH" : "WAIT", ret60: i % 3 === 0 ? (i % 2 ? 0.2 : -0.1) : 0 }));
  const day = new Date(REL).toISOString().slice(0, 10);
  return { demo: true, now: REL + 66 * 60e3, calendar: { state: "demo", fetchedAt: now, stale: false, source: "DEMO", horizonNote: "DEMO: data fiktif untuk uji tampilan." },
    upcoming: [["DEMO · NFP", "Non-Farm Employment Change", REL, "162K", "177K", "29K"], ["DEMO · Unemployment Rate", "Unemployment Rate", REL, "4.2%", "4.2%", "4.3%"], ["DEMO · CPI m/m", "CPI m/m", REL + 6 * 864e5, "0.3%", "0.2%", null], ["DEMO · FOMC Rate Decision", "Federal Funds Rate", REL + 12 * 864e5, "4.50%", "4.50%", null], ["DEMO · Retail Sales m/m", "Retail Sales m/m", REL + 11 * 864e5, "0.2%", "0.1%", null]]
      .map(([t, label, ts, f, p, a], i) => ({ id: "DEMO" + i, title: t, label, cat: "DEMO", ts, wib: new Date(ts + 7 * 3600e3).toISOString().replace("T", " ").slice(0, 16), dateOnly: false, impact: "High", previous: p, forecast: f, actual: a, source: "DEMO", state: a ? "released" : "scheduled", data: "DEMO" })),
    event: { id: "DEMO0", title: "Non-Farm Payrolls (NFP)", label: "NFP", category: "Ketenagakerjaan", key: "nfp", ts: REL, wib: "Jum 06 Jun 19:30", utc: "12:30", impact: "High", released: true, dateOnly: false, source: "DEMO", previous: "177K", forecast: "162K", forecastBy: "DEMO",
      pre: { ...pre, snapshotAt: REL - 3600e3, immutable: true, estimateBy: "DEMO — model statistik pada sampel FIKTIF" }, fva: { forecast: "162K", previous: "177K", actual: "29K", actualFrom: "DEMO", previousRevised: null, surprise: { diff: sur.diff, text: "−133K", cls: sur.cls, usd: sur.usd, gold: sur.gold, bias: sur.bias } },
      reaction: { base: react.base, points: react.points, structure: react.structure, range5: react.range5, volRatio: react.volRatio, momentum: react.momentum, path: react.path, last: react.last, candles: cs }, scenario: sc, usd, yield: { ...yld, level: 4.4, date: day },
      history: { status: "ok", n: 24, avgMovePct: 0.121 * 1, continuePct: 58, avgSurprise: 133e3 }, status: { calendar: "demo", fred: "demo", actual: "demo", price: "demo", usd: "demo", yield: "demo" }, builtAt: now },
    backtest: E.backtest(evals), sources: [{ name: "DEMO", state: "demo", by: "Data fiktif untuk uji UI" }] };
}
module.exports = { payload, REL };
