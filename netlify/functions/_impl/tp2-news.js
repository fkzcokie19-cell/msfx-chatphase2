'use strict';
/**
 * GET /.netlify/functions/news?topic=forex&limit=12
 *
 * Mengganti DUA hal buruk di file asli:
 *  1. fetch langsung browser → finnhub.io dengan FINNHUB_KEY terekspos.
 *  2. fetch browser → api.allorigins.win (CORS proxy publik pihak ketiga)
 *     untuk Google News RSS. Sekarang RSS diambil server-side, jadi tidak
 *     ada ketergantungan ke proxy pihak ketiga yang tidak kita kontrol.
 *
 * Yang TIDAK dilakukan (DIRECTIVE §15):
 *  - tidak ada headline karangan / fallback statis yang ditulis sendiri;
 *  - item tanpa timestamp publikasi yang valid DIBUANG, bukan diberi
 *    timestamp tebakan;
 *  - kalau semua sumber gagal → ok:false, UI menampilkan UNAVAILABLE.
 *
 * Hanya mengambil judul + link + sumber + waktu publikasi (headline &
 * tautan ke sumber asli), tidak menyalin isi artikel.
 */

const { fetchJson, fetchText } = require('../_lib/http');
const { withCache } = require('../_lib/cache');
const { ok, fail, guard } = require('../_lib/respond');

const TTL_MS = 3 * 60 * 1000;

const TOPICS = {
  forex: { finnhub: 'forex', rss: 'forex OR XAUUSD OR "US dollar" OR gold price' },
  general: { finnhub: 'general', rss: 'markets OR "Federal Reserve" OR inflation' },
  crypto: { finnhub: 'crypto', rss: 'bitcoin OR ethereum OR crypto market' },
  merger: { finnhub: 'merger', rss: 'merger acquisition markets' },
  gold: { finnhub: 'forex', rss: 'gold price OR XAU OR bullion' },
  macro: { finnhub: 'general', rss: 'CPI OR FOMC OR "nonfarm payrolls" OR PCE OR ECB' },
};

