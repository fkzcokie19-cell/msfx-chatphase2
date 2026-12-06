// Entri runtime modern untuk function "terminal-session".
//
// Logika function TIDAK ada di sini — ia ada di _impl/terminal-session.js, persis seperti
// sebelumnya. Berkas ini hanya menjembatani Request/Response runtime baru
// ke handler gaya Lambda, supaya batas 4 KB environment variable AWS tidak
// lagi berlaku. Lihat _lib/modern.mjs untuk alasan lengkapnya.
import impl from './_impl/terminal-session.js';
import { toModern } from './_lib/modern.mjs';

export default toModern(impl.handler);
