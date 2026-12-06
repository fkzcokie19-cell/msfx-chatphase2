# MSFX P2 — Animated Trading Stickers + perbaikan chat/TradingView

Build: lihat `version.json` → `build`.

## Berkas BARU

| Berkas | Isi |
|---|---|
| `stickers/msfx-stickers.js` | Katalog 35 stiker. Tiap stiker dibangun sebagai SVG + CSS animations. **Tidak berisi rahasia, tidak mengambil apa pun dari luar.** |
| `stickers/msfx-sticker-ui.js` | Panel pemilih stiker + penggambar bubble. Tidak menyentuh Firestore sama sekali. |
| `tests/stickers.test.py` | 221 kasus uji di Chromium nyata. |

## Berkas DIUBAH

| Berkas | Perubahan |
|---|---|
| `index.html` | CSS stiker + panel; dua tag `<script defer>`; tombol stiker di komposer room (`#stb`) dan DM (`#dmstb`); cabang stiker di penggambar bubble room & DM; `sendSticker()` (room) dan `sendStk()` (DM); pratinjau reply/forward/daftar percakapan memakai label, bukan penanda mentah. |
| `version.json` | Stempel build baru. |

Sebelumnya di build ini juga: perbaikan latch viewport (chat sempit setelah papan ketik ditutup) dan room TradingView yang bisa di-mapping.

## FIRESTORE RULES — TIDAK ADA PERUBAHAN

Ini hasil audit, bukan asumsi.

Stiker **tidak** memakai field baru dan **tidak** memakai nilai `type` baru. Yang dikirim hanyalah
teks penanda di dalam `body` yang sudah diizinkan:

```
::msfx-sticker:buy-now
```

- **Pesan room** — dokumennya tetap `uid, name, body, likes, likeCount, createdAt` (+ `replyTo`,
  `replyName`, `tag`). Semuanya sudah ada di dalam `hasOnly([...])` Rules yang berlaku.
- **Pesan DM** — tetap `type: "text"` + `body`. `'text'` sudah ada di dalam
  `request.resource.data.type in ['text','image','file']`.

Jadi **`firestore-rules-v50-USULAN.txt` yang dikirim bersama ZIP ini SAMA PERSIS dengan yang
sebelumnya** — tidak ada yang perlu dipasang ulang ke Firebase untuk fitur stiker.
(Kalau Rules v50 belum pernah dipasang, itu urusan terpisah: perannya PREMIUM/PRIVATE/VIP/PRIORITY.)

Desain ini dipilih justru karena prompt melarang mengubah Rules secara spekulatif — dan kebetulan
juga lebih aman: id stiker divalidasi terhadap katalog lokal, jadi tidak ada URL maupun path yang
bisa diselundupkan lewat metadata.

## Kuota Firestore

Satu pesan stiker < 400 byte — lebih kecil daripada pesan teks panjang, dan **jauh** lebih kecil
daripada pesan gambar. Gambar animasinya ikut di-deploy bersama aplikasi, bukan disimpan per pesan.

---

# Revisi berikutnya — 3 laporan Founder

## 1. Panel stiker tidak bisa ditutup — BUG NYATA, sudah diperbaiki

Penyebabnya CSS, bukan logika. Proyek ini **tidak punya reset `[hidden]` global**; tiap komponen
menambahkan penjaganya sendiri (`#lb[hidden]`, `#pm[hidden]`, …). Aturan panel saya memakai
`display:flex` **tanpa** penjaga itu, dan aturan penulis mengalahkan `[hidden]` bawaan browser —
jadi `el.hidden = true` tidak menyembunyikan apa pun. Panel tetap menempel di layar.

Perbaikan: `.stkp[hidden]{display:none}`.

**Tesnya juga salah, dan itu yang lebih berbahaya.** Tes lama hanya memeriksa `MSFX_STK.isOpen()`,
yang membaca atribut — jadi ia lulus sementara panelnya masih terlihat. Sekarang penutupan
dibuktikan **dari piksel** (posisi dan `display` nyata). Sudah diverifikasi: bug sengaja
dikembalikan → tes GAGAL; perbaikan dipasang → tes lulus.

## 2. Kamera video call dicerminkan

Tidak ada `scaleX(-1)` di mana pun dalam kode — jadi cerminnya datang dari luar kode kita.
Penyebab yang paling mungkin: sebagian WebView Android menyuntikkan transform cermin sendiri
pada `<video>` kamera depan, dan **gaya inline mengalahkan stylesheet apa pun**.

