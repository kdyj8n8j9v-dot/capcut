// Сцена (P.scene): графика ролика данными — одна правда для Клода и владельца (план — docs/SCENE-PLAN.md).
// Один файл и для превью (Safari), и для сборщика (node): без DOM.
//
// Время всегда «от смысла»: точка at привязана к слову, клипу или метке, секунды ролика — только итог расчёта.
//   at = { w: [<ключ медиа>, <секунда исходника>] }  — слово (момент речи в исходнике; edge "end" — конец слова)
//      | { c: <id клипа>, edge?: "start"|"end" }     — клип (по умолчанию начало)
//      | { m: <id метки> }                            — метка ролика (P.markers[].id)
//      | { t: <секунда ролика> }                      — просто время (не едет за правкой)
//      + d?: сдвиг в секундах ролика после расчёта
//   У слова можно указать и клип (c): тогда ищется только в этом клипе (один кусок исходника в двух клипах).
// Резка, перестановка, скорость, кривые скорости, наплывы — время пересчитывается само (как у субтитров).
// Если опоры больше нет (слово вырезано, клип удалён) — timeOf даёт null: элемент не показывается, check об этом скажет.
import { clipLen, clipStarts, outAt } from "./speed.mjs";
import { curveAt, keyEases, frameAt, withCam, MASKT_KEYS } from "./keys.mjs";
import { drawMaskCached, drawSubs, textLines, TEXT_DEFAULT, SUB_DEFAULT, normStyle, xfAt, MASK_DEFAULT } from "./subs.mjs";
import { chromaKey } from "./overlays.mjs";

export const SCENE_V = 1;
export const emptyScene = () => ({ v: SCENE_V, elements: [], anims: [] });

const WORD_NEAR = 0.25;   // слово ищется по началу в пределах 0,25 с (после правки расшифровки время слова чуть плывёт)

// слово исходника key около секунды s: { start, end } или null
function wordAt(P, key, s) {
  const list = (P.words && P.words[key]) || [];
  let best = null, bd = WORD_NEAR;
  for (const w of list) { const d = Math.abs(w.start - s); if (d <= bd) { bd = d; best = w; } }
  return best;
}

// секунда исходника key → секунда ролика (первый клип, где этот кусок исходника есть; или только клип onlyId)
export function srcToTime(P, key, s, onlyId) {
  const clips = P.clips || [], { starts } = clipStarts(clips);
  for (let i = 0; i < clips.length; i++) {
    const c = clips[i];
    if (c.media !== key || (onlyId && c.id !== onlyId)) continue;
    const lo = Math.min(c.in, c.out), hi = Math.max(c.in, c.out);
    if (s < lo - 1e-6 || s > hi + 1e-6) continue;
    return starts[i] + Math.min(clipLen(c), Math.max(0, outAt(c, s)));
  }
  return null;
}

// точка at → секунда ролика (или null, если опоры нет)
export function timeOf(P, at) {
  if (at == null) return null;
  if (typeof at === "number") return at;
  let t = null;
  if (at.w) {
    const [key, s0] = at.w, w = wordAt(P, key, s0);
    const s = w ? (at.edge === "end" ? w.end : w.start) : s0;
    t = srcToTime(P, key, s, at.c);
  } else if (at.c != null) {
    const clips = P.clips || [], i = clips.findIndex((c) => c.id === at.c);
    if (i >= 0) { const st = clipStarts(clips).starts[i]; t = at.edge === "end" ? st + clipLen(clips[i]) : st; }
  } else if (at.m != null) {
    const m = (P.markers || []).find((x) => x.id === at.m);
    if (m) t = m.t;
  } else if (at.t != null) t = at.t;
  return t == null ? null : Math.max(0, t + (at.d || 0));
}

// Вся сцена во времени ролика: els — Map id → { el, from, to } (null, если опоры нет), anims — [{ …a, t0, t1 }].
// Анимация без at начинается с появления своего элемента; dur — секунды (по умолчанию 0,5).
export function resolveScene(P) {
  const sc = P.scene || emptyScene(), els = new Map(), anims = [], lost = [];
  for (const el of sc.elements || []) {
    const life = el.life || {};
    const from = life.from ? timeOf(P, life.from) : 0;
    const to = life.to ? timeOf(P, life.to) : Infinity;
    if (from == null || to == null) lost.push(el.id);
    els.set(el.id, { el, from, to });
  }
  for (const a of sc.anims || []) {
    const e = els.get(a.target);
    const t0 = a.at ? timeOf(P, a.at) : e ? e.from : null;
    if (t0 == null) { lost.push(a.id); continue; }
    const n = a.repeat < 0 ? Infinity : (a.repeat | 0) + 1, dur = a.keys && a.keys.length ? Math.max(0, a.keys[a.keys.length - 1].t) : Math.max(0, a.dur ?? 0.5);
    anims.push({ ...a, t0, t1: t0 + (dur ? dur * n : 0) });
  }
  anims.sort((x, y) => x.t0 - y.t0);
  const byTarget = new Map();
  for (const a of anims) { if (!byTarget.has(a.target)) byTarget.set(a.target, []); byTarget.get(a.target).push(a); }
  return { els, anims, lost, byTarget };
}

// Сцена для сборщика: все опоры уже посчитаны в секунды ролика ({ t }), потерянные элементы и анимации убраны.
// Сборщик рисует её тем же drawScene — времена совпадают с превью без клипов и слов.
// кадр клипа в момент t ролика: { x, y, s, rot } (как у маски клипа; с движением всего ролика P.cam)
export function clipXf(P, id, t) {
  const { starts } = clipStarts(P.clips || []), i = (P.clips || []).findIndex((c) => c.id === id);
  if (i < 0) return null;
  const c = P.clips[i], fr = withCam(frameAt(c, Math.max(0, Math.min(clipLen(c), t - starts[i]))), P.cam, t);
  return { x: fr.x || 0, y: fr.y || 0, s: fr.scale ?? 1, rot: fr.rot || 0 };
}
// follow: корень стоит в кадре клипа (едет, растёт и поворачивается с ним) — превью считает по P.clips, сборщик берёт готовое xf/xfk
function followXf(P, el, t) {
  const f = el.style && el.style.follow; if (!f) return null;
  if (el.xf || el.xfk) return xfAt(el, t);
  return clipXf(P, f, t);
}
function followM(P, el, t, W, H, base) {
  const xf = followXf(P, el, t); if (!xf) return base;
  const k = xf.s || 1, r = (xf.rot || 0) * Math.PI / 180, c = Math.cos(r) * k, s2 = Math.sin(r) * k;
  return mul(base, mul([1, 0, 0, 1, W / 2 + xf.x * W, H / 2 + xf.y * H], mul([c, s2, -s2, c, 0, 0], [1, 0, 0, 1, -W / 2, -H / 2])));
}
export function bakeScene(P) {
  const sc = P.scene;
  if (!sc || !sc.elements || !sc.elements.length) return null;
  const r = resolveScene(P), r3 = (x) => Math.round(x * 1000) / 1000;
  const elements = sc.elements.filter((e) => { const x = r.els.get(e.id); return x.from != null && x.to != null; }).map((e) => {
    const x = r.els.get(e.id), life = { from: { t: r3(x.from) } };
    if (x.to !== Infinity) life.to = { t: r3(x.to) };
    const out = { ...e, life };
    const f = e.style && e.style.follow;   // привязка к кадру клипа: сборщику — готовый кадр (xf) или по 1/15 с (xfk)
    if (f && (P.clips || []).some((c) => c.id === f)) {
      const t0 = x.from, t1 = Math.min(x.to, clipStarts(P.clips).total), C = P.clips.find((c) => c.id === f), moving = (C.keys || []).length || (P.cam || []).length;
      const q = (tt) => { const v = clipXf(P, f, tt); return [r3(tt), +v.x.toFixed(5), +v.y.toFixed(5), +v.s.toFixed(5), +v.rot.toFixed(3)]; };
      if (!moving) { const v = q(t0); out.xf = { x: v[1], y: v[2], s: v[3], rot: v[4] }; }
      else { out.xfk = []; for (let tt = t0; tt < t1 + 1 / 15; tt += 1 / 15) out.xfk.push(q(Math.min(tt, t1))); }
    }
    return out;
  });
  const ids = new Set(elements.map((e) => e.id));
  const anims = r.anims.filter((a) => ids.has(a.target)).map(({ t0, t1, ...a }) => ({ ...a, at: { t: r3(t0) } }));
  return { v: sc.v || SCENE_V, elements, anims };
}

// ── Кривые: те же имена и формулы, что у GSAP 3 (своя реализация, без библиотеки) ──
// "power2.out", "sine.inOut", "back.out(1.7)", "elastic.out(1, 0.3)", "steps(5)", "none"/"linear"; без .in/.out — это .out.
// Сверено с эталонными значениями GSAP: tests/gsap-ease.json.
const PI2 = Math.PI * 2, HPI = Math.PI / 2;
const fromOut = (o) => (p) => (p < 0.5 ? (1 - o(1 - p * 2)) / 2 : 0.5 + o((p - 0.5) * 2) / 2);
const trio = (ein, eout, eio) => ({ in: ein, out: eout || ((p) => 1 - ein(1 - p)), inOut: eio || ((p) => (p < 0.5 ? ein(p * 2) / 2 : 1 - ein((1 - p) * 2) / 2)) });
const pow = (n) => trio((p) => p ** n, (p) => 1 - (1 - p) ** n, (p) => (p < 0.5 ? (p * 2) ** n / 2 : 1 - ((1 - p) * 2) ** n / 2));
const lin = (p) => p;
const bounceOut = (p) => { const n = 7.5625, c = 2.75; return p < 1 / c ? n * p * p : p < 2 / c ? n * (p - 1.5 / c) ** 2 + 0.75 : p < 2.5 / c ? n * (p - 2.25 / c) ** 2 + 0.9375 : n * (p - 2.625 / c) ** 2 + 0.984375; };
const backOut = (s = 1.70158) => (p) => (p ? (p - 1) * (p - 1) * ((s + 1) * (p - 1) + s) + 1 : 0);
function elastic(type, amp, period) {
  const p1 = amp >= 1 ? amp : 1, p2 = (period || (type ? 0.3 : 0.45)) / (amp < 1 ? amp : 1), p3 = (p2 / PI2) * (Math.asin(1 / p1) || 0), k = PI2 / p2;
  const o = (p) => (p === 1 ? 1 : p1 * 2 ** (-10 * p) * Math.sin((p - p3) * k) + 1);
  return type === "out" ? o : type === "in" ? (p) => 1 - o(1 - p) : fromOut(o);
}
const FAM = {
  power0: trio(lin, lin, lin), linear: trio(lin, lin, lin), none: trio(lin, lin, lin),
  power1: pow(2), quad: pow(2), power2: pow(3), cubic: pow(3), power3: pow(4), quart: pow(4), power4: pow(5), quint: pow(5), strong: pow(5),
  power5: pow(6), power6: pow(7),   // сверх GSAP: ещё резче (у старых анимаций «Резко» = power6.out)
  sine: trio((p) => (p === 1 ? 1 : 1 - Math.cos(p * HPI))),
  expo: trio((p) => (p ? 2 ** (10 * (p - 1)) : 0)),
  circ: trio((p) => -(Math.sqrt(1 - p * p) - 1)),
  bounce: trio((p) => 1 - bounceOut(1 - p), bounceOut),
};
export const EASE_NAMES = ["none", "power1", "power2", "power3", "power4", "sine", "expo", "circ", "back", "elastic", "bounce", "steps"];
const easeCache = new Map();
// имя кривой → функция p (0…1) → значение (у back/elastic выходит за 0…1)
export function easeFn(name) {
  const key = String(name ?? "power1.out").replace(/\s+/g, "");
  let f = easeCache.get(key);
  if (f) return f;
  const m = key.match(/^([a-z0-9]+)(?:\.(in|out|inOut))?(?:\(([^)]*)\))?$/i);
  const fam = m ? m[1].toLowerCase() : "power1", type = (m && m[2]) || "out", args = m && m[3] ? m[3].split(",").map(Number) : [];
  if (fam === "steps") {
    const n = Math.max(1, args[0] || 1), max = 1 - 1e-8;
    f = (p) => (((n + 1) * Math.min(max, Math.max(0, p))) | 0) / n;
  } else if (fam === "back") {
    const o = backOut(args[0] ?? 1.70158);
    f = type === "out" ? o : type === "in" ? (p) => 1 - o(1 - p) : fromOut(o);
  } else if (fam === "elastic") f = elastic(type === "inOut" ? undefined : type, args[0] ?? 1, args[1]);
  else f = (FAM[fam] || FAM.power1)[type] || FAM.power1.out;
  easeCache.set(key, f);
  return f;
}

