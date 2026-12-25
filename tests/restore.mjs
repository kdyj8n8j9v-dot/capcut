// Клип без файла и тяжёлые оригиналы: «Нет файла · Восстановить» вместо ошибки — из MEGA само, иначе файлом с устройства
// (под другим именем — клипы переходят на него); 4K-оригиналы — в памяти только одно видео. Запуск: node tests/restore.mjs
import { browser, openApp } from "./sceneapp.mjs";
import { execFileSync } from "child_process";
import fs from "fs"; import os from "os"; import path from "path";
let failed = 0;
const ok = (c, name) => { console.log((c ? "  ✓ " : "  ✗ ") + name); if (!c) failed++; };
const br = await browser();
console.log("восстановление клипов");
const { ctx, page, errors, ed } = await openApp(br, { width: 1180, height: 820 }, 1);
// 1) копию на устройстве стёрли (iOS почистила память) — при новом открытии клип сам берётся из MEGA
const k1 = await ed(() => window.__ed.P.clips[0].media);
await page.waitForTimeout(1000);   // проект сохраняется с задержкой
await page.evaluate(async (k) => { const { db } = await import("/app/js/store.js"); await db.del("blobs", k); }, k1);
await page.reload(); await page.waitForSelector(".home"); await page.click(".card:not(.new)"); await page.waitForSelector(".tl .clip");
await page.waitForFunction((k) => window.__ed && window.__ed.recOf(k)?.ok, k1, { timeout: 15000 }).catch(() => {}); await page.waitForTimeout(500);
ok(await ed((k) => !!window.__ed.recOf(k)?.ok, k1) && await page.locator(".clip-note").count() === 0, "копия стёрта → при открытии сама скачана из MEGA, ошибки нет");
// 2) файла нет ни на устройстве, ни в MEGA — кнопка на клипе, окно, «Выбрать файл» (другое имя) → клипы на новом файле
await ed(() => { const P = window.__ed.P, c = P.clips[0]; P.media.dead0000dead0000 = { name: "Пропавшее.mov", dur: 8, w: 1280, h: 720 }; P.clips.push({ ...JSON.parse(JSON.stringify(c)), id: "lost1", media: "dead0000dead0000" }); window.__ed.layout(); });
await page.waitForTimeout(300);
ok(/Восстановить/.test(await page.locator('.clip[data-id="lost1"] .clip-note').textContent().catch(() => "")), "клип без файла: «Нет файла · Восстановить», а не ошибка");
await page.click('.clip[data-id="lost1"] .clip-note'); await page.waitForSelector(".rs-row");
ok(/Нет ни на устройстве, ни в MEGA/.test(await page.locator('.rs-row[data-restore-key="dead0000dead0000"]').textContent()), "окно: что с каждым файлом");
await page.screenshot({ path: "tests/shots/restore-ipad.png" });
const [fc] = await Promise.all([page.waitForEvent("filechooser"), page.click('[data-restore-pick="dead0000dead0000"]')]);
await fc.setFiles({ name: "Другое имя.webm", mimeType: "video/webm", buffer: fs.readFileSync("tests/sample.webm") });
await page.waitForFunction(() => { const c = window.__ed.P.clips.find((x) => x.id === "lost1"); return c && c.media !== "dead0000dead0000" && window.__ed.recOf(c.media)?.ok; }, null, { timeout: 15000 }).catch(() => {}); await page.waitForTimeout(300);
ok(await ed(() => { const P = window.__ed.P, c = P.clips.find((x) => x.id === "lost1"); return c.media !== "dead0000dead0000" && P.media[c.media]?.name === "Другое имя.webm" && !P.media.dead0000dead0000; }), "выбран файл с другим именем → клип на нём, монтаж прежний");
// 3) два 4K-оригинала: в памяти только одно видео (то, что под линией)
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "rs-"));
const mk = (n, c) => { const f = path.join(tmp, n); execFileSync("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", `color=c=${c}:s=3840x2160:r=10`, "-t", "2", "-c:v", "libvpx-vp9", "-b:v", "100k", "-deadline", "realtime", "-cpu-used", "8", "-y", f]); return fs.readFileSync(f).toString("base64"); };
const v1 = mk("a.webm", "red"), v2 = mk("b.webm", "blue");
await page.evaluate(async ([a, b]) => {
  const m = await import("/app/js/media.js"), recs = [];
  for (const [n, d] of [["Четыре К 1.webm", a], ["Четыре К 2.webm", b]]) { const f = new File([Uint8Array.from(atob(d), (c) => c.charCodeAt(0))], n, { type: "video/webm" }); const r = await m.addFromDevice(f); recs.push(r.rec); }
  window.__ed.addClips(recs);
}, [v1, v2]);
await page.waitForTimeout(2500);
const live = await page.evaluate(() => [...document.querySelectorAll("video.src")].filter((v) => v.getAttribute("src") && v.videoWidth * v.videoHeight > 2.2e6).length);
const heavy = await ed(() => Object.keys(window.__ed.P.media).filter((k) => window.__ed.recOf(k)?.heavy).length);
ok(heavy === 2 && live <= 1, `два 4K-оригинала: в памяти ${live} (тяжёлых ${heavy})`);
ok(!errors.length, "без ошибок страницы" + (errors.length ? ": " + errors.join("; ") : ""));
await ctx.close(); await br.close();
console.log(failed ? `ошибок: ${failed}` : "восстановление: всё ок");
process.exit(failed ? 1 : 0);
