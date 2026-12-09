import { clipLen, outAt, overlapAfter } from "./speed.mjs";
import { keyedAt, TXT_KEYS, CLOUD_KEYS, MASKT_KEYS } from "./keys.mjs";
// Субтитры: разбивка слов на строки и отрисовка. Один и тот же код рисует превью в приложении
// и готовое видео на сборщике (worker/subs.mjs) — поэтому превью совпадает с итогом. Здесь нет ничего от браузера.
// шрифты в приложении (app/fonts; новые делает scripts/fonts.py из Google Fonts): печатные и рукописные, все с кириллицей
export const FONTS = { Montserrat: "Montserrat_800ExtraBold.ttf", Inter: "Inter_800ExtraBold.ttf", Rubik: "Rubik_800ExtraBold.ttf", Oswald: "Oswald_600SemiBold.ttf", Caveat: "Caveat_700Bold.ttf",
  "Pacifico": "Pacifico.ttf", "Lobster": "Lobster.ttf", "Marck Script": "MarckScript.ttf", "Bad Script": "BadScript.ttf", "Neucha": "Neucha.ttf", "Amatic SC": "AmaticSC.ttf", "Pangolin": "Pangolin.ttf", "Shantell Sans": "ShantellSans_800.ttf", "Playpen Sans": "PlaypenSans_700.ttf", "Comforter Brush": "ComforterBrush.ttf", "Great Vibes": "GreatVibes.ttf", "Comforter": "Comforter.ttf", "Comic Relief": "ComicRelief.ttf", "Balsamiq Sans": "BalsamiqSans.ttf", "Kurale": "Kurale.ttf", "Unbounded": "Unbounded_800.ttf", "Russo One": "RussoOne.ttf", "Dela Gothic One": "DelaGothicOne.ttf", "Manrope": "Manrope_800.ttf", "Golos Text": "GolosText_800.ttf", "Geologica": "Geologica_800.ttf", "Nunito": "Nunito_900.ttf", "Comfortaa": "Comfortaa_700.ttf", "Raleway": "Raleway_800.ttf", "Exo 2": "Exo2_800.ttf", "Playfair Display": "PlayfairDisplay_800.ttf", "Lora": "Lora_700.ttf", "Roboto Slab": "RobotoSlab_800.ttf", "Yeseva One": "YesevaOne.ttf", "Press Start 2P": "PressStart2P.ttf" };
export const HAND_FONTS = new Set(["Caveat", "Pacifico", "Lobster", "Marck Script", "Bad Script", "Neucha", "Amatic SC", "Pangolin", "Shantell Sans", "Playpen Sans", "Comforter Brush", "Great Vibes", "Comforter", "Comic Relief", "Balsamiq Sans", "Kurale"]);
export const SUB_DEFAULT = {
  font: "Montserrat", size: 0.07, x: 0.5, y: 0.72, rot: 0, align: "center", ls: 0, ws: 0, lh: 1.25, sx: 1, sy: 1, wrap: 0.9, italic: false, case: "none", punct: true, maxChars: 16, shift: 0,
  color: "#ffffff", color2: "", opacity: 1,
  stroke: 0, strokeColor: "#000000",
  shadow: 0.35, shadowColor: "#000000", shadowBlur: 0.4,
  glow: 0, glowColor: "#ffd60a",
  bg: 0, bgColor: "#000000", bgRadius: 0.3, bgPad: 0.25,
  cloud: 0, cloudColor: "#000000", cloudSize: 1, cloudTall: 1, cloudSoft: 0.6,
  hl: "color", hlColor: "#ffd60a", reveal: false, dim: false, emColor: "#ff375f",
  in: "pop", inDur: 0.25, inEase: "auto", out: "none", outDur: 0.2, outEase: "auto", loop: "none",
  inDist: 1,                                        // дистанция у «Снизу/Сверху/Слева/Справа/Падение» (1 — как было: 0,8 высоты буквы снизу)
  wordIn: "none", wordInDur: 0.6, wordInDist: 0.4,  // каждое слово появляется само в миг, когда звучит
  rowGap: 0, anchor: "bottom", rowsAt: "speech",    // ряды внутри субтитра: межрядье, якорь блока, ряд появляется по речи или сразу
};
export const ANIM_IN = [["none", "Нет"], ["fade", "Проявление"], ["pop", "Прыжок"], ["zoom", "Уменьшение"], ["up", "Снизу"], ["down", "Сверху"], ["left", "Слева"], ["right", "Справа"],
  ["drop", "Падение"], ["stomp", "Удар"], ["spring", "Пружина"], ["squash", "Сплющено"], ["spin", "Поворот"], ["flip", "Разворот"], ["wipe", "Шторка"], ["wipeUp", "Шторка вверх"], ["wipeC", "Из центра"], ["type", "Печать"], ["letters", "По буквам"], ["words", "По словам"]];