function stripTags(s) {
  return String(s == null ? '' : s)
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/[<>]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function safeUrl(u) {
  try {
    const url = new URL(String(u || ''));
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
    return url.href;
  } catch (e) {
    return null;
  }
}

function validTs(x) {
  const t = typeof x === 'number' ? x : Date.parse(String(x));
  if (!Number.isFinite(t) || t <= 0) return null;
  // buang timestamp yang jelas ngawur (lebih dari 2 hari di masa depan)
  if (t > Date.now() + 2 * 86400000) return null;
  return new Date(t).toISOString();
}

async function fromFinnhub(topic, limit, apiKey) {
  const cat = (TOPICS[topic] || TOPICS.general).finnhub;
  const url = `https://finnhub.io/api/v1/news?category=${encodeURIComponent(cat)}&token=${encodeURIComponent(apiKey)}`;
  const arr = await fetchJson(url, { timeoutMs: 8000, retries: 1 });
  if (!Array.isArray(arr) || !arr.length) throw new Error('Finnhub news: respons kosong');
  return arr
    .map((it) => ({
      title: stripTags(it.headline),
      link: safeUrl(it.url),
      source: stripTags(it.source) || 'Finnhub',
      publishedAt: validTs(it.datetime ? it.datetime * 1000 : null),
      provider: 'Finnhub',
    }))
    .filter((x) => x.title && x.publishedAt)
    .slice(0, limit);
}

async function fromGoogleNewsRss(topic, limit) {
  const q = (TOPICS[topic] || TOPICS.general).rss;
  const url =
    'https://news.google.com/rss/search?q=' + encodeURIComponent(q) + '&hl=en-US&gl=US&ceid=US:en';
  const xml = await fetchText(url, {
    timeoutMs: 9000,
    retries: 1,
    headers: { 'User-Agent': 'MSFX-Terminal-Pro2/1.0 (+netlify-function)' },
  });

  const items = [];
  const re = /<item>([\s\S]*?)<\/item>/g;
  let m;
  while ((m = re.exec(xml)) && items.length < limit * 2) {
    const block = m[1];
    const pick = (tag) => {
      const r = new RegExp('<' + tag + '[^>]*>([\\s\\S]*?)</' + tag + '>', 'i').exec(block);
      return r ? r[1] : '';
    };
    const rawTitle = stripTags(pick('title'));
    // Google News memformat judul sebagai "Judul - Nama Sumber"
    const parts = rawTitle.split(' - ');
    const source = parts.length > 1 ? parts.pop().trim() : 'Google News';
    items.push({
      title: parts.join(' - ') || rawTitle,
      link: safeUrl(stripTags(pick('link'))),
      source: source || 'Google News',
      publishedAt: validTs(stripTags(pick('pubDate'))),
      provider: 'Google News RSS',
    });
  }
  const clean = items.filter((x) => x.title && x.publishedAt);
  if (!clean.length) throw new Error('Google News RSS: tidak ada item valid');
  return clean.slice(0, limit);
}

/** Dedup berdasarkan kemiripan judul (Jaccard token), sama seperti di frontend. */
function dedupe(list) {
  const STOP = new Set(['the', 'and', 'for', 'with', 'from', 'that', 'this', 'after', 'over', 'says', 'will', 'into', 'about']);
  const toks = (t) =>
    new Set(
      String(t)
        .toLowerCase()
        .replace(/[^a-z0-9 ]/g, ' ')
        .split(/\s+/)
        .filter((w) => w.length > 3 && !STOP.has(w))
    );
  const out = [];
  for (const it of list) {
    const a = toks(it.title);
    const dup = out.find((o) => {
      const b = toks(o.title);
      let inter = 0;
      a.forEach((x) => { if (b.has(x)) inter++; });
      const union = a.size + b.size - inter || 1;
      return inter / union >= 0.55;
    });
    if (dup) {
      if (!dup.alsoReportedBy) dup.alsoReportedBy = [];
      if (dup.source !== it.source && !dup.alsoReportedBy.includes(it.source)) {
        dup.alsoReportedBy.push(it.source);
      }
    } else {
      out.push(it);
    }
  }
  return out;
}

const handler = async (event) => {
  const qs = event.queryStringParameters || {};
  const topic = String(qs.topic || 'forex').toLowerCase();
  const limit = Math.min(30, Math.max(1, parseInt(qs.limit || '12', 10) || 12));
  if (!TOPICS[topic]) {
    return fail(event, 400, `Topic "${topic}" tidak dikenal.`, { allowed: Object.keys(TOPICS) });
  }

  const apiKey = process.env.FINNHUB_API_KEY;
  const errors = {};

  let result;
  try {
    result = await withCache(
      `news:${topic}:${limit}`,
      TTL_MS,
      async () => {
        const collected = [];
        if (apiKey) {
          try {
            collected.push(...(await fromFinnhub(topic, limit, apiKey)));
          } catch (e) {
            errors.finnhub = e.message;
          }
        } else {
          errors.finnhub = 'FINNHUB_API_KEY belum diset';
        }
        try {
          collected.push(...(await fromGoogleNewsRss(topic, limit)));
        } catch (e) {
          errors.googleNewsRss = e.message;
        }
        if (!collected.length) {
          const err = new Error('Semua sumber berita gagal: ' + JSON.stringify(errors));
          err.allFailed = true;
          throw err;
        }
        const merged = dedupe(collected).sort(
          (a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt)
        );
        return { items: merged.slice(0, limit), sourceErrors: errors };
      },
      30 * 60 * 1000
    );
  } catch (err) {
    return fail(event, 502, err, { dataStatus: 'UNAVAILABLE', sourceErrors: errors });
  }

  const v = result.value;
  return ok(
    event,
    {
      topic,
      count: v.items.length,
      items: v.items,
      providers: [...new Set(v.items.map((i) => i.provider))],
      sourceErrors: v.sourceErrors,
      dataStatus: result.stale ? 'STALE' : 'LIVE FEED',
      note: 'Hanya headline + tautan ke sumber asli. Tidak ada headline yang dibuat sendiri.',
    },
    { cached: result.cached, ageMs: result.ageMs, stale: result.stale, ttlMs: TTL_MS }
  );
};

exports.handler = guard(handler, { requireAuth: true, requireFeature: 'news_feed', capacity: 20, refillPerSec: 0.3 });
exports._internal = { stripTags, safeUrl, validTs, dedupe, TOPICS };
