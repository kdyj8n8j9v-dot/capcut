import { keyedAt } from "./keys.mjs";
// Эффекты и режимы смешивания — один код для превью (app/js/editor.js) и сборщика (worker/subs.mjs).
// Эффект: { kind, start, end, amount } на дорожке «Эффекты» (P.effects). Рисующие эффекты — на прозрачном слое
// поверх видео; движущие кадр (тряска, наезды, пульс…) — fxFrame; у сборщика тот же расчёт в render.py fx_frame.
// Смешивание: наложение или эффект-свет рисуются на отдельном холсте, залитом «нейтральным» цветом режима
// (на нём режим ничего не меняет), и этот холст смешивается с видео: в превью — CSS mix-blend-mode, у сборщика — ffmpeg blend.

const ONE_SHOT_K = new Set(["flash", "shot", "bflash", "out", "in", "zoom", "zshake", "kin", "kout", "spin", "iris", "open", "tvoff", "photo", "flash2", "sweep"]);
// группы — в таком порядке в панели; внутри группы — от самых ходовых
export const FX_GROUPS = [["cam", "Камера"], ["light", "Вспышки и свет"], ["fade", "Затемнения"], ["blur", "Размытие"], ["glitch", "Глитч"],
  ["color", "Цвет и тон"], ["style", "Стиль"], ["retro", "Ретро и плёнка"], ["frame", "Рамки"], ["mirror", "Зеркало и копии"], ["part", "Частицы"]];
export const EFFECTS = [
  ["kin", "Наезд", "cam"], ["pulse", "Пульс", "cam"], ["zoom", "Толчок", "cam"], ["shake", "Тряска", "cam"], ["zshake", "Зум-тряска", "cam"], ["kout", "Отъезд", "cam"], ["sway", "Покачивание", "cam"], ["spin", "Вращение", "cam"],
  ["flash", "Вспышка", "light"], ["shot", "Выстрел", "light"], ["flare", "Блик линзы", "light"], ["leak", "Световой блик", "light"], ["strobe", "Стробоскоп", "light"], ["bflash", "Чёрная вспышка", "light"], ["glow", "Сияние", "light"], ["photo", "Фотовспышка", "light"], ["flash2", "Двойная вспышка", "light"], ["cflash", "Цветная вспышка", "light"], ["sweep", "Световая полоса", "light"],
  ["lpulse", "Пульс света", "light"], ["flicker", "Мерцание", "light"], ["bokeh", "Боке", "light"], ["sparkle", "Блёстки", "light"], ["lightning", "Молния", "light"], ["rays", "Лучи света", "light"], ["spot", "Прожектор", "light"],
  ["dim", "Затемнение", "fade"], ["out", "В темноту", "fade"], ["in", "Из темноты", "fade"], ["iris", "Диафрагма", "fade"], ["open", "Раскрытие", "fade"], ["tvoff", "Выкл. ТВ", "fade"],
  ["backdrop", "Подложка", "blur"], ["blur", "Размытие", "blur"], ["zblur", "Зум-размытие", "blur"], ["trail", "Шлейф", "blur"], ["mblur", "Смаз", "blur"], ["dreamy", "Дымка", "blur"],
  ["rgb", "RGB-сдвиг", "glitch"], ["glitch", "Глитч", "glitch"], ["vhs", "Помехи VHS", "glitch"], ["pixel", "Пиксели", "glitch"], ["chroma", "Хроматика", "glitch"], ["wave", "Волна", "glitch"],
  ["bw", "Чёрно-белое", "color"], ["warm", "Тёплый свет", "color"], ["cold", "Холодный свет", "color"], ["neg", "Негатив", "color"], ["neon", "Неон-контур", "color"], ["splash", "Цветной акцент", "color"], ["hue", "Радуга", "color"],
  ["duo", "Дуотон", "style"], ["poster", "Постер", "style"], ["halftone", "Полутон", "style"],
  ["old", "Старое кино", "retro"], ["grain", "Зерно", "retro"],
  ["bars", "Кино-полосы", "frame"], ["vignette", "Виньетка", "frame"], ["vf", "Видоискатель", "frame"],
  ["mirror", "Зеркало", "mirror"], ["tri", "Три экрана", "mirror"], ["fish", "Рыбий глаз", "mirror"], ["kaleido", "Калейдоскоп", "mirror"], ["quad", "Четыре экрана", "mirror"],
  ["confetti", "Конфетти", "part"], ["hearts", "Сердечки", "part"], ["snow", "Снег", "part"], ["rain", "Дождь", "part"], ["fireworks", "Салют", "part"]];
export const FX_LEN = { backdrop: 3, dim: 3, flash: 0.5, shot: 0.35, strobe: 1, out: 1, in: 1, zoom: 0.6, zshake: 0.6, shake: 1, pulse: 2, bflash: 0.3, glitch: 1, rgb: 1, spin: 0.6, lightning: 1.5, iris: 1, open: 1.2, tvoff: 0.6, mblur: 0.6, chroma: 1,
  photo: 0.8, flash2: 0.6, cflash: 1.5, sweep: 1, lpulse: 2, flicker: 1.5 };   // длина по умолчанию, с; остальные — 3 с
// Варианты (как готовые пресеты в CapCut): тот же эффект с другой силой или частотой — «kind.суффикс» → { kind, amount?, rate? }.
// Рисуются тем же кодом (превью и сборщик), в проекте у эффекта остаётся kind и параметры, а f.v — какой вариант выбран.
const STATIC_G = new Set(["color", "style", "frame", "mirror"]), STATIC_K = new Set(["backdrop", "dim", "blur", "dreamy"]);
export const FX_VARIANTS = EFFECTS.flatMap(([k, n, g]) => g === "mirror" || k === "shot" || k === "neg" ? [] : ONE_SHOT_K.has(k)
  ? [[k + ".x2", n + " ×2", g, { rate: 2 }], [k + ".soft", n + " мягко", g, { amount: 0.5 }]]
  : STATIC_G.has(g) || STATIC_K.has(k) ? [[k + ".lo", n + " слабо", g, { amount: 0.45 }], [k + ".hi", n + " сильно", g, { amount: 1.4 }]]
  : [[k + ".hi", n + " сильно", g, { amount: 1.4 }], [k + ".fast", n + " быстро", g, { rate: 2 }]]);
