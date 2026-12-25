// Загрузка с устройства продолжается после перезапуска: оригинал и ход загрузки — в IndexedDB, превью сразу из оригинала,
// загрузка с того куска, где остановилась; после копии сборщика локальный оригинал убирается (место на iPad).
// Запуск: node tests/uploadresume.mjs (сервер tests/serve.py 8765)
import { browser, openApp } from "./sceneapp.mjs";
let failed = 0;
const ok = (c, name) => { console.log((c ? "  ✓ " : "  ✗ ") + name); if (!c) failed++; };
const br = await browser();
console.log("продолжение загрузки");
const { ctx, page, errors } = await openApp(br, { width: 1180, height: 820 }, 1);
// миниатюры дорожки: готовые сохраняются на устройстве, при новом открытии — сразу из памяти, без декодирования
const k1 = await page.evaluate(async () => (await import("/app/js/store.js")).nameKey("Съёмка 1.mov"));
const thOk = await (async () => { for (let i = 0; i < 50; i++) { const n = await page.evaluate(async (k) => ((await (await import("/app/js/store.js")).db.get("blobs", k + ".th")) || []).length, k1); if (n) return n; await page.waitForTimeout(200); } return 0; })();
ok(thOk >= 1, `миниатюры клипа сохранены на устройстве (${thOk})`);
const key = await page.evaluate(async () => {
  window.__fakeUpStep = 400;   // 10 кусков по 0,4 с
  Object.defineProperty(navigator, "wakeLock", { value: { request: async () => { window.__wl = (window.__wl || 0) + 1; return { addEventListener() {}, release: async () => { window.__wlOff = (window.__wlOff || 0) + 1; } }; } } });
  localStorage.setItem("studio.gh", JSON.stringify("github_pat_ok"));   // сборщик подключён
  localStorage.removeItem("fakeUpStarts");
  const f = new File([await (await fetch("/tests/sample.webm")).blob()], "Съёмка 2.webm", { type: "video/webm" });
  const m = await import("/app/js/media.js"), { nameKey } = await import("/app/js/store.js");
  window.__upl = m.addFromDevice(f).then((r) => r.upload.catch(() => {}));
  return nameKey(f.name);
});
// ждать условия (асинхронная проверка в странице)
async function until(fn, arg, ms) { const end = Date.now() + ms; while (Date.now() < end) { if (await page.evaluate(fn, arg).catch(() => false)) return true; await new Promise((r) => setTimeout(r, 200)); } return false; }
const idb = (k) => page.evaluate(async (k) => { const { db } = await import("/app/js/store.js"); const v = await db.get("blobs", k); return v == null ? null : v instanceof Blob ? "blob:" + v.size : v; }, k);
await until(async (k) => { const { db } = await import("/app/js/store.js"); const v = await db.get("blobs", k + ".up"); return v && v.done >= 4; }, key, 15000);
ok(String(await idb(key + ".orig")).startsWith("blob:"), "оригинал сразу сохранён на устройстве");
ok(/⬆ MEGA [1-9]\d? %/.test(await page.locator(".upl:not([hidden])").textContent().catch(() => "")), "значок «⬆ MEGA N %» на экране");
ok(await page.evaluate(() => window.__wl >= 1), "пока грузится — экран не гаснет (Wake Lock)");
await page.click(".upl"); await page.waitForTimeout(200);
ok(/продолжится с того же места/.test(await page.locator(".sheet").last().textContent()), "касание значка — объяснение: фон, продолжение, приложение MEGA");
await page.click('.sheet [aria-label="Закрыть"]'); await page.waitForTimeout(200);
await page.screenshot({ path: "tests/shots/upload-ipad.png" });
await page.reload(); await page.waitForSelector(".home");
await page.evaluate(() => { const d = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, "currentTime"); window.__seeks = 0;
  Object.defineProperty(HTMLMediaElement.prototype, "currentTime", { get() { return d.get.call(this); }, set(v) { if (!this.closest("body")) window.__seeks++; d.set.call(this, v); }, configurable: true }); });
