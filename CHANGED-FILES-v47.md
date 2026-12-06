# CHANGED FILES v47 (MSFX Store 2.0 Stage 4) — dibanding MSFX-v46-STORE2-STAGE3

## BARU
| Berkas | Isi |
|---|---|
| `netlify/lib/st-pay.js` | aturan murni: mesin status, validasi rekening/ongkir/bukti (JPEG), tampilan pesanan, entitlement |
| `netlify/lib/st-pay-store.js` | persistensi transaksi: bukti, setujui/tolak, lanjutkan status, batal/kedaluwarsa + stok, buka kembali, entitlement, konfigurasi, sapuan |
| `netlify/functions/store-expire.js` | fungsi terjadwal kedaluwarsa (503 tanpa env; throttle 30 dtk) |
| `store/st-pay.js` | UI pembeli: instruksi transfer, hitung mundur, unggah bukti, status |
| `store/st-payadm.js` | UI admin: Pesanan Masuk & Verifikasi Pembayaran |
| `store/st-setup.js` | UI admin: Rekening BCA (FOUNDER) & Ongkos Kirim |
| `tests/store-pay.test.js` | tes backend Stage 4 (54) |
| `tests/store-pay-ui.test.py` | tes browser Stage 4 (sekitar 270 asersi) |
| `tests/store-mutation-s4.py` | uji mutasi Stage 4 (B1–B28, U1–U15) |
| `CHANGELOG-v47-STORE-STAGE4.md`, `DATA-SCHEMA-v47-STORE.md`, `TEST-REPORT-v47-STORE-STAGE4.md`, `DEPLOY-v47-STORE-STAGE4.md`, `PLACEHOLDER-v47-STORE.md`, `CHANGED-FILES-v47.md`, `firestore-rules-v47-USULAN.txt` | dokumentasi |

## DIUBAH
| Berkas | Perubahan |
|---|---|
| `netlify/functions/store.js` | +15 action Stage 4, daftar batas laju/ukuran, badan besar hanya `proofSubmit`, `orders`/`order` memakai tampilan Stage 4, `catalog` tidak lagi mengembalikan `pay` |
| `netlify/lib/st-store.js` | `orderCreate`: ongkir, rekening aktif, snapshot `payTo`/`shipOpt`, batas bayar server, riwayat; batas pesanan belum selesai |
| `netlify/lib/st-rules.js`, `st-core.js` | `st-rules.js`: tampilan pesanan (`orderView`/`orderSummary`/`ORDER_STATUS`) **dipindah** ke `st-pay.js` (status lengkap Stage 4); ekspor `needId`, `intIn`, `ms`. `st-core.js`: `isFounder` |
| `netlify.toml` | + `[functions."store-expire"] schedule = "*/15 * * * *"` (blok lain tidak berubah) |
| `store/st.js`, `st-orders.js`, `st-cart.js`, `st-api.js`, `st-util.js`, `st-img.js`, `st-admin.js`, `st.css`, `st-loader.js` | integrasi modul baru, pilihan ongkir di checkout, ikon baru, `prepare(file, opt)` untuk bukti (≤ 400 KB), tombol admin, gaya Stage 4, `V=3` |
| `version.json`, `deploy-check.html` | v47; daftar modul Store baru |
| `tests/store-orders.test.js`, `tests/store-shop-ui.test.py` | asersi Stage 3 yang sengaja berubah (ditandai "DIUBAH SENGAJA (Stage 4)") |
| `tests/store-mutation-s3.py` | pola usang diperbarui (O1, O5, O9, O10, S10, S11), S15 dihapus, mode `DRY=1` |
| `tests/deploy-structure.test.py`, `deploy-check.test.py`, `functions-load.test.js` | v47, `store-expire`, modul baru |
| `tests/helpers/fbstub.py`, `st-e2e-server.js`, `st-env.js`, `stui.py` | peralatan uji (stub Firebase, server handler asli, Firestore tiruan) |

## TIDAK DIUBAH (diverifikasi)
`firestore.rules` (md5 `473872ae39312e186c0411aa811cb7ab`), `index.html`, `game/`, `netlify/functions/{ai,game,news,news-tick,points,push,recruit,turn}.js`, `netlify/lib/` selain berkas di atas, `firebase-messaging-sw.js`, `manifest.webmanifest`, `storage-rules-v46-USULAN.txt`, `STORAGE-RULES-v46-PENGUJIAN.md`.
