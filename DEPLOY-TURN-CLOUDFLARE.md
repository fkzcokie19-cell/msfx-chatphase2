# Memperbaiki TURN (tanpa menyentuh frontend)

## Kenapa

Diagnostik produksi 29 Okt 2026 menunjukkan:

```
✅ TURN: 5 server relay terdaftar
❌ TURN TIDAK BISA DIPAKAI — server terdaftar tapi alokasi relay GAGAL
```

Server Metered masih **terdaftar**, tapi **menolak mengalokasikan relay** — kredensial kedaluwarsa
atau kuota habis. Di jaringan seluler dengan NAT simetris, media WAJIB lewat relay; tanpa itu
sebagian peserta memang tidak akan pernah tersambung. **Tidak ada perbaikan kode yang bisa
menggantikan TURN yang mati.**

## Pilihan Bapak

| | Metered (sekarang) | Cloudflare Realtime TURN |
|---|---|---|
| Kuota gratis | kecil, sudah habis | **1.000 GB/bulan** |
| Setelah kuota | ikut paket Metered | $0,05 per GB |
| Perubahan kode | — | **tidak ada**, hanya env var |

Perkiraan pemakaian: voice room 6 orang berjalur relay memakai kira-kira 1–2 GB per jam total.
Dengan 1.000 GB, itu ratusan jam per bulan.

> Keputusan biaya ada di Bapak. Saya hanya menyiapkan supaya dua-duanya bisa dipakai.

## Cara memasang Cloudflare

1. Masuk dashboard Cloudflare → **Realtime** → **TURN** → buat **TURN Key**.
2. Salin **Key ID** dan **Key Secret**.
3. Netlify → Site configuration → Environment variables, tambahkan:
   - `CF_TURN_KEY_ID`
   - `CF_TURN_KEY_SECRET`
4. **Deploy ulang.** Environment variable hanya terbaca oleh deploy BARU.
5. Buka `?calldiag=1`, pastikan barisnya berubah jadi
   **`TURN BISA DIPAKAI — alokasi relay berhasil`**.

Env var Metered boleh dibiarkan. Kalau `CF_TURN_KEY_ID` dan `CF_TURN_KEY_SECRET` terisi,
Cloudflare yang dipakai; kalau dikosongkan lagi, otomatis kembali ke Metered.

## Catatan teknis

- Secret dikirim di header `Authorization`, **tidak pernah di URL** (ada tesnya).
- Kredensial berumur 24 jam, diminta ulang tiap kali panggilan dimulai.
- URL port 53 dibuang otomatis karena diblokir Chrome dan Firefox.
- Bentuk keluaran tetap ARRAY seperti sebelumnya, jadi **frontend tidak berubah sama sekali**.

Diuji di `tests/turn-backend.test.js` (26 kasus, kedua penyedia dijalankan sungguhan).


---

# Kalau Cloudflare minta pembayaran

Cloudflare memang meminta metode pembayaran walau kuota 1.000 GB-nya gratis. Ada tiga jalan lain.

## Pilihan 1 — Open Relay (gratis, TANPA akun & TANPA kartu)

TURN gratis dari Metered yang memakai *static auth*: kredensialnya dihitung sendiri di server
MSFX, jadi tidak perlu akun, API key, maupun kartu.

Netlify → Environment variables, tambahkan **satu** variabel:

| Nama | Isi |
|---|---|
| `OPENRELAY` | `1` |

Lalu deploy ulang, buka `?calldiag=1`, dan lihat baris TURN-nya.

**Yang harus Bapak tahu sebelum memilih ini:**
- Nilai host & secret-nya saya ambil dari halaman Open Relay milik Metered. Saya **belum bisa
  memverifikasinya dengan alokasi sungguhan**, karena lingkungan kerja saya tidak bisa menghubungi
  server itu. Diagnostik `?calldiag=1` akan menjawabnya dalam 30 detik.
- Ini layanan gratis **bersama** — kecepatan dan keandalannya tidak dijamin, dan bisa berubah
  sewaktu-waktu tanpa pemberitahuan. Cocok sebagai penyelamat sementara, kurang cocok sebagai
  tumpuan jangka panjang untuk komunitas 59 member.
- Kalau nilainya berubah, host & secret bisa ditimpa lewat `OPENRELAY_HOST` dan `OPENRELAY_SECRET`
  tanpa menyentuh kode.

## Pilihan 2 — Tunggu kuota Metered berganti bulan

Kuota gratis Metered **20 GB per bulan**. Kalau pemakaian Bapak di bawah itu per bulan, voice-nya
akan hidup lagi sendiri saat kuotanya ter-reset. Cek tanggal reset-nya di dashboard Metered.

Tapi perlu dihitung jujur: voice room 6 orang lewat relay memakai kira-kira **1–2 GB per jam**.
Dengan 20 GB, itu hanya sekitar **10–20 jam sebulan**. Untuk komunitas seaktif MSFX, kuota ini
memang akan habis lagi.

## Pilihan 3 — Naikkan paket Metered

Akun Metered sudah ada dan kodenya sudah jalan, jadi ini jalan paling singkat kalau Bapak memang
bersedia berbayar. Tidak ada perubahan kode maupun env var sama sekali.

## Ringkasnya

| | Biaya | Kartu? | Kuota | Keandalan |
|---|---|---|---|---|
| Open Relay | gratis | tidak | tidak dijamin | layanan bersama |
| Metered gratis | gratis | tidak | 20 GB/bln | baik |
| Metered berbayar | berbayar | ya | sesuai paket | baik |
| Cloudflare | gratis s/d 1.000 GB | ya | 1.000 GB/bln | baik |

Saran saya: **nyalakan `OPENRELAY=1` dulu malam ini** supaya voice-nya hidup, lalu putuskan jalur
jangka panjangnya dengan tenang. Kalau diagnostik bilang Open Relay juga gagal, berarti pilihannya
tinggal yang berbayar — dan saya akan bilang apa adanya, bukan menawarkan tambalan lain.
