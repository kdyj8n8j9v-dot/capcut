// Частота превью: подпись «N к/с · копия / старая копия», старая копия 30 к/с обновляется в фоне (сборщик «proxy»),
// замедление — смешивание соседних кадров (gl.js blend). Запуск: node tests/fpstest.mjs (сервер tests/serve.py 8765)
import { browser, openApp } from "./sceneapp.mjs";
let failed = 0;
const ok = (c, name) => { console.log((c ? "  ✓ " : "  ✗ ") + name); if (!c) failed++; };
const br = await browser();
console.log("частота превью");
const { ctx, page, errors, ed } = await openApp(br, { width: 1180, height: 820 }, 1);
await page.waitForFunction(() => document.querySelector(".fps-tag")?.textContent, null, { timeout: 5000 }).catch(() => {});
ok(await page.locator(".fps-tag").textContent() === "30 к/с · старая копия", "старая копия (нет .proxy.json): «30 к/с · старая копия»");
// обновление: сборщик подключён → «proxy», до готовности играет старая
await page.evaluate(async () => {
  localStorage.setItem("studio.gh", JSON.stringify("github_pat_ok"));
  const m = await import("/app/js/media.js"), P = window.__ed.P;
  m.upgradeOld(Object.keys(P.media), (k) => P.media[k].name);
});
await page.waitForFunction(() => /Обновляю копию до 60 к\/с/.test(document.querySelector(".clip-busy")?.textContent || ""), null, { timeout: 5000 }).catch(() => {});
ok(/Обновляю копию до 60 к\/с/.test(await page.locator(".clip-busy").textContent().catch(() => "")), "на клипе «Обновляю копию до 60 к/с…»");
ok(await page.evaluate(() => window.__fakeLog.some((l) => l.startsWith("dispatch proxy "))), "сборщику — только копия (задание «proxy», без речи и движения)");
await page.waitForFunction(() => document.querySelector(".fps-tag")?.textContent === "60 к/с · копия", null, { timeout: 45000 }).catch(() => {});
ok(await page.locator(".fps-tag").textContent() === "60 к/с · копия", "копия обновлена → «60 к/с · копия», превью перешло на неё");
await page.screenshot({ path: "tests/shots/fps-ipad.png" });
// смешивание кадров в шейдере: новый кадр проявляется поверх прошлого за время кадра исходника
const mixv = await page.evaluate(async () => {
  const { createRenderer } = await import("/app/js/gl.js");
  const cv = document.createElement("canvas"); cv.width = 64; cv.height = 64;
  const R = createRenderer(cv), g = cv.getContext("webgl");
  const vid = document.createElement("canvas"); vid.width = vid.height = 64;   // один источник, как видео-элемент: кадры меняются
  const solid = (c) => { const q = vid.getContext("2d"); q.fillStyle = c; q.fillRect(0, 0, 64, 64); return vid; };
  const red = () => solid("#ff0000"), blue = () => solid("#0000ff"), px = () => { const d = new Uint8Array(4); g.readPixels(32, 32, 1, 1, g.RGBA, g.UNSIGNED_BYTE, d); return [d[0], d[2]]; };
  const out = { w: 64, h: 64 };
  R.draw(red(), 64, 64, out, {}, {}, 1, null, null, 2000);
  R.draw(blue(), 64, 64, out, {}, {}, 2, null, null, 2000); const a = px();
  await new Promise((r) => setTimeout(r, 800)); R.draw(vid, 64, 64, out, {}, {}, 2, null, null, 2000); const b = px();
  await new Promise((r) => setTimeout(r, 1500)); R.draw(vid, 64, 64, out, {}, {}, 2, null, null, 2000); const c = px();
  R.draw(red(), 64, 64, out, {}, {}, 3, null, null, 0); const d = px();
  return { a, b, c, d };
});
ok(mixv.a[0] > 200 && mixv.b[0] > 60 && mixv.b[0] < 200 && mixv.b[1] > 60 && mixv.c[1] > 240 && mixv.c[0] < 15 && mixv.d[0] > 240,
  `смешивание: сразу — прошлый кадр, через половину — смесь, потом — новый; выкл. — сразу новый (${JSON.stringify(mixv)})`);
// в редакторе: скорость 0,25× → при воспроизведении смешивание включено
await ed(() => { const c = window.__ed.P.clips[0]; c.speed = 0.25; window.__ed.layout(); });
await page.click("button.round.play");
await page.waitForTimeout(1500);
const bl = await ed(() => window.__ed.blend);
ok(bl > 30 && bl < 80, `0,25× при копии 60 к/с: новый кадр проявляется за ${Math.round(bl)} мс (смешивание)`);
ok(!errors.length, "без ошибок страницы" + (errors.length ? ": " + errors.join("; ") : ""));
await ctx.close(); await br.close();
console.log(failed ? `ошибок: ${failed}` : "частота: всё ок");
process.exit(failed ? 1 : 0);