export const ANIM_OUT = [["none", "Нет"], ["fade", "Затухание"], ["pop", "Сжатие"], ["zoom", "Увеличение"], ["up", "Вверх"], ["down", "Вниз"], ["left", "Влево"], ["right", "Вправо"], ["wipe", "Шторка"], ["wipeC", "К центру"], ["flip", "Разворот"]];
export const ANIM_LOOP = [["none", "Нет"], ["pulse", "Пульс"], ["pulse1", "Пульс один раз"], ["shake", "Дрожь"], ["swing", "Качание"], ["float", "Парение"], ["wave", "Волна"]];
// появление каждого слова в миг, когда оно звучит (по речи, не по времени строки)
export const WORD_IN = [["none", "Нет"], ["fade", "Проявление"], ["up", "Снизу"], ["down", "Сверху"], ["pop", "Прыжок"], ["zoom", "Уменьшение"], ["squash", "Сплющено"], ["left", "Слева"], ["right", "Справа"]];
export const HL = [["none", "Нет"], ["color", "Цвет"], ["pop", "Прыжок"], ["box", "Плашка"], ["under", "Черта"], ["fill", "Заливка"], ["keep", "Закрашивание"], ["bounce", "Подскок"], ["glow", "Свечение"]];
const P0 = { color2: "", cloud: 0, bg: 0, shadow: 0, glow: 0, reveal: false, dim: false, out: "none", loop: "none", italic: false, ls: 0, ws: 0, sx: 1, sy: 1, case: "none", stroke: 0, shadow: 0.35, shadowColor: "#000000", strokeColor: "#000000", color: "#ffffff", in: "pop", inDur: 0.25 };
export const PRESETS = [
  ["Классика", { ...P0, font: "Inter", size: 0.06, maxChars: 22, hl: "none", in: "fade" }],
  ["Караоке", { ...P0, font: "Montserrat", size: 0.07, maxChars: 16, hl: "color", hlColor: "#ffd60a" }],
  ["Прыжок", { ...P0, font: "Montserrat", size: 0.075, maxChars: 14, case: "upper", hl: "pop", hlColor: "#30d158" }],
  ["Плашка", { ...P0, font: "Rubik", size: 0.065, maxChars: 16, hl: "box", hlColor: "#0a84ff" }],
  ["По слову", { ...P0, font: "Oswald", size: 0.085, maxChars: 16, case: "upper", hl: "none", reveal: true, in: "none" }],
  ["Одно слово", { ...P0, font: "Montserrat", size: 0.11, maxChars: 1, case: "upper", hl: "color", hlColor: "#ffd60a" }],
  ["Заливка", { ...P0, font: "Montserrat", size: 0.07, maxChars: 16, hl: "fill", hlColor: "#ff9f0a", in: "up" }],
  ["Неон", { ...P0, font: "Rubik", size: 0.07, maxChars: 16, shadow: 0, glow: 0.8, glowColor: "#bf5af2", hl: "color", hlColor: "#ff9ff3", in: "fade", loop: "pulse" }],
  ["Подложка", { ...P0, font: "Inter", size: 0.055, maxChars: 22, shadow: 0, bg: 0.75, bgColor: "#000000", hl: "color", hlColor: "#ffd60a", in: "fade" }],
  ["Градиент", { ...P0, font: "Montserrat", size: 0.08, maxChars: 14, case: "upper", color: "#ffd60a", color2: "#ff375f", hl: "pop", hlColor: "#ffffff", in: "zoom" }],
  ["Печать", { ...P0, font: "Inter", size: 0.06, maxChars: 20, hl: "none", in: "type", inDur: 0.5 }],
  ["Рукой", { ...P0, font: "Caveat", size: 0.1, maxChars: 18, hl: "under", hlColor: "#ff375f", in: "wipe", inDur: 0.35 }],
  ["Удар", { ...P0, font: "Montserrat", size: 0.085, maxChars: 12, case: "upper", hl: "bounce", hlColor: "#ffd60a", in: "stomp", inDur: 0.2 }],
  ["Тишина", { ...P0, font: "Inter", size: 0.05, maxChars: 24, dim: true, hl: "none", in: "fade" }],
  ["Контур", { ...P0, font: "Montserrat", size: 0.075, maxChars: 14, case: "upper", stroke: 0.16, shadow: 0, hl: "color", hlColor: "#ffd60a" }],
  ["Таблетка", { ...P0, font: "Inter", size: 0.055, maxChars: 18, color: "#000000", shadow: 0, bg: 1, bgColor: "#ffffff", bgRadius: 0.7, bgPad: 0.3, hl: "color", hlColor: "#ff375f", in: "pop" }],
  ["Кино", { ...P0, font: "Oswald", size: 0.06, maxChars: 26, case: "upper", ls: 0.18, hl: "none", in: "fade", inDur: 0.5, out: "fade", outDur: 0.3 }],
  ["Высокий", { ...P0, font: "Oswald", size: 0.075, maxChars: 12, case: "upper", sy: 1.8, sx: 0.85, hl: "color", hlColor: "#30d158", in: "wipeUp" }],
  ["Огонь", { ...P0, font: "Rubik", size: 0.08, maxChars: 12, case: "upper", color: "#ffd60a", color2: "#ff453a", glow: 0.5, glowColor: "#ff9f0a", shadow: 0, hl: "bounce", hlColor: "#ffffff", in: "stomp", inDur: 0.2 }],
  ["Мягкий", { ...P0, font: "Caveat", size: 0.095, maxChars: 20, color: "#ffffff", hl: "keep", hlColor: "#ffd9a8", in: "letters", inDur: 0.5, out: "fade" }],
  ["Субтитр", { ...P0, font: "Inter", size: 0.045, maxChars: 30, y: 0.86, hl: "none", in: "none", bg: 0.55, bgRadius: 0.15, shadow: 0 }],
  ["Волна", { ...P0, font: "Rubik", size: 0.075, maxChars: 14, color: "#40c8e0", color2: "#0a84ff", hl: "none", in: "letters", inDur: 0.5, loop: "wave" }],
];
const GAP = 0.6, TAIL = 0.35;   // пауза, после которой начинается новая строка; сколько строка держится после последнего слова
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const eo = (p) => 1 - Math.pow(1 - p, 3);
const back = (p) => 1 + 2.70158 * Math.pow(p - 1, 3) + 1.70158 * Math.pow(p - 1, 2);
const bounce = (p) => { const n = 7.5625, d = 2.75; return p < 1 / d ? n * p * p : p < 2 / d ? n * (p -= 1.5 / d) * p + 0.75 : p < 2.5 / d ? n * (p -= 2.25 / d) * p + 0.9375 : n * (p -= 2.625 / d) * p + 0.984375; };

// Кривые движения анимаций (как резко или плавно идёт появление/исчезание). "auto" — как задумано у самой анимации.
export const EASES = [["auto", "Как задумано"], ["linear", "Ровно"], ["out", "Плавная остановка"], ["in", "Разгон"], ["inout", "Плавно"],
  ["snap", "Резко"], ["back", "С перелётом"], ["bounce", "Отскок"], ["elastic", "Пружина"]];
export function ease(name, p) {
  p = clamp(p, 0, 1);
  switch (name) {
    case "linear": return p;
    case "out": return 1 - Math.pow(1 - p, 3);
    case "in": return p * p * p;
    case "inout": return p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2;
    case "snap": return 1 - Math.pow(1 - p, 7);
    case "back": return back(p);
    case "bounce": return bounce(p);
    case "elastic": return p === 0 || p === 1 ? p : Math.pow(2, -10 * p) * Math.sin((p * 10 - 0.75) * (2 * Math.PI / 3)) + 1;
    default: return 1 - Math.pow(1 - p, 3);
  }
}

