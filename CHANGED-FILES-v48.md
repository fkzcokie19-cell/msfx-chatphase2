# CHANGED-FILES v48 (terhadap v47.1)

## Kode aplikasi
| Berkas | Perubahan |
|---|---|
| `index.html` | CSS `<style id="chatx-css">` (Liquid Glass khusus `#chat` + `.dmc`); header ringkas, banner sematan (`#pinbar`), composer room & chat pribadi, menu lampiran, bilah rekam & pratinjau voice note, dropdown mention (`#mdd`), `draw()` bubble baru, `send()` (mention UID + fallback), `notifyAll(…, mu)`, `watchPins/renderPins/jumpTo`, pref notifikasi `mention`, `openR(room, mid)` |
| `netlify/functions/push.js` | `kind:"mention"` (server membaca pesan & profil penerima; dedup; pref); push room mengecualikan yang di-mention |
| `firebase-messaging-sw.js` | data notifikasi membawa `mid`; ketuk membuka room + pesan |
| `version.json` | v48 |

## Rules (USULAN — tidak aktif)
| Berkas | Keterangan |
|---|---|
| `firestore-rules-v48-USULAN.txt` | v44 + validasi mention + sematan hanya admin(); BELUM DI-DEPLOY, menunggu persetujuan Founder |
| `firestore.rules` | **TIDAK BERUBAH** (md5 473872ae39312e186c0411aa811cb7ab) |

## Tes baru / diubah
| Berkas | Isi |
|---|---|
| `tests/chat-ui.test.py` | tata letak, tema terang/desktop, aksi pesan, peran, sematan (member ditolak di UI, sematan lama, pesan dihapus, banyak room), navigasi, keadaan |
| `tests/chat-mention.test.py` | dropdown, UID, nama kembar, nonaktif, 5 maks, XSS, fallback Rules lama, notifikasi, retry push |
| `tests/chat-media.test.py` | menu lampiran, foto, galat, voice note (rekam/pratinjau/putar/hapus/gagal-kirim), jalur UA iOS, composer chat pribadi |
| `tests/mention-push.test.js` | `push.js` asli dengan fetch tiruan (25 kasus) |
| `tests/chat-rules.test.js` | statis: Rules produksi tidak berubah, selisih usulan, pagar, klien sejalan, mutasi penganalisis |
| `tests/chat-rules.emulator.test.js` | emulator (v44 vs v48) — **belum dijalankan (NOT TESTED)** |
| `tests/chat-mutation.py` | 26 mutasi pada kode; tes harus gagal |
| `tests/helpers/chat-fs-fake.js`, `tests/helpers/chatfs.py` | Firestore tiruan di memori + fixture bersama |
| `tests/chat/make-shots.py`, `tests/chat/shots/*.png` | pembuat & hasil screenshot dokumentasi (Chromium, data fiktif) |
| `tests/deploy-structure.test.py`, `tests/deploy-check.test.py` | penanda versi v48 |
| `tests/store-mobile-ui.test.py` | koreksi pengamatan Back Store (R8) — tidak terkait chat |

## Dokumen
`CHANGELOG-v48-CHAT-UX-V1.md`, `TEST-REPORT-v48-CHAT-UX-V1.md`, `DEPLOY-v48-CHAT-UX-STAGING.md`, `DATA-SCHEMA-v48-CHAT.md`, `CHANGED-FILES-v48.md`; koreksi R8 pada `CHANGELOG-v47.1-STAGING-VALIDATION.md`, `DEPLOY-v47-STORE-STAGE4.md`, `STAGING-RUNBOOK-v47.1.md`, `STAGING-VALIDATION-REPORT-v47.1.md`.
