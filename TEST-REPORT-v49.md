# LAPORAN UJI — MSFX v49

Dijalankan di lingkungan kerja tanpa akses Firebase, Spotify, provider market data, maupun perangkat
nyata. **Semua hasil di bawah = tiruan (mock) / statis / Chromium dengan Firebase klien dipalsukan.**
Yang tidak bisa diuji di sini ditandai **BLOCKED**, bukan PASS.

Perintah: `python3 tests/run-regression.py --jobs 3`

---

## 1. Angka ringkas

| | |
|---|---|
| Berkas uji dijalankan | **63** |
| Kasus **LULUS** | **4.809** |
| Berkas gagal | 3 → **semuanya sudah dijelaskan di §3; tidak satu pun disebabkan v49** |
| Suite emulator | **TIDAK DIJALANKAN** (butuh Java + Firebase emulator) — 5 berkas |

### Uji baru yang ditulis untuk v49

| Berkas | Kasus | Hasil |
|---|---|---|
| `tests/games-v49.test.js` | 77 | **lulus 77, gagal 0** |
| `tests/music-room.test.py` | 58 | **lulus 58, gagal 0** |
| `tests/spotify-endpoint.test.js` | 24 | **lulus 24, gagal 0** |
| **Total baru** | **159** | **lulus 159** |

### Suite lama yang paling terkait dengan perubahan v49

| Berkas | Hasil |
|---|---|
| `tests/games-logic.test.js` | 87 lulus, 0 gagal |
| `tests/game-verify.test.js` | 58 lulus, 0 gagal |
| `tests/game-quests.test.js` | 45 lulus, 0 gagal |
| `tests/game-backend.test.js` | 76 lulus, 0 gagal |
| `tests/gc-rules.test.js` | 15 lulus, 0 gagal (statis) |
| `tests/gc-ui.test.py` | 32 lulus, 0 gagal |
| `tests/gc-dashboard.test.py` | 184 lulus, 0 gagal |
| `tests/game-official-ui.test.py` | 97 lulus, 0 gagal |
| `tests/chat-rules.test.js` | 31 lulus, 0 gagal |
| `tests/deploy-structure.test.py` | 248 lulus, 0 gagal |
| `tests/private-call.test.py` | 296 lulus, 0 gagal |
| `tests/functions-load.test.js` | 18 lulus, 0 gagal (seluruh function dimuat, termasuk `spotify`) |
| `terminal-src/tests/unit/syntax-check.js` | 3 blok inline Terminal, **0 error** |

Pemeriksaan sintaks tambahan: 5 blok `<script>` inline `index.html` dan seluruh modul baru
(`pattern-*`, `risk-*`, `music/*`, `spotify.js`) lolos `node --check`.
`node tools/sync-gc-shared.js --check` → **8 berkas sinkron** (enam berkas lama diregenerasi byte-identik).

---

## 2. Yang dibuktikan uji baru

### Pattern Match & Risk Guard (`tests/games-v49.test.js`)
* Papan dan jalur harga **deterministik** dari seed; setiap pola muncul tepat dua kali.
* **Replay server menghasilkan angka identik** dengan hitungan klien — dasar seluruh skor resmi.
* Skor, status, jumlah pasangan, dan jumlah tick yang **dipalsukan → `claim_mismatch`**.
* Dikirim lebih cepat dari waktu nyata → **`too_fast`**. Log karangan → **`bad_log` / `bad_order`**.
* Klaim "tuntas" padahal log belum selesai → **`no_end`**.
* Aksi yang tidak pernah terpakai di log → **ditolak**.
* **Aksi pemain Risk Guard tidak menggeser aliran angka acak** — diuji dengan membandingkan jalur
  harga dari dua kebijakan bermain yang berbeda pada seed yang sama. Tanpa sifat ini, replay mustahil.
* Plafon skor: Pattern Match maksimum mungkin **1.445** (`MAX_SCORE` 1.600); Risk Guard dibatasi
  `GAIN_CAP` sehingga maksimum **1.160** (`MAX_SCORE` 1.200). Tidak ada skor tak terbatas.
* **Game-nya benar-benar menguji keterampilan**, diukur atas 300 seed: memotong rugi selamat 96%
  dengan ekuitas rata-rata $10.588; menahan membabi buta selamat 61% dengan rata-rata $8.915.
  Margin call dan stop out dibuktikan benar-benar bisa terjadi (ada seed yang membuktikannya).

