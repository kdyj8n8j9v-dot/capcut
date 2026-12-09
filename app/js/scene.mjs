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
    anims.push({ ...a, t0, t1: t0 + Math.max(0, a.dur ?? 0.5) });
  }
  return { els, anims, lost };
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
