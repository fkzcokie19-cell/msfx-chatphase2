'use strict';
/**
 * Response helper + rate limiter + CORS untuk semua function.
 *
 * ALLOWED_ORIGINS (env var, dipisah koma) membatasi siapa yang boleh
 * memakai proxy ini dari browser. Kalau tidak diset, default-nya
 * same-origin saja (tidak ada header CORS) — jadi function ini TIDAK
 * otomatis jadi open proxy publik untuk situs lain.
 */

const buckets = new Map(); // ip -> { tokens, last }

function rateLimit(ip, { capacity = 30, refillPerSec = 0.5 } = {}) {
  const t = Date.now();
  const b = buckets.get(ip) || { tokens: capacity, last: t };
  const elapsedSec = (t - b.last) / 1000;
  b.tokens = Math.min(capacity, b.tokens + elapsedSec * refillPerSec);
  b.last = t;
  if (b.tokens < 1) {
    buckets.set(ip, b);
    const waitSec = Math.ceil((1 - b.tokens) / refillPerSec);
    return { allowed: false, retryAfter: waitSec };
  }
  b.tokens -= 1;
  buckets.set(ip, b);
  if (buckets.size > 5000) buckets.clear(); // guard memori instance
  return { allowed: true, remaining: Math.floor(b.tokens) };
}

function clientIp(event) {
  const h = (event && event.headers) || {};
  const xff = h['x-nf-client-connection-ip'] || h['x-forwarded-for'] || '';
  return String(xff).split(',')[0].trim() || 'unknown';
}

function corsHeaders(event) {
  const allowed = String(process.env.ALLOWED_ORIGINS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  if (!allowed.length) return {};
  const origin = (event && event.headers && (event.headers.origin || event.headers.Origin)) || '';
  if (!origin || !allowed.includes(origin)) return {};
  return {
    'Access-Control-Allow-Origin': origin,
    'Vary': 'Origin',
    'Access-Control-Allow-Methods': 'GET, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
  };
}

function json(event, statusCode, body, extraHeaders = {}) {
  return {
    statusCode,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      ...corsHeaders(event),
      ...extraHeaders,
    },
    body: JSON.stringify(body),
  };
}

function ok(event, payload, { cached = false, ageMs = 0, stale = false, ttlMs = 0 } = {}) {
  return json(event, 200, {
    ok: true,
    ...payload,
    meta: {
      ...(payload.meta || {}),
      cached,
      ageSeconds: Math.round(ageMs / 1000),
      stale,
      ttlSeconds: Math.round(ttlMs / 1000),
      servedAt: new Date().toISOString(),
    },
  });
}

function fail(event, statusCode, error, extra = {}) {
  return json(event, statusCode, {
    ok: false,
    error: String(error && error.message ? error.message : error),
    ...extra,
    servedAt: new Date().toISOString(),
  });
}

/**
 * Apakah autentikasi ditegakkan? Default YA.
 *
 * `REQUIRE_AUTH=false` hanya untuk debugging lokal. Di produksi biarkan
 * kosong/true: tanpa ini, setiap endpoint data adalah proxy terbuka yang
 * bisa dipakai siapa pun di internet dengan kuota API Anda.
 */
function authRequired() {
  return String(process.env.REQUIRE_AUTH || 'true').toLowerCase() !== 'false';
}

/**
 * Wrapper standar untuk semua function:
 *   - tolak method non-GET
 *   - rate limit per IP
 *   - AUTENTIKASI (verifikasi Firebase ID token) bila `requireAuth`
 *   - OTORISASI fitur (role minimum) bila `requireFeature`
 *   - tangkap exception apa pun supaya stack trace tidak pernah bocor
 *
 * Hasil autentikasi ditempel ke `event.auth` = { uid, email, role, ... }.
 *
 * Catatan desain: autentikasi dilakukan SETELAH rate limit, supaya request
 * sampah tidak memaksa server memverifikasi tanda tangan RSA berkali-kali.
 */
function guard(handler, opts = {}) {
  const { requireAuth = false, requireFeature = null, ...limitOpts } = opts;

  return async function (event, context) {
    if (event.httpMethod === 'OPTIONS') {
      return { statusCode: 204, headers: corsHeaders(event), body: '' };
    }
    if (event.httpMethod && event.httpMethod !== 'GET') {
      return fail(event, 405, 'Method tidak diizinkan — gunakan GET.');
    }
    const ip = clientIp(event);
    const rl = rateLimit(ip, limitOpts);
    if (!rl.allowed) {
      return json(
        event,
        429,
        { ok: false, error: 'Terlalu banyak request. Coba lagi beberapa saat.' },
        { 'Retry-After': String(rl.retryAfter) }
      );
    }

    // --- autentikasi & otorisasi ---
    if ((requireAuth || requireFeature) && authRequired()) {
      // require() di dalam supaya function yang tidak butuh auth tidak ikut
      // memuat modul kripto & kebijakan.
      const { authenticate, AuthError } = require('./auth');
      const { satisfies, FEATURE_POLICY } = require('./entitlements');
      try {
        event.auth = await authenticate(event);
      } catch (err) {
        const status = err instanceof AuthError ? err.statusCode : 401;
        return json(event, status, {
          ok: false,
          error: (err && err.message) || 'Autentikasi gagal.',
          code: (err && err.code) || 'unauthenticated',
          authRequired: true,
        });
      }

      if (requireFeature) {
        const need = FEATURE_POLICY[requireFeature];
        if (!need) {
          return fail(event, 500, `Fitur "${requireFeature}" tidak ada di kebijakan entitlement.`);
        }
        if (!satisfies(event.auth.role, need)) {
          return json(event, 403, {
            ok: false,
            error: `Fitur ini memerlukan membership ${need}. Role akun Anda: ${event.auth.role}.`,
            code: 'insufficient_role',
            feature: requireFeature,
            requiredRole: need,
            currentRole: event.auth.role,
          });
        }
      }
    }

    try {
      return await handler(event, context);
    } catch (err) {
      // log tanpa secret (http.js sudah me-redact URL di pesan error)
      console.error('[msfx-fn] unhandled:', err && err.message);
      return fail(event, 502, err);
    }
  };
}

module.exports = { json, ok, fail, guard, rateLimit, clientIp, corsHeaders, authRequired };
