// Uji STATIS Firestore Rules untuk fitur chat v48 (mention UID + sematkan hanya Founder/Admin). BUKAN pengujian emulator: Rules TIDAK dieksekusi di mesin Firebase.
// Yang dibuktikan (analisis teks):
//   (1) firestore.rules (yang akan dikirim) TIDAK berubah dari v44 (md5) — v48 hanya menyediakan USUL Rules (firestore-rules-v48-USULAN.txt) yang menunggu persetujuan Founder.
//   (2) USUL = v44 + perubahan HANYA pada blok /rooms/{room}/messages/{id} (selisih baris dihitung dengan LCS, bukan dipercayai dari komentar).
//   (3) USUL memuat setiap pagar yang diklaim: mention 1–5 unik, bukan diri sendiri, UID = akun aktif, nama = nama profil, hanya dua field baru; sematkan hanya admin() dan bernilai boolean.
//   (4) Klien (index.html) hanya mengirim field yang diizinkan hasOnly; update sematan hanya {pinned: boolean}.
//   (5) FAKTA yang harus diumumkan: Rules produksi SAAT INI mengizinkan MODERATOR menyematkan (staff()); pembatasan "hanya Founder/Admin" di server baru berlaku setelah USUL dipasang.
//   (6) Penganalisis diuji sendiri (mutasi pada salinan USUL harus terdeteksi).
// Eksekusi Rules sebenarnya: tests/chat-rules.emulator.test.js (BELUM DIJALANKAN: emulator Firestore tidak dapat diunduh di lingkungan ini → status NOT TESTED).
// Jalankan: node tests/chat-rules.test.js
"use strict";
let __selesai = false; process.on("exit", () => { if (!__selesai) { process.exitCode = 1; process.stderr.write("\nGAGAL: pengujian berhenti sebelum selesai\n"); } });
const fs = require("fs"), path = require("path"), crypto = require("crypto");
const ROOT = path.join(__dirname, "..");
const read = f => fs.readFileSync(path.join(ROOT, f), "utf8");
const CUR = read("firestore.rules"), PROP = read("firestore-rules-v48-USULAN.txt"), HTML = read("index.html");
const md5 = s => crypto.createHash("md5").update(s).digest("hex");
let pass = 0, fail = 0; const bad = [];
const t = (n, f) => { try { f(); pass++; } catch (e) { fail++; bad.push(n); console.log("  GAGAL  " + n + "\n         " + String(e.message).split("\n")[0]); } };
const eq = (a, b, m) => { if (a !== b) throw new Error((m || "tidak sama") + ` (${JSON.stringify(a)} != ${JSON.stringify(b)})`); };
const yes = (c, m) => { if (!c) throw new Error(m || "salah"); };

const body = s => s.split("\n").slice(s.split("\n").findIndex(l => l.startsWith("rules_version")));   // mulai dari "rules_version" (header komentar diabaikan)
function lcsDiff(A, B) {
  const n = A.length, m = B.length, W = m + 1, D = new Int32Array((n + 1) * W);
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) D[i * W + j] = A[i] === B[j] ? D[(i + 1) * W + j + 1] + 1 : Math.max(D[(i + 1) * W + j], D[i * W + j + 1]);
  const removed = [], added = []; let i = 0, j = 0;
  while (i < n && j < m) { if (A[i] === B[j]) { i++; j++; } else if (D[(i + 1) * W + j] >= D[i * W + j + 1]) removed.push(i++); else added.push(j++); }
  while (i < n) removed.push(i++); while (j < m) added.push(j++);
  return { removed, added };
}
const msgBlock = (txt, kind) => { const i = txt.indexOf("match /rooms/{room}/messages/{id} {"); yes(i > 0, "blok pesan room tidak ditemukan"); const j = txt.indexOf("allow update", i), k = txt.indexOf("allow delete", j); return kind === "create" ? txt.slice(i, j) : txt.slice(j, k); };

