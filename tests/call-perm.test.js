// Uji IZIN MIKROFON & KAMERA saat panggilan.
//
// Dialog izin milik iOS tidak bisa dihapus dari kode — yang bisa dijaga adalah
// BERAPA KALI dialog itu dimunculkan. Keluhan aslinya: "harus minta izin dll",
// karena panggilan video yang izinnya DITOLAK langsung meminta lagi sebagai
// panggilan suara → dua dialog beruntun.
//
// Uji ini MENJALANKAN fungsi pengambil media dari index.html dengan pengambil
// palsu yang MENGHITUNG permintaan. Jadi yang diuji perilakunya, bukan ada
// tidaknya potongan teks tertentu di dalam kode.
const fs = require("fs"), path = require("path");
let lulus = 0, gagal = [];
const ok = (c, m) => { if (c) { lulus++; console.log("PASS " + m); } else { gagal.push(m); console.log("GAGAL " + m); } };
const IX = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8");

// ---------- ambil fungsi aslinya dari index.html ----------
// Potong dari deklarasi sampai sebelum deklarasi berikutnya; kalau pola ini
// tidak cocok lagi karena kode dipindah, uji ini GAGAL (bukan diam-diam lulus).
function potong(awal, akhir) {
  const i = IX.indexOf(awal);
  if (i < 0) return null;
  const j = IX.indexOf(akhir, i + awal.length);
  return j < 0 ? null : IX.slice(i, j);
}
const srcDenied = potong("const permDenied =", "\n\n");
const srcVidErr = potong("const vidErr =", "\n\n/* ============ IZIN");
const srcAcq = potong("async function acquireCallMedia", "\n\n/* \"granted\"");
const srcPerm = potong("async function permState", "\n\nfunction peerState");

ok(!!srcDenied, "permDenied ditemukan di index.html");
ok(!!srcVidErr, "vidErr ditemukan di index.html");
ok(!!srcAcq, "acquireCallMedia ditemukan di index.html (logika izin dipisah agar bisa diuji)");
ok(!!srcPerm, "permState ditemukan di index.html");

if (!srcDenied || !srcVidErr || !srcAcq || !srcPerm) {
  console.log(`\n${lulus} lulus, ${gagal.length} gagal`);
  process.exit(1);
}

const bikin = () => new Function("navigator", `
  ${srcVidErr}
  ${srcDenied}
  ${srcAcq}
  ${srcPerm}
  return { acquireCallMedia, permState, permDenied };
`);
const M = bikin()({ permissions: null });

// ---------- pengambil media palsu ----------
// Mencatat setiap permintaan = setiap dialog izin yang akan dilihat pengguna.
function fake(hasil) {
  const log = [];
  const get = async (video) => {
    log.push(video ? "video" : "audio");
    const r = hasil[log.length - 1];
    if (r instanceof Error) throw r;
    return r;
  };
  get.log = log;
  return get;
}
const err = (name) => Object.assign(new Error(name), { name });
const STREAM = { getTracks: () => [] };

