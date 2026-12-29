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
  const px = () => ed(() => { const c = document.querySelector("canvas.gl, .stage canvas"); const d = document.createElement("canvas"); d.width = 32; d.height = 32; d.getContext("2d").drawImage(c, 0, 0, 32, 32); return [...d.getContext("2d").getImageData(0, 0, 32, 32).data].reduce((a, v) => a + v, 0); });
  await page.click(".panel .seg.scroll >> text=LUT"); await page.waitForSelector('.panel [data-lut="Тёплый.cube"]');
  const p0 = await px();
  await page.click('.panel [data-lut="Тёплый.cube"]'); await page.waitForTimeout(500);
  const pA = await px(), st = await page.locator('.panel [data-lut-st]').first().getAttribute("data-lut-st").catch(() => "");
  ok(pA !== p0 && st === "ok", `ПЕРВЫЙ LUT меняет кадр и на строке «применён» (${p0} → ${pA}, ${st})`);
  const lj = await ed(async () => { const { cubes } = await import("/app/js/cube.mjs"); return { luts: window.__ed.job().grade.luts, loaded: cubes.has("Для монтажа ПАК/LUT/Тёплый.cube") }; });
  ok(lj.luts?.length === 1 && lj.luts[0].path === "Для монтажа ПАК/LUT/Тёплый.cube" && lj.luts[0].k === 1 && lj.loaded, "LUT .cube из ПАК: в задании стопка из одного, превью его загрузило");
  // стопка (M24): второй, «До коррекции», выключить, перетащить ≡ — порядок; кадр меняется от каждого
  const p1 = await px();
  await page.click('.panel [data-lut="Холодный.cube"]'); await page.waitForTimeout(500);
  const p2 = await px();
  await page.click('.panel [data-lut-pre="1"]'); await page.click('.panel [data-lut-on="0"]'); await page.waitForTimeout(300);
  let L = await ed(() => window.__ed.job().grade.luts);
  ok(L.length === 2 && L[1].name === "Холодный" && L[1].pre && L[0].off && p2 !== p1, "стопка: второй LUT меняет кадр, «До коррекции» и «Выкл» в задании");
  const g0 = await page.locator('.panel [data-lut-grip="0"]').boundingBox(), c1 = await page.locator('.panel [data-lut-i="1"]').boundingBox();
  await page.mouse.move(g0.x + g0.width / 2, g0.y + g0.height / 2); await page.mouse.down();
  await page.mouse.move(g0.x + g0.width / 2, c1.y + c1.height - 4, { steps: 8 }); await page.mouse.up(); await page.waitForTimeout(300);
  L = await ed(() => window.__ed.job().grade.luts);
  ok(L[0].name === "Холодный" && L[1].name === "Тёплый", "стопка: перетаскивание ≡ меняет порядок " + L.map((l) => l.name).join(" → "));
  await page.screenshot({ path: `tests/shots/lut-${label}.png` });
  await page.click('.panel [data-lut-off]');
  ok(!(await ed(() => window.__ed.P.grade.luts || window.__ed.P.grade.lut)), "«Убрать все LUT»");
  // LUT, который не открылся (нет файла / не 3D) — не молча: ⚠ на строке стопки и причина
  await ed(() => { window.__ed.P.grade.luts = [{ path: "Для монтажа ПАК/LUT/нет-такого.cube", name: "нет", k: 1 }]; });
  await page.click(".panel .seg.scroll >> text=Кривые"); await page.click(".panel .seg.scroll >> text=LUT"); await page.waitForTimeout(1500);
  ok((await page.locator('.panel [data-lut-st="err"]').count()) === 1 && (await page.locator(".panel .lut-err").count()) === 1, "LUT не открылся — ⚠ на строке и причина, «Повторить»");
  await page.click('.panel [data-lut-off]');
  // старый проект: grade.lut — открывается стопкой из одного
  await ed(() => { window.__ed.P.grade.lut = { path: "Для монтажа ПАК/LUT/Тёплый.cube", name: "Тёплый", k: 0.5 }; });
  await page.click(".panel .seg.scroll >> text=Кривые"); await page.click(".panel .seg.scroll >> text=LUT"); await page.waitForTimeout(300);
  ok((await page.locator(".panel .lut-card").count()) === 1, "старый LUT (grade.lut) — стопка из одного");
  await page.click('.panel [data-lut-on="0"]'); await page.waitForTimeout(200);
  L = await ed(() => window.__ed.P.grade);
  ok(!L.lut && L.luts?.length === 1 && L.luts[0].k === 0.5 && L.luts[0].off, "правка старого переписывает в luts");
  await page.click('.panel [data-lut-off]');
  await page.click("[data-snap]"); await page.waitForFunction(() => window.__lastSnap, null, { timeout: 8000 }).catch(() => {});   // PNG 1080 кодируется дольше 0,4 с
  const sn = await ed(() => window.__lastSnap);
  ok(sn && sn.w > 100 && sn.size > 2000, "«Сохранить кадр»: PNG того, что в превью " + JSON.stringify(sn));
  ok(!errors.length, "без ошибок" + (errors.length ? ": " + errors.join(" | ") : ""));
  await ctx.close();
}
await run("ipad", { width: 1180, height: 820 });
if (process.env.ONLY !== "ipad") await run("iphone", { width: 390, height: 844 });
await br.close();
process.exit(failed ? 1 : 0);
