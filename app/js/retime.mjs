// «Авто» для обработки кадров при смене скорости: что выбрал бы монтажёр, исходя из самого видео.
// r — сколько кадров исходника приходится на кадр ролика (скорость × частота съёмки / частота ролика):
//   r ≥ 0,95 — кадров хватает, ничего не дорисовываем («Повтор кадров» — кадры как есть);
//   движение очень быстрое (сдвиг кадра > 4 % ширины за кадр съёмки) — поток ошибается, берём «Смешивание»;
//   сильное замедление (r < 0,4) при спокойном движении — «Поток+»; заметное (r < 0,75) — «Поток»; лёгкое — «Смешивание».
// Движение камеры — из worker/motion.py (то же, что для стабилизации). Нет данных — решает по скорости, сборщик уточнит по кадрам.
// Тот же расчёт у сборщика: render.py auto_interp.
import { speedAt } from "./speed.mjs";

export const INTERP = [["auto", "Авто"], ["nearest", "Повтор"], ["blend", "Смесь"], ["flow", "Поток"], ["flowhq", "Поток+"]];   // коротко — для кнопок
const FULL = { auto: "Авто", nearest: "Повтор кадров", blend: "Смешивание кадров", flow: "Поток", flowhq: "Поток+" };
export const interpName = (k) => FULL[k] || k;

export const mediaFps = (P, motions, k) => P.media?.[k]?.fps || motions?.get(k)?.src_fps || 0;
export const filmFps = (P, motions) => P.fps || (P.clips?.[0] && mediaFps(P, motions, P.clips[0].media)) || 30;

// самая медленная скорость в клипе (у кривой — по точкам)
function minSpeed(c) {
  if (!c.curve) return c.speed || 1;
  let v = Infinity; for (let i = 0; i <= 40; i++) v = Math.min(v, speedAt(c.curve, i / 40)); return v;
}

// сдвиг кадра за один кадр съёмки (доля ширины), медиана по куску клипа; null — данных нет
function motionPerFrame(mo, c, fs) {
  if (!mo || !mo.m || !mo.m.length) return null;
  const f = mo.fps || 30, i0 = Math.max(0, Math.floor(c.in * f)), i1 = Math.min(mo.m.length, Math.ceil(c.out * f) + 1), v = [];
  for (let i = i0; i < i1; i++) { const [dx, dy] = mo.m[i]; v.push(Math.hypot(dx || 0, (dy || 0) * ((mo.h || 1920) / (mo.w || 1080)))); }
  if (!v.length) return null;
  v.sort((a, b) => a - b);
  return v[Math.floor(v.length / 2)] * (f / (fs || f));
}

// что выбрать: { mode, why }
export function autoInterp(c, P, motions) {
  const fs = mediaFps(P, motions, c.media) || 30, fo = filmFps(P, motions), r = minSpeed(c) * fs / fo;
  if (r >= 0.95) return { mode: "nearest", why: "кадров съёмки хватает — ничего дорисовывать не нужно" };
  const s = motionPerFrame(motions?.get(c.media), c, fs);
  if (s != null && s > 0.04) return { mode: "blend", why: "очень быстрое движение — дорисовка ошибётся, кадры мягко перетекают" };
  if (r < 0.4 && (s == null || s < 0.02)) return { mode: "flowhq", why: "сильное замедление, движение спокойное — дорисовка в высоком качестве" };
  if (r < 0.75) return { mode: "flow", why: "заметное замедление — сборщик дорисует промежуточные кадры" };
  return { mode: "blend", why: "лёгкое замедление — достаточно мягкого перетекания кадров" };
}

// какой способ на деле: выбранный вручную или найденный «Авто»
export function interpFor(c, P, motions) {
  const k = c.interp || (c.smooth ? "flow" : "auto");
  return k === "auto" ? autoInterp(c, P, motions).mode : k;
}