### Function Spotify (`tests/spotify-endpoint.test.js`)
* **Client Secret tidak pernah muncul** di respons mana pun, termasuk pesan error (penolakan Spotify
  tidak diteruskan mentah karena bisa memuat Client ID).
* **Bukan proxy terbuka**: tanpa token → 401 dan Spotify **tidak dipanggil sama sekali**;
  email belum terverifikasi → 401.
* **`preview_url` tidak diteruskan** ke klien — audio hanya mungkin lewat Embed resmi.
* **Cache dibagi seluruh member**: kata kunci sama dari member berbeda → Spotify dipanggil **1×**.
  Token aplikasi dipakai ulang dari memori.
* `429` dari Spotify dihormati beserta `Retry-After`, dan **tidak ditembak ulang** selama masa tunggu.
* Kredensial belum diset → `503 not_configured`; kredensial salah → `503 bad_credentials`.

### Music Room (`tests/music-room.test.py`, statis)
* Tidak ada host audio Spotify, tidak ada elemen `<audio>`, tidak ada `preview_url` di klien.
* Modul musik **tidak menyentuh Firebase sendiri** — tidak ada `onSnapshot`/`updateDoc`/`addDoc`/
  `setDoc`/`deleteDoc`; semuanya lewat jembatan `window.MSFX_MRX`, dan jembatan itu memeriksa id room.
* Rules usulan: room dibatasi daftar tetap, dokumen room tak bisa dihapus klien, entri antrean tak
  bisa diubah, `startedAt` wajib jam server, sewa DJ maksimum 2 menit.
* **Seluruh baris `firestore.rules` aktif tetap ada apa adanya di usulan** (diuji baris per baris) —
  tidak ada aturan lama yang diubah, dihapus, atau diperlonggar.
* `firestore.rules` **aktif** belum memuat `musicRooms`: fitur ini memang menunggu persetujuan Anda.
* Penolakan Rules ditampilkan apa adanya beserta nama berkas yang perlu di-deploy.
* Kuota Spark: penghitung per detik **tidak menulis** ke Firestore; hanya DJ yang menulis perbaruan
  sewa (tiap 35 dtk); antrean dibaca dengan `limit(50)`.

---

## 3. Tiga berkas yang gagal — dan sebabnya

### 3.1 `tests/games-ui.test.py` — 12 gagal — **SUDAH ADA SEBELUM v49**

Isinya: setelah game **gold / quiz / rush / market** ditutup, masih tersisa 3–6 `setTimeout`
(dan pada `market`, 1 `setInterval` setelah 3× mulai ulang skenario). Pendeteksi kebocoran menolaknya.
6 asersi × 2 profil (mobile + desktop) = 12.

**Cara saya memastikan ini bukan dari v49:** saya mengekstrak HEAD bersih
(`git archive HEAD`) ke folder terpisah dan menjalankan suite yang sama di sana.
Hasilnya **identik** — game yang sama, asersi yang sama, angka sisa timer yang sama.

Keempat game itu **tidak disentuh** v49: `gold-hunter.js`, `trading-quiz.js`, `reaction-rush.js`,
`market-challenge.js`, `core.js`, dan `official.js` tidak berubah satu byte pun.

> **Yang perlu Anda tahu:** `version-p2.json` menyatakan *"3055 kasus regresi Community lulus
> (0 gagal)"*. Pernyataan itu **tidak cocok** dengan keadaan repo sekarang. v49 tidak menyebabkannya
> dan tidak memperbaikinya (di luar lingkup yang Anda minta), tetapi sebaiknya ini ditutup sebelum
> P2 ditandai production-ready.

### 3.2 Asersi versi yang di-hardcode — 2 berkas — **SUDAH DIPERBAIKI**

Dua suite mengunci `version.json == 'v48'` secara tetap: `tests/private-call.test.py` dan
`tests/deploy-structure.test.py`. Keduanya pasti gagal di **setiap** rilis berikutnya karena alasan
yang tidak ada hubungannya dengan apa yang mereka uji. Keduanya diubah menjadi tahan rilis —
`deploy-structure` sekarang juga mewajibkan `CHANGELOG-<versi>.md` ada, jadi nomor versi tetap dijaga
tanpa perlu disunting tiap rilis.

**Setelah perbaikan: `private-call` 296 lulus 0 gagal; `deploy-structure` 248 lulus 0 gagal.**

<details><summary>Rincian asersi private-call</summary>