// id плитки (эффект или вариант) → [kind, параметры]
export const fxSplit = (id) => { const v = FX_VARIANTS.find((x) => x[0] === id); return v ? [id.split(".")[0], v[3]] : [id, {}]; };
export const fxName = (k, v) => ((v && FX_VARIANTS.find((x) => x[0] === v)) || EFFECTS.find((x) => x[0] === k) || [, "Эффект"])[1];
const UNDER = new Set(["vignette", "grain", "bars", "vhs", "old", "snow", "confetti", "sparkle", "hearts", "vf", "spot", "rain", "fireworks"]);   // под текстом; остальные рисующие — поверх всего
export const FX_BLEND = { backdrop: "multiply", dim: "multiply", leak: "screen", bokeh: "screen", flare: "screen", rays: "screen", sweep: "screen", lpulse: "screen", old: "multiply", warm: "overlay", cold: "overlay" };   // свет и тон — смешиванием

// режим → [ключ, название, CSS mix-blend-mode, ffmpeg blend, нейтральный цвет, операция холста]
export const BLENDS = [["normal", "Обычный"], ["screen", "Осветление", "screen", "screen", "#000000", "screen"], ["add", "Добавление", "plus-lighter", "addition", "#000000", "lighter"],
  ["lighten", "Светлее", "lighten", "lighten", "#000000", "lighten"], ["multiply", "Умножение", "multiply", "multiply", "#ffffff", "multiply"], ["darken", "Темнее", "darken", "darken", "#ffffff", "darken"],
  ["overlay", "Перекрытие", "overlay", "overlay", "#808080", "overlay"], ["difference", "Разница", "difference", "difference", "#000000", "difference"]];
export const blendOf = (k) => BLENDS.find((b) => b[0] === k && k !== "normal") || null;

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const ss = (u) => { u = clamp(u, 0, 1); return u * u * (3 - 2 * u); };
const on = (f, t) => t >= f.start && t < f.end;
// «Частота» (f.rate): у эффектов с ритмом время идёт быстрее/медленнее; разовые (вспышка, рывок, затемнение) повторяются rate раз
// за свою длину. Возвращает [эффект, время] для расчёта — так считают все функции ниже (и render.py fx_time).
export const ONE_SHOT = ONE_SHOT_K;
// ключи эффекта: сила (и место у «Выстрела») меняются во времени — f.keys [{ t — от начала эффекта, amount, x, y, curve?, ein?, eout? }]
export const FX_KEYS = ["amount", "x", "y"];
const fxKeyed = (f, t) => (f.keys && f.keys.length ? { ...f, ...keyedAt(f.keys, t - f.start, FX_KEYS, { amount: f.amount ?? 1, x: f.x ?? 0.5, y: f.y ?? 0.55 }) } : f);
export function fxTime(f0, t) {
  const f = fxKeyed(f0, t);
  const R = f.rate || 1;
  if (R === 1 || !(t >= f.start && t < f.end)) return [f, t];
  const d = f.end - f.start;
  if (ONE_SHOT.has(f.kind)) {
    if (R <= 1) return [f, t];
    const n = Math.max(1, Math.round(R)), per = d / n, k = Math.min(n - 1, Math.floor((t - f.start) / per));
    return [{ ...f, start: f.start + k * per, end: f.start + (k + 1) * per }, t];
  }
  return [{ ...f, end: f.start + d * R }, f.start + (t - f.start) * R];
}
const amt = (f) => f.amount ?? 1;
const edge = (f, t, d) => clamp(Math.min((t - f.start) / d, (f.end - t) / d), 0, 1);   // плавные края эффекта
// «Подложка» и «Затемнение» (и «Размытие», если задано f.fade): свой плавный вход и выход, с
export const FADE_FX = new Set(["backdrop", "dim", "blur"]);
const fadeOf = (f, d) => (f.fade != null && FADE_FX.has(f.kind) ? Math.max(0.01, +f.fade) : f.kind === "backdrop" || f.kind === "dim" ? 0.5 : d);
const hs = (n) => { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };   // «случайное» число 0…1, всегда одно и то же
const W2 = 2 * Math.PI;

// сдвиг кадра в момент t: { scale (множитель), x, y (доли кадра), rot (градусы) } — render.py fx_frame повторяет это
export function fxFrame(fx, t0) {
  let s = 1, x = 0, y = 0, r = 0;
  for (const f0 of fx || []) {
    const [f, t] = fxTime(f0, t0);
    if (!on(f, t)) continue;
    const a = amt(f), u = (t - f.start) / Math.max(0.05, f.end - f.start), k = f.kind;
    if (k === "shake") {
      const e = edge(f, t, 0.12) * a;
      x += e * 0.022 * (Math.sin(W2 * 7.3 * t) + 0.5 * Math.sin(W2 * 13.1 * t + 1.3));
      y += e * 0.016 * (Math.sin(W2 * 6.1 * t + 0.4) + 0.5 * Math.sin(W2 * 11.7 * t + 2.1));
      r += e * 1.2 * Math.sin(W2 * 4.3 * t + 0.7);
      s *= 1 + 0.07 * e;   // чуть крупнее, чтобы не было видно краёв
    } else if (k === "zoom") s *= 1 + 0.18 * a * (u < 0.2 ? ss(u / 0.2) : 1 - ss((u - 0.2) / 0.8));
    else if (k === "zshake") {   // рывок приближения и короткая затухающая тряска
      const e = a * (1 - ss(u));
      s *= 1 + 0.15 * a * (u < 0.15 ? ss(u / 0.15) : 1 - ss((u - 0.15) / 0.85)) + 0.05 * e;
      x += e * 0.03 * Math.sin(W2 * 11 * t); y += e * 0.02 * Math.sin(W2 * 9 * t + 1.1); r += e * 2 * Math.sin(W2 * 7 * t + 0.5);
    }
    else if (k === "spin") { r += 360 * a * ss(u); s *= 1 + 0.9 * a * Math.sin(Math.PI * clamp(u, 0, 1)); }   // оборот, с приближением на середине
    else if (k === "kin") s *= 1 + 0.15 * a * ss(u);
    else if (k === "kout") s *= 1 + 0.15 * a * (1 - ss(u));
    else if (k === "pulse") s *= 1 + 0.06 * a * Math.pow(Math.abs(Math.cos(Math.PI * 2 * (t - f.start))), 6);
    else if (k === "sway") { const e = edge(f, t, 0.4) * a; r += 2.5 * e * Math.sin(W2 * 0.5 * (t - f.start)); s *= 1 + 0.07 * e; }
    else if (k === "vhs") {
      const fr = Math.floor(t * 15), e = edge(f, t, 0.15) * a;
      x += e * (0.006 * (hs(fr) - 0.5) + (hs(fr + 0.5) > 0.93 ? 0.03 * (hs(fr + 0.3) - 0.5) : 0));
      s *= 1 + 0.02 * e;
    }
  }
  return { scale: s, x, y, rot: r };
}
export const withFx = (fr, fx, t) => {
  const d = fxFrame(fx, t);
  return d.scale === 1 && !d.x && !d.y && !d.rot ? fr : { ...fr, scale: fr.scale * d.scale, x: fr.x + d.x, y: fr.y + d.y, rot: fr.rot + d.rot };
};

