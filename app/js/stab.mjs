// Стабилизация: из движения камеры (worker/motion.py — сдвиг, поворот, масштаб между соседними кадрами копии 30 к/с)
// — поправка на каждый кадр. Путь камеры сглаживается (гаусс, сила — в секундах), поправка = гладкий путь − настоящий;
// кадр чуть увеличивается (z), чтобы не было видно краёв; если нужно больше STAB_MAX — поправка ослабляется (k).
// Превью применяет её в gl.js (FS_FRAME uStab), сборщик — render.py stab_matrix (получает готовые числа в задании).
// Точка исходника для точки кадра: s = c + R(−a)·(p − c − (dx·W, dy·H)) / (e^ls · z)
export const STAB = [["off", "Выкл", 0], ["low", "Слабо", 0.3], ["mid", "Средне", 0.7], ["high", "Сильно", 1.5], ["lock", "Как штатив", Infinity]];
// след объекта (worker/track.py: где объект в каждом кадре) → то же «движение», что у камеры: стабилизация держит объект
const tcache = new WeakMap();
export function trackMotion(d) {
  if (!d || !d.p || !d.p.length) return null;
  if (tcache.has(d)) return tcache.get(d);
  const m = d.p.map((q, i) => (i ? [q[0] - d.p[i - 1][0], q[1] - d.p[i - 1][1], q[2] - d.p[i - 1][2], q[3] - d.p[i - 1][3]] : [0, 0, 0, 0]));
  const mo = { v: 1, fps: d.fps || 30, w: d.w, h: d.h, i0: d.i0 || 0, m };
  tcache.set(d, mo);
  return mo;
}
export const STAB_MAX = 1.15;
const cache = new WeakMap();

export function stabCorr(mo, level) {
  const sig = (STAB.find((x) => x[0] === level) || [])[2];
  if (!mo || !mo.m || !mo.m.length || !sig) return null;
  let per = cache.get(mo); if (!per) cache.set(mo, (per = {}));
  if (per[level]) return per[level];
  const n = mo.m.length, fps = mo.fps || 30, W = mo.w || 1080, H = mo.h || 1920, s = Math.max(1, Math.min(sig, 60) * fps), R = sig === Infinity ? 0 : Math.ceil(3 * s);
  const traj = [0, 1, 2, 3].map((j) => { const a = new Float64Array(n); let acc = 0; for (let i = 0; i < n; i++) { acc += mo.m[i][j] || 0; a[i] = acc; } return a; });
  const ker = []; for (let d = -R; d <= R; d++) ker.push(Math.exp(-(d * d) / (2 * s * s)));
  const refl = (i) => { while (i < 0 || i >= n) i = i < 0 ? -i - 1 : 2 * n - i - 1; return i; };   // края — отражением (без ухода в начале и конце)
  const raw = new Float64Array(n * 4);
  if (sig === Infinity) {   // «Как штатив»: всё держится как в выбранном кадре (у объекта — где его выбрали, у камеры — первый кадр)
    const i0 = Math.min(n - 1, mo.i0 || 0);
    for (let j = 0; j < 4; j++) for (let i = 0; i < n; i++) raw[i * 4 + j] = traj[j][i0] - traj[j][i];
  } else for (let j = 0; j < 4; j++) for (let i = 0; i < n; i++) {
    let a = 0, w = 0; for (let d = -R; d <= R; d++) { a += ker[d + R] * traj[j][refl(i + d)]; w += ker[d + R]; }
    raw[i * 4 + j] = a / w - traj[j][i];
  }
  const need = (k) => {   // какое увеличение прячет края при поправке × k
    let z = 1;
    for (let i = 0; i < n; i++) {
      const dx = raw[i * 4] * k * W, dy = raw[i * 4 + 1] * k * H, a = raw[i * 4 + 2] * k, e = Math.exp(raw[i * 4 + 3] * k), co = Math.cos(a), si = Math.sin(a);
      for (const [px, py] of [[-W / 2, -H / 2], [W / 2, -H / 2], [-W / 2, H / 2], [W / 2, H / 2]]) {
        const x = px - dx, y = py - dy, qx = (co * x + si * y) / e, qy = (-si * x + co * y) / e;
        z = Math.max(z, (2 * Math.abs(qx)) / W, (2 * Math.abs(qy)) / H);
      }
    }
    return z;
  };
  let k = 1;
  if (need(1) > STAB_MAX) { let lo = 0, hi = 1; for (let it = 0; it < 18; it++) { const mid = (lo + hi) / 2; if (need(mid) > STAB_MAX) hi = mid; else lo = mid; } k = lo; }
  const c = new Float32Array(n * 4); for (let i = 0; i < n * 4; i++) c[i] = raw[i] * k;
  return (per[level] = { fps, n, z: need(k), k, c });
}

// поправка в секунду исходника ts: [dx, dy, a, k], k = e^ls · z (между кадрами копии — по прямой)
export function stabAt(st, ts) {
  if (!st) return null;
  const q = Math.max(0, Math.min(st.n - 1, ts * st.fps)), i = Math.floor(q), f = q - i, j = Math.min(st.n - 1, i + 1), c = st.c;
  const g = (o) => c[i * 4 + o] * (1 - f) + c[j * 4 + o] * f;
  return [g(0), g(1), g(2), Math.exp(g(3)) * st.z];
}

// для задания сборщику: поправки на куске исходника [a, b] (с запасом), числа покороче
export function stabForJob(st, a, b) {
  if (!st) return null;
  const i0 = Math.max(0, Math.floor(a * st.fps) - 2), i1 = Math.min(st.n - 1, Math.ceil(b * st.fps) + 2), r = (x) => Math.round(x * 1e5) / 1e5, c = [];
  for (let i = i0; i <= i1; i++) c.push([r(st.c[i * 4]), r(st.c[i * 4 + 1]), r(st.c[i * 4 + 2]), r(st.c[i * 4 + 3])]);
  return { t0: i0 / st.fps, fps: st.fps, z: r(st.z), c };
}
