// LUT надёжно (docs/QA-PLAN.md): 2 LUT 65³ с устройства → «Сила» → полный перезапуск → кадр сразу с LUT; испорченный кэш на
// устройстве и недоступная MEGA — LUT всё равно применяется; «Диагностика LUT». Предел текстуры 4096, как у iPad. node tests/luttest.mjs
import fs from "fs"; import os from "os"; import path from "path";
import { browser, openApp } from "./sceneapp.mjs";
import { IPAD_GL, IPHONE_GL, cube65 } from "./lutperf.mjs";
let failed = 0;
const ok = (c, name) => { console.log((c ? "  ✓ " : "  ✗ ") + name); if (!c) failed++; };
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lut-")), f1 = path.join(dir, "Мой тёплый.cube"), f2 = path.join(dir, "Мой второй.cube");
fs.writeFileSync(f1, cube65(0)); fs.writeFileSync(f2, "\ufeff" + cube65(1).replace(/ /g, "\t"));   // второй — с BOM и табами
const br = await browser();
for (const [label, vp] of [["ipad", { width: 1180, height: 820 }], ["iphone", { width: 390, height: 844 }]]) {
  if (process.env.ONLY && process.env.ONLY !== label) continue;
  console.log(label);
  const phone = label === "iphone", { ctx, page, errors, ed } = await openApp(br, vp, phone ? 3 : 1, { init: phone ? IPHONE_GL : IPAD_GL, mobile: phone });
  const px = () => ed(() => { const c = document.querySelector("canvas.gl, .stage canvas"); const d = document.createElement("canvas"); d.width = 32; d.height = 32; d.getContext("2d").drawImage(c, 0, 0, 32, 32); return [...d.getContext("2d").getImageData(0, 0, 32, 32).data].reduce((a, v) => a + v, 0); });
  const openLut = async () => { await page.locator("nav.tools:not([hidden]) [data-tool=color]").click(); await page.click(".panel .seg.scroll >> text=LUT"); await page.waitForSelector(".panel [data-lut]"); await page.waitForTimeout(300); };
  const states = () => page.locator(".panel [data-lut-st]").evaluateAll((a) => a.map((e) => e.dataset.lutSt));
  // MEGA недоступна для LUT: загрузка и скачивание падают (и после перезапуска)
  const megaDown = () => { const c = window.__fakeCloud, up = c.upload.bind(c), dn = c.download.bind(c);
    c.upload = (p, n, ...a) => (/lut-.*\.cube$/.test(n) ? Promise.reject(new Error("нет сети")) : up(p, n, ...a));
    c.download = (p, n, ...a) => (/lut-.*\.cube$/.test(n) ? Promise.reject(new Error("нет сети")) : dn(p, n, ...a)); };
  await page.evaluate(megaDown); await page.addInitScript(megaDown);
  await openLut();
  ok(!(await page.locator(".panel input[type=file]").getAttribute("accept")), "выбор файла без фильтра типа (iOS не знает .cube — файлы не серые)");
  const vis = await page.locator(".panel .lut-row, .panel [data-lut]").first().boundingBox();
  ok(vis && vis.x >= 0 && vis.x + vis.width <= vp.width + 1, "«Цвет → LUT» видна и помещается по ширине");
  const p0 = await px();
  await page.setInputFiles(".panel input[type=file]", { name: "Мой тёплый.cube", mimeType: "text/plain", buffer: fs.readFileSync(f1) }); await page.waitForFunction(() => document.querySelectorAll('.panel [data-lut-st="ok"]').length === 1, null, { timeout: 60000 }).catch(async () => console.log("1:", await states(), await page.locator(".toast").allInnerTexts()));
  await page.setInputFiles(".panel input[type=file]", { name: "Мой второй.cube", mimeType: "text/plain", buffer: fs.readFileSync(f2) }); await page.waitForFunction(() => document.querySelectorAll('.panel [data-lut-st="ok"]').length === 2, null, { timeout: 60000 }).catch(async () => console.log("2:", await states(), await page.locator(".toast").allInnerTexts()));
  await page.waitForTimeout(400);
  const p1 = await px();
  ok(p1 !== p0 && (await ed(() => window.__ed.P.grade.luts.length)) === 2, `2 LUT 65³ с устройства (второй — BOM и табы): кадр изменился (${p0} → ${p1})`);
  // «Сила»: двигаем — кадр меняется, панель не перестраивается
  const card0 = await page.locator(".panel .lut-card").first().elementHandle();
  await page.evaluate(async () => { const inp = document.querySelector(".panel .lut-card input[type=range]"); for (let i = 0; i <= 10; i++) { inp.value = String(1 - i / 10); inp.dispatchEvent(new Event("input", { bubbles: true })); await new Promise((r) => requestAnimationFrame(r)); } });
  await page.waitForTimeout(400);
  const p2 = await px(), same = await card0.evaluate((e) => e.isConnected);
  ok(p2 !== p1 && same && (await ed(() => window.__ed.P.grade.luts[0].k)) === 0, "«Сила» до 0: кадр меняется, панель не перестраивается");
  // вкл/выкл — мгновенно, без перестройки панели
  await page.click('.panel [data-lut-on="1"]'); await page.waitForTimeout(200);
  ok((await card0.evaluate((e) => e.isConnected)) && (await ed(() => !!window.__ed.P.grade.luts[1].off)) && (await px()) !== p2, "«Выкл» — сразу, кадр без LUT, панель на месте");
  // строка стопки на ширине экрана: ≡, имя, состояние, Вкл, ×, сила — внутри
  const fit = await page.locator(".panel .lut-card").first().evaluate((c) => { const r = c.getBoundingClientRect(); return [...c.querySelectorAll(".lut-grip,.lut-st,[data-lut-on],[data-lut-del],input[type=range]")].every((e) => { const q = e.getBoundingClientRect(); return q.width > 0 && q.left >= r.left - 1 && q.right <= r.right + 1; }); });
  ok(fit, "строка стопки помещается: ≡, состояние, Вкл, ×, сила");
  await page.click('.panel [data-lut-on="1"]'); await page.evaluate(() => { const inp = document.querySelector(".panel .lut-card input[type=range]"); inp.value = "1"; inp.dispatchEvent(new Event("input", { bubbles: true })); });
  await page.waitForTimeout(1200);   // проект сохранился на устройстве
  const pOn = await px();
  // полный перезапуск: в подставной MEGA загруженных LUT нет (её память — до перезагрузки) — значит, только с устройства
  const reopen = async () => { await page.reload(); await page.waitForSelector(".home"); await page.click(".card:not(.new)"); await page.waitForFunction(() => window.__ed && window.__ed.total() > 1);
    await page.waitForFunction(() => window.__ed.P.grade?.luts?.length === 2); await openLut();
    await page.waitForFunction(() => document.querySelectorAll('.panel [data-lut-st="ok"]').length === 2, null, { timeout: 30000 }).catch(() => {}); await page.waitForTimeout(500); };
  await reopen();
  const inMega = await page.evaluate(() => Object.keys(window.__fakeFiles).some((k) => /lut-.*\.cube$/.test(k)));
  let st = await states(), p3 = await px();
  ok(st.join() === "ok,ok" && !inMega && Math.abs(p3 - pOn) < pOn * 0.002, `после перезапуска (MEGA без этих LUT): «✓ применён» ×2, кадр как до (${pOn} / ${p3}) [${st}]`);
  // видеокарта сбросила контекст (iPhone при нехватке памяти) — превью пересоздаётся, LUT загружаются заново
  await page.evaluate(async () => { const c = document.querySelector(".stage canvas:not(.over)") || document.querySelector("canvas:not(.over)"), x = c.getContext("webgl").getExtension("WEBGL_lose_context");
    x.loseContext(); await new Promise((r) => setTimeout(r, 300)); x.restoreContext(); });
  await page.waitForTimeout(1500);
  const pL = await px();
  ok(Math.abs(pL - pOn) < pOn * 0.004, `потеря контекста видеокарты — превью и LUT восстановились (${pOn} / ${pL})`);
  // испорченный кэш на устройстве: разобранный LUT — мусор, сопоставление — цело
  await page.evaluate(async () => { const { db } = await import("/app/js/store.js"); for (const k of await db.keys("blobs")) if (String(k).startsWith("lut:")) await db.put("blobs", { n: 65, d: new Float32Array(10), pv: 2 }, k); });
  await reopen();
  st = await states(); p3 = await px();
  ok(st.join() === "ok,ok" && Math.abs(p3 - pOn) < pOn * 0.002, `испорченный кэш — удалён и собран заново из исходника на устройстве [${st}]`);
  // недоступная MEGA (скачивание падает) и кэш разбора удалён целиком
  await page.evaluate(async () => { const { db } = await import("/app/js/store.js"); for (const k of await db.keys("blobs")) if (String(k).startsWith("lut:")) await db.del("blobs", k); });
  await reopen();
  st = await states(); p3 = await px();
  ok(st.join() === "ok,ok" && Math.abs(p3 - pOn) < pOn * 0.002, `без разбора и без MEGA — из исходника на устройстве [${st}]`);
  // диагностика
  await page.click(".panel .done, .panel >> text=Готово").catch(() => {});
  await page.evaluate(() => document.querySelector('[aria-label="Назад"], .ed-back, .back')?.click());
  await page.goto("http://127.0.0.1:8765/app/"); await page.waitForSelector(".home");
  await page.click('.home-head [aria-label="Настройки"]'); await page.click("[data-lut-diag]"); await page.waitForSelector(".lut-diag .diag-row");
  await page.waitForTimeout(600); const dg = await page.locator(".lut-diag").innerText();
  ok((await page.locator("[data-self]").getAttribute("data-self")) === "ok" && (phone ? /mediump/ : /highp/).test(dg), "самопроверка на устройстве: LUT 17³ и 65³ рисуются верно (" + (phone ? "mediump" : "highp") + ") — " + dg.split("\n").slice(0, 2).join(" / "));
  ok(/Предел текстуры видеокарты: 4096/.test(dg) && /помещается/.test(dg) && (await page.locator(".lut-diag .diag-row").count()) >= 2 && /ещё не в MEGA/.test(dg) && /Мой тёплый\.cube/.test(dg), "«Диагностика LUT»: предел 4096, плитка помещается, LUT на устройстве, «ещё не в MEGA»");
  await page.screenshot({ path: `tests/shots/lutdiag-${label}.png` });
  await page.click("[data-lut-clear]"); await page.waitForTimeout(500);
  const left = await page.evaluate(async () => { const { db } = await import("/app/js/store.js"); return (await db.keys("blobs")).map(String).filter((k) => k.startsWith("lutsrc:")).length; });
  ok(left === 2, "«Очистить кэш LUT»: исходники ещё не загруженных в MEGA остались (их нигде больше нет)");
  ok(!errors.length, "без ошибок " + errors.join(" | "));
  await ctx.close();
}
await br.close();
process.exit(failed ? 1 : 0);
