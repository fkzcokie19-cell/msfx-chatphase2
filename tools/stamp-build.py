#!/usr/bin/env python3
"""Cap nomor build ke index.html dan version.json.

Dijalankan SEBELUM membuat ZIP. Tanpa ini, index.html memakai BUILD "dev"
dan pemeriksa versi diam saja (sengaja — supaya pengembangan lokal tidak
terus-menerus memunculkan bilah "versi baru").
"""
import json, os, re, sys, datetime

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
bid = datetime.datetime.now(datetime.timezone.utc).strftime("%Y%m%d-%H%M%S")

ix = os.path.join(ROOT, "index.html")
s = open(ix, encoding="utf-8").read()
new, n = re.subn(r'const BUILD = "[^"]*";', 'const BUILD = "%s";' % bid, s, count=1)
if n != 1:
    sys.exit("GAGAL: baris `const BUILD = \"...\";` tidak ditemukan di index.html")
open(ix, "w", encoding="utf-8").write(new)

# PENTING: version.json sudah dipakai deploy-check.html dan beberapa uji
# (field `version` dan `name`). Gabungkan — JANGAN menimpa isinya.
vp = os.path.join(ROOT, "version.json")
try:
    j = json.load(open(vp, encoding="utf-8"))
except Exception:
    sys.exit("GAGAL: version.json tidak terbaca; jangan dibuat ulang dari nol")
if not isinstance(j, dict) or "version" not in j:
    sys.exit("GAGAL: version.json kehilangan field `version` — berhenti daripada merusaknya")
j["build"] = bid
with open(vp, "w", encoding="utf-8") as f:
    json.dump(j, f, ensure_ascii=False)
    f.write("\n")

print("build " + bid)