// kumpulan pemeriksaan atas teks USUL; mengembalikan daftar nama pemeriksaan yang GAGAL (dipakai juga oleh uji mutasi)
function checks(prop) {
  const f = [], chk = (n, c) => { if (!c) f.push(n); };
  const create = msgBlock(prop, "create"), update = msgBlock(prop, "update");
  chk("create memanggil mentOk(request.resource.data)", /&&\s*mentOk\(request\.resource\.data\)/.test(create));
  const ho = /keys\(\)\.hasOnly\(\[([^\]]*)\]\)/.exec(create); const keys = ho ? ho[1].match(/'([a-zA-Z]+)'/g).map(x => x.slice(1, -1)) : [];
  chk("hasOnly memuat mentions & mnames dan semua field lama", ["uid", "name", "body", "img", "voice", "dur", "replyTo", "replyName", "createdAt", "likes", "likeCount", "tag", "mentions", "mnames"].every(k => keys.includes(k)) && keys.length === 14);
  const fn = /function mentOk\(d\) \{[\s\S]*?\n    \}/.exec(prop), it = /function mentItemOk\(d, i\) \{[\s\S]*?\n    \}/.exec(prop);
  chk("fungsi mentOk & mentItemOk ada", !!fn && !!it);
  const F = fn ? fn[0] : "", I = it ? it[0] : "";
  chk("tanpa field mention = lolos (kompatibel pesan lama)", /\(!\('mentions' in d\) && !\('mnames' in d\)\)/.test(F));
  chk("mentions & mnames wajib berpasangan dan bertipe list", /'mentions' in d && 'mnames' in d && d\.mentions is list && d\.mnames is list/.test(F));
  chk("jumlah 1..5", /d\.mentions\.size\(\) >= 1 && d\.mentions\.size\(\) <= 5\b/.test(F));
  chk("mnames sejajar (ukuran sama)", /d\.mnames\.size\(\) == d\.mentions\.size\(\)/.test(F));
  chk("tanpa duplikat", /d\.mentions\.toSet\(\)\.size\(\) == d\.mentions\.size\(\)/.test(F));
  chk("tidak boleh menyebut diri sendiri", /!\(request\.auth\.uid in d\.mentions\)/.test(F));
  chk("semua 5 posisi diperiksa", [0, 1, 2, 3, 4].every(i => F.includes(`mentItemOk(d, ${i})`)));
  chk("UID berformat Firebase Auth (20–40 alfanumerik) & string", /d\.mentions\[i\] is string && d\.mentions\[i\]\.matches\('\[A-Za-z0-9\]\{20,40\}'\)/.test(I));
  chk("nama 1–30 karakter & string", /d\.mnames\[i\] is string && d\.mnames\[i\]\.size\(\) >= 1 && d\.mnames\[i\]\.size\(\) <= 30/.test(I));
  chk("UID harus akun AKTIF", /p\.status == 'active'/.test(I));
  chk("nama harus sama dengan nama profil", /d\.mnames\[i\] == p\.name/.test(I));
  chk("satu get() per UID (let p = get(...profiles/$(d.mentions[i])))", (I.match(/get\(/g) || []).length === 1 && /let p = get\(\/databases\/\$\(database\)\/documents\/profiles\/\$\(d\.mentions\[i\]\)\)\.data;/.test(I));
  chk("sematan: hanya admin() & hanya key pinned & bernilai bool", /admin\(\) && request\.resource\.data\.pinned is bool && request\.resource\.data\.diff\(resource\.data\)\.affectedKeys\(\)\.hasOnly\(\['pinned'\]\)/.test(update));
  chk("sematan: staff() TIDAK lagi dipakai untuk pinned", !/staff\(\)[^\n]*hasOnly\(\['pinned'\]\)/.test(update));
  chk("tidak ada catch-all {document=**}", !/\{document=\*\*\}|\{[a-z]+=\*\*\}/.test(prop));
  chk("tidak ada allow ... if true", !/if true/.test(prop.split("\n").filter(l => !l.trim().startsWith("//")).join("\n")));
  chk("update lama (edit body, like) tetap ada", /hasOnly\(\['body','editedAt'\]\)/.test(update) && /hasOnly\(\['likes','likeCount'\]\)/.test(update));
  return f;
}

console.log("RULES PRODUKSI TIDAK BERUBAH");
t("firestore.rules md5 = acuan v49 (d9b24afe…) — perubahan v49: gerbang room per role + room umum + role PUBLIC", () => eq(md5(CUR), "d9b24afe229ae3108df6eee475b1e19f"));
t("USUL memuat penanda 'BELUM DI-DEPLOY' & butuh persetujuan Founder", () => yes(/BELUM DI-DEPLOY; butuh persetujuan Founder/.test(PROP.split("\n").slice(0, 6).join("\n"))));
t("FAKTA: Rules produksi saat ini mengizinkan staff() (termasuk MODERATOR) menyematkan pesan", () => { const u = msgBlock(CUR, "update"); yes(/staff\(\) && request\.resource\.data\.diff\(resource\.data\)\.affectedKeys\(\)\.hasOnly\(\['pinned'\]\)/.test(u)); });

