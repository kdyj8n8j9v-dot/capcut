// Общий вход для тестов сцены: приложение с подставными MEGA/GitHub, новый проект с одним клипом (8 с).
import { createRequire } from "module";
import fs from "fs";
const { chromium } = createRequire(import.meta.url)("playwright");
const fake = fs.readFileSync(new URL("./fake.js", import.meta.url), "utf8");
export const browser = () => chromium.launch({ args: ["--autoplay-policy=no-user-gesture-required"] });
export async function openApp(br, viewport, scale, opt = {}) {
  const ctx = await br.newContext({ viewport, deviceScaleFactor: scale, hasTouch: opt.touch ?? true, locale: "ru-RU" });
  const page = await ctx.newPage(), errors = [];
  page.on("pageerror", (e) => errors.push(e.message + (process.env.DBG ? " @ " + (e.stack || "").split("\n").slice(1, 3).join(" ") : "")));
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
  // точка кадра (доли) → координаты экрана
  const at = (fx, fy) => ed(([fx, fy]) => { const r = document.querySelector("canvas.over").getBoundingClientRect(); return [r.left + r.width * fx, r.top + r.height * fy]; }, [fx, fy]);
  return { ctx, page, errors, ed, at };
}