// зерно: одна и та же «случайная» плитка (свой генератор — одинаково в браузере и у сборщика), сдвиг меняется 24 раза в секунду
let grainTile = null;
function tile(make) {
  if (grainTile) return grainTile;
  const n = 128, cv = make(n, n), c = cv.getContext("2d"), img = c.createImageData(n, n);
  let s = 12345;
  const rnd = () => { s = (s * 1103515245 + 12345) >>> 0; return (s >>> 8) / 16777216; };
  for (let i = 0; i < n * n; i++) { const v = rnd() < 0.5 ? 0 : 255; img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = v; img.data[i * 4 + 3] = Math.round(rnd() * 255); }
  c.putImageData(img, 0, 0);
  return (grainTile = cv);
}
function grain(ctx, W, H, t, alpha, make) {
  const tl = tile(make), sc = Math.max(1, Math.round(Math.min(W, H) / 540)), fr = Math.floor(t * 24);
  ctx.globalAlpha = clamp(alpha, 0, 1); ctx.imageSmoothingEnabled = false;
  const ox = (fr * 37) % 128, oy = (fr * 91) % 128, step = 128 * sc;
  for (let y = -oy * sc; y < H; y += step) for (let x = -ox * sc; x < W; x += step) ctx.drawImage(tl, x, y, step, step);
  ctx.globalAlpha = 1;
}
function vignette(ctx, W, H, al, inner = 0.35) {
  const R = Math.hypot(W, H) / 2, g = ctx.createRadialGradient(W / 2, H / 2, R * inner, W / 2, H / 2, R);
  g.addColorStop(0, "rgba(0,0,0,0)"); g.addColorStop(1, `rgba(0,0,0,${clamp(al, 0, 1)})`);
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
}

