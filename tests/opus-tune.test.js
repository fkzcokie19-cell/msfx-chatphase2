// Uji penghematan bandwidth Opus untuk voice room (tuneOpus di index.html).
// SDP sungguhan diproses, bukan dicocokkan teksnya — supaya salah-ubah pada
// baris lain langsung ketahuan.
const fs = require("fs");
const src = fs.readFileSync("index.html", "utf8");
const body = src.slice(src.indexOf("function tuneOpus(sdp)"));
const fn = body.slice(0, body.indexOf("\n}\n") + 2);
const tuneOpus = new Function("return (" + fn + ")")();
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log("PASS " + m); } else { fail++; console.log("FAIL " + m); } };

const base = ["v=0", "o=- 1 2 IN IP4 127.0.0.1", "s=-", "t=0 0",
  "m=audio 9 UDP/TLS/RTP/SAVPF 111 103", "a=rtpmap:111 opus/48000/2",
  "a=fmtp:111 minptime=10;useinbandfec=1", "a=rtpmap:103 ISAC/16000",
  "m=video 9 UDP/TLS/RTP/SAVPF 96", "a=rtpmap:96 VP8/90000"].join("\r\n");

let out = tuneOpus(base);
ok(/usedtx=1/.test(out), "DTX dinyalakan (berhenti kirim saat diam)");
ok(/maxaveragebitrate=24000/.test(out), "bitrate dibatasi 24 kbps");
ok(/stereo=0/.test(out), "mono, bukan stereo");
ok(/minptime=10/.test(out), "parameter lain yang sudah ada DIPERTAHANKAN");
ok((out.match(/useinbandfec=1/g) || []).length === 1, "tidak ada parameter ganda");
ok(/a=rtpmap:103 ISAC\/16000/.test(out) && /m=video/.test(out), "baris lain tidak ikut berubah");
ok(out.split("\r\n").length === base.split("\r\n").length, "jumlah baris tetap sama");

// tanpa fmtp sebelumnya
const noF = base.replace("a=fmtp:111 minptime=10;useinbandfec=1\r\n", "");
out = tuneOpus(noF);
ok(/a=fmtp:111 /.test(out) && /usedtx=1/.test(out), "fmtp dibuat bila belum ada");
ok(out.split("\r\n").length === noF.split("\r\n").length + 1, "tepat satu baris ditambahkan");

// nilai lama harus ditimpa, bukan ditumpuk
const old = base.replace("a=fmtp:111 minptime=10;useinbandfec=1", "a=fmtp:111 usedtx=0;stereo=1;maxaveragebitrate=510000");
out = tuneOpus(old);
ok(!/usedtx=0/.test(out) && !/stereo=1/.test(out) && !/maxaveragebitrate=510000/.test(out), "nilai lama benar-benar diganti");
ok((out.match(/stereo=/g) || []).length === 1, "stereo hanya muncul sekali");

// kasus yang harus dibiarkan apa adanya
ok(tuneOpus("") === "", "SDP kosong dikembalikan apa adanya");
ok(tuneOpus(null) === null, "null tidak membuat crash");
const noOpus = "v=0\r\nm=audio 9 RTP/SAVPF 8\r\na=rtpmap:8 PCMA/8000";
ok(tuneOpus(noOpus) === noOpus, "SDP tanpa opus tidak disentuh");

console.log("\n" + pass + " lulus, " + fail + " gagal");
process.exit(fail ? 1 : 0);
