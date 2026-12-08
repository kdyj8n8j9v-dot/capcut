// Наложения: фото, стикеры и видео поверх основного видео. Один и тот же код рисует превью в приложении
// и готовое видео на сборщике (worker/subs.mjs) — поэтому превью совпадает с итогом. Здесь нет ничего от браузера.
import { drawMaskCached, ease, MASK_DEFAULT } from "./subs.mjs";
import { keyedAt, OV_KEYS, MASK_KEYS } from "./keys.mjs";

export const OV_DEFAULT = { x: 0.5, y: 0.5, scale: 0.6, rot: 0, opacity: 1, radius: 0, flip: false,
  in: "fade", inDur: 0.3, out: "fade", outDur: 0.3, loop: "none" };
export const OV_IN = [["none", "Нет"], ["fade", "Проявление"], ["pop", "Прыжок"], ["zoom", "Уменьшение"], ["up", "Снизу"], ["down", "Сверху"], ["left", "Слева"], ["right", "Справа"], ["spin", "Поворот"], ["wipe", "Шторка"]];
export const OV_OUT = [["none", "Нет"], ["fade", "Затухание"], ["pop", "Сжатие"], ["zoom", "Увеличение"], ["up", "Вверх"], ["down", "Вниз"], ["left", "Влево"], ["right", "Вправо"], ["wipe", "Шторка"]];
export const OV_LOOP = [["none", "Нет"], ["zoomIn", "Медленный наезд"], ["zoomOut", "Медленный отъезд"], ["float", "Парение"], ["pulse", "Пульс"], ["swing", "Качание"]];

const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const eo = (p) => 1 - Math.pow(1 - p, 3);
const back = (p) => 1 + 2.70158 * Math.pow(p - 1, 3) + 1.70158 * Math.pow(p - 1, 2);

// Положение и вид наложения в момент t: { cx, cy, w, h, rot, sx, sy, a, clip } или null, если его не видно.
// srcW, srcH — размер картинки или кадра видео.
export function ovPose(o0, t, W, H, srcW, srcH) {
  const o0d = { ...OV_DEFAULT, ...o0 }, o = o0.keys && o0.keys.length ? { ...o0d, ...keyedAt(o0.keys, t - o0.start, OV_KEYS, o0d) } : o0d;   // ключевые кадры: место, размер, поворот, прозрачность
  if (t < o.start || t >= o.end || !srcW || !srcH) return null;
  const w = o.scale * W, h = w * srcH / srcW, tau = t - o.start, len = o.end - o.start;
  const F = { cx: o.x * W, cy: o.y * H, w, h, rot: o.rot * Math.PI / 180, sx: o.flip ? -1 : 1, sy: 1, a: o.opacity, clip: null };
  const fx = (kind, p, dir, how) => {
    const own = how && how !== "auto", e = own ? ease(how, p) : eo(p), d = Math.max(w, h) * 0.25;
    switch (kind) {
      case "fade": F.a *= own ? clamp(e, 0, 1) : p; break;
      case "pop": { const s = own ? e : dir > 0 ? back(p) : e; F.sx *= s; F.sy *= s; F.a *= Math.min(1, p * 3); break; }
      case "zoom": { const s = 1.4 - 0.4 * e; F.sx *= s; F.sy *= s; F.a *= p; break; }
      case "up": F.cy += dir * (1 - e) * d; F.a *= p; break;
      case "down": F.cy -= dir * (1 - e) * d; F.a *= p; break;
      case "left": F.cx -= dir * (1 - e) * d * 1.5; F.a *= p; break;
      case "right": F.cx += dir * (1 - e) * d * 1.5; F.a *= p; break;
      case "spin": F.rot -= (1 - e) * 0.6; F.sx *= 0.4 + 0.6 * e; F.sy *= 0.4 + 0.6 * e; F.a *= p; break;
      case "wipe": F.clip = dir > 0 ? [0, e] : [1 - e, 1]; break;
    }
  };
  if (o.in !== "none") fx(o.in, clamp(tau / Math.max(0.01, o.inDur), 0, 1), 1, o.inEase);
  if (o.out !== "none") { const q = clamp((o.end - t) / Math.max(0.01, o.outDur), 0, 1); if (q < 1) fx(o.out, q, -1, o.outEase); }
  const k = clamp(tau / Math.max(0.1, len), 0, 1);
  if (o.loop === "zoomIn") { F.sx *= 1 + 0.12 * k; F.sy *= 1 + 0.12 * k; }
  else if (o.loop === "zoomOut") { F.sx *= 1.12 - 0.12 * k; F.sy *= 1.12 - 0.12 * k; }
  else if (o.loop === "float") F.cy += h * 0.03 * Math.sin(tau * 2.5);
  else if (o.loop === "pulse") { const s = 1 + 0.04 * Math.sin(tau * 6); F.sx *= s; F.sy *= s; }
  else if (o.loop === "swing") F.rot += 0.06 * Math.sin(tau * 3);
  return F.a > 0.002 ? F : null;
}

