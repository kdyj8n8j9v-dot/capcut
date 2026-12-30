// Общий вход для тестов сцены: приложение с подставными MEGA/GitHub, новый проект с одним клипом (8 с).
import { createRequire } from "module";
import fs from "fs";
const { chromium } = createRequire(import.meta.url)("playwright");
const fake = fs.readFileSync(new URL("./fake.js", import.meta.url), "utf8");
export const browser = () => chromium.launch({ args: ["--autoplay-policy=no-user-gesture-required"] });
export async function openApp(br, viewport, scale, opt = {}) {
  const ctx = await br.newContext({ viewport, deviceScaleFactor: scale, hasTouch: opt.touch ?? true, isMobile: !!opt.mobile, locale: "ru-RU" });
  const page = await ctx.newPage(), errors = [];
  page.on("pageerror", (e) => errors.push(e.message + (process.env.DBG ? " @ " + (e.stack || "").split("\n").slice(1, 3).join(" ") : "")));
  await page.addInitScript(fake); if (opt.init) await page.addInitScript(opt.init);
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
  // точка кадра (доли) → координаты экрана
  const at = (fx, fy) => ed(([fx, fy]) => { const r = document.querySelector("canvas.over").getBoundingClientRect(); return [r.left + r.width * fx, r.top + r.height * fy]; }, [fx, fy]);
  return { ctx, page, errors, ed, at };
}
// кадр превью (canvas.over) против того же кадра сборщика (worker/subs.mjs по заданию экспорта); t — на сетке 50 к/с
import os from "os";
import path from "path";
import { execFileSync } from "child_process";
export async function parity(ed, t, files) {
  await ed((t) => window.__ed.seek(t), t); await new Promise((r) => setTimeout(r, 300));
  const { w, h, data, scene } = await ed(() => { const c = document.querySelector("canvas.over"); return { w: c.width, h: c.height, data: Array.from(c.getContext("2d").getImageData(0, 0, c.width, c.height).data), scene: window.__ed.job().scene }; });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sc-")), pj = path.join(dir, "p.json"), mov = path.join(dir, "o.mov");
  fs.writeFileSync(pj, JSON.stringify({ subs: { style: {}, lines: [], scene: { ...scene, ...(files ? { files } : {}) } } }));
  execFileSync("node", ["worker/subs.mjs", pj, mov, "50/1", String(w), String(h), "1", String(Math.round(t * 50))], { stdio: ["ignore", "ignore", "inherit"] });
  const got = execFileSync("ffmpeg", ["-v", "error", "-i", mov, "-frames:v", "1", "-f", "rawvideo", "-pix_fmt", "rgba", "-"], { maxBuffer: 1 << 28 });
  let sum = 0, big = 0;
  for (let i = 0; i < data.length; i += 4) {
    const aa = data[i + 3] / 255, ab = got[i + 3] / 255, d = Math.max(Math.abs(data[i + 3] - got[i + 3]), ...[0, 1, 2].map((k) => Math.abs(data[i + k] * aa - got[i + k] * ab)));
    sum += d; if (d > 40) big++;
  }
  fs.rmSync(dir, { recursive: true });
  return { mean: sum / (w * h), share: big / (w * h), w, h };
}
