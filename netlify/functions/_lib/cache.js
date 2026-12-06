'use strict';
/**
 * Cache TTL + request deduplication in-memory untuk Netlify Functions.
 *
 * BATASAN YANG HARUS DIPAHAMI (jangan diklaim lebih dari ini):
 *  - Netlify Functions itu serverless. Cache ini hidup di MEMORI satu
 *    instance lambda yang sedang warm. Instance baru = cache kosong.
 *  - Jadi ini MENGURANGI jumlah hit ke provider secara signifikan pada
 *    traffic berurutan, tapi BUKAN jaminan "maksimal N request/menit"
 *    secara global. Untuk jaminan kuota lintas-instance dibutuhkan store
 *    eksternal (Netlify Blobs / Upstash / Firestore) — belum dipakai di
 *    tahap ini dan dicatat di docs/LIMITATIONS.md.
 *
 * Dedup: dua request untuk key yang sama yang datang bersamaan hanya
 * memicu SATU panggilan ke provider; yang kedua menunggu promise yang sama.
 */

const store = new Map(); // key -> { value, expiresAt, storedAt }
const inflight = new Map(); // key -> Promise
const MAX_ENTRIES = 500;

function now() {
  return Date.now();
}

// Entri dibuang kalau sudah lewat jauh dari TTL-nya (tidak berguna lagi
// bahkan sebagai fallback stale). STALE_GRACE_MS harus >= staleTtlMs
// terbesar yang dipakai function mana pun (saat ini 6 jam di intelfeed).
const STALE_GRACE_MS = 6 * 60 * 60 * 1000;

function prune() {
  const t = now();
  for (const [k, v] of store) if (v.expiresAt + STALE_GRACE_MS <= t) store.delete(k);
  if (store.size > MAX_ENTRIES) {
    // buang yang paling tua
    const sorted = [...store.entries()].sort((a, b) => a[1].storedAt - b[1].storedAt);
    for (let i = 0; i < sorted.length - MAX_ENTRIES; i++) store.delete(sorted[i][0]);
  }
}

/**
 * Ambil entri yang MASIH SEGAR. Entri kedaluwarsa TIDAK dihapus di sini —
 * sengaja — karena masih dibutuhkan sebagai fallback "stale" kalau provider
 * gagal (lihat withCache). Pembersihan diserahkan ke prune().
 */
function get(key) {
  const hit = store.get(key);
  if (!hit) return null;
  if (hit.expiresAt <= now()) return null;
  return hit;
}

function set(key, value, ttlMs) {
  store.set(key, { value, expiresAt: now() + ttlMs, storedAt: now() });
  prune();
}

/**
 * Ambil dari cache kalau masih segar, kalau tidak jalankan producer().
 * Mengembalikan { value, cached, ageMs, stale }.
 *
 * staleTtlMs (opsional): kalau producer GAGAL tapi masih ada nilai lama
 * yang umurnya < staleTtlMs, nilai lama itu dikembalikan dengan
 * stale:true — supaya UI bisa menampilkan status STALE secara jujur,
 * bukan memalsukan data baru. Kalau tidak ada nilai lama, error dilempar.
 */
async function withCache(key, ttlMs, producer, staleTtlMs = 0) {
  const hit = get(key);
  if (hit) {
    return { value: hit.value, cached: true, ageMs: now() - hit.storedAt, stale: false };
  }

  if (inflight.has(key)) {
    const value = await inflight.get(key);
    return { value, cached: true, ageMs: 0, stale: false, deduped: true };
  }

  const p = (async () => producer())();
  inflight.set(key, p);

  try {
    const value = await p;
    set(key, value, ttlMs);
    return { value, cached: false, ageMs: 0, stale: false };
  } catch (err) {
    if (staleTtlMs > 0) {
      const old = store.get(key); // sengaja baca langsung: boleh sudah expired
      if (old && now() - old.storedAt < staleTtlMs) {
        return {
          value: old.value,
          cached: true,
          ageMs: now() - old.storedAt,
          stale: true,
          error: err.message,
        };
      }
    }
    throw err;
  } finally {
    inflight.delete(key);
  }
}

function stats() {
  return { entries: store.size, inflight: inflight.size };
}

function _resetForTests() {
  store.clear();
  inflight.clear();
}

module.exports = { get, set, withCache, stats, _resetForTests };
