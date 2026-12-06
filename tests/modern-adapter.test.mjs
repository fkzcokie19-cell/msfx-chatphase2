// Uji adaptor runtime modern (netlify/functions/_lib/modern.mjs).
//
// Adaptor ini duduk di jalur SETIAP permintaan ke SETIAP function. Kalau ia
// salah menerjemahkan satu field saja, kegagalannya tidak kelihatan sebagai
// error adaptor — ia menyamar sebagai bug di function yang sudah bertahun
// berjalan benar. Karena itu yang diuji di sini bukan "adaptornya jalan",
// melainkan setiap field yang benar-benar dibaca kode produksi:
//
//     event.headers (23x)  event.httpMethod (14x)  event.body (11x)
//     event.queryStringParameters (5x)  event.isBase64Encoded (2x)
//
// Jalankan: node tests/modern-adapter.test.mjs
import { toModern } from '../netlify/functions/_lib/modern.mjs';

let pass = 0, fail = 0; const fails = [];
const ok = (c, m) => { if (c) { pass++; console.log('PASS ' + m); } else { fail++; fails.push(m); console.log('FAIL ' + m); } };

/** Tangkap event yang diterima handler lama, lalu balas respons tetap. */
function spy(res = { statusCode: 200, body: 'ok' }) {
  const seen = {};
  const fn = toModern(async (event, context) => {
    seen.event = event;
    seen.context = context;
    return typeof res === 'function' ? res(event) : res;
  });
  return { fn, seen };
}

console.log('\n====================================================================');
console.log('UJI ADAPTOR RUNTIME MODERN');
console.log('====================================================================\n');

console.log('--- A. permintaan GET ---');
{
  const { fn, seen } = spy();
  const r = await fn(new Request('https://msfx.test/.netlify/functions/tp2-quote?symbol=XAU%2FUSD&x=1', {
    headers: { 'X-Forwarded-For': '1.2.3.4', 'Origin': 'https://msfx.test' },
  }), { ip: '1.2.3.4' });

  ok(seen.event.httpMethod === 'GET', 'httpMethod GET diteruskan');
  ok(seen.event.body === null, 'GET tidak punya badan (null, bukan string kosong)');
  ok(seen.event.isBase64Encoded === false, 'GET isBase64Encoded false');
  ok(seen.event.queryStringParameters.symbol === 'XAU/USD', 'query ter-decode (%2F -> /), sesuai simbol yang diizinkan market.js');
  ok(seen.event.queryStringParameters.x === '1', 'query kedua ikut terbaca');
  ok(seen.event.headers['x-forwarded-for'] === '1.2.3.4', 'nama header diturunkan jadi huruf kecil, seperti Lambda');
  ok(seen.event.headers['origin'] === 'https://msfx.test', 'origin terbaca huruf kecil — dipakai pemeriksaan CORS respond.js');
  ok(seen.event.headers['Origin'] === undefined, 'bentuk huruf besar TIDAK ada (idiom `headers.origin || headers.Origin` tetap aman)');
  ok(r.status === 200 && (await r.text()) === 'ok', 'respons handler diteruskan apa adanya');
}

{
  const { fn, seen } = spy();
  await fn(new Request('https://msfx.test/.netlify/functions/tp2-health'), {});
  ok(typeof seen.event.queryStringParameters === 'object' && seen.event.queryStringParameters !== null,
    'tanpa query -> objek kosong, bukan null (idiom `|| {}` tetap benar, dan `.foo` tidak melempar)');
  ok(Object.keys(seen.event.queryStringParameters).length === 0, 'objek query memang kosong');
}

console.log('\n--- B. badan permintaan ---');
{
  const { fn, seen } = spy();
  const payload = JSON.stringify({ action: 'proofSubmit', n: 1 });
  await fn(new Request('https://msfx.test/.netlify/functions/store', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: payload,
  }), {});
  ok(seen.event.httpMethod === 'POST', 'httpMethod POST diteruskan');
  ok(seen.event.body === payload, 'badan JSON sampai sebagai teks utuh');
  ok(seen.event.isBase64Encoded === false, 'JSON -> isBase64Encoded false');
  // Inilah baris yang dijalankan store.js dan game.js:
  const raw = seen.event.isBase64Encoded
    ? Buffer.from(seen.event.body || '', 'base64').toString('utf8')
    : String(seen.event.body || '');
  ok(JSON.parse(raw).action === 'proofSubmit', 'baris pembacaan badan di store.js/game.js menghasilkan objek yang benar');
}

{
  // Badan biner: harus base64 + isBase64Encoded true, supaya cabang base64
  // di store.js/game.js menerima bentuk yang memang ia harapkan.
  const { fn, seen } = spy();
  const bytes = Buffer.from(JSON.stringify({ action: 'proofSubmit' }), 'utf8');
  await fn(new Request('https://msfx.test/.netlify/functions/store', {
    method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: bytes,
  }), {});
  ok(seen.event.isBase64Encoded === true, 'badan biner -> isBase64Encoded true');
  const raw = Buffer.from(seen.event.body, 'base64').toString('utf8');
  ok(JSON.parse(raw).action === 'proofSubmit', 'cabang base64 store.js memulihkan isi aslinya');
}