Tiga lapis pertahanan sekarang:
1. `transform:none!important` — dan selektornya diperluas, karena tile video **room call**
   (`.ct video`) ternyata belum pernah tercakup sama sekali.
2. `pcUnmirror()` — membersihkan gaya inline langsung di elemen, dipanggil tiap kali aliran
   video dipasang dan saat panggilan ditutup.
3. Tes menjaga maksudnya (tidak ada cermin di mana pun), bukan satu baris CSS tertentu.

Kamera default tetap **depan**, seperti WhatsApp; tombol balik ke kamera belakang sudah ada.

> Jujur: kalau setelah ini masih tercermin, berarti perangkatnya mencerminkan di tingkat
> **aliran media**, bukan tampilan — artinya lawan bicara pun melihatnya tercermin, dan CSS tidak
> bisa memperbaikinya. Kalau itu terjadi, tolong sebutkan merek & tipe HP-nya.

## 3. Dihaluskan ala iOS

- Lembar panel kini meluncur **dua arah** dengan kurva pegas iOS `cubic-bezier(.32,.72,0,1)`.
  Sebelumnya hanya membuka yang dianimasikan; menutup terasa putus.
- Latar meredup halus, bukan hilang mendadak.
- Umpan balik ketukan pada sel stiker dan tombol tutup.
- `hidden` dipasang lewat timer, **bukan** `transitionend` — kalau animasi dimatikan
  (Reduce Motion) atau transisinya terputus, `transitionend` tidak pernah datang dan panelnya
  akan menggantung selamanya. Ditambah uji buka-tutup 4x berturut-turut.
- Semua penghalusan tunduk pada Reduce Motion.

---

# Tautan bisa diklik di dalam pesan

## Yang ditemukan saat audit

- **Pesan room tidak punya deteksi tautan sama sekali.** Teksnya cuma di-escape lalu `@kata`
  disorot. Jadi link Google Meet yang dikirim di Diskusi Umum/Eksklusif memang teks mati.
- **Pesan DM punya, tapi hanya mengenali yang diawali `https://`.** Padahal orang biasanya
  menempel/mengetik `meet.google.com/abc-defg-hij` apa adanya — itu pun tidak jadi tautan.

## Perbaikan

Satu fungsi `linkify()` dipakai **bersama** room dan DM, jadi perilakunya tidak lagi bercabang dua.

Yang dikenali: `https://…`, `http://…`, `www.…`, dan domain telanjang ber-TLD umum
(`meet.google.com/x`, `zoom.us/j/1`, `tradingview.com/chart/XAUUSD`). Domain telanjang otomatis
diberi awalan `https://` saat dibuka.

Yang **tidak** dikenali, dan itu disengaja:
- `javascript:`, `data:`, dan skema lain — tidak pernah cocok dengan polanya, jadi tidak akan pernah
  sampai ke `href`. Hanya `http`/`https` yang mungkin lolos.
- Teks Indonesia yang mirip domain: `Rp1.500.000`, `jam 19.30` — tetap teks biasa.
- Tanda baca akhir kalimat tidak ikut tertelan: `buka meet.google.com/x.` → titiknya di luar tautan.

Tautan dibuka di tab baru dengan `rel="noopener noreferrer nofollow"`, dan diberi
`overflow-wrap:anywhere` supaya tautan panjang tidak melebarkan bubble sampai chat bisa digeser
menyamping.

## Pengujian — `tests/chat-links.test.py` (80 kasus)

13 bentuk pesan diuji satu per satu, plus 7 percobaan XSS (`<img onerror>`, `<script>`,
`javascript:`, suntik atribut lewat tanda kutip di dalam URL, `<a href=javascript:>`).

Keampuhannya dibuktikan dengan **uji mutasi**, bukan sekadar "lulus":
- escaping teks bukan-tautan dimatikan → 4 kasus GAGAL ✔
- validasi skema `href` dimatikan → 7 kasus GAGAL ✔

> Dua kali tes ini sempat menuduh tanpa dasar, dan keduanya saya perbaiki: (a) pemeriksaan XSS
> mula-mula memindai seluruh bubble sehingga ikut menghitung `<svg>` ikon avatar — SEMUA kasus
> "gagal" padahal escaping-nya benar; (b) pencacah `alert()` naik sendiri karena nilai balik
> `pg.evaluate` adalah fungsi alert yang baru dipasang, lalu disentuh saat diserialkan Playwright.
