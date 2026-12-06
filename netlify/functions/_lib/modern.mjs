// Adaptor runtime: Netlify Functions modern (Request/Response) -> handler gaya Lambda.
//
// MENGAPA FILE INI ADA
// ============================================================================
// Netlify menjalankan function dengan tanda tangan `exports.handler` di
// "Lambda compatibility mode". Mode itu membawa batas AWS: TOTAL seluruh
// environment variable tidak boleh lebih dari 4096 byte. Dua service account
// Firebase RSA 2048-bit saja sudah ±3746 byte setelah dirampingkan
// seminimal mungkin, menyisakan ±350 byte untuk belasan variabel lain.
// Tidak ada susunan env var yang muat. Kejadian nyata 18 Okt 2026:
//
//     Failed to create function: invalid parameter for function creation:
//     Your environment variables exceed the 4KB limit imposed by AWS Lambda.
//
// Runtime modern Netlify tidak punya batas itu, tetapi HANYA menerima ESM
// dengan `export default` yang menerima `Request` dan mengembalikan
// `Response`. CommonJS tidak didukung.
//
// KEPUTUSAN RANCANGAN — kenapa adaptor dan bukan menulis ulang 19 function
//   Menulis ulang setiap function berarti menyentuh logika yang sudah
//   berjalan di produksi dan sudah diuji ribuan kasus: pembayaran Store,
//   poin, push, game, entitlement, bridge identitas. Risikonya tidak
//   sebanding dengan masalah yang sedang dipecahkan, yang sebenarnya hanya
//   soal BENTUK LUAR function.
//
//   Jadi logika function tidak diubah satu baris pun. Ia pindah apa adanya
//   ke `_impl/` (awalan garis bawah = Netlify tidak menganggapnya function),
//   dan setiap function hanya mendapat entri `.mjs` tipis yang memanggil
//   adaptor ini. Seluruh suite uji yang ada tetap menguji logika yang sama.
//
// YANG DISEDIAKAN — persis yang dipakai, tidak lebih
//   Pemetaan seluruh kode: event.headers (23x), event.httpMethod (14x),
//   event.body (11x), event.queryStringParameters (5x),
//   event.isBase64Encoded (2x). `event.auth` dibuat sendiri oleh guard()
//   di dalam function, bukan datang dari runtime. TIDAK ADA function yang
//   memakai `context`, jadi context diteruskan apa adanya tanpa ditiru.
'use strict';

/* Content-type yang isinya teks. Di luar daftar ini badan permintaan
   diperlakukan biner dan dikirim sebagai base64 dengan isBase64Encoded=true
   — perilaku yang sama dengan Lambda, sehingga cabang base64 di store.js dan
   game.js tetap menerima bentuk yang mereka harapkan. */
const TEXT_CT = /^(?:text\/|application\/(?:json|javascript|xml|x-www-form-urlencoded|.*\+json|.*\+xml)\b)/i;

/** Status yang menurut spesifikasi HTTP TIDAK boleh punya badan. */
const EMPTY_BODY_STATUS = new Set([204, 205, 304]);

/** Header permintaan -> objek polos berkunci huruf kecil, seperti Lambda. */
function headersToObject(headers) {
  const out = {};
  for (const [k, v] of headers) out[String(k).toLowerCase()] = v;
  return out;
}

/** Query string -> objek. Selalu objek, tidak pernah null: seluruh pemanggil
    sudah memakai idiom `event.queryStringParameters || {}`, dan objek kosong
    lebih aman daripada null bila nanti ada pemanggil yang lupa. */
function queryToObject(url) {
  const out = {};
  for (const [k, v] of url.searchParams) out[k] = v;
  return out;
}

/** Baca badan permintaan jadi { body, isBase64Encoded } seperti Lambda. */
async function readBody(request) {
  if (request.method === 'GET' || request.method === 'HEAD') {
    return { body: null, isBase64Encoded: false };
  }
  const ct = request.headers.get('content-type') || '';
  if (!ct || TEXT_CT.test(ct)) {
    const text = await request.text();
    return { body: text === '' ? null : text, isBase64Encoded: false };
  }
  const buf = Buffer.from(await request.arrayBuffer());
  if (buf.length === 0) return { body: null, isBase64Encoded: false };
  return { body: buf.toString('base64'), isBase64Encoded: true };
}

/**
 * Bungkus handler gaya Lambda menjadi handler runtime modern.
 *
 * @param {(event:object, context:object)=>Promise<{statusCode?:number,headers?:object,body?:string}>} handler
 * @returns {(request:Request, context:object)=>Promise<Response>}
 */
export function toModern(handler) {
  if (typeof handler !== 'function') {
    throw new TypeError('toModern(handler): handler wajib fungsi.');
  }

  return async function modernHandler(request, context) {
    let url;
    try {
      url = new URL(request.url);
    } catch (e) {
      url = new URL('https://invalid.local/');
    }

    const { body, isBase64Encoded } = await readBody(request);

    const event = {
      httpMethod: request.method,
      headers: headersToObject(request.headers),
      queryStringParameters: queryToObject(url),
      body,
      isBase64Encoded,
      // Disediakan karena murah dan menghindari `undefined` yang menyamar
      // sebagai bug kalau suatu saat ada kode yang memakainya.
      path: url.pathname,
      rawUrl: request.url,
      rawQuery: url.search.replace(/^\?/, ''),
    };

    let res;
    try {
      res = await handler(event, context);
    } catch (err) {
      /* Sebelumnya, handler yang melempar menghasilkan 500 dari runtime
         Netlify. Perilakunya dipertahankan, tetapi badan responsnya dibuat
         JSON yang konsisten dengan function lain — dan TIDAK memuat pesan
         error aslinya, karena pesan internal bisa memuat jalur berkas atau
         potongan konfigurasi. Detailnya hanya ke log server. */
      console.error('[modern] handler melempar:', err && err.stack ? err.stack : err);
      return new Response(
        JSON.stringify({ ok: false, code: 'internal_error', error: 'Terjadi kesalahan di server.' }),
        { status: 500, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } }
      );
    }

    if (!res || typeof res !== 'object') {
      console.error('[modern] handler tidak mengembalikan objek respons.');
      return new Response(
        JSON.stringify({ ok: false, code: 'internal_error', error: 'Terjadi kesalahan di server.' }),
        { status: 500, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } }
      );
    }

    const status = Number.isInteger(res.statusCode) ? res.statusCode : 200;
    const headers = new Headers();
    for (const [k, v] of Object.entries(res.headers || {})) {
      if (v === undefined || v === null) continue;
      headers.set(k, String(v));
    }

    if (EMPTY_BODY_STATUS.has(status)) return new Response(null, { status, headers });

    let out = res.body;
    if (out == null) out = '';
    // Badan base64 dari handler (mis. unggahan yang dipantulkan kembali)
    // dikembalikan sebagai byte, bukan sebagai teks base64.
    if (res.isBase64Encoded) out = Buffer.from(String(out), 'base64');

    return new Response(out, { status, headers });
  };
}

export default toModern;
