# MSFX v33 GABUNGAN — Competition Engine + Event Engine + Responsive Premium

Gabungan dari tiga paket v33 (semuanya turunan v32):
- **Competition Engine** (paket MSFX-v33): netlify/functions/points.js, blok CMP di index.html, tests/points.test.js
- **Event Engine** (MSFX-v33-EVENT-ENGINE): halaman event Treasure Circle di index.html (lihat EVENT-ENGINE-v33.md)
- **Responsive Premium** (MSFX-v33-RESPONSIVE): blok CSS di akhir <style> index.html
- **firestore.rules** = Event Engine v28 (tcEvents, tcEntries, tcProofs, tcXmIds, tcAudit) + Competition v28 (compScores, adminAudit, COMPLETED hanya via backend)

## Deploy
1. Deploy folder ini ke Netlify (tanpa env baru).
2. Tempel firestore.rules di Firebase Console -> Rules -> UJI di Rules Playground -> Publish. Skenario uji Event: lihat EVENT-ENGINE-v33.md.
3. Deploy BERSAMAAN: client memanggil action `time`/`score` yang hanya ada di points.js baru.
Rollback: deploy ulang v32 + rules v27.
