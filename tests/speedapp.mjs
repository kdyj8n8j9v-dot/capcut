// Скорость интерфейса (docs/SPEED-PLAN.md): касание → кадр на экране, у каждой панели, вкладки и окна; процессор замедлен ×SLOW (как телефон под нагрузкой).
// node tests/speedapp.mjs [SLOW=4]   (сервер: python3 tests/serve.py 8765)
import { browser, openApp } from "./sceneapp.mjs";
const SLOW = +(process.argv[2] || 4);
const br = await browser();
const t0 = Date.now();
const { ctx, page, errors, ed } = await openApp(br, { width: 1180, height: 820 }, 1);
const openMs = Date.now() - t0;
const cdp = await ctx.newCDPSession(page); await cdp.send("Emulation.setCPUThrottlingRate", { rate: SLOW });
await ed(() => { window.__lt = []; new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__lt.push(e.duration); }).observe({ entryTypes: ["longtask"] }); });
// большой LUT 65³ (≈7 МБ текста) — в подставную «ПАК»
await ed(() => { const n = 65, L = ["LUT_3D_SIZE 65"]; for (let b = 0; b < n; b++) for (let g = 0; g < n; g++) for (let r = 0; r < n; r++) L.push(`${(r / 64 * 0.9 + 0.05).toFixed(6)} ${(g / 64).toFixed(6)} ${(b / 64 * 0.8).toFixed(6)}`);
  window.__fakeFiles["Для монтажа ПАК/LUT/Большой.cube"] = new Blob([L.join("\n")]); });
const rows = [];
// касание (el.click в странице) → два кадра; until — ждать ещё условия (загрузка)
async function tap(name, sel, until) {
  await page.waitForTimeout(250);
  const r = await ed(async ([sel, until]) => {
    const el = document.querySelector(sel); if (!el) return { miss: true };
    window.__lt.length = 0; const t = performance.now(); el.click();
    const raf = () => new Promise((r) => requestAnimationFrame(() => r()));
    await raf(); await raf(); const paint = performance.now() - t;
    if (until) { const f = new Function("return (" + until + ")"); for (let i = 0; i < 400 && !(await f()); i++) await new Promise((r) => setTimeout(r, 10)); }
    return { paint, done: performance.now() - t, lt: Math.max(0, ...window.__lt) };
  }, [sel, until || ""]);
  rows.push([name, r]); return r;
}
const close = () => ed(() => { const b = document.querySelector('.sheet [aria-label="Закрыть"], .panel-head .x, .panel-head button'); b && b.click(); });
for (const t of ["pilot", "quick", "subs", "sound", "scene", "fx", "mask", "color"]) { await tap("панель " + t, `nav.tools:not([hidden]) [data-tool=${t}]`); }
// вкладки «Цвета»
for (const n of await ed(() => [...document.querySelectorAll(".panel .seg.scroll button")].map((b, i) => i))) {
  const name = await ed((i) => document.querySelectorAll(".panel .seg.scroll button")[i].textContent, n);
  await ed((i) => document.querySelectorAll(".panel .seg.scroll button")[i].setAttribute("data-bench", i), n);
  await tap("цвет: " + name, `.panel .seg.scroll [data-bench="${n}"]`);
}
await tap("LUT: выбрать (скачать+разобрать+кадр)", '.panel [data-lut="Тёплый.cube"]', 'import("/app/js/cube.mjs").then((m) => m.cubes.has("Для монтажа ПАК/LUT/Тёплый.cube"))');
await tap("LUT 65³: выбрать", '.panel [data-lut="Большой.cube"]', 'import("/app/js/cube.mjs").then((m) => m.cubes.has("Для монтажа ПАК/LUT/Большой.cube"))');
await tap("LUT: убрать", ".panel [data-lut-off]");
await tap("LUT: тот же снова (кэш)", '.panel [data-lut="Тёплый.cube"]');
await tap("текст: добавить", "nav.tools:not([hidden]) [data-tool=text]");
await ed(() => { const b = document.querySelector(".panel-head button"); b && b.click(); });
await ed(() => { const b = document.querySelector("nav.tools:not([hidden]) [data-tool=back]"); b && b.click(); });
await tap("окно «Медиа»", "nav.tools:not([hidden]) [data-tool=media]", 'document.querySelector(".sheet")');
await tap("окно «Футажи»", ".sheet [data-footage]", 'document.querySelector(".sheet .foot, .sheet [data-foot], .sheet .item")'); await close();
await tap("кадр превью: перемотка", "canvas.over");
console.log(`открытие проекта (вход, медиа, первый кадр): ${openMs} мс; процессор ×${SLOW}`);
console.log("действие | до кадра, мс | до готовности, мс | дольше всех задача, мс");
for (const [n, r] of rows) console.log(r.miss ? `${n} | нет кнопки` : `${n} | ${r.paint.toFixed(0)} | ${r.done.toFixed(0)} | ${r.lt.toFixed(0)}`);
if (errors.length) console.log("ошибки:", errors.slice(0, 3).join(" / "));
await br.close();
