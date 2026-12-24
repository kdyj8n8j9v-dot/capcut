// Кривые и колёса цвета (как в Resolve): одни формулы с grade.py (сборщик) — менять вместе.
// Кривая — точки [[x, y]] (0…1) → монотонный кубический сплайн (Фриче — Карлсон) → таблица 256 значений,
// округлённых до 1/65535 (так её получает и шейдер превью, двумя байтами). Между точками таблицы — линейно.
export const CURVE_N = 256;
export const CURVE_CH = ["l", "r", "g", "b"];   // яркость (на все три), красный, зелёный, синий
export const isIdentity = (pts) => !pts || !pts.length || pts.every(([x, y]) => Math.abs(x - y) < 1e-4);
export function curveTable(pts) {
  const p = [...(pts || [])].map(([x, y]) => [Math.min(1, Math.max(0, x)), Math.min(1, Math.max(0, y))]).sort((a, b) => a[0] - b[0]);
  if (!p.length || p[0][0] > 0) p.unshift([0, 0]);
  if (p[p.length - 1][0] < 1) p.push([1, 1]);
  // одинаковые x — оставить последнюю
  const q = []; for (const pt of p) { if (q.length && Math.abs(q[q.length - 1][0] - pt[0]) < 1e-6) q[q.length - 1] = pt; else q.push(pt); }
  const n = q.length, d = [], m = new Array(n).fill(0);
  for (let i = 0; i < n - 1; i++) d.push((q[i + 1][1] - q[i][1]) / (q[i + 1][0] - q[i][0]));
  if (n === 2) { m[0] = m[1] = d[0]; }
  else {
    m[0] = d[0]; m[n - 1] = d[n - 2];
    for (let i = 1; i < n - 1; i++) m[i] = d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2;
    for (let i = 0; i < n - 1; i++) {
      if (d[i] === 0) { m[i] = 0; m[i + 1] = 0; continue; }
      const a = m[i] / d[i], b = m[i + 1] / d[i], s = a * a + b * b;
      if (s > 9) { const k = 3 / Math.sqrt(s); m[i] = k * a * d[i]; m[i + 1] = k * b * d[i]; }
    }
  }
  const out = new Float64Array(CURVE_N);
  for (let j = 0, i = 0; j < CURVE_N; j++) {
    const x = j / (CURVE_N - 1);
    while (i < n - 2 && x > q[i + 1][0]) i++;
    const h = q[i + 1][0] - q[i][0], t = (x - q[i][0]) / h, t2 = t * t, t3 = t2 * t;
    const y = (2 * t3 - 3 * t2 + 1) * q[i][1] + (t3 - 2 * t2 + t) * h * m[i] + (-2 * t3 + 3 * t2) * q[i + 1][1] + (t3 - t2) * h * m[i + 1];
    out[j] = Math.round(Math.min(1, Math.max(0, y)) * 65535) / 65535;
  }
  return out;
}
// колёса: шайба (x, y в круге радиуса 1, вверху — красный) и общий ползунок m → сдвиг по каналам r, g, b
const AX = [90, 210, 330].map((a) => [Math.cos((a * Math.PI) / 180), Math.sin((a * Math.PI) / 180)]);
export const WHEELS = [["lift", "Тени"], ["gamma", "Середина"], ["gain", "Света"]];
export const WHEEL_K = { lift: 0.2, gamma: 0.8, gain: 0.5 };
export function wheelRGB(w) { const [x = 0, y = 0, m = 0] = w || []; return AX.map(([ax, ay]) => m + x * ax + y * ay); }
export const wheelsOn = (g) => !!g && WHEELS.some(([k]) => (g.wheels?.[k] || []).some((v) => Math.abs(v) > 1e-4));
export const curvesOn = (g) => !!g && CURVE_CH.some((k) => !isIdentity(g.curves?.[k]));
// цвет точки — для проверок (шейдер делает то же самое)
export function applyWheelsCurves(c, g) {
  if (wheelsOn(g)) {
    const L = wheelRGB(g.wheels.lift), G = wheelRGB(g.wheels.gamma), K = wheelRGB(g.wheels.gain);
    c = c.map((v, i) => { v = v * (1 + WHEEL_K.gain * K[i]); const l = WHEEL_K.lift * L[i]; v = l + v * (1 - l); return Math.pow(Math.min(1, Math.max(0, v)), Math.pow(2, -WHEEL_K.gamma * G[i])); });
  }
  if (curvesOn(g)) {
    const T = Object.fromEntries(CURVE_CH.map((k) => [k, curveTable(g.curves[k])]));
    const at = (tb, x) => { const f = Math.min(1, Math.max(0, x)) * (CURVE_N - 1), i = Math.min(CURVE_N - 2, Math.floor(f)), u = f - i; return tb[i] + (tb[i + 1] - tb[i]) * u; };
    c = c.map((v) => at(T.l, v)).map((v, i) => at(T["rgb"[i]], v));
  }
  return c;
}
