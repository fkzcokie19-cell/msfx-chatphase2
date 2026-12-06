# DAFTAR BERKAS YANG BERUBAH — MSFX v49

Dasar pembanding: isi repo `msfx-chatphase2` pada commit `adab413` (v48 + Integrasi Phase 2).

**11 berkas diubah, 15 berkas baru.** Tidak ada berkas yang dihapus.

---

## 1. Berkas yang DIUBAH

| Berkas | Perubahan | Risiko |
|---|---|---|
| `index.html` | **(a)** blok `<style id="v49-smooth-css">` baru: kotak gambar beruang (`.picw`) + keadaan sibuk voice note. **(b)** pembantu `picHydrate()` + `vnBusy()`. **(c)** gambar pesan **room** dan **chat pribadi** dibungkus `<span class="picw">`. **(d)** `picHydrate(F)` dipanggil setelah kedua `innerHTML`. **(e)** `vnHtml` + `vnPlay` memakai keadaan sibuk; `vnPaint` memakai pemilih eksplisit `.vnb i` (dulu `"i"` — wajib diubah, kalau tidak bilah kemajuan tertukar dengan elemen pemuat baru). **(f)** muat awal chat pribadi memakai `SKEL`. **(g)** kartu `#mrcard` + jembatan `window.MSFX_MRX` + pemuat `music/mr-loader.js` + pengait tombol Back dan reset. **+138 baris, −10.** | Sedang |
| `terminal/index.html` | **(a)** `MSFX_FEED`: cache TTL + dedupe + backoff + interval sadar visibilitas. **(b)** `fetchQuote`/`fetchGoldSpot` dibungkus cache 12 dtk (aslinya menjadi `*Raw`). **(c)** dua `setInterval` poller jaringan diganti `MSFX_FEED.every()`. **(d)** pil status feed di header + CSS-nya. **(e)** `fetchGoldSpotRaw` menghormati `Retry-After`. **+132 baris, −5.** Lolos `terminal-src/tests/unit/syntax-check.js` (3 blok inline, 0 error). | Sedang |
| `game/gc.js` | Dua game baru didaftarkan (`pat`, `rsk`) di urutan **pertama** dengan lencana "Baru"; peta `art` dan `GFILE` ditambah; dua `<symbol>` gambar kartu (`gcs-a-pat`, `gcs-a-rsk`) disisipkan. Lencana "New" lama pada Gold Hunter dilepas. | Rendah |
| `game/games/games.css` | Blok CSS baru untuk Pattern Match (`.pm-*`) dan Risk Guard (`.rg-*`), ber-namespace `#gcp` seperti sebelumnya. Hanya **ditambahkan** di akhir berkas. | Rendah |
| `netlify/lib/gc-games.js` | Dua blok verifikasi baru (`pat`, `rsk`) + `require` dua modul bersama baru; `GAMES` dan `module.exports` ditambah. Blok `gold`/`quiz`/`rush`/`mkt` **tidak disentuh**. | Sedang |
| `netlify/lib/gc-rules.js` | `GAMES`, `NAMES`, `TTL_MS`, `DAILY.plays`, `MAX_SCORE` ditambah entri `pat`/`rsk`; dua cabang baru di `xpFor()`. Nilai game lama tidak berubah. | Rendah |
| `netlify/lib/gc-quests.js` | 2 misi harian + 2 achievement baru; 2 cabang baru di `contrib()`. Teks `all_rounder` diperbarui, **target tetap 4** (kemajuan member lama tidak hangus). | Rendah |
| `tools/sync-gc-shared.js` | `FILES` ditambah `pattern-logic.js` dan `risk-logic.js`. Enam berkas lama diregenerasi **byte-identik** (diverifikasi `--check`). | Rendah |
| `tests/deploy-structure.test.py` | Daftar function Community ditambah `spotify.js`; teks asersi dibuat ikut jumlah daftar (dulu menyebut "10 function" secara tetap). | Rendah |
| `tests/gc-dashboard.test.py` | Jumlah misi/achievement dibaca dari **katalog** (`gc-quests.js`) lewat `node -e`, bukan angka tetap 4/6 — supaya tes tidak pecah lagi tiap katalog tumbuh. Pencarian rekor Gold memakai **nama**, bukan indeks 0 (urutan kartu berubah). | Rendah |
| `version.json` | `v48` → `v49` dengan nama dan `base` baru. | Rendah |

### Tidak berubah satu byte pun
`firestore.rules` (aktif), `netlify.toml`, `firebase-messaging-sw.js`, `manifest.webmanifest`,
`404.html`, `deploy-check.html`, seluruh ikon dan ringtone, seluruh `store/**`, `stickers/**`,
`calls/**`, `game/games/{gold-hunter,trading-quiz,reaction-rush,market-challenge,core,official,api,util}.js`,
`game/games/{gold,rush,quiz,market}-logic.js`, `game/games/market-data.js`, `game/gc-loader.js`,
`game/gc.css`, seluruh `netlify/functions/*` yang sudah ada, seluruh `netlify/lib/**` selain tiga
berkas `gc-*` di atas, `netlify/lib/gc-shared/{util,gold-logic,rush-logic,quiz-logic,market-logic,market-data}.js`,
dan seluruh berkas tes lainnya.

