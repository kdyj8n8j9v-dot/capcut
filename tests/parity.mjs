// Сверка превью и сборщика: кадры эффектов по точкам (WebGL в Chromium) и стабилизации → PNG; движение кадра → JSON.
//   node tests/parity.mjs <папка>   (нужен сервер tests/serve.py 8765; дальше python3 tests/parity.py <папка>)
import { createRequire } from "module"; const { chromium } = createRequire(import.meta.url)("playwright");
import fs from "fs";
import { fxFrame, EFFECTS } from "../app/js/effects.mjs";
const dir = process.argv[2]; fs.mkdirSync(dir, { recursive: true });
const mot = []; for (const rate of [1, 2.5, 0.5]) for (const [k] of EFFECTS) for (let t = 0; t < 3.2; t += 0.137) { const d = fxFrame([{ kind: k, start: 0.1, end: 3.1, amount: 1.2, rate }], t); mot.push([k, t, d.scale, d.x, d.y, d.rot, rate]); }
fs.writeFileSync(dir + "/motion.json", JSON.stringify(mot));
const b = await chromium.launch(), pg = await b.newPage();
await pg.goto("http://127.0.0.1:8765/app/");
const res = await pg.evaluate(async () => {
  const { createRenderer } = await import("./js/gl.js"), { pfxAt, PFX } = await import("./js/effects.mjs");
  const src = document.createElement("canvas"); src.width = 270; src.height = 480; const g = src.getContext("2d");   // тестовый кадр
  const gr = g.createLinearGradient(0, 0, 270, 480); gr.addColorStop(0, "#d03030"); gr.addColorStop(0.5, "#30c060"); gr.addColorStop(1, "#3050e0"); g.fillStyle = gr; g.fillRect(0, 0, 270, 480);
  for (let i = 0; i < 9; i++) { g.fillStyle = `hsl(${i * 40},80%,${30 + i * 6}%)`; g.fillRect(20 + (i % 3) * 80, 60 + Math.floor(i / 3) * 120, 60, 90); }
  g.fillStyle = "#fff"; g.beginPath(); g.arc(135, 240, 40, 0, 7); g.fill(); g.fillStyle = "#000"; g.fillRect(30, 400, 70, 50);
  const cv = document.createElement("canvas"); cv.width = 270; cv.height = 480; const R = createRenderer(cv), out = { src: src.toDataURL("image/png") };
  const grab = () => { const c2 = document.createElement("canvas"); c2.width = 270; c2.height = 480; c2.getContext("2d").drawImage(cv, 0, 0); return c2.toDataURL("image/png"); };
  for (const k of PFX) { R.draw(src, 270, 480, { w: 270, h: 480 }, null, null, null, null, pfxAt([{ kind: k, start: 0, end: 10, amount: 0.8 }], 1.03)); out[k] = grab(); }
  for (const k of ["glitch", "wave", "hue", "kaleido", "tvoff", "chroma"]) { R.draw(src, 270, 480, { w: 270, h: 480 }, null, null, null, null, pfxAt([{ kind: k, start: 0, end: 2, amount: 0.8, rate: 3 }], 1.03)); out[k + "_r3"] = grab(); }   // «Частота»
  R.draw(src, 270, 480, { w: 270, h: 480 }, { scale: 1.1, x: 0.03, y: -0.02, rot: 4, stab: [0.02, -0.03, 0.05, 1.08] }, null, null, null, null); out.stab = grab();
  R.draw(src, 270, 480, { w: 270, h: 480 }, { stab: [0.12, -0.08, 0.06, 1.02, 1] }, null, null, null, null); out.stabfill = grab();   // «Дорисовать края»
  R.draw(src, 270, 480, { w: 270, h: 480 }, { scale: 1.1, x: 0.03, y: -0.02, rot: 4, fh: true }, null, null, null, null); out.flip = grab();   // «Отразить» клип
  R.draw(src, 270, 480, { w: 270, h: 480 }, { scale: 0.55, x: 0.1, rot: 8, bg: { kind: "blur", a: 0.6 } }, null, null, null, null); out.bgblur = grab();   // «Фон» размытием
  R.draw(src, 270, 480, { w: 270, h: 480 }, { scale: 0.55, x: 0.1, rot: 8, bg: { kind: "color", color: "#3366cc" } }, null, null, null, null); out.bgcolor = grab();
  const CG = { saturation: 0.2, curves: { l: [[0, 0.05], [0.3, 0.22], [0.7, 0.8], [1, 0.97]], r: [[0, 0], [0.5, 0.56], [1, 1]], b: [[0.2, 0.1], [1, 1]] },
    wheels: { lift: [0.1, -0.2, 0.05], gamma: [-0.3, 0.1, 0.1], gain: [0.2, 0.3, -0.1] } };
  R.draw(src, 270, 480, { w: 270, h: 480 }, null, CG, null, null, null); out.curves = grab();   // кривые и колёса цвета
  const { parseCube, cubes } = await import("./js/cube.mjs"); cubes.set("warm", parseCube(await (await fetch("/tests/warm.cube")).text()));
  R.draw(src, 270, 480, { w: 270, h: 480 }, null, { lut: { path: "warm", k: 0.8 } }, null, null, null); out.lut = grab();   // LUT .cube
  cubes.set("cool", parseCube(await (await fetch("/tests/cool.cube")).text()));   // стопка: холодный до коррекции, тёплый 0,8 и выключенный после, с насыщенностью
  R.draw(src, 270, 480, { w: 270, h: 480 }, null, { saturation: 0.3, contrast: 0.2, luts: [{ path: "cool", k: 0.6, pre: true }, { path: "warm", k: 0.8 }, { path: "cool", off: true }, { path: "cool", k: 0.5 }] }, null, null, null); out.luts = grab();
  return out;
});
for (const [k, d] of Object.entries(res)) fs.writeFileSync(`${dir}/gl_${k}.png`, Buffer.from(d.split(",")[1], "base64"));
await b.close();
