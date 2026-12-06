# MSFX v33 — Competition Engine, tahap 1 (di atas v32)
Berubah: netlify/functions/points.js, index.html (blok CMP), firestore.rules (→ v28), tests/points.test.js (baru).
Deploy: (1) deploy folder ini ke Netlify (env FIREBASE_SERVICE_ACCOUNT sudah ada, tidak ada env baru); (2) tempel firestore.rules di Firebase Console → UJI di Rules Playground dulu; (3) deploy BARENG: client baru memanggil action `time`/`score` yang hanya ada di points.js baru.
Rollback: deploy ulang v32 + rules v27 (data compScores/adminAudit tidak mengganggu fitur lama).

## Koleksi baru (hanya ditulis points.js; klien read-only)
- compScores/{cid}_{uid}: cid, uid, name, score(int), scoredAt, entryAt, updatedAt, updatedBy, reason, lastKey. Dibaca semua member terverifikasi (tanpa XM ID).
- adminAudit/{auto}: action, ref, by, role, detail, at. Dibaca admin saja.
## Aturan ranking (sama di server & klien)
skor ↓ → seri: skor yang tercapai lebih dulu (scoredAt) → pendaftaran lebih awal (entryAt) → uid. Urutan total, tanpa peringkat ganda.
Hasil final dihitung SERVER dari compScores; klien tidak mengirim rank/skor. Finalize hanya dari status Verification, hanya peserta VERIFIED.
## Catatan
Tes: node tests/points.test.js (Firestore tiruan; TIDAK menguji Security Rules).