> **`netlify.toml` sengaja tidak diubah.** Blok `[functions]` global sudah menyertakan
> `netlify/functions/_impl/**` dan `_lib/**`, jadi function `spotify` ikut terbundel tanpa
> konfigurasi tambahan. Satu berkas konfigurasi yang tidak disentuh = satu risiko deploy yang hilang.

---

## 2. Berkas BARU — kode

| Berkas | Isi |
|---|---|
| `game/games/pattern-logic.js` | **Logika murni Pattern Match** (dipakai BERSAMA klien & server). Papan diacak dari seed, mesin buka-kartu, kunci kartu salah, penilaian. Tanpa DOM, tanpa jaringan. |
| `game/games/pattern-data.js` | Katalog 10 pola candlestick + penggambar SVG. **Klien saja** — server hanya butuh nomor polanya, jadi sengaja TIDAK disinkronkan ke backend. |
| `game/games/pattern-match.js` | Tampilan + input + siklus hidup Pattern Match. |
| `game/games/risk-logic.js` | **Logika murni Risk Guard.** Delapan jalur harga dibangkitkan SEKALI dari seed sebelum pemain beraksi — itulah yang membuat replay server mungkin. Mesin posisi, biaya swap, stop out, margin call, penilaian. |
| `game/games/risk-guard.js` | Tampilan + input + siklus hidup Risk Guard (grafik sparkline, garis entry & stop out, bilah ekuitas). |
| `netlify/lib/gc-shared/pattern-logic.js` | Salinan CommonJS otomatis (dibuat `tools/sync-gc-shared.js`). **Jangan diedit tangan.** |
| `netlify/lib/gc-shared/risk-logic.js` | Idem. |
| `netlify/functions/_impl/spotify.js` | Pencarian lagu Spotify. Client Secret **hanya** di env var server; wajib ID token Community + email terverifikasi; allowlist panjang kueri; cache 10 menit **dibagi seluruh member**; rate limit per IP; `Retry-After` dihormati; **`preview_url` tidak diteruskan** ke klien. Tidak ada satu byte audio yang lewat di sini. |
| `netlify/functions/spotify.mjs` | Entri runtime modern (pola sama dengan `market.mjs`). |
| `music/mr-loader.js` | Pemuat lazy Music Room (pola sama dengan `game/gc-loader.js`). |
| `music/mr.js` | Panel Music Room: 3 room, dua mode, DJ bergilir dengan sewa berbatas waktu, antrean bersama, pencarian, dan sinkronisasi Spotify Embed. **Tidak menyentuh Firebase sendiri** — semua lewat `window.MSFX_MRX`. |
| `music/mr.css` | Gaya Music Room, ber-namespace `.mrp` / `.mr-*`. |

## 3. Berkas BARU — Rules & dokumen

| Berkas | Isi |
|---|---|
| `firestore-rules-v49-MUSIC-USULAN.txt` | **USULAN, belum di-deploy.** Isi = `firestore.rules` aktif + satu blok `musicRooms` (+ subkoleksi `queue`). Dibangun di atas Rules **aktif**, bukan di atas v48/v50 USULAN, supaya bisa Anda deploy sendiri tanpa harus memutuskan dua usulan yang masih terbuka. Diverifikasi: seluruh baris Rules aktif tetap ada apa adanya. |
| `CHANGELOG-v49.md` | Apa yang berubah dan mengapa. |
| `CHANGED-FILES-v49.md` | Berkas ini. |
| `TEST-REPORT-v49.md` | Hasil uji, termasuk yang **BLOCKED** dan yang **gagal sejak sebelum v49**. |
| `DEPLOY-v49.md` | Urutan deploy + dua tindakan wajib Anda. |

## 4. Berkas BARU — uji

| Berkas | Kasus | Isi |
|---|---|---|
| `tests/games-v49.test.js` | **77** | Logika kedua game + verifikasi server: replay cocok, skor/status/tick palsu ditolak, `too_fast`, log karangan, plafon skor, aksi tidak menggeser aliran acak, dan **jurang keterampilan** (memotong rugi vs menahan, 300 seed). |
| `tests/spotify-endpoint.test.js` | **24** | Secret tidak bocor di jalur mana pun (termasuk pesan error), bukan proxy terbuka, `preview_url` tidak diteruskan, cache bersama, `Retry-After` dihormati, kredensial salah → `bad_credentials`. Jaringan ditiru seluruhnya. |
| `tests/music-room.test.py` | **54** | Penjaga statis: tidak ada audio di luar Embed, modul tidak menyentuh Firebase langsung, jembatan membatasi id room, Rules usulan lengkap dan tidak mengubah aturan lama, `firestore.rules` aktif belum disentuh, dan tidak ada denyut posisi yang menulis ke Firestore. |
