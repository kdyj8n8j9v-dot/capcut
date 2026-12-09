// Сцена: расчёт времени at (слово / клип / метка / сек) — node tests/scenetest.mjs
import { timeOf, resolveScene, srcToTime, animate, baseProps } from "../app/js/scene.mjs";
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
console.log(bad ? "сцена: ошибок " + bad : "сцена: всё верно");
process.exit(bad ? 1 : 0);
