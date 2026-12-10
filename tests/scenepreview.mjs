// Сцена в превью приложения (editor.js draw): рисуется в своём слое, едет за клипом при резке. iPad и iPhone, скриншоты в tests/shots.
// Запуск: node tests/scenepreview.mjs (сервер tests/serve.py 8765)
import { createRequire } from "module";
import fs from "fs";
import os from "os";
import path from "path";
import { execFileSync } from "child_process";
import { sceneSample } from "./scenesample.mjs";
const { chromium } = createRequire(import.meta.url)("playwright");
const fake = fs.readFileSync(new URL("./fake.js", import.meta.url), "utf8");
let failed = 0;
const ok = (c, name) => { console.log((c ? "  ✓ " : "  ✗ ") + name); if (!c) failed++; };
export const SAMPLE = (clip) => ({ v: 1, elements: [
  { id: "card", kind: "group", life: { from: { c: clip, d: 0.5 }, to: { c: clip, edge: "end" } }, box: { x: 0.5, y: 0.3, w: 0.8, h: 0.18 } },
  { id: "bg", parent: "card", kind: "shape", box: { x: 0.4, y: 0.09, w: 0.8, h: 0.18 }, style: { fill: { type: "linear", angle: 90, stops: [[0, "#101018"], [1, "#3a3a66"]] }, radius: 0.03, shadow: { x: 0, y: 0.01, blur: 0.02, color: "rgba(0,0,0,.6)" } } },
  { id: "tx", parent: "card", kind: "text", box: { x: 0.4, y: 0.09, w: 0.7, h: 0.16 }, style: { text: "Графика сцены", size: 0.07, color: "#ffffff" } },
  { id: "soft", kind: "text", life: { from: { c: clip } }, box: { x: 0.5, y: 0.85, w: 0.9, h: 0.08 }, style: { text: "РАЗМЫТО", size: 0.1, color: "#ffd60a", blur: 0.012 } },
  { id: "dot", kind: "shape", life: { from: { c: clip } }, box: { x: 0.5, y: 0.62, w: 0.3, h: 0.3 }, style: { shape: "ellipse", fill: "#ff3b30" } },
], anims: [
  { id: "a1", target: "card", prop: "clip.r", from: 1, to: 0, dur: 0.4, ease: "power2.out" },
  { id: "a2", target: "dot", prop: "scale", from: 0, to: 1, dur: 0.3, ease: "back.out" },
] });
const browser = await chromium.launch({ args: ["--autoplay-policy=no-user-gesture-required"] });
async function run(label, viewport, scale) {
  console.log(label);
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: scale, hasTouch: true, locale: "ru-RU" });
  const page = await ctx.newPage(), errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.addInitScript(fake);
  await page.goto("http://127.0.0.1:8765/app/");
  await page.waitForSelector(".home");
  await page.click(".setup");
  await page.fill("input[type=email]", "me@example.com"); await page.fill('input[placeholder="Пароль MEGA"]', "верный"); await page.click("text=Войти");
  await page.waitForSelector("text=Вход выполнен"); await page.click('.sheet [aria-label="Закрыть"]'); await page.waitForTimeout(300);
  await page.click(".card.new"); await page.click(".empty .btn");
  await page.click(".lib [data-from-mega]"); await page.click(".lib .item >> text=Съёмка 1.mov"); await page.click(".lib [data-mega-take]");
  await page.waitForSelector(".lib .badge.on"); await page.click(".lib-foot .btn");
  await page.waitForFunction(() => window.__ed && Math.abs(window.__ed.total() - 8) < 0.2);
  const ed = (f, a) => page.evaluate(f, a);
  const pix = (fx, fy) => ed(([fx, fy]) => { const c = document.querySelector("canvas.over"); return [...c.getContext("2d").getImageData(Math.round(c.width * fx), Math.round(c.height * fy), 1, 1).data]; }, [fx, fy]);
  const clip = await ed(() => window.__ed.P.clips[0].id);
  await ed((sc) => { window.__ed.P.scene = sc; window.__ed.pause(); window.__ed.seek(0.2); }, SAMPLE(clip));
  await page.waitForTimeout(300);
  ok((await pix(0.2, 0.3))[3] === 0 && (await pix(0.5, 0.62))[3] > 200, "до опоры (0,5 с от начала клипа) карточки нет, круг уже есть");
  await ed(() => window.__ed.seek(2)); await page.waitForTimeout(400);
  const red = await pix(0.5, 0.62), card = await pix(0.2, 0.3);
  ok(red[0] > 200 && red[1] < 90 && red[3] > 250, "красный круг на месте " + red);
  ok(card[3] > 250 && card[0] < 80, "карточка с подложкой на месте " + card);
  await page.screenshot({ path: `tests/shots/scene-${label}.png` });
  // шторка: в середине анимации правая часть карточки ещё срезана
  await ed(() => window.__ed.seek(0.62)); await page.waitForTimeout(300);
  ok((await pix(0.8, 0.3))[3] === 0 && (await pix(0.2, 0.3))[3] > 200, "шторка clip.r в середине анимации");
  // сборщик: тот же кадр из worker/subs.mjs по заданию экспорта — попиксельно как превью
  const parity = async (t, files) => {
    await ed((t) => window.__ed.seek(t), t); await page.waitForTimeout(300);
    const { w, h, data, scene } = await ed(() => { const c = document.querySelector("canvas.over"); return { w: c.width, h: c.height, data: Array.from(c.getContext("2d").getImageData(0, 0, c.width, c.height).data), scene: window.__ed.job().scene }; });
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sc-")), pj = path.join(dir, "p.json"), mov = path.join(dir, "o.mov");
    fs.writeFileSync(pj, JSON.stringify({ subs: { style: {}, lines: [], scene: { ...scene, ...(files ? { files } : {}) } } }));
    execFileSync("node", ["worker/subs.mjs", pj, mov, "50/1", String(w), String(h), "1", String(Math.round(t * 50))], { stdio: ["ignore", "ignore", "inherit"] });
    const got = execFileSync("ffmpeg", ["-v", "error", "-i", mov, "-frames:v", "1", "-f", "rawvideo", "-pix_fmt", "rgba", "-"], { maxBuffer: 1 << 28 });
    let sum = 0, big = 0;
    for (let i = 0; i < data.length; i += 4) {   // сравнение по предумноженному цвету (прозрачные пиксели — не важно, какой цвет)
      const aa = data[i + 3] / 255, ab = got[i + 3] / 255;
      const d = Math.max(Math.abs(data[i + 3] - got[i + 3]), ...[0, 1, 2].map((k) => Math.abs(data[i + k] * aa - got[i + k] * ab)));
      sum += d; if (d > 40) big++;
    }
    const mean = sum / (w * h), share = big / (w * h);
    if (process.env.DIFF) { const { createCanvas } = createRequire(import.meta.url)("@napi-rs/canvas"); for (const [n, d] of [["prev", data], ["work", got]]) { const c = createCanvas(w, h), g = c.getContext("2d"), im = g.createImageData(w, h); im.data.set(d); g.putImageData(im, 0, 0); fs.writeFileSync(`${process.env.DIFF}/${label}-${t}-${n}.png`, c.toBuffer("image/png")); } }
    ok(mean < 1.5 && share < 0.008,   // края мелких букв (кадр iPhone 338 px) сглаживаются чуть по-разному
       `сборщик = превью в ${t} с: среднее ${mean.toFixed(2)}/255, сильно отличаются ${(share * 100).toFixed(2)} % (${w}×${h})`);
    fs.rmSync(dir, { recursive: true });
  };
  for (const t of [2, 0.62]) await parity(t);
  // 1.7: элемент на слове — режем начало клипа и ускоряем: и превью, и задание сборщика едут за словом
  const k = await ed(() => window.__ed.P.clips[0].media);
  const hasW = await ed((k) => { const P = window.__ed.P; P.words ||= {}; P.words[k] ||= Array.from({ length: 14 }, (_, i) => ({ text: "слово" + i, start: 0.3 + i * 0.5, end: 0.7 + i * 0.5 })); return P.words[k].length; }, k);   // слова, как после «Создать субтитры»
  if (hasW) {
    const w5 = await ed((k) => window.__ed.P.words[k][8], k);   // девятое слово (≈ 4,3 с исходника)
    await ed(([sc, w]) => { const P = window.__ed.P; P.scene = sc; }, [{ v: 1, elements: [{ id: "w", kind: "shape", life: { from: { w: [k, w5.start] }, to: { w: [k, w5.start], edge: "end", d: 0.5 } }, box: { x: 0.5, y: 0.5, w: 0.4, h: 0.2 }, style: { fill: "#00ff00" } }], anims: [] }, w5]);
    const at = () => ed(() => window.__ed.job().scene.elements[0].life.from.t), seen = async (t) => { await ed((t) => window.__ed.seek(t), t); await page.waitForTimeout(250); const p = await pix(0.5, 0.5); return p[1] > 200 && p[0] < 60; };
    const t0 = await at();
    ok(Math.abs(t0 - w5.start) < 0.02 && await seen(t0 + 0.1) && !(await seen(t0 - 0.3)), `элемент появляется на слове (${t0} с)`);
    await ed(() => { const c = window.__ed.P.clips[0]; c.in += 2; window.__ed.layout(); });
    const t1 = await at();
    ok(Math.abs(t1 - (t0 - 2)) < 0.02 && await seen(t1 + 0.1) && !(await seen(t1 - 0.3)), `вырезали 2 с в начале — элемент на 2 с раньше (${t1} с) и в превью, и в задании`);
    await ed(() => { window.__ed.P.clips[0].speed = 2; window.__ed.layout(); });
    const t2 = await at();
    ok(Math.abs(t2 - t1 / 2) < 0.02 && await seen(t2 + 0.05), `ускорили клип ×2 — элемент на слове (${t2} с)`);
  } else ok(false, "в подставном проекте нет слов");
  // 1.8: образец — приёмы графики роликов сценой; картинка — стикер из MEGA (у сборщика — такой же файл)
  await ed((sc) => { const P = window.__ed.P; Object.assign(P.clips[0], { in: 0, speed: 1 }); window.__ed.layout(); P.words = {}; P.images["star"] = { name: "Звезда.png", w: 300, h: 200, path: "Для монтажа ПАК/Стикеры/Звезда.png" }; P.scene = sc; window.__ed.seek(3); }, sceneSample(clip, "star"));
  await page.waitForTimeout(1500); await ed(() => window.__ed.seek(3.01)); await page.waitForTimeout(400);
  await page.screenshot({ path: `tests/shots/scene-sample-${label}.png` });
  const pic = await pix(0.3, 0.41);
  ok(pic[0] > 200 && pic[1] < 120, "образец: картинка в рамке видна после жалюзи " + pic);
  const starF = path.join(os.tmpdir(), "star.png");
  { const { createCanvas } = createRequire(import.meta.url)("@napi-rs/canvas"), c = createCanvas(300, 200), g = c.getContext("2d"); g.fillStyle = "#ff2d55"; g.beginPath(); g.ellipse(150, 100, 140, 90, 0, 0, 7); g.fill(); fs.writeFileSync(starF, c.toBuffer("image/png")); }
  for (const t of [1.24, 2.2, 3]) await parity(t, { star: starF });   // времена — на сетке кадров сборщика (50 к/с)
  // 6.5c: видео в графике (исходник клипа в рамке) — свой <video>, кадр на холсте
  await ed(() => { const P = window.__ed.P, k = P.clips[0].media; P.scene = { v: 1, elements: [{ id: "vv", kind: "video", box: { x: 0.5, y: 0.5, w: 0.5, h: 0.3 }, style: { src: k, from: 2, fit: "cover", radius: 0.03 } }], anims: [] }; window.__ed.layout(); window.__ed.seek(1); });
  await page.waitForFunction(() => { const c = document.querySelector("canvas.over"), d = c.getContext("2d").getImageData(c.width >> 1, c.height >> 1, 1, 1).data; return d[3] > 250; }, null, { timeout: 8000 }).catch(() => {});
  const vp = await pix(0.5, 0.5);
  ok(vp[3] > 250 && (vp[0] + vp[1] + vp[2]) > 30, "видео в графике: кадр исходника в рамке " + vp);
  ok(!errors.length, "без ошибок " + errors.join("; "));
  await ctx.close();
}
const only = process.env.ONLY;
fs.mkdirSync("tests/shots", { recursive: true });
if (!only || only === "ipad") await run("ipad", { width: 1180, height: 820 }, 2);
if (!only || only === "iphone") await run("iphone", { width: 390, height: 844 }, 2);
await browser.close();
console.log(failed ? "сцена в превью: ошибок " + failed : "сцена в превью: всё верно");
process.exit(failed ? 1 : 0);
