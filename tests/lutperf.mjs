// Замер: «Сила» LUT при 3 LUT 65³ и пределе текстуры 4096 (как iPad): время на шаг ползунка. node tests/lutperf.mjs
import { browser, openApp } from "./sceneapp.mjs";
export const IPAD_GL = () => { for (const C of [WebGLRenderingContext, window.WebGL2RenderingContext].filter(Boolean)) { const g = C.prototype.getParameter;
  C.prototype.getParameter = function (p) { return p === 0x0D33 ? Math.min(4096, g.call(this, p)) : g.call(this, p); }; } };   // MAX_TEXTURE_SIZE, как у iPad
// iPhone: предел 4096, во фрагментном шейдере нет highp (приложение берёт mediump)
export const IPHONE_GL = () => { window.__forceMediump = true; for (const C of [WebGLRenderingContext, window.WebGL2RenderingContext].filter(Boolean)) { const g = C.prototype.getParameter, f = C.prototype.getShaderPrecisionFormat;
  C.prototype.getParameter = function (p) { return p === 0x0D33 ? Math.min(4096, g.call(this, p)) : g.call(this, p); };
  C.prototype.getShaderPrecisionFormat = function (sh, t) { const r = f.call(this, sh, t); return sh === this.FRAGMENT_SHADER && t === this.HIGH_FLOAT ? { rangeMin: 0, rangeMax: 0, precision: 0 } : r; }; } };
export const cube65 = (seed) => { let t = "LUT_3D_SIZE 65\n"; const n = 65;
  for (let b = 0; b < n; b++) for (let g = 0; g < n; g++) for (let r = 0; r < n; r++) t += `${(r / 64 * (0.9 + seed * 0.05)).toFixed(5)} ${(g / 64).toFixed(5)} ${Math.min(1, b / 64 * (1.1 - seed * 0.05)).toFixed(5)}\n`; return t; };
if (import.meta.url === "file://" + process.argv[1]) {
  const br = await browser();
  const { ctx, page, ed } = await openApp(br, { width: 1180, height: 820 }, 1, { init: IPAD_GL });
  const paths = await page.evaluate(async (src) => { const out = []; for (let i = 0; i < 3; i++) { const p = `Для монтажа ПАК/LUT/Большой${i}.cube`; window.__fakeFiles[p] = new Blob([eval(src)(i)]); out.push(p); } return out; }, cube65.toString());
  await ed((paths) => { window.__ed.P.grade.luts = paths.map((path, i) => ({ path, name: "Б" + i, k: 1 })); }, paths);
  await page.locator("nav.tools:not([hidden]) [data-tool=color]").click();
  await page.click(".panel .seg.scroll >> text=LUT");
  await page.waitForFunction(() => document.querySelectorAll('.panel [data-lut-st="ok"]').length === 3, null, { timeout: 60000 });
  const r = await page.evaluate(async () => {
    const inp = document.querySelector('.panel .lut-card input[type=range]'), ts = [], js = [];
    for (let i = 0; i < 40; i++) { const t0 = performance.now(); inp.value = String(1 - (i % 20) / 20); inp.dispatchEvent(new Event("input", { bubbles: true })); const t1 = performance.now();
      await new Promise((r) => requestAnimationFrame(() => { const t2 = performance.now(); r(); js.push(t1 - t0 + (performance.now() - t2)); })); ts.push(performance.now() - t0); }
    // кадр рисует draw() в rAF — его время тоже в js (через __ed нельзя, меряем общий шаг и работу JS)
    ts.sort((a, b) => a - b); js.sort((a, b) => a - b); return { med: ts[20], p90: ts[36], js: js[20] };
  });
  console.log(`  «Сила», 3 LUT 65³, предел 4096: шаг ползунка — медиана ${r.med.toFixed(1)} мс, 90 % — ${r.p90.toFixed(1)} мс (Chromium рисует видеокартой-программой; на iPad — видеокарта)`);
  await br.close();
}
