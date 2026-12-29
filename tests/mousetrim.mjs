// Мышь (компьютер, iPad с мышью/трекпадом): края объектов на дорожке тянутся сразу, без выбора и без окна.
// Запуск: node tests/mousetrim.mjs (сервер tests/serve.py 8765). Контекст без касаний — указатель «мышь».
import { createRequire } from "module";
const { chromium } = createRequire(import.meta.url)("playwright");
import fs from "fs";
const fake = fs.readFileSync(new URL("./fake.js", import.meta.url), "utf8");
let failed = 0;
const ok = (c, name) => { console.log((c ? "  ✓ " : "  ✗ ") + name); if (!c) failed++; };
const browser = await chromium.launch({ args: ["--autoplay-policy=no-user-gesture-required", "--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"] });
const ctx = await browser.newContext({ viewport: { width: 1180, height: 820 }, deviceScaleFactor: 1, locale: "ru-RU" });
const page = await ctx.newPage();
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
await page.addInitScript(fake);
await page.goto("http://127.0.0.1:8765/app/");
await page.waitForSelector(".home");
await page.click(".setup");
await page.fill("input[type=email]", "me@example.com"); await page.fill('input[placeholder="Пароль MEGA"]', "верный"); await page.click("text=Войти");
await page.waitForSelector("text=Вход выполнен");
await page.click("summary"); await page.fill('input[placeholder^="Токен"]', "github_pat_ok"); await page.click("text=Сохранить и проверить");
await page.waitForSelector("text=Токен сохранён"); await page.click('.sheet [aria-label="Закрыть"]'); await page.waitForTimeout(300);
await page.click(".card.new"); await page.click(".empty .btn");
await page.click(".lib [data-from-mega]"); await page.click(".lib .item >> text=Съёмка 1.mov"); await page.click(".lib [data-mega-take]");
await page.waitForSelector(".lib .badge.on"); await page.click(".lib-foot .btn");
await page.waitForFunction(() => window.__ed && Math.abs(window.__ed.total() - 8) < 0.2);
const ed = (f, a) => page.evaluate(f, a);
const pps = async (sel) => { const b = await page.locator(sel).first().boundingBox(); return b; };
async function pull(sel, side, dx) {   // взяться мышью за край и потянуть
  const b = await pps(sel);
  const x = side === "r" ? b.x + b.width - 3 : b.x + 3, y = b.y + b.height / 2;
  await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x + dx / 2, y, { steps: 4 }); await page.mouse.move(x + dx, y, { steps: 4 }); await page.mouse.up();
  await page.waitForTimeout(150);
}
// титр, звук-подобный отрезок (эффект), облако — добавить и снять выбор
await ed(() => { window.__ed.seek(1); window.__ed.addText(); });
await page.locator("nav.ctxbar:not([hidden]) [data-tool=back]").click();
await page.waitForTimeout(200);
const T0 = async () => (await ed(() => window.__ed.titles()))[0], TX = async () => `.sc[data-id="${(await T0()).id}"]`;
ok(!(await page.locator(".sc.sel").count()), "титр не выбран");
const pxs = await ed(() => { const x = window.__ed.titles()[0], el = document.querySelector(`.sc[data-id="${x.id}"]`); return el.getBoundingClientRect().width / (x.end - x.start); });
let e0 = (await T0()).end;
await pull(await TX(), "r", 80);
let e1 = (await T0()).end;
ok(Math.abs(e1 - e0 - 80 / pxs) < 0.15 && !(await page.locator(".sc.sel").count()), `титр: правый край мышью без выбора (+${(e1 - e0).toFixed(2)} с)`);
const s0 = (await T0()).start;
await pull(await TX(), "l", 40);
ok(Math.abs((await T0()).start - s0 - 40 / pxs) < 0.15, "титр: левый край мышью");
const m0 = (await T0()).start, len0 = (await T0()).end - m0;
{ const b = await pps(await TX()); await page.mouse.move(b.x + b.width / 2, b.y + 10); await page.mouse.down(); await page.mouse.move(b.x + b.width / 2 - 50, b.y + 10, { steps: 6 }); await page.mouse.up(); await page.waitForTimeout(150); }
{ const x = await T0(); ok(x.start < m0 - 0.2 && Math.abs(x.end - x.start - len0) < 0.01, "титр: переносится мышью целиком, длина та же"); }
await page.locator(await TX()).click(); await page.waitForTimeout(200);
ok(await page.locator(".sc.sel").count() === 1 && await ed(() => window.__ed.scSel === window.__ed.titles()[0].id), "щелчок мышью по титру по-прежнему выбирает его");
await page.locator("nav.ctxbar:not([hidden]) [data-tool=back]").click(); await page.waitForTimeout(200);
// клип: край без выбора
const c0 = await ed(() => window.__ed.P.clips[0].out);
await page.locator(".clip .grip.r").first().scrollIntoViewIfNeeded();   // край длинного клипа — за краем экрана
{ const b = await page.locator(".clip .grip.r").first().boundingBox(), x = b.x + b.width / 2, y = b.y + b.height / 2;
  await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x - 60, y, { steps: 6 }); await page.mouse.up(); await page.waitForTimeout(200); }
