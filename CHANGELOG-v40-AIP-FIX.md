# v40 — Perbaikan diagnosis & ketahanan room MSFX AI News Predictor (aipred)
Basis: v39 GAMECENTER-UI. Firestore Rules, autentikasi, push, Game Center, dan fungsi Netlify lain TIDAK diubah.

## Temuan (terbukti dari eksekusi index.html asli)
- Game Center tidak mengganggu AIP: Founder/Admin melihat & membuka room bila endpoint `access` sukses (juga saat audiens off).
- Visibilitas room 100% bergantung pada satu panggilan `access`. Kegagalan apa pun (HTTP 4xx/5xx, 404 fungsi, jaringan, HTTP 200 berisi HTML) membuat room hilang TANPA jejak (catch diam + 401 ganda di server tanpa log).
## Perubahan
- `index.html` (modul AIP): `call()` menolak respons 200 non-JSON; `init()` mencoba ulang gangguan sementara (jaringan/5xx/429) maks 3x, 4xx tidak diulang; log console `[AIP]` + `AIP.diag()` (tanpa token); guard `iv` agar hasil init basi tidak menambah room setelah logout/ganti akun.
- `netlify/functions/news.js`: log `news-diag` aman (no_token, token_lookup_failed+HTTP, email_not_verified, profile_without_role); pesan 401 email-belum-verifikasi dibedakan.
- `netlify/lib/news-core.js`: `access` menambah `why` & `role` (data milik pemanggil). Keputusan akses TIDAK berubah (role persis FOUNDER/ADMIN).
- Tes baru: `tests/news-endpoint.test.js` (30), `tests/aip-room.test.py` (40, browser).
## Cara membaca diagnosis di produksi
Console browser Founder: `[AIP] panggilan access gagal: HTTP xxx` atau `AIP.diag()`. Log Netlify function `news`: baris `news-diag` / `news`.