// рисующие эффекты под текстом (under=true) и поверх всего (under=false: вспышка, стробоскоп, затемнение)
export function drawEffects(ctx, W, H, t0, fx, make, under) {
  let any = false;
  const m = Math.min(W, H);
  for (const f0 of fx || []) {
    const [f, t] = fxTime(f0, t0);
    if (!on(f, t) || FX_BLEND[f.kind] && f.kind !== "old") continue;
    const a = amt(f), u = (t - f.start) / Math.max(0.05, f.end - f.start), k = f.kind, e = edge(f, t, 0.3);
    if (under !== UNDER.has(k)) continue;
    ctx.save();
    if (k === "out" || k === "in") {   // «Вспышка» — по точкам кадра (pfxAt, свет к кадру), здесь не рисуется
      const al = k === "out" ? ss(u) : 1 - ss(u);
      ctx.globalAlpha = clamp(al * a, 0, 1); ctx.fillStyle = "#000000"; ctx.fillRect(0, 0, W, H);
    } else if (k === "shot") {   // выстрел: бело-жёлто-оранжевая вспышка в точке (f.x, f.y), лучи, искры, тёплый свет на кадр
      const I = u < 0.05 ? ss(u / 0.05) : Math.exp(-(u - 0.05) / 0.16), n = Math.round(((f.start - f0.start) / Math.max(0.01, f.end - f.start)) * 1) + 1;
      const x = (f.x ?? 0.5) * W, y = (f.y ?? 0.55) * H, R = m * 0.2 * (0.55 + 0.45 * I) * Math.min(1.5, a), sd = 7.3 * n + 0.17 * (f.seed || 0);
      ctx.globalCompositeOperation = "lighter";
      ctx.globalAlpha = clamp(0.28 * I * a, 0, 1); ctx.fillStyle = "#ffa646"; ctx.fillRect(0, 0, W, H);   // тёплый свет на весь кадр
      ctx.globalAlpha = clamp(I * Math.min(1, a), 0, 1);
      const halo = ctx.createRadialGradient(x, y, 0, x, y, R * 2.2);   // ореол
      halo.addColorStop(0, "rgba(255,190,90,0.9)"); halo.addColorStop(0.35, "rgba(255,120,20,0.45)"); halo.addColorStop(1, "rgba(255,80,0,0)");
      ctx.fillStyle = halo; ctx.beginPath(); ctx.arc(x, y, R * 2.2, 0, W2); ctx.fill();
      const rot = hs(sd) * W2, np = 5 + Math.floor(hs(sd + 1) * 3);   // лучи-лепестки
      for (let i = 0; i < np; i++) {
        const an = rot + (i / np) * W2 + (hs(sd + i + 2) - 0.5) * 0.5, L = R * (1.1 + 1.1 * hs(sd + i + 9)), wd = R * (0.16 + 0.1 * hs(sd + i + 4));
        const ca = Math.cos(an), sa = Math.sin(an), g = ctx.createLinearGradient(x, y, x + ca * L, y + sa * L);
        g.addColorStop(0, "rgba(255,255,240,1)"); g.addColorStop(0.3, "rgba(255,225,110,0.95)"); g.addColorStop(0.7, "rgba(255,130,20,0.7)"); g.addColorStop(1, "rgba(255,80,0,0)");
        ctx.fillStyle = g; ctx.beginPath(); ctx.moveTo(x - sa * wd, y + ca * wd); ctx.lineTo(x + ca * L, y + sa * L); ctx.lineTo(x + sa * wd, y - ca * wd); ctx.closePath(); ctx.fill();
      }
      const core = ctx.createRadialGradient(x, y, 0, x, y, R);   // ядро: белое → бледно-жёлтое → янтарное → оранжевое
      core.addColorStop(0, "rgba(255,255,255,1)"); core.addColorStop(0.22, "rgba(255,246,190,1)"); core.addColorStop(0.5, "rgba(255,190,50,0.9)");
      core.addColorStop(0.8, "rgba(255,110,10,0.5)"); core.addColorStop(1, "rgba(255,80,0,0)");
      ctx.fillStyle = core; ctx.beginPath(); ctx.arc(x, y, R, 0, W2); ctx.fill();
      ctx.lineCap = "round"; ctx.strokeStyle = "rgba(255,210,120,1)";   // искры разлетаются
      for (let i = 0; i < 10; i++) {
        const an = hs(sd + 40 + i) * W2, d0 = R * (0.5 + 2.4 * u * (0.6 + hs(sd + 60 + i))), d1 = d0 + R * 0.25;
        ctx.globalAlpha = clamp(I * 0.9 * Math.min(1, a), 0, 1); ctx.lineWidth = Math.max(1, m / 400);
        ctx.beginPath(); ctx.moveTo(x + Math.cos(an) * d0, y + Math.sin(an) * d0); ctx.lineTo(x + Math.cos(an) * d1, y + Math.sin(an) * d1); ctx.stroke();
      }
    } else if (k === "photo") {   // фотовспышка: мгновенно белый, потом тёплый спад
      const al = u < 0.06 ? 1 : Math.pow(1 - (u - 0.06) / 0.94, 3);
      ctx.globalAlpha = clamp(al * a, 0, 1); ctx.fillStyle = "#fffaf0"; ctx.fillRect(0, 0, W, H);
    } else if (k === "flash2") {   // двойная вспышка
      const bump = (c) => Math.exp(-(((u - c) / 0.08) ** 2));
      ctx.globalAlpha = clamp(Math.max(bump(0.15), bump(0.55)) * a, 0, 1); ctx.fillStyle = "#ffffff"; ctx.fillRect(0, 0, W, H);
    } else if (k === "cflash") {   // цветные вспышки, 3 в секунду, каждый раз другой цвет
      const n = Math.floor((t - f.start) * 3), fr = (t - f.start) * 3 - n;
      ctx.globalAlpha = clamp(0.7 * a * (1 - fr) ** 2 * edge(f, t, 0.1), 0, 1); ctx.fillStyle = `hsl(${Math.round(360 * hs(n + 0.37))},100%,60%)`; ctx.fillRect(0, 0, W, H);
    } else if (k === "flicker") {   // мерцание света: 12 раз в секунду чуть ярче или темнее
      const v = hs(Math.floor(t * 12) + 0.61) - 0.5, e2 = edge(f, t, 0.15);
      ctx.globalAlpha = clamp((v > 0 ? v * 0.5 : -v * 0.6) * a * e2, 0, 1); ctx.fillStyle = v > 0 ? "#ffffff" : "#000000"; ctx.fillRect(0, 0, W, H);
    } else if (k === "bflash") {
      ctx.globalAlpha = clamp(a * (u < 0.3 ? 1 : 1 - ss((u - 0.3) / 0.7)), 0, 1); ctx.fillStyle = "#000000"; ctx.fillRect(0, 0, W, H);
    } else if (k === "sparkle") {   // мерцающие четырёхлучевые звёздочки
      ctx.fillStyle = "#ffffff";
      for (let i = 0; i < 36; i++) {
        const al = Math.pow(Math.max(0, Math.sin(t * 5 + i * 1.7)), 3) * a * e;
        if (al < 0.02) continue;
        const x = hs(i + 13) * W, y = hs(i + 31) * H, r = (0.6 + hs(i + 2)) * m / 40;
        ctx.globalAlpha = clamp(al, 0, 1); ctx.beginPath();
        ctx.moveTo(x, y - r); ctx.quadraticCurveTo(x, y, x + r, y); ctx.quadraticCurveTo(x, y, x, y + r); ctx.quadraticCurveTo(x, y, x - r, y); ctx.quadraticCurveTo(x, y, x, y - r); ctx.fill();
      }
    } else if (k === "hearts") {   // сердечки всплывают снизу
      for (let i = 0; i < 22; i++) {
        const sp = (0.12 + 0.12 * hs(i + 8)) * H, y = H + 40 - (((hs(i + 3) * (H + 80)) + (t - f.start) * sp) % (H + 80));
        const x = hs(i + 6) * W + Math.sin(t * 1.6 + i) * W * 0.03, r = (0.7 + 0.6 * hs(i + 1)) * m / 26;
        ctx.globalAlpha = clamp(a * e * (0.6 + 0.4 * hs(i + 4)), 0, 1); ctx.fillStyle = i % 3 ? "#ff375f" : "#ff8fab";
        ctx.beginPath(); ctx.moveTo(x, y + r * 0.9);
        ctx.bezierCurveTo(x - r * 1.4, y - r * 0.1, x - r * 0.6, y - r * 1.1, x, y - r * 0.4);
        ctx.bezierCurveTo(x + r * 0.6, y - r * 1.1, x + r * 1.4, y - r * 0.1, x, y + r * 0.9); ctx.fill();
      }
    } else if (k === "vf") {   // видоискатель камеры: уголки, ● REC, время
      const al = a * e, p = m * 0.06, L = m * 0.09, lw = Math.max(1, m / 220);
      ctx.globalAlpha = clamp(al, 0, 1); ctx.strokeStyle = "#ffffff"; ctx.lineWidth = lw;
      for (const [cx, cy, dx, dy] of [[p, p, 1, 1], [W - p, p, -1, 1], [p, H - p, 1, -1], [W - p, H - p, -1, -1]]) { ctx.beginPath(); ctx.moveTo(cx, cy + dy * L); ctx.lineTo(cx, cy); ctx.lineTo(cx + dx * L, cy); ctx.stroke(); }
      const fs = m / 24, tt = Math.max(0, t - f.start), sec = Math.floor(tt), fr = Math.floor((tt % 1) * 30);
      ctx.font = `700 ${fs}px Montserrat, sans-serif`; ctx.textBaseline = "middle"; ctx.fillStyle = "#ffffff";
      ctx.fillText("REC", p * 1.6 + fs * 0.9, p * 1.7); ctx.textAlign = "right";
      ctx.fillText(`00:${String(Math.floor(sec / 60)).padStart(2, "0")}:${String(sec % 60).padStart(2, "0")}:${String(fr).padStart(2, "0")}`, W - p * 1.6, p * 1.7);
      if (Math.floor(tt * 2) % 2 === 0) { ctx.fillStyle = "#ff3b30"; ctx.beginPath(); ctx.arc(p * 1.6 + fs * 0.35, p * 1.7, fs * 0.33, 0, W2); ctx.fill(); }
      ctx.strokeStyle = "#ffffff"; ctx.strokeRect(W - p * 1.6 - fs * 1.6, H - p * 1.7 - fs * 0.35, fs * 1.4, fs * 0.7); ctx.fillStyle = "#ffffff"; ctx.fillRect(W - p * 1.6 - fs * 1.45, H - p * 1.7 - fs * 0.22, fs * 0.9, fs * 0.44);
    } else if (k === "lightning") {   // молния: разряды 4 раза в секунду (не каждый), ствол и ветка
      const n = Math.floor((t - f.start) * 4), fr = (t - f.start) * 4 - n;
      if (hs(n + 0.1) > 0.35 && fr < 0.4) {
        const kk = a * (1 - fr / 0.4), pts = [[(0.2 + 0.6 * hs(n)) * W, 0]], br = [];
        for (let i = 1; i <= 14; i++) pts.push([pts[i - 1][0] + (hs(n * 17 + i) - 0.5) * 0.12 * W, (i / 14) * (0.5 + 0.4 * hs(n + 1)) * H]);
        br.push(pts[5]); for (let i = 1; i <= 6; i++) br.push([br[i - 1][0] + 0.06 * W * Math.sign(hs(n + 2) - 0.5) + (hs(n * 31 + i) - 0.5) * 0.05 * W, br[i - 1][1] + 0.035 * H]);
        ctx.fillStyle = `rgba(200,220,255,${clamp(0.3 * kk, 0, 1)})`; ctx.fillRect(0, 0, W, H);
        ctx.lineJoin = "round"; ctx.lineCap = "round";
        for (const [col, lw, al] of [["#9ecbff", m / 40, 0.25], ["#ffffff", m / 160, 1]]) {
          ctx.strokeStyle = col; ctx.lineWidth = lw; ctx.globalAlpha = clamp(al * kk, 0, 1);
          for (const line of [pts, br]) { ctx.beginPath(); line.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.stroke(); }
        }
      }
    } else if (k === "spot") {   // прожектор: темно, светлый круг ходит около лица
      const R = 0.32 * m, cx = 0.5 * W + 0.18 * W * Math.sin(0.7 * t), cy = 0.38 * H + 0.05 * H * Math.sin(1.1 * t);
      const g = ctx.createRadialGradient(cx, cy, R * 0.75, cx, cy, R);
      const al = clamp(0.75 * a * e, 0, 1);
      g.addColorStop(0, "rgba(0,0,0,0)"); g.addColorStop(1, `rgba(0,0,0,${al})`);
      ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    } else if (k === "iris") {   // диафрагма: круг закрывается в чёрное и открывается
      const R = 0.5 * Math.hypot(W, H) * Math.abs(1 - 2 * ss(u));
      ctx.fillStyle = "#000000"; ctx.beginPath(); ctx.rect(0, 0, W, H); ctx.arc(0.5 * W, 0.4 * H, Math.max(0, R), 0, W2, true); ctx.fill("evenodd");
    } else if (k === "open") {   // раскрытие: чёрные шторки уходят вверх и вниз
      const hh = (H / 2) * (1 - ss(Math.min(u / 0.7, 1)));
      ctx.fillStyle = "#000000"; ctx.fillRect(0, 0, W, hh); ctx.fillRect(0, H - hh, W, hh);
    } else if (k === "rain") {   // дождь: косые штрихи и лёгкое затемнение
      ctx.fillStyle = `rgba(20,30,50,${clamp(0.15 * a * e, 0, 1)})`; ctx.fillRect(0, 0, W, H);
      ctx.lineWidth = Math.max(1, m / 700); ctx.lineCap = "round";
      for (let i = 0; i < 140; i++) {
        const L = (0.04 + 0.04 * hs(i + 2)) * H, sp = (1.1 + 0.6 * hs(i + 7)) * H, y = ((hs(i + 3) * (H + L) + (t - f.start) * sp) % (H + L)) - L, x = hs(i) * W;
        ctx.strokeStyle = `rgba(200,220,255,${clamp((0.35 + 0.3 * hs(i + 5)) * a * e, 0, 1)})`;
        ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x - 0.15 * L, y + L); ctx.stroke();
      }
    } else if (k === "fireworks") {   // салют: залпы над головой, искры падают и гаснут
      ctx.globalCompositeOperation = "lighter"; ctx.lineWidth = Math.max(1, m / 250); ctx.lineCap = "round";
      for (let kk = 0; kk < 12; kk++) {
        const tk = f.start + 0.7 * kk + 0.2 * hs(kk), tau = t - tk;
        if (tau < 0 || tau > 1.4) continue;
        const cx = (0.15 + 0.7 * hs(kk + 1)) * W, cy = (0.1 + 0.25 * hs(kk + 2)) * H, col = `hsl(${Math.round(360 * hs(kk + 3))},100%,65%)`;
        ctx.strokeStyle = col; ctx.globalAlpha = clamp(a * e * (1 - tau / 1.4) ** 2, 0, 1);
        for (let j = 0; j < 36; j++) {
          const th = (W2 * j) / 36 + 0.2 * hs(40 * kk + j), v = (0.18 + 0.1 * hs(40 * kk + j + 0.5)) * m;
          const at = (q) => [cx + v * q * Math.cos(th), cy + v * q * Math.sin(th) + 0.125 * H * q * q];
          const [x0, y0] = at(Math.max(0, tau - 0.06)), [x1, y1] = at(tau);
          ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke();
        }
      }
    } else if (k === "strobe") {
      if (Math.floor((t - f.start) * 10) % 2 === 0) { ctx.globalAlpha = clamp(0.8 * a, 0, 1); ctx.fillStyle = "#ffffff"; ctx.fillRect(0, 0, W, H); }
    } else if (k === "vignette") vignette(ctx, W, H, 0.85 * a * e);
    else if (k === "grain") grain(ctx, W, H, t, 0.22 * a * edge(f, t, 0.2), make);
    else if (k === "bars") {
      const hb = H * 0.11 * a * ss(Math.min((t - f.start) / 0.35, (f.end - t) / 0.35));
      ctx.fillStyle = "#000000"; ctx.fillRect(0, 0, W, hb); ctx.fillRect(0, H - hb, W, hb);
    } else if (k === "old") {   // царапины, мерцание, зерно, виньетка (жёлтый тон — смешиванием, см. drawFxBlend)
      const fr = Math.floor(t * 12), al = a * e;
      ctx.fillStyle = `rgba(0,0,0,${clamp(al * (0.04 + 0.12 * hs(fr * 1.7)), 0, 1)})`; ctx.fillRect(0, 0, W, H);
      vignette(ctx, W, H, 0.7 * al, 0.3);
      for (let i = 0; i < 3; i++) if (hs(fr * 3 + i) > 0.45) {
        const x = hs(fr * 5 + i * 11) * W; ctx.fillStyle = `rgba(30,20,10,${clamp(0.5 * al, 0, 1)})`; ctx.fillRect(x, 0, Math.max(1, m / 500), H);
      }
      grain(ctx, W, H, t, 0.25 * al, make);
    } else if (k === "vhs") {
      const al = a * e, lh = Math.max(2, Math.round(H / 270));
      ctx.fillStyle = `rgba(0,0,0,${clamp(0.18 * al, 0, 1)})`;
      for (let y = 0; y < H; y += lh * 2) ctx.fillRect(0, y, W, lh);   // строки
      const by = ((t * 0.35) % 1.2 - 0.1) * H;   // светлая полоса ползёт вниз
      const g = ctx.createLinearGradient(0, by - H * 0.05, 0, by + H * 0.05);
      g.addColorStop(0, "rgba(255,255,255,0)"); g.addColorStop(0.5, `rgba(255,255,255,${clamp(0.22 * al, 0, 1)})`); g.addColorStop(1, "rgba(255,255,255,0)");
      ctx.fillStyle = g; ctx.fillRect(0, by - H * 0.05, W, H * 0.1);
      const fr = Math.floor(t * 15);
      if (hs(fr + 0.7) > 0.8) { ctx.fillStyle = `rgba(255,0,90,${clamp(0.25 * al, 0, 1)})`; ctx.fillRect(0, hs(fr) * H, W, H * 0.015); ctx.fillStyle = `rgba(0,220,255,${clamp(0.25 * al, 0, 1)})`; ctx.fillRect(0, hs(fr + 2) * H, W, H * 0.01); }
    } else if (k === "snow") {
      const al = a * e; ctx.fillStyle = "#ffffff";
      for (let i = 0; i < 70; i++) {
        const sp = (0.06 + 0.1 * hs(i + 99)) * H, y = ((hs(i + 7) * (H + 40) + t * sp) % (H + 40)) - 20;
        const x = hs(i) * W + Math.sin(t * 1.3 + i) * W * 0.02, r = (1 + 2.2 * hs(i + 3)) * m / 360;
        ctx.globalAlpha = clamp(al * (0.5 + 0.5 * hs(i + 5)), 0, 1); ctx.beginPath(); ctx.arc(x, y, r, 0, W2); ctx.fill();
      }
    } else if (k === "confetti") {
      const cols = ["#ff375f", "#ffd60a", "#30d158", "#0a84ff", "#bf5af2", "#ff9f0a"], al = a * e, sz = m / 60;
      for (let i = 0; i < 60; i++) {
        const sp = (0.15 + 0.2 * hs(i + 9)) * H, y = ((hs(i + 4) * (H + 60) + (t - f.start) * sp) % (H + 60)) - 30;
        const x = hs(i + 1) * W + Math.sin(t * 2 + i) * W * 0.03;
        ctx.globalAlpha = clamp(al, 0, 1); ctx.fillStyle = cols[i % cols.length];
        ctx.save(); ctx.translate(x, y); ctx.rotate(t * (2 + 3 * hs(i + 2)) + i); ctx.scale(1, Math.abs(Math.cos(t * 3 + i))); ctx.fillRect(-sz / 2, -sz / 4, sz, sz / 2); ctx.restore();
      }
    } else { ctx.restore(); continue; }
    ctx.restore(); any = true;
  }
  return any;
}

