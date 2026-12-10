// Сцена: расчёт времени at (слово / клип / метка / сек) — node tests/scenetest.mjs
import { timeOf, resolveScene, srcToTime, animate, baseProps, sceneGeo, sceneHit, sceneQuad, packEls, unpackEls, insertComp, applyParams, checkScene } from "../app/js/scene.mjs";
let bad = 0;
const eq = (name, got, want) => { const ok = want === null ? got === null : got != null && Math.abs(got - want) < 1e-3; if (!ok) bad++; console.log((ok ? "ok  " : "FAIL") + " " + name + ": " + got + (ok ? "" : " (ждали " + want + ")")); };
const words = { A: [{ text: "раз", start: 1, end: 1.4 }, { text: "два", start: 2, end: 2.5 }, { text: "три", start: 6, end: 6.6 }, { text: "четыре", start: 8, end: 8.5 }] };
const P = { clips: [{ id: "c1", media: "A", in: 0, out: 4 }, { id: "c2", media: "A", in: 5, out: 10 }], words, markers: [{ id: "m1", t: 3.3 }], scene: { v: 1,
  elements: [{ id: "e1", kind: "text", life: { from: { w: ["A", 6] }, to: { w: ["A", 8], edge: "end" } } }],
  anims: [{ id: "a1", target: "e1", prop: "opacity", from: 0, to: 1, dur: 0.3 }, { id: "a2", target: "e1", prop: "x", to: 0.2, at: { w: ["A", 8], d: -0.1 }, dur: 0.4 }] } };
eq("слово во втором клипе", timeOf(P, { w: ["A", 6] }), 5);
eq("конец слова", timeOf(P, { w: ["A", 8], edge: "end" }), 7.5);
eq("слово ищется рядом (6,1 → 6)", timeOf(P, { w: ["A", 6.1] }), 5);
eq("клип: начало", timeOf(P, { c: "c2" }), 4);
eq("клип: конец + сдвиг", timeOf(P, { c: "c2", edge: "end", d: -1 }), 8);
eq("метка", timeOf(P, { m: "m1", d: 0.2 }), 3.5);
eq("секунды", timeOf(P, { t: 2 }), 2);
eq("нет метки", timeOf(P, { m: "zz" }), null);
eq("вырезанный кусок", timeOf(P, { w: ["A", 4.5] }), null);
let r = resolveScene(P);
eq("элемент: появление", r.els.get("e1").from, 5);
eq("элемент: конец", r.els.get("e1").to, 7.5);
eq("анимация от появления", r.anims[0].t0, 5);
eq("анимация от слова со сдвигом", r.anims[1].t0, 6.9);
eq("анимация: конец", r.anims[1].t1, 7.3);
// скорость ×2 у второго клипа и первый клип короче — всё едет за словами
P.clips[0].out = 3; P.clips[1].speed = 2;
eq("скорость ×2: слово", timeOf(P, { w: ["A", 6] }), 3.5);
eq("скорость ×2: конец слова", timeOf(P, { w: ["A", 8], edge: "end" }), 4.75);
// переставили клипы
P.clips.reverse();
eq("перестановка: слово «три»", timeOf(P, { w: ["A", 6] }), 0.5);
eq("перестановка: слово «раз»", timeOf(P, { w: ["A", 1] }), 3.5);
// обратный ход и кривая скорости
P.clips = [{ id: "c1", media: "A", in: 0, out: 4, reverse: true }];
eq("обратный ход", timeOf(P, { w: ["A", 1] }), 3);
P.clips = [{ id: "c1", media: "A", in: 0, out: 4, curve: [[0, 1], [1, 1]] }];
eq("кривая скорости 1×", timeOf(P, { w: ["A", 2] }), 2);
// один кусок в двух клипах: по умолчанию первый, с c — указанный
P.clips = [{ id: "x", media: "A", in: 0, out: 3 }, { id: "y", media: "A", in: 0, out: 3 }];
eq("повтор: первый", srcToTime(P, "A", 2), 2);
eq("повтор: клип y", timeOf(P, { w: ["A", 2], c: "y" }), 5);
// наплыв: второй клип начинается раньше
P.clips = [{ id: "x", media: "A", in: 0, out: 4, tr: { kind: "dissolve", dur: 1 } }, { id: "y", media: "A", in: 5, out: 10 }];
eq("наплыв", timeOf(P, { w: ["A", 6] }), 4);
r = resolveScene({ ...P, scene: { elements: [{ id: "e", life: { from: { w: ["A", 4.5] } } }], anims: [] } });
eq("потерянная опора → lost", r.lost.length, 1);
// анимации свойств (1.4)
const S = { clips: [], scene: { elements: [{ id: "e", kind: "shape", box: { x: 0.5 }, style: { fill: "#000000" } }], anims: [
  { id: "1", target: "e", prop: "x", from: 0, to: 1, at: { t: 1 }, dur: 1, ease: "none" },
  { id: "2", target: "e", prop: "x", to: 0.5, at: { t: 3 }, dur: 1, ease: "none" },
  { id: "3", target: "e", prop: "fill", to: "#ffffff", at: { t: 0 }, dur: 1, ease: "none" },
  { id: "4", target: "e", prop: "clip.l", from: 1, to: 0, at: { t: 0 }, dur: 2, ease: "power2.out" },
  { id: "5", target: "e", prop: "rot", from: 0, to: 10, at: { t: 0 }, dur: 1, ease: "none", repeat: 3, yoyo: true },
  { id: "6", target: "e", prop: "text", to: "Б", at: { t: 2 }, dur: 0 }] } };
