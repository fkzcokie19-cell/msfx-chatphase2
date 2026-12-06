# MSFX v26 — Competition + Points + Store
1. Netlify: deploy folder ini (index.html + netlify/functions/points.js). Env FIREBASE_SERVICE_ACCOUNT sudah ada (dipakai push.js).
2. Firebase Console → Firestore → Rules: tempel isi firestore.rules (v26 = v25 + 1 blok baru). Uji di Rules Playground/emulator DULU (belum diuji di sini).
3. Uji dengan 2 akun: member (daftar XM ID, tukar poin) dan ADMIN/FOUNDER (verify, finalize, produk, adjust, reconcile).
4. Rollback: deploy ulang paket v30.1 + rules v25. Data koleksi baru (competitions, compEntries, compResults, pointWallets, pointLedger, storeProducts, redemptions) tidak mengganggu fitur lama.