// эффекты-свет и тон на холсте своего режима смешивания
function drawFxBlend(ctx, W, H, t, f) {
  [f, t] = fxTime(f, t);
  const a = amt(f) * edge(f, t, fadeOf(f, 0.4)), u = t - f.start, R = Math.max(W, H), k = f.kind;
  if (a <= 0) return;
  if (k === "backdrop" || k === "dim") {   // затемнение только видео (под наложениями и текстом): умножение на серый
    const v = Math.round(255 * clamp(1 - 0.7 * a, 0, 1)); ctx.fillStyle = `rgb(${v},${v},${v})`; ctx.fillRect(0, 0, W, H); return;
  }
  const spot = (cx, cy, r, col, al) => {
    const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
    g.addColorStop(0, `rgba(${col},${clamp(al, 0, 1)})`); g.addColorStop(1, `rgba(${col},0)`);
    ctx.fillStyle = g; ctx.fillRect(cx - r, cy - r, r * 2, r * 2);
  };
  ctx.save();
  if (k === "leak") {   // тёплые пятна света, плывут по кадру
    ctx.globalCompositeOperation = "lighter";
    spot(W * (0.1 + 0.25 * Math.sin(u * 0.9)), H * (0.2 + 0.1 * Math.sin(u * 0.6 + 1)), R * 0.55, "255,120,40", a);
    spot(W * (0.95 - 0.2 * Math.sin(u * 0.7 + 2)), H * (0.75 + 0.1 * Math.sin(u * 0.8)), R * 0.45, "255,60,110", a);
  } else if (k === "bokeh") {   // мягкие круги света
    ctx.globalCompositeOperation = "lighter";
    const cols = ["255,190,120", "255,140,170", "160,200,255", "255,230,160"];
    for (let i = 0; i < 16; i++) {
      const cx = (hs(i) + 0.03 * Math.sin(u * 0.5 + i)) * W, cy = (hs(i + 20) + 0.04 * Math.sin(u * 0.4 + i * 2)) * H;
      spot(cx, cy, R * (0.04 + 0.06 * hs(i + 40)), cols[i % 4], a * (0.35 + 0.35 * Math.sin(u * 1.5 + i) ** 2));
    }
  } else if (k === "flare") {   // блик линзы: яркий источник, луч и кольца по линии через центр
    ctx.globalCompositeOperation = "lighter";
    const sx = W * (0.2 + 0.5 * ss(u / Math.max(0.1, f.end - f.start))), sy = H * 0.18, cx = W / 2, cy = H / 2;
    spot(sx, sy, R * 0.25, "255,240,210", a); spot(sx, sy, R * 0.07, "255,255,255", a);
    ctx.save(); ctx.translate(sx, sy); ctx.scale(1, 0.035); spot(0, 0, R * 0.6, "190,220,255", 0.7 * a); ctx.restore();
    const rings = [[0.5, 0.05, "120,200,255"], [0.9, 0.03, "255,170,90"], [1.3, 0.07, "160,255,190"], [1.7, 0.04, "255,120,200"]];
    for (const [d, r, col] of rings) spot(sx + (cx - sx) * d * 1.2, sy + (cy - sy) * d * 1.2, R * r, col, 0.45 * a);
  } else if (k === "sweep") {   // световая полоса проходит по кадру наискосок
    const uu = (t - f.start) / Math.max(0.05, f.end - f.start), cx = -0.3 * W + 1.6 * W * ss(uu), wd = 0.18 * W, al = clamp(amt(f), 0, 1);
    ctx.save(); ctx.translate(cx, H / 2); ctx.rotate(0.35);
    const g = ctx.createLinearGradient(-wd, 0, wd, 0);
    g.addColorStop(0, "rgba(255,255,255,0)"); g.addColorStop(0.5, `rgba(255,250,235,${0.85 * al})`); g.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = g; ctx.fillRect(-wd, -H, wd * 2, H * 2); ctx.restore();
  } else if (k === "lpulse") {   // пульс света: кадр ритмично светлеет 2 раза в секунду
    ctx.fillStyle = `rgba(255,255,255,${clamp(0.35 * a * Math.abs(Math.sin(Math.PI * 2 * (t - f.start))) ** 4, 0, 1)})`; ctx.fillRect(0, 0, W, H);
  } else if (k === "rays") {   // лучи света из-за верхнего угла
    const sx = 0.85 * W, sy = -0.05 * H, L = 1.3 * Math.hypot(W, H);
    for (let i = 0; i < 7; i++) {
      const th = ((100 + 70 * (i + 0.5 * hs(i)) / 7) * Math.PI) / 180, wd = ((3 + 4 * hs(i + 9)) * Math.PI) / 180;
      const al = (0.5 + 0.5 * Math.sin(0.8 * t + 1.7 * i)) * 0.5 * a;
      const g = ctx.createLinearGradient(sx, sy, sx + L * Math.cos(th), sy + L * Math.sin(th));
      g.addColorStop(0, `rgba(255,241,200,${clamp(al, 0, 1)})`); g.addColorStop(1, "rgba(255,241,200,0)");
      ctx.fillStyle = g; ctx.beginPath(); ctx.moveTo(sx, sy);
      ctx.lineTo(sx + L * Math.cos(th - wd / 2), sy + L * Math.sin(th - wd / 2)); ctx.lineTo(sx + L * Math.cos(th + wd / 2), sy + L * Math.sin(th + wd / 2)); ctx.closePath(); ctx.fill();
    }
  } else if (k === "old") { ctx.fillStyle = `rgba(232,196,130,${clamp(0.7 * a, 0, 1)})`; ctx.fillRect(0, 0, W, H); }
  else if (k === "warm") { ctx.fillStyle = `rgba(255,150,40,${clamp(0.4 * a, 0, 1)})`; ctx.fillRect(0, 0, W, H); }
  else if (k === "cold") { ctx.fillStyle = `rgba(40,130,255,${clamp(0.4 * a, 0, 1)})`; ctx.fillRect(0, 0, W, H); }
  ctx.restore();
}

