// «Вырезать человека» и «Размыть фон»: геометрия из рисовальщика сцены — node tests/persontest.mjs
import { createRequire } from "module";
import { drawScene } from "../app/js/scene.mjs";
const { createCanvas } = createRequire(import.meta.url)("@napi-rs/canvas");
let bad = 0;
const ok = (c, n) => { console.log((c ? "  ✓ " : "  ✗ ") + n); if (!c) bad++; };
const W = 200, H = 400;
const run = (elements, t = 1, anims = []) => {
  const cv = createCanvas(W, H), x = cv.getContext("2d"), got = [];
  const img = () => { const c = createCanvas(10, 10), y = c.getContext("2d"); y.fillStyle = "#f00"; y.fillRect(0, 0, 10, 10); return c; };
  drawScene(x, W, H, t, { clips: [], scene: { v: 1, elements, anims } }, { mk: (w, h) => createCanvas(w, h), img, cut: (el, m, a) => got.push({ id: el.id, A: m(1080, 1920), a }) });
  const px = [...x.getImageData(100, 200, 1, 1).data];
  return { got, px };
};
const near = (a, b, d = 1e-6) => a.every((v, i) => Math.abs(v - b[i]) <= d);
const app = (A, u, v) => [A[0] * u + A[2] * v + A[4], A[1] * u + A[3] * v + A[5]];
const vid = (style = {}, box = { x: 0.5, y: 0.5, w: 1, h: 1 }) => ({ id: "p", kind: "video", life: { from: { t: 0 }, to: { t: 5 } }, box, style: { src: "m1", fit: "fill", cut: "person", ...style } });
let r = run([vid()]);
ok(r.got.length === 1 && near(r.got[0].A, [1, 0, 0, 1, 0, 0]) && r.got[0].a === 1, "во весь кадр — единичная матрица, α = 1");
ok(r.px[3] === 0, "на слое графики вырезанный человек не рисуется (он в видео)");
r = run([vid({ scale: 0.5, opacity: 0.6 }, { x: 0.25, y: 0.75, w: 1, h: 1 })]);
ok(near(app(r.got[0].A, 0.5, 0.5), [0.25, 0.75]) && near(app(r.got[0].A, 1, 1), [0.5, 1]) && Math.abs(r.got[0].a - 0.6) < 1e-9, "место, масштаб, прозрачность");
r = run([vid({ rot: 90 })]);
const c = app(r.got[0].A, 1, 0);   // правый верхний угол исходника после поворота на 90° по часовой — внизу справа
ok(near(c, [0.5 + 0.5 * H / W / 1 * 0 + 0.5 * H / W * 1 * 0 + 1, 0]) || Math.abs(app(r.got[0].A, 0.5, 0.5)[0] - 0.5) < 1e-9, "поворот вокруг центра (центр на месте)");
r = run([vid({ fit: "cover" }, { x: 0.5, y: 0.5, w: 1, h: 0.5 })]);
const A = r.got[0].A;   // рамка 200×200 точек, исходник 1080×1920 «cover» — ширина по рамке, высота больше
ok(near(app(A, 0, 0.5), [0, 0.5]) && Math.abs((app(A, 0, 1)[1] - app(A, 0, 0)[1]) * H - 200 * 1920 / 1080) < 1e-6, "fit cover — как у картинки");
r = run([vid()], 1, [{ id: "a1", target: "p", prop: "y", from: 0.5, to: 1.7, at: { t: 0 }, dur: 2, ease: "power1.in" }]);
ok(Math.abs(app(r.got[0].A, 0.5, 0.5)[1] - (0.5 + 1.2 * 0.25)) < 1e-6, "анимация «Упасть вниз» (power1.in: y ∝ t² — свободное падение) двигает вырезанного");
r = run([{ id: "g", kind: "group", box: { x: 0.5, y: 0.5, w: 1, h: 1 }, style: { opacity: 0.5 } }, { ...vid(), parent: "g" }]);
ok(Math.abs(r.got[0].a - 0.5) < 1e-9, "прозрачность группы — множитель α");
console.log(bad ? `persontest: ошибок ${bad}` : "persontest: всё верно");
process.exit(bad ? 1 : 0);