const R = resolveScene(S), pa = (t) => animate({ ...baseProps(S.scene.elements[0]), text: "А" }, R.byTarget.get("e"), t);
eq("from держится до начала", pa(0.5).x, 0);
eq("середина", pa(1.5).x, 0.5);
eq("после конца", pa(2.5).x, 1);
eq("следующая — с того места", pa(3.5).x, 0.75);
eq("цвет: середина", +(pa(0.5).fill.match(/\d+/)[0]), 128);
eq("clip.l power2.out", pa(1).clip.l, 1 - 0.875);
eq("yoyo: второй проход назад", pa(1.25).rot, 7.5);
eq("repeat 3: после конца — в начале (чётное число)", pa(5).rot, 0);
eq("текст скачком", pa(2).text === "Б" ? 1 : 0, 1);
eq("текст до", pa(1.9).text === "А" ? 1 : 0, 1);
// выбор касанием (2.1)
const Q = { clips: [], scene: { elements: [
  { id: "g", kind: "group", box: { x: 0.5, y: 0.5, w: 0.5, h: 0.5 } },
  { id: "a", parent: "g", kind: "shape", box: { x: 0.1, y: 0.1, w: 0.2, h: 0.2 } },
  { id: "b", kind: "shape", box: { x: 0.8, y: 0.2, w: 0.2, h: 0.1 }, style: { rot: 90 } },
  { id: "t", kind: "text", box: { x: 0.5, y: 0.9, w: 0.8 }, style: { text: "А", size: 0.1 } }], anims: [] } };
const geo = sceneGeo(Q, 100, 100, 0), id = (v) => (v === null ? null : { g: 1, a: 2, b: 3, t: 4 }[v]);
eq("касание по ребёнку — сначала группа", id(sceneHit(geo, 35, 35, null)), 1);
eq("повторное — сам ребёнок", id(sceneHit(geo, 35, 35, "g")), 2);
eq("и дальше остаётся ребёнок", id(sceneHit(geo, 35, 35, "a")), 2);
eq("пустое место группы — группа", id(sceneHit(geo, 60, 60, null)), 1);
eq("повёрнутая фигура: попадание по повёрнутой рамке", id(sceneHit(geo, 80, 28, null)), 3);
eq("повёрнутая фигура: мимо", id(sceneHit(geo, 90, 20, null)), null);
eq("текст без высоты — по строке", id(sceneHit(geo, 50, 90, null)), 4);
eq("угол рамки ребёнка на кадре", sceneQuad(geo, "a")[0][0], 25);
// упаковка и вставка (Мои, копировать/вставить)
const K = { clips: [{ id: "c1", media: "A", in: 0, out: 10 }], words, scene: { elements: [{ id: "g", kind: "group", life: { from: { w: ["A", 2] }, to: { w: ["A", 6] } } }, { id: "k", parent: "g", kind: "text", life: { from: { w: ["A", 2], d: 0.5 } } }],
  anims: [{ id: "x", target: "k", prop: "opacity", from: 0, to: 1, dur: 0.3 }] } };