// ——— эффекты по самим точкам кадра (после цвета, только видео — без текста и наложений). Превью — шейдер в gl.js (FS_FX),
// сборщик — numpy в render.py apply_pfx/pfx_at (те же формулы). Порядок — как на дорожке.
export const PFX = ["glow", "blur", "zblur", "trail", "rgb", "glitch", "pixel", "bw", "neg", "neon", "mirror", "tri", "fish",
  "tvoff", "mblur", "dreamy", "chroma", "wave", "splash", "hue", "duo", "poster", "halftone", "kaleido", "quad", "flash"];
export const PFX_BLUR = new Set(["glow", "blur", "dreamy"]);   // нужен размытый кадр
// поворот оттенка (YIQ) на угол th: матрица 3×3 по строкам
export function hueMatrix(th) {
  const Y = [[0.299, 0.587, 0.114], [0.596, -0.274, -0.322], [0.211, -0.523, 0.312]], Yi = [[1, 0.956, 0.621], [1, -0.272, -0.647], [1, -1.106, 1.703]];
  const c = Math.cos(th), s = Math.sin(th), Rm = [[1, 0, 0], [0, c, -s], [0, s, c]];
  const mul = (A, B) => A.map((r) => [0, 1, 2].map((j) => r[0] * B[0][j] + r[1] * B[1][j] + r[2] * B[2][j]));
  return mul(Yi, mul(Rm, Y));
}
export function pfxAt(fx, t0) {
  const r = [];
  for (const f0 of fx || []) {
    const [f, t] = fxTime(f0, t0);
    const kind = f.kind === "backdrop" ? "blur" : f.kind;   // «Подложка» = размытие (здесь) + затемнение (смешиванием, drawFxBlend)
    const id = PFX.indexOf(kind);
    if (id < 0 || !on(f, t)) continue;
    const a = amt(f) * edge(f, t, fadeOf(f, kind === "glitch" || kind === "rgb" ? 0.05 : 0.2)), e = { k: id, a, kind };
    if (f.kind === "glitch") {   // полосы сдвигаются, меняются 15 раз в секунду
      const fr = Math.floor(t * 15);
      e.bands = []; for (let i = 0; i < 6; i++) { const b = fr * 7 + i; e.bands.push(hs(b + 0.25) > 0.5 ? [hs(b), 0.02 + 0.08 * hs(b + 0.5), (hs(b + 0.75) - 0.5) * 0.12 * a] : [0, 0, 0]); }
      e.d = 0.006 * a * (hs(fr + 0.9) > 0.5 ? 1 : 0.4);
    } else if (f.kind === "rgb") e.d = 0.012 * a;
    else if (f.kind === "tvoff") {   // сжатие в полосу, потом в точку
      const p = ss((t - f.start) / Math.max(0.05, f.end - f.start));
      e.d = p < 0.6 ? 1 - 0.995 * ss(p / 0.6) : 0.005; e.sx = p < 0.6 ? 1 : Math.max(1e-3, 1 - ss((p - 0.6) / 0.4)); e.a = 1;
    } else if (f.kind === "mblur") e.d = 0.03 * a;
    else if (f.kind === "chroma") e.d = 0.012 * a * (0.6 + 0.4 * Math.abs(Math.sin(W2 * 2.5 * t)));
    else if (f.kind === "wave") { e.d = 0.012 * a; e.ph = 0.8 * (t - f.start); }
    else if (f.kind === "hue") e.m = hueMatrix(Math.PI * (t - f.start));
    else if (f.kind === "kaleido") e.ph = 0.3 * (t - f.start);
    else if (f.kind === "flash") {   // вспышка — свет добавляется к кадру (экспозиция с мягким плечом), а не белая заливка: детали видны
      const u = (t - f.start) / Math.max(0.05, f.end - f.start);
      e.a = 2.2 * amt(f) * (u < 0.25 ? ss(u / 0.25) : 1 - ss((u - 0.25) / 0.75));
    }
    if (f.only === "bg" || f.only === "person") e.only = f.only;   // «Только фон / Только человек» (render.py pfx_at — то же)
    r.push(e);
  }
  return r;
}

