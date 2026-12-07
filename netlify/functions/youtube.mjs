// Entri runtime modern untuk function "youtube".
//
// Logika function TIDAK ada di sini — ia ada di _impl/youtube.js, pola yang sama
// dengan market/store/game. Berkas ini hanya menjembatani Request/Response
// runtime baru ke handler gaya Lambda. Lihat _lib/modern.mjs untuk alasannya.
import impl from './_impl/youtube.js';
import { toModern } from './_lib/modern.mjs';

export default toModern(impl.handler);
