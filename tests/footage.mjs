// Футажи из папок MEGA: обзор по папкам, миниатюры, поиск, ★, недавние; вставка клипом и наложением (копия в «Исходники»
// на сервере MEGA, небольшой файл — сам копия для превью). Запуск: node tests/footage.mjs (сервер tests/serve.py 8765)
import { browser, openApp } from "./sceneapp.mjs";
let failed = 0;
const ok = (c, name) => { console.log((c ? "  ✓ " : "  ✗ ") + name); if (!c) failed++; };
const br = await browser();
async function run(label, viewport, scale) {
  console.log(label);
  const { ctx, page, errors, ed } = await openApp(br, viewport, scale);
  const clips0 = await ed(() => window.__ed.P.clips.length);
  await page.locator("nav.tools:not([hidden]) [data-tool=media]").click();
  await page.click(".lib [data-footage]");
  await page.waitForSelector(".foot [data-foot-dir]");
  ok(await page.locator('.foot [data-foot-dir="Для монтажа ПАК"]').count() === 1, "футажи: папки MEGA сверху");
  await page.click('.foot [data-foot-dir="Для монтажа ПАК"]'); await page.click('.foot [data-foot-dir="Футажи"]');
  await page.waitForSelector('.foot [data-foot="Дым.mov"]');
  ok(await page.locator('.foot [data-foot-dir="Огонь"]').count() === 1 && await page.locator(".foot .foot-crumbs").textContent() === "MEGA›Для монтажа ПАК›Футажи", "подпапки и путь «MEGA › ПАК › Футажи»");
  await page.waitForFunction(() => /url\(/.test(document.querySelector('.foot [data-foot="Дым.mov"] .th').style.backgroundImage), null, { timeout: 5000 }).catch(() => {});
  ok(await ed(() => /url\(/.test(document.querySelector('.foot [data-foot="Дым.mov"] .th').style.backgroundImage)), "миниатюра MEGA на плитке");
  await page.click('.foot [data-foot="Дым.mov"]'); await page.waitForTimeout(300);
  ok(await page.locator(".foot .foot-pick [data-foot-clip]").count() === 1, "плитка → предпросмотр и «В ролик / Наложение»");
  await page.screenshot({ path: `tests/shots/footage-pick-${label}.png` });
  await page.fill(".foot [data-foot-q]", "пла"); await page.waitForSelector('.foot [data-foot="Пламя.mp4"]');
  ok(await page.locator(".foot .ft:not(.dir)").count() === 1, "поиск по подпапкам: «пла» → Пламя.mp4");
  await page.click('.foot [data-foot="Пламя.mp4"]'); await page.click(".foot [data-foot-star]");
  await page.click('.foot [data-foot-tab="fav"]'); await page.waitForTimeout(100);
  ok(await page.locator('.foot [data-foot="Пламя.mp4"]').count() === 1, "★ — в «Избранном»");
  await page.screenshot({ path: `tests/shots/footage-${label}.png` });
  await page.click('.foot [data-foot="Пламя.mp4"]'); await page.click(".foot [data-foot-clip]");
  await page.waitForFunction((n) => window.__ed.P.clips.length === n + 1, clips0, { timeout: 8000 }).catch(() => {});
  const r = await ed(async () => { const P = window.__ed.P, c = P.clips.at(-1); return { n: P.clips.length, name: P.media[c.media]?.name, dur: P.media[c.media]?.dur, log: window.__fakeLog.filter((x) => x.startsWith("copy")), there: !!window.__fakeFiles["Исходники/Пламя.mp4"] }; });
  ok(r.n === clips0 + 1 && r.name === "Пламя.mp4" && r.dur > 7 && r.there, "«В ролик»: клип в конце, копия в «Исходниках» на сервере MEGA " + JSON.stringify(r.log));
  // наложение из «Недавних» не берёт файл заново; картинка-футаж → наложение
  await page.locator("nav.tools:not([hidden]) [data-tool=media]").click().catch(() => {});
  await page.click(".lib [data-footage]"); await page.click('.foot [data-foot-tab="recent"]');
  await page.click('.foot [data-foot="Пламя.mp4"]'); await page.click(".foot [data-foot-ov]");
  await page.waitForTimeout(500);
  const ov = await ed(() => (window.__ed.P.scene?.elements || []).filter((e) => e.kind === "video").length);
  ok(ov === 1 && (await ed(() => window.__fakeLog.filter((x) => x.startsWith("copy")).length)) === 1, "«Наложение» из «Недавних»: видео в графике, второй копии нет");
  // звук видео в графике — отдельно
  await ed(() => { const e = window.__ed.P.scene.elements.find((x) => x.kind === "video"); e.style.volume = 1; });
  await page.locator("nav.ctxbar:not([hidden]) [data-tool=sc-edit]").click(); await page.click(".panel [data-sc-extract]");
  const xs = await ed(() => { const P = window.__ed.P, e = P.scene.elements.find((x) => x.kind === "video"), x = P.sounds.find((y) => y.media === e.style.src); return { vol: e.style.volume, x, job: window.__ed.job().sounds?.some((y) => y.media) }; });
  ok(xs.vol === 0 && xs.x && xs.x.volume === 1 && xs.job, "звук видео в графике — отдельно на дорожке звуков");
  // «Звуки»: встроенные по разделам, ★, вставка (копия в MEGA .studio/media), «Мои папки» — разделы ПАК
  for (let i = 0; i < 3 && await page.locator("nav.tools:not([hidden]):not(.ctxbar):not(.clipbar) [data-tool=sound]").count() === 0; i++) await page.locator("nav:not([hidden]) [data-tool=back]").first().click();
  await page.locator("nav.tools:not([hidden]):not(.ctxbar):not(.clipbar) [data-tool=sound]").click(); await page.waitForTimeout(200);
  await page.click(".panel >> text=Добавить музыку или звук здесь");
  await page.click('.lib [data-snd-tab="sfx"]'); await page.waitForSelector('.lib [data-snd="Свуш"]');
  const nsfx = await page.locator(".lib .item.snd").count();
  await page.click('.lib [data-snd-group="Удары"]');
  ok(nsfx >= 14 && await page.locator(".lib .item.snd").count() === 3, `встроенные звуки: ${nsfx}, раздел «Удары» — 3`);
  await page.click('.lib [data-snd="Удар"] [data-snd-star]');
  await page.screenshot({ path: `tests/shots/sounds-${label}.png` });
  await page.click('.lib [data-snd="Удар"] .badge');
  await page.waitForFunction(() => window.__ed.P.sounds.some((x) => window.__ed.P.audios[x.audio]?.name === "Удар"), null, { timeout: 5000 }).catch(() => {});
  await page.waitForTimeout(500);
  const sj = await ed(() => { const P = window.__ed.P, x = P.sounds.find((y) => P.audios[y.audio]?.name === "Удар"); return x && { path: P.audios[x.audio].path, up: !!window.__fakeFiles[P.audios[x.audio].path], dur: P.audios[x.audio].dur }; });
  ok(sj && sj.up && sj.path.startsWith("10 бит/.studio/media/sfx-") && sj.dur > 1, "встроенный «Удар» на дорожке, копия в MEGA " + (sj && sj.path));
  // «Ритм» у встроенного бита 120: удары отмечены, края объектов к ним прилипают
  await page.click(".panel >> text=Добавить музыку или звук здесь");
  await page.click('.lib [data-snd-tab="sfx"]'); await page.click('.lib [data-snd-group="Музыка"]'); await page.click('.lib [data-snd="Бит 120"] .badge');
  await page.waitForTimeout(400); await page.click(".panel [data-beats]");
  await page.waitForFunction(() => Object.values(window.__ed.P.audios).some((a) => a.beats), null, { timeout: 8000 }).catch(() => {});
  const bt = await ed(() => { const a = Object.values(window.__ed.P.audios).find((a) => a.beats); return a && { bpm: a.bpm, n: a.beats.length, dots: document.querySelectorAll(".sn .bt").length }; });
  ok(bt && bt.bpm === 120 && bt.dots > 5, "«Ритм»: удары бита отмечены на дорожке " + JSON.stringify(bt));
  await page.click(".panel >> text=Добавить музыку или звук здесь");
  await page.click('.lib [data-snd-tab="fav"]'); await page.waitForTimeout(100);
  ok(await page.locator('.lib [data-snd="Удар"]').count() === 1, "★ у звука — в «Избранном»");
  await page.click('.lib [data-snd-tab="pack"]'); await page.waitForSelector('.lib [data-snd="Спокойная.webm"]');
  ok((await page.locator('.lib [data-snd="Спокойная.webm"] small').textContent()).startsWith("Музыка"), "«Мои папки»: раздел по подпапке ПАК");
  await page.click('.sheet [aria-label="Закрыть"]');
  ok(!errors.length, "без ошибок" + (errors.length ? ": " + errors.join(" | ") : ""));
  await ctx.close();
}
await run("ipad", { width: 1180, height: 820 }, 1);
if (process.env.ONLY !== "ipad") await run("iphone", { width: 390, height: 844 }, 1);
await br.close();
process.exit(failed ? 1 : 0);
