// Замеры скорости (docs/SPEED-PLAN.md): расшифровка MEGA (megajs и WebCrypto), разбор LUT .cube. Сервер: python3 tests/serve.py 8765
// node tests/speedbench.mjs [МБ=32]
import { createRequire } from "module";
const { chromium } = createRequire(import.meta.url)("playwright");
const MB = +(process.argv[2] || 32);
const browser = await chromium.launch();
const page = await browser.newPage();
page.on("pageerror", (e) => console.log("ошибка:", e.message));
await page.goto("http://127.0.0.1:8765/tests/");
const r = await page.evaluate(async (MB) => {
  const out = {};
  const mega = await import("/app/vendor/mega.mjs");
  const size = MB << 20, data = new Uint8Array(size); for (let i = 0; i < size; i += 65536) crypto.getRandomValues(data.subarray(i, i + 65536));
  const key = crypto.getRandomValues(new Uint8Array(32));
  // megajs: как cloud.download до правки (поток, AES на JS)
  let t = performance.now();
  await new Promise((res, rej) => { const s = mega.decrypt(key, { disableVerification: true }); s.on("data", () => {}); s.on("end", res); s.on("error", rej);
    for (let i = 0; i < size; i += 1 << 20) s.write(data.subarray(i, i + (1 << 20))); s.end(); });
  out.megajs = size / 1048576 / ((performance.now() - t) / 1000);
  try { const { megaDownloadBytes } = await import("/app/js/megadown.mjs");
    t = performance.now(); await megaDownloadBytes(key, data, { verify: false }); out.webcrypto = size / 1048576 / ((performance.now() - t) / 1000); } catch (e) { out.webcrypto = null; }
  // разбор LUT
  const { parseCube } = await import("/app/js/cube.mjs");
  for (const n of [33, 65]) {
    let s = "TITLE \"x\"\nLUT_3D_SIZE " + n + "\n"; const L = [];
    for (let b = 0; b < n; b++) for (let g = 0; g < n; g++) for (let r = 0; r < n; r++) L.push(`${(r / (n - 1)).toFixed(6)} ${(g / (n - 1)).toFixed(6)} ${(b / (n - 1)).toFixed(6)}`);
    s += L.join("\n"); out["cube" + n + "MB"] = s.length / 1048576;
    t = performance.now(); parseCube(s); out["cube" + n] = performance.now() - t;
  }
  return out;
}, MB);
console.log(`расшифровка ${MB} МБ: megajs ${r.megajs.toFixed(1)} МБ/с` + (r.webcrypto ? `, WebCrypto ${r.webcrypto.toFixed(0)} МБ/с` : ""));
console.log(`разбор LUT: 33³ (${r.cube33MB.toFixed(1)} МБ) ${r.cube33.toFixed(0)} мс, 65³ (${r.cube65MB.toFixed(1)} МБ) ${r.cube65.toFixed(0)} мс`);
await browser.close();