// Настройки с умолчаниями; понимает проекты, сделанные до расширения (anim, active, box, upper).
export function normStyle(style) {
  const s = { ...SUB_DEFAULT, ...(style || {}) }, o = style || {};
  if (o.anim && !o.hl) { s.hl = o.box ? "box" : o.anim === "highlight" ? "color" : o.anim === "pop" ? "pop" : "none"; s.reveal = o.anim === "reveal"; s.in = o.anim === "none" ? "none" : "pop"; s.inDur = 0.12; }
  if (o.active && !o.hlColor) s.hlColor = o.active;
  if (o.upper && !o.case) s.case = "upper";
  return s;
}
const show = (text, st) => { const s = st.punct ? text : text.replace(/[.,!?;:…«»"()—–]+/g, "").trim(); return st.case === "upper" ? s.toUpperCase() : st.case === "lower" ? s.toLowerCase() : s; };

// clips: клипы дорожки по порядку; words: { файл: [{ text, start, end, em?, br?, nb? }] } во времени исходника
// (em — ключевое слово, br — после слова новая строка, nb — после слова строку не рвать).
// Возвращает строки во времени ролика: [{ start, end, key, i0, i1, raw, words: [{ text, start, end, em }] }]
export function buildLines(clips, words, style) {
  const st = normStyle(style), lines = [];
  let at = 0, carry = null, carryChars = 0;
  for (const [ci, c] of clips.entries()) {
    const len = clipLen(c), list = (words && words[c.media]) || [], from = lines.length;   // скорость клипа растягивает/сжимает речь
    // строка, у которой последнее слово клипа помечено nb, продолжается в следующем клипе (по времени ролика)
    let cur = carry, chars = carry ? carryChars : 0;
    carry = null;
    const close = () => { if (cur) { lines.push(cur); cur = null; } };
    list.forEach((w, i) => {
      const mid = (w.start + w.end) / 2;
      if (mid < c.in || mid >= c.out) return;
      const own = () => (w.ls ? normStyle({ ...style, ...w.ls }) : st);   // строка со своими настройками: они записаны у её первого слова
      let text = show(w.text, cur ? cur.eff : own());
      if (!text) return;
      const s = at + clamp(outAt(c, w.start), 0, len), e = at + clamp(outAt(c, w.end), 0, len);   // скорость и кривые растягивают речь
      if (cur) {
        const last = cur.lastW, prev = cur.words[cur.words.length - 1];
        if (last.rb) chars = 0;   // новый ряд внутри того же субтитра — счёт букв ряда заново
        else if (last.br || (!last.nb && (w.ls || s - prev.end > GAP || chars + 1 + text.length > cur.eff.maxChars || /[.!?…]$/.test(last.text)))) close();
      }
      if (!cur) { const eff = own(); text = show(w.text, eff); if (!text) return; cur = { start: s, end: e, key: c.media, i0: i, i1: i, words: [], eff, style: w.ls ? noKeys(w.ls) : null, ...(w.ls && w.ls.keys && w.ls.keys.length ? { keys: w.ls.keys } : {}) }; chars = 0; }
      cur.words.push({ text, start: s, end: Math.max(e, s + 0.01), em: !!w.em, ...(w.ws ? { style: w.ws } : {}), ...(w.rb ? { rb: true } : {}), ...(w.rs ? { rs: w.rs } : {}) });
      if (cur.key === c.media) cur.i1 = i; else cur.cross = true;
      cur.lastW = w; cur.end = Math.max(e, s + 0.01); chars += (chars ? 1 : 0) + text.length;
    });
    if (cur && cur.lastW && cur.lastW.nb && ci < clips.length - 1) { carry = cur; carryChars = chars; cur = null; }
    close();
    for (let k = from; k < lines.length; k++) lines[k].clipEnd = at + len;
    at += len - overlapAfter(clips, ci);   // наплыв: следующий клип начинается раньше
  }
  // слой и своё время строки (записаны у первого слова): layer — этаж на таймлайне, mv — сдвиг, ds/de — начало и конец
  lines.forEach((l) => { delete l.eff; delete l.lastW; l.layer = (l.style && l.style.layer) | 0; });
  lines.forEach((l, i) => {
    const o = l.style || {};
    let next = null;
    if (!l.layer) for (let k = i + 1; k < lines.length; k++) if (!lines[k].layer) { next = lines[k]; break; }
    l.end = o.de != null || l.layer ? l.end + TAIL + (o.de || 0) : Math.min(l.end + TAIL, next ? next.start : Infinity, l.clipEnd + TAIL);
    l.raw = l.cross ? l.words.map((w) => w.text).join(" ") : ((words[l.key] || []).slice(l.i0, l.i1 + 1)).map((w) => w.text).join(" ");
    const sh = (st.shift || 0) + (o.mv || 0);
    if (sh) { l.start += sh; l.end += sh; for (const w of l.words) { w.start += sh; w.end += sh; } }
    if (o.ds) l.start = Math.min(l.end - 0.1, Math.max(0, l.start + o.ds));
    if (l.end < l.start + 0.1) l.end = l.start + 0.1;
  });
  // обычная строка не залезает на следующую того же слоя
  lines.forEach((l, i) => { if (l.layer || (l.style && l.style.de != null)) return; for (let k = i + 1; k < lines.length; k++) if (!lines[k].layer) { l.end = Math.max(l.start + 0.1, Math.min(l.end, lines[k].start)); break; } });
  return lines;
}

// ключи строки субтитра (место и размер во времени, t — от начала строки) лежат в её настройках (ls.keys), но в стиль не идут
const noKeys = (o) => { if (!o.keys) return o; const { keys, ...r } = o; return r; };
// Титры: свой текст поверх видео, не привязанный к речи. Тот же движок и те же стили, что у субтитров.
export const TEXT_DEFAULT = { font: "Montserrat", size: 0.08, y: 0.3, wrap: 0.85, maxChars: 99, hl: "none", in: "pop", inDur: 0.3, out: "fade", outDur: 0.25, shadow: 0.35, stroke: 0 };
// texts: [{ id, text, start, end, layer, style }] → строки для drawSubs (у каждой свой полный стиль). Слова раскладываются
// по первым секундам титра, чтобы работали «по словам», «по буквам» и подсветка слов.
export function textLines(texts) {
  return (texts || []).filter((x) => x.text && x.text.trim() && x.end > x.start).map((x) => {
    const st = normStyle({ ...TEXT_DEFAULT, ...(x.style || {}) }), toks = [];
    x.text.split("\n").forEach((row, r, all) => { const ws = row.trim().split(/\s+/).filter(Boolean); ws.forEach((w, i) => toks.push({ text: show(w, st), br: i === ws.length - 1 && r < all.length - 1 })); });
    const n = toks.length, span = Math.min((x.end - x.start) * 0.6, n * 0.3);
    return { start: x.start, end: x.end, layer: 100 + (x.layer | 0), style: st, raw: x.text, text: true, ...(x.keys && x.keys.length ? { keys: x.keys } : {}),
      words: toks.map((w, i) => ({ ...w, start: x.start + span * i / n, end: x.start + span * (i + 1) / n })) };
  });
}

// Полоса кадра, в которую попадают субтитры (сборщик рисует и накладывает только её). Чётные числа.
export function band(W, H, style, lines, clouds) {
  if ((lines || []).some((l) => l.keys || l.words.some((w) => w.rb)) || (clouds || []).some((c) => c.keys && c.keys.length)) return { y: 0, h: H };   // текст по ключам или в несколько рядов — весь кадр
  let y0 = H, y1 = 0;
  for (const c0 of clouds || []) { const c = { ...CLOUD_DEFAULT, ...c0 }; y0 = Math.min(y0, (c.y - c.h / 2) * H - 2); y1 = Math.max(y1, (c.y + c.h / 2) * H + 2); }
  const seen = new Set();
  for (const ov of (lines || []).length ? [null, ...lines.map((l) => l.style).filter(Boolean)] : []) {
    if (seen.has(ov)) continue; seen.add(ov);
    const st = normStyle(ov ? { ...style, ...ov } : style);
    if (st.rot) return { y: 0, h: H };
    const px = st.size * W * Math.max(1, ...(lines || []).flatMap((l) => l.words.map((w) => (w.style?.size || st.size) / st.size)));
    const half = Math.max(px * st.lh * 2.2 + px * 3, st.cloud > 0 ? (px * st.lh * 1.5 + px * 0.9) * st.cloudSize * st.cloudTall * 1.1 : 0) * Math.max(1, st.sy);
    y0 = Math.min(y0, st.y * H - half); y1 = Math.max(y1, st.y * H + half);
  }
  const y = Math.floor(clamp(y0, 0, H) / 2) * 2, y2 = Math.ceil(clamp(y1, 0, H) / 2) * 2;
  return { y, h: Math.max(2, y2 - y) };
}

// Облако: мягкий овал-затемнение, отдельный объект ролика со своим местом и временем (не привязан к субтитрам).
export const CLOUD_DEFAULT = { x: 0.5, y: 0.72, w: 0.8, h: 0.16, a: 0.6, soft: 0.6, color: "#000000", fade: 0.25 };
export function drawClouds(ctx, W, H, t, clouds) {
  let any = false;
  for (const c0 of clouds || []) {
    if (t < c0.start || t >= c0.end) continue;
    let c = { ...CLOUD_DEFAULT, ...c0 };
    if (c0.keys && c0.keys.length) c = { ...c, ...keyedAt(c0.keys, t - c0.start, CLOUD_KEYS, c) };   // ключи: плавно переезжает и меняет размер
    const k = c.fade > 0 ? clamp(Math.min(t - c.start, c.end - t) / c.fade, 0, 1) : 1, a = c.a * k;
    if (a <= 0.001) continue;
    ctx.save(); ctx.translate(c.x * W, c.y * H); ctx.scale(c.w * W / 2, c.h * H / 2);
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 1), core = clamp(1 - c.soft, 0, 0.95) * 0.9;
    for (let n = 0; n <= 8; n++) { const u = n / 8; g.addColorStop(core + (1 - core) * u, rgba(c.color, a * Math.pow(Math.cos(u * Math.PI / 2), 2))); }
    if (core > 0) g.addColorStop(0, rgba(c.color, a));
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, 1, 0, Math.PI * 2); ctx.fill(); ctx.restore();
    any = true;
  }
  return any;
}

// Маска клипа: видно только внутри фигуры (или только снаружи, если invert), остальное — чёрное. Края можно растушевать.
// Рисуется первой в общем слое (под облаками и субтитрами), поэтому превью и готовое видео совпадают.
export const MASK_DEFAULT = { shape: "rect", x: 0.5, y: 0.5, w: 0.8, h: 0.5, rot: 0, feather: 0.06, round: 0.12, invert: false };
// как в CapCut: линейная (одна граница), зеркальная (полоса), круг, прямоугольник, сердце, звезда
export const MASK_SHAPES = [["none", "Нет"], ["line", "Линейная"], ["band", "Зеркальная"], ["ellipse", "Круг"], ["rect", "Прямоугольник"], ["heart", "Сердце"], ["star", "Звезда"]];
// контур сердца и звезды в рамке w×h с центром в (0, 0)
export function maskPath(ctx, shape, w, h) {
  if (shape === "heart") {
    for (let i = 0; i <= 96; i++) {
      const a = (i / 96) * Math.PI * 2, x = 16 * Math.sin(a) ** 3, y = 13 * Math.cos(a) - 5 * Math.cos(2 * a) - 2 * Math.cos(3 * a) - Math.cos(4 * a);
      const X = (x / 16) * w / 2, Y = -((y + 2.5) / 14.5) * h / 2;
      if (i) ctx.lineTo(X, Y); else ctx.moveTo(X, Y);
    }
  } else {   // звезда: 5 лучей, внутренний радиус 0,42
    for (let i = 0; i <= 10; i++) {
      const a = -Math.PI / 2 + (i * Math.PI) / 5, r = i % 2 ? 0.42 : 1, X = Math.cos(a) * r * w / 2, Y = (Math.sin(a) * r + 0.1) * h / 2;
      if (i) ctx.lineTo(X, Y); else ctx.moveTo(X, Y);
    }
  }
  ctx.closePath();
}
// m.xf = { x, y, s, rot } — кадр клипа, к которому привязана маска (как в CapCut Pro: маска едет и растёт вместе с клипом):
// фигура ставится в координатах кадра клипа; заливка вокруг — по всему кадру ролика. img — картинка-фон за маской (cover).
export function drawMask(ctx, W, H, m0, img) {
  if (!m0 || !m0.shape || m0.shape === "none") return false;
  const m = { ...MASK_DEFAULT, ...m0 }, xf = m.xf, S = Math.max(W, H) * (xf ? Math.max(1, xf.s || 1) : 1), f = m.feather * Math.min(W, H) * 0.5 * (xf ? xf.s || 1 : 1), w = m.w * W, h = m.h * H, OFF = S * 4;
  ctx.save();
  ctx.fillStyle = "#000000";
  if (!m.invert) { ctx.fillRect(0, 0, W, H); ctx.globalCompositeOperation = "destination-out"; }
  // растушёвка: сама фигура рисуется далеко за кадром, в кадр попадает только её размытая «тень»
  const soft = f > 0.5;
  if (soft) { ctx.shadowColor = "#000000"; ctx.shadowBlur = f * 2; ctx.shadowOffsetX = -OFF; }
  if (soft) ctx.translate(OFF, 0);
  if (xf) { ctx.translate(W / 2 + (xf.x || 0) * W, H / 2 + (xf.y || 0) * H); ctx.rotate((xf.rot || 0) * Math.PI / 180); ctx.scale(xf.s || 1, xf.s || 1); ctx.translate(-W / 2, -H / 2); }
  ctx.translate(m.x * W, m.y * H); ctx.rotate(m.rot * Math.PI / 180);
  ctx.beginPath();
  if (m.shape === "ellipse") ctx.ellipse(0, 0, w / 2, h / 2, 0, 0, Math.PI * 2);
  else if (m.shape === "band") ctx.rect(-3 * S, -h / 2, 6 * S, h);
  else if (m.shape === "line") ctx.rect(-3 * S, 0, 6 * S, 3 * S);
  else if (m.shape === "heart" || m.shape === "star") maskPath(ctx, m.shape, w, h);
  else if (ctx.roundRect) ctx.roundRect(-w / 2, -h / 2, w, h, m.round * Math.min(w, h) / 2);
  else ctx.rect(-w / 2, -h / 2, w, h);
  ctx.fill();
  ctx.restore();
  // за маской: картинка (как фон в CapCut Pro), цвет (fill, по умолчанию чёрный) или градиент сверху вниз fill → fill2
  if (img && img.width) {
    ctx.save(); ctx.globalCompositeOperation = "source-in";
    const k = Math.max(W / img.width, H / img.height), iw = img.width * k, ih = img.height * k;
    ctx.drawImage(img, (W - iw) / 2, (H - ih) / 2, iw, ih); ctx.restore();
  } else if ((m.fill && m.fill !== "#000000") || m.fill2) {
    ctx.save(); ctx.globalCompositeOperation = "source-in";
    if (m.fill2) { const g = ctx.createLinearGradient(0, 0, 0, H); g.addColorStop(0, m.fill || "#000000"); g.addColorStop(1, m.fill2); ctx.fillStyle = g; }
    else ctx.fillStyle = m.fill;
    ctx.fillRect(0, 0, W, H); ctx.restore();
  }
  return true;
}

// Маска не меняется от кадра к кадру — считаем её один раз и дальше просто накладываем готовую (размытие края на 4K
// дорогое: без этого каждый кадр считался бы секунды). make(w, h) → новый холст.
const maskCache = new Map();
// Маски ролика — отдельные объекты на своей дорожке (P.masks / задание subs.masks): какая действует в момент t и какая она
// в этот миг (ключи: место, размер, поворот, растушёвка). Возвращает маску без времени и ключей — для drawMaskCached.
export function maskAt(masks, t) {
  const m = (masks || []).find((x) => t >= x.start && t < x.end && x.shape && x.shape !== "none");
  if (!m) return null;
  const { id, start, end, keys, ...rest } = m;
  return keys && keys.length ? { ...rest, ...keyedAt(keys, t - start, MASKT_KEYS, { ...MASK_DEFAULT, ...rest }) } : rest;
}
// xfOf(m, t) — кадр клипа маски в превью; в задании сборщику — m.xf (постоянный) или m.xfk [[t, x, y, s, rot], …] (по ролику)
export function xfAt(m, t) {
  const K = m.xfk; if (!K || !K.length) return m.xf || null;
  if (t <= K[0][0]) return { x: K[0][1], y: K[0][2], s: K[0][3], rot: K[0][4] };
  let i = 0; while (i < K.length - 2 && t > K[i + 1][0]) i++;
  const a = K[i], b = K[Math.min(i + 1, K.length - 1)], u = b[0] > a[0] ? Math.min(1, Math.max(0, (t - a[0]) / (b[0] - a[0]))) : 0, L = (j) => a[j] + (b[j] - a[j]) * u;
  return { x: L(1), y: L(2), s: L(3), rot: L(4) };
}
export function masksAt(masks, t, xfOf) {
  return (masks || []).filter((x) => t >= x.start && t < x.end && x.shape && x.shape !== "none").map((m) => {
    const { id, start, end, keys, xfk, clip, cs, ...rest } = m, xf = xfOf ? xfOf(m, t) : xfAt(m, t);
    const r = keys && keys.length ? { ...rest, ...keyedAt(keys, t - start, MASKT_KEYS, { ...MASK_DEFAULT, ...rest }) } : rest;
    if (xf) r.xf = { x: +xf.x.toFixed(5), y: +xf.y.toFixed(5), s: +xf.s.toFixed(5), rot: +xf.rot.toFixed(3) }; else delete r.xf;
    return r;
  });
}
export function drawMaskCached(ctx, W, H, m, make, imgOf) {
  if (!m || !m.shape || m.shape === "none") return false;
  const img = imgOf ? imgOf(m) : null;   // картинка-фон за маской: imgOf(маска) → загруженная картинка или null
  const key = W + "x" + H + JSON.stringify(m) + (img ? ":i" : "");
  let c = maskCache.get(key);
  if (!c) {
    c = make(W, H); drawMask(c.getContext("2d"), W, H, m, img);
    maskCache.set(key, c);
    if (maskCache.size > 12) maskCache.delete(maskCache.keys().next().value);
  }
  ctx.drawImage(c, 0, 0);
  return true;
}

// Переходы на стыке клипов: закрывают кадр и открывают следующий (рисуются поверх видео, в общем слое).
export const TRANSITIONS = [["none", "Нет"], ["dissolve", "Наплыв"], ["black", "Затемнение"], ["white", "Вспышка"], ["wipe", "Шторка"], ["iris", "Круг"], ["blinds", "Жалюзи"], ["bars", "Кино-полосы"]];
// list: [{ at — секунда стыка, kind, dur }]
export function drawTransitions(ctx, W, H, t, list) {
  let any = false;
  for (const x of list || []) {
    const d = Math.max(0.05, x.dur || 0.5), p = (t - (x.at - d / 2)) / d;
    if (p <= 0 || p >= 1 || !x.kind || x.kind === "none" || x.kind === "dissolve") continue;   // наплыв — смешение самих клипов, не рисунок
    const c0 = 1 - Math.abs(2 * p - 1), c = c0 * c0 * (3 - 2 * c0);   // 0 → 1 (стык) → 0
    ctx.save();
    ctx.fillStyle = x.kind === "white" ? "#ffffff" : x.color || "#000000";
    if (x.kind === "black" || x.kind === "white") { ctx.globalAlpha = c; ctx.fillRect(0, 0, W, H); }
    else if (x.kind === "wipe") { const e = p < 0.5 ? c : 1; const x0 = p < 0.5 ? 0 : W * (1 - c); ctx.fillRect(x0, 0, p < 0.5 ? W * e : W - x0, H); }
    else if (x.kind === "iris") { const R = Math.hypot(W, H) / 2 * (1 - c); ctx.beginPath(); ctx.rect(0, 0, W, H); ctx.arc(W / 2, H / 2, Math.max(0.5, R), 0, Math.PI * 2, true); ctx.fill("evenodd"); }
    else if (x.kind === "blinds") { const n = 8, bh = H / n; for (let i = 0; i < n; i++) ctx.fillRect(0, i * bh, W, bh * c + 0.5); }
    else if (x.kind === "bars") { const bh = H / 2 * c; ctx.fillRect(0, 0, W, bh); ctx.fillRect(0, H - bh, W, bh); }
    ctx.restore();
    any = true;
  }
  return any;
}

function rgba(hex, a) {
  const n = parseInt((hex || "#000000").slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

// Нарисовать субтитры момента t (секунды ролика) на холсте W×H. Возвращает true, если что-то нарисовано.
export function drawSubs(ctx, W, H, t, lines, style) {
  // на экране может быть несколько строк сразу — по одной с каждого слоя; верхние слои рисуются поверх
  const act = lines.filter((l) => t >= l.start && t < l.end).sort((a, b) => (a.layer | 0) - (b.layer | 0));
  for (const line of act) drawLine(ctx, W, H, t, line, style);
  return act.length > 0;
}
// Субтитр в несколько рядов (rb — после слова новый ряд, rs — стиль ряда у его первого слова: шрифт, размер, цвет,
// анимация…). Ряды стоят друг над другом; «низ блока» (anchor bottom) — нижний ряд на месте обычного субтитра, верхние
// растут вверх. Ряд появляется, когда звучит его первое слово (rowsAt "speech"), или все сразу. Облако — одно на весь блок.
function drawRows(ctx, W, H, t, line, st0) {
  const S = normStyle(st0), groups = [[]];
  line.words.forEach((w, i) => { groups[groups.length - 1].push(w); if (w.rb && i < line.words.length - 1) groups.push([]); });
  const rows = groups.map((ws, i) => {
    const rs = i ? ws[0].rs || {} : {}, st = normStyle({ ...st0, ...rs }), px = st.size * W;
    ctx.save(); ctx.font = `${px}px "${st.font}", sans-serif`;
    const width = ws.reduce((a, w) => a + ctx.measureText(w.text).width, 0) + px * 0.32 * Math.max(0, ws.length - 1);
    ctx.restore();
    const n = Math.max(1, Math.ceil(width / Math.max(1, W * st.wrap / st.sx))), h = n * px * st.lh * st.sy;
    return { ws, rs, st, h, w: Math.min(width, W * st.wrap), start: i && S.rowsAt === "speech" ? Math.max(line.start, ws[0].start) : line.start };
  });
  const gap = S.rowGap * S.size * W, total = rows.reduce((a, r) => a + r.h, 0) + gap * (rows.length - 1);
  let y = S.anchor === "center" ? S.y * H + total / 2 : S.y * H + rows[rows.length - 1].h / 2;   // низ блока
  for (let i = rows.length - 1; i >= 0; i--) { rows[i].cy = y - rows[i].h / 2; y -= rows[i].h + gap; }
  if (S.cloud > 0 && t >= line.start) {   // одно облако под всем блоком; проявляется и исчезает вместе со строкой
    const vis = rows.filter((r) => t >= r.start), top = Math.min(...vis.map((r) => r.cy - r.h / 2)), bot = Math.max(...vis.map((r) => r.cy + r.h / 2));
    const bw = Math.max(...vis.map((r) => r.w)), px = S.size * W, fade = Math.min(clamp((t - line.start) / 0.25, 0, 1), clamp((line.end - t) / 0.25, 0, 1));
    const rx = (bw / 2 + px * 1.2) * S.cloudSize, ry = ((bot - top) / 2 + px * 0.9) * S.cloudSize * S.cloudTall;
    ctx.save(); ctx.translate(S.x * W, (top + bot) / 2); ctx.scale(rx, ry);
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 1), core = clamp(1 - S.cloudSoft, 0, 0.95) * 0.9, a = S.cloud * fade;
    for (let k = 0; k <= 8; k++) { const u = k / 8; g.addColorStop(core + (1 - core) * u, rgba(S.cloudColor, a * Math.pow(Math.cos(u * Math.PI / 2), 2))); }
    if (core > 0) g.addColorStop(0, rgba(S.cloudColor, a));
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, 1, 0, Math.PI * 2); ctx.fill(); ctx.restore();
  }
  for (const r of rows) {
    if (t < r.start) continue;
    drawLine(ctx, W, H, t, { ...line, row: true, keys: undefined, start: r.start, words: r.ws.map((w) => ({ ...w, rb: false })), style: { ...st0, ...r.rs, y: r.cy / H, cloud: 0 } }, {});
  }
  return true;
}
function drawLine(ctx, W, H, t, line, style) {
  let st0 = line.style ? { ...style, ...line.style } : style;
  if (line.keys) st0 = { ...st0, ...keyedAt(line.keys, t - line.start, TXT_KEYS, normStyle(st0)) };   // ключевые кадры текста: место и размер
  if (!line.row && line.words.some((w) => w.rb)) return drawRows(ctx, W, H, t, line, st0);
  const st = normStyle(st0), px = st.size * W, lh = px * st.lh, maxW = W * st.wrap / st.sx, sp = Math.max(0, px * 0.32 + (st.ls + st.ws) * px), ls = st.ls * px;
  const perChar = st.in === "letters" || st.in === "type" || st.loop === "wave" || ls !== 0;
  ctx.save();
  const fontOf = (w) => `${(w && w.style && w.style.size ? w.style.size * W : px)}px "${(w && w.style && w.style.font) || st.font}", sans-serif`;
  ctx.font = fontOf(null); ctx.textBaseline = "alphabetic"; ctx.textAlign = "left"; ctx.lineJoin = "round"; ctx.lineCap = "round";

  // ——— раскладка: слова по рядам, буквы внутри слов
  const rows = [[]]; let rw = 0, gi = 0;
  line.words.forEach((w, wi) => {
    let width, chars = null;
    const font = fontOf(w); ctx.font = font;   // у слова может быть свой шрифт и размер
    if (perChar) {
      chars = []; let prev = 0;
      const arr = [...w.text];
      arr.forEach((ch, i) => { const adv = ctx.measureText(arr.slice(0, i + 1).join("")).width; chars.push({ ch, x: prev + i * ls, w: adv - prev, gi: gi++ }); prev = adv; });
      width = prev + Math.max(0, arr.length - 1) * ls;
    } else { width = ctx.measureText(w.text).width; gi += w.text.length; }
    if (rows[rows.length - 1].length && (rw + sp + width > maxW || (wi > 0 && (line.words[wi - 1].br || line.words[wi - 1].rb)))) { rows.push([]); rw = 0; }   // br — своя новая строка (титры)
    const row = rows[rows.length - 1];
    const x = rw + (row.length ? sp : 0);
    row.push({ w, wi, width, x, chars, font, px: w.style && w.style.size ? w.style.size * W : px }); rw = x + width; row.width = rw;
  });
  const nChars = Math.max(1, gi), nWords = line.words.length;
  const blockW = Math.max(...rows.map((r) => r.width)), blockH = rows.length * lh;
  const X = st.x * W, cy = st.y * H, top = cy - blockH / 2, left = X - blockW / 2;
  rows.forEach((row, r) => { row.x0 = st.align === "left" ? left : st.align === "right" ? left + blockW - row.width : X - row.width / 2; row.base = top + r * lh + (lh - px) / 2 + px * 0.82; });

  // ——— движение всей строки: появление, исчезание, постоянное
  const tau = t - line.start;
  const F = { a: st.opacity, dx: 0, dy: 0, sx: 1, sy: 1, r: st.rot * Math.PI / 180, clip: null };
  const fx = (kind, p, dir, how) => {      // p: 0 — не видно, 1 — на месте; dir: +1 появление, −1 исчезание; how — кривая движения
    const own = how && how !== "auto", e = own ? ease(how, p) : eo(p);
    switch (kind) {
      case "fade": F.a *= own ? clamp(e, 0, 1) : p; break;
      case "pop": { const s = own ? e : dir > 0 ? back(p) : e; F.sx *= s; F.sy *= s; F.a *= Math.min(1, p * 3); break; }
      case "zoom": { const s = 1.6 - 0.6 * e; F.sx *= s; F.sy *= s; F.a *= p; break; }
      case "up": F.dy += dir * (1 - e) * px * 0.8 * st.inDist; F.a *= p; break;
      case "down": F.dy -= dir * (1 - e) * px * 0.8 * st.inDist; F.a *= p; break;
      case "left": F.dx -= dir * (1 - e) * px * 1.6 * st.inDist; F.a *= p; break;
      case "right": F.dx += dir * (1 - e) * px * 1.6 * st.inDist; F.a *= p; break;
      case "drop": F.dy -= (1 - (own ? e : bounce(p))) * px * 1.6 * st.inDist; F.a *= Math.min(1, p * 4); break;
      case "squash": F.sy *= 0.6 + 0.4 * e; F.sx *= 1.15 - 0.15 * e; F.a *= clamp(e, 0, 1); break;   // сплющено-растянуто: по высоте 0,6→1, по ширине 1,15→1
      case "stomp": { const s = p < 0.7 ? 2.4 - 1.5 * (p / 0.7) : 0.9 + 0.1 * ((p - 0.7) / 0.3); F.sx *= s; F.sy *= s; F.a *= Math.min(1, p * 5); break; }
      case "spring": { const k = 1 + 0.5 * Math.cos(p * Math.PI * 3) * (1 - p); F.sy *= k; F.sx *= 2 - k; F.a *= Math.min(1, p * 4); break; }
      case "spin": F.r += (1 - e) * -0.4; F.sx *= 0.5 + 0.5 * e; F.sy *= 0.5 + 0.5 * e; F.a *= p; break;
      case "flip": F.sy *= Math.max(0.001, e); break;
      case "wipe": F.clip = dir > 0 ? [0, 0, e, 1] : [1 - e, 0, 1, 1]; break;
      case "wipeUp": F.clip = [0, 1 - e, 1, 1]; break;
      case "wipeC": F.clip = [0.5 - 0.5 * e, 0, 0.5 + 0.5 * e, 1]; break;
    }
  };
  if (st.in !== "none") fx(st.in, clamp(tau / Math.max(0.01, st.inDur), 0, 1), 1, st.inEase);
  if (st.out !== "none") { const q = clamp((line.end - t) / Math.max(0.01, st.outDur), 0, 1); if (q < 1) fx(st.out, q, -1, st.outEase); }
  if (st.loop === "pulse") { const s = 1 + 0.05 * Math.sin(tau * 10); F.sx *= s; F.sy *= s; }
  else if (st.loop === "pulse1") { const u = (tau - (st.in !== "none" ? st.inDur : 0)) / 0.35; if (u > 0 && u < 1) { const s = 1 + 0.05 * Math.sin(u * Math.PI); F.sx *= s; F.sy *= s; } }   // один пульс ×1,05 сразу после появления
  else if (st.loop === "shake") { F.dx += px * 0.04 * Math.sin(tau * 47); F.dy += px * 0.04 * Math.sin(tau * 61 + 1); }
  else if (st.loop === "swing") F.r += 0.05 * Math.sin(tau * 4);
  else if (st.loop === "float") F.dy += px * 0.1 * Math.sin(tau * 3);
  if (F.a <= 0.001) { ctx.restore(); return true; }
  ctx.translate(X + F.dx, cy + F.dy); ctx.rotate(F.r); ctx.scale(F.sx * st.sx, F.sy * st.sy); ctx.translate(-X, -cy);   // sx, sy — ширина и высота букв
  ctx.globalAlpha = clamp(F.a, 0, 1);
  // ——— облако: мягкое овальное затемнение под текстом (рисуется до «шторок», чтобы они его не обрезали)
  if (st.cloud > 0) {
    const rx = (blockW / 2 + px * 1.2) * st.cloudSize, ry = (blockH / 2 + px * 0.9) * st.cloudSize * st.cloudTall;
    ctx.save(); ctx.translate(X, cy); ctx.scale(rx, ry);
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 1), core = clamp(1 - st.cloudSoft, 0, 0.95) * 0.9;
    for (let n = 0; n <= 8; n++) { const u = n / 8, r = core + (1 - core) * u; g.addColorStop(r, rgba(st.cloudColor, st.cloud * Math.pow(Math.cos(u * Math.PI / 2), 2))); }
    if (core > 0) g.addColorStop(0, rgba(st.cloudColor, st.cloud));
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, 1, 0, Math.PI * 2); ctx.fill(); ctx.restore();
  }
  if (F.clip) {
    const m = px * 0.6, bx = left - m, by = top - m, bw = blockW + 2 * m, bh = blockH + 2 * m;
    ctx.beginPath(); ctx.rect(bx + bw * F.clip[0], by + bh * F.clip[1], bw * (F.clip[2] - F.clip[0]), bh * (F.clip[3] - F.clip[1])); ctx.clip();
  }
  const rr = (x, y, w, h, r) => { ctx.beginPath(); if (ctx.roundRect) ctx.roundRect(x, y, w, h, Math.min(r, h / 2, w / 2)); else ctx.rect(x, y, w, h); ctx.fill(); };

  // ——— фон под рядами
  if (st.bg > 0) {
    ctx.fillStyle = rgba(st.bgColor, st.bg);
    const pad = st.bgPad * px;
    for (const row of rows) rr(row.x0 - pad * 1.4, row.base - px * 0.86 - pad, row.width + pad * 2.8, px * 1.1 + pad * 2, st.bgRadius * px);
  }

  // ——— что рисовать: слова или буквы, каждая со своим движением и цветом
  const ops = [];
  for (const row of rows) for (const it of row) {
    const w = it.w, next = line.words[it.wi + 1], spoken = t >= w.start, active = spoken && t < (next ? next.start : line.end);
    if (st.reveal && !spoken) continue;
    const ws = w.style || {};
    let fill = ws.color || st.color, scale = 1, alpha = 1, sweep = null, lift = 0, glowing = false;
    if (w.em && !ws.color) { fill = st.emColor; scale = 1.1; }
    if (st.dim && !spoken) alpha = 0.4;
    const x = row.x0 + it.x, mx = x + it.width / 2, my = row.base - px * 0.34;
    if (active) {
      if (st.hl === "color" || st.hl === "pop" || st.hl === "bounce") fill = st.hlColor;
      if (st.hl === "bounce") lift = -px * 0.28 * Math.sin(clamp((t - w.start) / 0.22, 0, 1) * Math.PI);
      if (st.hl === "glow") glowing = true;
      if (st.hl === "pop") scale *= 1 + 0.14 * Math.sin(clamp((t - w.start) / 0.1, 0, 1) * Math.PI / 2);
      if (st.hl === "box") { ctx.fillStyle = st.hlColor; rr(x - px * 0.2, row.base - px * 0.9 - px * 0.08, it.width + px * 0.4, px * 1.12 + px * 0.16, px * 0.22); }
      if (st.hl === "under") { ctx.fillStyle = st.hlColor; rr(x, row.base + px * 0.14, it.width * clamp((t - w.start) / 0.12, 0, 1), px * 0.1, px * 0.05); }
      if (st.hl === "fill") sweep = clamp((t - w.start) / Math.max(0.05, (next ? next.start : w.end) - w.start), 0, 1);
    }
    if ((st.hl === "keep" && spoken) || (st.hl === "fill" && spoken && !active)) fill = st.hlColor;
    if (st.in === "words") { const p = clamp((tau - it.wi * st.inDur * 0.6 / nWords) / (st.inDur * 0.5), 0, 1); scale *= Math.max(0.001, back(p)); alpha *= Math.min(1, p * 3); }
    let wdx = 0, wsy = 1, wsx = 1;
    if (st.wordIn !== "none") {   // слово появляется в миг, когда звучит
      const p = clamp((t - w.start) / Math.max(0.01, st.wordInDur), 0, 1), e = eo(p), d = px * st.wordInDist;
      if (p <= 0) continue;
      switch (st.wordIn) {
        case "fade": alpha *= p; break;
        case "up": alpha *= p; lift += (1 - e) * d; break;
        case "down": alpha *= p; lift -= (1 - e) * d; break;
        case "left": alpha *= p; wdx -= (1 - e) * d * 2; break;
        case "right": alpha *= p; wdx += (1 - e) * d * 2; break;
        case "pop": scale *= Math.max(0.001, back(p)); alpha *= Math.min(1, p * 3); break;
        case "zoom": scale *= 1.4 - 0.4 * e; alpha *= p; break;
        case "squash": wsy = 0.6 + 0.4 * e; wsx = 1.15 - 0.15 * e; alpha *= e; break;
      }
    }
    const units = it.chars ? it.chars.map((c) => ({ text: c.ch, x: x + c.x + wdx, gi: c.gi })) : [{ text: w.text, x: x + wdx, gi: 0 }];
    for (const u of units) {
      let a = alpha, dy = lift;
      if (it.chars) {
        if (st.in === "type" && u.gi >= clamp(tau / Math.max(0.01, st.inDur), 0, 1) * nChars) continue;
        if (st.in === "letters") { const p = clamp((tau - u.gi * st.inDur * 0.6 / nChars) / (st.inDur * 0.4), 0, 1); a *= p; dy += (1 - eo(p)) * px * 0.6; }
        if (st.loop === "wave") dy += px * 0.1 * Math.sin(tau * 6 - u.gi * 0.6);
      }
      if (a > 0.001) ops.push({ text: u.text, x: u.x, base: row.base + dy, mx: mx + wdx, my: my + dy, scale, ssx: wsx, ssy: wsy, a, fill, sweep, wx: x, ww: it.width, font: it.font, px: it.px, glowing,
        own: !!ws.color, c2: ws.color ? ws.color2 || "" : st.color2, sc: ws.strokeColor || st.strokeColor, it: ws.italic ?? st.italic });
    }
  }
  const each = (fn) => { for (const o of ops) { ctx.save(); ctx.globalAlpha *= o.a; ctx.translate(o.mx, o.my); ctx.scale(o.scale * (o.ssx || 1), o.scale * (o.ssy || 1)); if (o.it) ctx.transform(1, 0, -0.2, 1, 0, 0); ctx.translate(-o.mx, -o.my); ctx.font = o.font; fn(o); ctx.restore(); } };

  // ——— свечение, тень, обводка — под всеми буквами
  each((o) => { if (o.glowing) { ctx.shadowColor = st.hlColor; ctx.shadowBlur = px * 0.5; ctx.fillStyle = st.hlColor; ctx.fillText(o.text, o.x, o.base); ctx.fillText(o.text, o.x, o.base); } });
  if (st.glow > 0) each((o) => { ctx.shadowColor = st.glowColor; ctx.shadowBlur = st.glow * px * 0.7; ctx.fillStyle = st.glowColor; ctx.fillText(o.text, o.x, o.base); ctx.fillText(o.text, o.x, o.base); });
  if (st.shadow > 0) each((o) => {
    ctx.shadowColor = rgba(st.shadowColor, 0.85); ctx.shadowBlur = st.shadowBlur * px * 0.4; ctx.shadowOffsetX = st.shadow * px * 0.1; ctx.shadowOffsetY = st.shadow * px * 0.1;
    if (st.stroke > 0) { ctx.strokeStyle = o.sc; ctx.lineWidth = st.stroke * o.px; ctx.strokeText(o.text, o.x, o.base); } else { ctx.fillStyle = st.shadowColor; ctx.fillText(o.text, o.x, o.base); }
  });
  if (st.stroke > 0) each((o) => { ctx.strokeStyle = o.sc; ctx.lineWidth = st.stroke * o.px; ctx.strokeText(o.text, o.x, o.base); });
  // ——— сами буквы
  each((o) => {
    if (o.c2 && (o.own || o.fill === st.color)) { const g = ctx.createLinearGradient(0, o.base - o.px * 0.8, 0, o.base + o.px * 0.1); g.addColorStop(0, o.fill); g.addColorStop(1, o.c2); ctx.fillStyle = g; }
    else ctx.fillStyle = o.fill;
    ctx.fillText(o.text, o.x, o.base);
    if (o.sweep != null) { ctx.beginPath(); ctx.rect(o.wx - px * 0.1, o.base - px * 1.1, (o.ww + px * 0.2) * o.sweep, px * 1.6); ctx.clip(); ctx.fillStyle = st.hlColor; ctx.fillText(o.text, o.x, o.base); }
  });
  ctx.restore();
  return true;
}
