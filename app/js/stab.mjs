// Стабилизация (как в Resolve: анализ → сглаживание пути → поправка кадра с увеличением, прячущим края).
// Анализ — сборщик: worker/motion.py (движение камеры между соседними кадрами копии 30 к/с: сдвиг, поворот, масштаб,
// надёжность q, склейки cuts) или worker/track.py (путь выбранного объекта). Здесь — путь, его сглаживание и поправки;
// сила, режим и обрезка меняются сразу в превью. Превью применяет поправку в gl.js (FS_FRAME uStab), сборщик —
// render.py stab_matrix (готовые числа в задании). Точка исходника для точки кадра: s = c + R(−a)·(p − c − (dx·W, dy·H)) / (e^ls · z)
//
// Как устроено:
//  1) путь X (камера: накопленное движение, по кускам между склейками; объект: где он в каждом кадре);
//  2) цель S — сглаженный путь (гаусс σ секунд) или «Как штатив» (стоит на месте);
//  3) увеличение z — наименьшее, при котором краёв не видно, но не больше выбранной обрезки (crop);
//  4) если обрезки не хватает, цель на ТРУДНОМ участке подтягивается к настоящему пути ровно настолько, чтобы краёв
//     не было, и снова сглаживается (так несколько раз) — остальной ролик стабилизирован полностью;
//  5) режим «Только сдвиг» — поворот и масштаб не трогаются (меньше «плавания» у широкоугольной съёмки).
export const STAB = [["off", "Выкл", 0], ["auto", "Авто", -1], ["low", "Слабо", 0.3], ["mid", "Средне", 0.7], ["high", "Сильно", 1.5], ["lock", "Как штатив", Infinity], ["center", "В центр", Infinity]];
export const STAB_CAM = STAB.filter((x) => x[0] !== "center");   // «В центр» — только для точки/объекта
export const STAB_MODES = [["sim", "Сдвиг и поворот"], ["tr", "Только сдвиг"]];
export const STAB_CROPS = [[1.06, "6 %"], [1.1, "10 %"], [1.15, "15 %"], [1.25, "25 %"], [1.4, "40 %"]];
export const STAB_MAX = 1.15;   // обрезка по умолчанию: не больше 15 %
export const stabOpt = (c) => ({ crop: (c && c.stabCrop) || STAB_MAX, mode: (c && c.stabMode) || "sim", fill: !!(c && c.stabFill) });

// след объекта (worker/track.py) → источник для stabCorr
const tcache = new WeakMap();
export function trackMotion(d, cam) {
  if (!d || !d.p || !d.p.length) return null;
  if (tcache.has(d) && tcache.get(d).cam === (cam || null)) return tcache.get(d);
  // поворот и масштаб — только у крупного объекта: по маленькой точке они определяются с ошибкой больше самого поворота камеры
  const mo = { track: true, fps: d.fps || 30, w: d.w || 1080, h: d.h || 1920, i0: d.i0 || 0, p: d.p, ok: d.ok || d.p.map(() => 1), v: d.v || 1, rot: d.rot ?? false, cam: cam || null };
  tcache.set(d, mo);
  return mo;
}

// быстрое гауссово сглаживание: три прохода «скользящего среднего» (края — отражением); O(n) при любой σ
function gauss(arr, sig) {
  const n = arr.length; let a = Float64Array.from(arr);
  if (!sig || n < 2 || sig < 0.3) return a;
  const r = Math.max(1, Math.round((Math.sqrt(4 * sig * sig + 1) - 1) / 2));   // 3 прохода ширины 2r+1 ≈ гаусс σ
  const refl = (i) => { while (i < 0 || i >= n) i = i < 0 ? -i - 1 : 2 * n - i - 1; return i; };
  for (let pass = 0; pass < 3; pass++) {
    const b = new Float64Array(n); let s = 0;
    for (let d = -r; d <= r; d++) s += a[refl(d)];
    for (let i = 0; i < n; i++) { b[i] = s / (2 * r + 1); s += a[refl(i + r + 1)] - a[refl(i - r)]; }
    a = b;
  }
  return a;
}
// по кускам между склейками (сглаживание не перетекает через склейку)
function gaussSeg(arr, sig, segs) {
  if (segs.length === 1) return gauss(arr, sig);
  const out = new Float64Array(arr.length);
  for (const [a, b] of segs) out.set(gauss(arr.subarray(a, b), sig), a);
  return out;
}

