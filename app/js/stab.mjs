// Стабилизация: из движения камеры (worker/motion.py — сдвиг, поворот, масштаб между соседними кадрами копии 30 к/с)
// — поправка на каждый кадр. Путь камеры сглаживается (гаусс, сила — в секундах), поправка = гладкий путь − настоящий;
// кадр чуть увеличивается (z), чтобы не было видно краёв; если нужно больше STAB_MAX — поправка ослабляется (k).
// Превью применяет её в gl.js (FS_FRAME uStab), сборщик — render.py stab_matrix (получает готовые числа в задании).
// Точка исходника для точки кадра: s = c + R(−a)·(p − c − (dx·W, dy·H)) / (e^ls · z)
export const STAB = [["off", "Выкл", 0], ["low", "Слабо", 0.3], ["mid", "Средне", 0.7], ["high", "Сильно", 1.5], ["lock", "Как штатив", Infinity]];
// след объекта (worker/track.py: где объект в каждом кадре) → стабилизация, которая держит сам объект (см. trackCorr)
const tcache = new WeakMap();
export function trackMotion(d) {
  if (!d || !d.p || !d.p.length) return null;
  if (tcache.has(d)) return tcache.get(d);
  // поворот и масштаб — только у крупного объекта: по маленькой точке они определяются с ошибкой больше самого поворота камеры (замер 12-07)
  const mo = { track: true, fps: d.fps || 30, w: d.w || 1080, h: d.h || 1920, i0: d.i0 || 0, p: d.p, ok: d.ok || d.p.map(() => 1), rot: d.rot ?? (d.size || 0) >= 0.2 };
  tcache.set(d, mo);
  return mo;
}
export const STAB_MAX = 1.15;
const cache = new WeakMap();

const SOFTER = [8, 4, 2.5, 1.5, 1, 0.7, 0.5, 0.3, 0.15];   // всё мягче, если запаса краёв не хватает
const gauss = (arr, sig) => {   // сглаживание ряда (края — отражением)
  const n = arr.length; if (!sig || n < 2) return Float64Array.from(arr);
  const R = Math.ceil(3 * sig), out = new Float64Array(n), refl = (i) => { while (i < 0 || i >= n) i = i < 0 ? -i - 1 : 2 * n - i - 1; return i; };
  for (let i = 0; i < n; i++) { let a = 0, w = 0; for (let d = -R; d <= R; d++) { const k = Math.exp(-(d * d) / (2 * sig * sig)); a += k * arr[refl(i + d)]; w += k; } out[i] = a / w; }
  return out;
};
// Стабилизация по объекту. Объект в кадре i — в точке Pi (поворот Ai, масштаб Li); куда его поставить — Ti (на месте выбора
// или по сглаженному пути). Поворот и масштаб кадра делаются вокруг центра, поэтому сдвиг считается так, чтобы объект
// попал в Ti (после общего увеличения z): d = z·(Ti − c − e^ls·R(a)·(Pi − c))  (из s = c + R(−a)·(p − c − d)/(e^ls·z)). Потерянные кадры — по прямой между найденными;
// путь объекта не сглаживается (иначе вместе с шумом пропала бы и тряска, которую надо убрать).
function trackCorr(mo, sig) {
  const n = mo.p.length, W = mo.w, H = mo.h, fps = mo.fps, cx = W / 2, cy = H / 2;
  const col = (j, scale) => { const v = mo.p.map((q) => q[j] * scale), ok = mo.ok; let last = -1;
    for (let i = 0; i < n; i++) if (ok[i]) { if (last < 0) for (let q = 0; q < i; q++) v[q] = v[i]; else for (let q = last + 1; q < i; q++) v[q] = v[last] + ((v[i] - v[last]) * (q - last)) / (i - last); last = i; }
    if (last >= 0) for (let q = last + 1; q < n; q++) v[q] = v[last];
    return Float64Array.from(v); };   // без сглаживания: слежение точное (доли точки), а сглаживание срезало бы саму тряску
  const Px = col(0, W), Py = col(1, H), A = mo.rot ? col(2, 1) : new Float64Array(n), L = mo.rot ? col(3, 1) : new Float64Array(n);
  const i0 = Math.min(n - 1, mo.i0 || 0);
  let Tx, Ty, Ta, Tl;
  const target = (sg) => {   // куда ставить объект: «Как штатив» — туда, где выбран; иначе — сглаженный путь (σ секунд)
    const lock = sg === Infinity, s = Math.max(1, sg * fps);
    Tx = lock ? Px.map(() => Px[i0]) : gauss(Px, s); Ty = lock ? Py.map(() => Py[i0]) : gauss(Py, s);
    Ta = lock ? A.map(() => A[i0]) : gauss(A, s); Tl = lock ? L.map(() => L[i0]) : gauss(L, s);
  };
  const build = (k, z) => {   // поправки при силе k (0…1) и увеличении z
    const c = new Float64Array(n * 4); let need = 1;
    for (let i = 0; i < n; i++) {
      const a = (Ta[i] - A[i]) * k, ls = (Tl[i] - L[i]) * k, kk = Math.exp(ls) * z, co = Math.cos(a), si = Math.sin(a);
      // цель — где объект окажется после общего увеличения z (без постоянного сдвига, который съел бы запас краёв)
      const tx = Px[i] + (Tx[i] - Px[i]) * k, ty = Py[i] + (Ty[i] - Py[i]) * k, ox = Px[i] - cx, oy = Py[i] - cy, el = Math.exp(ls);
      const dx = z * (tx - cx - el * (co * ox - si * oy)), dy = z * (ty - cy - el * (si * ox + co * oy));
      c[i * 4] = dx / W; c[i * 4 + 1] = dy / H; c[i * 4 + 2] = a; c[i * 4 + 3] = ls;
      const e = Math.exp(ls) * z;   // какое увеличение прячет края в этом кадре
      for (const [qx0, qy0] of [[-cx, -cy], [cx, -cy], [-cx, cy], [cx, cy]]) {
        const x = qx0 - dx, y = qy0 - dy, qx = (co * x + si * y) / e, qy = (-si * x + co * y) / e;
        need = Math.max(need, (z * 2 * Math.abs(qx)) / W, (z * 2 * Math.abs(qy)) / H);
      }
    }
    return { c, need };
  };
  const fit = (k) => { let z = 1; for (let it = 0; it < 4; it++) z = Math.max(1, build(k, z).need); return z; };
  // не хватает запаса краёв — сначала разрешаем медленный увод (меньше сглаживание), тряску убираем полностью;
  // только если и так не помещается — ослабляем всю поправку
  let k = 1, z;
  for (const sg of [sig, ...SOFTER.filter((x) => x < sig)]) { target(sg); z = fit(1); if (z <= STAB_MAX) break; }
  if (z > STAB_MAX) { let lo = 0, hi = 1; for (let it = 0; it < 16; it++) { const mid = (lo + hi) / 2; if (fit(mid) > STAB_MAX) hi = mid; else lo = mid; } k = lo; z = fit(k); }
  const c = Float32Array.from(build(k, z).c);
  return { fps, n, z, k, c };
}

