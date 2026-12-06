# CHANGED FILES v47.1 (Validasi Staging) — dibanding MSFX-v47-STORE2-STAGE4.zip

## Kode aplikasi yang berubah (6 berkas; `index.html`, `firestore.rules`, `netlify.toml`, `firebase-messaging-sw.js` TIDAK berubah)
| Berkas | Perubahan |
|---|---|
| `netlify/lib/st-pay.js` | `isLegacy` (diekspor); `orderView`: `canUpload` mengecualikan warisan, field `legacy` |
| `netlify/lib/st-pay-store.js` | `submitProof` menolak warisan (409 `legacy_order`); `closeOrder`: parameter `guard`, pembersihan `dueAt` basi pada jalur sistem; `sweep`: `budgetMs` |
| `netlify/functions/store-expire.js` | anggaran waktu 18 dtk; komentar |
| `store/st-pay.js` | instruksi pesanan warisan; form unggah disembunyikan untuk warisan |
| `store/st.css` | tombol jumlah 44 px pada 320 px |
| `version.json` | v47.1 |

## Alat baru (tidak ikut berjalan di Netlify; dipakai operator)
`tools/make-staging-bundle.js`, `tools/staging-firebase.example.json`, `tools/store-legacy-orders.js`, `tools/device-probe.html`

## Dokumen
Baru: `STAGING-RUNBOOK-v47.1.md`, `STAGING-VALIDATION-REPORT-v47.1.md`, `CHANGELOG-v47.1-STAGING-VALIDATION.md`, `CHANGED-FILES-v47.1.md`, `TEST-REPORT-v47.1-STAGING-VALIDATION.md`. Diubah: `DEPLOY-v47-STORE-STAGE4.md`, `DATA-SCHEMA-v47-STORE.md` (§11).

## Tes
Baru: `tests/store-rules.test.js`, `tests/store-rules-mutation.py`, `tests/store-rules.emulator.test.js`, `tests/store-legacy.test.js`, `tests/store-legacy-ui.test.py`, `tests/store-mobile-ui.test.py`, `tests/staging-bundle.test.js`, `tests/store-mutation-s5.py`, `tests/run-regression.py`, tangkapan layar `tests/store/shots5/`.
Diubah: `tests/helpers/{gc-env.js,st-env.js,st-e2e-server.js,stui.py}`, `tests/deploy-check.test.py`, `tests/deploy-structure.test.py`, `tests/store-backend.test.js`, `tests/store-orders.test.js`, `tests/store-pay.test.js`, `tests/store-mutation-s4.py` (pengaman keluar `__selesai`, penyesuaian v47.1).
