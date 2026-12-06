// Letakkan di folder yang SAMA dengan file HTML aplikasi (satu origin). v19 · v48: notifikasi mention membawa mid (tautan ke pesan)
importScripts("https://www.gstatic.com/firebasejs/10.12.0/firebase-app-compat.js", "https://www.gstatic.com/firebasejs/10.12.0/firebase-messaging-compat.js");
self.addEventListener("install", () => self.skipWaiting());                 // v19: versi baru langsung aktif (tanpa menunggu semua tab ditutup)
self.addEventListener("activate", e => e.waitUntil(self.clients.claim()));
firebase.initializeApp({
  apiKey: "AIzaSyA8FyxQToOsh5qcP2XI2Xj6gtCR-vWW-a4",
  authDomain: "msfx-community.firebaseapp.com",
  projectId: "msfx-community",
  storageBucket: "msfx-community.firebasestorage.app",
  messagingSenderId: "223450751846",
  appId: "1:223450751846:web:a2f2987ea34413071bdea7"
});
const messaging = firebase.messaging();
messaging.onBackgroundMessage(p => { const d = p.data || {}, call = d.kind === "call", dm = !!d.cid && !call;
  // renotify: pesan kedua di percakapan yang sama tetap berbunyi/bergetar (tanpa ini Android mengganti notifikasi secara diam-diam)
  return self.registration.showNotification(d.title || "MSFX ALERT", { body: d.body || "", icon: "icon-192.png", tag: d.tag, renotify: !!d.tag, vibrate: call ? [500, 240, 500, 240, 500, 240, 500] : dm ? [120, 60, 120] : [200, 100, 200], timestamp: Date.now(), data: { setup: d.setupId, room: d.room, cid: d.cid, mid: d.mid, kind: d.kind },
    requireInteraction: d.prio === "URGENT" || call,
    actions: call ? [{ action: "accept", title: "Terima" }, { action: "reject", title: "Tolak" }] : undefined }); });
self.addEventListener("notificationclick", e => { e.notification.close(); const nd = e.notification.data || {}, id = nd.setup, room = nd.room, cid = nd.cid, mid = /^[A-Za-z0-9]{10,40}$/.test(nd.mid || "") ? nd.mid : "", isCall = nd.kind === "call", act = e.action || "",
  msg = isCall ? { call: cid, act } : cid ? { dm: cid } : room ? (mid ? { room, mid } : { room }) : { setup: id };
  e.waitUntil(clients.matchAll({ type: "window", includeUncontrolled: true }).then(l => { const c = l.find(w => w.visibilityState === "visible") || l[0];
    if (c) { c.postMessage(msg); return c.focus ? c.focus() : undefined; }
    return clients.openWindow(self.registration.scope + (isCall ? "?call=" + cid + (act ? "&act=" + act : "") : cid ? "?dm=" + cid : room ? "?room=" + room + (mid ? "&mid=" + mid : "") : "?setup=" + id)); })); });