const cache = new WeakMap();
export const stabName = (k) => (STAB.find((x) => x[0] === k) || [])[1] || "";
// «Авто»: самая сильная стабилизация, при которой хватает обрезки краёв почти везде (ослаблено < 3 % клипа):
// объект стоит — «Как штатив», идёт или камера ведёт — плавнее или слабее. Выбор — в info.auto.
const AUTO_ORDER = ["lock", "high", "mid", "low"];
export function stabCorr(mo, level, opt) {
  if (level === "auto") {
    if (!mo) return null;
    let best = null;
    for (const k of AUTO_ORDER) {
      const st = stabCorr(mo, k, opt);
      if (!st) continue;
      if (st.fill ? st.info.filled < 0.1 : st.info.limited < 0.03) { best = st; break; }
      if (!best || st.info.ratio > best.info.ratio) best = st;   // ни одна не помещается — та, что убирает больше дрожания
    }
    return best && { ...best, info: { ...best.info, auto: best.info.level } };   // копия: у «Как штатив» и др. своя подпись
  }
  const sig = (STAB.find((x) => x[0] === level) || [])[2];
  if (!mo || !sig || sig < 0) return null;
  if (!mo.track && (!mo.m || !mo.m.length)) return null;
  const o = { crop: STAB_MAX, mode: "sim", fill: false, ...(opt || {}) }, key = level + "|" + o.crop + "|" + o.mode + "|" + (o.fill ? 1 : 0);
  let per = cache.get(mo); if (!per) cache.set(mo, (per = {}));
  if (level === "center" && !mo.track) return null;
  return (per[key] ||= Object.assign(solve(mo, sig, { ...o, center: level === "center" }), {}), per[key].info.level = level, per[key]);
}

