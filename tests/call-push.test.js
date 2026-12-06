// Uji NOTIFIKASI PANGGILAN — payload push, tampilan notifikasi, dan pembersihannya.
//
// Yang dijaga: notifikasi panggilan tidak boleh datang terlambat (TTL pendek), harus terasa
// seperti dering (getar panjang + menetap + tombol Terima/Tolak), dan WAJIB ditutup saat
// panggilan selesai — kalau tidak, member menemukan notifikasi panggilan yang sudah lama berakhir.
const fs = require("fs"), path = require("path");
let lulus = 0, gagal = [];
const ok = (c, m) => { if (c) { lulus++; console.log("PASS " + m); } else { gagal.push(m); console.log("GAGAL " + m); } };
const R = f => fs.readFileSync(path.join(__dirname, "..", f), "utf8");

const PUSH = R("netlify/functions/_impl/push.js");
const SW = R("firebase-messaging-sw.js");
const IX = R("index.html");

// ---------- payload server ----------
// \b sesudah tanda kutip tidak pernah cocok: " dan karakter sesudahnya sama-sama
// bukan karakter kata, jadi tidak ada batas kata di situ.
ok(/kind === "call"/.test(PUSH), "server mengenali jenis notifikasi panggilan");
const ttl = /TTL:\s*kind === "call" \? "(\d+)"/.exec(PUSH);
ok(!!ttl, "TTL khusus panggilan disetel");
if (ttl) {
  const n = +ttl[1];
  ok(n <= 60, `TTL panggilan pendek (${n} dtk) — notifikasi panggilan basi tidak ikut terkirim`);
  ok(n >= 20, `TTL panggilan tidak terlalu pendek (${n} dtk) — masih sempat sampai di jaringan lambat`);
}
ok(/Urgency:\s*"high"/.test(PUSH), "dikirim dengan prioritas tinggi");
ok(/prio:\s*"HIGH"/.test(PUSH), "ditandai HIGH supaya ditampilkan menonjol");
ok(/Panggilan (suara|video) masuk/.test(PUSH), "isi notifikasi menyebut panggilan masuk dengan jelas");
ok(/tag:\s*`call:\$\{cid\}`/.test(PUSH), "memakai tag per-percakapan supaya bisa ditutup kembali");
// penerima ditentukan SERVER, bukan klien
ok(/kind === "call" \?/.test(PUSH) && /dmTo/.test(PUSH), "penerima ditentukan server dari dokumen panggilan");

// ---------- tampilan di service worker ----------
ok(/requireInteraction:[^\n]*call/.test(SW), "notifikasi panggilan MENETAP sampai disentuh");
const vib = /vibrate:\s*call \?\s*\[([^\]]+)\]/.exec(SW);
ok(!!vib, "pola getar khusus panggilan");
if (vib) {
  const arr = vib[1].split(",").map(x => +x.trim());
  const total = arr.reduce((a, b) => a + b, 0);
  ok(arr.length >= 5, `pola getar berirama seperti dering (${arr.length} bagian)`);
  ok(total >= 1500, `getarnya cukup panjang untuk terasa seperti telepon (${total} ms)`);
}
ok(/actions:\s*call \?/.test(SW), "ada tombol aksi khusus panggilan");
ok(/action:\s*"accept"/.test(SW) && /action:\s*"reject"/.test(SW), "tombol Terima dan Tolak tersedia");
ok(/renotify/.test(SW), "panggilan berikutnya tetap berbunyi, tidak diganti diam-diam");

// ---------- pembersihan ----------
ok(/function closeCallNotif\(/.test(IX), "ada fungsi penutup notifikasi panggilan");
ok(/closeCallNotif\(/.test(IX.replace("function closeCallNotif(", "")), "fungsi itu benar-benar dipanggil");
const blok = IX.slice(IX.indexOf("function pcView(state)"), IX.indexOf("function pcView(state)") + 1400);
ok(/state !== "incoming"[^\n]*closeCallNotif/.test(blok),
   "notifikasi ditutup begitu keadaan panggilan bukan lagi 'masuk' (dijawab/ditolak/selesai)");
ok(/tag: "call:" \+ cid/.test(IX), "penutupan memakai tag yang sama dengan pengirimannya");

// ---------- kejujuran batasan ----------
ok(/CallKit|VoIP/.test(IX), "batasan iOS (tidak ada CallKit/VoIP) disebut di dalam aplikasi");
ok(/Tambahkan ke Layar Utama/.test(IX),
   "diagnostik memberi tahu syarat iOS: harus dipasang ke layar utama agar Web Push bekerja");
ok(/display-mode: standalone/.test(IX), "diagnostik memeriksa apakah aplikasi dipasang di layar utama");
ok(/Token push terdaftar/.test(IX), "diagnostik menghitung token push yang terdaftar");
ok(/Izin notifikasi:/.test(IX), "diagnostik melaporkan status izin notifikasi");
ok(/Service worker terpasang/.test(IX), "diagnostik memeriksa service worker");

// ---------- tidak merusak jalur lain ----------
ok(/kind === "dm" \? "86400"/.test(PUSH), "TTL pesan pribadi tidak ikut berubah");
ok(/dm \? \[120, 60, 120\]/.test(SW), "pola getar pesan pribadi tidak ikut berubah");

console.log(`\n${lulus} lulus, ${gagal.length} gagal dari ${lulus + gagal.length}`);
gagal.forEach(m => console.log("GAGAL: " + m));
process.exit(gagal.length ? 1 : 0);