export function stabCorr(mo, level) {
  const sig = (STAB.find((x) => x[0] === level) || [])[2];
  if (!mo || !sig) return null;
  if (mo.track) {
    let per = cache.get(mo); if (!per) cache.set(mo, (per = {}));
    return (per[level] ||= trackCorr(mo, sig));
  }
  if (!mo.m || !mo.m.length) return null;
  let per = cache.get(mo); if (!per) cache.set(mo, (per = {}));
  if (per[level]) return per[level];
  const n = mo.m.length, fps = mo.fps || 30, W = mo.w || 1080, H = mo.h || 1920;
  const traj = [0, 1, 2, 3].map((j) => { const a = new Float64Array(n); let acc = 0; for (let i = 0; i < n; i++) { acc += mo.m[i][j] || 0; a[i] = acc; } return a; });
  const rawFor = (sg) => {   // поправка = гладкий путь − настоящий («Как штатив» — путь стоит на выбранном кадре)
    const raw = new Float64Array(n * 4);
    if (sg === Infinity) { const i0 = Math.min(n - 1, mo.i0 || 0); for (let j = 0; j < 4; j++) for (let i = 0; i < n; i++) raw[i * 4 + j] = traj[j][i0] - traj[j][i]; }
    else for (let j = 0; j < 4; j++) { const g = gauss(traj[j], Math.max(1, sg * fps)); for (let i = 0; i < n; i++) raw[i * 4 + j] = g[i] - traj[j][i]; }
    return raw;
  };
  let raw;
  // сдвиг умножается на итоговое увеличение zc: при увеличенном кадре тряска в нём тоже больше (иначе оставалось 5–15 % тряски)
  const need = (k, zc) => {
    let z = 1;
    for (let i = 0; i < n; i++) {
      const dx = raw[i * 4] * k * W * zc, dy = raw[i * 4 + 1] * k * H * zc, a = raw[i * 4 + 2] * k, e = Math.exp(raw[i * 4 + 3] * k), co = Math.cos(a), si = Math.sin(a);
      for (const [px, py] of [[-W / 2, -H / 2], [W / 2, -H / 2], [-W / 2, H / 2], [W / 2, H / 2]]) {
        const x = px - dx, y = py - dy, qx = (co * x + si * y) / e, qy = (-si * x + co * y) / e;
        z = Math.max(z, (2 * Math.abs(qx)) / W, (2 * Math.abs(qy)) / H);
      }
    }
    return z;
  };
  const fit = (k) => { let z = 1; for (let it = 0; it < 4; it++) z = need(k, z); return z; };
  // запаса краёв не хватает — сначала мягче (медленный увод остаётся, тряска убирается), потом слабее
  let k = 1, z;
  for (const sg of [sig, ...SOFTER.filter((x) => x < sig)]) { raw = rawFor(sg); z = fit(1); if (z <= STAB_MAX) break; }
  if (z > STAB_MAX) { let lo = 0, hi = 1; for (let it = 0; it < 18; it++) { const mid = (lo + hi) / 2; if (fit(mid) > STAB_MAX) hi = mid; else lo = mid; } k = lo; z = fit(k); }
  const c = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) { c[i * 4] = raw[i * 4] * k * z; c[i * 4 + 1] = raw[i * 4 + 1] * k * z; c[i * 4 + 2] = raw[i * 4 + 2] * k; c[i * 4 + 3] = raw[i * 4 + 3] * k; }
  return (per[level] = { fps, n, z, k, c });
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