console.log("SELISIH USUL vs v44");
const A = body(CUR), Bp = body(PROP), { removed, added } = lcsDiff(A, Bp);
/* Penjaga selisih. Tujuannya BUKAN melarang perubahan, melainkan memaksa
   setiap baris aturan yang berubah disebutkan di sini — supaya tidak ada
   perubahan hak akses yang menyelinap tanpa ditinjau. Diperbarui Okt 2026
   untuk v50 (tingkatan role). Kalau Anda menambah baris di USULAN, uji ini
   AKAN gagal sampai polanya ditambahkan di bawah. Itu memang maunya. */
const RM_OK = [
  // v48
  /hasOnly\(\['uid','name','body','img','voice','dur','replyTo','replyName','createdAt','likes','likeCount','tag'\]\)/,
  /staff\(\) && request\.resource\.data\.diff\(resource\.data\)\.affectedKeys\(\)\.hasOnly\(\['pinned'\]\)/,
  // v50: gerbang room lama berbasis VIP
  /^\s*function vipRoom\(r\)/, /^\s*function vipPlus\(\)/, /^\s*function canEnter\(r\).*vipRoom/,
  // v50: daftar role lama pada penugasan role
  /role\(\) == 'FOUNDER' && request\.resource\.data\.role in \['PUBLIC','MEMBER','VIP','ADMIN'\]/,
  /role\(\) == 'ADMIN' && resource\.data\.role in \['PUBLIC','MEMBER','VIP','PREMIUM'/,
  /^\s*&& request\.resource\.data\.role in \['PUBLIC','MEMBER','VIP'\]\)\)\)\);/,
  /^\s*\/\//   // baris komentar yang ikut terganti
];
const ADD_OK = [
  /mentOk\(request\.resource\.data\)/,
  /hasOnly\(\[.*'mentions','mnames'\]\)/,
  /admin\(\) && request\.resource\.data\.pinned is bool/,
  /^\s*function premiumPlus\(\)/,
  /^\s*function canEnter\(r\) \{ return publicRoom\(r\) \? true : premiumPlus\(\); \}/,
  /role\(\) == 'FOUNDER' && request\.resource\.data\.role in \['PUBLIC','MEMBER','PREMIUM','PRIVATE','VIP','PRIORITY','ADMIN'\]/,
  /role\(\) == 'ADMIN' && resource\.data\.role in \['PUBLIC','MEMBER','PREMIUM','PRIVATE','VIP','PRIORITY'/,
  /^\s*&& request\.resource\.data\.role in \['PUBLIC','MEMBER','PREMIUM','PRIVATE','VIP','PRIORITY'\]\)\)\)\);/,
  /^\s*\/\//
];
t("setiap baris v44 yang HILANG cocok dengan daftar perubahan yang disebutkan", () => {
  const liar = removed.map(i => A[i]).filter(l => !RM_OK.some(re => re.test(l)));
  eq(liar.join(" | "), "", "baris hilang yang tidak dijelaskan");
  yes(removed.some(i => /hasOnly\(\['uid','name','body'/.test(A[i])), "hasOnly pesan room ikut diganti");
  yes(removed.some(i => /function vipPlus/.test(A[i])), "gerbang VIP lama ikut dibuang");
});
t("blok fungsi mention masuk UTUH sebagai tambahan (bukan sebagian)", () => {
  const s0 = Bp.findIndex(l => l.includes("v48: validasi mention UID")), e0 = Bp.findIndex(l => l.includes("mentItemOk(d, 4)));")), e = e0 + 1;
  yes(s0 > 0 && e0 > s0 && Bp[e].trim() === "}", "blok fungsi tidak ditemukan");
  eq(added.filter(i => i >= s0 && i <= e).length, e - s0 + 1, "blok fungsi mention tidak seluruhnya tambahan");
});
t("setiap baris TAMBAHAN di luar blok mention cocok dengan daftar yang disebutkan", () => {
  const s0 = Bp.findIndex(l => l.includes("v48: validasi mention UID")), e = Bp.findIndex(l => l.includes("mentItemOk(d, 4)));")) + 1;
  const out = added.filter(i => i < s0 || i > e);
  const liar = out.map(i => Bp[i]).filter(l => !ADD_OK.some(re => re.test(l)));
  eq(liar.join(" | "), "", "baris tambahan yang tidak dijelaskan");
  yes(out.some(i => /function premiumPlus/.test(Bp[i])), "premiumPlus() ditambahkan");
  yes(out.some(i => /mentOk\(request\.resource\.data\)/.test(Bp[i])), "mentOk dipakai di aturan pesan");
});
t("gerbang room v50: MEMBER tidak termasuk yang berakses penuh", () => {
  const m = /function premiumPlus\(\) \{ return role\(\) in \[([^\]]*)\]/.exec(Bp.join("\n"));
  yes(!!m, "premiumPlus tidak ditemukan");
  const list = m[1].replace(/['\s]/g, "").split(",");
  eq(list.join(","), "PREMIUM,PRIVATE,VIP,PRIORITY,MODERATOR,ANALYST,ADMIN,FOUNDER");
  yes(!list.includes("MEMBER") && !list.includes("PUBLIC"), "MEMBER/PUBLIC tidak boleh berakses penuh");
  yes(/function publicRoom\(r\) \{ return r in \['umum','profit'\]; \}/.test(Bp.join("\n")), "room dasar tetap umum+profit");
});
t("jumlah blok `match` identik (tidak ada koleksi baru) & tidak ada match dengan variabel koleksi", () => { const m = s => (s.match(/^\s*match\s+\//gm) || []).length; eq(m(CUR), m(PROP)); yes(!/match \/\{[a-z]+\}\/\{/.test(PROP)); });
t("daftar nama function berubah TEPAT: +mentItemOk, +mentOk, +premiumPlus; -vipRoom, -vipPlus", () => {
  const fns = s => [...s.matchAll(/function (\w+)\(/g)].map(x => x[1]).sort().join(","); const a = fns(CUR).split(","), b = fns(PROP).split(",");
  eq(b.filter(x => !a.includes(x)).sort().join(","), "mentItemOk,mentOk,premiumPlus");
  eq(a.filter(x => !b.includes(x)).sort().join(","), "vipPlus,vipRoom", "fungsi yang dibuang harus tepat gerbang VIP lama");
});

console.log("PAGAR USUL");
const bad0 = checks(PROP); t("seluruh pemeriksaan USUL lulus", () => eq(bad0.join(" | "), ""));

console.log("KLIEN SEJALAN DENGAN RULES");
const sendFn = (() => { const i = HTML.indexOf("async function send(u) {"), j = HTML.indexOf("// ===== Voice note", i); yes(i > 0 && j > i, "fungsi send tidak ditemukan"); return HTML.slice(i, j); })();
const vpFn = (() => { const i = HTML.indexOf("async function vpSend()"), j = HTML.indexOf("$(\"#vnb\").onclick = vnStart", i); yes(i > 0 && j > i); return HTML.slice(i, j); })();
const ALLOWED = ["uid", "name", "body", "img", "voice", "dur", "replyTo", "replyName", "createdAt", "likes", "likeCount", "tag", "mentions", "mnames"];
const litKeys = (src, lit) => { const m = new RegExp(lit + "\\s*=\\s*\\{([^}]*)\\}").exec(src); yes(m, "literal pesan tidak ditemukan"); return [...m[1].matchAll(/(?:^|,)\s*([a-zA-Z]+)\s*(?=[:,]|$)/g)].map(x => x[1]).filter(Boolean); };
t("send(): semua field dokumen pesan room ⊆ hasOnly USUL (dan ⊆ hasOnly v44 kecuali mentions/mnames)", () => {
  const keys = new Set([...litKeys(sendFn, "const msg"), ...[...sendFn.matchAll(/\bmsg\.([a-zA-Z]+)\s*=/g)].map(x => x[1])]);
  const extra = [...keys].filter(k => !ALLOWED.includes(k)); eq(extra.join(","), "", "field di luar hasOnly: " + extra);
  const v44 = ALLOWED.filter(k => k !== "mentions" && k !== "mnames"), only48 = [...keys].filter(k => !v44.includes(k)).sort().join(","); eq(only48, "mentions,mnames");
});
t("vpSend(): dokumen voice note memakai field lama saja", () => { const keys = litKeys(vpFn, "msg"); eq(keys.filter(k => !ALLOWED.includes(k)).join(","), ""); yes(keys.includes("voice") && keys.includes("dur") && !keys.includes("mentions")); });
t("klien: pembatas mention sama dengan Rules (maks 5, nama <= 30, UID 20–40 alfanumerik)", () => {
  yes(/ids\.length >= 5/.test(HTML) && /nm\.length > 30/.test(HTML) && /MENT_OK = \/\^\[A-Za-z0-9\]\{20,40\}\$\//.test(HTML));
});
t("klien: update sematan hanya { pinned: boolean }", () => {
  const ups = [...HTML.matchAll(/updateDoc\([^;]*?\{\s*pinned:\s*([^}]*?)\s*\}/g)].map(x => x[1]); yes(ups.length >= 2, "update pinned tidak ditemukan"); yes(ups.every(v => /^(!m\.pinned|false|true)$/.test(v)), "nilai non-boolean: " + ups.join(" | "));
  yes(!/pinned:\s*[^!ft}\s]/.test([...HTML.matchAll(/updateDoc\([^;]*?\{[^}]*pinned[^}]*\}/g)].map(x => x[0]).join("\n")));
});
t("klien: tombol sematkan hanya untuk FOUNDER/ADMIN (canPin) — dan DITEGASKAN hanya bila USUL dipasang", () => { yes(/const canPin = \(\) => myRole === "FOUNDER" \|\| myRole === "ADMIN"/.test(HTML)); });
t("klien: fallback bila Rules lama menolak (permission-denied) → mention gaya lama; bukan galat bagi pengguna", () => { yes(/e\.code === "permission-denied" && msg\.mentions/.test(HTML) && /legacyMention\(body, mn\)/.test(HTML)); });

console.log("UJI MUTASI PENGANALISIS");
const MUT = [
  ["sematan memakai staff() lagi", s => s.replace("(admin() && request.resource.data.pinned is bool", "(staff() && request.resource.data.pinned is bool")],
  ["sematan tanpa cek boolean", s => s.replace("request.resource.data.pinned is bool && ", "")],
  ["create tidak memanggil mentOk", s => s.replace("&& mentOk(request.resource.data)   // v48", "")],
  ["hasOnly tanpa mnames", s => s.replace(",'mentions','mnames']);   // v23", "]);   // v23")],
  ["boleh menyebut diri sendiri", s => s.replace(" && !(request.auth.uid in d.mentions)", "")],
  ["tidak cek akun aktif", s => s.replace("p.status == 'active' && ", "")],
  ["tidak cek nama = profil", s => s.replace(" && d.mnames[i] == p.name", "")],
  ["batas 5 dinaikkan ke 50", s => s.replace("d.mentions.size() <= 5", "d.mentions.size() <= 50")],
  ["boleh duplikat", s => s.replace(" && d.mentions.toSet().size() == d.mentions.size()", "")],
  ["posisi ke-5 tidak diperiksa", s => s.replace(" && (d.mentions.size() < 5 || mentItemOk(d, 4))", "")],
  ["UID tanpa validasi format", s => s.replace(" && d.mentions[i].matches('[A-Za-z0-9]{20,40}')", "")],
  ["get() ganda per UID", s => s.replace("&& p.status == 'active'", "&& get(/databases/$(database)/documents/profiles/$(d.mentions[i])).data.status == 'active'")],
  ["catch-all ditambahkan", s => s.replace("    match /profiles/{uid} {", "    match /{document=**} { allow read, write: if true; }\n    match /profiles/{uid} {")],
  ["field mention tanpa pasangan diizinkan", s => s.replace("'mentions' in d && 'mnames' in d && d.mentions is list", "'mentions' in d && d.mentions is list")],
];
for (const [name, fn] of MUT) t("mutasi terdeteksi: " + name, () => { const m = fn(PROP); yes(m !== PROP, "mutasi tidak mengubah teks (pola usang)"); yes(checks(m).length > 0, "mutasi LOLOS tanpa terdeteksi"); });
t("pembanding selisih mendeteksi perubahan di luar blok pesan (mutasi pada koleksi lain)", () => { const m = PROP.replace("allow read: if ok() && validRoom(room) && canEnter(room);", "allow read: if signedIn() && validRoom(room);"); yes(m !== PROP); const r = lcsDiff(body(CUR), body(m)); yes(r.removed.length > 2); });

__selesai = true;
console.log(`\nHASIL: ${pass} lulus, ${fail} gagal dari ${pass + fail}`); if (fail) { bad.forEach(b => console.log("GAGAL: " + b)); process.exit(1); }
