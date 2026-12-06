# TEST-REPORT v41 (tanggal 2026-10-15)

Pembagian jenis tes — **jangan dicampur**:

## A. Tes LOKAL (dijalankan, Node 22 + Chromium headless; Firebase dan endpoint TIRUAN)
| Suite | Hasil | Cakupan |
|---|---|---|
| `tests/news.test.js` | 49/49 | engine, adapter, logika backend News |
| `tests/news-endpoint.test.js` | 30/30 | handler `news.js` asli (fetch/Firestore tiruan): role × audiens, member tanpa izin = 403 tanpa data, no token / lookup gagal / email belum verifikasi / backend gagal, tanpa kebocoran token |
| `tests/aip-room.test.py` | 40/40 | index.html asli di browser: Founder/Admin melihat room (internal & off), Member/VIP mengikuti keputusan server, klien tidak memaksa room, kegagalan 500/401/404/non-JSON/jaringan terdiagnosis, retry hanya untuk gangguan sementara |
| `tests/deploy-check.test.py` | 14/14 | halaman `deploy-check.html` (3 skenario) + overlay `?aipdiag=1` |
| `tests/deploy-structure.test.py` | 53/53 | netlify.toml, direktori Functions, handler, penelusuran `require`, tanpa rahasia, rules & toml tidak berubah |
| `tests/functions-load.test.js` | 13/13 | tiap fungsi dimuat di proses terpisah tanpa env/jaringan; respons 405/401/400/500 sesuai |
| `tests/gc-ui.test.py` | 22/22 | Game Center (regresi) |
| `tests/points.test.js` / `lots.test.js` / `recruit.test.js` / `ai.test.js` | 33 / 21 / 79 / 11 lulus | regresi points, lot, recruitment, AI |
Total: 365 pemeriksaan lulus, 0 gagal. Pemeriksaan ulang dari ZIP v41 yang diekstrak bersih: lihat laporan akhir.

## B. Tes BUILD Netlify — **TIDAK DIJALANKAN**
Bundler/CLI Netlify tidak dapat dipasang di lingkungan pengujian (registry npm tidak terjangkau). Yang dilakukan sebagai pengganti hanyalah pemeriksaan statis (penelusuran `require`, struktur, toml) yang meniru *apa yang dibutuhkan* bundler — **ini bukan bukti bahwa build Netlify berhasil dan bukan bukti `news` terdeteksi di artefak build.**

## C. Tes PRODUKSI — **TIDAK DILAKUKAN**
- Dari lingkungan pengujian saya: `https://msfxchatcenter.netlify.app/version.json` dapat dibaca dan berisi v41 (file statis). Permintaan ke `/.netlify/functions/*` gagal dengan error yang tidak bisa dibedakan (fungsi ada atau tidak), dan shell tidak punya akses ke situs (403 dari proxy egress). **Saya sendiri tidak dapat menguji fungsi produksi.**
- Bukti produksi dari **tangkapan layar pengguna** (bukan tes saya), 15 Okt 2026, situs `msfxchatcenter`:
  - Browser: `/.netlify/functions/news` → `{"error":"POST only"}` (fungsi terbit, kode `news.js` berjalan, `../lib` termuat).
  - Netlify → Cloud compute → Functions: "7 functions actively running in production".
  - Panel `?aipdiag=1`: `access_failed`, `HTTP 500`, 3 percobaan, room tidak ada.
  - Log `news`: `ERROR news fs get 429` berulang. Firebase Usage: Membaca 54 ribu/50.000 per hari (100%).
  - Kesimpulan terbukti: penyebab 500 pada deploy itu adalah kuota baca harian Firestore (Spark) habis.

## D. Hal yang belum terbukti
- Apakah hilangnya room dan `news` yang tak terlihat di situs LAMA (`msfxprivatecommunity`) disebabkan hal yang sama (kuota 429) atau cara deploy situs itu. Tidak ada log situs lama yang kita lihat.
- Apa yang menghabiskan 54 ribu bacaan Firestore (aplikasi klien, `news-tick` tiap 10 menit, atau lainnya). Belum diukur.
- Bahwa room `aipred` muncul untuk Founder setelah kuota reset. Belum diuji.
- Perilaku di Safari iOS/WebView nyata (hanya Chromium yang diuji oleh saya; panel diagnosis tampil di iPad Safari milik pengguna).
**Sudah terbukti (bukan lagi dugaan):** dengan drag-and-drop, Functions terbit; `FIREBASE_SERVICE_ACCOUNT` diterima; penyebab 500 pada deploy `msfxchatcenter` adalah `fs get 429` (kuota Spark). Kode v41 tidak diubah untuk ini; perbaikan ada di sisi kuota/pemakaian Firestore.
**v41 bukan pernyataan "aman untuk produksi"; ia adalah alat diagnosis + paket yang tidak mengubah perilaku lama.**