ok(await ed(() => window.__ed.P.clips[0].out) < c0 - 0.3, "клип: правый край мышью без выбора — стал короче");
// субтитры: правый край строки мышью, строка не выбрана
await page.click("nav.tools:not([hidden]) [data-tool=subs]").catch(async () => { await page.click("nav.clipbar [data-tool=back]"); await page.click("nav.tools:not([hidden]) [data-tool=subs]"); });
await page.click("text=Создать субтитры");
await page.waitForFunction(() => window.__ed.lines.length > 0);
await page.click(".panel-head >> text=Готово").catch(() => {});
await page.waitForTimeout(300);
const le0 = await ed(() => window.__ed.lines[0].end);
await page.locator(".sub").first().scrollIntoViewIfNeeded(); await page.waitForTimeout(300);   // прокрутка двигает дорожку — подождать
await pull(".sub", "r", 50);
ok(await ed(() => window.__ed.lines[0].end) > le0 + 0.1 && !(await page.locator(".sub.one").count()), `субтитры: край строки мышью без выбора (${le0.toFixed(2)} → ${(await ed(() => window.__ed.lines[0].end)).toFixed(2)} с)`);
// нажатие на субтитр — выбран только он; нажатие на другой — только другой
await page.locator(".sub").nth(3).click(); await page.waitForTimeout(150);
await page.locator(".sub").nth(4).click(); await page.waitForTimeout(150);
ok(await ed(() => window.__ed.subApi.selLines().length) === 1 && await page.locator(".sub.sel").count() === 1, "щелчок по другому субтитру — выбран только он");
// галочка «ЗАГЛАВНЫЕ БУКВЫ» (вкладка «Шрифт»)
await ed(() => window.__ed.subApi.setAll(true)); await page.waitForTimeout(150);
await page.click(".panel .tabs >> text=Шрифт"); await page.click("[data-case=upper]"); await page.waitForTimeout(150);
const up = await ed(() => window.__ed.P.subs.style.case === "upper" && window.__ed.lines[0].words[0].text === window.__ed.lines[0].words[0].text.toUpperCase());
await page.click("[data-case=upper]"); await page.waitForTimeout(150);
ok(up && await ed(() => window.__ed.P.subs.style.case) === "none", "галочка «ЗАГЛАВНЫЕ БУКВЫ»: ставится — заглавные, снимается — обычные");
// вкладка «Шрифт»: первым — текущий, потом избранные
await page.locator(".fonts:not(.font-now):not(.font-fav):not(.font-recent) button:has-text('Rubik') .star").first().click(); await page.waitForTimeout(200);
const fnow = await page.locator("[data-font-now]").getAttribute("data-font-now"), ffav = await page.locator(".font-fav button").allInnerTexts();
ok(fnow === (await ed(() => window.__ed.subApi.cur().font)) && ffav.some((x) => x.includes("Rubik")), `шрифт: «Сейчас» — ${fnow}, «Избранные» — ${ffav.map((x) => x.replace(/[★☆]/g, "").trim()).join(", ")}`);
// группа субтитров двигается по видео вместе, каждый со своего места
await ed(() => { const L = window.__ed.lines; window.__ed.subApi.setAll(false); });
await ed(() => { const P = window.__ed.P, L = window.__ed.lines; const a = L[3], b = L[5]; (P.words[a.key][a.i0].ls ||= {}).y = 0.3; (P.words[b.key][b.i0].ls ||= {}).y = 0.8; window.__ed.subApi.live(); });
await page.locator(".sub").nth(3).click(); await page.waitForTimeout(150);
await page.locator(".sub").nth(5).click({ modifiers: ["Shift"] }); await page.waitForTimeout(200);
const g0s = await ed(() => window.__ed.subApi.selLines().map((l) => { const P = window.__ed.P; return { x: P.words[l.key][l.i0].ls?.x ?? 0.5, y: P.words[l.key][l.i0].ls?.y ?? P.subs.style.y ?? 0.72 }; }));
{ const vb = await page.locator(".view canvas").first().boundingBox(); await ed(() => window.__ed.seek(window.__ed.lines[4].start + 0.1));
  await page.mouse.move(vb.x + vb.width / 2, vb.y + vb.height / 2); await page.mouse.down(); await page.mouse.move(vb.x + vb.width / 2 + 40, vb.y + vb.height / 2 + 30, { steps: 6 }); await page.mouse.up(); await page.waitForTimeout(200); }
const g1s = await ed(() => window.__ed.subApi.selLines().map((l) => { const P = window.__ed.P; return { x: P.words[l.key][l.i0].ls?.x, y: P.words[l.key][l.i0].ls?.y }; }));
const dys = g1s.map((v, i) => +(v.y - g0s[i].y).toFixed(4)), ys = g1s.map((v) => v.y);
ok(g0s.length >= 2 && new Set(ys.map((y) => y.toFixed(3))).size > 1 && dys.every((d) => Math.abs(d - dys[0]) < 1e-6 && Math.abs(d) > 0.01), `группа субтитров (${g0s.length}) двигается вместе, места не слипаются: y ${ys.map((y) => y.toFixed(2)).join(", ")}`);
// направляющие центра: тянем строку к центру кадра — розовые линии и прилипание
{ await page.locator(".sub").nth(4).click(); await page.waitForTimeout(150);
  await ed(() => window.__ed.seek(window.__ed.lines[4].start + 0.1)); await page.waitForTimeout(150);
  const p0 = await ed(() => { const P = window.__ed.P, l = window.__ed.lines[4], ls = P.words[l.key][l.i0].ls || {}; return { x: ls.x ?? 0.5, y: ls.y ?? P.subs.style.y ?? 0.72 }; });
  const vb = await page.locator(".view canvas").first().boundingBox(), x = vb.x + vb.width * 0.3, y = vb.y + vb.height * 0.3;
  await page.mouse.move(x, y); await page.mouse.down();
  await page.mouse.move(x + (0.5 - p0.x) * vb.width + 3, y + (0.5 - p0.y) * vb.height - 3, { steps: 8 });
  const vis = await ed(() => [...document.querySelectorAll(".guide-c")].filter((g) => !g.hidden).length);
  await page.screenshot({ path: "tests/shots/mouse-guides.png" });
  await page.mouse.up(); await page.waitForTimeout(150);
  const p1 = await ed(() => { const P = window.__ed.P, l = window.__ed.lines[4], ls = P.words[l.key][l.i0].ls || {}; return { x: ls.x, y: ls.y, vis: [...document.querySelectorAll(".guide-c")].filter((g) => !g.hidden).length }; });
  ok(vis === 2 && p1.x === 0.5 && p1.y === 0.5 && p1.vis === 0, "направляющие центра видны при перетаскивании, строка прилипает к центру " + JSON.stringify({ vis, p1 })); }
await ed(() => { const P = window.__ed.P, st = { ...P.subs.style }; P.subs.styles = [{ name: "Основной", style: { ...st, font: "Montserrat" } }]; P.subs.style = { ...st, font: "Montserrat" }; window.__ed.subApi.rerender(); });
await page.click(".panel .tabs >> text=Стили"); await page.waitForTimeout(200);
const sum = await page.locator("[data-summary]").innerText().catch(() => "");
ok(/Основной/.test(sum) && /Montserrat/.test(sum) && await page.locator(".presets button.on[aria-label=Основной]").count() >= 1, "стиль проекта виден и подсвечен, сводка «что стоит»: " + sum.replace(/\s+/g, " "));
await page.screenshot({ path: "tests/shots/mouse-substyle.png" });
await page.click(".panel-head >> text=Готово").catch(() => {});
// Ctrl + колесо — приблизить/отдалить дорожку
{
  const w0 = await ed(() => document.querySelector(".tl-inner").scrollWidth), b = await page.locator(".tl").boundingBox();
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
  await page.keyboard.down("Control"); for (let i = 0; i < 5; i++) await page.mouse.wheel(0, -100); await page.keyboard.up("Control"); await page.waitForTimeout(200);
  const w1 = await ed(() => document.querySelector(".tl-inner").scrollWidth);
  await page.keyboard.down("Control"); for (let i = 0; i < 5; i++) await page.mouse.wheel(0, 100); await page.keyboard.up("Control"); await page.waitForTimeout(200);
  const w2 = await ed(() => document.querySelector(".tl-inner").scrollWidth);
  ok(w1 > w0 * 1.3 && w2 < w1 * 0.8, `Ctrl + колесо: приближает (${w0} → ${w1}) и отдаляет (→ ${w2})`);
}
// шаг назад / вперёд у ▶
ok(await page.locator('.acts [data-tool=undo]').isVisible() && await page.locator('.acts [data-tool=redo]').isVisible(), "у ▶ есть «Шаг назад» и «Шаг вперёд»");
// выделение рамкой: два титра и строка субтитров
await ed(() => { const E = window.__ed; E.seek(4.2); E.addText(); const B = E.titles(); B[0].start = 0.6; B[0].end = 2; B[1].start = 3; B[1].end = 4.5;
  const L = (id, s, e) => { const el = E.P.scene.elements.find((x) => x.id === id); el.life = { from: { t: s }, to: { t: e } }; }; L(B[0].id, 0.6, 2); L(B[1].id, 3, 4.5); E.layout(); });
