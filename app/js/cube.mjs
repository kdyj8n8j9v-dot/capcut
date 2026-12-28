// LUT .cube (3D) — шаг 13 цвета, после кривых: c + (LUT(c) − c)·сила. Одни правила с grade.py (load_cube, lut_apply):
// значения — в 0…1 по DOMAIN_MIN/MAX, округлены до 1/65535 (так их получает шейдер превью, двумя байтами), между узлами — трилинейно.
export function parseCube(text) {
  let n = 0, lo = [0, 0, 0], hi = [1, 1, 1]; const v = [];
  for (const raw of String(text).split(/\r?\n/)) {
    const s = raw.trim(); if (!s || s[0] === "#") continue;
    const w = s.split(/\s+/);
    if (w[0] === "LUT_3D_SIZE") n = +w[1];
    else if (w[0] === "DOMAIN_MIN") lo = w.slice(1, 4).map(Number);
    else if (w[0] === "DOMAIN_MAX") hi = w.slice(1, 4).map(Number);
    else if (/^[-+.\d]/.test(w[0]) && w.length >= 3) v.push(+w[0], +w[1], +w[2]);
  }
  if (!(n >= 2 && n <= 129) || v.length < n * n * n * 3) throw new Error("Это не 3D LUT .cube (нужен LUT_3D_SIZE и таблица)");
  const d = new Float32Array(n * n * n * 3);
  for (let i = 0; i < d.length; i++) d[i] = Math.round(Math.min(1, Math.max(0, v[i])) * 65535) / 65535;   // красный — быстрее всех
  return { n, d, lo, hi };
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
