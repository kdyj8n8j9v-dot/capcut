// Рисование сцены в node (как у сборщика): фигуры, группа, обрезка, размытие, картинка — node tests/scenedraw.mjs
import { createRequire } from "module";
import { drawScene } from "../app/js/scene.mjs";
const { createCanvas } = createRequire(import.meta.url)("@napi-rs/canvas");
let bad = 0;
const ok = (c, n) => { console.log((c ? "  ✓ " : "  ✗ ") + n); if (!c) bad++; };
const W = 200, H = 200;
const run = (elements, t = 1, anims = []) => { const cv = createCanvas(W, H), x = cv.getContext("2d"); x.fillStyle = "#000"; x.fillRect(0, 0, W, H);
  drawScene(x, W, H, t, { clips: [], scene: { v: 1, elements, anims } }, { mk: (w, h) => createCanvas(w, h), img: () => { const c = createCanvas(10, 10), y = c.getContext("2d"); y.fillStyle = "#f00"; y.fillRect(0, 0, 10, 10); return c; } });
  return (px, py) => [...x.getImageData(px, py, 1, 1).data]; };
const near = (a, b, d = 6) => a.every((v, i) => Math.abs(v - b[i]) <= d);
let at = run([{ id: "r", kind: "shape", box: { x: 0.5, y: 0.5, w: 0.5, h: 0.5 }, style: { fill: "#ffffff" } }]);
ok(near(at(100, 100), [255, 255, 255, 255]) && near(at(30, 30), [0, 0, 0, 255]), "фигура по box в долях кадра");
at = run([{ id: "r", kind: "shape", box: { x: 0.5, y: 0.5, w: 0.5, h: 0.5 }, style: { fill: "#fff", clip: { r: 0.5 } } }]);
ok(near(at(70, 100), [255, 255, 255, 255]) && near(at(130, 100), [0, 0, 0, 255]), "обрезка clip.r срезает правую половину");
at = run([{ id: "g", kind: "group", box: { x: 0.5, y: 0.5, w: 1, h: 1 }, style: { opacity: 0.5 } },
  { id: "a", parent: "g", kind: "shape", box: { x: 0.5, y: 0.5, w: 0.5, h: 0.5 }, style: { fill: "#fff" } },
  { id: "b", parent: "g", kind: "shape", box: { x: 0.5, y: 0.5, w: 0.5, h: 0.5 }, style: { fill: "#fff" } }]);
ok(near(at(100, 100), [128, 128, 128, 255], 3), "прозрачность группы — целиком (дети не просвечивают друг через друга)");
at = run([{ id: "g", kind: "group", box: { x: 0.25, y: 0.25, w: 0.5, h: 0.5, ax: 0, ay: 0 }, style: { rot: 0 } },
  { id: "a", parent: "g", kind: "shape", box: { x: 0.1, y: 0.1, w: 0.1, h: 0.1 }, style: { fill: "#fff" } }]);
ok(near(at(70, 70), [255, 255, 255, 255]) && near(at(20, 20), [0, 0, 0, 255]), "ребёнок группы — от её левого верхнего угла");
at = run([{ id: "r", kind: "shape", box: { x: 0.5, y: 0.5, w: 0.3, h: 0.3 }, style: { fill: "#fff", blur: 0.03 } }]);
const e = at(70, 100)[0], c = at(100, 100)[0];
ok(e > 60 && e < 200 && c > 240, `размытие: край мягкий (${e}), середина целая (${c})`);
at = run([{ id: "i", kind: "image", box: { x: 0.5, y: 0.5, w: 0.5, h: 0.5 }, style: { src: "k" } }]);
ok(near(at(100, 100), [255, 0, 0, 255]), "картинка в рамке");
at = run([{ id: "r", kind: "shape", life: { from: { t: 2 } }, box: { x: 0.5, y: 0.5, w: 0.5, h: 0.5 }, style: { fill: "#fff" } }]);
ok(near(at(100, 100), [0, 0, 0, 255]), "до появления (life.from) не рисуется");
at = run([{ id: "l", kind: "shape", box: { x: 0.5, y: 0.5, w: 0.8, h: 0.1 }, style: { shape: "line", stroke: 0.04, strokeColor: "#fff", draw: 0.5 } }]);
ok(near(at(60, 100), [255, 255, 255, 255]) && near(at(150, 100), [0, 0, 0, 255]), "линия рисуется наполовину (draw 0,5)");
at = run([{ id: "g", kind: "group", box: { x: 0.5, y: 0.5, w: 0.4, h: 0.4 }, style: { overflow: "hidden" } }, { id: "a", parent: "g", kind: "shape", box: { x: 0.4, y: 0.2, w: 0.4, h: 0.4 }, style: { fill: "#fff" } }]);
ok(near(at(110, 100), [255, 255, 255, 255]) && near(at(150, 100), [0, 0, 0, 255]), "overflow hidden: ребёнок только внутри группы");
at = run([{ id: "c", kind: "shape", box: { x: 0.5, y: 0.5, w: 0.5, h: 0.5 }, style: { shape: "check", fill: null, stroke: 0.04, strokeColor: "#fff" } }]);
ok(near(at(Math.round(50 + 0.38 * 100), Math.round(50 + 0.85 * 100)), [255, 255, 255, 255]), "галочка (path)");
const G = [{ id: "g", kind: "group", box: { x: 0.25, y: 0.5, w: 0.5, h: 0.5 } }, { id: "a", parent: "g", kind: "shape", box: { x: 0.25, y: 0.25, w: 0.2, h: 0.2 }, style: { fill: "#fff" } }];
at = run(G, 1.5, [{ id: "m", target: "g", prop: "x", from: 0.25, to: 0.75, at: { t: 1 }, dur: 1, ease: "none" }, { id: "o", target: "g", prop: "opacity", to: 0.5, at: { t: 1 }, dur: 0 }]);
ok(near(at(100, 100), [128, 128, 128, 255], 3) && near(at(50, 100), [0, 0, 0, 255]), "анимация группы везёт ребёнка и гасит его вместе с собой");
console.log(bad ? "рисование сцены: ошибок " + bad : "рисование сцены: всё верно");
process.exit(bad ? 1 : 0);
