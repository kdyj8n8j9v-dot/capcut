// LUT .cube (3D) — шаг 13 цвета, после кривых: c + (LUT(c) − c)·сила. Одни правила с grade.py (load_cube, lut_apply):
// значения — в 0…1 по DOMAIN_MIN/MAX, округлены до 1/65535 (так их получает шейдер превью, двумя байтами), между узлами — трилинейно.
export function parseCube(text) {
  // проход по символам без split и регулярок на строку: 65³ (7 МБ) — в несколько раз быстрее; числа — Number(), как раньше
  const s = String(text), N = s.length; let n = 0, lo = [0, 0, 0], hi = [1, 1, 1], d = null, k = 0;
  const ws = (c) => c === 32 || c === 9 || c === 13;
  for (let i = 0; i < N; ) {
    let e = s.indexOf("\n", i); if (e < 0) e = N;
    let p = i; while (p < e && ws(s.charCodeAt(p))) p++;
    const c = p < e ? s.charCodeAt(p) : 0;
    if ((c >= 48 && c <= 57) || c === 45 || c === 43 || c === 46) {   // строка таблицы: первые три числа
      const v = [0, 0, 0]; let m = 0;
      while (m < 3 && p < e) { let q = p; while (q < e && !ws(s.charCodeAt(q))) q++; v[m++] = +s.slice(p, q); p = q; while (p < e && ws(s.charCodeAt(p))) p++; }
      if (m === 3) {
        if (!d) { if (!(n >= 2 && n <= 129)) throw new Error("Это не 3D LUT .cube (нужен LUT_3D_SIZE и таблица)"); d = new Float32Array(n * n * n * 3); }
        if (k < d.length) for (let j = 0; j < 3; j++) d[k++] = Math.round(Math.min(1, Math.max(0, v[j])) * 65535) / 65535;   // красный — быстрее всех
      }
    } else if (c && c !== 35) {   // ключевые слова
      const w = s.slice(p, e).trim().split(/\s+/);
      if (w[0] === "LUT_3D_SIZE") n = +w[1];
      else if (w[0] === "DOMAIN_MIN") lo = w.slice(1, 4).map(Number);
      else if (w[0] === "DOMAIN_MAX") hi = w.slice(1, 4).map(Number);
    }
    i = e + 1;
  }
  if (!d || k < d.length) throw new Error("Это не 3D LUT .cube (нужен LUT_3D_SIZE и таблица)");
  return { n, d, lo, hi };
}
// таблица для текстуры превью (gl.js): (n·n) × 2n RGBA — x = r + b·n, y = g (верхний байт) и g + n (нижний)
export function lutBytes(L) {
  const n = L.n, W = n * n, d = new Uint8Array(W * 2 * n * 4), low = W * n * 4;
  for (let b = 0, i = 0; b < n; b++) for (let g = 0; g < n; g++) { const row = (g * W + b * n) * 4;
    for (let r = 0; r < n; r++, i += 3) { const o = row + r * 4;
      for (let k = 0; k < 3; k++) { const v = Math.round(L.d[i + k] * 65535); d[o + k] = v >> 8; d[low + o + k] = v & 255; }
      d[o + 3] = d[low + o + 3] = 255; } }
  return d;
}
export function cubeAt(L, c) {
  const { n, d, lo, hi } = L, f = c.map((x, k) => Math.min(1, Math.max(0, (x - lo[k]) / (hi[k] - lo[k]))) * (n - 1));
  const i = f.map((x) => Math.min(n - 2, Math.floor(x))), u = f.map((x, k) => x - i[k]);
  const at = (r, g, b, k) => d[((b * n + g) * n + r) * 3 + k];
  return [0, 1, 2].map((k) => {
    const l = (r, g, b) => at(i[0] + r, i[1] + g, i[2] + b, k), m = (a, b, t) => a + (b - a) * t;
    return m(m(m(l(0, 0, 0), l(1, 0, 0), u[0]), m(l(0, 1, 0), l(1, 1, 0), u[0]), u[1]), m(m(l(0, 0, 1), l(1, 0, 1), u[0]), m(l(0, 1, 1), l(1, 1, 1), u[0]), u[1]), u[2]);
  });
}
export const cubes = new Map();   // путь LUT в MEGA → разобранный (его рисует превью, gl.js)
// стопка LUT (как ноды Resolve): grade.luts [{path, name, k, off, pre}], до 3; старое grade.lut — стопка из одного.
// `pre` — до основной коррекции, иначе после кривых; внутри группы — по порядку; выход одной — вход следующей.
export const LUT_MAX = 3;
export const lutsOf = (g) => (g && Array.isArray(g.luts) ? g.luts : g && g.lut && g.lut.path ? [g.lut] : []);
export const lutsOn = (g) => lutsOf(g).filter((l) => l && l.path && !l.off && (l.k ?? 1) > 0).slice(0, LUT_MAX);
// стопка своей группы (pre — до коррекции) на один цвет — как grade.py luts_apply (сверка в cubetest); у превью то же в шейдере
export function lutsApply(c, g, pre, get = (p) => cubes.get(p)) {
  for (const l of lutsOn(g)) { const L = !!l.pre === pre && get(l.path); if (!L) continue;
    c = c.map((x) => Math.min(1, Math.max(0, x))); const o = cubeAt(L, c), k = l.k ?? 1; c = c.map((x, i) => x + (o[i] - x) * k); }
  return c;
}