await page.click(".card:not(.new)"); await page.waitForSelector(".tl .clip canvas");
await page.waitForTimeout(800);
const painted = await page.evaluate(() => { const c = document.querySelector(".tl .clip canvas"); const d = c.getContext("2d").getImageData(0, 0, Math.min(60, c.width), c.height).data; let n = 0; for (let i = 3; i < d.length; i += 4) n += d[i] > 0; return n; });
ok(painted > 100 && await page.evaluate(() => window.__seeks === 0), "новое открытие: миниатюры сразу из памяти, без перемотки скрытого видео");
const t0 = Date.now();
const url = await page.evaluate(async (k) => (await import("/app/js/media.js")).mediaUrl(k), key);
ok(!!url && Date.now() - t0 < 3000, "после перезапуска превью сразу (из сохранённого оригинала)");
await until(async (k) => { const { db } = await import("/app/js/store.js"); return (await db.get("media", k))?.uploaded; }, key, 15000);
const starts = await page.evaluate(() => JSON.parse(localStorage.getItem("fakeUpStarts")));
const resumedAt = +(starts.at(-1) || "@0").split("@")[1];
ok(starts.length === 2 && resumedAt >= 4, `загрузка продолжилась с ${resumedAt}-го куска из 10, не заново (${starts.join(", ")})`);
ok(await page.evaluate(() => !!window.__fakeFiles["Исходники/Съёмка 2.webm"]), "оригинал в MEGA «Исходники»");
ok(await idb(key + ".up") == null, "ход загрузки убран после окончания");
await until(async (k) => { const { db } = await import("/app/js/store.js"); return !!(await db.get("blobs", k)) && !(await db.get("blobs", k + ".orig")); }, key, 60000);
ok(String(await idb(key)).startsWith("blob:") && await idb(key + ".orig") == null, "копия сборщика скачана — локальный оригинал убран (место)");
ok(await page.locator(".upl").isHidden(), "загрузок нет — значка нет");

// тот же файл загружен приложением MEGA (под своим именем) — программа находит его, останавливает свою загрузку и переименовывает
const key3 = await page.evaluate(async () => {
  window.__fakeUpStep = 1500; window.__pickEvery = 400;
  const b = await (await fetch("/tests/sample.webm")).blob();
  const f = new File([b, new Uint8Array(1234)], "Съёмка 3.webm", { type: "video/webm" });
  const m = await import("/app/js/media.js"), { nameKey } = await import("/app/js/store.js");
  m.addFromDevice(f).then((r) => r.upload.catch(() => {}));
  setTimeout(() => { window.__fakeFiles["Исходники/IMG_0042.webm"] = new Blob([b, new Uint8Array(1234)]); window.__fakeStamps["Исходники/IMG_0042.webm"] = Math.floor(Date.now() / 1000); }, 1200);
  return nameKey(f.name);
});
await until(async (k) => { const { db } = await import("/app/js/store.js"); return (await db.get("media", k))?.uploaded; }, key3, 10000);
const log3 = await page.evaluate(() => window.__fakeLog.join("\n"));
ok(/rename IMG_0042\.webm → Съёмка 3\.webm/.test(log3) && !/upload Исходники\/Съёмка 3/.test(log3) && await page.evaluate(() => !!window.__fakeFiles["Исходники/Съёмка 3.webm"]),
  "загружен приложением MEGA → своя загрузка остановлена, файл найден и назван как в программе");
const comp = await page.evaluate(async () => { const { looksCompressed: c } = await import("/app/js/media.js");
  return [c({ name: "IMG_1.MOV", size: 400e6, dur: 60, w: 3840, h: 2160 }), c({ name: "IMG_2.MOV", size: 20e6, dur: 60, w: 1280, h: 720 }), c({ name: "IMG_3.MOV", size: 150e6, dur: 60, w: 1920, h: 1080 }), c({ name: "trim.AB12.MOV", size: 1, dur: 1, w: 1, h: 1 })]; });
ok(comp.join() === "false,false,false,true" && !(await page.evaluate(async () => (await import("/app/js/media.js")).looksCompressed({ name: "a.mov", size: 60e6, dur: 60, w: 3840, h: 2160 }))) === false,
  "сжатое iOS видео узнаётся (поток ниже камерного, «trim.…»), оригинал — нет");
ok(!errors.length, "без ошибок страницы" + (errors.length ? ": " + errors.join("; ") : ""));
await ctx.close(); await br.close();
console.log(failed ? `ошибок: ${failed}` : "загрузка: всё ок");
process.exit(failed ? 1 : 0);
