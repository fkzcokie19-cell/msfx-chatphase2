// Uji backend /.netlify/functions/turn — pemilihan penyedia & bentuk keluaran.
//
// Latar: diagnostik produksi 29 Okt menunjukkan "5 server relay terdaftar" TAPI alokasi
// relay GAGAL (kuota/kredensial Metered). Dukungan Cloudflare Realtime TURN ditambahkan
// sebagai jalan keluar. Yang WAJIB dijaga: bentuk keluarannya tetap ARRAY seperti dulu,
// supaya mengganti penyedia tidak menyentuh frontend sama sekali.
const assert = require("assert");
const path = require("path");
let lulus = 0, gagal = [];
const ok = (c, m) => { if (c) { lulus++; console.log("PASS " + m); } else { gagal.push(m); console.log("GAGAL " + m); } };

const IMPL = path.join(__dirname, "..", "netlify", "functions", "_impl", "turn.js");

function load(env, fetchImpl) {
  delete require.cache[require.resolve(IMPL)];
  const oldEnv = process.env, oldFetch = global.fetch;
  process.env = { ...oldEnv, CF_TURN_KEY_ID: "", CF_TURN_KEY_SECRET: "", METERED_DOMAIN: "", METERED_API_KEY: "", ...env };
  global.fetch = fetchImpl;
  const mod = require(IMPL);
  return { mod, restore: () => { process.env = oldEnv; global.fetch = oldFetch; } };
}

const TOKEN_OK = { ok: true, json: async () => ({ users: [{ emailVerified: true }] }) };
const ev = { headers: { authorization: "Bearer T" } };

function jalankan(env, rute) {
  const calls = [];
  const f = async (url, opt) => {
    calls.push({ url: String(url), opt });
    if (String(url).includes("identitytoolkit")) return TOKEN_OK;
    return rute(String(url), opt);
  };
  const { mod, restore } = load(env, f);
  return mod.handler(ev).then(r => { restore(); return { r, calls, body: JSON.parse(r.body) }; },
                              e => { restore(); throw e; });
}

