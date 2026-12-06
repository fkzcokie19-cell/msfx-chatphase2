// Entri runtime modern untuk function "spotify".
//
// Logika function TIDAK ada di sini — ia ada di _impl/spotify.js, pola yang sama
// dengan market/store/game. Berkas ini hanya menjembatani Request/Response
// runtime baru ke handler gaya Lambda. Lihat _lib/modern.mjs untuk alasannya.
import impl from './_impl/spotify.js';
import { toModern } from './_lib/modern.mjs';

export default toModern(impl.handler);