// ── Рисование ──
// Единицы: box.x, box.w — доли ширины кадра, box.y, box.h — доли высоты; размеры шрифта, скругления, обводки, тени,
// размытия — доли ширины кадра (как size у субтитров). rot — градусы. У ребёнка группы box — от левого верхнего угла группы.
// Свойства элемента «плоские»: box и style сливаются с x/y/scale/sx/sy/rot/opacity/blur/clip — их и меняют анимации (1.4).
export const EL_BASE = { x: 0.5, y: 0.5, w: 0, h: 0, ax: 0.5, ay: 0.5, scale: 1, sx: 1, sy: 1, rot: 0, opacity: 1, blur: 0 };
export const STYLE_DEFAULT = {
  text: { text: "", font: "Montserrat", size: 0.06, color: "#ffffff", align: "center", valign: "middle", lh: 1.15, ls: 0, stroke: 0, strokeColor: "#000000", italic: false },
  shape: { shape: "rect", fill: "#ffffff", stroke: 0, strokeColor: "#000000", radius: 0, draw: 1, bend: 0, head: false, dash: false, glow: 0, glowColor: "#ffd60a" },
  image: { src: "", fit: "cover", radius: 0, iscale: 1, ix: 0, iy: 0, mask: null, chroma: null },
  // маска видео (как в CapCut Pro): видно только то, что внутри фигуры; вокруг — fill (fill2 — градиент вниз) или картинка src
  vmask: { shape: "rect", rot: 0, feather: 0.06, round: 0.12, invert: false, fill: null, fill2: null, src: "" },
  video: { src: "", from: 0, volume: 0, fadeIn: 0, fadeOut: 0, fit: "cover", radius: 0, iscale: 1, ix: 0, iy: 0, mask: null, chroma: null },   // src — ключ медиа, from — секунда исходника в начале
  group: { overflow: "visible", radius: 0 },
  title: { text: "" },   // титр: стиль — как у субтитров (TEXT_DEFAULT, SUB_DEFAULT), рисует движок субтитров; место — box.x, box.y
};
// shadow: { x, y, blur, color } — доли ширины кадра; clip: { l, t, r, b } — срез с каждой стороны, доли своего box
export function baseProps(el) {
  return { ...EL_BASE, ...(STYLE_DEFAULT[el.kind] || {}), ...(el.box || {}), ...(el.style || {}), clip: { l: 0, t: 0, r: 0, b: 0, ...((el.style && el.style.clip) || {}) } };
}

