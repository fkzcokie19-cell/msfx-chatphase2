# v41 — AI DEPLOY FIX (basis: v40-AIP-FIX; referensi: v35c, v38)

## Pembaruan 15 Okt 2026 (setelah deploy ke situs `msfxchatcenter`) — penyebab TERBUKTI pada deploy itu
Bukti dari tangkapan layar pengguna (Netlify + Firebase), bukan hasil uji saya:
- Functions terbit lewat drag-and-drop: "7 functions actively running in production"; `/.netlify/functions/news` → `{"error":"POST only"}`.
- Panel `?aipdiag=1` v41: `access_failed`, `HTTP 500`. Log `news`: `ERROR news fs get 429`.
- Firebase Usage (Spark): Membaca 54 ribu dari 50.000/hari (100%).
- **Sebab terbukti:** kuota baca harian Firestore habis → Firestore menjawab 429 → `news` menjawab 500 → klien (sesuai rancangan) tidak menampilkan room. `FIREBASE_SERVICE_ACCOUNT` valid (kunci diproses sebelum pembacaan).
- Kode v41 tidak berubah karena temuan ini. Perbaikan: tunggu reset kuota harian (tengah malam waktu Pasifik), kurangi pembacaan, atau naik paket (keputusan pemilik).
- Belum terbukti: apakah situs lama punya penyebab sama; sumber 54 ribu bacaan; room muncul setelah reset.

## Status penyebab sebelum bukti di atas (arsip, tetap benar untuk analisis kode)
**Pada saat paket ini dibuat, penyebab pasti room `aipred` hilang / fungsi `news` tidak terlihat di Netlify belum terbukti.** Yang terbukti dari perbandingan v35, v35c, v35d, v37, v38, v40:
- `netlify.toml` byte-identik v35→v38; v40 hanya menambah header `/game/*` (Game Center). Direktori Functions, pola `exports.handler`, dan impor `../lib/*` pada `news.js` identik dengan versi yang berfungsi.
- Backend News (`news.js`, `news-core.js`, engine, providers) tidak berubah dari v35c ke v38. Perubahan hanya di v40 (logging/diagnostik).
- Perubahan `index.html` v38→v40 hanya Game Center + diagnostik AIP. Diuji di browser (Chromium, Firebase & endpoint tiruan): Game Center tidak menghalangi room tampil bila endpoint `access` sukses.
- Firestore Rules v38 = v40 = file `.txt` yang Anda unggah (md5 identik). Rules bukan penyebab (news.js memakai service account).
- Paket ZIP bersih: struktur benar, tanpa `__MACOSX`, tanpa rahasia.
Sisa kemungkinan ada di **keadaan deploy produksi** (cara deploy, atau pemaketan `../lib`) dan **hasil login/role** — dua hal yang tidak dapat diuji dari lingkungan ini. v41 menyediakan alat untuk membedakannya dalam satu langkah.

## Perubahan
| File | Jenis | Alasan |
|---|---|---|
| `deploy-check.html` | baru | Halaman pemeriksa (GET tanpa login) yang membedakan: fungsi 404 = tidak terbit; 500/502 + pesan modul = terbit tapi modul `../lib` gagal; 401/405 = normal. Tidak memanggil `news-tick`. |
| `version.json` | baru | Penanda agar jelas deploy aktif memang v41, bukan versi lama/cache. |
| `index.html` | ubah kecil | Overlay `?aipdiag=1` (tahap, HTTP, alasan server, role versi server, allowed/admin, status room) untuk perangkat tanpa console (iPhone). Tanpa parameter: tidak ada perubahan perilaku. |
| `tests/deploy-structure.test.py` | baru | 53 pemeriksaan struktur deploy (toml, direktori, handler, penelusuran require, tanpa rahasia, file tak berubah). |
| `tests/functions-load.test.js` | baru | 13 tes: tiap fungsi dimuat di proses terpisah tanpa env/jaringan, merespons 405/401/400/500 sesuai. |
| `tests/deploy-check.test.py` | baru | 14 tes browser: halaman pemeriksa (3 skenario) + overlay diagnosis. |
| `tests/aip-room.test.py` | ubah kecil | Parameter `query` agar bisa membuka `?aipdiag=1`. |
| `CHANGELOG-v41…`, `TEST-REPORT-v41.md`, `DEPLOY-v41-NETLIFY.md` | baru | Dokumentasi. |

## TIDAK diubah (diverifikasi md5/diff terhadap v40)
`netlify.toml`, `firestore.rules`, seluruh `netlify/functions/*` dan `netlify/lib/*`, `game/*`, `firebase-messaging-sw.js`, autentikasi, push, dan semua fitur lain.

## Catatan keamanan (sudah ada sebelumnya, tidak diubah)
- `index.html` memuat `TD_KEY` (kunci Twelve Data) di sisi klien — sudah tercatat di README-NEWS.md. Disarankan dirotasi/dicabut.
- Seluruh folder dipublikasikan apa adanya oleh Netlify (tanpa folder publish khusus): `tests/`, `*.md`, `firestore.rules`, dan sumber `netlify/` dapat dibuka siapa pun lewat URL. Tidak ada rahasia di dalamnya (dipindai), tetapi pertimbangkan memisahkan folder publish.