await page.locator("nav.ctxbar:not([hidden]) [data-tool=back]").click(); await page.waitForTimeout(250);
const TID = await ed(() => window.__ed.titles().map((x) => x.id)), tq = (i) => `.sc[data-id="${TID[i]}"]`, tAll = TID.map((_, i) => tq(i)).join(", "), tSel = TID.map((_, i) => tq(i) + ".msel").join(", ");
await page.locator(".tl-sc").scrollIntoViewIfNeeded();
await ed(() => { document.querySelector(".tl-scroll").scrollLeft = 0; });
await page.waitForTimeout(150);
{
  const row = await page.locator(".tl-sc").boundingBox(), subs = await page.locator(".tl-subs").boundingBox(), last = await page.locator(tq(1)).boundingBox();
  const x0 = row.x + 2, y0 = row.y + 2, x1 = Math.min(last.x + last.width - 4, 1170), y1 = subs.y + subs.height / 2;
  await page.mouse.move(x0, y0); await page.mouse.down(); await page.mouse.move((x0 + x1) / 2, (y0 + y1) / 2, { steps: 5 }); await page.mouse.move(x1, y1, { steps: 5 }); await page.mouse.up();
  await page.waitForTimeout(250);
}
const nSel = await page.locator(".msel").count(), nTx = await page.locator(tSel).count(), nSub = await page.locator(".sub.msel").count();
ok(nTx === 2 && nSub >= 1 && await page.locator(".mbar:not([hidden])").count() === 1, `рамка мышью выделила: титров ${nTx}, субтитров ${nSub}, всего ${nSel}; видна плашка «Выделено»`);
await page.screenshot({ path: "tests/shots/mouse-marquee.png" });
const st0 = await ed(() => window.__ed.titles().map((x) => x.start));
{ const b = await page.locator(tSel).first().boundingBox(); await page.mouse.move(b.x + b.width / 2, b.y + 8); await page.mouse.down(); await page.mouse.move(b.x + b.width / 2 + 30, b.y + 8, { steps: 6 }); await page.mouse.up(); await page.waitForTimeout(200); }
const st1 = await ed(() => window.__ed.titles().map((x) => x.start));
const dd = st1.map((v, i) => v - st0[i]);
ok(dd.every((d) => Math.abs(d - dd[0]) < 1e-3 && d > 0.1) && await page.locator(".msel").count() === nSel, `выделенное тянется вместе (+${dd[0].toFixed(2)} с у обоих), выделение остаётся`);
const nLines = await ed(() => window.__ed.lines.length);
await page.keyboard.press("Delete"); await page.waitForTimeout(300);
ok(await ed(() => window.__ed.titles().length) === 0 && await ed(() => window.__ed.lines.length) === nLines - nSub && !(await page.locator(".msel").count()), "Delete удаляет всё выделенное");
await page.click('[aria-label="Отменить"]').catch(() => {}); await page.waitForTimeout(300);
ok(await ed(() => window.__ed.titles().length) === 2, "«Отменить» возвращает всё разом");
// Shift + щелчок — добавить к выделению
await page.locator(tq(0)).click({ modifiers: ["Shift"] }); await page.locator(tq(1)).click({ modifiers: ["Shift"] }); await page.waitForTimeout(200);
ok(await page.locator(tSel).count() === 2, "Shift + щелчок выделяет несколько");
await page.keyboard.press("Escape"); await page.waitForTimeout(150);
ok(!(await page.locator(".msel").count()), "Esc снимает выделение");
// Ctrl + щелчок (на iPad приходит правой кнопкой) — выбрать; ещё раз — снять
await page.locator(tq(0)).click({ modifiers: ["Control"] }); await page.locator(tq(1)).click({ modifiers: ["Control"], button: "right" }); await page.waitForTimeout(200);
const c2 = await page.locator(tSel).count();
await page.locator(tq(1)).click({ modifiers: ["Control"] }); await page.waitForTimeout(200);
ok(c2 === 2 && await page.locator(tSel).count() === 0, "Ctrl + щелчок выбирает (и правой кнопкой, как на iPad), повторный Ctrl + щелчок снимает");
await page.keyboard.press("Escape"); await page.locator("nav.ctxbar:not([hidden]) [data-tool=back]").click().catch(() => {}); await page.waitForTimeout(200);
// проект из чата с ненайденным шрифтом и картинкой: при открытии — список, а не молча запасной
await ed(() => { const P = window.__ed.P; P.subs.style.font = "Нет Такого Шрифта"; P.images = { ...(P.images || {}), zz: { name: "нет-картинки.png", w: 10, h: 10, path: "Для монтажа ПАК/нет-картинки.png" } }; P.overlays.push({ id: "ovz", kind: "image", image: "zz", start: 0, end: 1, x: 0.5, y: 0.5, scale: 0.3 }); P.updated = Date.now(); });
page.on("console", (m) => /проверка/.test(m.text()) && console.log("   консоль:", m.text()));
await page.evaluate(() => window.__ed.checkProject && window.__ed.checkProject());
await page.waitForSelector("[data-miss]", { timeout: 15000 }).catch(() => {});
const missF = await page.locator('[data-miss=font]').innerText().catch(() => ""), missI = await page.locator('[data-miss=image]').innerText().catch(() => "");
ok(/Нет Такого Шрифта/.test(missF) && /нет-картинки/.test(missI), "при открытии — список ненайденного: шрифт и картинка");
await page.waitForTimeout(700); await page.screenshot({ path: "tests/shots/mouse-missing.png" });
// фигуры: стрелка с прорисовкой — наложение, видна на видео, уходит сборщику
await page.keyboard.press("Escape").catch(() => {});
await page.click(".sheet [aria-label=Закрыть]").catch(() => {});
await page.click("nav.tools:not([hidden]) [data-tool=scene]").catch(() => {}); await page.click(".panel [data-sc-overlay]").catch(() => {});   // «Наложение» — внутри «Графики»
await page.waitForSelector("[data-shape=arrow]", { timeout: 5000 }).catch(() => {});
await page.click("[data-shape=arrow]").catch(() => {});
await page.waitForTimeout(1200);
const sh = await ed(() => { const o = window.__ed.P.scene?.elements.find((x) => x.kind === "shape" && x.style.head); const j = window.__ed.job().scene?.elements || []; return { o: !!o, job: j.some((x) => x.kind === "shape" && x.style.shape === "line" && x.style.head), bar: !!document.querySelector(".sc.sel") }; });
ok(sh.o && sh.job && sh.bar, "стрелка добавляется графикой (линия с наконечником) и уходит сборщику " + JSON.stringify(sh));
await page.screenshot({ path: "tests/shots/mouse-shape.png" });
// «За человеком»: галочка → задание сборщику → маска; в превью наложение уходит за человека
{
  const before = await ed(() => { const c = document.querySelector("canvas.over"); return c.toDataURL().length; });
  await page.locator("nav.ctxbar:not([hidden]) [data-tool=sc-edit]").click().catch(() => {}); await page.waitForTimeout(200);
  await page.click("[data-sc-behind]");
  await page.waitForTimeout(1500);
  const st = await ed(() => { const el = window.__ed.P.scene.elements.find((x) => x.kind === "shape" && x.style.head); return { b: !!el.style.behind, j: (window.__ed.job().scene?.elements || []).some((x) => x.style?.behind), pm: !!document.querySelector(".tl-busy, .busy") || true }; });
  ok(st.b && st.j, "«За человеком» у графики: галочка, уходит сборщику " + JSON.stringify(st));
  await page.waitForTimeout(400);
  await page.screenshot({ path: "tests/shots/mouse-behind.png" });
}
// движение всего ролика: ключи по времени ролика (через склейки)
await ed(() => window.__ed.seek(1)); await page.locator(".clip").first().click(); await page.waitForTimeout(200);
await page.click("nav.clipbar:not([hidden]) [data-tool=frame]").catch(() => {});
await page.waitForSelector("[data-cam=add]", { timeout: 5000 }).catch(() => {});
await page.click("[data-cam=add]").catch(() => {});
await ed(() => window.__ed.seek(5)); await page.waitForTimeout(200);
await page.locator('.panel input[aria-label="Наезд ролика"]').fill("1.6").catch(() => {});
const cam = await ed(() => ({ n: (window.__ed.P.cam || []).length, j: (window.__ed.job().cam || []).length, s: window.__ed.P.cam?.[1]?.scale }));
ok(cam.n === 2 && cam.j === 2 && Math.abs(cam.s - 1.6) < 0.01, "движение всего ролика: два ключа по времени ролика, уходят сборщику");
// разгон/торможение у ключа: линия на ◆ — в панели ползунки, значение уходит сборщику
await ed(() => window.__ed.seek(1)); await page.waitForTimeout(300);
await page.locator('[data-ease=out] input').fill("0.8").catch(() => {});
await ed(() => window.__ed.seek(5)); await page.waitForTimeout(300);
await page.locator('[data-ease=in] input').fill("0.5").catch(() => {});
const ease = await ed(() => ({ o: window.__ed.P.cam?.[0]?.eout, i: window.__ed.P.cam?.[1]?.ein, j: window.__ed.job().cam?.[0] }));
ok(ease.o === 0.8 && ease.i === 0.5 && ease.j && ease.j.length === 8 && ease.j[7] === 0.8, "ключ: «Разгон от ключа» и «Торможение к ключу» в панели, уходят сборщику " + JSON.stringify(ease));
await page.screenshot({ path: "tests/shots/mouse-ease.png" });
// ключи на строке субтитров: ◆ ставится, перетаскивание в другом месте — второй ключ, строка едет, уходит сборщику
await page.keyboard.press("Escape").catch(() => {});
await page.locator("nav.ctxbar:not([hidden]) [data-tool=back], nav.clipbar:not([hidden]) [data-tool=back]").first().click().catch(() => {});
{
  const L = await ed(() => { const ls = window.__ed.lines, l = ls.reduce((a, b) => (b.end - b.start > a.end - a.start ? b : a), ls[0]); return l && { s: l.start, e: l.end, i: window.__ed.lines.indexOf(l) }; });
  await ed((L) => window.__ed.seek(L.s + 0.1), L);
  await page.locator(`.sub[data-i="${L.i}"]`).dispatchEvent("click"); await page.waitForTimeout(250);
  await page.click('.transport [data-tool="key-add"], [data-tool="key-add"]').catch(() => {});
  await ed((L) => window.__ed.seek(L.e - 0.15), L); await page.waitForTimeout(300);
  const vb = await page.locator(".view canvas").first().boundingBox();
  const y0 = await ed(() => { const st = window.__ed.P.subs.style; return st.y ?? 0.72; });
  await page.mouse.move(vb.x + vb.width * 0.5, vb.y + vb.height * y0); await page.mouse.down();
  await page.mouse.move(vb.x + vb.width * 0.5, vb.y + vb.height * (y0 - 0.3), { steps: 6 }); await page.mouse.up(); await page.waitForTimeout(200);
  const sk = await ed((L) => { const l = window.__ed.lines[L.i], w = window.__ed.P.words[l.key][l.i0], jl = (window.__ed.job().subs?.lines || []).find((x) => x.keys); return { n: w.ls?.keys?.length, y: w.ls?.keys?.map((k) => +(k.y ?? -1).toFixed(2)), job: !!jl, kf: document.querySelectorAll(".sub .kf").length }; }, L);
  ok(sk.n === 2 && sk.y[1] < sk.y[0] - 0.1 && sk.job && sk.kf === 2, "строка субтитров по ключам: два ◆, едет вверх, уходит сборщику " + JSON.stringify(sk));
  await page.screenshot({ path: "tests/shots/mouse-subkeys.png" });
}
// ключ ставится на выбранный на дорожке объект (маска, эффект, облако, наложение, текст, звук), а не на клип
{
  await page.keyboard.press("Escape").catch(() => {});
  await ed(() => { const E = window.__ed, P = E.P, id = () => Math.random().toString(36).slice(2);
    P.scene ||= { v: 1, elements: [], anims: [] }; P.scene.elements.unshift({ id: "km1", kind: "vmask", life: { from: { t: 0.5 }, to: { t: 4 } }, box: { x: 0.5, y: 0.5, w: 0.5, h: 0.4 }, style: { shape: "ellipse", under: true } });
    P.effects.push({ id: "kf" + id(), kind: "shake", start: 0.5, end: 4, amount: 1 });
    P.clouds.push({ id: "kc" + id(), start: 0.5, end: 4, x: 0.5, y: 0.7, w: 0.8, h: 0.2, a: 0.6 });
    E.layout(); });
  const kinds = [["fx", "effects"], ["cl", "clouds"], ["ov", "overlays"], ["tx", "texts"], ["sn", "sounds"]];
  const res = {};
  for (const [cls, list] of kinds) {
    const o = await ed((list) => { const x = window.__ed.P[list].find((y) => y.end - y.start > 0.6 && !(y.keys || []).length); return x && { id: x.id, s: x.start, e: x.end }; }, list);
    if (!o) { res[cls] = "нет"; continue; }
    await page.keyboard.press("Escape").catch(() => {});
    await ed((o) => window.__ed.seek((o.s + o.e) / 2), o); await page.waitForTimeout(150);
    const clip0 = await ed(() => window.__ed.P.clips.map((c) => (c.keys || []).length).join(","));
    await page.locator(`.${cls}[data-id="${o.id}"]`).first().dispatchEvent("click"); await page.waitForTimeout(250);
    await page.locator('[data-tool="key-add"]').first().click({ force: true }); await page.waitForTimeout(250);
    const r = await ed(([list, id]) => ({ n: (window.__ed.P[list].find((y) => y.id === id)?.keys || []).length, clip: window.__ed.P.clips.map((c) => (c.keys || []).length).join(",") }), [list, o.id]);
    res[cls] = r.n === 1 && r.clip === clip0 ? "ok" : JSON.stringify({ ...r, clip0 });
  }
  {   // маска видео (графика): ◆+ — ключи её свойств, клип не тронут
    await page.keyboard.press("Escape").catch(() => {});
    await ed(() => window.__ed.seek(2)); await page.waitForTimeout(150);
    const clip0 = await ed(() => window.__ed.P.clips.map((c) => (c.keys || []).length).join(","));
    await page.locator('.sc[data-id="km1"]').first().dispatchEvent("click"); await page.waitForTimeout(250);
    await page.locator('[data-tool="key-add"]').first().click({ force: true }); await page.waitForTimeout(250);
    const r = await ed(() => ({ n: window.__ed.vmasks().find((m) => m.id === "km1")?.keys.length, clip: window.__ed.P.clips.map((c) => (c.keys || []).length).join(",") }));
    res.mk = r.n >= 4 && r.clip === clip0 ? "ok" : JSON.stringify({ ...r, clip0 });
  }
  ok(Object.values(res).every((v) => v === "ok" || v === "нет") && res.mk === "ok" && res.fx === "ok", "◆+ ставит ключ на выбранный объект дорожки, клип не трогает " + JSON.stringify(res));
  // эффект по ключам: сила меняется во времени и уходит сборщику
  const fe = await ed(() => { const f = window.__ed.P.effects.find((x) => x.keys?.length); return f && { id: f.id, s: f.start, e: f.end }; });
  if (fe) {
    await ed((f) => window.__ed.seek(f.e - 0.2), fe); await page.waitForTimeout(150);
    await page.locator(`.fx[data-id="${fe.id}"]`).first().dispatchEvent("click"); await page.waitForTimeout(300);
    if (!(await page.locator('.panel input[aria-label="Сила"]').count())) await page.locator("nav.ctxbar:not([hidden]) [data-tool]").nth(1).click().catch(() => {});
    await page.waitForTimeout(200);
    await page.locator('.panel input[aria-label="Сила"]').fill("0.2").catch(() => {});
    const fk = await ed((id) => { const f = window.__ed.P.effects.find((x) => x.id === id), j = (window.__ed.job().effects || []).find((x) => x.keys); return { n: f.keys.length, a: f.keys.map((k) => k.amount), j: !!j }; }, fe.id);
    ok(fk.n === 2 && Math.abs(fk.a[1] - 0.2) < 0.01 && fk.j, "эффект по ключам: сила в двух местах разная, уходит сборщику " + JSON.stringify(fk));
    await page.screenshot({ path: "tests/shots/mouse-fxkeys.png" });
  }
}
// дорожка начинается у левого края: в начале ролика первый клип прижат влево, линия на нём; дальше — линия посередине
{
  await ed(() => window.__ed.seek(0)); await page.waitForTimeout(200);
  const a = await page.evaluate(() => { const sc = document.querySelector(".tl-scroll").getBoundingClientRect(), c = document.querySelector(".clip").getBoundingClientRect(), hd = document.querySelector(".tl-head").getBoundingClientRect(); return { gap: Math.round(c.left - sc.left), head: Math.round(hd.left - c.left) }; });
  await ed(() => window.__ed.seek(window.__ed.total() - 0.3)); await page.waitForTimeout(200);
  const b = await page.evaluate(() => { const sc = document.querySelector(".tl-scroll").getBoundingClientRect(), hd = document.querySelector(".tl-head").getBoundingClientRect(); return { mid: Math.round(hd.left - sc.left - sc.width / 2) }; });
  ok(a.gap >= 0 && a.gap < 30 && Math.abs(a.head) < 4, "дорожка от левого края: в начале клип у края, линия на нём " + JSON.stringify({ a, b }));
  await page.screenshot({ path: "tests/shots/mouse-tlstart.png" });
}
// слои наложений: перетащить вверх на дорожке — слой выше; «Выше» с верхнего — поверх текста (уходит сборщику)
{
  await page.keyboard.press("Escape").catch(() => {});
  await ed(() => { const P = window.__ed.P; P.overlays.push({ id: "la1", kind: "shape", shape: "line", start: 0.2, end: 3, x: 0.5, y: 0.5, scale: 0.5, layer: 0, color: "#ff0000", width: 0.02 }, { id: "la2", kind: "shape", shape: "line", start: 0.2, end: 3, x: 0.5, y: 0.6, scale: 0.5, layer: 1, color: "#00ff00", width: 0.02 }); window.__ed.layout(); });
  await page.waitForTimeout(200);
  const b = await pps('.ov[data-id="la1"]');
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2); await page.mouse.down();
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2 - 20, { steps: 3 }); await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2 - 34, { steps: 3 }); await page.mouse.up(); await page.waitForTimeout(250);
  const L = await ed(() => { const P = window.__ed.P; return { a: P.overlays.find((o) => o.id === "la1").layer, b: P.overlays.find((o) => o.id === "la2").layer }; });
  await page.locator('.ov[data-id="la1"]').dispatchEvent("click"); await page.waitForTimeout(200);
  for (let i = 0; i < 3; i++) { await page.locator("nav.ctxbar:not([hidden]) [data-tool=o-up]").click().catch(() => {}); await page.waitForTimeout(120); }
  const T = await ed(() => ({ top: !!window.__ed.P.overlays.find((o) => o.id === "la1").top, job: (window.__ed.job().overlays || []).some((o) => o.top) }));
  ok(L.a > L.b - 1 && L.a >= 1 && T.top && T.job, "слои: наложение перетащено на слой выше, «Выше» — поверх текста, уходит сборщику " + JSON.stringify({ L, T }));
  await page.screenshot({ path: "tests/shots/mouse-layers.png" });
  await ed(() => { const P = window.__ed.P; P.overlays = P.overlays.filter((o) => !o.id.startsWith("la")); window.__ed.layout(); });
}
// прилипание, метки, клавиши
{
  await page.keyboard.press("Escape").catch(() => {});
  await page.locator("nav.ctxbar:not([hidden]) [data-tool=back]").first().click().catch(() => {});
  await ed(() => { window.__ed.pause(); window.__ed.seek(1.5); });
  await page.click("[data-tool=marker]"); await page.waitForTimeout(150);
  await ed(() => window.__ed.seek(0)); await page.keyboard.press("ArrowRight"); await page.keyboard.press("Shift+ArrowRight");
  const tk = await ed(() => window.__ed.t);
  await page.keyboard.press("]"); const tm = await ed(() => window.__ed.t);
  // эффект тянем к метке: край прилипает
  await ed(() => { const P = window.__ed.P; P.effects.push({ id: "snp", kind: "flash", start: 3, end: 3.537, amount: 1 }); window.__ed.layout(); });
  await page.waitForTimeout(150);
  const b = await pps('.fx[data-id="snp"]'), pp = await ed(() => window.__ed.pps);
  const dx = (1.5 - 3) * pp - 3;   // чуть левее метки — должен прилипнуть к ней
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2); await page.mouse.down(); await page.mouse.move(b.x + b.width / 2 + dx / 2, b.y + b.height / 2, { steps: 4 }); await page.mouse.move(b.x + b.width / 2 + dx, b.y + b.height / 2, { steps: 4 }); await page.mouse.up();
  await page.waitForTimeout(200);
  const st = await ed(() => window.__ed.P.effects.find((f) => f.id === "snp").start);
  ok(Math.abs(tk - (1 + 1 / 30)) < 0.02 && Math.abs(tm - 1.5) < 0.02 && Math.abs(st - 1.5) < 0.005 && await page.locator(".mkr").count() === 1, "метка ⚑, ←/→ и ] по меткам, край эффекта прилипает к метке " + JSON.stringify({ tk, tm, st }));
  await page.screenshot({ path: "tests/shots/mouse-snap.png" });
  await ed(() => { const P = window.__ed.P; P.effects = P.effects.filter((f) => f.id !== "snp"); P.markers = []; window.__ed.layout(); });
}
// объекты едут за клипами: удалили первый клип — титр после него сдвинулся на его длину
{
  if (await ed(() => window.__ed.P.clips.length) < 2) { await page.keyboard.press("Escape").catch(() => {}); await ed(() => { window.__ed.pause(); window.__ed.seek(2); }); await page.locator(".clip").first().click(); await page.keyboard.press("Control+b"); await page.waitForTimeout(200); }
  const r0 = await ed(() => { const E = window.__ed, P = E.P; if (P.clips.length < 2) return null; const l0 = E.startOf(1); P.scene.elements.push({ id: "rp1", kind: "title", top: true, box: { x: 0.5, y: 0.3 }, style: { text: "R" }, life: { from: { t: l0 + 0.2 }, to: { t: l0 + 0.8 } } }); E.layout(); return { l0 }; });
  if (r0) {
    await page.keyboard.press("Escape").catch(() => {});
    await page.locator(".clip").first().click(); await page.waitForTimeout(150);
    await page.click('[data-tool="delete"]'); await page.waitForTimeout(250);
    const st = await ed(() => window.__ed.titles().find((x) => x.id === "rp1")?.start);
    ok(Math.abs(st - 0.2) < 0.02, "удалили клип — титр после него сдвинулся следом " + JSON.stringify({ st, l0: r0.l0 }));
    await page.click('[aria-label="Отменить"]'); await page.waitForTimeout(200);
  } else console.log("   (один клип — проверка сдвига пропущена)");
}
// «Заменить» у клипа открывает выбор видео
{
  await page.keyboard.press("Escape").catch(() => {});
  await page.locator(".clip").first().click(); await page.waitForTimeout(150);
  await page.click("nav.clipbar:not([hidden]) [data-tool=replace]").catch(() => {});
  await page.waitForSelector(".lib", { timeout: 4000 }).catch(() => {});
  ok(await page.locator(".lib").count() > 0, "«Заменить» у клипа открывает выбор видео");
  await page.click('.sheet [aria-label="Закрыть"]').catch(() => {}); await page.keyboard.press("Escape").catch(() => {}); await page.waitForTimeout(200);
}
// голос за кадром: запись с микрофона (подставного) встаёт звуком на дорожку
{
  await page.keyboard.press("Escape").catch(() => {});
  await page.locator("nav.ctxbar:not([hidden]) [data-tool=back], nav.clipbar:not([hidden]) [data-tool=back]").first().click().catch(() => {});
  await ed(() => { window.__ed.pause(); window.__ed.seek(1); });
  await page.click("nav.tools:not([hidden]) [data-tool=sound]");
  const n0 = await ed(() => window.__ed.P.sounds.length);
  await page.click("[data-voice-rec]"); await page.waitForTimeout(1800);
  await page.click("[data-voice-rec]");
  await page.waitForFunction((n0) => window.__ed.P.sounds.length > n0, n0, { timeout: 10000 }).catch(() => {});
  const v = await ed(() => { const x = window.__ed.P.sounds.at(-1); return x && { voice: !!x.voice, start: x.start, dur: window.__ed.P.audios[x.audio]?.dur, vol: window.__ed.P.volume }; });
  ok(v && v.voice && Math.abs(v.start - 1) < 0.05 && v.dur > 0.8 && v.vol > 0, "голос за кадром: запись встала звуком с места линии " + JSON.stringify(v));
  await page.screenshot({ path: "tests/shots/mouse-voice.png" });
}
// маска как в CapCut: форма «Сердце», рамка на видео; ручки ширины, поворота, растушёвки
{
  await page.keyboard.press("Escape").catch(() => {});
  await page.locator("nav.ctxbar:not([hidden]) [data-tool=back], nav.clipbar:not([hidden]) [data-tool=back]").first().click().catch(() => {});
  await ed(() => { window.__ed.pause(); window.__ed.seek(1); });
  await page.click("nav.tools:not([hidden]) [data-tool=mask]");
  await page.click('[data-mask-add="heart"]'); await page.waitForTimeout(300);
  const vis = await page.locator(".mgz:not([hidden])").count();
  const VM = () => ed(() => window.__ed.vmasks().at(0)), JM = () => ed(() => { const E = window.__ed, id = E.vmasks()[0].id; return E.job().scene.elements.find((e) => e.id === id); });
  const m0 = await VM();
  const drag = async (sel, dx, dy) => { const b = await page.locator(sel).boundingBox(); const x = b.x + b.width / 2, y = b.y + b.height / 2; await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x + dx / 2, y + dy / 2, { steps: 3 }); await page.mouse.move(x + dx, y + dy, { steps: 3 }); await page.mouse.up(); await page.waitForTimeout(150); };
  await drag(".mh-w", 40, 0); await drag(".mh-fea", 0, 30); await drag(".mh-rot", 60, 40);
  const m1 = { ...(await VM()), job: (await JM())?.style.shape === "heart" };
  ok(vis === 1 && m0.shape === "heart" && m1.w > m0.w + 0.05 && m1.feather > m0.feather + 0.02 && Math.abs(m1.rot) > 10 && m1.job, "маска как в CapCut: сердце, рамка на видео, ручки ширины/поворота/растушёвки, уходит сборщику " + JSON.stringify({ vis, w: [m0.w, m1.w], f: [m0.feather, m1.feather], rot: m1.rot }));
  const z0 = await VM();
  await drag(".mh-sz", 40, 40);
  const z1 = await VM();
  const sl = await page.locator('.panel input[aria-label="Размер (целиком)"]').count();
  ok(z1.w > z0.w * 1.05 && Math.abs(z1.h / z1.w - z0.h / z0.w) < 0.01 && sl === 1, "маска: размер целиком — угловая ручка (пропорции те же) и ползунок «Размер» " + JSON.stringify({ z0, z1, sl }));
  await page.screenshot({ path: "tests/shots/mouse-maskgizmo.png" });
  await page.click("[data-mask-grad]"); await page.waitForTimeout(150);
  const fl = await (async () => { const m = await VM(), j = await JM(); return { f: m.fill, f2: m.fill2, j: j && j.style.fill2 }; })();
  ok(fl.f === "#c47868" && fl.f2 === "#28161c" && fl.j === "#28161c", "цвет за маской: градиент сверху вниз, уходит сборщику " + JSON.stringify(fl));
  // маска клипа (CapCut Pro): привязана к клипу под линией; клип меньше и сдвинут — маска в его кадре; уходит сборщику кадром клипа
  const mc = await ed(() => { const E = window.__ed, P = E.P, m = E.vmasks()[0], c = P.clips.find((x) => x.id === m.style.follow); if (!c) return { clip: false };
    c.frame = { scale: 0.5, x: 0.2, y: 0, rot: 0 }; E.layout();
    const j = E.job().scene.elements.find((x) => x.id === m.id); const k = j && (j.xf ? [0, j.xf.x, j.xf.y, j.xf.s] : j.xfk && j.xfk[0]); return { clip: true, xf: k && { x: k[1], s: k[3] } }; });
  await page.waitForTimeout(200);
  await ed(() => window.__ed.seek(window.__ed.t));   // кадр перерисован — рамка встала
  const gz = await page.evaluate(() => { const b = document.querySelector(".mgz").getBoundingClientRect(), c = document.querySelector(".view canvas").getBoundingClientRect(); return { w: b.width / c.width, cx: (b.left + b.width / 2 - c.left) / c.width }; });
  ok(mc.clip && mc.xf && Math.abs(mc.xf.s - 0.5) < 0.05 && Math.abs(mc.xf.x - 0.2) < 0.05 && Math.abs(gz.w - 0.5) < 0.02 && Math.abs(gz.cx - 0.7) < 0.03, "маска клипа: привязана к клипу, следует за его кадром (рамка и сборщик) " + JSON.stringify({ mc, gz }));
  await page.screenshot({ path: "tests/shots/mouse-maskclip.png" });
  await ed(() => { const c = window.__ed.P.clips.find((x) => x.id === window.__ed.vmasks()[0].style.follow); if (c) delete c.frame; window.__ed.layout(); });
}
// «Дорожки»: скрыть наложения и выключить звуки — нет и в задании сборщику; вернуть обратно
{
  await page.keyboard.press("Escape").catch(() => {});
  await page.click("[data-tool=tracks]"); await page.waitForSelector('[data-trk="ov:hide"]');
  await ed(() => { const P = window.__ed.P; P.scene ||= { v: 1, elements: [], anims: [] }; P.scene.elements.push({ id: "trk1", kind: "shape", life: { from: { t: 0 }, to: { t: 2 } }, box: { x: 0.5, y: 0.5, w: 0.2, h: 0.1 } }); });
  const before = await ed(() => ({ ov: (window.__ed.job().scene?.elements || []).length }));
  await page.click('[data-trk="sc:hide"]'); await page.click('[data-trk="sn:mute"]'); await page.waitForTimeout(150);
  const after = await ed(() => { const j = window.__ed.job(); return { ov: (j.scene?.elements || []).length, sn: (j.sounds || []).length }; });
  await page.keyboard.press("Escape"); await page.waitForTimeout(150);
  const closed = await page.locator(".backdrop").count();
  ok(before.ov > 0 && after.ov === 0 && after.sn === 0 && closed === 0, "«Дорожки»: скрытые наложения и звук без звука не уходят сборщику; Esc закрывает окно " + JSON.stringify({ before, after, closed }));
  await ed(() => { delete window.__ed.P.tracks; window.__ed.layout(); });
}
// «Помощник»: ключ только на устройстве; просьба → действия в проекте одним шагом отмены, инструкция, кнопка «Открыть»
{
  let sent = null;
  await page.route("https://api.anthropic.com/**", async (route) => {
    sent = { body: JSON.parse(route.request().postData() || "{}"), key: route.request().headers()["authorization"], hs: Object.keys(route.request().headers()).join(",") };
    const N = { start: null, end: null, value: null, name: null, text: null, index: null };
    const out = { say: "Добавил сильную тряску и тёплый цвет. Ключи ставятся кнопкой ◆+ у ▶.", actions: [{ ...N, op: "effect", name: "shake.hi", start: 1, end: 2.5 }, { ...N, op: "look", name: "warm", value: 1 }, { ...N, op: "text", text: "Привет", start: 0.5, end: 2 }, { ...N, op: "open", name: "fx" }] };
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ id: "msg_test", type: "message", role: "assistant", model: "claude-opus-5-5", content: [{ type: "text", text: JSON.stringify(out) }], stop_reason: "end_turn", stop_sequence: null, usage: { input_tokens: 10, output_tokens: 10 } }) });
  });
  await page.keyboard.press("Escape").catch(() => {});
  await page.locator("nav.ctxbar:not([hidden]) [data-tool=back], nav.clipbar:not([hidden]) [data-tool=back]").first().click().catch(() => {});
  await page.click("nav.tools:not([hidden]) [data-tool=pilot]");
  await page.click("[data-ai=claude]"); await page.waitForTimeout(100);
  await page.fill(".pilot-key", "sk-ant-test-key"); await page.click("[data-pilot-key=save]");
  const n0 = await ed(() => ({ fx: window.__ed.P.effects.length, tx: window.__ed.titles().length, look: window.__ed.P.look?.id || null }));
  await page.fill(".pilot-in", "Добавь сильную тряску на первой секунде, сделай тёплым и напиши Привет");
  await page.click("[data-pilot-send]");
  await page.waitForSelector(".pmsg.assistant", { timeout: 20000 }).catch(() => {});
  const r = await ed(() => { const P = window.__ed.P, f = P.effects.at(-1); return { fx: P.effects.length, tx: window.__ed.titles().length, v: f?.v, a: f?.amount, look: P.look?.id, inProj: JSON.stringify(P).includes("sk-ant"), open: !!document.querySelector(".pmsg.assistant .chip"), txt: document.querySelector(".pmsg.assistant")?.innerText || "" }; });
  ok(sent && sent.key === "Bearer sk-ant-test-key" && sent.body.model === "claude-opus-5-5" && sent.body.output_config?.format?.type === "json_schema" && /Проект сейчас/.test(JSON.stringify(sent.body.messages)) && r.fx === n0.fx + 1 && r.v === "shake.hi" && r.a === 1.4 && r.look === "warm" && r.tx === n0.tx + 1 && !r.inProj && r.open && /◆/.test(r.txt),
    "помощник: просьба → эффект, цвет, титр в проекте; подсказка и «Открыть»; ключ не в проекте " + JSON.stringify({ ...r, n0, txt: r.txt.slice(0, 80), key: sent?.key, hs: sent?.hs, model: sent?.body?.model, oc: sent?.body?.output_config?.format?.type, pr: /Проект сейчас/.test(JSON.stringify(sent?.body?.messages)) }));
  await page.screenshot({ path: "tests/shots/mouse-pilot.png" });
  await page.click("[data-pilot-undo]"); await page.waitForTimeout(300);
  const u = await ed(() => ({ fx: window.__ed.P.effects.length, tx: window.__ed.titles().length, look: window.__ed.P.look?.id || null }));
  ok(u.fx === n0.fx && u.tx === n0.tx && u.look === n0.look, "помощник: «Отменить» убирает всё сделанное одним шагом " + JSON.stringify({ u, n0 }));
  await page.unroute("https://api.anthropic.com/**");
  // бесплатный Groq: тот же ответ в формате OpenAI, ключ свой
  let gsent = null;
  await page.route("https://api.groq.com/**", async (route) => {
    gsent = { body: JSON.parse(route.request().postData() || "{}"), key: route.request().headers()["authorization"] };
    const N = { start: null, end: null, value: null, name: null, text: null, index: null };
    await route.fulfill({ status: 200, contentType: "application/json", headers: { "Access-Control-Allow-Origin": "*" }, body: JSON.stringify({ choices: [{ message: { content: JSON.stringify({ say: "Сделал вспышку.", actions: [{ ...N, op: "effect", name: "flash", start: 0.5, end: 1 }] }) } }] }) });
  });
  await page.click("[data-ai=groq]"); await page.waitForTimeout(100);
  await page.fill(".pilot-key", "gsk_test"); await page.click("[data-pilot-key=save]");
  const f0 = await ed(() => window.__ed.P.effects.length);
  await page.fill(".pilot-in", "вспышку в начале"); await page.click("[data-pilot-send]");
  await page.waitForFunction((f0) => window.__ed.P.effects.length > f0, f0, { timeout: 15000 }).catch(() => {});
  const gr = await ed(() => ({ fx: window.__ed.P.effects.at(-1)?.kind, ks: JSON.stringify(window.__ed.P).includes("gsk_") }));
  ok(gsent && gsent.key === "Bearer gsk_test" && gsent.body.model === "openai/gpt-oss-120b" && gsent.body.response_format?.type === "json_schema" && gr.fx === "flash" && !gr.ks, "помощник бесплатно через Groq: вспышка поставлена, ключ не в проекте " + JSON.stringify(gr));
  await page.screenshot({ path: "tests/shots/mouse-pilot-groq.png" });
  await page.unroute("https://api.groq.com/**");
}
await page.click(".panel-head >> text=Готово").catch(() => {});
// звук видео-наложения: новое видео поверх — со звуком 100 %, ползунок в панели, уходит сборщику
{ await page.click(".panel-head >> text=Готово").catch(() => {});
  await ed(() => { const P = window.__ed.P, m = P.clips[0].media; window.__ed.addOverlayVideo({ key: m, name: "поверх", dur: 2, w: 1080, h: 1920 }); });
  await page.waitForTimeout(300);
  const r = await ed(() => { const o = window.__ed.P.scene.elements.filter((e) => e.kind === "video").at(-1), j = window.__ed.job().scene?.videos?.at(-1); return { vol: o.style.volume, txt: document.body.textContent.includes("Звук этого видео"), jv: j?.volume }; });
  await page.screenshot({ path: "tests/shots/mouse-ovsound.png" });
  ok(r.vol === 1 && r.txt && r.jv === 1, "видео поверх (графика) со звуком: громкость в панели и в задании " + JSON.stringify(r)); }