async function jalan() {
  // ===== 1. Pengguna MENOLAK izin pada panggilan video =====
  // Ini inti perbaikannya: BOLEH gagal, TIDAK BOLEH bertanya dua kali.
  {
    const get = fake([err("NotAllowedError")]);
    let lempar = null;
    try { await M.acquireCallMedia(true, get); } catch (e) { lempar = e; }
    ok(!!lempar, "video ditolak pengguna: panggilan dihentikan");
    ok(get.log.length === 1, `video ditolak pengguna: dialog izin diminta SEKALI (tercatat ${get.log.length})`);
  }

  // SecurityError diperlakukan sama (izin diblokir kebijakan browser).
  {
    const get = fake([err("SecurityError")]);
    try { await M.acquireCallMedia(true, get); } catch (e) {}
    ok(get.log.length === 1, `video diblokir kebijakan browser: dialog diminta SEKALI (tercatat ${get.log.length})`);
  }

  // ===== 2. KAMERA bermasalah (bukan penolakan) =====
  // Di sini permintaan kedua memang disengaja: panggilan turun jadi suara,
  // daripada membatalkan panggilan hanya karena kamera.
  for (const n of ["NotFoundError", "NotReadableError", "OverconstrainedError", "AbortError"]) {
    const get = fake([err(n), STREAM]);
    let r = null;
    try { r = await M.acquireCallMedia(true, get); } catch (e) {}
    ok(!!r && r.mic === STREAM, `${n}: panggilan tetap jalan`);
    ok(!!r && r.video === false, `${n}: turun menjadi panggilan suara`);
    ok(!!r && !!r.warn, `${n}: pengguna diberi tahu kameranya tidak dipakai`);
    ok(get.log.length === 2 && get.log[1] === "audio", `${n}: permintaan kedua hanya audio`);
  }

  // ===== 3. Panggilan SUARA yang ditolak =====
  {
    const get = fake([err("NotAllowedError")]);
    let lempar = null;
    try { await M.acquireCallMedia(false, get); } catch (e) { lempar = e; }
    ok(!!lempar, "suara ditolak: panggilan dihentikan");
    ok(get.log.length === 1, `suara ditolak: dialog diminta SEKALI (tercatat ${get.log.length})`);
  }
  // Mikrofon rusak/tidak ada pada panggilan suara juga tidak boleh ditanya ulang.
  {
    const get = fake([err("NotReadableError")]);
    try { await M.acquireCallMedia(false, get); } catch (e) {}
    ok(get.log.length === 1, `suara gagal perangkat: tidak ada permintaan ulang (tercatat ${get.log.length})`);
  }

  // ===== 4. Jalur normal =====
  {
    const get = fake([STREAM]);
    const r = await M.acquireCallMedia(true, get);
    ok(r.mic === STREAM && r.video === true, "izin sudah ada: video call langsung jalan");
    ok(get.log.length === 1 && get.log[0] === "video", "izin sudah ada: satu permintaan saja");
    ok(!r.warn, "izin sudah ada: tidak ada peringatan yang mengganggu");
  }
  {
    const get = fake([STREAM]);
    const r = await M.acquireCallMedia(false, get);
    ok(r.video === false && get.log[0] === "audio", "panggilan suara tidak pernah meminta kamera");
  }

  // ===== 5. Pembacaan status izin =====
  const nav = (mic, cam) => ({ permissions: { query: async ({ name }) => ({ state: name === "camera" ? cam : mic }) } });
  const P = (n) => bikin()(n).permState;
  ok(await P(nav("granted", "granted"))(true) === "granted", "status: mic+kamera diizinkan → granted");
  ok(await P(nav("granted", "prompt"))(true) === "prompt", "status: kamera belum diizinkan → prompt");
  ok(await P(nav("granted", "denied"))(true) === "denied", "status: kamera ditolak → denied");
  ok(await P(nav("granted", "denied"))(false) === "granted", "status: panggilan suara tidak terpengaruh izin kamera");
  ok(await P({ permissions: null })(true) === "unknown", "status: browser tanpa Permissions API → unknown (bukan error)");
  ok(await P({ permissions: { query: async () => { throw new Error("x"); } } })(true) === "unknown",
     "status: Safari yang menolak nama 'camera' → unknown (bukan error)");

  // ===== 6. Layar panggilan tidak dilukis di bawah dialog izin =====
  ok(/const warn?m = await permState\(!!wantVideo\)|const warm = await permState\(!!wantVideo\)/.test(IX),
     "pcStart memeriksa status izin sebelum melukis layar panggilan");
  ok(/if \(warm === "granted"\) paint\(\);/.test(IX),
     "layar panggilan dilukis lebih dulu HANYA kalau izinnya sudah ada");
  ok(/if \(!pc\.painted\) paint\(\);/.test(IX),
     "kalau izin masih ditanya, layar panggilan baru dilukis setelah izin selesai");

  // ===== 7. Tidak ada klaim palsu =====
  // Dialog milik sistem tidak bisa dihapus; kode tidak boleh berpura-pura bisa.
  ok(!/menghilangkan dialog izin|dialog izin dihilangkan|tanpa izin perangkat/i.test(IX),
     "kode tidak mengklaim bisa menghapus dialog izin milik sistem");

  console.log(`\n${lulus} lulus, ${gagal.length} gagal`);
  if (gagal.length) { gagal.forEach(m => console.log("  - " + m)); process.exit(1); }
}
jalan().catch(e => { console.log("GAGAL TOTAL: " + e.stack); process.exit(1); });
