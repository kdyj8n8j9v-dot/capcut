// Ключевые кадры кадра клипа (как в CapCut): clip.keys = [{ src — секунда исходника, scale, x, y, rot }].
// Между ключами — одна плавная кривая через все ключи (монотонный сплайн, как «Bezier/Auto» в Resolve и After Effects):
// движение не замирает на каждом ключе; останавливается только там, где меняет направление, и в первом/последнем ключе.
// У ключа можно выбрать кривую до следующего: «smooth» (по умолчанию), «linear» (ровно), «hold» (скачком). До первого и после
// последнего — как у крайнего ключа.
// Ключи привязаны к исходнику: скорость, обрезка и «Разрезать» их не сдвигают. Тот же расчёт — в render.py (key_frame).
import { srcAt, outAt } from "./speed.mjs";

export const KEY_PROPS = ["scale", "x", "y", "rot"];
const FR0 = { scale: 1, x: 0, y: 0, rot: 0 };
export const KEY_CURVES = [["smooth", "Плавно"], ["linear", "Ровно"], ["hold", "Скачком"]];
// значение в момент x по точкам (xs, ys): монотонный кубический сплайн Эрмита (Fritsch–Carlson, pchip) с нулевым наклоном
// на концах — при двух ключах это ровно прежний smoothstep. modes[i] — кривая отрезка i → i+1. Тот же расчёт — render.py curve_at.
// Разгон и торможение у ключа (как «влияние» в After Effects / Resolve): eases[i] = [eout ключа i, ein ключа i+1], 0…1.
// Если у отрезка задан хоть один — значение идёт ровно, а время — по кривой Безье (eout, 0)–(1 − ein, 1): чем больше,
// тем дольше движение «раскачивается» у ключа. Тот же расчёт — render.py ease_u.
export function easeU(u, eo, ei) {
  const x1 = eo, x2 = 1 - ei, bx = (s) => 3 * (1 - s) * (1 - s) * s * x1 + 3 * (1 - s) * s * s * x2 + s * s * s;
  let lo = 0, hi = 1, s = u;
  for (let k = 0; k < 40; k++) { s = (lo + hi) / 2; if (bx(s) < u) lo = s; else hi = s; }
  return 3 * (1 - s) * s * s + s * s * s;   // y1 = 0, y2 = 1
}
export function curveAt(xs, ys, x, modes, eases) {
  const n = xs.length;
  if (!n) return 0;
  if (x <= xs[0] || n === 1) return ys[0];
  if (x >= xs[n - 1]) return ys[n - 1];
  let i = 0; while (i < n - 2 && x > xs[i + 1]) i++;
  const h = Math.max(1e-6, xs[i + 1] - xs[i]), u = (x - xs[i]) / h, a = ys[i], b = ys[i + 1], m = modes && modes[i];
  if (m === "hold") return a;
  if (m === "linear") return a + (b - a) * u;
  const e = eases && eases[i];
  if (e && (e[0] > 0 || e[1] > 0)) return a + (b - a) * easeU(u, e[0], e[1]);
  const d = (k) => (ys[k + 1] - ys[k]) / Math.max(1e-6, xs[k + 1] - xs[k]);
  const slope = (k) => {   // наклон в ключе k: 0 на концах и где движение меняет направление; иначе — взвешенное среднее гармоническое
    if (k <= 0 || k >= n - 1) return 0;
    if (modes && (modes[k] === "hold" || modes[k - 1] === "hold")) return 0;
    const d0 = d(k - 1), d1 = d(k);
    if (d0 * d1 <= 0) return 0;
    const h0 = xs[k] - xs[k - 1], h1 = xs[k + 1] - xs[k], w1 = 2 * h1 + h0, w2 = h1 + 2 * h0;
    return (w1 + w2) / (w1 / d0 + w2 / d1);
  };
  const m0 = slope(i) * h, m1 = slope(i + 1) * h, u2 = u * u, u3 = u2 * u;
  return (2 * u3 - 3 * u2 + 1) * a + (u3 - 2 * u2 + u) * m0 + (-2 * u3 + 3 * u2) * b + (u3 - u2) * m1;
}

