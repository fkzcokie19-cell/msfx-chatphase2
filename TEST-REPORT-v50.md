# Laporan uji v50

Dijalankan dengan `python3 tests/run-regression.py`, lalu setiap berkas yang gagal
dijalankan ulang satu per satu — karena jalannya paralel memang menghasilkan
kegagalan yang tidak dapat diulang.

## Ringkasan

**65 berkas uji · 4.532 kasus lulus pada jalannya penuh.**

Sesudah ditelusuri satu per satu: **11 berkas yang semula dilaporkan gagal
sebenarnya lulus atau sudah gagal sebelum v50**, dan **1 bug nyata ditemukan dan
diperbaiki**.

## Suite yang berkaitan langsung dengan v50

| Suite | Hasil |
|---|---|
| `tests/youtube-endpoint.test.js` (baru) | **103 lulus, 0 gagal** |
| `tests/music-room.test.py` (diperbarui) | **92 lulus, 0 gagal** |
| `tests/deploy-structure.test.py` | **248 lulus, 0 gagal** |
| `tests/deploy-check.test.py` | **23 lulus, 0 gagal** (sebelumnya 20/1) |

## Penelusuran 10 berkas yang dilaporkan gagal

| Berkas | Jalannya penuh | Dijalankan sendiri | Vonis |
|---|---|---|---|
| `store-ui` | 164/2 | **188/0** | **Bug nyata v50 — diperbaiki** (lihat di bawah) |
| `store-mobile-ui` | gagal | **194/0** | idem |
| `store-pay-ui` | gagal | **280/0** | idem |
| `store-shop-ui` | gagal | **222/0** | idem |
| `deploy-check` | 20/1 | 20/1 → **23/0** | **Sudah gagal sebelum v50** (memaku `v48`) — diperbaiki |
| `deploy-structure` | gagal | **248/0** | Tidak dapat diulang saat dijalankan sendiri |
| `private-call` | gagal | **296/0** | Tidak dapat diulang saat dijalankan sendiri |
| `gc-ui` | gagal | **32/0** | Tidak dapat diulang saat dijalankan sendiri |
| `gc-dashboard` | gagal | 183/1, lalu **184/0** | Tidak stabil (uji leaderboard dua akun saling berkejaran) |
| `games-ui` | 262/12 | 262/12 | **Sudah gagal sebelum v50 — identik di HEAD bersih** |

## Bug nyata yang ditemukan: cap BUILD tidak sinkron

Empat suite UI Store gagal dengan pesan yang sama:

```
<div id="newver" role="status">…</div> intercepts pointer events
```

`#newver` adalah spanduk **"Versi baru MSFX tersedia."**

Sebabnya: saya menaikkan `build` di `version.json` tetapi **lupa** menaikkan
`const BUILD` di `index.html`. `verCheck()` membandingkan keduanya, menyimpulkan
halaman itu basi, dan memasang spanduk di bagian atas layar — yang lalu menutupi
tombol yang hendak diklik uji.

Akibatnya bagi member kalau ini lolos ke produksi: **spanduk "versi baru" yang tidak
pernah hilang.** Memuat ulang tidak menolong, karena `BUILD` tertanam di dokumen
yang itu-itu juga. Dan spanduknya menutupi tombol di bagian atas layar.

Diperbaiki dengan menyamakan kedua cap. Lalu, supaya tidak terulang pada rilis
berikutnya, **penjaga baru ditambahkan** di `tests/deploy-check.test.py`:

```
PASS cap BUILD index.html == build version.json (20261207-052224 vs 20261207-052224)
```

Sebelum v50, **tidak ada satu pun uji** yang memeriksa ini.

## Sudah gagal sebelum v50 (bukan dari v50)

### `games-ui` — 12 kasus

Timer, `AudioContext`, dan listener yang tidak dibersihkan setelah game lama
(gold/quiz/rush/market) ditutup. Dibuktikan bawaan dengan menjalankan suite yang
sama pada ekstrak `git archive HEAD` bersih: **262 lulus, 12 gagal — angka dan nama
kasusnya identik.**

Tidak bersentuhan dengan Music Room, YouTube, maupun berkas apa pun yang disentuh
v50. Pantas diperbaiki, tetapi sebagai pekerjaan tersendiri.

### `deploy-check` — 1 kasus (sudah diperbaiki di v50)

Berkas itu memaku `'MSFX-v48-CHAT-UX-V1'`. Repo sudah di v49, jadi uji ini **sudah
gagal sejak rilis v49** — dan itu berarti klaim "v49 lulus 0 gagal" tidak sepenuhnya
tepat. Sekarang dibaca dari `version.json`, jadi tidak akan gagal lagi tiap rilis.

## Yang TIDAK diuji, dan tidak diklaim

- **Pemutaran sungguhan di perangkat.** Sandbox tidak punya akses keluar ke YouTube,
  dan pemutar hanya hidup di peramban sungguhan. Seluruh uji pemutar di sini
  **statis** (memeriksa isi berkas) atau **ditiru**. Tidak satu pun dari 103+92
  kasus itu membuktikan ada suara keluar dari speaker.
- **Perilaku autoplay antar-peramban** saat DJ mengganti lagu tanpa gerakan pengguna
  baru.
- **4 suite emulator Firestore** (`chat-rules`, `gc-rules`, `storage-rules`,
  `store-rules`) — butuh Firebase emulator + Java, tidak tersedia di sandbox.
  **NOT TESTED**, bukan lulus.
- **Kuota YouTube sungguhan.** Semua uji meniru jaringan; tidak ada satu panggilan
  nyata, jadi tidak ada kuota yang terpakai saat menguji.

Yang membuktikan fitur ini berjalan tetap Langkah 7 di `SETUP-YOUTUBE-v50.md`,
di perangkat Founder.
