// Обход нового «глазами пользователя» (скриншоты в tests/shots/walk-*), без проверок: node tests/walk-person.mjs
import { browser, openApp } from "./sceneapp.mjs";
const br = await browser();
for (const [label, vp, mob] of [["ipad", { width: 1180, height: 820 }, false], ["iphone", { width: 390, height: 844 }, true]]) {
  if (process.env.ONLY && process.env.ONLY !== label) continue;
  const { page, ed } = await openApp(br, vp, 1, { mobile: mob });
  const shot = (n) => page.screenshot({ path: `tests/shots/walk-${n}-${label}.png` });
  await page.locator(".clip").first().click(); await page.waitForTimeout(300);
  await shot("1clipbar");
  await page.locator(".clipbar").evaluate((n) => (n.scrollLeft = 300)); await page.waitForTimeout(200);
  await shot("2clipbar-scrolled");
  await ed(() => document.querySelector(".clipbar [data-tool=person]").click()); await page.waitForTimeout(400);
  await shot("3person");
  await ed(() => document.querySelector(".clipbar [data-tool=erase]").click()); await page.waitForTimeout(400);
  await shot("4erase");
  await ed(() => document.querySelector(".clipbar [data-tool=light]").click()); await page.waitForTimeout(600);
  await shot("5light");
  await page.keyboard.press("Escape");
  await ed(() => document.querySelector(".find-btn, [data-find]")?.click()); await page.waitForTimeout(300);
  const inp = page.locator(".find input").first();
  if (await inp.count()) { await inp.fill("фон"); await page.waitForTimeout(300); }
  await shot("6find-fon");
  if (await inp.count()) { await inp.fill("человек"); await page.waitForTimeout(300); }
  await shot("7find-chel");
  await page.close();
}
await br.close();