// Нарисовать все наложения момента t. src(o) → { img, w, h } — что рисовать (картинка, видео, холст) и его размер.
// make(w, h) → новый холст (в браузере — document.createElement, на сборщике — createCanvas): нужен для масок и скруглений.
// fresh(w, h) — холст, который можно хранить (для готовых масок); по умолчанию make.
// Хромакей (зелёный/синий фон → прозрачный): расстояние до цвета фона по цветности (Cb, Cr), мягкий край и
// подавление «зелёного ореола» (spill). o.chroma = { color: "#00ff00", sim: 0.25 (0…1), soft: 0.1, spill: 0.5 }.
// Одна функция и в превью, и у сборщика (worker/subs.mjs рисует наложения этим же кодом).
export const CHROMA_DEFAULT = { color: "#00d000", sim: 0.25, soft: 0.1, spill: 0.5 };
export function chromaKey(g, img, w, h, k0) {
  const k = { ...CHROMA_DEFAULT, ...k0 };
  g.clearRect(0, 0, w, h); g.drawImage(img, 0, 0, w, h);
  const d = g.getImageData(0, 0, w, h), p = d.data;
  const hx = parseInt((k.color || "#00ff00").slice(1), 16), kr = (hx >> 16) & 255, kg = (hx >> 8) & 255, kb = hx & 255;
  const cb0 = -0.168736 * kr - 0.331264 * kg + 0.5 * kb, cr0 = 0.5 * kr - 0.418688 * kg - 0.081312 * kb;
  const lo = k.sim * 180, hi = lo + Math.max(1, k.soft * 180), gk = kg >= kr && kg >= kb, sp = k.spill;
  for (let i = 0; i < p.length; i += 4) {
    const r = p[i], gg = p[i + 1], b = p[i + 2];
    const cb = -0.168736 * r - 0.331264 * gg + 0.5 * b, cr = 0.5 * r - 0.418688 * gg - 0.081312 * b;
    const dist = Math.hypot(cb - cb0, cr - cr0);
    let a = dist <= lo ? 0 : dist >= hi ? 1 : (dist - lo) / (hi - lo);
    a = a * a * (3 - 2 * a);
    p[i + 3] = Math.round(p[i + 3] * a);
    if (sp > 0) {   // ореол: убрать лишний цвет фона с краёв
      if (gk) { const m = (r + b) / 2; if (gg > m) p[i + 1] = Math.round(gg - (gg - m) * sp); }
      else { const m = (r + gg) / 2; if (b > m) p[i + 2] = Math.round(b - (b - m) * sp); }
    }
  }
  g.putImageData(d, 0, 0);
}
export function drawOverlays(ctx, W, H, t, overlays, src, make, fresh = make) {
  const list = (overlays || []).filter((o) => t >= o.start && t < o.end).sort((a, b) => (a.layer | 0) - (b.layer | 0));
  let any = false;
  for (const o of list) {
    if (o.kind === "shape") { any = drawShape(ctx, W, H, t, o) || any; continue; }
    const s = src(o);
    if (!s || !s.img) continue;
    const F = ovPose(o, t, W, H, s.w, s.h);
    if (!F) continue;
    const ow = Math.max(1, Math.round(F.w)), oh = Math.max(1, Math.round(F.h));
    let img = s.img;
    let m = o.mask && o.mask.shape && o.mask.shape !== "none" ? o.mask : null;
    const r = (o.radius || 0) * Math.min(ow, oh) / 2;
    if (m && m.keys && m.keys.length) { const { keys, ...m0 } = m; m = { ...m0, ...keyedAt(keys, t - o.start, MASK_KEYS, { ...MASK_DEFAULT, ...m0 }) }; }   // маска по ключам
    if (o.chroma && o.chroma.on !== false) { const c = make(ow, oh); chromaKey(c.getContext("2d", { willReadFrequently: true }), img, ow, oh, o.chroma); img = c; }   // хромакей
    if (m || r > 0.5) {
      // маска и скругление — на своём холсте размером с наложение
      const c = make(ow, oh), g = c.getContext("2d");
      if (r > 0.5) { g.beginPath(); if (g.roundRect) g.roundRect(0, 0, ow, oh, r); else g.rect(0, 0, ow, oh); g.clip(); }
      g.drawImage(img, 0, 0, ow, oh);
      if (m) {
        g.globalCompositeOperation = "destination-out";
        drawMaskCached(g, ow, oh, m, fresh);   // чёрное там, где наложение должно исчезнуть (считается один раз)
      }
      img = c;
    }
    ctx.save();
    ctx.globalAlpha = clamp(F.a, 0, 1);
    ctx.translate(F.cx, F.cy); ctx.rotate(F.rot); ctx.scale(F.sx, F.sy);
    if (F.clip) { ctx.beginPath(); ctx.rect(-F.w / 2 + F.w * F.clip[0], -F.h / 2, F.w * (F.clip[1] - F.clip[0]), F.h); ctx.clip(); }
    if (o.shadow > 0) { ctx.shadowColor = "rgba(0,0,0,0.65)"; ctx.shadowBlur = o.shadow * 0.12 * Math.min(F.w, F.h); ctx.shadowOffsetY = o.shadow * 0.03 * Math.min(F.w, F.h); }   // тень наложения
    ctx.drawImage(img, -F.w / 2, -F.h / 2, F.w, F.h);
    ctx.shadowColor = "transparent";
    if (o.ring > 0 && (!m || !m.invert)) {   // обводка (кольцо) по краю маски, скругления или рамки
      const lw = o.ring * Math.min(F.w, F.h); ctx.lineWidth = lw; ctx.strokeStyle = o.ringColor || "#ffffff"; ctx.beginPath();
      if (m && (m.shape === "ellipse" || m.shape === "rect")) {
        const mm = { ...MASK_DEFAULT, ...m };
        ctx.save(); ctx.translate((mm.x - 0.5) * F.w, (mm.y - 0.5) * F.h); ctx.rotate((mm.rot || 0) * Math.PI / 180);
        if (mm.shape === "ellipse") ctx.ellipse(0, 0, mm.w * F.w / 2, mm.h * F.h / 2, 0, 0, Math.PI * 2);
        else if (ctx.roundRect) ctx.roundRect(-mm.w * F.w / 2, -mm.h * F.h / 2, mm.w * F.w, mm.h * F.h, (mm.round || 0) * Math.min(mm.w * F.w, mm.h * F.h) / 2); else ctx.rect(-mm.w * F.w / 2, -mm.h * F.h / 2, mm.w * F.w, mm.h * F.h);
        ctx.stroke(); ctx.restore();
      } else { if (r > 0.5 && ctx.roundRect) ctx.roundRect(-F.w / 2, -F.h / 2, F.w, F.h, r); else ctx.rect(-F.w / 2, -F.h / 2, F.w, F.h); ctx.stroke(); }
    }
    ctx.restore();
    any = true;
  }
  return any;
}

