// Цвет как в Resolve: «Колёса» (тени/середина/света) и «Кривые» в приложении → в задании сборщику. node tests/colorui.mjs
import { browser, openApp } from "./sceneapp.mjs";
let failed = 0;
const ok = (c, name) => { console.log((c ? "  ✓ " : "  ✗ ") + name); if (!c) failed++; };
const br = await browser();
async function run(label, viewport) {
  console.log(label);
  const { ctx, page, errors, ed } = await openApp(br, viewport, 1);
  await page.locator("nav.tools:not([hidden]) [data-tool=color]").click(); await page.waitForTimeout(200);
  await page.click(".panel .seg.scroll >> text=Кривые");
  await page.locator(".panel canvas.curvebox").scrollIntoViewIfNeeded();
  const box = await page.locator(".panel canvas.curvebox").boundingBox();
  await page.mouse.click(box.x + box.width * 0.5, box.y + box.height * 0.35);   // середина вверх — светлее
  const cu = await ed(() => window.__ed.job().grade.curves);
  ok(cu?.l?.length === 3 && cu.l[1][1] > 0.55, "кривая яркости: касание — точка выше диагонали " + JSON.stringify(cu?.l));
  await page.click('.panel [data-curve-ch="b"]');
  await page.locator(".panel canvas.curvebox").scrollIntoViewIfNeeded();
  const b2 = await page.locator(".panel canvas.curvebox").boundingBox();
  await page.mouse.move(b2.x + b2.width * 0.25, b2.y + b2.height * 0.75); await page.mouse.down(); await page.mouse.move(b2.x + b2.width * 0.25, b2.y + b2.height * 0.6, { steps: 4 }); await page.mouse.up();
  ok((await ed(() => window.__ed.P.grade.curves?.b?.length)) === 3, "синяя кривая: точку можно тянуть");
  await page.screenshot({ path: `tests/shots/curves-${label}.png` });
  await page.click(".panel .seg.scroll >> text=Колёса");
  await page.locator('.panel canvas[data-wheel="gain"]').scrollIntoViewIfNeeded();
  const w = await page.locator('.panel canvas[data-wheel="gain"]').boundingBox();
  await page.mouse.move(w.x + w.width / 2, w.y + w.height / 2); await page.mouse.down(); await page.mouse.move(w.x + w.width * 0.5, w.y + w.height * 0.25, { steps: 4 }); await page.mouse.up();
  const wh = await ed(() => window.__ed.job().grade.wheels);
  ok(wh?.gain && wh.gain[1] > 0.4 && Math.abs(wh.gain[0]) < 0.1, "колесо «Света»: шайба вверх — в красный " + JSON.stringify(wh));
  await page.screenshot({ path: `tests/shots/wheels-${label}.png` });
  await page.click('[data-tool="undo"]');
  ok(!(await ed(() => window.__ed.P.grade.wheels?.gain?.[1])), "отмена шайбы одним шагом");
  // LUT из «Для монтажа ПАК»: выбран — кадр теплее, в задании путь и сила
  await page.click(".panel .seg.scroll >> text=LUT"); await page.waitForSelector('.panel [data-lut="Тёплый.cube"]');
  await page.click('.panel [data-lut="Тёплый.cube"]'); await page.waitForTimeout(500);
  const lj = await ed(async () => { const { cubes } = await import("/app/js/cube.mjs"); return { lut: window.__ed.job().grade.lut, loaded: cubes.has("Для монтажа ПАК/LUT/Тёплый.cube") }; });
  ok(lj.lut?.path === "Для монтажа ПАК/LUT/Тёплый.cube" && lj.lut.k === 1 && lj.loaded, "LUT .cube из ПАК: в задании путь, превью его загрузило");
  await page.screenshot({ path: `tests/shots/lut-${label}.png` });
  await page.click('.panel [data-lut-off]');
  ok(!(await ed(() => window.__ed.P.grade.lut)), "«Убрать LUT»");
  await page.click("[data-snap]"); await page.waitForTimeout(400);
  const sn = await ed(() => window.__lastSnap);
  ok(sn && sn.w > 100 && sn.size > 2000, "«Сохранить кадр»: PNG того, что в превью " + JSON.stringify(sn));
  ok(!errors.length, "без ошибок" + (errors.length ? ": " + errors.join(" | ") : ""));
  await ctx.close();
}
await run("ipad", { width: 1180, height: 820 });
if (process.env.ONLY !== "ipad") await run("iphone", { width: 390, height: 844 });
await br.close();
process.exit(failed ? 1 : 0);