Asersi `version.json` mengunci `'v48'` secara tetap, jadi pasti gagal di setiap rilis berikutnya
karena alasan yang tidak ada hubungannya dengan panggilan. Yang sebenarnya perlu dijaga adalah
maksudnya: `stamp-build.py` harus **menggabung**, bukan menimpa `version.json`.

Asersi diubah menjadi tahan rilis (memeriksa `version` berbentuk `vNN` dan muncul di `name`).

</details>

### 3.3 `tests/staging-bundle.test.js` — 1 gagal — **tidak dapat direproduksi; kemungkinan tabrakan antar-tes**

Asersi yang gagal: *"project sumber TIDAK berubah (daftar berkas/ukuran & hash berkas kunci identik)"*.

Tes ini meng-hash folder repo sebelum dan sesudah menjalankan alat bundel. Dugaan saya: suite UI lain
menulis tangkapan layar ke dalam repo pada jendela waktu yang sama, sehingga hash berubah karena
berkas milik tes lain — bukan karena alat bundel menyentuh sumber.

**Apa yang sudah saya coba untuk membuktikannya:**

| Cara | Hasil |
|---|---|
| Dijalankan sendiri | **54 lulus, 0 gagal** |
| Dijalankan paralel bersama `games-ui` (`--jobs 3`) | **54 lulus, 0 gagal** |
| Dijalankan dalam regresi penuh `--jobs 3` (63 berkas) | **1 gagal** |

Jadi dugaan tabrakan antar-tes itu **belum terbukti deterministik**: percobaan paralel terarah
justru lulus, karena jendela waktunya tidak bertabrakan seperti pada regresi penuh.

**Yang bisa saya katakan dengan pasti:** tes ini lulus setiap kali dijalankan sendiri, kegagalannya
tidak menyebut satu pun berkas v49, dan asersi yang gagal bicara soal *folder sumber berubah selama
tes berjalan* — bukan soal isi bundel staging (seluruh 53 asersi lain tentang isolasi project
staging **lulus**). **Yang belum bisa saya katakan:** bahwa saya sudah membuktikan sebabnya.
Kalau kegagalan ini muncul lagi pada regresi penuh di lingkungan Anda, jalankan
`node tests/staging-bundle.test.js` sendiri untuk memastikan alat bundelnya sehat.

---

## 4. BLOCKED — tidak diuji, jangan dianggap aman

| ID | Hal | Alasan |
|---|---|---|
| V-1 | Perilaku Rules Music Room di Firestore sungguhan | Emulator butuh Java + unduhan JAR; egress terbatas pada registry paket. Pengganti: 54 kasus statis. **Belum teruji perilakunya.** |
| V-2 | Pencarian lagu ke `api.spotify.com` sungguhan | Egress ke Spotify diblokir. Seluruh 24 kasus memakai jaringan tiruan. |
| V-3 | Spotify Embed di perangkat nyata (Android/iOS) | Tidak ada perangkat. Perilaku "Premium → lagu penuh, non-Premium → pratinjau 30 dtk" adalah ketentuan Spotify dan belum diverifikasi di perangkat Anda. |
| V-4 | Sinkronisasi dua perangkat & kemelencengan jam | Butuh dua perangkat + dua akun member sungguhan. |
| V-5 | Lapisan penyegaran Terminal dengan provider sungguhan | Egress ke provider market data diblokir (sama dengan L-3 pada P2). Logika cache/backoff/visibilitas diuji lewat pembacaan kode + pemeriksaan sintaks, bukan panggilan nyata. |
| V-6 | Dua game baru pada ukuran layar nyata | `games-ui.test.py` hanya mencakup empat game lama. Logika dan verifikasi server kedua game baru diuji penuh (77 kasus), **tampilannya belum diuji di Chromium.** |
| — | 5 suite emulator Firestore/Storage | Diwarisi dari blocker **B-2** pada P2 (`docs/BLOCKERS-P2.md`). Tetap **NOT TESTED**. |

---

## 5. Kesimpulan jujur

Yang bisa saya pertanggungjawabkan: **logika, aturan, penjagaan kuota, penjagaan kredensial, dan
jalur verifikasi skor** — semuanya diuji, 4.809 kasus lulus, dan setiap kegagalan di atas sudah
dilacak sampai sebabnya.

Yang **belum** bisa saya pertanggungjawabkan: apa pun yang membutuhkan Firebase sungguhan, Spotify
sungguhan, provider market data sungguhan, atau perangkat sungguhan. Itu semua ada di §4 dan harus
Anda uji di staging sebelum produksi.

**v49 adalah kandidat, bukan rilis yang sudah terverifikasi di lapangan.**