// кадр клипа в момент src (секунда исходника)
export function frameAtSrc(c, src) {
  const base = { ...FR0, ...(c.frame || {}) }, K = c.keys;
  if (!K || !K.length) return base;
  const xs = K.map((k) => k.src), modes = K.map((k) => k.curve), eases = keyEases(K), r = {};
  for (const p of KEY_PROPS) r[p] = curveAt(xs, K.map((k) => k[p] ?? base[p]), src, modes, eases);
  return r;
}
const pick = (k, base) => { const r = {}; for (const p of KEY_PROPS) r[p] = k[p] ?? base[p]; return r; };
// кадр в момент local (секунды от начала клипа на таймлайне)
export const frameAt = (c, local) => frameAtSrc(c, srcAt(c, local));
// ключ в этом месте (±1 кадр) или null
export const keyAt = (c, local) => (c.keys || []).find((k) => Math.abs(outAt(c, k.src) - local) < 0.04) || null;
// поставить ключ в этом месте (с текущим видом кадра) и вернуть его для правки
export function addKey(c, local) {
  const src = srcAt(c, local), have = keyAt(c, local);
  if (have) return have;
  const k = { src: Math.round(src * 1000) / 1000, ...frameAt(c, local) };
  c.keys = [...(c.keys || []), k].sort((a, b) => a.src - b.src);
  return k;
}
// разрезать ключи вместе с клипом: каждой половине — свои, на месте разреза — ключ с видом кадра в этот миг
export function splitKeys(c, b, cut) {
  if (!c.keys || !c.keys.length) return;
  const mid = { src: cut, ...frameAtSrc(c, cut) }, K = c.keys;
  c.keys = [...K.filter((k) => k.src < cut), mid];
  b.keys = [{ ...mid }, ...K.filter((k) => k.src > cut).map((k) => ({ ...k }))];
}
// для сборщика: ключи во времени клипа на таймлайне [[секунда, scale, x, y, rot], …]
export const keysForJob = (c) => (c.keys || []).map((k) => [Math.round(outAt(c, k.src) * 1000) / 1000, ...KEY_PROPS.map((p) => +(k[p] ?? FR0[p]).toFixed(4)), k.curve || "smooth", ...easeTail(k)]);
// разгон/торможение ключа в задании: [..., curve, ein, eout] (только если заданы)
export const easeTail = (k) => (k.ein || k.eout ? [+(k.ein || 0).toFixed(3), +(k.eout || 0).toFixed(3)] : []);

// Ключи у наложений и текста: obj.keys = [{ t — секунды от начала объекта, …свойства, curve }]. Та же кривая.
// Свойства: наложение — x, y, scale, rot, opacity; текст — x, y, size (в его style).
export const OV_KEYS = ["x", "y", "scale", "rot", "opacity"], TXT_KEYS = ["x", "y", "size"];
// облако — место, размер, плотность; звук — громкость (подъём музыки на отрезке, плавные спады)
export const CLOUD_KEYS = ["x", "y", "w", "h", "a"], SND_KEYS = ["volume"];
export const MASK_KEYS = ["x", "y", "w", "h"];
export const MASKT_KEYS = ["x", "y", "w", "h", "rot", "feather"];   // маска на своей дорожке (P.masks): форма во времени   // маска наложения: место и размер во времени (t — от начала наложения)
export function keyedAt(keys, tau, props, base) {
  const r = {};
  if (!keys || !keys.length) return r;
  const val = (k, p) => k[p] ?? base[p], xs = keys.map((k) => k.t), modes = keys.map((k) => k.curve), eases = keyEases(keys);
  for (const p of props) {
    const ys = keys.map((k) => val(k, p));
    if (ys.every((v) => typeof v === "number")) r[p] = curveAt(xs, ys, tau, modes, eases);
    else { let i = 0; while (i < keys.length - 1 && tau > keys[i].t) i++; r[p] = ys[i]; }   // не число (цвет и т. п.) — значение ключа
  }
  return r;
}
// [eout ключа i, ein ключа i+1] для каждого отрезка; null — ни у одного ключа не задано
export const keyEases = (keys) => (keys.some((k) => k.ein || k.eout) ? keys.map((k, i) => [k.eout || 0, (keys[i + 1] && keys[i + 1].ein) || 0]) : null);
export const objKeyAt = (obj, tau) => (obj.keys || []).find((k) => Math.abs(k.t - tau) < 0.04) || null;
// ключ объекта в момент tau (новый — с видом объекта в этот миг); base — значения без ключей
export function addObjKey(obj, tau, props, base) {
  const have = objKeyAt(obj, tau);
  if (have) return have;
  const k = { t: Math.round(tau * 1000) / 1000, ...pickProps({ ...base, ...keyedAt(obj.keys, tau, props, base) }, props) };
  obj.keys = [...(obj.keys || []), k].sort((a, b) => a.t - b.t);
  return k;
}
const pickProps = (o, props) => { const r = {}; for (const p of props) r[p] = o[p]; return r; };

// Движение всего ролика (P.cam): ключи по времени ролика [{ t, scale, x, y, rot, curve? }] — наезд идёт через склейки
// (ключи клипа — у каждого клипа свои). Складывается с кадром клипа: размер умножается, сдвиг и поворот прибавляются.
// Тот же расчёт — render.py process (cam_frame).
export const CAM0 = { scale: 1, x: 0, y: 0, rot: 0 };
export const camAt = (cam, t) => (cam && cam.length ? { ...CAM0, ...keyedAt(cam, t, KEY_PROPS, CAM0) } : CAM0);
export function withCam(fr, cam, t) {
  if (!fr || !cam || !cam.length) return fr;
  const c = camAt(cam, t);
  return { ...fr, scale: (fr.scale ?? 1) * c.scale, x: (fr.x ?? 0) + c.x, y: (fr.y ?? 0) + c.y, rot: (fr.rot ?? 0) + c.rot };
}