// матрицы 2D: [a, b, c, d, e, f] как у canvas setTransform
const mul = (m, n) => [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3], m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]];
const apply = (m, x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
const ID = [1, 0, 0, 1, 0, 0];

// дерево сцены (дети по parent, порядок — как в elements): кэш на объект сцены
const treeCache = new WeakMap();
function treeOf(sc) {
  let t = treeCache.get(sc);
  if (t && t.list.length === sc.elements.length && t.list.every((e, i) => e === sc.elements[i])) return t;   // элемент заменили (правка) — дерево заново
  const kids = new Map(), roots = [], ids = new Set(sc.elements.map((e) => e.id));
  for (const e of sc.elements) { if (e.parent && ids.has(e.parent)) { if (!kids.has(e.parent)) kids.set(e.parent, []); kids.get(e.parent).push(e); } else roots.push(e); }
  t = { list: [...sc.elements], kids, roots };
  treeCache.set(sc, t);
  return t;
}

// размеры элемента в пикселях кадра и его собственная матрица (от точки опоры)
function geom(p, W, H, parentM) {
  const w = p.w * W, h = p.h * H, r = (p.rot * Math.PI) / 180, c = Math.cos(r), s = Math.sin(r), kx = p.scale * p.sx, ky = p.scale * p.sy;
  const m = mul(parentM, [c * kx, s * kx, -s * ky, c * ky, p.x * W, p.y * H]);
  return { w, h, m, x0: -p.ax * w, y0: -p.ay * h };   // x0, y0 — левый верхний угол box в своих координатах
}

// ─ текст: строки по ширине box (или по \n), буквы с разрядкой ls (доля размера) рисуются по одной — одинаково в Safari и node
function textLayout(ctx, p, W, wMax) {
  const px = p.size * W, font = `${p.italic ? "italic " : ""}${px}px "${p.font}", sans-serif`;
  ctx.font = font;
  const sp = (p.ls || 0) * px, width = (s) => ctx.measureText(s).width + sp * Math.max(0, [...s].length - 1);
  const rows = [];
  for (const para of String(p.text ?? "").split("\n")) {
    const words = para.split(/\s+/).filter(Boolean);
    if (!words.length) { rows.push(""); continue; }
    let cur = words[0];
    for (const w of words.slice(1)) { const nx = cur + " " + w; if (wMax > 0 && width(nx) > wMax) { rows.push(cur); cur = w; } else cur = nx; }
    rows.push(cur);
  }
  return { font, px, sp, rows, widths: rows.map(width), lineH: px * p.lh };
}
function drawText(ctx, p, g, W) {
  const L = textLayout(ctx, p, W, g.w), total = L.lineH * L.rows.length;
  const top = p.valign === "top" ? g.y0 : p.valign === "bottom" ? g.y0 + g.h - total : g.y0 + (g.h - total) / 2;
  ctx.textBaseline = "middle"; ctx.textAlign = "left"; ctx.lineJoin = "round";
  L.rows.forEach((row, i) => {
    const rw = L.widths[i], y = top + L.lineH * (i + 0.5);
    let x = p.align === "left" ? g.x0 : p.align === "right" ? g.x0 + g.w - rw : g.x0 + (g.w - rw) / 2;
    const run = (fn) => { if (!L.sp) { fn(row, x); return; } let xx = x; for (const ch of row) { fn(ch, xx); xx += ctx.measureText(ch).width + L.sp; } };
    if (p.stroke > 0) { ctx.lineWidth = p.stroke * W * 2; ctx.strokeStyle = p.strokeColor; run((s, xx) => ctx.strokeText(s, xx, y)); ctx.shadowColor = "transparent"; }
    ctx.fillStyle = paint(ctx, p.color, g); run((s, xx) => ctx.fillText(s, xx, y));
  });
}
// заливка: цвет или градиент { type: "linear"|"radial", angle (градусы), stops: [[0, "#fff"], [1, "#000"]] } по box
function paint(ctx, f, g) {
  if (!f || typeof f === "string") return f || "transparent";
  const cx = g.x0 + g.w / 2, cy = g.y0 + g.h / 2;
  let gr;
  if (f.type === "radial") gr = ctx.createRadialGradient(cx, cy, 0, cx, cy, Math.max(g.w, g.h) / 2);
  else { const a = ((f.angle ?? 180) - 90) * Math.PI / 180, dx = Math.cos(a), dy = Math.sin(a), r = (Math.abs(g.w * dx) + Math.abs(g.h * dy)) / 2; gr = ctx.createLinearGradient(cx - dx * r, cy - dy * r, cx + dx * r, cy + dy * r); }
  for (const [o, c] of f.stops || []) gr.addColorStop(Math.min(1, Math.max(0, o)), c);
  return gr;
}
// радиальная заливка и «мягкое пятно» — по форме box (эллипс): градиент в круге радиуса 1, растянутом на box.
// soft: { type: "soft", color, soft (0…1 — мягкость края) } — та же формула, что у облака (subs.mjs drawClouds)
function softStops(f) {
  const c = parseColor(f.color || "#000000") || [0, 0, 0, 1], core = Math.min(0.95, Math.max(0, 1 - (f.soft ?? 0.6))) * 0.9, st = [];
  const A = f.a ?? 1, rgba = (al) => `rgba(${c[0]},${c[1]},${c[2]},${al * c[3] * A})`;   // a — плотность пятна
  if (core > 0) st.push([0, rgba(1)]);
  for (let n = 0; n <= 8; n++) { const u = n / 8; st.push([core + (1 - core) * u, rgba(Math.pow(Math.cos(u * Math.PI / 2), 2))]); }
  return st;
}
function fillBox(ctx, f, g) {
  if (f && typeof f === "object" && (f.type === "radial" || f.type === "soft")) {
    ctx.save(); ctx.translate(g.x0 + g.w / 2, g.y0 + g.h / 2); ctx.scale(Math.max(1e-6, Math.abs(g.w) / 2), Math.max(1e-6, Math.abs(g.h) / 2));
    const gr = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
    for (const [o, c] of f.type === "soft" ? softStops(f) : f.stops || []) gr.addColorStop(Math.min(1, Math.max(0, o)), c);
    ctx.fillStyle = gr; ctx.fill(); ctx.restore();
  } else { ctx.fillStyle = paint(ctx, f, g); ctx.fill(); }
}
function roundRect(ctx, x, y, w, h, r) {
  r = Math.max(0, Math.min(r, Math.abs(w) / 2, Math.abs(h) / 2));
  ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}
// готовые ломаные (доли box): галочка, крестик, стрелка
export const PATHS = { check: [[0.08, 0.55], [0.38, 0.85], [0.92, 0.15]], cross: [[0.1, 0.1], [0.9, 0.9], null, [0.9, 0.1], [0.1, 0.9]], arrow: [[0.05, 0.5], [0.95, 0.5], null, [0.65, 0.2], [0.95, 0.5], [0.65, 0.8]] };
// длина контура (для прорисовки draw 0…1)
function shapeLen(p, g) {
  const a = Math.abs(g.w) / 2, b = Math.abs(g.h) / 2;
  if (p.shape === "ellipse") return Math.PI * (3 * (a + b) - Math.sqrt((3 * a + b) * (a + 3 * b)));
  if (p.shape === "line") return Math.abs(g.w);
  const pts = p.points || PATHS[p.shape];
  if (pts) { let L = 0; for (let i = 1; i < pts.length; i++) if (pts[i] && pts[i - 1]) L += Math.hypot((pts[i][0] - pts[i - 1][0]) * g.w, (pts[i][1] - pts[i - 1][1]) * g.h); return L; }
  return 2 * (Math.abs(g.w) + Math.abs(g.h));
}
// линия (как у наложений-фигур): по середине box слева направо, bend — изгиб (доля высоты box), прорисовка draw — путь до этой доли,
// head — залитый наконечник на кончике, dash — пунктир, glow — свечение цветом glowColor
function drawLine(ctx, p, g, W) {
  const b = p.bend || 0, n = b ? 64 : 1, pts = [];
  for (let i = 0; i <= n; i++) { const u = i / n; pts.push([g.x0 + u * g.w, g.y0 + g.h / 2 + (b / 2 - b * 4 * u * (1 - u)) * g.h]); }
  const L = [0]; for (let i = 1; i < pts.length; i++) L.push(L[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  const stop = L[L.length - 1] * Math.max(0, Math.min(1, p.draw ?? 1)), path = [pts[0]];
  if (stop <= 1e-6) return;
  for (let i = 1; i < pts.length; i++) {
    if (L[i] <= stop) { path.push(pts[i]); continue; }
    const k = (stop - L[i - 1]) / Math.max(1e-6, L[i] - L[i - 1]); path.push([pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * k, pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * k]); break;
  }
  const lw = Math.max(1, (p.stroke || 0.01) * W), col = typeof p.strokeColor === "string" ? p.strokeColor : "#ffffff";
  ctx.lineCap = "round"; ctx.lineJoin = "round"; ctx.strokeStyle = col; ctx.fillStyle = col; ctx.lineWidth = lw;
  if (p.glow > 0) { ctx.shadowColor = p.glowColor || "#ffd60a"; ctx.shadowBlur = lw * 3 * p.glow; ctx.shadowOffsetX = ctx.shadowOffsetY = 0; }
  if (p.dash) ctx.setLineDash([lw * 2.5, lw * 2]);
  const stroke = () => { ctx.beginPath(); ctx.moveTo(path[0][0], path[0][1]); for (const q of path.slice(1)) ctx.lineTo(q[0], q[1]); ctx.stroke(); };
  stroke(); if (p.glow > 0) stroke();
  if (p.head && path.length > 1) {
    const [x1, y1] = path[path.length - 1], [x0, y0] = path[Math.max(0, path.length - 3)], a = Math.atan2(y1 - y0, x1 - x0), hs = lw * 3.2;
    ctx.setLineDash([]); ctx.beginPath();
    ctx.moveTo(x1 + Math.cos(a) * hs * 0.4, y1 + Math.sin(a) * hs * 0.4); ctx.lineTo(x1 + Math.cos(a + 2.5) * hs, y1 + Math.sin(a + 2.5) * hs); ctx.lineTo(x1 + Math.cos(a - 2.5) * hs, y1 + Math.sin(a - 2.5) * hs);
    ctx.closePath(); ctx.fill();
  }
  ctx.setLineDash([]);
}
function drawShape(ctx, p, g, W) {
  if (p.shape === "line") { drawLine(ctx, p, g, W); return; }
  ctx.beginPath();
  const pts = p.points || PATHS[p.shape];   // shape "path" + points [[x, y] | null (разрыв), …] в долях box; closed — замкнуть
  if (p.shape === "ellipse") ctx.ellipse(g.x0 + g.w / 2, g.y0 + g.h / 2, Math.abs(g.w) / 2, Math.abs(g.h) / 2, 0, -Math.PI / 2, Math.PI * 1.5);   // контур от верхней точки — так «рисуется» обводка
  else if (p.shape === "line") { ctx.moveTo(g.x0, g.y0 + g.h / 2); ctx.lineTo(g.x0 + g.w, g.y0 + g.h / 2); }
  else if (pts) { let mv = true; for (const q of pts) { if (!q) { mv = true; continue; } const x = g.x0 + q[0] * g.w, y = g.y0 + q[1] * g.h; if (mv) ctx.moveTo(x, y); else ctx.lineTo(x, y); mv = false; } if (p.closed) ctx.closePath(); }
  else roundRect(ctx, g.x0, g.y0, g.w, g.h, p.radius * W);
  const open = p.shape === "line" || (pts && !p.closed);
  if (!open && p.fill) { fillBox(ctx, p.fill, g); ctx.shadowColor = "transparent"; }
  if (p.stroke > 0 && p.draw > 0) {
    ctx.lineWidth = p.stroke * W; ctx.strokeStyle = paint(ctx, p.strokeColor, g); ctx.lineCap = "round"; ctx.lineJoin = "round";
    if (p.draw < 1) { const L = shapeLen(p, g); ctx.setLineDash([L * p.draw, L + 1]); }   // линия «рисуется»: видна доля draw контура
    ctx.stroke(); ctx.setLineDash([]);
  }
}
// картинка/кадр видео в рамке box: fit cover/contain/fill, внутри рамки — свой наезд iscale и сдвиг ix, iy (доли рамки)
// картинка или кадр видео; хромакей (chroma) и маска (mask: фигура, растушёвка… — как у наложений, в долях рамки) —
// тем же кодом, что у наложений, на своём холсте размером с рамку на экране
// место картинки в рамке (как drawImage): [x, y, w, h] в точках холста до g.m
function imgRect(p, g, iw, ih) {
  let k = p.fit === "contain" ? Math.min(g.w / iw, g.h / ih) : Math.max(g.w / iw, g.h / ih), dw = iw * k, dh = ih * k;
  if (p.fit === "fill") { dw = g.w; dh = g.h; }
  dw *= p.iscale; dh *= p.iscale;
  return [g.x0 + (g.w - dw) / 2 + p.ix * g.w, g.y0 + (g.h - dh) / 2 + p.iy * g.h, dw, dh];
}
// «Вырезать человека» (style.cut): матрица исходник (u, v ∈ 0…1) → кадр (доли): X = a·u + c·v + e, Y = b·u + d·v + f
// (то же место, что у drawImage). Превью (gl.js) и сборщик (render.py) рисуют по ней один и тот же проход.
export function cutMatrix(p, g, iw, ih, W, H) {
  const [x, y, w, h] = imgRect(p, g, iw || 1, ih || 1), [a, b, c, d, e, f] = g.m;
  return [a * w / W, b * w / H, c * h / W, d * h / H, (a * x + c * y + e) / W, (b * x + d * y + f) / H];
}
function drawImage(ctx, p, g, W, src, mk) {
  if (!src) return;
  const iw = src.width || src.videoWidth, ih = src.height || src.videoHeight;
  if (!iw || !ih) return;
  const m = p.mask && p.mask.shape && p.mask.shape !== "none" ? p.mask : null, ck = p.chroma && p.chroma.on !== false ? p.chroma : null;
  if ((m || ck) && mk) {
    const T = ctx.getTransform ? ctx.getTransform() : { a: 1, b: 0 }, k = Math.hypot(T.a, T.b) || 1;
    const ow = Math.max(1, Math.round(Math.abs(g.w) * k)), oh = Math.max(1, Math.round(Math.abs(g.h) * k));
    let img = src;
    if (ck) { const c = mk(ow, oh); chromaKey(c.getContext("2d", { willReadFrequently: true }), src, ow, oh, ck); img = c; }
    const c = mk(ow, oh), x = c.getContext("2d");
    drawImage(x, { ...p, mask: null, chroma: null }, { x0: 0, y0: 0, w: ow, h: oh }, W * k, img, null);   // radius — доля ширины кадра: W·k — тот же размер в пикселях холста
    if (m) { x.globalCompositeOperation = "destination-out"; drawMaskCached(x, ow, oh, m, mk); x.globalCompositeOperation = "source-over"; }
    ctx.drawImage(c, g.x0, g.y0, g.w, g.h);
    return;
  }
  ctx.save();
  roundRect(ctx, g.x0, g.y0, g.w, g.h, p.radius * W); ctx.clip();
  const [rx, ry, dw, dh] = imgRect(p, g, iw, ih);
  ctx.drawImage(src, rx, ry, dw, dh);
  ctx.restore();
}

// срез по сторонам box: только заданные стороны режут (иначе толстая линия или выносной элемент не обрезаются сверху и снизу)
function clipRect(cx, p, g) {
  const B = 1e5, c = p.clip, x0 = Math.min(g.x0, g.x0 + g.w), y0 = Math.min(g.y0, g.y0 + g.h), w = Math.abs(g.w), h = Math.abs(g.h);
  const l = c.l ? x0 + c.l * w : -B, r = c.r ? x0 + w * (1 - c.r) : B, t = c.t ? y0 + c.t * h : -B, b = c.b ? y0 + h * (1 - c.b) : B;
  cx.beginPath(); cx.rect(l, t, Math.max(0, r - l), Math.max(0, b - t));
}
// Размытие слоя: три прохода «ящиком» ≈ гаусс σ (как CSS blur(σ)), по предумноженной альфе — одинаково везде (свой код, не ctx.filter)
export function boxBlur(data, w, h, sigma) {
  if (sigma < 0.3) return;
  const r = Math.max(1, Math.round((Math.sqrt(12 * sigma * sigma / 3 + 1) - 1) / 2)), n = w * h;
  const ch = [new Float32Array(n), new Float32Array(n), new Float32Array(n), new Float32Array(n)], tmp = new Float32Array(Math.max(w, h));
  for (let i = 0; i < n; i++) { const a = data[i * 4 + 3] / 255; ch[0][i] = data[i * 4] * a; ch[1][i] = data[i * 4 + 1] * a; ch[2][i] = data[i * 4 + 2] * a; ch[3][i] = data[i * 4 + 3]; }
  const pass = (A, len, cnt, step, stride) => {
    for (let k = 0; k < cnt; k++) {
      const o = k * stride; let s = 0;
      for (let j = -r; j <= r; j++) s += A[o + Math.min(len - 1, Math.max(0, j)) * step];
      for (let j = 0; j < len; j++) { tmp[j] = s / (2 * r + 1); s += A[o + Math.min(len - 1, j + r + 1) * step] - A[o + Math.max(0, j - r) * step]; }
      for (let j = 0; j < len; j++) A[o + j * step] = tmp[j];
    }
  };
  for (const A of ch) for (let it = 0; it < 3; it++) { pass(A, w, h, 1, w); pass(A, h, w, w, 1); }
  for (let i = 0; i < n; i++) { const a = ch[3][i]; data[i * 4 + 3] = a; const k = a > 0 ? 255 / a : 0; data[i * 4] = ch[0][i] * k; data[i * 4 + 1] = ch[1][i] * k; data[i * 4 + 2] = ch[2][i] * k; }
}

// Рисует сцену в момент t (секунды ролика) на ctx W×H.
// env: { res — resolveScene(P) (пересчитывать при правке монтажа), img(key) — картинка или кадр видео,
//        mk(w, h) — новый холст (OffscreenCanvas / createCanvas) для размытия и прозрачности групп,
//        top — только элементы top: true (над титрами) / false (между облаками и субтитрами) / не задан — все }
export function drawScene(ctx, W, H, t, P, env) {
  const sc = P.scene;
  if (!sc || !sc.elements || !sc.elements.length) return false;
  const res = env.res || resolveScene(P), tree = treeOf(sc);
  const live = (el) => { const r = res.els.get(el.id); return r && r.from != null && r.to != null && t >= r.from && t < r.to; };
  const propsOf = (el) => animate(baseProps(el), res.byTarget.get(el.id), t);
  // границы элемента с детьми на кадре (для слоя размытия)
  const bounds = (el, p, M, acc) => {
    const g = geom(p, W, H, M), pad = Math.max(p.stroke || 0, 0) * W + (p.shadow ? (Math.abs(p.shadow.x || 0) + Math.abs(p.shadow.y || 0) + 2 * (p.shadow.blur || 0)) * W : 0) + (p.size && el.kind === "text" ? p.size * W : 0);
    for (const [x, y] of [[g.x0 - pad, g.y0 - pad], [g.x0 + g.w + pad, g.y0 - pad], [g.x0 - pad, g.y0 + g.h + pad], [g.x0 + g.w + pad, g.y0 + g.h + pad]]) { const [X, Y] = apply(g.m, x, y); acc[0] = Math.min(acc[0], X); acc[1] = Math.min(acc[1], Y); acc[2] = Math.max(acc[2], X); acc[3] = Math.max(acc[3], Y); }
    const cm = mul(g.m, [1, 0, 0, 1, g.x0, g.y0]);
    for (const k of tree.kids.get(el.id) || []) if (live(k)) bounds(k, propsOf(k), cm, acc);
    return acc;
  };
  const drawEl = (cx, el, M, alpha, layer) => {
    const p = propsOf(el), a = alpha * Math.max(0, Math.min(1, p.opacity));
    if (a <= 0.001 || p.scale === 0) return;
    const kids = (tree.kids.get(el.id) || []).filter(live);
    // размытие (и прозрачность группы из нескольких детей) — через отдельный слой
    if (!layer && (p.blur > 0 || (el.kind === "group" && a < 1 && kids.length > 1))) {
      const b = bounds(el, p, M, [Infinity, Infinity, -Infinity, -Infinity]), sig = p.blur * W, m = Math.ceil(sig * 3);
      const x0 = Math.max(0, Math.floor(b[0] - m)), y0 = Math.max(0, Math.floor(b[1] - m)), x1 = Math.min(W, Math.ceil(b[2] + m)), y1 = Math.min(H, Math.ceil(b[3] + m));
      if (x1 <= x0 || y1 <= y0) return;
      const k = sig > 6 ? Math.max(0.05, 6 / sig) : 1, lw = Math.max(1, Math.ceil((x1 - x0) * k)), lh = Math.max(1, Math.ceil((y1 - y0) * k));   // сильное размытие — в уменьшенном слое
      const lc = env.mk(lw, lh), lx = lc.getContext("2d");
      drawEl(lx, el, mul([k, 0, 0, k, -x0 * k, -y0 * k], M), 1, true);
      if (sig > 0) { const d = lx.getImageData(0, 0, lw, lh); boxBlur(d.data, lw, lh, sig * k); lx.putImageData(d, 0, 0); }
      cx.save(); cx.setTransform(1, 0, 0, 1, 0, 0); cx.globalAlpha = a; cx.imageSmoothingEnabled = true; cx.drawImage(lc, x0, y0, (lw / k), (lh / k)); cx.restore();
      return;
    }
    if (el.kind === "vmask") {   // маска видео — тем же кодом, что маски дорожки (растушёвка, фон, «наоборот»), в кадре клипа
      const xf = xfOf(el), m = { shape: p.shape, x: p.x, y: p.y, w: p.w || MASK_DEFAULT.w, h: p.h || MASK_DEFAULT.h, rot: p.rot, feather: p.feather, round: p.round, invert: !!p.invert,
        ...(p.fill ? { fill: p.fill } : {}), ...(p.fill2 ? { fill2: p.fill2 } : {}), ...(xf ? { xf: { x: +xf.x.toFixed(5), y: +xf.y.toFixed(5), s: +xf.s.toFixed(5), rot: +xf.rot.toFixed(3) } } : {}) };
      const img = p.src && env.img ? env.img(p.src, el) : null;
      cx.save(); cx.setTransform(...base); cx.globalAlpha = a;
      drawMaskCached(cx, W, H, m, env.mk, () => img); cx.restore();
      return;
    }
    if (el.kind === "title") {   // титр — движком субтитров: его стиль, его появление/уход; место, размер, поворот, прозрачность — от сцены
      const r = res.els.get(el.id), { x, y, w, h, ax, ay, scale, sx, sy, blur, clip, under, top, ...st } = p;
      const lines = textLines([{ text: p.text, start: r.from, end: r.to === Infinity ? 1e9 : r.to, style: { ...st, x, y, size: (st.size ?? TEXT_DEFAULT.size) * scale, opacity: a } }]);
      cx.save(); cx.setTransform(...M); cx.globalAlpha = 1; drawSubs(cx, W, H, t, lines, {}); cx.restore();
      return;
    }
    const g = geom(p, W, H, M), da = layer ? alpha : a;   // в своём слое элемент и дети рисуются в полную силу, прозрачность — при наложении слоя
    cx.save();
    cx.setTransform(...g.m);
    if (p.clip.l || p.clip.t || p.clip.r || p.clip.b) { clipRect(cx, p, g); cx.clip(); }   // срез (шторка, жалюзи): по своему box
    cx.globalAlpha = da;
    if (p.shadow && el.kind !== "group") { cx.shadowColor = p.shadow.color || "rgba(0,0,0,0.5)"; cx.shadowBlur = (p.shadow.blur || 0) * W * 2; cx.shadowOffsetX = (p.shadow.x || 0) * W; cx.shadowOffsetY = (p.shadow.y || 0) * W; }
    if (el.kind === "text") drawText(cx, p, g, W);
    else if (el.kind === "shape") drawShape(cx, p, g, W);
    else if (el.kind === "video" && p.cut && env.cut) env.cut(el, (iw, ih) => cutMatrix(p, g, iw, ih, W, H), da);   // вырезанный человек — в видео, до цвета (gl.js FS_CUT / render.py cut_layers)
    else if (el.kind === "image" || el.kind === "video") drawImage(cx, p, g, W, env.img && env.img(p.src, el), env.mk);
    cx.restore();
    if (kids.length) {
      const cm = mul(g.m, [1, 0, 0, 1, g.x0, g.y0]), cut = p.clip.l || p.clip.t || p.clip.r || p.clip.b, hide = p.overflow === "hidden";
      if (cut || hide) { cx.save(); cx.setTransform(...g.m); }
      if (cut) { clipRect(cx, p, g); cx.clip(); }
      if (hide) { roundRect(cx, g.x0, g.y0, g.w, g.h, (p.radius || 0) * W); cx.clip(); }   // overflow: "hidden" — дети только внутри box (блик по карточке)
      for (const k of kids) drawEl(cx, k, cm, da, false);
      if (cut || hide) cx.restore();
    }
  };
  ctx.save();
  let any = false;
  const T = ctx.getTransform ? ctx.getTransform() : null, base = T ? [T.a, T.b, T.c, T.d, T.e, T.f] : ID;
  const xfOf = (el) => followXf(P, el, t), rootM = (el) => (el.kind === "vmask" ? base : followM(P, el, t, W, H, base));   // внешний сдвиг холста (полоса кадра) сохраняется
  // проходы: under — слой «с видео» (там, где наложения: под переходами и эффектами «под текст»); иначе — текстовый слой (top — над титрами)
  // only — только эти корни (слой смешивания); иначе элементы со смешиванием (style.blend) пропускаются: их рисует слой режима
  const isBlend = (el) => !!(el.style && ((el.style.blend && el.style.blend !== "normal") || el.style.behind));   // смешивание и «за человеком» — свои слои
  const pass = (el) => (env.only ? env.only.has(el.id) : !isBlend(el) && (env.under === true ? !!el.under : (env.under === false ? !el.under : true) && (env.top == null || !!el.top === env.top)));
  for (const el of tree.roots) if (live(el) && pass(el)) { drawEl(ctx, el, rootM(el), 1, false); any = true; }
  ctx.restore();
  return any;
}

// ── Анимации: { target, prop, from?, to, at?, dur, ease, repeat?, yoyo? } ──
// prop — любое свойство элемента: x y w h scale sx sy rot opacity blur, "clip.l" (t r b), size, ls, radius, stroke, iscale ix iy,
// цвета (color, fill, strokeColor — "#rrggbb"/"#rgb"/rgb()/rgba()), "shadow.blur" и т.п.; не число и не цвет (text, font) —
// меняется скачком в начале. Порядок как у GSAP: анимации одного свойства идут по времени, следующая начинается с того,
// где остановилась прошлая; у первой с from значение from держится и до её начала (элемент «ждёт» своего выхода).
// repeat — повторов (−1 — до конца жизни элемента), yoyo — каждый второй повтор назад.
function parseColor(c) {
  if (typeof c !== "string") return null;
  let m = c.match(/^#([0-9a-f]{3,8})$/i);
  if (m) { let h = m[1]; if (h.length <= 4) h = [...h].map((x) => x + x).join(""); const n = (i) => parseInt(h.slice(i, i + 2), 16); return [n(0), n(2), n(4), h.length >= 8 ? n(6) / 255 : 1]; }
  m = c.match(/^rgba?\(([^)]+)\)$/i);
  if (m) { const v = m[1].split(/[\s,/]+/).filter(Boolean).map(Number); return [v[0], v[1], v[2], v[3] ?? 1]; }
  return null;
}
const mix = (a, b, k) => {
  if (typeof a === "number" && typeof b === "number") return a + (b - a) * k;
  const ca = parseColor(a), cb = parseColor(b);
  if (ca && cb) { const v = ca.map((x, i) => x + (cb[i] - x) * k); return `rgba(${Math.round(v[0])},${Math.round(v[1])},${Math.round(v[2])},${+v[3].toFixed(4)})`; }
  return k > 0 ? b : a;   // не число и не цвет — скачком
};
const getP = (o, path) => path.split(".").reduce((x, k) => (x == null ? x : x[k]), o);
function setP(o, path, v) {
  const ks = path.split("."), last = ks.pop();
  let x = o;
  for (const k of ks) { x[k] = x[k] && typeof x[k] === "object" ? { ...x[k] } : {}; x = x[k]; }
  x[last] = v;
}
// прогресс 0…1 анимации в момент t (с повторами и yoyo); null — ещё не началась
export function animProgress(a, t) {
  if (t < a.t0) return null;
  const dur = Math.max(0, a.dur ?? 0.5), f = easeFn(a.ease);
  if (dur <= 0 || t >= a.t1) { const n = a.repeat < 0 ? 0 : (a.repeat | 0) + 1, back = a.yoyo && n % 2 === 0; return a.t1 === Infinity ? f(1) : back ? f(0) : f(1); }
  const k = (t - a.t0) / dur, i = Math.floor(k), u = k - i;
  return f(a.yoyo && i % 2 === 1 ? 1 - u : u);
}
// Слои движения: обычная анимация задаёт значение; op "add" — прибавляет к нему (как «+=» у GSAP), op "mul" — умножает.
// Сначала все обычные (по порядку времени), потом add/mul — так появление, уход и цикл складываются с базой и ключами.
function animValue(a, t, cur, first) {   // значение анимации в t; undefined — не трогать
  if (a.keys && a.keys.length) {
    const ks = a.keys;
    if (t < a.t0) return first ? ks[0].v : undefined;
    const tau = Math.min(t - a.t0, ks[ks.length - 1].t), ys = ks.map((k) => k.v);
    if (ys.every((v) => typeof v === "number")) return curveAt(ks.map((k) => k.t), ys, tau, ks.map((k) => k.curve), keyEases(ks));
    let i = 0; while (i < ks.length - 1 && tau >= ks[i + 1].t) i++; return ys[i];
  }
  const k = animProgress(a, t);
  if (k == null) return first && a.from !== undefined ? a.from : undefined;
  return mix(a.from !== undefined ? a.from : cur, a.to, k);
}
export function animate(p, list, t) {
  if (!list || !list.length) return p;
  const out = { ...p }, seen = new Set(), mods = [];
  for (const a of list) {
    if (a.op === "add" || a.op === "mul") { mods.push(a); continue; }
    const first = !seen.has(a.prop); seen.add(a.prop);
    const v = animValue(a, t, getP(out, a.prop), first);
    if (v !== undefined) setP(out, a.prop, v);
  }
  const seenM = new Set();
  for (const a of mods) {
    const key = a.op + a.prop, first = !seenM.has(key); seenM.add(key);
    const v = animValue(a, t, a.op === "mul" ? 1 : 0, first), cur = getP(out, a.prop);
    if (typeof v === "number" && typeof cur === "number") setP(out, a.prop, a.op === "mul" ? cur * v : cur + v);
  }
  return out;
}

// ── Выбор на экране (ручная правка) ──
// Геометрия всех живых элементов в момент t: Map id → { el, p, m, w, h, x0, y0, quad: 4 угла на кадре, parent, depth },
// порядок Map — порядок рисования (сверху — последние). Текст без высоты получает высоту строк.
export function sceneGeo(P, W, H, t, res) {
  const sc = P.scene, out = new Map();
  if (!sc || !sc.elements || !sc.elements.length) return out;
  res = res || resolveScene(P);
  const tree = treeOf(sc);
  const live = (el) => { const r = res.els.get(el.id); return r && r.from != null && r.to != null && t >= r.from && t < r.to; };
  const walk = (el, M, depth) => {
    const p = animate(baseProps(el), res.byTarget.get(el.id), t);
    if (el.kind === "text" && !p.h) { const rows = String(p.text ?? "").split("\n").length; p.h = (p.size * W * p.lh * rows) / H; }
    if (el.kind === "title") { const st = normStyle({ ...TEXT_DEFAULT, ...el.style }), rows = String(p.text ?? "").split("\n").length; p.w = p.w || st.wrap; p.h = p.h || (st.size * p.scale * W * st.lh * rows) / H; }
    const g = geom(p, W, H, M);
    const quad = [[g.x0, g.y0], [g.x0 + g.w, g.y0], [g.x0 + g.w, g.y0 + g.h], [g.x0, g.y0 + g.h]].map(([x, y]) => apply(g.m, x, y));
    out.set(el.id, { el, p, ...g, quad, parent: el.parent || null, depth });
    const cm = mul(g.m, [1, 0, 0, 1, g.x0, g.y0]);
    for (const k of tree.kids.get(el.id) || []) if (live(k)) walk(k, cm, depth + 1);
  };
  for (const el of tree.roots) if (live(el)) { const M = followM(P, el, t, W, H, ID); walk(el, M, 0); if (M !== ID) out.get(el.id).rm = M; }
  return out;
}
// точка внутри элемента (по его повёрнутой рамке, с запасом pad пикселей — палец толще курсора)
function inside(g, x, y, pad) {
  const [a, b, c, d, e, f] = g.m, det = a * d - b * c;
  if (!det) return false;
  const lx = (d * (x - e) - c * (y - f)) / det, ly = (-b * (x - e) + a * (y - f)) / det, k = Math.hypot(a, b) || 1;
  const pp = pad / k;
  return lx >= Math.min(g.x0, g.x0 + g.w) - pp && lx <= Math.max(g.x0, g.x0 + g.w) + pp && ly >= Math.min(g.y0, g.y0 + g.h) - pp && ly <= Math.max(g.y0, g.y0 + g.h) + pp;
}
// Касание в точке x, y (пиксели кадра): id элемента или null. Первое касание выбирает корневую группу,
// повторное по уже выбранному — следующий уровень вглубь (как в Figma); выбранный самый глубокий остаётся.
export function sceneHit(geo, x, y, selId, pad = 0) {
  const list = [...geo.values()].reverse();
  let hit = list.find((g) => g.el.kind !== "group" && inside(g, x, y, 0)) || list.find((g) => inside(g, x, y, pad));
  if (!hit) return null;
  const chain = [];
  for (let g = hit; g; g = g.parent ? geo.get(g.parent) : null) chain.unshift(g.el.id);
  const i = chain.indexOf(selId);
  return i < 0 ? chain[0] : chain[Math.min(chain.length - 1, i + 1)];
}
export const sceneQuad = (geo, id) => (geo.get(id) || {}).quad || null;

// ── Правка руками: базовое значение и анимации меняются вместе ──
// Сдвиг/размер/поворот рукой меняет базовое значение свойства, а у анимаций того же свойства — from и to той же функцией,
// так что движение сохраняется целиком (сдвинули карточку — она и выезжает в новое место).
const BOX_KEYS = new Set(["x", "y", "w", "h", "ax", "ay"]);
export function setBase(el, prop, v) {
  if (BOX_KEYS.has(prop)) { el.box = { ...(el.box || {}), [prop]: v }; return; }
  el.style = { ...(el.style || {}) }; setP(el.style, prop, v);
}
export function shiftProp(sc, id, prop, f) {
  const el = sc.elements.find((e) => e.id === id);
  if (!el) return;
  setBase(el, prop, f(getP(baseProps(el), prop)));
  for (const a of sc.anims || []) if (a.target === id && a.prop === prop) {
    if (typeof a.from === "number") a.from = f(a.from);
    if (typeof a.to === "number") a.to = f(a.to);
  }
}
// ── Ключи ◆ у любого элемента (как в CapCut): анимация свойства с keys (t — от начала элемента). Есть ключи у свойства —
// правка в месте линии меняет ключ здесь (нет ключа — ставит новый); нет — правится основа (вместе с готовыми анимациями).
export const KEY_PROPS = { vmask: MASKT_KEYS, title: ["x", "y", "size", "rot", "opacity"], text: ["x", "y", "scale", "rot", "opacity"], default: ["x", "y", "scale", "rot", "opacity"] };
const KEY_EPS = 1 / 50;
export const keyAnim = (sc, id, prop) => (sc.anims || []).find((a) => a.target === id && a.prop === prop && a.keys && a.keys.length);
function keyT(P, a, t) { const r = resolveScene(P), x = r.anims.find((q) => q.id === a.id); return x ? +(t - x.t0).toFixed(3) : null; }
export function valueAt(P, id, prop, t) {
  const sc = P.scene, el = sc.elements.find((e) => e.id === id); if (!el) return undefined;
  const r = resolveScene(P);
  return getP(animate(baseProps(el), r.byTarget.get(id), t), prop);
}
function putKey(a, kt, v) {
  const i = a.keys.findIndex((k) => Math.abs(k.t - kt) < KEY_EPS);
  if (i >= 0) a.keys[i] = { ...a.keys[i], v };
  else { a.keys.push({ t: Math.max(0, kt), v }); a.keys.sort((x, y) => x.t - y.t); }
}
// ◆+ : ключи всех главных свойств элемента в момент t с текущими значениями (вид не меняется)
export function addKeys(P, id, t, newId) {
  const sc = P.scene, el = sc.elements.find((e) => e.id === id); if (!el) return 0;
  const r = resolveScene(P).els.get(id); if (!r || r.from == null || t < r.from || t >= r.to) return 0;
  let n = 0;
  for (const prop of KEY_PROPS[el.kind] || KEY_PROPS.default) {
    const v = valueAt(P, id, prop, t); if (typeof v !== "number") continue;
    let a = keyAnim(sc, id, prop);
    if (!a) { a = { id: newId(), target: id, prop, keys: [] }; (sc.anims ||= []).push(a); }   // без at — от начала элемента: едет вместе с ним
    const kt = keyT(P, a, t); if (kt == null) continue;
    putKey(a, kt, +v.toFixed(5)); n++;
  }
  return n;
}
// ◆− : убрать ключи элемента в момент t; анимация без ключей уходит
export function delKeys(P, id, t) {
  const sc = P.scene; let n = 0;
  for (const a of (sc.anims || []).filter((x) => x.target === id && x.keys)) {
    const kt = keyT(P, a, t); if (kt == null) continue;
    const k0 = a.keys.length; a.keys = a.keys.filter((k) => Math.abs(k.t - kt) >= KEY_EPS); n += k0 - a.keys.length;
  }
  sc.anims = (sc.anims || []).filter((a) => !(a.target === id && a.keys && !a.keys.length));
  return n;
}
// моменты ключей ◆ элемента (секунды ролика) — для меток на его полоске
export function keyTimes(P, id) {
  const r = resolveScene(P), out = new Set();
  for (const a of r.anims) if (a.target === id && a.keys) for (const k of a.keys) out.add(+(a.t0 + k.t).toFixed(3));
  return [...out].sort((x, y) => x - y);
}
export function keysAt(P, id, t) {
  return (P.scene?.anims || []).filter((a) => a.target === id && a.keys).some((a) => { const kt = keyT(P, a, t); return kt != null && a.keys.some((k) => Math.abs(k.t - kt) < KEY_EPS); });
}
// правка свойства в момент t: с ключами — ключ здесь; без — основа (f — от текущего значения)
export function editProp(P, id, prop, f, t) {
  const sc = P.scene, a = keyAnim(sc, id, prop);
  if (!a) { const el = sc.elements.find((e) => e.id === id), cur = el && getP(baseProps(el), prop), v = f(cur);   // готовые анимации свойства едут на ту же разницу
    return typeof v === "number" && typeof cur === "number" ? shiftProp(sc, id, prop, (x) => x + (v - cur)) : el && setBase(el, prop, v); }
  const kt = keyT(P, a, t); if (kt == null) return;
  putKey(a, kt, f(valueAt(P, id, prop, t)));
}
// снимок элемента и его анимаций (на время жеста: каждое движение пальца считается от начала жеста)
export function snapEl(sc, id) { return JSON.parse(JSON.stringify({ id, el: sc.elements.find((e) => e.id === id), anims: (sc.anims || []).filter((a) => a.target === id) })); }
export function restoreEl(sc, s) {
  const c = JSON.parse(JSON.stringify(s)), i = sc.elements.findIndex((e) => e.id === s.id);
  if (i >= 0) sc.elements[i] = c.el;
  const by = new Map(c.anims.map((a) => [a.id, a]));
  sc.anims = (sc.anims || []).map((a) => by.get(a.id) || a);
}
// сдвиг пальца (пиксели кадра) → сдвиг x, y элемента в системе его родителя (доли кадра)
export function parentDelta(geo, id, dx, dy, W, H) {
  const g = geo.get(id), pg = g && g.parent ? geo.get(g.parent) : null;
  const m = pg ? pg.m : g && g.rm;   // корень «вместе с клипом» — в кадре клипа (повёрнут, уменьшен)
  if (!m) return [dx / W, dy / H];
  const [a, b, c, d] = m, det = a * d - b * c || 1;
  return [(d * dx - c * dy) / det / W, (-b * dx + a * dy) / det / H];
}
// значение свойства из панели: число — сдвиг базы и анимаций на ту же разницу; не число (цвет, текст, шрифт) — только база
export function setProp(sc, id, prop, v) {
  const el = sc.elements.find((e) => e.id === id);
  if (!el) return;
  const cur = getP(baseProps(el), prop);
  if (typeof v === "number" && typeof cur === "number") { const d = v - cur; shiftProp(sc, id, prop, (x) => x + d); }
  else setBase(el, prop, v);
}
export const propOf = (el, prop) => getP(baseProps(el), prop);
// копия элемента с детьми и анимациями (новые id), чуть сдвинута
export function copyEl(sc, id, newId) {
  const ids = new Set([id]);
  for (let n = 0; n !== ids.size;) { n = ids.size; for (const e of sc.elements) if (e.parent && ids.has(e.parent)) ids.add(e.id); }
  const map = new Map([...ids].map((x) => [x, newId()]));
  const els = sc.elements.filter((e) => ids.has(e.id)).map((e) => ({ ...JSON.parse(JSON.stringify(e)), id: map.get(e.id), ...(e.parent && map.has(e.parent) ? { parent: map.get(e.parent) } : {}) }));
  const top = els.find((e) => e.id === map.get(id));
  top.box = { ...(top.box || {}), x: (baseProps(top).x || 0) + 0.04, y: (baseProps(top).y || 0) + 0.03 };
  const at = sc.elements.findIndex((e) => e.id === id), last = Math.max(...[...ids].map((x) => sc.elements.findIndex((e) => e.id === x)));
  sc.elements.splice(Math.max(at, last) + 1, 0, ...els);
  for (const a of (sc.anims || []).filter((a) => ids.has(a.target))) {
    const b = { ...JSON.parse(JSON.stringify(a)), id: newId(), target: map.get(a.target) };
    if (b.target === top.id && (b.prop === "x" || b.prop === "y")) { const d = b.prop === "x" ? 0.04 : 0.03; if (typeof b.from === "number") b.from += d; if (typeof b.to === "number") b.to += d; }
    sc.anims.push(b);
  }
  return map.get(id);
}

// ── Полоски на дорожке «Графика» ──
// Полоска показывает секунды (start, end), а пишет в сдвиг d опоры: тянули — опора та же (слово, клип), меняется только d.
// Так элемент, сдвинутый рукой, по-прежнему едет за словом при резке.
const shiftAt = (at, dv) => ({ ...at, d: +(((at && at.d) || 0) + dv).toFixed(3) });
export function lifeBars(P, total) {
  const sc = P.scene, res = resolveScene(P), out = [];
  for (const el of (sc && sc.elements) || []) {
    const r = res.els.get(el.id);
    if (!r || r.from == null || r.to == null || el.parent) continue;   // на дорожке — только корни; дети живут внутри группы (их время — в панели)
    const bar = { id: el.id, el };
    Object.defineProperties(bar, {
      start: { get: () => resolveScene(P).els.get(el.id).from, set(v) { const f = resolveScene(P).els.get(el.id).from; el.life = { ...(el.life || {}), from: shiftAt((el.life && el.life.from) || { t: 0 }, v - f) }; } },
      end: { get: () => Math.min(total, resolveScene(P).els.get(el.id).to), set(v) {
        const R = resolveScene(P).els.get(el.id);
        if (el.life && el.life.to) el.life = { ...el.life, to: shiftAt(el.life.to, v - Math.min(total, R.to)) };
        else el.life = { ...(el.life || {}), to: shiftAt((el.life && el.life.from) || { t: 0 }, v - R.from) };   // конца не было — от той же опоры, что начало
      } },
    });
    out.push(bar);
  }
  return out;
}
export function animBars(P, id) {
  const sc = P.scene, out = [];
  for (const a of ((sc && sc.anims) || []).filter((x) => x.target === id && !(x.keys && x.keys.length))) {   // ключи — ◆ на полоске элемента, не полоски
    const n = () => (a.repeat < 0 ? 1 : (a.repeat | 0) + 1), t0 = () => resolveScene(P).anims.find((x) => x.id === a.id)?.t0 ?? 0;
    const bar = { id: a.id, a };
    Object.defineProperties(bar, {
      start: { get: t0, set(v) { const el = sc.elements.find((e) => e.id === id); a.at = shiftAt(a.at || (el && el.life && el.life.from) || { t: 0 }, v - t0()); } },
      end: { get: () => (a.keys && a.keys.length ? t0() + a.keys[a.keys.length - 1].t : t0() + (a.dur ?? 0.5) * n()),
        set(v) { if (a.keys && a.keys.length) { const L = a.keys[a.keys.length - 1].t || 1, k = Math.max(0.05, v - t0()) / L; a.keys = a.keys.map((x) => ({ ...x, t: +(x.t * k).toFixed(3) })); } else a.dur = +Math.max(0.05, (v - t0()) / n()).toFixed(3); } },   // с ключами — растягиваются все ключи
    });
    out.push(bar);
  }
  return out;
}
export const PROP_NAMES = { x: "Сдвиг ↔", y: "Сдвиг ↕", scale: "Размер", sx: "Ширина", sy: "Высота", rot: "Поворот", opacity: "Прозрачность", blur: "Размытие",
  "clip.l": "Шторка слева", "clip.r": "Шторка справа", "clip.t": "Шторка сверху", "clip.b": "Шторка снизу", color: "Цвет", fill: "Заливка", draw: "Прорисовка",
  "fill.a": "Плотность", "fill.soft": "Мягкость края", "fill.color": "Цвет пятна", iscale: "Наезд внутри", ix: "Сдвиг внутри ↔", iy: "Сдвиг внутри ↕", size: "Размер шрифта", text: "Текст" };
// пределы значений свойств для ползунков «от/до»
export const PROP_RANGE = { x: [-0.5, 1.5], y: [-0.5, 1.5], w: [0, 1.5], h: [0, 1.5], scale: [0, 5], sx: [0, 3], sy: [0, 3], rot: [-360, 360], opacity: [0, 1], blur: [0, 0.05],
  "clip.l": [0, 1], "clip.r": [0, 1], "clip.t": [0, 1], "clip.b": [0, 1], draw: [0, 1], iscale: [1, 3], ix: [-0.5, 0.5], iy: [-0.5, 0.5], size: [0.01, 0.3], radius: [0, 0.2], ls: [-0.1, 0.5] };
// готовые анимации: что добавить к элементу (from/to — функции от текущих свойств p); end — от конца жизни элемента
export const ANIM_PRESETS = [
  ["fadeIn", "Проявление", (p) => [{ prop: "opacity", from: 0, to: p.opacity, dur: 0.4, ease: "power1.out" }]],
  ["fadeOut", "Исчезновение", (p) => [{ prop: "opacity", to: 0, dur: 0.4, ease: "power1.in", end: true }]],
  ["wipe", "Шторка", () => [{ prop: "clip.r", from: 1, to: 0, dur: 0.5, ease: "power3.out" }]],
  ["up", "Выезд снизу", (p) => [{ prop: "y", from: p.y + 0.05, to: p.y, dur: 0.45, ease: "power3.out" }, { prop: "opacity", from: 0, to: p.opacity, dur: 0.3, ease: "none" }]],
  ["left", "Выезд слева", (p) => [{ prop: "x", from: p.x - 0.08, to: p.x, dur: 0.45, ease: "power3.out" }, { prop: "opacity", from: 0, to: p.opacity, dur: 0.3, ease: "none" }]],
  ["pop", "Прыжок", (p) => [{ prop: "scale", from: 0, to: p.scale, dur: 0.4, ease: "back.out(2)" }]],
  ["zoom", "Наезд", (p) => [{ prop: "scale", from: p.scale * 1.25, to: p.scale, dur: 0.5, ease: "power2.out" }, { prop: "opacity", from: 0, to: p.opacity, dur: 0.3, ease: "none" }]],
  ["draw", "Прорисовка", () => [{ prop: "draw", from: 0, to: 1, dur: 0.6, ease: "power2.inOut" }]],
  ["blurIn", "Из размытия", (p) => [{ prop: "blur", from: 0.02, to: p.blur, dur: 0.5, ease: "power2.out" }, { prop: "opacity", from: 0, to: p.opacity, dur: 0.3, ease: "none" }]],
  ["pulse", "Пульс", (p) => [{ prop: "scale", from: p.scale, to: p.scale * 1.06, dur: 0.25, ease: "sine.inOut", repeat: 1, yoyo: true }]],
  ["swing", "Качание", (p) => [{ prop: "rot", from: p.rot - 3, to: p.rot + 3, dur: 0.8, ease: "sine.inOut", repeat: -1, yoyo: true }]],
  // упасть за нижний край: свободное падение с места (y ∝ t² — у GSAP это power1.in), чуть заваливаясь; 0,7 с ≈ 2,4 м на 9:16
  ["fall", "Упасть вниз", (p) => [{ prop: "y", from: p.y, to: p.y + 1.25, dur: 0.7, ease: "power1.in" }, { prop: "rot", from: p.rot, to: p.rot + 10, dur: 0.7, ease: "power1.in" }]],
  ["punch", "Толчок", (p) => [{ prop: "scale", from: p.scale * 1.12, to: p.scale, dur: 0.35, ease: "power3.out" }]],
];
// добавить готовую анимацию в момент t (секунды ролика): опора — та же, что у появления элемента (или его конца), сдвиг — до t
export function addPreset(P, id, key, t, newId) {
  const sc = P.scene, el = sc.elements.find((e) => e.id === id), pr = ANIM_PRESETS.find((x) => x[0] === key);
  if (!el || !pr) return [];
  const r = resolveScene(P).els.get(id), p = baseProps(el), made = [];
  for (const a of pr[2](p)) {
    const { end, ...rest } = a, anchor = end && el.life && el.life.to ? el.life.to : (el.life && el.life.from) || { t: 0 };
    const base = end && el.life && el.life.to ? r.to : r.from, at0 = end && r.to !== Infinity ? r.to - a.dur : Math.max(t, base);
    const b = { id: newId(), target: id, ...rest, at: shiftAt(anchor, at0 - (end && el.life && el.life.to ? r.to : r.from)) };
    for (const k of ["from", "to"]) if (typeof b[k] === "number") b[k] = +b[k].toFixed(4);
    sc.anims.push(b); made.push(b.id);
  }
  return made;
}

// ── Упаковка элемента (с детьми и анимациями) без привязки к проекту: времена — секунды от его появления ──
// Нужна для «Моих», копировать/вставить и библиотеки приёмов. При вставке все времена снова привязываются к опоре anchor(сек).
export function packEls(P, id) {
  const sc = P.scene, res = resolveScene(P), ids = new Set([id]);
  for (let n = 0; n !== ids.size;) { n = ids.size; for (const e of sc.elements) if (e.parent && ids.has(e.parent)) ids.add(e.id); }
  const r0 = res.els.get(id), t0 = r0 && r0.from != null ? r0.from : 0, rel = (x) => ({ t: +(x - t0).toFixed(3) });
  const elements = sc.elements.filter((e) => ids.has(e.id)).map((e) => {
    const c = JSON.parse(JSON.stringify(e)), r = res.els.get(e.id);
    if (e.id === id) delete c.parent;
    if (e.id === id || e.life) c.life = { from: rel(r.from), ...(r.to !== Infinity ? { to: rel(r.to) } : {}) };
    return c;
  });
  const anims = res.anims.filter((a) => ids.has(a.target)).map(({ t0: a0, t1, ...a }) => ({ ...JSON.parse(JSON.stringify(a)), at: rel(a0) }));
  return { elements, anims };
}
// вставить упакованное: anchor(сек от появления) → точка at; возвращает id корня
export function unpackEls(sc, pack, anchor, newId, out) {
  const map = new Map(pack.elements.map((e) => [e.id, newId()])), A = (at) => anchor((at && at.t) || 0);
  for (const e of pack.elements) {
    const c = JSON.parse(JSON.stringify(e));
    c.id = map.get(e.id); if (c.parent) c.parent = map.get(c.parent);
    if (c.life) c.life = { from: A(c.life.from), ...(c.life.to ? { to: A(c.life.to) } : {}) };
    sc.elements.push(c);
  }
  sc.anims ||= [];
  for (const a of pack.anims) sc.anims.push({ ...JSON.parse(JSON.stringify(a)), id: newId(), target: map.get(a.target), at: A(a.at) });
  if (out) out.map = Object.fromEntries(map);
  return map.get(pack.elements[0].id);
}

// ── Приёмы (библиотека): { id, name, group?, schema, elements, anims } — элементы и анимации упакованы (как packEls),
// schema — «ручки» приёма: [{ key, label, type: "text"|"color"|"number"|"image"|"select", set: [[id элемента, свойство], …],
// def, min?, max?, options? }]. После вставки это обычная графика (правится всё), а корень помнит comp { id, map, values }:
// поля схемы меняют сразу все свои элементы. Неизвестные поля не выбрасываются.
export const compDefaults = (comp) => Object.fromEntries((comp.schema || []).map((f) => [f.key, f.def]));
export function applyParams(sc, rootId, values) {
  const root = sc.elements.find((e) => e.id === rootId), c = root && root.comp;
  if (!c) return;
  c.values = { ...(c.values || {}), ...values };
  for (const f of c.schema || []) {
    if (!(f.key in values)) continue;
    for (const [eid, prop] of f.set || []) { const id = c.map[eid]; if (id && sc.elements.some((e) => e.id === id)) setProp(sc, id, prop, values[f.key]); }
  }
}
export function insertComp(sc, comp, anchor, newId, values = {}) {
  const out = {}, id = unpackEls(sc, comp, anchor, newId, out), root = sc.elements.find((e) => e.id === id);
  root.comp = { id: comp.id, name: comp.name, schema: JSON.parse(JSON.stringify(comp.schema || [])), map: out.map, values: compDefaults(comp) };
  if (!root.name) root.name = comp.name;
  const own = Object.fromEntries(Object.entries(values).filter(([k]) => (comp.schema || []).some((f) => f.key === k)));
  if (Object.keys(own).length) applyParams(sc, id, own);
  return id;
}

// Проверка приёма (своя библиотека, чат «Монтаж»): { ok, warn: [] }. Неизвестное не выбрасывается — только помечается.
export const SCENE_KINDS = new Set(["group", "text", "shape", "image", "video", "title", "vmask"]);
export function checkComp(c) {
  const warn = [];
  if (!c || !Array.isArray(c.elements) || !c.elements.length) return { ok: false, warn: ["нет элементов"] };
  const ids = new Set();
  for (const e of c.elements) {
    if (!e.id || ids.has(e.id)) return { ok: false, warn: ["у элемента нет id или он повторяется"] };
    ids.add(e.id);
    if (!SCENE_KINDS.has(e.kind)) warn.push(`вид «${e.kind}» не поддержан — не рисуется`);
  }
  for (const e of c.elements) if (e.parent && !ids.has(e.parent)) warn.push(`родитель «${e.parent}» не найден`);
  for (const a of c.anims || []) if (!ids.has(a.target)) warn.push(`анимация «${a.id}» — нет элемента «${a.target}»`);
  for (const f of c.schema || []) for (const [id] of f.set || []) if (!ids.has(id)) warn.push(`поле «${f.key}» — нет элемента «${id}»`);
  return { ok: true, warn };
}

// ── Проверка сцены (чат «Монтаж» и приложение): что поддержано, что упрощено, что не поддержано ──
// Ничего не выбрасывается: неизвестное остаётся в данных, но не рисуется или рисуется проще — и об этом сказано.
// opt.fonts — список известных шрифтов (иначе шрифты не проверяются). Итог: { items: [{ id, level, msg }], n: { simplified, unsupported } }
const SHAPES_OK = new Set(["rect", "ellipse", "line", "path", ...Object.keys(PATHS)]);
const STYLE_KNOWN = new Set([...Object.keys(EL_BASE), ...Object.values(STYLE_DEFAULT).flatMap((o) => Object.keys(o)), "shadow", "clip", "points", "closed", "top", "under", "blend", "mask", "chroma", "behind", "follow", "cut"]);
const TITLE_KNOWN = new Set([...Object.keys(SUB_DEFAULT), ...Object.keys(TEXT_DEFAULT), "keys", "glow", "glowColor", "bgColor", "bg", "hlColor", "hlBg", "rot"]);   // титр: стиль субтитров целиком
const PROP_KNOWN = (p) => STYLE_KNOWN.has(p) || /^(clip\.[lrtb]|shadow\.(x|y|blur|color)|fill\.(a|soft|color))$/.test(p);
const FAMS = new Set(["none", "linear", "power0", "power1", "power2", "power3", "power4", "power5", "power6", "quad", "cubic", "quart", "quint", "strong", "sine", "expo", "circ", "back", "elastic", "bounce", "steps"]);
export function easeKnown(name) {
  if (name == null) return true;
  const m = String(name).replace(/\s+/g, "").match(/^([a-z0-9]+)(?:\.(in|out|inOut))?(?:\(([^)]*)\))?$/i);
  return !!m && FAMS.has(m[1].toLowerCase());
}
export function checkScene(P, opt = {}) {
  const sc = P.scene, items = [], add = (id, level, msg) => items.push({ id, level, msg });
  if (!sc || !Array.isArray(sc.elements)) return { items, n: { simplified: 0, unsupported: 0 } };
  const ids = new Set(), res = resolveScene(P), fonts = opt.fonts ? new Set(opt.fonts) : null;
  for (const e of sc.elements) {
    if (!e.id || ids.has(e.id)) { add(e.id || "?", "unsupported", "у элемента нет id или он повторяется"); continue; }
    ids.add(e.id);
  }
  for (const e of sc.elements) {
    if (!SCENE_KINDS.has(e.kind)) add(e.id, "unsupported", `вид «${e.kind}» не рисуется`);
    else if (e.kind === "video" && !(e.style && e.style.src)) add(e.id, "unsupported", "у видео нет src (ключа медиа)");
    if (e.parent && !ids.has(e.parent)) add(e.id, "simplified", `родитель «${e.parent}» не найден — элемент стоит сам по себе`);
    for (const k of Object.keys(e.style || {})) if (!STYLE_KNOWN.has(k) && !(e.kind === "title" && TITLE_KNOWN.has(k))) add(e.id, "simplified", `свойство «${k}» не используется`);
    const p = baseProps(e);
    if (e.kind === "shape" && !SHAPES_OK.has(p.shape)) add(e.id, "simplified", `фигура «${p.shape}» неизвестна — рисуется прямоугольником`);
    if (e.kind === "shape" && p.shape === "path" && !Array.isArray(p.points)) add(e.id, "unsupported", "у фигуры path нет points");
    if (e.kind === "text" && fonts && !fonts.has(p.font)) add(e.id, "simplified", `шрифта «${p.font}» нет — будет запасной`);
    if (e.kind === "image" && p.src && P.images && !P.images[p.src]) add(e.id, "unsupported", `картинки «${p.src}» нет в images`);
    if (e.kind === "video" && p.src && P.media && !P.media[p.src]) add(e.id, "unsupported", `видео «${p.src}» нет в media`);
    if (p.cut && e.kind !== "video") add(e.id, "simplified", "«Вырезать человека» (cut) — только у видео: рисуется целиком");
    if (p.cut && e.kind === "video" && (p.mask || p.chroma || p.blend || p.behind || p.blur > 0 || p.radius > 0 || p.shadow)) add(e.id, "simplified", "у вырезанного человека маска, хромакей, смешивание, размытие, скругление и тень не используются (он — часть видео, до цвета)");
    if (p.fill && typeof p.fill === "object" && p.fill.type !== "soft" && !Array.isArray(p.fill.stops)) add(e.id, "simplified", "градиент без stops");
    const r = res.els.get(e.id);
    if (r && (r.from == null || r.to == null)) add(e.id, "unsupported", "опоры времени нет (слово вырезано, клип или метка удалены) — элемент не показывается");
  }
  for (const a of sc.anims || []) {
    if (!ids.has(a.target)) { add(a.id, "unsupported", `анимация для несуществующего элемента «${a.target}»`); continue; }
    if (!PROP_KNOWN(a.prop)) add(a.target, "simplified", `анимация свойства «${a.prop}» ничего не меняет`);
    if (!easeKnown(a.ease)) add(a.target, "simplified", `кривая «${a.ease}» неизвестна — будет power1.out`);
    if (res.lost.includes(a.id)) add(a.target, "unsupported", `у анимации «${PROP_NAMES[a.prop] || a.prop}» нет опоры времени — не играет`);
  }
  for (const k of Object.keys(sc)) if (!["v", "elements", "anims", "lib"].includes(k)) add("scene", "simplified", `поле сцены «${k}» не используется`);
  const n = { simplified: items.filter((x) => x.level === "simplified").length, unsupported: items.filter((x) => x.level === "unsupported").length };
  return { items, n };
}

// ── Перевод старого (этап 6) ──
// Облако (P.clouds: { start, end, x, y, w, h, a, soft, color, fade, keys? }) → один элемент: мягкое пятно
// (fill soft: цвет, мягкость, плотность a), проявление/затухание fade — прозрачностью, ключи — anim.keys. Сверка — tests/migratetest.mjs.
export const CLOUD_BASE = { x: 0.5, y: 0.72, w: 0.8, h: 0.16, a: 0.6, soft: 0.6, color: "#000000", fade: 0.25 };
export const CLOUD_SCHEMA = [{ key: "color", label: "Цвет", type: "color", set: [["c", "fill.color"]], def: "#000000" },
  { key: "a", label: "Плотность", type: "number", set: [["c", "fill.a"]], def: 0.6, min: 0.05, max: 1 },
  { key: "soft", label: "Мягкость края", type: "number", set: [["c", "fill.soft"]], def: 0.6, min: 0.05, max: 1 }];
export function cloudComp(c0) {
  const c = { ...CLOUD_BASE, ...c0 }, len = Math.max(0.01, c.end - c.start), f = c.fade;
  // проявление и затухание — как у старого: меньшее из (t − начало, конец − t) / fade; короткое облако — ломаной через середину
  const anims = !(f > 0) ? [] : len >= 2 * f ? [{ id: "fi", target: "c", prop: "opacity", from: 0, to: 1, at: { t: 0 }, dur: f, ease: "none" }, { id: "fo", target: "c", prop: "opacity", to: 0, at: { t: len - f }, dur: f, ease: "none" }]
    : [{ id: "fk", target: "c", prop: "opacity", at: { t: 0 }, keys: [{ t: 0, v: 0, curve: "linear" }, { t: len / 2, v: len / 2 / f, curve: "linear" }, { t: len, v: 0, curve: "linear" }] }];
  const keys = c0.keys && c0.keys.length ? c0.keys : null;
  if (keys) for (const [p, q] of [["x", "x"], ["y", "y"], ["w", "w"], ["h", "h"], ["a", "fill.a"]])
    if (keys.some((k) => k[p] != null)) anims.push({ id: "k" + p, target: "c", prop: q, at: { t: 0 }, keys: keys.map((k) => ({ t: k.t, v: k[p] ?? c[p], curve: k.curve, ...(k.ein ? { ein: k.ein } : {}), ...(k.eout ? { eout: k.eout } : {}) })) });
  return { id: "cloud", name: "Облако", group: "Текст", schema: CLOUD_SCHEMA,
    elements: [{ id: "c", kind: "shape", name: "Облако", life: { from: { t: 0 }, to: { t: len } }, box: { x: c.x, y: c.y, w: c.w, h: c.h }, style: { shape: "ellipse", fill: { type: "soft", color: c.color, soft: c.soft, a: c.a } } }],
    anims, values: { color: c.color, a: c.a, soft: c.soft } };
}
// все облака проекта → сцена (время — секунды ролика, как было); P.clouds пустеет. Возвращает, сколько перевели.
export function migrateClouds(P, newId) {
  const list = (P.clouds || []).filter((c) => c && c.end > c.start);
  if (!list.length) return 0;
  P.scene ||= { v: SCENE_V, elements: [], anims: [] };
  for (const c of list) {
    const comp = cloudComp(c), id = insertComp(P.scene, comp, (s) => ({ t: +(c.start + s).toFixed(3) }), newId);
    P.scene.elements.find((e) => e.id === id).comp.values = comp.values;
  }
  P.clouds = [];
  return list.length;
}

// корни со смешиванием как «наложения» для слоёв режимов (effects.mjs blendGroups/blendModes): { blend, start, end, scene: id }
export function sceneBlends(P, res, total = Infinity) {
  const sc = P.scene;
  if (!sc || !sc.elements) return [];
  res = res || resolveScene(P);
  return sc.elements.filter((e) => !e.parent && e.style && e.style.blend && e.style.blend !== "normal").map((e) => {
    const r = res.els.get(e.id);
    return r && r.from != null && r.to != null ? { id: "sc:" + e.id, scene: e.id, blend: e.style.blend, start: r.from, end: Math.min(total, r.to) } : null;
  }).filter(Boolean);
}

// видео в графике как «видео-наложения» (их кадры и звук ведёт та же машинерия): { id, scene, kind: "video", media, from, start, end, volume }
export function sceneVideos(P, res, total = Infinity) {
  const sc = P.scene;
  if (!sc || !sc.elements) return [];
  res = res || resolveScene(P);
  const life = (e) => { const r = res.els.get(e.id); if (!r || r.from == null || r.to == null) return null; if (!e.parent) return r; const pr = life(sc.elements.find((x) => x.id === e.parent) || {}); return pr ? { from: Math.max(r.from, pr.from), to: Math.min(r.to, pr.to) } : r; };
  return sc.elements.filter((e) => e.kind === "video" && e.style && e.style.src).map((e) => {
    const r = life(e);
    return r ? { id: "sc:" + e.id, scene: e.id, kind: "video", media: e.style.src, from: e.style.from || 0, start: r.from, end: Math.min(total, r.to), volume: e.style.volume || 0, fadeIn: e.style.fadeIn || 0, fadeOut: e.style.fadeOut || 0 } : null;
  }).filter(Boolean);
}

// корни «за человеком» (style.behind): { id, scene, behind: true, start, end } — рисуются в слое под человеком (как наложения behind)
export function sceneBehinds(P, res, total = Infinity) {
  const sc = P.scene;
  if (!sc || !sc.elements) return [];
  res = res || resolveScene(P);
  return sc.elements.filter((e) => !e.parent && e.style && e.style.behind).map((e) => {
    const r = res.els.get(e.id);
    return r && r.from != null && r.to != null ? { id: "sc:" + e.id, scene: e.id, behind: true, start: r.from, end: Math.min(total, r.to) } : null;
  }).filter(Boolean);
}

// Наложение (P.overlays: картинка, видео, фигура-линия) → один элемент сцены «с видео» (under; «Поверх текста» — top).
// Поза и ключи — как были; появление, уход и цикл (OV_IN / OV_OUT / OV_LOOP в overlays.mjs) — анимации-слои op add/mul
// с теми же кривыми. sw, sh — размер картинки/кадра, R — ширина кадра / высота. Сверка — tests/migratetest.mjs.
const OV_EASE = { linear: "none", out: "power2.out", in: "power2.in", inout: "power2.inOut", snap: "power6.out", back: "back.out", bounce: "bounce.out", elastic: "elastic.out" };
const mirrorEase = (e) => (e === "none" ? "none" : e.replace(/\.(in|out)$/, (m, k) => (k === "in" ? ".out" : ".in")));
export function ovComp(o0, sw, sh, R) {
  const D = { x: 0.5, y: 0.5, scale: 0.6, rot: 0, opacity: 1, radius: 0, flip: false, in: "fade", inDur: 0.3, out: "fade", outDur: 0.3, loop: "none" };
  const isShape = o0.kind === "shape", SD = { shape: "arrow", color: "#ffffff", width: 0.012, glow: 0, glowColor: "#ffd60a", draw: 0.6, bend: 0.35, aspect: 0.3, in: "none", out: "fade", outDur: 0.3, scale: 0.5 };
  const o = { ...D, ...(isShape ? SD : {}), ...o0 };
  if (isShape) { sw = 1000; sh = 1000 * o.aspect; }
  const len = Math.max(0.01, o.end - o.start), r3 = (v) => +(+v).toFixed(5);
  const wF = o.scale, hF = o.scale * sh / sw * R, dW = 0.25 * o.scale * Math.max(1, sh / sw), dH = dW * R;   // смещение появления «снизу/слева»: 1/4 большей стороны
  const style = { rot: o.rot, opacity: o.opacity, ...(o.flip ? { sx: -1 } : {}) };
  let kind = "image";
  if (isShape) { kind = "shape"; Object.assign(style, { shape: "line", fill: null, stroke: o.width, strokeColor: o.color, bend: o.shape.startsWith("curve") ? o.bend : 0, head: o.shape === "arrow" || o.shape === "curvearrow", dash: o.shape === "dash", glow: o.glow, glowColor: o.glowColor }); }
  else {
    Object.assign(style, { src: o.kind === "video" ? o.media : o.image, fit: "fill", radius: r3((o.radius || 0) * Math.min(wF, hF / R) / 2) });
    if (o.kind === "video") { kind = "video"; Object.assign(style, { from: o.from || 0, volume: o.volume || 0, ...(o.fadeIn ? { fadeIn: o.fadeIn } : {}), ...(o.fadeOut ? { fadeOut: o.fadeOut } : {}) }); }
    if (o.shadow > 0) { const m = Math.min(wF, hF / R); style.shadow = { x: 0, y: r3(o.shadow * 0.03 * m), blur: r3(o.shadow * 0.06 * m), color: "rgba(0,0,0,0.65)" }; }
    if (o.mask && o.mask.shape && o.mask.shape !== "none") { const { keys, ...m } = o.mask; style.mask = m; }
    if (o.chroma && o.chroma.on !== false) style.chroma = o.chroma;
  }
  if (o.blend && o.blend !== "normal") style.blend = o.blend;
  if (o.behind) style.behind = true;
  const el = { id: "o", kind, name: isShape ? "Линия" : o.kind === "video" ? "Видео" : "Картинка", life: { from: { t: 0 }, to: { t: r3(len) } }, box: { x: o.x, y: o.y, w: r3(wF), h: r3(hF) }, style, ...(o.top ? { top: true } : { under: true }) };
  const A = [], an = (prop, op, from, to, at, dur, ease, more = {}) => A.push({ id: "a" + A.length, target: "o", prop, ...(op ? { op } : {}), from: r3(from), to: r3(to), at: { t: r3(at) }, dur: r3(Math.max(0.01, dur)), ease, ...more });
  if (isShape && o.draw > 0) an("draw", null, 0, 1, 0, o.draw, "power2.out");
  // ключи (t — от начала): место, размер (во сколько раз от исходного), поворот, прозрачность; маска по ключам
  const ks = o.keys && o.keys.length ? o.keys : null, keyed = (prop, f) => A.push({ id: "a" + A.length, target: "o", prop, at: { t: 0 }, keys: ks.map((k) => ({ t: k.t, v: f(k), curve: k.curve, ...(k.ein ? { ein: k.ein } : {}), ...(k.eout ? { eout: k.eout } : {}) })) });
  if (ks) {
    if (ks.some((k) => k.x != null)) keyed("x", (k) => k.x ?? o.x);
    if (ks.some((k) => k.y != null)) keyed("y", (k) => k.y ?? o.y);
    if (ks.some((k) => k.scale != null)) keyed("scale", (k) => (k.scale ?? o.scale) / o.scale);
    if (ks.some((k) => k.rot != null)) keyed("rot", (k) => k.rot ?? o.rot);
    if (ks.some((k) => k.opacity != null)) keyed("opacity", (k) => k.opacity ?? o.opacity);
  }
  const mk = o.mask && o.mask.keys && o.mask.keys.length && !isShape ? o.mask.keys : null;
  if (mk) for (const p of ["x", "y", "w", "h"]) if (mk.some((k) => k[p] != null)) A.push({ id: "a" + A.length, target: "o", prop: "mask." + p, at: { t: 0 }, keys: mk.map((k) => ({ t: k.t, v: k[p] ?? o.mask[p], curve: k.curve, ...(k.ein ? { ein: k.ein } : {}), ...(k.eout ? { eout: k.eout } : {}) })) });
  // появление (dir 1, от начала) и уход (dir −1, к концу)
  const fx = (kind, dir, how) => {
    const own = how && how !== "auto", E = own ? OV_EASE[how] || "power2.out" : "power2.out", dur = dir > 0 ? o.inDur : o.outDur, at = dir > 0 ? 0 : len - dur;
    const G = dir > 0 ? E : mirrorEase(E), lin = dir > 0 ? [0, 1] : [1, 0];   // линейное проявление p (или q у ухода)
    const fade = () => an("opacity", "mul", lin[0], lin[1], at, dur, "none");
    switch (kind) {
      case "fade": own ? an("opacity", "mul", lin[0], lin[1], at, dur, G) : fade(); break;
      case "pop": {
        const se = own ? G : dir > 0 ? "back.out" : "power2.in";
        an("scale", "mul", lin[0], lin[1], at, dur, se);
        dir > 0 ? an("opacity", "mul", 0, 1, 0, dur / 3, "none") : an("opacity", "mul", 1, 0, len - dur / 3, dur / 3, "none"); break;
      }
      case "zoom": an("scale", "mul", dir > 0 ? 1.4 : 1, dir > 0 ? 1 : 1.4, at, dur, G); fade(); break;
      case "up": an("y", "add", dir > 0 ? dH : 0, dir > 0 ? 0 : -dH, at, dur, G); fade(); break;
      case "down": an("y", "add", dir > 0 ? -dH : 0, dir > 0 ? 0 : dH, at, dur, G); fade(); break;
      case "left": an("x", "add", dir > 0 ? -1.5 * dW : 0, dir > 0 ? 0 : 1.5 * dW, at, dur, G); fade(); break;
      case "right": an("x", "add", dir > 0 ? 1.5 * dW : 0, dir > 0 ? 0 : -1.5 * dW, at, dur, G); fade(); break;
      case "spin": an("rot", "add", dir > 0 ? -0.6 * 180 / Math.PI : 0, dir > 0 ? 0 : -0.6 * 180 / Math.PI, at, dur, G); an("scale", "mul", dir > 0 ? 0.4 : 1, dir > 0 ? 1 : 0.4, at, dur, G); fade(); break;
      case "wipe": dir > 0 ? an("clip.r", null, 1, 0, at, dur, G) : an("clip.l", null, 0, 1, at, dur, G); break;
    }
  };
  if (o.in !== "none") fx(o.in, 1, o.inEase);
  if (o.out !== "none") fx(o.out, -1, o.outEase);
  // цикл: синусы — «туда-обратно» по sine.inOut с началом на четверть периода раньше (A·sin(ωτ) точно)
  const wave = (prop, op, mid, amp, w) => { const T = Math.PI / w; an(prop, op, mid - amp, mid + amp, -T / 2, T, "sine.inOut", { repeat: -1, yoyo: true }); };
  if (o.loop === "zoomIn") an("scale", "mul", 1, 1.12, 0, Math.max(0.1, len), "none");
  else if (o.loop === "zoomOut") an("scale", "mul", 1.12, 1, 0, Math.max(0.1, len), "none");
  else if (o.loop === "float") wave("y", "add", 0, 0.03 * hF, 2.5);
  else if (o.loop === "pulse") wave("scale", "mul", 1, 0.04, 6);
  else if (o.loop === "swing") wave("rot", "add", 0, 0.06 * 180 / Math.PI, 3);
  return { id: "ov", name: el.name, elements: [el], anims: A };
}
// все наложения проекта → сцена (по слою; время — секунды ролика, как было). size(o) → { w, h } картинки/кадра; R — ширина/высота кадра
export function migrateOverlays(P, newId, size, R) {
  const list = [...(P.overlays || [])].filter((o) => o && o.end > o.start).sort((a, b) => (a.layer | 0) - (b.layer | 0));
  if (!list.length) return 0;
  P.scene ||= { v: SCENE_V, elements: [], anims: [] };
  const under = [], rest = [];
  let n = 0;
  for (const o of list) {
    const s = o.kind === "shape" ? { w: 1000, h: 1000 } : size(o);
    if (!s || !s.w || !s.h) continue;
    const tmp = { elements: [], anims: [] };
    insertComp(tmp, ovComp(o, s.w, s.h, R), (x) => ({ t: +(o.start + x).toFixed(3) }), newId);
    delete tmp.elements[0].comp;
    under.push(...tmp.elements); rest.push(...tmp.anims); n++;
    o._moved = true;
  }
  P.scene.elements = [...under, ...P.scene.elements];   // наложения — снизу (как были под графикой и текстом)
  P.scene.anims = [...rest, ...(P.scene.anims || [])];
  P.overlays = P.overlays.filter((o) => !o._moved);
  return n;
}

// Титры (P.texts: { text, start, end, layer, style, keys? }) → элементы «title» над текстом (top): тот же движок субтитров;
// место — box (x, y), ключи места и размера — anim.keys. Встают перед остальной графикой «top» (наложения «поверх текста» были выше титров).
// ripple: опоры «от начала ролика» {t} после места at сдвигаются на delta (опоры от слов, клипов, меток едут сами)
export function rippleScene(sc, at, delta) {
  if (!sc || !delta) return;
  const cut = at + Math.min(0, delta);   // удалённый кусок [cut, at): что было внутри — прижимается к месту склейки
  const mv = (a) => { if (!a || a.w || a.c != null || a.m != null || a.t == null) return a; const t0 = a.t + (a.d || 0);
    if (t0 >= at - 0.001) return { ...a, t: +(Math.max(0, t0 + delta) - (a.d || 0)).toFixed(4) };
    return delta < 0 && t0 > cut ? { ...a, t: Math.max(0, +(cut - (a.d || 0)).toFixed(4)) } : a; };
  for (const el of sc.elements || []) if (el.life) el.life = { ...el.life, from: mv(el.life.from), to: mv(el.life.to) };
  for (const a of sc.anims || []) if (a.at) a.at = mv(a.at);
}
// дорожка элемента для окна «Дорожки» (👁 скрыть): текст/титр — «Текст», маска видео — «Маски», облако — «Облака»,
// картинка/видео/фигура без приёма — «Наложения», остальное — «Графика» (её 👁 скрывает всю сцену). По корню группы.
export function sceneTrack(sc, el) {
  const byId = new Map((sc.elements || []).map((e) => [e.id, e]));
  let r = el; for (let n = 0; r.parent && byId.has(r.parent) && n < 50; n++) r = byId.get(r.parent);
  if (r.comp?.id === "cloud") return "cl";
  if (r.kind === "title" || (r.kind === "text" && !r.comp)) return "tx";
  if (r.kind === "vmask") return "mk";
  if (!r.comp && (r.kind === "image" || r.kind === "video" || r.kind === "shape")) return "ov";
  return "sc";
}
// проект без скрытых дорожек сцены (тот же объект, если скрывать нечего) — для превью и сборщика одинаково
export function hideTracks(P, hid) {
  const sc = P.scene; if (!sc?.elements?.length) return P;
  if (hid("sc")) return { ...P, scene: { ...sc, elements: [], anims: [] } };
  if (!["tx", "ov", "mk", "cl"].some(hid)) return P;   // каждый кадр превью: без скрытого — без работы
  const off = new Set(sc.elements.filter((e) => hid(sceneTrack(sc, e))).map((e) => e.id));
  if (!off.size) return P;
  return { ...P, scene: { ...sc, elements: sc.elements.filter((e) => !off.has(e.id)), anims: (sc.anims || []).filter((a) => !off.has(a.target)) } };
}
// клип удаляют: опоры «от клипа» (c без слова) становятся опорами «от начала ролика» на том же месте —
// иначе графика на удалённом клипе пропала бы молча; дальше её сдвигает rippleScene (как текст дорожки). Звать ДО удаления.
export function detachClip(P, id) {
  const sc = P.scene; if (!sc) return;
  const fix = (a) => (a && typeof a === "object" && !a.w && a.c === id ? { t: +(timeOf(P, a) ?? 0).toFixed(4) } : a);
  for (const el of sc.elements || []) if (el.life) el.life = { ...el.life, from: fix(el.life.from), to: fix(el.life.to) };
  for (const a of sc.anims || []) if (a.at) a.at = fix(a.at);
}
// маски дорожки (P.masks) → маски видео сцены: место и размер — box, привязка к клипу — follow, ключи — анимации с ключами
export function migrateMasks(P, newId) {
  const list = (P.masks || []).filter((m) => m && m.end > m.start && m.shape && m.shape !== "none");
  if (!list.length) { if (P.masks && P.masks.length) P.masks = []; return 0; }
  P.scene ||= { v: SCENE_V, elements: [], anims: [] };
  const els = [], anims = [];
  for (const m0 of list) {
    const m = { ...MASK_DEFAULT, ...m0 }, id = newId();
    const style = { shape: m.shape, rot: m.rot, feather: m.feather, round: m.round, invert: !!m.invert, under: true,
      ...(m.fill ? { fill: m.fill } : {}), ...(m.fill2 ? { fill2: m.fill2 } : {}), ...(m.fillImg ? { src: m.fillImg } : {}),
      ...(m.clip && (P.clips || []).some((c) => c.id === m.clip) ? { follow: m.clip } : {}) };
    // привязанная к клипу живёт от клипа: клип переехал — маска с ним (вместо прежнего syncMaskClips)
    const ci = style.follow ? P.clips.findIndex((c) => c.id === style.follow) : -1, cs = ci >= 0 ? clipStarts(P.clips).starts[ci] : 0;
    const at = (tt) => (ci >= 0 ? { c: style.follow, d: +(tt - cs).toFixed(4) } : { t: tt });
    els.push({ id, kind: "vmask", name: "Маска", life: { from: at(m.start), to: at(m.end) }, box: { x: m.x, y: m.y, w: m.w, h: m.h }, style });
    const ks = m.keys && m.keys.length ? m.keys : null;
    if (ks) for (const p of MASKT_KEYS) if (ks.some((k) => k[p] != null))
      anims.push({ id: newId(), target: id, prop: p, at: at(m.start), keys: ks.map((k) => ({ t: k.t, v: k[p] ?? m[p], curve: k.curve, ...(k.ein ? { ein: k.ein } : {}), ...(k.eout ? { eout: k.eout } : {}) })) });
  }
  P.scene.elements = [...els, ...P.scene.elements];   // маски — в самом низу, сразу над видео
  P.scene.anims = [...anims, ...(P.scene.anims || [])];
  P.masks = [];
  return list.length;
}
export function migrateTexts(P, newId) {
  const list = [...(P.texts || [])].filter((x) => x && x.end > x.start).sort((a, b) => (a.layer | 0) - (b.layer | 0));
  if (!list.length) return 0;
  P.scene ||= { v: SCENE_V, elements: [], anims: [] };
  const els = [], anims = [];
  for (const x of list) {
    const st = normStyle({ ...TEXT_DEFAULT, ...(x.style || {}) }), id = newId(), { x: px, y: py, ...rest } = x.style || {};
    els.push({ id, kind: "title", name: "Текст", top: true, life: { from: { t: x.start }, to: { t: x.end } }, box: { x: st.x, y: st.y }, style: { ...rest, text: x.text } });
    const ks = x.keys && x.keys.length ? x.keys : null;
    if (ks) for (const p of ["x", "y", "size"]) if (ks.some((k) => k[p] != null))
      anims.push({ id: newId(), target: id, prop: p, at: { t: x.start }, keys: ks.map((k) => ({ t: k.t, v: k[p] ?? st[p], curve: k.curve, ...(k.ein ? { ein: k.ein } : {}), ...(k.eout ? { eout: k.eout } : {}) })) });
  }
  P.scene.elements = [...els, ...P.scene.elements];
  P.scene.anims = [...anims, ...(P.scene.anims || [])];
  P.texts = [];
  return list.length;
}