{
  const { fn, seen } = spy();
  await fn(new Request('https://msfx.test/.netlify/functions/store', { method: 'POST', body: '' }), {});
  ok(seen.event.body === null, 'POST berbadan kosong -> null (bukan string kosong)');
  ok(String(seen.event.body || '') === '', 'idiom `String(event.body || "")` tetap menghasilkan string kosong');
}

{
  // Unggahan besar tidak boleh terpotong: batas ukuran diperiksa function,
  // bukan adaptor. Adaptor yang memotong akan membuat pemeriksaan 413 meleset.
  const { fn, seen } = spy();
  const big = 'x'.repeat(300 * 1024);
  await fn(new Request('https://msfx.test/.netlify/functions/store', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: big,
  }), {});
  ok(seen.event.body.length === big.length, 'badan 300 KB sampai utuh — pemeriksaan batas tetap milik function');
}

console.log('\n--- C. respons ---');
{
  const fn = toModern(async () => ({
    statusCode: 429,
    headers: { 'Retry-After': '30', 'Content-Type': 'application/json; charset=utf-8', 'X-Kosong': null },
    body: JSON.stringify({ ok: false, code: 'rate_limited' }),
  }));
  const r = await fn(new Request('https://msfx.test/x'), {});
  ok(r.status === 429, 'statusCode diteruskan');
  ok(r.headers.get('retry-after') === '30', 'header Retry-After diteruskan — rate limit tetap bekerja di klien');
  ok(r.headers.get('x-kosong') === null, 'header bernilai null dibuang, tidak jadi string "null"');
  ok(JSON.parse(await r.text()).code === 'rate_limited', 'badan JSON diteruskan apa adanya');
}

{
  const fn = toModern(async () => ({ body: 'tanpa status' }));
  const r = await fn(new Request('https://msfx.test/x'), {});
  ok(r.status === 200, 'statusCode tidak diisi -> 200');
}

{
  const fn = toModern(async () => ({ statusCode: 204, headers: { 'X-A': '1' } }));
  const r = await fn(new Request('https://msfx.test/x'), {});
  ok(r.status === 204 && (await r.text()) === '', '204 tidak berbadan (kalau diisi, Response melempar)');
  ok(r.headers.get('x-a') === '1', 'header pada 204 tetap terkirim');
}

{
  const fn = toModern(async () => ({ statusCode: 200, body: Buffer.from('halo').toString('base64'), isBase64Encoded: true }));
  const r = await fn(new Request('https://msfx.test/x'), {});
  ok((await r.text()) === 'halo', 'respons base64 dikembalikan sebagai byte, bukan teks base64');
}

console.log('\n--- D. kegagalan tidak boleh membocorkan apa pun ---');
{
  const fn = toModern(async () => { throw new Error('koneksi ke /home/rahasia/sa.json gagal: token abc123'); });
  const r = await fn(new Request('https://msfx.test/x'), {});
  const body = await r.text();
  ok(r.status === 500, 'handler yang melempar -> 500');
  ok(!body.includes('rahasia') && !body.includes('abc123') && !body.includes('/home/'),
    'pesan error internal TIDAK ikut ke klien (jalur berkas dan token tetap di log)');
  ok(JSON.parse(body).code === 'internal_error', 'badan 500 tetap JSON yang konsisten dengan function lain');
}

{
  const fn = toModern(async () => undefined);
  const r = await fn(new Request('https://msfx.test/x'), {});
  ok(r.status === 500, 'handler yang tidak mengembalikan apa-apa -> 500, bukan respons rusak');
}

console.log('\n--- E. tidak melonggarkan atau mengarang ---');
{
  let threw = false;
  try { toModern('bukan fungsi'); } catch (e) { threw = e instanceof TypeError; }
  ok(threw, 'toModern menolak argumen yang bukan fungsi (salah pasang ketahuan saat deploy, bukan saat dipanggil)');
}
{
  const { fn, seen } = spy();
  const ctx = { ip: '9.9.9.9', apa: 'saja' };
  await fn(new Request('https://msfx.test/x'), ctx);
  ok(seen.context === ctx, 'context diteruskan apa adanya, tidak ditiru — tidak ada function yang memakainya');
}
{
  // Header khusus Netlify yang dipakai store.js untuk rate limit per IP.
  const { fn, seen } = spy();
  await fn(new Request('https://msfx.test/x', { headers: { 'x-nf-client-connection-ip': '8.8.8.8' } }), {});
  const ip = String((seen.event.headers && (seen.event.headers['x-nf-client-connection-ip'] || seen.event.headers['x-forwarded-for'])) || 'unknown').split(',')[0].trim();
  ok(ip === '8.8.8.8', 'baris penentuan IP di store.js menghasilkan IP yang benar — rate limit per IP tetap hidup');
}
{
  const { fn, seen } = spy();
  await fn(new Request('https://msfx.test/x', { method: 'DELETE' }), {});
  ok(seen.event.httpMethod === 'DELETE', 'metode selain GET/POST diteruskan apa adanya — penolakan 405 tetap milik function');
}

console.log('\n====================================================================');
console.log(`UJI ADAPTOR RUNTIME MODERN — ${pass} lulus, ${fail} gagal`);
console.log('====================================================================');
if (fail) { fails.forEach((m) => console.log(' - ' + m)); process.exit(1); }
