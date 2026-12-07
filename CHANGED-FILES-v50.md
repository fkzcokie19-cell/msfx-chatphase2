# Berkas yang berubah — v49 → v50

## Baru

| Berkas | Isi |
|---|---|
| `netlify/functions/_impl/youtube.js` | Pencarian metadata video musik. Key hanya di server, gerbang ID token, penyaringan kelayakan tanam, cache dua lapis, anggaran kuota harian, kegagalan berlabel. |
| `netlify/functions/youtube.mjs` | Jembatan runtime modern ke handler gaya Lambda (pola sama dengan `market`/`store`/`game`). |
| `tests/youtube-endpoint.test.js` | 103 kasus. Jaringan ditiru seluruhnya. |
| `SETUP-YOUTUBE-v50.md` | Panduan mengambil `YOUTUBE_API_KEY`, langkah demi langkah, bisa dari HP. |
| `CHANGELOG-v50.md` | Catatan perubahan ini. |
| `CHANGED-FILES-v50.md` | Berkas ini. |
| `DEPLOY-v50.md` | Urutan deploy + cara memeriksa hasilnya. |

## Ditulis ulang

| Berkas | Perubahan |
|---|---|
| `music/mr.js` | Spotify Embed → YouTube IFrame Player API. `loadVideoById`/`cueVideoById` dengan `startSeconds`; koreksi selisih lewat `seekTo` (tidak memuat ulang lagu); `playsinline` untuk iOS; antrean maju sendiri saat lagu habis (hanya DJ); kode galat pemutar diterjemahkan; jalur `seekOff` dihapus karena tidak lagi diperlukan. |

## Diubah

| Berkas | Perubahan |
|---|---|
| `index.html` | Subjudul kartu sidebar (`Spotify` → `YouTube`); komentar gerbang peluncuran; komentar jembatan. Jembatan `MSFX_MRX` **tidak disentuh**. `MR_STAFF_ONLY` tetap `true`. |
| `music/mr.css` | Kotak pemutar jadi 16:9 lewat `aspect-ratio` (disediakan di muka agar isi di bawahnya tidak melompat), dengan jalan mundur `min-height` untuk peramban tanpa `:has()`. |
| `firestore-rules-v51-MUSIC-USULAN.txt` | **HANYA KOMENTAR.** 742 baris aturan, md5 identik sebelum vs sesudah. Tidak perlu di-paste ulang. |
| `tests/music-room.test.py` | Bagian A (tidak ada audio di luar pemutar resmi) dan B (kerahasiaan key) ditulis ulang untuk YouTube; E2 menunjuk berkas Rules v51 yang benar. 92 kasus. |
| `tests/deploy-structure.test.py` | `COMMUNITY_FN`: `spotify.js` → `youtube.js`. |
| `version.json` | v49 → v50. |

## Dihapus

| Berkas | Alasan |
|---|---|
| `netlify/functions/_impl/spotify.js` | Tidak terpakai. Spotify Web API menolak melayani tanpa Premium pada akun pemilik app. |
| `netlify/functions/spotify.mjs` | Idem. |
| `tests/spotify-endpoint.test.js` | Diganti `tests/youtube-endpoint.test.js`. |

## TIDAK disentuh

Dicatat supaya jelas apa yang **tidak** perlu dikhawatirkan:

- `netlify.toml` — CSP di sana hanya berlaku `/terminal/*`; Music Room ada di `/`,
  jadi iframe YouTube tidak terhalang. Blok `[functions]` sudah mencakup `_impl/**`.
- `firestore.rules` (berkas aktif di repo) — tidak diubah.
- Jembatan `window.MSFX_MRX` di `index.html` — nama field-nya netral penyedia.
- Seluruh fitur v49 lain: smooth loading, penyegaran Terminal, Pattern Match,
  Risk Guard, Game Center, Store, Terminal, panggilan privat.

## Yang perlu dilakukan di luar repo

1. Nyalakan **YouTube Data API v3** di proyek Google Cloud `msfx-community`.
2. Buat **API key**, batasi ke YouTube Data API v3, Application restrictions **None**.
3. Pasang `YOUTUBE_API_KEY` di Netlify → **deploy ulang** (env var tidak berlaku
   pada deploy yang sudah jadi).

Rinciannya di `SETUP-YOUTUBE-v50.md`.

`SPOTIFY_CLIENT_ID` dan `SPOTIFY_CLIENT_SECRET` sudah tidak dipakai dan boleh dihapus.

## Catatan kebersihan repo (tidak dikerjakan di v50)

Dua hal yang ditemukan sambil jalan, dibiarkan apa adanya karena di luar lingkup
permintaan — dicatat agar tidak hilang:

1. **`tests/**/shots/*.png` ikut terlacak git.** Berkas-berkas ini dibuat ulang
   setiap kali suite UI dijalankan, masing-masing ±500–770 KB, dan ikut masuk ke
   commit sebagai perubahan biner padahal isinya hanya hasil uji. Sebaiknya
   dimasukkan `.gitignore` lalu `git rm --cached`.
2. **`firestore.rules` di repo lebih tua daripada Rules yang hidup.** Rules
   produksi sudah v51 (v50 + Music). Berkas di repo belum. Siapa pun yang men-deploy
   berkas repo itu akan **mencabut** tingkatan role v50, `/callPrefs`, dan seluruh
   blok Music Room. Sebaiknya `firestore.rules` disamakan dengan yang hidup.
