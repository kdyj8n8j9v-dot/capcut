// Самопроверка LUT на этом устройстве («Настройки → Диагностика LUT»): маленькое превью тем же шейдером, тестовые LUT 17³ и 65³ —
// кадр с LUT сверяется с расчётом (cube.mjs cubeAt). Показывает точность шейдера, пределы видеокарты, ошибку сборки шейдера.
import { createRenderer } from "./gl.js";
import { parseCube, cubeAt, cubes } from "./cube.mjs";
const warm = (n) => { let t = "LUT_3D_SIZE " + n + "\n"; for (let b = 0; b < n; b++) for (let g = 0; g < n; g++) for (let r = 0; r < n; r++)
  t += [Math.min(1, r / (n - 1) * 1.1 + 0.03), g / (n - 1), b / (n - 1) * 0.85].map((v) => v.toFixed(5)).join(" ") + "\n"; return t; };
export async function lutSelfTest() {
  const S = 32, src = document.createElement("canvas"); src.width = src.height = S;
  const c = src.getContext("2d"); for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { c.fillStyle = `rgb(${x * 8},${y * 8},${(x + y) * 4})`; c.fillRect(x, y, 1, 1); }
  const cv = document.createElement("canvas"); cv.width = cv.height = S;
  const res = { ok: false, tests: [] };
  let R; try { R = createRenderer(cv); } catch (e) { res.err = "шейдер превью не собрался: " + e.message; return res; }
  if (!R) { res.err = "WebGL недоступен"; return res; }
  Object.assign(res, R.info());
  const read = () => { const d = document.createElement("canvas"); d.width = d.height = S; const x = d.getContext("2d"); x.drawImage(cv, 0, 0); return x.getImageData(0, 0, S, S).data; };
  for (const n of [17, 65]) {
    const key = "__selftest" + n, L = parseCube(warm(n)); cubes.set(key, L);
    try {
      R.draw(src, S, S, { w: S, h: S }, {}, {}, null); const A = read();
      R.draw(src, S, S, { w: S, h: S }, {}, { luts: [{ path: key, k: 1 }] }, null); const B = read();
      let err = 0, moved = 0;
      for (let i = 0; i < S * S; i += 37) { const o = i * 4, e = cubeAt(L, [A[o] / 255, A[o + 1] / 255, A[o + 2] / 255]);
        for (let k = 0; k < 3; k++) { err = Math.max(err, Math.abs(e[k] * 255 - B[o + k])); moved = Math.max(moved, Math.abs(A[o + k] - B[o + k])); } }
      const fail = R.lutFail.get(key);
      res.tests.push({ n, err: Math.round(err * 10) / 10, moved, fail, ok: !fail && moved > 3 && err <= 4 });
    } catch (e) { res.tests.push({ n, ok: false, fail: e.message }); }
    cubes.delete(key);
  }
  res.ok = res.tests.every((t) => t.ok);
  cv.getContext("webgl")?.getExtension("WEBGL_lose_context")?.loseContext();   // освободить видеокарту
  return res;
}