// «Фон» клипа (Холст CapCut Pro): «Показать целиком» + «Размытие» — поля залиты размытой копией, уходит сборщику; «Ко всем»
{ await page.click(".panel-head >> text=Готово").catch(() => {}); await page.keyboard.press("Escape").catch(() => {});
  await ed(() => window.__ed.seek(0.3)); await page.locator(".clip").first().click(); await page.waitForTimeout(200);
  await page.locator("[data-tool=frame]:visible").first().click(); await page.waitForTimeout(300);
  await page.locator(".seg button", { hasText: "Показать целиком" }).click(); await page.waitForTimeout(150);
  await ed(() => { const c = window.__ed.P.clips[0]; c.frame = { ...(c.frame || {}), scale: 0.5, x: 0, y: 0 }; delete c.keys; window.__ed.seek(0.31); });
  const corner = () => page.evaluate(() => { const c = document.querySelector(".view canvas"), g = document.createElement("canvas"); g.width = c.width; g.height = c.height; const x = g.getContext("2d"); x.drawImage(c, 0, 0); const d = x.getImageData(4, 4, 1, 1).data; return d[0] + d[1] + d[2]; });
  await page.waitForTimeout(300); const px0 = await corner();
  await page.click("[data-bg-kind=blur]"); await page.waitForTimeout(300);
  const px = px0 < 10 ? await page.evaluate(() => { const c = document.querySelector(".view canvas"), g = document.createElement("canvas"); g.width = c.width; g.height = c.height; const x = g.getContext("2d"); x.drawImage(c, 0, 0); const d = x.getImageData(4, 4, 1, 1).data; return d[0] + d[1] + d[2]; }) : -1;
  await page.screenshot({ path: "tests/shots/mouse-bg.png" });
  await page.click("[data-bg-all]").catch(() => {}); await page.waitForTimeout(150);
  const r = await ed(() => { const P = window.__ed.P, j = window.__ed.job(); return { bg: P.clips[0].bg?.kind, all: P.clips.every((c) => c.bg?.kind === "blur"), jb: j.timeline[0].bg }; });
  ok(r.bg === "blur" && r.all && r.jb?.kind === "blur" && px > 30, "фон клипа «Размытие»: поля не чёрные, у всех клипов, уходит сборщику " + JSON.stringify({ ...r, px })); }