// Какое наложение под точкой (px, py) в момент t — для выбора пальцем на видео. Верхнее — первым.
export function ovAt(overlays, t, W, H, px, py, size) {
  const list = (overlays || []).filter((o) => t >= o.start && t < o.end).sort((a, b) => (b.layer | 0) - (a.layer | 0));
  for (const o of list) {
    const s = size(o); if (!s) continue;
    const F = ovPose({ ...o, in: "none", out: "none" }, t, W, H, s.w, s.h); if (!F) continue;
    const dx = px - F.cx, dy = py - F.cy, c = Math.cos(-F.rot), n = Math.sin(-F.rot);
    const lx = dx * c - dy * n, ly = dx * n + dy * c;
    if (Math.abs(lx) <= F.w / 2 && Math.abs(ly) <= F.h / 2) return o;
  }
  return null;
}

// ——— векторные фигуры (наложение kind "shape"): линия, стрелка, пунктир, кривая — со своим цветом, толщиной, свечением
// и «прорисовкой» (draw-on: линия рисуется от начала к концу за o.draw с). Место, размер, поворот, ключи и появление — как у
// любого наложения (ovPose); точки — в рамке наложения (−0,5…0,5). Тот же код рисует превью и готовое видео.
export const SHAPES = [["arrow", "Стрелка"], ["line", "Линия"], ["dash", "Пунктир"], ["curve", "Кривая"], ["curvearrow", "Кривая стрелка"]];
export const SHAPE_DEFAULT = { shape: "arrow", color: "#ffffff", width: 0.012, glow: 0, glowColor: "#ffd60a", draw: 0.6, bend: 0.35, aspect: 0.3, in: "none", out: "fade", outDur: 0.3, scale: 0.5 };
export const shapeSize = (o) => ({ w: 1000, h: 1000 * (o.aspect ?? SHAPE_DEFAULT.aspect) });
function shapePath(o) {   // точки пути в рамке наложения (-0.5…0.5), 64 шага
  const sh = o.shape || SHAPE_DEFAULT.shape, curve = sh === "curve" || sh === "curvearrow", b = curve ? (o.bend ?? SHAPE_DEFAULT.bend) : 0, pts = [];
  for (let i = 0; i <= 64; i++) { const u = i / 64; pts.push([u - 0.5, b / 2 - b * 4 * u * (1 - u)]); }   // изгиб b — доля высоты рамки
  return pts;
}
export function drawShape(ctx, W, H, t, o0) {
  const o = { ...SHAPE_DEFAULT, ...o0 }, sz = shapeSize(o);
  const F = ovPose(o, t, W, H, sz.w, sz.h);
  if (!F) return false;
  const tau = t - o.start, p = o.draw > 0 ? 1 - Math.pow(1 - clamp(tau / o.draw, 0, 1), 3) : 1;
  if (p <= 0.001) return false;
  const pts = shapePath(o).map(([x, y]) => [x * F.w, y * F.h]);
  // путь до места прорисовки
  const L = [0]; for (let i = 1; i < pts.length; i++) L.push(L[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  const stop = L[L.length - 1] * p, path = [pts[0]];
  for (let i = 1; i < pts.length; i++) {
    if (L[i] <= stop) { path.push(pts[i]); continue; }
    const k = (stop - L[i - 1]) / Math.max(1e-6, L[i] - L[i - 1]); path.push([pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * k, pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * k]); break;
  }
  const lw = Math.max(1, o.width * W), sh = o.shape;
  ctx.save();
  ctx.globalAlpha = clamp(F.a, 0, 1);
  ctx.translate(F.cx, F.cy); ctx.rotate(F.rot); ctx.scale(F.sx, F.sy);
  if (F.clip) { ctx.beginPath(); ctx.rect(-F.w / 2 + F.w * F.clip[0], -F.h / 2 - lw * 4, F.w * (F.clip[1] - F.clip[0]), F.h + lw * 8); ctx.clip(); }
  ctx.lineCap = "round"; ctx.lineJoin = "round"; ctx.strokeStyle = o.color; ctx.fillStyle = o.color; ctx.lineWidth = lw;
  if (o.glow > 0) { ctx.shadowColor = o.glowColor; ctx.shadowBlur = lw * 3 * o.glow; }
  if (sh === "dash") ctx.setLineDash([lw * 2.5, lw * 2]);
  const stroke = () => { ctx.beginPath(); ctx.moveTo(path[0][0], path[0][1]); for (const q of path.slice(1)) ctx.lineTo(q[0], q[1]); ctx.stroke(); };
  stroke(); if (o.glow > 0) stroke();
  if ((sh === "arrow" || sh === "curvearrow") && path.length > 1) {   // наконечник на кончике
    const [x1, y1] = path[path.length - 1], [x0, y0] = path[Math.max(0, path.length - 3)], a = Math.atan2(y1 - y0, x1 - x0), hs = lw * 3.2;
    ctx.setLineDash([]); ctx.beginPath();
    ctx.moveTo(x1 + Math.cos(a) * hs * 0.4, y1 + Math.sin(a) * hs * 0.4);
    ctx.lineTo(x1 + Math.cos(a + 2.5) * hs, y1 + Math.sin(a + 2.5) * hs);
    ctx.lineTo(x1 + Math.cos(a - 2.5) * hs, y1 + Math.sin(a - 2.5) * hs);
    ctx.closePath(); ctx.fill();
  }
  ctx.restore();
  return true;
}
