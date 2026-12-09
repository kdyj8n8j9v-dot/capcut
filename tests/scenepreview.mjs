// Сцена в превью приложения (editor.js draw): рисуется в своём слое, едет за клипом при резке. iPad и iPhone, скриншоты в tests/shots.
// Запуск: node tests/scenepreview.mjs (сервер tests/serve.py 8765)
import { createRequire } from "module";
import fs from "fs";
import os from "os";
import path from "path";
import { execFileSync } from "child_process";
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
  for (const t of [2, 0.62]) {
    await ed((t) => window.__ed.seek(t), t); await page.waitForTimeout(300);
    const { w, h, data, scene } = await ed(() => { const c = document.querySelector("canvas.over"); return { w: c.width, h: c.height, data: Array.from(c.getContext("2d").getImageData(0, 0, c.width, c.height).data), scene: window.__ed.job().scene }; });
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sc-")), pj = path.join(dir, "p.json"), mov = path.join(dir, "o.mov");
    fs.writeFileSync(pj, JSON.stringify({ subs: { style: {}, lines: [], scene } }));
    execFileSync("node", ["worker/subs.mjs", pj, mov, "50/1", String(w), String(h), "1", String(Math.round(t * 50))], { stdio: ["ignore", "ignore", "inherit"] });
    const got = execFileSync("ffmpeg", ["-v", "error", "-i", mov, "-frames:v", "1", "-f", "rawvideo", "-pix_fmt", "rgba", "-"], { maxBuffer: 1 << 28 });
    let sum = 0, big = 0;
    for (let i = 0; i < data.length; i += 4) {   // сравнение по предумноженному цвету (прозрачные пиксели — не важно, какой цвет)
      const aa = data[i + 3] / 255, ab = got[i + 3] / 255;
      const d = Math.max(Math.abs(data[i + 3] - got[i + 3]), ...[0, 1, 2].map((k) => Math.abs(data[i + k] * aa - got[i + k] * ab)));
      sum += d; if (d > 40) big++;
    }
    const mean = sum / (w * h), share = big / (w * h);
    ok(mean < 1.5 && share < 0.004, `сборщик = превью в ${t} с: среднее ${mean.toFixed(2)}/255, сильно отличаются ${(share * 100).toFixed(2)} % (${w}×${h})`);
    fs.rmSync(dir, { recursive: true });
  }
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