const pk = packEls(K, "g");
eq("упаковка: конец группы от её начала", pk.elements[0].life.to.t, 4);
eq("упаковка: анимация ребёнка", pk.anims[0].at.t, 0.5);
let nn = 0; const K2 = { clips: [{ id: "z", media: "B", in: 0, out: 9 }], scene: { elements: [], anims: [] } };
unpackEls(K2.scene, pk, (s) => ({ c: "z", d: 3 + s }), () => "n" + nn++);
const r2 = resolveScene(K2);
eq("вставка: группа с 3 с", r2.els.get("n0").from, 3);
eq("вставка: ребёнок с 3,5 с", r2.els.get("n1").from, 3.5);
eq("вставка: анимация с 3,5 с", r2.anims[0].t0, 3.5);
// приём со схемой: поля меняют все свои элементы
const COMP = { id: "card", name: "Карточка", schema: [{ key: "title", label: "Заголовок", type: "text", set: [["t", "text"]], def: "Привет" }, { key: "color", label: "Цвет", type: "color", set: [["b", "fill"], ["t", "strokeColor"]], def: "#222222" }, { key: "y", label: "Высота", type: "number", set: [["g", "y"]], def: 0.2 }],
  elements: [{ id: "g", kind: "group", life: { from: { t: 0 }, to: { t: 3 } }, box: { x: 0.5, y: 0.2, w: 0.8, h: 0.1 } }, { id: "b", parent: "g", kind: "shape", style: { fill: "#222222" } }, { id: "t", parent: "g", kind: "text", style: { text: "Привет" } }],
  anims: [{ id: "m", target: "g", prop: "y", from: 0.25, to: 0.2, at: { t: 0 }, dur: 0.4 }] };
const SC3 = { elements: [], anims: [] }; let q = 0;
const rid = insertComp(SC3, COMP, (s) => ({ t: 1 + s }), () => "e" + q++, { title: "Новый" });
eq("приём: заголовок из values", SC3.elements.find((e) => e.style?.text)?.style.text === "Новый" ? 1 : 0, 1);
applyParams(SC3, rid, { color: "#ff0000", y: 0.5 });
eq("приём: цвет — во все свои элементы", SC3.elements.filter((e) => e.style?.fill === "#ff0000" || e.style?.strokeColor === "#ff0000").length, 2);
eq("приём: число сдвигает и анимацию", SC3.anims[0].to, 0.5);
eq("приём: корень помнит значения", SC3.elements[0].comp.values.y, 0.5);
// проверка сцены (5.1)
const C = { clips: [{ id: "c1", media: "A", in: 0, out: 3 }], words, images: { k1: {} }, scene: { v: 1, extra: 1, elements: [
  { id: "ok", kind: "text", style: { text: "А", font: "Montserrat" } }, { id: "bad", kind: "sparkle" }, { id: "v", kind: "video" },
  { id: "s", kind: "shape", style: { shape: "star", wobble: 3 } }, { id: "f", kind: "text", style: { font: "Нет такого" } }, { id: "i", kind: "image", style: { src: "k2" } },
  { id: "w", kind: "shape", life: { from: { w: ["A", 6] } } }],
  anims: [{ id: "a1", target: "ok", prop: "opacity", to: 1, ease: "wiggle(3)" }, { id: "a2", target: "ok", prop: "wobble", to: 1 }, { id: "a3", target: "nope", prop: "x", to: 1 }] } };
