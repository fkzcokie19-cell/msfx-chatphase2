# DAFTAR FILE v45 (terhadap baseline v44.1)

Dibandingkan dengan pohon v44.1 (`diff -rq`). **Semua file lain identik dengan v44.1** — termasuk `firestore.rules`, `firebase-messaging-sw.js`, `manifest.webmanifest`, `game/*`, seluruh `netlify/functions/*` selain `store.js`, dan seluruh `netlify/lib/*` selain `st-*.js`. Satu-satunya kode bersama yang dipakai backend baru adalah `netlify/lib/fsx.js` (**tidak diubah**).

## Kode yang berjalan (akan ikut ter-deploy)

| File | Status | Perubahan |
|---|---|---|
| `netlify/functions/store.js` | **BARU** (123 baris) | Backend Store: action `config/catalog/item/rewards/adminList/adminSave/adminStatus`; auth ID token Firebase; otorisasi admin di server; saklar `STORE_V2`. |
| `netlify/lib/st-core.js` | **BARU** (77) | Galat terstruktur, penahan laju, verifikasi identitas, peran dari Firestore. |
| `netlify/lib/st-rules.js` | **BARU** (96) | Validasi & normalisasi katalog (murni, tanpa I/O), tampilan member vs admin. |
| `netlify/lib/st-store.js` | **BARU** (74) | Akses Firestore Store: transaksi atomik simpan produk / ubah status / revisi katalog / audit. |
| `store/st-loader.js` | **BARU** (48) | Pemuat malas modul Store (`MSFX_ST.open/reset/deep/back`). |
| `store/st.js` | **BARU** (325) | Beranda, Marketplace, Detail, Rewards, navigasi internal. |
| `store/st-admin.js` | **BARU** (166) | Editor katalog admin (daftar, formulir, konfirmasi, penanganan bentrok). |
| `store/st-api.js` | **BARU** (58) | Klien API + cache sesi + pemetaan galat. |
| `store/st-util.js` | **BARU** (68) | Escape HTML, format Rupiah, ikon, placeholder, ilustrasi banner (placeholder). |
| `store/st.css` | **BARU** (236) | Gaya Store (prefix `sx-`, tema hitam-emas; aturan reset berspesifisitas 0 agar tidak mengganggu aplikasi). |
| `index.html` | diubah (+19 −4) | Nav ke-5 + section `#t-store`; hook `go()`; `<script src="store/st-loader.js" defer>`; jembatan `window.MSFX_STX`; `CMP.open` menerima `store|pts|rwd`; hook logout; lapisan Store di `navPop`. **Tidak ada fitur lama yang dihapus.** |
| `netlify.toml` | diubah (+6) | Blok header `/store/*` → `no-cache`, **ditambah di akhir berkas**; bagian sebelumnya tidak berubah. |
| `deploy-check.html` | diubah (+12 −1) | Fungsi `store` di daftar; probe berkas `store/*`; probe konfigurasi (401 = AKTIF, 503 `not_configured` = peringatan). |
| `version.json` | diubah | `v45` / `MSFX-v45-STORE2-STAGE2`. |

## Security Rules (USULAN — TIDAK diterapkan ke produksi)
| File | Status |
|---|---|
| `firestore.rules` (+ salinan `firestore-rules-v45-USULAN.txt` di luar ZIP) | **Identik byte-per-byte dengan v44.1** (md5 `473872ae39312e186c0411aa811cb7ab`). Koleksi baru (`storeCatalog`, `storeMeta`) hanya diakses service account; path tanpa `match` ditolak untuk klien. **Tidak ada aturan baru yang perlu dipublikasikan untuk Stage 2.** |

## Tes & alat uji (tidak ikut berjalan di produksi)
| File | Status |
|---|---|
| `tests/store-backend.test.js` | **BARU** — 53 tes backend (handler asli di atas Firestore tiruan) |
| `tests/store-ui.test.py` | **BARU** — 186 asersi browser (Chromium) |
| `tests/store-mutation.py` | **BARU** — 27 mutasi (13 backend, 14 UI) untuk membuktikan tes tidak lulus hampa |
| `tests/helpers/st-env.js`, `st-e2e-server.js`, `fbstub.py` | **BARU** — Firestore/identitytoolkit tiruan, server E2E (handler asli), stub modul Firebase |
| `tests/functions-load.test.js` | diubah (+2 −1) — `store` masuk daftar fungsi |
| `tests/deploy-structure.test.py` | diubah (+13 −3) — daftar fungsi/berkas, versi v45, header `/store/*`, urutan nav, loader |
| `tests/deploy-check.test.py` | diubah (+9 −6) — fungsi `store`, probe, versi v45 |
| `tests/store/shots/*.png` | **BARU** — 15 tangkapan layar (kosong/produk/detail/admin/galat/rewards/desktop) |

## Dokumen (baru)
`CHANGELOG-v45-STORE-STAGE2.md`, `CHANGED-FILES-v45.md` (file ini), `DEPLOY-v45-STORE-STAGE2.md`, `DATA-SCHEMA-v45-STORE.md`, `TEST-REPORT-v45-STORE-STAGE2.md`, `PLACEHOLDER-v45-STORE.md`.