// какие холсты смешивания нужны в момент t: режим → что на нём рисовать
export function blendGroups(t, overlays, fx) {
  const g = new Map(), grp = (m) => { if (!g.has(m)) g.set(m, { ovs: [], fx: [] }); return g.get(m); };
  for (const o of overlays || []) if (blendOf(o.blend) && t >= o.start && t < o.end) grp(o.blend).ovs.push(o);
  for (const f of fx || []) if (FX_BLEND[f.kind] && on(f, t)) grp(FX_BLEND[f.kind]).fx.push(f);
  return g;
}
// все режимы проекта (сборщику — сколько слоёв делать)
export function blendModes(overlays, fx) {
  const s = new Set((overlays || []).filter((o) => blendOf(o.blend)).map((o) => o.blend));
  for (const f of fx || []) if (FX_BLEND[f.kind]) s.add(FX_BLEND[f.kind]);
  return [...s];
}
// холст одного режима: залить нейтральным цветом, нарисовать наложения (drawOv — та же drawOverlays) и эффекты-свет
export function drawBlend(ctx, W, H, t, mode, grp, drawOv) {
  ctx.save(); ctx.globalAlpha = 1; ctx.globalCompositeOperation = "source-over";
  ctx.fillStyle = blendOf(mode)[4]; ctx.fillRect(0, 0, W, H); ctx.restore();
  if (grp && grp.ovs.length) drawOv(grp.ovs);
  if (grp) for (const f of grp.fx) drawFxBlend(ctx, W, H, t, f);
}