// окно «Клавиши»: «?» и кнопка ⌨ (только при мыши)
{ await page.click(".panel-head >> text=Готово").catch(() => {}); await page.mouse.click(5, 400).catch(() => {});
  await page.keyboard.press("Shift+Slash"); await page.waitForTimeout(300);
  const k = await ed(() => ({ rows: document.querySelectorAll(".keys-help tr").length, btn: getComputedStyle(document.querySelector(".keys-btn")).display }));
  await page.screenshot({ path: "tests/shots/mouse-keys.png" });
  await page.keyboard.press("Escape"); await page.waitForTimeout(200);
  ok(k.rows >= 15 && k.btn !== "none", "окно «Клавиши» по «?», кнопка ⌨ видна при мыши " + JSON.stringify(k)); }
// гистограмма в «Цвете»: рисуется по кадру, пересвет отмечается
{ await page.keyboard.press("Escape").catch(() => {}); await page.locator("[data-tool=color]:visible").first().click(); await page.waitForTimeout(400);
  const hs = await page.evaluate(() => { const c = document.querySelector("canvas.histo"); if (!c) return null; const d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data; let lit = 0; for (let i = 0; i < d.length; i += 4) if (d[i] + d[i + 1] + d[i + 2] > 120) lit++; return { lit, clip: c.dataset.clip }; });
  await page.screenshot({ path: "tests/shots/mouse-histo.png" });
  ok(hs && hs.lit > 300, "гистограмма в «Цвете» рисуется " + JSON.stringify(hs)); }
// курсор «⟷» на краю
const cur = await ed(() => getComputedStyle(document.querySelector(".clip .grip.r")).cursor);
ok(cur === "ew-resize", "на краю курсор «⟷»");
await page.screenshot({ path: "tests/shots/mouse-trim.png" });
ok(!errors.length, "без ошибок " + errors.join("; "));
await browser.close();
process.exit(failed ? 1 : 0);
