// Исправления по общей проверке (docs/QA-PLAN.md). NODE_PATH=$(npm root -g) node tests/qatest.mjs
import { browser, openApp } from "./sceneapp.mjs";
let failed = 0;
const ok = (c, name) => { console.log((c ? "  ✓ " : "  ✗ ") + name); if (!c) failed++; };
const br = await browser();
{
  console.log("ipad");
  const { ctx, page, errors, ed } = await openApp(br, { width: 1180, height: 820 }, 1);
  // графика на клипе, который удалили, не пропадает: едет к месту склейки, как текст дорожки
  await ed(() => { window.__ed.seek(5); window.__ed.addText(); }); await page.waitForTimeout(300);
  await page.click("nav.ctxbar:not([hidden]) [data-tool=back]"); await page.waitForTimeout(200);
  await ed(() => window.__ed.seek(2)); await page.click("[data-tool=split]");
  await page.locator(".clip").nth(0).tap(); await page.click("[data-tool=delete]"); await page.waitForTimeout(300);
  const ti = await ed(() => window.__ed.titles().map((x) => [+x.start.toFixed(2), +x.end.toFixed(2)]));
  ok(ti.length === 1 && Math.abs(ti[0][0] - 3) < 0.05, "текст после удалённого куска клипа остался и сдвинулся на 3 с " + JSON.stringify(ti));
  // клавиши копии клипа: Ctrl+C / Ctrl+V / Ctrl+D
  await page.locator(".clip").nth(0).tap(); const n0 = await ed(() => window.__ed.P.clips.length);
  await page.keyboard.press("Control+d"); ok((await ed(() => window.__ed.P.clips.length)) === n0 + 1, "Ctrl+D — копия клипа");
  await page.keyboard.press("Control+c"); await ed(() => window.__ed.seek(0)); await page.keyboard.press("Control+v");
  const cl = await ed(() => window.__ed.P.clips.map((c) => c.id)); ok(cl.length === n0 + 2, "Ctrl+C, Ctrl+V — клип вставлен на стык у линии");
  // «Дорожки → Текст → Скрыть»: титр сцены не виден и не идёт в задание сборщику
  const tj = (q) => ed((q) => { const j = window.__ed.job(); return JSON.stringify(j.scene?.elements?.filter((e) => e.kind === q) || []).length > 2; }, q);
  ok(await tj("title"), "титр есть в задании");
  await page.click("[data-tool=tracks]"); await page.click('[data-trk="tx:hide"]'); await page.waitForTimeout(200);
  ok(!(await tj("title")), "«Дорожки → Текст → Скрыть»: титра нет в задании");
  await page.click('[data-trk="tx:hide"]'); await page.click('.sheet [aria-label="Закрыть"]');
  // «Где что лежит»: поиск инструментов — строка с путём, касание делает дело (клип под линией выбирается сам)
  await page.click("nav.tools.clipbar [data-tool=back]").catch(() => {});
  await page.click(".find-btn"); await page.fill(".find-q", "стоп кадр"); await page.waitForTimeout(150);
  const fr = await page.locator(".find-row").first().textContent();
  ok(/Стоп-кадр/.test(fr) && /Клип → Стоп-кадр/.test(fr), "поиск «стоп кадр» → «Стоп-кадр · Клип → Стоп-кадр»");
  const nc = await ed(() => window.__ed.P.clips.length); await ed(() => window.__ed.seek(0.5));
  await page.locator(".find-row").first().click(); await page.waitForTimeout(400);
  ok((await ed(() => window.__ed.P.clips.some((c) => c.freeze != null))) && (await ed(() => window.__ed.P.clips.length)) > nc, "касание по строке — стоп-кадр вставлен в клип под линией");
  await page.keyboard.press("/"); await page.fill(".find-q", "lut"); await page.locator(".find-row").first().click(); await page.waitForTimeout(400);
  ok(await page.locator(".panel").isVisible() && /LUT/.test(await page.locator(".panel").textContent()), "поиск «lut» → панель «Цвет», вкладка LUT");
  await page.click("[data-tool=reverse]").catch(() => {}); await page.click("nav.tools:not([hidden]) [data-tool=color]").catch(() => {});
  // долгое нажатие на значок у ▶ — название, без действия
  const mk0 = await ed(() => (window.__ed.P.markers || []).length);
  const bb = await page.locator("[data-tool=marker]").boundingBox();
  if (bb) { const cdp = await ctx.newCDPSession(page), tp = (type, pts) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: pts });
    await tp("touchStart", [{ x: bb.x + bb.width / 2, y: bb.y + bb.height / 2 }]); await page.waitForTimeout(800);
    const tipTxt = await page.locator(".lp-tip:not([hidden])").textContent().catch(() => ""); await tp("touchEnd", []); await page.waitForTimeout(200);
    ok(/Метка/.test(tipTxt) && (await ed(() => (window.__ed.P.markers || []).length)) === mk0, "долгое нажатие на ⚑ — подпись «" + tipTxt + "», метка не ставится"); }
  // поиск эффекта без результата — «Ничего не найдено»
  await page.click("nav.tools.clipbar [data-tool=back]").catch(() => {}); await page.click("nav.tools:not([hidden]) [data-tool=fx]"); await page.fill(".fx-search", "щщщ"); await page.waitForTimeout(200);
  ok(await page.locator(".fx-none").count() === 1, "эффекты: пустой поиск — «Ничего не найдено»");
  await page.fill(".fx-search", ""); await page.locator(".fx-tiles [data-fx]").first().click(); await page.waitForTimeout(400);
  ok(/Длительность/.test(await page.locator(".panel").textContent()), "выбранный эффект: ползунок «Длительность»");
  await page.keyboard.press("Escape");
  // экспорт с клипом без файла: не «дождитесь», а кнопка «Восстановить»
  await ed(() => { const P = window.__ed.P, c = P.clips[0]; P.media.dead0000dead0000 = { name: "Пропавшее.mov", dur: 8, w: 1280, h: 720 }; P.clips.push({ ...JSON.parse(JSON.stringify(c)), id: "lost1", media: "dead0000dead0000" }); window.__ed.layout(); });
  await page.click("text=Экспорт"); await page.waitForSelector(".export"); await page.click(".export >> text=Собрать видео");
  ok(await page.locator("[data-exp-settings]").count() === 1, "экспорт без токена GitHub: кнопка «Открыть «Настройки»»");
  await ed(async () => { const { settings } = await import("/app/js/store.js"); settings.set("gh", "test"); }); await page.click(".export >> text=Собрать видео");
  await page.waitForSelector("[data-exp-restore]", { timeout: 8000 }).catch(() => {});
  ok(/без файла/.test(await page.locator(".export .error").textContent().catch(() => "")) && await page.locator("[data-exp-restore]").count() === 1, "экспорт: клип без файла → «Восстановить»");
  await page.click("[data-exp-restore]"); ok(await page.waitForSelector(".rs-row", { timeout: 4000 }).then(() => true).catch(() => false), "«Восстановить» открывает окно восстановления");
  ok(!errors.length, "без ошибок" + (errors.length ? ": " + errors.join(" | ") : ""));
  await ctx.close();
}
{
  console.log("iphone");
  const { ctx, page, errors, ed } = await openApp(br, { width: 390, height: 844 }, 1);
  ok(await page.locator("[data-tool=more]").isVisible() && !(await page.locator("[data-tool=marker]").isVisible()), "iPhone: вместо значков, которым нет места, — «⋯»");
  await page.click("[data-tool=more]"); await page.click(".more-row >> text=Метка"); await page.waitForTimeout(200);
  ok((await ed(() => (window.__ed.P.markers || []).length)) === 1, "«⋯» → «Метка здесь» ставит метку");
  await page.click(".find-btn"); ok(await page.locator(".find-q").isVisible(), "iPhone: поиск инструментов виден вверху");
  await page.screenshot({ path: "tests/shots/qa-find-iphone.png" });
  await page.click('.sheet [aria-label="Закрыть"]');
  // сборка идёт, окно закрыли — ход виден на кнопке «Экспорт»
  await ed(async () => { const { settings } = await import("/app/js/store.js"); settings.set("gh", "test"); });
  await page.click(".exp-btn"); await page.click(".export >> text=Собрать видео"); await page.waitForTimeout(1500);
  await page.click('.sheet [aria-label="Закрыть"]'); await page.waitForTimeout(500);
  const eb = await page.locator(".exp-btn").textContent();
  ok(/Собирается|Готово/.test(eb), "окно «Экспорт» закрыто — на кнопке ход: «" + eb.trim() + "»");
  // проекты: ⋯ на карточке — копия и переименовать
  await page.keyboard.press("Escape"); await page.locator(".sheet [aria-label=\"Закрыть\"]").click({ timeout: 1000 }).catch(() => {}); await page.click("button.link >> text=Проекты"); await page.waitForSelector(".home .card:not(.new)");
  const nP = await page.locator(".home .card:not(.new)").count();
  await page.locator(".home .card:not(.new) .pmore").first().click(); await page.click('[data-pmore="copy"]'); await page.waitForTimeout(400);
  ok((await page.locator(".home .card:not(.new)").count()) === nP + 1, "проекты: ⋯ → «Сделать копию»");
  await page.locator(".home .card:not(.new) .pmore").first().click(); await page.click('[data-pmore="rename"]');
  await page.locator(".sheet input").last().fill("Переименованный"); await page.keyboard.press("Enter"); await page.waitForTimeout(400);
  ok(await page.locator(".home .card >> text=Переименованный").count() === 1, "проекты: ⋯ → «Переименовать»");
  ok(!errors.length, "без ошибок" + (errors.length ? ": " + errors.join(" | ") : ""));
  await ctx.close();
}
{
  console.log("мышь");
  const { ctx, page, errors, ed } = await openApp(br, { width: 1180, height: 820 }, 1, { touch: false });
  const cb = await page.locator(".clip").first().boundingBox();
  await page.mouse.click(cb.x + cb.width * 0.5, cb.y + cb.height / 2, { button: "right" }); await page.waitForTimeout(200);
  ok(await page.locator(".ctx-menu").isVisible(), "правая кнопка по клипу — меню");
  await page.click(".ctx-menu >> text=Разрезать здесь"); await page.waitForTimeout(200);
  ok((await ed(() => window.__ed.P.clips.length)) === 2 && !(await page.locator(".ctx-menu").count()), "меню → «Разрезать здесь» — два клипа");
  ok(!errors.length, "без ошибок" + (errors.length ? ": " + errors.join(" | ") : ""));
  await ctx.close();
}
{ // версия: в «Настройках», новая — плашка «Обновить» (сохранить → перезагрузить), ленивые модули — сразу той же версии
  const ctx = await br.newContext({ viewport: { width: 1180, height: 820 }, locale: "ru-RU" }), page = await ctx.newPage();
  let sha = "aaaaaaa1111"; await page.route("**/version.json*", (r) => r.fulfill({ contentType: "application/json", body: JSON.stringify({ sha, date: "2026-12-29T10:00:00Z" }) }));
  await page.goto("http://127.0.0.1:8765/app/"); await page.waitForSelector(".home"); await page.waitForTimeout(3600);
  const lazy = await page.evaluate(() => performance.getEntriesByType("resource").some((e) => /cube\.mjs/.test(e.name)));
  await page.click('.home-head [aria-label="Настройки"]');
  const vt = await page.locator("[data-ver]").textContent().catch(() => "");
  ok(/aaaaaaa/.test(vt) && lazy, `версия в «Настройках» (${vt.trim()}), модули по ходу работы — загружены сразу`);
  sha = "bbbbbbb2222"; await page.evaluate(() => import("/app/js/version.js").then((m) => m.check()));
  const bar = await page.locator(".upd [data-upd]").isVisible().catch(() => false);
  let reloaded = false; page.once("load", () => (reloaded = true));
  if (bar) { await page.click(".upd [data-upd]"); await page.waitForTimeout(1500); }
  ok(bar && reloaded, "новая версия — «Есть новая версия · Обновить», касание перезагружает");
  await ctx.close();
}
await br.close();
process.exit(failed ? 1 : 0);
