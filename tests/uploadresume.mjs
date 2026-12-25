// Загрузка с устройства продолжается после перезапуска: оригинал и ход загрузки — в IndexedDB, превью сразу из оригинала,
// загрузка с того куска, где остановилась; после копии сборщика локальный оригинал убирается (место на iPad).
// Запуск: node tests/uploadresume.mjs (сервер tests/serve.py 8765)
import { browser, openApp } from "./sceneapp.mjs";
let failed = 0;
const ok = (c, name) => { console.log((c ? "  ✓ " : "  ✗ ") + name); if (!c) failed++; };
const br = await browser();
console.log("продолжение загрузки");
const { ctx, page, errors } = await openApp(br, { width: 1180, height: 820 }, 1);
const key = await page.evaluate(async () => {
  window.__fakeUpStep = 400;   // 10 кусков по 0,4 с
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
await page.reload(); await page.waitForSelector(".home");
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
ok(!errors.length, "без ошибок страницы" + (errors.length ? ": " + errors.join("; ") : ""));
await ctx.close(); await br.close();
console.log(failed ? `ошибок: ${failed}` : "загрузка: всё ок");
process.exit(failed ? 1 : 0);