function solve(mo, sig, o) {
  const fps = mo.fps || 30, W = mo.w || 1080, H = mo.h || 1920, cx = W / 2, cy = H / 2, track = !!mo.track;
  const n = track ? mo.p.length : mo.m.length, tr = o.mode === "tr";
  // куски между склейками
  // склейки: у камеры — свои, у объекта — из движения камеры (по ним путь объекта тоже режется)
  const cutSrc = track ? (mo.cam && mo.cam.cuts ? mo.cam.cuts.map((i) => Math.round((i * fps) / (mo.cam.fps || 30))) : []) : mo.cuts || [];
  const cuts = cutSrc.filter((i) => i > 0 && i < n).sort((a, b) => a - b);
  const segs = []; { let a = 0; for (const c of cuts) { if (c > a) segs.push([a, c]); a = c; } segs.push([a, n]); }
  // 1) путь X: 4 ряда — x, y (точки исходника), поворот, log масштаба
  const X = [0, 1, 2, 3].map(() => new Float64Array(n));
  if (track) {
    const ok = mo.ok;
    // потерянные кадры (объект закрыт): сборщик уже повёл точку вместе с камерой (track.py) — берём как есть, без ломаной;
    // только старые следы (без этого) — по прямой между найденными
    const col = (j, scale) => { const v = mo.p.map((q) => q[j] * scale); if (mo.v >= 2) return Float64Array.from(v); let last = -1;
      for (let i = 0; i < n; i++) if (ok[i]) { if (last < 0) for (let q = 0; q < i; q++) v[q] = v[i]; else for (let q = last + 1; q < i; q++) v[q] = v[last] + ((v[i] - v[last]) * (q - last)) / (i - last); last = i; }
      if (last >= 0) for (let q = last + 1; q < n; q++) v[q] = v[last];
      return Float64Array.from(v); };
    X[0] = col(0, W); X[1] = col(1, H);
    if (mo.cam && mo.cam.m && mo.cam.m.length) {   // поворот и масштаб — по движению всей камеры (объект сам может поворачиваться)
      const cm = mo.cam.m, k = (mo.cam.fps || 30) / fps; let a = 0, l = 0, last = 0;
      for (let i = 0; i < n; i++) { const q = Math.min(cm.length - 1, Math.round(i * k)); for (let r = last + 1; r <= q; r++) { a += cm[r][2] || 0; l += cm[r][3] || 0; } last = Math.max(last, q); X[2][i] = a; X[3][i] = l; }
    } else if (mo.rot) { X[2] = col(2, 1); X[3] = col(3, 1); }
  } else {
    const acc = [0, 0, 0, 0], cutSet = new Set(cuts);
    for (let i = 0; i < n; i++) {
      if (cutSet.has(i)) acc.fill(0);   // после склейки — новый путь
      const m = mo.m[i] || [0, 0, 0, 0];
      acc[0] += (m[0] || 0) * W; acc[1] += (m[1] || 0) * H; acc[2] += m[2] || 0; acc[3] += m[3] || 0;
      for (let j = 0; j < 4; j++) X[j][i] = acc[j];
    }
  }
  const useRot = !tr && (!track || mo.rot || !!(mo.cam && mo.cam.m));
  // 2) цель
  const i0 = Math.min(n - 1, Math.max(0, mo.i0 || 0)), lock = sig === Infinity, sg = lock ? 0 : Math.max(1, sig * fps);
  const smooth = (A, j) => {
    if (j >= 2 && !useRot) return Float64Array.from(X[j]);   // «Только сдвиг»: поворот и масштаб как есть
    if (o.center) return j < 2 ? new Float64Array(n).fill(j ? cy : cx) : gaussSeg(A, 0.7 * fps, segs);   // «В центр»: объект — в центр кадра, поворот плавный
    if (!lock) return gaussSeg(A, sg, segs);
    const out = new Float64Array(n);   // «Как штатив»: путь стоит (в куске с выбранным кадром — на нём, в остальных — на середине куска)
    for (const [a, b] of segs) { const v = i0 >= a && i0 < b ? A[i0] : A[(a + b) >> 1]; out.fill(v, a, b); }
    return out;
  };
  let S = X.map((A, j) => smooth(A, j));
  // 3) поправка кадра i при цели s и увеличении z; какое увеличение прячет края
  const corr = (i, s, z, out) => {
    const a = s[2] - X[2][i], ls = s[3] - X[3][i];
    let dx, dy;
    if (track) {   // объект из Pi — в цель (поворот и масштаб кадра — вокруг центра): d = z·(T − c − e^ls·R(a)·(P − c))
      const co = Math.cos(a), si = Math.sin(a), el = Math.exp(ls), ox = X[0][i] - cx, oy = X[1][i] - cy;
      dx = z * (s[0] - cx - el * (co * ox - si * oy)); dy = z * (s[1] - cy - el * (si * ox + co * oy));
    } else { dx = (s[0] - X[0][i]) * z; dy = (s[1] - X[1][i]) * z; }
    out[0] = dx; out[1] = dy; out[2] = a; out[3] = ls; return out;
  };
  const need = (c, z) => {   // увеличение, при котором углы кадра остаются внутри исходника (≤ z — краёв не видно)
    const co = Math.cos(c[2]), si = Math.sin(c[2]), e = Math.exp(c[3]) * z; let q = 0;
    for (const [px, py] of [[-cx, -cy], [cx, -cy], [-cx, cy], [cx, cy]]) {
      const x = px - c[0], y = py - c[1], qx = (co * x + si * y) / e, qy = (-si * x + co * y) / e;
      q = Math.max(q, (2 * Math.abs(qx)) / W, (2 * Math.abs(qy)) / H);
    }
    return q * z;
  };
  const s4 = new Float64Array(4), c4 = new Float64Array(4);
  const at = (i, t, Sx) => { for (let j = 0; j < 4; j++) s4[j] = X[j][i] + t * (Sx[j][i] - X[j][i]); return s4; };
  const zFor = (Sx) => { let z = 1; for (let it = 0; it < 4; it++) { let q = 1; for (let i = 0; i < n; i++) q = Math.max(q, need(corr(i, at(i, 1, Sx), z, c4), z)); z = q; } return z; };
  let z = zFor(S), limited = 0, filled = 0;
  if (o.fill && z > o.crop) {
    // «Дорисовать края»: поправка полная, увеличение — не больше обрезки, остальное дорисуется (gl.js fillAt / render.py stab_fill)
    z = o.crop;
    for (let i = 0; i < n; i++) if (need(corr(i, at(i, 1, S), z, c4), z) > z * 1.0005) filled++;
  } else if (z > o.crop) {
    // 4) обрезки не хватает. Поворот и масштаб — как задуманы; сдвиг ищется внутри «коридора» допустимых положений
    // (в каждом кадре — прямоугольник сдвигов, при которых краёв не видно, с учётом поворота): путь сглаживается и
    // зажимается в коридор, много раз — получается гладкий путь, который касается стенок только там, где иначе нельзя
    // (а не ослабление всей поправки на трудном участке — тогда возвращалась бы и тряска).
    z = o.crop;
    const sg2 = Math.max(1, (lock ? 0.5 * fps : sg) * 0.5);
    // поворот — тоже в коридоре: не больше угла, который съедает половину запаса обрезки (остальное — на сдвиг)
    if (useRot) {
      const zr = 1 + 0.5 * (z - 1); let th = 0;
      for (let k = 0; k < 40; k++) { const t2 = th + 0.002; if (Math.cos(t2) * cx + Math.sin(t2) * cy <= zr * cx && Math.sin(t2) * cx + Math.cos(t2) * cy <= zr * cy) th = t2; else break; }
      for (let it = 0, sgk = sg2; it < 40; it++, sgk = Math.max(1.5, sgk * 0.9)) {
        const A = S[2]; for (let i = 0; i < n; i++) A[i] = Math.min(X[2][i] + th, Math.max(X[2][i] - th, A[i]));
        S[2] = gaussSeg(A, sgk, segs);
      }
      for (let i = 0; i < n; i++) S[2][i] = Math.min(X[2][i] + th, Math.max(X[2][i] - th, S[2][i]));
    }
    const lo = [new Float64Array(n), new Float64Array(n)], hi = [new Float64Array(n), new Float64Array(n)], G = [Float64Array.from(S[0]), Float64Array.from(S[1])];
    for (let i = 0; i < n; i++) {
      const a = S[2][i] - X[2][i], e = Math.exp(S[3][i] - X[3][i]), co = Math.abs(Math.cos(a)), si = Math.abs(Math.sin(a));
      // наибольший сдвиг (mx, my), при котором все углы внутри: co(W/2+mx) + si(H/2+my) = e·z·W/2, si(W/2+mx) + co(H/2+my) = e·z·H/2
      const det = co * co - si * si, A = (co * e * z * cx - si * e * z * cy) / det, B = (co * e * z * cy - si * e * z * cx) / det;
      const mx = Math.max(0, A - cx) / z, my = Math.max(0, B - cy) / z;
      let ox = X[0][i], oy = X[1][i];
      if (track) { const ex = X[0][i] - cx, ey = X[1][i] - cy, cA = Math.cos(a), sA = Math.sin(a); ox = cx + e * (cA * ex - sA * ey); oy = cy + e * (sA * ex + cA * ey); }
      lo[0][i] = ox - mx; hi[0][i] = ox + mx; lo[1][i] = oy - my; hi[1][i] = oy + my;
    }
    const clamp = (j) => { const A = S[j]; for (let i = 0; i < n; i++) A[i] = Math.min(hi[j][i], Math.max(lo[j][i], A[i])); };
    // сглаживание всё мягче (σ от σ₂ до 1,5 кадра): в конце зажим почти ничего не меняет — без изломов
    for (let it = 0, sgk = sg2; it < 60; it++, sgk = Math.max(1.5, sgk * 0.92)) for (const j of [0, 1]) { clamp(j); S[j] = gaussSeg(S[j], sgk, segs); }
    clamp(0); clamp(1);
    for (let i = 0; i < n; i++) if (Math.hypot(S[0][i] - G[0][i], S[1][i] - G[1][i]) > 1) limited++;
    // где краёв всё же не хватает (большой поворот камеры): поправка слабее — но плавно (минимум по окну и сглаживание),
    // а не по каждому кадру отдельно, иначе возвращаются толчки
    const tf = new Float64Array(n).fill(1); let any = false;
    for (let i = 0; i < n; i++) {
      if (need(corr(i, at(i, 1, S), z, c4), z) <= z * 1.0005) continue;
      let l = 0, h = 1; for (let k = 0; k < 14; k++) { const m = (l + h) / 2; if (need(corr(i, at(i, m, S), z, c4), z) <= z) l = m; else h = m; }
      tf[i] = l; any = true;
    }
    if (any) {
      const r = Math.max(1, Math.round(0.3 * fps)), env = new Float64Array(n);
      for (let i = 0; i < n; i++) { let m = 1; for (let d = -r; d <= r; d++) { const q = i + d; if (q >= 0 && q < n) m = Math.min(m, tf[q]); } env[i] = m; }
      const te = gaussSeg(env, r / 2, segs);
      for (let i = 0; i < n; i++) { const t = Math.min(te[i], tf[i]); if (t < 0.999) { limited++; for (let j = 0; j < 4; j++) S[j][i] = X[j][i] + t * (S[j][i] - X[j][i]); } }
      limited = Math.min(n, limited);
    }
  }
  const c = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) { corr(i, at(i, 1, S), z, c4); c[i * 4] = c4[0] / W; c[i * 4 + 1] = c4[1] / H; c[i * 4 + 2] = c4[2]; c[i * 4 + 3] = c4[3]; }
  // для индикатора: дрожание (быстрее ~0,15 с) до и после — по центру кадра, в точках исходника
  const hf = (A) => { const g = gaussSeg(A, Math.max(1, 0.15 * fps), segs); let s = 0; for (let i = 0; i < n; i++) s += (A[i] - g[i]) ** 2; return Math.sqrt(s / n); };
  // поворот и масштаб — как сдвиг угла кадра (полудиагональ × угол); в режиме «Только сдвиг» они остаются
  const R = Math.hypot(cx, cy);
  const jit = (A, B, C, D) => Math.sqrt(hf(A) ** 2 + hf(B) ** 2 + (hf(C) * R) ** 2 + (hf(D) * R) ** 2);
  const before = jit(X[0], X[1], X[2], X[3]), after = jit(S[0], S[1], S[2], S[3]);
  const weak = track ? 1 - mo.ok.reduce((a, b) => a + b, 0) / n : mo.q ? mo.q.filter((x) => x < 0.15).length / n : 0;
  const info = { before, after, ratio: before / Math.max(after, 1e-3), z, limited: limited / n, filled: filled / n, weak, cuts: cuts.length, X: [X[0], X[1]], S: [S[0], S[1]] };
  return { fps, n, z, k: 1 - limited / n, c, info, fill: !!o.fill };
}

