// LUT .cube (3D) — шаг 13 цвета, после кривых: c + (LUT(c) − c)·сила. Одни правила с grade.py (load_cube, lut_apply):
// значения — в 0…1 по DOMAIN_MIN/MAX, округлены до 1/65535 (так их получает шейдер превью, двумя байтами), между узлами — трилинейно.
export const CUBE_V = 2;   // версия разбора: 2 — BOM, LUT_1D (шейпер) + 3D, LUT_3D_INPUT_RANGE (старый разбор на устройстве — заново)
const NOT3D = "Это не 3D LUT .cube (нужен LUT_3D_SIZE и таблица)";
export function parseCube(text) {
  // проход по символам без split и регулярок на строку: 65³ (7 МБ) — в несколько раз быстрее; числа — Number(), как раньше
  let s = String(text); if (s.charCodeAt(0) === 0xfeff) s = s.slice(1);   // BOM в начале (Windows) — не часть первого слова
  const N = s.length; let n = 0, n1 = 0, lo = [0, 0, 0], hi = [1, 1, 1], lo1 = [0, 0, 0], hi1 = [1, 1, 1], d = null, k = 0, sh = null, k1 = 0;
  const ws = (c) => c === 32 || c === 9 || c === 13;
  for (let i = 0; i < N; ) {
    let e = s.indexOf("\n", i); if (e < 0) e = N;
    let p = i; while (p < e && ws(s.charCodeAt(p))) p++;
    const c = p < e ? s.charCodeAt(p) : 0;
    if ((c >= 48 && c <= 57) || c === 45 || c === 43 || c === 46) {   // строка таблицы: первые три числа
      const v = [0, 0, 0]; let m = 0;
      while (m < 3 && p < e) { let q = p; while (q < e && !ws(s.charCodeAt(q))) q++; v[m++] = +s.slice(p, q); p = q; while (p < e && ws(s.charCodeAt(p))) p++; }
      if (m === 3) {
        if (n1 && n && k1 < n1 * 3) { sh ||= new Float64Array(n1 * 3); for (let j = 0; j < 3; j++) sh[k1++] = v[j]; }   // сперва 1D-шейпер (как пишет Resolve)
        else {
          if (!d) { if (!(n >= 2 && n <= 129)) throw new Error(n1 ? "Это 1D LUT — нужен 3D LUT .cube (LUT_3D_SIZE)" : NOT3D); d = new Float32Array(n * n * n * 3); }
          if (k < d.length) for (let j = 0; j < 3; j++) d[k++] = Math.round(Math.min(1, Math.max(0, v[j])) * 65535) / 65535;   // красный — быстрее всех
        }
      }
    } else if (c && c !== 35) {   // ключевые слова
      const w = s.slice(p, e).trim().split(/\s+/);
      if (w[0] === "LUT_3D_SIZE") n = +w[1];
      else if (w[0] === "LUT_1D_SIZE") n1 = +w[1];
      else if (w[0] === "DOMAIN_MIN") lo = w.slice(1, 4).map(Number);
      else if (w[0] === "DOMAIN_MAX") hi = w.slice(1, 4).map(Number);
      else if (w[0] === "LUT_3D_INPUT_RANGE") { lo = [+w[1], +w[1], +w[1]]; hi = [+w[2], +w[2], +w[2]]; }
      else if (w[0] === "LUT_1D_INPUT_RANGE") { lo1 = [+w[1], +w[1], +w[1]]; hi1 = [+w[2], +w[2], +w[2]]; }
    }
    i = e + 1;
  }
  if (!d && n1 && !n) throw new Error("Это 1D LUT — нужен 3D LUT .cube (LUT_3D_SIZE)");
  if (!d || k < d.length) throw new Error(NOT3D);
  if (![...lo, ...hi].every(Number.isFinite) || hi.some((x, j) => !(x > lo[j]))) throw new Error("В LUT неверный DOMAIN / INPUT_RANGE");
  if (sh && k1 === n1 * 3) return bakeShaper({ n, d, lo, hi }, sh, n1, lo1, hi1);
  return { n, d, lo, hi, pv: CUBE_V };
}
// шейпер (1D перед 3D, как пишет Resolve): запекаем в 3D той же сетки — узел (во входе 1D) → 1D → 3D (трилинейно), округление
// до 1/65535. Точно в узлах, между ними — трилинейно (как любой 3D LUT). То же у сборщика (grade.py load_cube).
function bakeShaper(L3, sh, n1, lo1, hi1) {
  const { n } = L3, out = new Float32Array(n * n * n * 3);
  const s1 = (x, ch) => { const f = Math.min(1, Math.max(0, (x - lo1[ch]) / (hi1[ch] - lo1[ch]))) * (n1 - 1), i = Math.min(n1 - 2, Math.floor(f)), u = f - i;
    return sh[i * 3 + ch] + (sh[(i + 1) * 3 + ch] - sh[i * 3 + ch]) * u; };
  for (let b = 0, o = 0; b < n; b++) for (let g = 0; g < n; g++) for (let r = 0; r < n; r++, o += 3) {
    const x = [r, g, b].map((q, ch) => lo1[ch] + (q / (n - 1)) * (hi1[ch] - lo1[ch]));
    const y = cubeAt(L3, x.map((v, ch) => s1(v, ch)));
    for (let j = 0; j < 3; j++) out[o + j] = Math.round(Math.min(1, Math.max(0, y[j])) * 65535) / 65535;
  }
  return { n, d: out, lo: [...lo1], hi: [...hi1], pv: CUBE_V, shaper: true };
}
// сетка текстуры превью: срезы по синему — плиткой cols × rows (65³ в одну строку — 4225 px, больше предела iPad 4096)
export function lutGrid(n) { let cols = 1; while (cols * cols < n) cols++; return { cols, rows: Math.ceil(n / cols), W: cols * n, H: Math.ceil(n / cols) * n * 2 }; }
// таблица для текстуры превью (gl.js): W × H RGBA; срез синего b — плитка (b % cols, b / cols); в плитке x = r, y = g;
// верхняя половина — старший байт, нижняя — младший (16 бит на канал, как у кривых)
export const LUT_TEX_V = 2;
export function lutBytes(L) {
  const n = L.n, { cols, W, H } = lutGrid(n), d = new Uint8Array(W * H * 4), low = W * (H / 2) * 4;
  for (let b = 0, i = 0; b < n; b++) { const bx = (b % cols) * n, by = Math.floor(b / cols) * n;
    for (let g = 0; g < n; g++) { const row = ((by + g) * W + bx) * 4;
      for (let r = 0; r < n; r++, i += 3) { const o = row + r * 4;
        for (let k = 0; k < 3; k++) { const v = Math.round(L.d[i + k] * 65535); d[o + k] = v >> 8; d[low + o + k] = v & 255; }
        d[o + 3] = d[low + o + 3] = 255; } } }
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