const ck = checkScene(C, { fonts: ["Montserrat"] }), has = (id, lv, re) => ck.items.some((x) => x.id === id && x.level === lv && re.test(x.msg));
eq("check: неизвестный вид — не поддержан", has("bad", "unsupported", /sparkle/) ? 1 : 0, 1);
eq("check: видео в графике — не поддержано", has("v", "unsupported", /видео/) ? 1 : 0, 1);
eq("check: неизвестная фигура — упрощено", has("s", "simplified", /star/) && has("s", "simplified", /wobble/) ? 1 : 0, 1);
eq("check: шрифт — запасной", has("f", "simplified", /шрифта/) ? 1 : 0, 1);
eq("check: картинки нет", has("i", "unsupported", /k2/) ? 1 : 0, 1);
eq("check: слово вырезано — опоры нет", has("w", "unsupported", /опоры/) ? 1 : 0, 1);
eq("check: кривая и свойство анимации", has("ok", "simplified", /wiggle/) && has("ok", "simplified", /wobble/) ? 1 : 0, 1);
eq("check: анимация без элемента", has("a3", "unsupported", /nope/) ? 1 : 0, 1);
eq("check: чистая сцена — без замечаний", checkScene({ clips: [], scene: { v: 1, elements: [{ id: "x", kind: "shape" }], anims: [] } }).items.length, 0);
// ключи в анимации (6.1) = старые ключи (keys.mjs keyedAt)
{ const { keyedAt } = await import("../app/js/keys.mjs");
  const ks = [{ t: 0, x: 0.2 }, { t: 1, x: 0.6, curve: "smooth" }, { t: 2.5, x: 0.4, ein: 0.5 }, { t: 3, x: 0.9, curve: "hold" }];
  const S2 = { clips: [], scene: { elements: [{ id: "e", kind: "shape" }], anims: [{ id: "k", target: "e", prop: "x", at: { t: 1 }, keys: ks.map((k) => ({ t: k.t, v: k.x, curve: k.curve, ein: k.ein })) }] } };
  const R2 = resolveScene(S2), err = Math.max(...[0.3, 1.2, 1.9, 2.7, 3.4, 4.5].map((tt) => Math.abs(animate(baseProps(S2.scene.elements[0]), R2.byTarget.get("e"), tt).x - (tt < 1 ? 0.2 : keyedAt(ks, tt - 1, ["x"], { x: 0 }).x))));
  eq("ключи анимации = старые ключи (наибольшее расхождение)", err < 1e-9 ? 0 : err, 0); }
// слои движения (6.3): add/mul поверх базы и ключей
{ const S3 = { clips: [], scene: { elements: [{ id: "e", kind: "shape", box: { y: 0.5 }, style: { opacity: 0.8, scale: 2 } }], anims: [
    { id: "k", target: "e", prop: "y", at: { t: 0 }, keys: [{ t: 0, v: 0.2, curve: "linear" }, { t: 2, v: 0.6 }] },
    { id: "f", target: "e", prop: "opacity", op: "mul", from: 0, to: 1, at: { t: 0 }, dur: 1, ease: "none" },
    { id: "u", target: "e", prop: "y", op: "add", from: 0.1, to: 0, at: { t: 0 }, dur: 1, ease: "none" },
    { id: "p", target: "e", prop: "scale", op: "mul", from: 1, to: 1.5, at: { t: 0 }, dur: 2, ease: "none" }] } };
  const R3 = resolveScene(S3), q = (tt) => animate(baseProps(S3.scene.elements[0]), R3.byTarget.get("e"), tt);
  eq("mul: прозрачность 0,8 × половина появления", q(0.5).opacity, 0.4);
  eq("add: ключ (0,3) + сдвиг появления (0,05)", q(0.5).y, 0.35);
  eq("mul: размер 2 × 1,25", q(1).scale, 2.5); }
console.log(bad ? "сцена: ошибок " + bad : "сцена: всё верно");
process.exit(bad ? 1 : 0);
