# TEST REPORT v35d — JOIN OUR TEAM — MSFX TRADE CIRCLE

Tanggal: 2026-10-14. Hanya hasil yang benar-benar dijalankan yang ditulis PASS/FAIL. Sisanya NOT RUN / NOT TESTED.

## Ringkasan eksekusi
| Suite | Hasil |
|---|---|
| `tests/recruit.test.js` (backend, Firestore tiruan) | **PASS 79 / FAIL 0** |
| `tests/recruit-ui.test.py` (Playwright Chromium, Firebase & API tiruan) | **PASS 45 / FAIL 0**, tanpa error JS |
| `tests/points.test.js` (regresi) | PASS 33 / FAIL 0 |
| `tests/ai.test.js` (regresi) | PASS 11 / FAIL 0 |
| `tests/news.test.js` (regresi) | PASS 49 / FAIL 0 |
| `node --check` recruit.js, rec-core.js, fsx.js | PASS |
| Diff `index.html` vs v35c | 1 baris lama diubah (handler `#pr_ev`), 0 dihapus, selebihnya tambahan |
| Keseimbangan kurung `firestore.rules` | PASS (0) |
| **Firestore Rules Emulator** | **NOT RUN** (npm/emulator tidak terjangkau dari lingkungan ini) |
| **Firebase & Netlify asli** | **NOT TESTED** |
| **FCM push asli** | **NOT TESTED** (payload & penerima diuji dengan tiruan) |
| **iPhone Safari / Android WebView asli** | **NOT TESTED** (hanya viewport mobile di Chromium) |

## 24 item QA
| # | Item | Status | Dasar |
|---|---|---|---|
| 1 | Halaman publik tampil tanpa login | PASS | UI test (stub Firebase) |
| 2 | Merek "MSFX TRADE CIRCLE" benar, tidak ada "MSF" | PASS | UI test + grep |
| 3 | Responsif mobile, tanpa scroll horizontal | PASS (Chromium) | UI test; perangkat asli NOT TESTED |
| 4 | Admin buka/tutup recruitment; saat tutup apply ditolak | PASS | backend + UI |
| 5 | Admin tambah/ubah/nonaktifkan/arsip lowongan | PASS | backend |
| 6 | Validasi form & consent | PASS | backend + UI |
| 7 | Anti-duplikat (email ternormalisasi, uid, cooldown, lock Accepted) | PASS | backend (tiruan, transaksi/konflik) |
| 8 | Nomor referensi + status awal tampil | PASS | UI + backend |
| 9 | Kandidat internal terikat UID dari token | PASS | backend |
| 10 | Kandidat eksternal: tanpa akun otomatis, ref + kode akses | PASS | backend |
| 11 | Transisi status valid + riwayat (aktor, waktu server, alasan) | PASS | backend |
| 12 | Tidak ada auto-accept | PASS | backend |
| 13 | Pre-test: MCQ/singkat/essay, batas waktu, percobaan, acak, passing | PASS | backend |
| 14 | Kunci jawaban tidak dikirim ke frontend | PASS | backend + UI |
| 15 | Submit tes idempoten | PASS | backend |
| 16 | Interview opsional | PASS | backend |
| 17 | Probation 30 hari (hari ke-N, progres, perpanjangan admin) | PASS | backend (unit tanggal WIB) |
| 18 | Evaluasi berbobot, total 100, skor server, keputusan admin + alasan | PASS | backend |
| 19 | Kompensasi tanpa nominal karangan, kesepakatan wajib, audit | PASS | backend |
| 20 | Dashboard kandidat hanya data sendiri | PASS | backend + UI |
| 21 | Otorisasi admin di backend, bukan sekadar tombol disembunyikan | PASS | backend (401/403) |
| 22 | Accepted tidak mengubah `profiles.role` | PASS | backend |
| 23 | Firestore Rules least-privilege | **NOT RUN** (emulator); ditinjau manual, skenario di DEPLOY §8 | — |
| 24 | Notifikasi generik via push existing | PASS (tiruan) / NOT TESTED (FCM asli) | backend |

## Keterbatasan / bug diketahui
- Email kandidat eksternal tidak terverifikasi; tidak ada notifikasi email; kandidat eksternal tidak dapat push.
- Tidak ada CAPTCHA (hanya honeypot, rate limit 5/jam/IP, kunci brute-force kode akses).
- Pencarian teks admin hanya pada baris yang sudah dimuat.
- Reviewer ditugaskan lewat UID teks.
- Retensi/penghapusan data manual.
- Teks privacy notice perlu ditinjau ahli hukum.
- Filter status+posisi mungkin meminta indeks komposit Firestore.
- Tes backend memakai Firestore tiruan; semantik Firestore asli belum teruji.
- Belum ada yang di-deploy.