(async () => {
  // ---------- Cloudflare ----------
  {
    const CF = { ok: true, json: async () => ({ iceServers: {
      urls: ["stun:stun.cloudflare.com:3478", "turn:turn.cloudflare.com:3478?transport=udp",
             "turn:turn.cloudflare.com:53?transport=udp", "turns:turn.cloudflare.com:5349?transport=tcp"],
      username: "u1", credential: "c1" } }) };
    const { r, calls, body } = await jalankan({ CF_TURN_KEY_ID: "kid", CF_TURN_KEY_SECRET: "sec" }, () => CF);
    ok(r.statusCode === 200, "Cloudflare: status 200");
    ok(Array.isArray(body), "Cloudflare: keluaran berbentuk ARRAY (bentuk lama dipertahankan)");
    ok(body.length === 1 && body[0].username === "u1" && body[0].credential === "c1", "Cloudflare: username & credential diteruskan");
    ok(Array.isArray(body[0].urls), "Cloudflare: urls berbentuk array");
    ok(!body[0].urls.some(u => /:53(\?|$)/.test(u)), "Cloudflare: URL port 53 DIBUANG (diblokir Chrome & Firefox)");
    ok(body[0].urls.some(u => u.startsWith("turn:")), "Cloudflare: URL turn: tetap ada");
    const c = calls.find(x => x.url.includes("rtc.live.cloudflare.com"));
    ok(!!c, "Cloudflare: endpoint rtc.live.cloudflare.com dipanggil");
    ok(c && c.url.includes("/v1/turn/keys/kid/credentials/generate"), "Cloudflare: jalur endpoint benar");
    ok(c && c.opt.method === "POST", "Cloudflare: memakai POST");
    ok(c && (c.opt.headers.Authorization || "") === "Bearer sec", "Cloudflare: secret dikirim di header Authorization");
    ok(c && !c.url.includes("sec"), "Cloudflare: secret TIDAK pernah ditaruh di URL");
    const ttl = c && JSON.parse(c.opt.body).ttl;
    ok(typeof ttl === "number" && ttl >= 1 && ttl <= 172800, "Cloudflare: ttl di dalam batas yang diizinkan (" + ttl + ")");
  }
  // Cloudflare diutamakan bila keduanya terisi
  {
    const { calls } = await jalankan(
      { CF_TURN_KEY_ID: "kid", CF_TURN_KEY_SECRET: "sec", METERED_DOMAIN: "a.metered.live", METERED_API_KEY: "mk" },
      () => ({ ok: true, json: async () => ({ iceServers: { urls: ["turn:turn.cloudflare.com:3478"], username: "u", credential: "c" } }) }));
    ok(calls.some(c => c.url.includes("cloudflare")), "kedua penyedia terisi: Cloudflare yang dipakai");
    ok(!calls.some(c => c.url.includes("metered")), "kedua penyedia terisi: Metered TIDAK ikut dipanggil");
  }
  // Cloudflare gagal / kosong
  for (const [nama, resp, kode] of [
    ["upstream 500", { ok: false, status: 500, json: async () => ({}) }, 502],
    ["balasan kosong", { ok: true, json: async () => ({}) }, 502],
    ["hanya URL port 53", { ok: true, json: async () => ({ iceServers: { urls: ["turn:turn.cloudflare.com:53?transport=udp"], username: "u", credential: "c" } }) }, 502],
  ]) {
    const { r } = await jalankan({ CF_TURN_KEY_ID: "k", CF_TURN_KEY_SECRET: "s" }, () => resp);
    ok(r.statusCode === kode, `Cloudflare ${nama} -> ${kode} (dapat ${r.statusCode})`);
  }

  // ---------- Open Relay (static auth, tanpa akun/kartu) ----------
  {
    const crypto = require("crypto");
    const { r, calls, body } = await jalankan({ OPENRELAY: "1" }, () => { throw new Error("tidak boleh memanggil API apa pun"); });
    ok(r.statusCode === 200, "Open Relay: status 200");
    ok(!calls.some(c => !c.url.includes("identitytoolkit")), "Open Relay: kredensial dihitung LOKAL, tanpa panggilan API penyedia");
    ok(Array.isArray(body) && body.length === 1, "Open Relay: keluaran array telanjang");
    const sv = body[0];
    ok(sv.urls.every(u => u.includes("openrelay")), "Open Relay: semua URL menunjuk host Open Relay");
    ok(sv.urls.some(u => u.startsWith("turn:")) && sv.urls.some(u => u.startsWith("turns:")),
       "Open Relay: menyediakan turn: dan turns: (port 443 menembus firewall kantor)");
    ok(!sv.urls.some(u => /:53(\?|$)/.test(u)), "Open Relay: tidak memakai port 53 yang diblokir browser");
    // username = "<kedaluwarsa>:<id>" dan kedaluwarsanya HARUS di masa depan
    const m = /^(\d+):(.+)$/.exec(sv.username || "");
    ok(!!m, `Open Relay: bentuk username "<kedaluwarsa>:<id>" (${sv.username})`);
    const exp = m ? +m[1] : 0, now = Math.floor(Date.now() / 1000);
    ok(exp > now, `Open Relay: kedaluwarsa di masa depan (+${exp - now} detik)`);
    ok(exp - now <= 86400, "Open Relay: masa berlaku wajar (<= 24 jam)");
    // credential WAJIB = base64(HMAC-SHA1(secret, username)) — dihitung ulang mandiri di sini
    const harap = crypto.createHmac("sha1", "openrelayprojectsecret").update(sv.username).digest("base64");
    ok(sv.credential === harap, "Open Relay: credential = HMAC-SHA1(secret, username) base64 — dihitung ulang mandiri");
    ok(!JSON.stringify(body).includes("openrelayprojectsecret"), "Open Relay: secret mentah TIDAK ikut terkirim");
  }
  // harus dinyalakan sendiri — tidak boleh aktif diam-diam
  {
    const { r } = await jalankan({}, () => { throw new Error("tidak boleh dipanggil"); });
    ok(r.statusCode === 503, "Open Relay TIDAK aktif kalau env var-nya tidak diisi");
  }
  for (const v of ["0", "false", "", "tidak"]) {
    const { r } = await jalankan({ OPENRELAY: v }, () => { throw new Error("tidak boleh dipanggil"); });
    ok(r.statusCode === 503, `OPENRELAY="${v}" tidak menyalakan apa pun`);
  }
  // host & secret bisa ditimpa tanpa menyentuh kode
  {
    const crypto = require("crypto");
    const { body } = await jalankan({ OPENRELAY: "1", OPENRELAY_HOST: "turn.contoh.id", OPENRELAY_SECRET: "rahasia2" },
      () => { throw new Error("tidak boleh dipanggil"); });
    ok(body[0].urls.every(u => u.includes("turn.contoh.id")), "Open Relay: host bisa ditimpa lewat env var");
    const harap = crypto.createHmac("sha1", "rahasia2").update(body[0].username).digest("base64");
    ok(body[0].credential === harap, "Open Relay: secret pengganti benar-benar dipakai");
  }
  // urutan: Cloudflare > Open Relay > Metered
  {
    const { calls } = await jalankan({ CF_TURN_KEY_ID: "k", CF_TURN_KEY_SECRET: "s", OPENRELAY: "1" },
      () => ({ ok: true, json: async () => ({ iceServers: { urls: ["turn:turn.cloudflare.com:3478"], username: "u", credential: "c" } }) }));
    ok(calls.some(c => c.url.includes("cloudflare")), "urutan: Cloudflare menang atas Open Relay");
  }
  {
    const { body, calls } = await jalankan({ OPENRELAY: "1", METERED_DOMAIN: "a.metered.live", METERED_API_KEY: "mk" },
      () => { throw new Error("Metered tidak boleh dipanggil"); });
    ok(body[0].urls.every(u => u.includes("openrelay")), "urutan: Open Relay menang atas Metered (dinyalakan = Metered sedang mati)");
    ok(!calls.some(c => c.url.includes("metered.live")), "urutan: Metered tidak ikut dipanggil");
  }

  // ---------- Metered (jalur lama tidak boleh rusak) ----------
  {
    const M = { ok: true, json: async () => ([{ urls: "turn:a.metered.live:80", username: "mu", credential: "mc" }]) };
    const { r, calls, body } = await jalankan({ METERED_DOMAIN: "a.metered.live", METERED_API_KEY: "mk" }, () => M);
    ok(r.statusCode === 200, "Metered: status 200");
    ok(Array.isArray(body) && body[0].username === "mu", "Metered: keluaran array seperti sebelumnya");
    ok(calls.some(c => c.url.includes("a.metered.live/api/v1/turn/credentials")), "Metered: endpoint lama tetap dipakai");
  }
  {
    const { r } = await jalankan({ METERED_DOMAIN: "bukan domain!", METERED_API_KEY: "mk" }, () => { throw new Error("tidak boleh dipanggil"); });
    ok(r.statusCode === 503, "Metered: domain tidak sah -> 503, bukan memanggil URL ngawur");
  }

  // ---------- tidak ada penyedia ----------
  {
    const { r, body } = await jalankan({}, () => { throw new Error("tidak boleh dipanggil"); });
    ok(r.statusCode === 503, "tanpa penyedia -> 503");
    ok(/belum dikonfigurasi/i.test(body.error || ""), "tanpa penyedia: pesannya jelas");
  }

  // ---------- keamanan token ----------
  {
    const { mod, restore } = load({ CF_TURN_KEY_ID: "k", CF_TURN_KEY_SECRET: "s" }, async () => TOKEN_OK);
    const r1 = await mod.handler({ headers: {} });
    ok(r1.statusCode === 401, "tanpa token -> 401");
    restore();
  }
  {
    const bad = { ok: true, json: async () => ({ users: [{ emailVerified: false }] }) };
    const { mod, restore } = load({ CF_TURN_KEY_ID: "k", CF_TURN_KEY_SECRET: "s" }, async () => bad);
    const r2 = await mod.handler(ev);
    ok(r2.statusCode === 401, "email belum terverifikasi -> 401 (kredensial TURN tidak dibagikan)");
    restore();
  }
  {
    // kunci penyedia TIDAK BOLEH bocor ke badan balasan apa pun
    const { body } = await jalankan({ CF_TURN_KEY_ID: "RAHASIA_ID", CF_TURN_KEY_SECRET: "RAHASIA_SECRET" },
      () => ({ ok: false, status: 403, json: async () => ({}) }));
    const t = JSON.stringify(body);
    ok(!t.includes("RAHASIA_SECRET") && !t.includes("RAHASIA_ID"), "kunci penyedia tidak pernah bocor ke balasan");
  }

  console.log(`\n${lulus} lulus, ${gagal.length} gagal dari ${lulus + gagal.length}`);
  gagal.forEach(m => console.log("GAGAL: " + m));
  process.exit(gagal.length ? 1 : 0);
})();
