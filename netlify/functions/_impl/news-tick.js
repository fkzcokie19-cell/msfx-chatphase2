// Scheduler (netlify.toml: [functions."news-tick"] schedule): menyiapkan snapshot pra-rilis & finalisasi pasca-rilis tanpa menunggu member membuka dashboard.
const db = require("../../lib/fsrest"), { makeApi } = require("../../lib/news-core");
exports.handler = async () => {
  try { const r = await makeApi({ db }).tick(); console.log("news-tick", JSON.stringify(r)); return { statusCode: 200, body: JSON.stringify(r) }; }
  catch (e) { console.error("news-tick", e && e.message); return { statusCode: 500, body: "error" }; }
};