// поправка в секунду исходника ts: [dx, dy, a, k], k = e^ls · z (между кадрами копии — по прямой)
export function stabAt(st, ts) {
  if (!st) return null;
  const q = Math.max(0, Math.min(st.n - 1, ts * st.fps)), i = Math.floor(q), f = q - i, j = Math.min(st.n - 1, i + 1), c = st.c;
  const g = (o) => c[i * 4 + o] * (1 - f) + c[j * 4 + o] * f;
  return st.fill ? [g(0), g(1), g(2), Math.exp(g(3)) * st.z, 1] : [g(0), g(1), g(2), Math.exp(g(3)) * st.z];
}

// для задания сборщику: поправки на куске исходника [a, b] (с запасом), числа покороче
export function stabForJob(st, a, b) {
  if (!st) return null;
  const i0 = Math.max(0, Math.floor(a * st.fps) - 2), i1 = Math.min(st.n - 1, Math.ceil(b * st.fps) + 2), r = (x) => Math.round(x * 1e5) / 1e5, c = [];
  for (let i = i0; i <= i1; i++) c.push([r(st.c[i * 4]), r(st.c[i * 4 + 1]), r(st.c[i * 4 + 2]), r(st.c[i * 4 + 3])]);
  return { t0: i0 / st.fps, fps: st.fps, z: r(st.z), c, ...(st.fill ? { fill: 1 } : {}) };
}
