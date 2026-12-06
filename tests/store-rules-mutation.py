#!/usr/bin/env python3
# Uji mutasi untuk tests/store-rules.test.js: menyalin proyek ke folder sementara (symlink), menyuntikkan aturan berbahaya ke
# SALINAN firestore.rules, lalu memastikan uji statis GAGAL — dengan pemeriksaan md5 DIMATIKAN (STORE_RULES_SKIP_MD5=1) agar yang terbukti adalah pemeriksaan struktural, bukan sidik jari berkas. Berkas asli tidak disentuh. Jalankan: python3 tests/store-rules-mutation.py
import os, shutil, subprocess, sys, tempfile
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RULES = open(os.path.join(ROOT, "firestore.rules"), encoding="utf8").read()
END = "\n  }\n}"
i = RULES.rindex(END)
def inj(txt): return RULES[:i] + "\n" + txt + "\n" + RULES[i:]
MUT = {
 "R1 storeOrders dibaca member": inj("    match /storeOrders/{oid} { allow read: if ok(); }"),
 "R2 storeProofData dibaca admin": inj("    match /storeProofData/{p} { allow read: if admin(); }"),
 "R3 storeProofs ditulis klien": inj("    match /storeProofs/{p} { allow write: if ok(); }"),
 "R4 subkoleksi storeEntitlements": inj("    match /storeEntitlements/{u}/items/{k} { allow read: if request.auth.uid == u; }"),
 "R5 catch-all": inj("    match /{document=**} { allow read: if ok(); }"),
 "R6 segmen koleksi variabel": inj("    match /{col}/{id} { allow read: if ok(); }"),
 "R7 storeIdem wildcard rekursif": inj("    match /storeIdem/{r=**} { allow write: if ok(); }"),
 "R8 storeMeta dibaca semua yang login": inj("    match /storeMeta/{d} { allow read: if signedIn(); }"),
 "R9 storeProducts bisa ditulis admin": RULES.replace("match /storeProducts/{pid} { allow read: if ok(); allow write: if false; }", "match /storeProducts/{pid} { allow read: if ok(); allow write: if admin(); }"),
 "R10 adminAudit bisa ditulis": RULES.replace("match /adminAudit/{aid} { allow read: if admin(); allow write: if false; }", "match /adminAudit/{aid} { allow read: if admin(); allow write: if ok(); }"),
 "R11 admin() dilonggarkan": RULES.replace("function admin() { return ok() && role() in ['FOUNDER', 'ADMIN']; }", "function admin() { return ok(); }"),
 "R12 pointLedger boleh ditulis klien": RULES.replace("match /pointLedger/{lid} {", "match /pointLedger/{lid} { allow create: if ok();", 1),
}
bad = 0
for name, text in MUT.items():
    if text == RULES: print("  TIDAK TERPASANG (pola tidak ditemukan):", name); bad += 1; continue
    d = tempfile.mkdtemp(prefix="srm-")
    try:
        os.makedirs(os.path.join(d, "tests"))
        shutil.copy(os.path.join(ROOT, "tests", "store-rules.test.js"), os.path.join(d, "tests"))
        for e in ("index.html", "firebase-messaging-sw.js", "store", "netlify"): os.symlink(os.path.join(ROOT, e), os.path.join(d, e))
        open(os.path.join(d, "firestore.rules"), "w", encoding="utf8").write(text)
        r = subprocess.run(["node", os.path.join(d, "tests", "store-rules.test.js")], capture_output=True, text=True, env=dict(os.environ, STORE_RULES_SKIP_MD5="1"))   # md5 dimatikan: yang diuji adalah pemeriksaan STRUKTURAL
        ok = r.returncode != 0
        print(("  TERDETEKSI " if ok else "  LOLOS!!    ") + name)
        if not ok: bad += 1
    finally: shutil.rmtree(d, ignore_errors=True)
print("MUTASI RULES: %d/%d terdeteksi" % (len(MUT) - bad, len(MUT)))
sys.exit(1 if bad else 0)