// живой образец эффекта на плитке: кадр bg (картинка/холст) + эффект в момент t (эффект идёт с 0,2 с)
let demoTmp = null;
export function fxDemoLen(id) { return (FX_LEN[fxSplit(id)[0]] || 2) + 0.6; }
export function drawDemo(ctx, W, H, bg, id, t, make, gl) {
  const [kind, pr] = fxSplit(id), f = { kind, start: 0.2, end: 0.2 + (FX_LEN[kind] || 2), amount: 1, ...pr }, d = fxFrame([f], t);
  if (PFX.includes(kind)) {   // по точкам кадра — тем же шейдером, что превью (gl — маленький рендерер)
    if (gl) { gl.draw(bg, bg.width, bg.height, { w: W, h: H }, null, null, null, null, pfxAt([f], t)); ctx.drawImage(gl.canvas, 0, 0, W, H); }
    return;
  }
  ctx.save(); ctx.fillStyle = "#000"; ctx.fillRect(0, 0, W, H);
  if (bg && bg.width) {
    ctx.translate(W / 2 + d.x * W, H / 2 + d.y * H); ctx.rotate(d.rot * Math.PI / 180);
    const s = d.scale * Math.max(W / bg.width, H / bg.height); ctx.scale(s, s); ctx.drawImage(bg, -bg.width / 2, -bg.height / 2);
  }
  ctx.restore();
  const m = FX_BLEND[kind];
  if (m && on(f, t)) {
    if (!demoTmp || demoTmp.width !== W || demoTmp.height !== H) demoTmp = make(W, H);
    const tx = demoTmp.getContext("2d");
    drawBlend(tx, W, H, t, m, { ovs: [], fx: [f] });
    ctx.save(); ctx.globalCompositeOperation = blendOf(m)[5]; ctx.drawImage(demoTmp, 0, 0); ctx.restore();
  }
  drawEffects(ctx, W, H, t, [f], make, true); drawEffects(ctx, W, H, t, [f], make, false);
}
