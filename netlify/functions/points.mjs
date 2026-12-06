// Entri runtime modern untuk function "points".
//
// Logika function TIDAK ada di sini — ia ada di _impl/points.js, persis seperti
// sebelumnya. Berkas ini hanya menjembatani Request/Response runtime baru
// ke handler gaya Lambda, supaya batas 4 KB environment variable AWS tidak
// lagi berlaku. Lihat _lib/modern.mjs untuk alasan lengkapnya.
import impl from './_impl/points.js';
import { toModern } from './_lib/modern.mjs';

export default toModern(impl.handler);
