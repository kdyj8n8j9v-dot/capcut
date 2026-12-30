// Автопроверка приложения в Chromium: настройки → медиа → монтаж → кадр и цвет → экспорт. Запуск: bash tests/run.sh
import { createRequire } from "module";
const { chromium } = createRequire(import.meta.url)("playwright");
import fs from "fs";
const shots = process.env.SHOTS || "tests/shots";
fs.mkdirSync(shots, { recursive: true });
const fake = fs.readFileSync(new URL("./fake.js", import.meta.url), "utf8");
const URL0 = "http://127.0.0.1:8765/app/";
let failed = 0;
const ok = (c, name) => { console.log((c ? "  ✓ " : "  ✗ ") + name); if (!c) failed++; };
const browser = await chromium.launch({ args: ["--autoplay-policy=no-user-gesture-required"] });

async function run(label, viewport, scale) {
  console.log(label);
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: scale, hasTouch: true, locale: "ru-RU" });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  await page.addInitScript(fake);
  await page.goto(URL0);
  const shot = async (n) => (await page.waitForTimeout(350), page.screenshot({ path: `${shots}/${label}-${n}.png` }));
  const ed = (f, a) => page.evaluate(f, a);
  // нажать кнопку нижней строки; если её нет в видимой строке (выбран клип) — сперва «Назад»
  const tool = async (id) => {
    const vis = page.locator(`nav.tools:not([hidden]) [data-tool=${id}]`);
    const ctxBack = page.locator("nav.ctxbar:not([hidden]) [data-tool=back]");   // выбран текст, наложение, звук, эффект — «‹» к общей строке
    if (!(await vis.count()) && await ctxBack.count()) await ctxBack.click();
    if (!(await vis.count())) await page.click(await page.locator("nav.clipbar[hidden]").count() ? "nav.tools [data-tool=clip]" : "nav.clipbar [data-tool=back]");
    await page.click(`nav.tools:not([hidden]) [data-tool=${id}]`);
  };
  await page.waitForSelector(".home");
  ok(await page.locator(".setup").isVisible(), "главный экран зовёт подключить MEGA и GitHub");
  await shot("1-home");

  // настройки
  await page.click(".setup");
  await page.fill('input[type=email]', "me@example.com"); await page.fill('input[placeholder="Пароль MEGA"]', "не тот");
  await page.click("text=Войти");
  await page.waitForSelector(".error:visible");
  ok((await page.locator(".error:visible").first().textContent()).includes("Неверная"), "неверный пароль MEGA — понятная ошибка");
  await shot("2-settings");
  await page.fill('input[placeholder="Пароль MEGA"]', "верный"); await page.click("text=Войти");
  await page.waitForSelector("text=Вход выполнен");
  ok(!JSON.stringify(await page.evaluate(() => localStorage.getItem("studio.mega"))).includes("верный"), "пароль MEGA не сохраняется");
  await page.click("summary");
  await page.fill('input[placeholder^="Токен"]', "bad"); await page.click("text=Сохранить и проверить");
  await page.waitForSelector(".error:visible");
  ok(await page.evaluate(() => localStorage.getItem("studio.gh")) === null, "неверный токен не сохраняется");
  await page.fill('input[placeholder^="Токен"]', "github_pat_ok"); await page.click("text=Сохранить и проверить");
  await page.waitForSelector("text=Токен сохранён");
  await shot("3-settings-ok");
  await page.click('.sheet [aria-label="Закрыть"]');
  await page.waitForTimeout(300);
  ok(!(await page.locator(".setup").count()), "после подключения подсказка исчезла");

  // новый проект и медиа
  await page.click(".card.new");
  await page.waitForSelector(".empty");
  await shot("4-empty");
  await page.click(".empty .btn");
  await page.waitForSelector(".lib [data-from-mega]");
  await shot("5-library");
  await page.click(".lib [data-from-mega]");                     // выбор из MEGA «Исходники» — отдельное окно
  await page.waitForSelector(".lib .item >> text=Съёмка 1.mov");
  await shot("5a-mega");
  await page.click(".lib .item >> text=Съёмка 2.mov");            // нет копии → подготовка сборщиком
  await page.click(".lib .item >> text=Съёмка 1.mov");            // копия в MEGA → скачать
  await page.click(".lib [data-mega-take]");
  await page.waitForSelector(".lib .item >> text=Съёмка 2.mov");   // оба сразу в «Моих видео», с ходом работы
  await page.waitForSelector(".lib .badge.on");
  await page.click(".lib-foot .btn");
  await page.waitForSelector(".clip");
  await page.waitForFunction(() => window.__ed && Math.abs(window.__ed.total() - 8) < 0.2);
  ok(true, "видео из MEGA добавлено на дорожку (8 с)");
  await page.waitForFunction(() => document.querySelector(".clip canvas").getContext("2d").getImageData(30, 30, 1, 1).data[3] > 0, null, { timeout: 20000 });
  ok(true, "на дорожке есть миниатюры");
  const px = () => page.evaluate(() => { const c = document.querySelector(".view canvas"), g = c.getContext("webgl"), b = new Uint8Array(4); g.readPixels(c.width >> 1, c.height >> 1, 1, 1, g.RGBA, g.UNSIGNED_BYTE, b); return [...b]; });
  await page.waitForFunction(() => { const c = document.querySelector(".view canvas"), g = c.getContext("webgl"), b = new Uint8Array(4); g.readPixels(c.width >> 1, c.height >> 1, 1, 1, g.RGBA, g.UNSIGNED_BYTE, b); return b[0] + b[1] + b[2] > 30; });
  ok(true, "превью показывает кадр");

  // резка, удаление, отмена
  await ed(() => window.__ed.seek(3));
  await page.click('[data-tool=split]');
  ok(await page.locator(".clip").count() === 2, "разрезать: два клипа");
  await ed(() => window.__ed.seek(5.5)); await page.click('[data-tool=split]');
  ok(await page.locator(".clip").count() === 3, "ещё разрез: три клипа");
  await page.locator(".clip").nth(1).click();
  await page.click('[data-tool=delete]');
  ok(await page.locator(".clip").count() === 2 && Math.abs(await ed(() => window.__ed.total()) - 5.5) < 0.05, "удалить середину: 5,5 с");
  await page.click('[aria-label="Отменить"]');
  ok(await page.locator(".clip").count() === 3, "отменить: снова три клипа");
  await page.click('[aria-label="Вернуть"]');
  ok(await page.locator(".clip").count() === 2, "вернуть: два клипа");

  // обрезка края
  await page.evaluate(() => document.querySelector(".tl-scroll").scrollTo(0, 0));
  await page.locator(".clip").nth(0).click();
  const g = await page.locator(".clip.sel .grip.r").boundingBox();
  await page.mouse.move(g.x + g.width / 2, g.y + 20); await page.mouse.down(); await page.mouse.move(g.x + g.width / 2 - 60, g.y + 20, { steps: 5 }); await page.mouse.up();
  const first = await ed(() => window.__ed.P.clips[0].out - window.__ed.P.clips[0].in);
  ok(first < 2.95 && first > 0.2, `обрезка правого края: клип стал ${first.toFixed(2)} с`);

  // перестановка долгим нажатием
  const ids = await ed(() => window.__ed.P.clips.map((c) => c.id));
  const a = await page.locator(".clip").nth(0).boundingBox(), b = await page.locator(".clip").nth(1).boundingBox();
  await page.mouse.move(a.x + a.width / 2, a.y + 20); await page.mouse.down(); await page.waitForTimeout(500);
  await page.mouse.move(b.x + b.width - 5, a.y + 20, { steps: 8 }); await shot("6-reorder"); await page.mouse.up();
  const ids2 = await ed(() => window.__ed.P.clips.map((c) => c.id));
  ok(ids2[0] === ids[1] && ids2[1] === ids[0], "перестановка клипов долгим нажатием");

  // кадр и цвет
  await ed(() => window.__ed.seek(1));
  await page.waitForTimeout(300);
  const p0 = await px();
  await tool("color");
  if (await page.locator(".cscope").count()) { await page.click(".cscope >> text=Весь ролик"); await ed(() => window.__ed.seek(1)); await page.waitForTimeout(300); }   // из строки клипа «Цвет» открывается для клипа (и встаёт на него)
  await page.waitForSelector(".looks button img[src^='data:']", { timeout: 8000 });
  ok(await page.locator(".looks button").count() >= 12, "пресеты цвета с превью на своём кадре");
  await page.click(".looks button[data-look=cinema]"); await page.waitForTimeout(150);
  ok(await ed(() => window.__ed.P.look?.id === "cinema" && window.__ed.P.grade.contrast > 0), "пресет «Кино» применяется одним нажатием");
  await page.locator(".looks button[data-look=cinema] .star").click();
  ok(await page.evaluate(() => document.querySelector(".looks button")?.dataset.look) === "cinema", "избранный пресет встаёт первым");
  await shot("7-looks");
  await page.click(".panel-head >> text=Сбросить");
  await page.click(".panel .seg >> text=Свет");
  await page.locator('input[aria-label="Экспозиция"]').fill("0.8");
  await page.waitForTimeout(100);
  const p1 = await px();
  ok(p1[0] + p1[1] + p1[2] > p0[0] + p0[1] + p0[2] + 8, `цвет: экспозиция делает кадр светлее (${p0.slice(0, 3)} → ${p1.slice(0, 3)})`);
  await shot("7-color");
  // «Мои»: сохранить настройку цвета под своим именем и применить одним нажатием
  await page.click(".mine-add"); await page.fill(".sheet input.field", "Мой тёплый"); await page.click(".sheet >> text=Готово"); await page.waitForTimeout(300);
  const exp0 = await ed(() => window.__ed.P.grade.exposure);
  await page.click(".panel-head >> text=Сбросить"); await page.waitForTimeout(100);
  ok(!(await ed(() => window.__ed.P.grade.exposure)), "цвет сброшен");
  await page.click('.mine-c[data-my="Мой тёплый"]'); await page.waitForTimeout(150);
  ok(await ed(() => window.__ed.P.grade.exposure) === exp0 && await page.evaluate(() => JSON.parse(localStorage.getItem("studio.my")).color.length === 1), "«Мои»: сохранённый цвет применяется одним нажатием (есть во всех видео)");
  await shot("7m-mine");
  // свой цвет у клипа: «Этот клип» — правка только у него, у ролика цвет прежний
  const gAll = await ed(() => JSON.stringify(window.__ed.P.grade));
  await page.click(".cscope >> text=Этот клип");
  await page.click(".panel .seg.scroll >> text=Свет"); await page.locator('input[aria-label="Контраст"]').fill("-0.7"); await page.waitForTimeout(150);
  ok(await ed(() => window.__ed.P.clips.some((c) => c.grade && c.grade.contrast === -0.7)) && await ed(() => JSON.stringify(window.__ed.P.grade)) === gAll, "свой цвет у клипа: меняется только он, цвет ролика прежний");
  ok(await page.locator(".clip .clip-cc").count() === 1 && await ed(() => window.__ed.job().timeline.some((x) => x.grade && x.grade.contrast === -0.7)), "значок ◐ на клипе, сборщику уходит цвет клипа");
  await shot("7n-clipcolor");
  await page.click(".panel-head >> text=Сбросить");
  ok(await ed(() => !window.__ed.P.clips.some((c) => c.grade)), "«Сбросить» возвращает клипу цвет ролика");
  await page.click(".cscope >> text=Весь ролик");
  if (await page.locator("nav.clipbar:not([hidden])").count()) await page.click("nav.clipbar [data-tool=back]");
  await ed(() => window.__ed.seek(1));
  await page.click(".panel .seg >> text=Оттенки"); await page.waitForSelector(".bands");
  await page.click(".panel .seg >> text=Детали");
  await page.locator('input[aria-label="Чёткость"]').fill("0.6"); await page.locator('input[aria-label="Резкость"]').fill("0.5");
  await tool("clip"); await tool("frame");
  await page.locator('input[aria-label="Размер"]').fill("1.6"); await page.locator('input[aria-label="Поворот"]').fill("12");
  await page.waitForTimeout(100);
  ok((await ed(() => window.__ed.P.clips[0].frame?.scale)) === 1.6, "кадр: размер и поворот записаны в клип");
  await shot("8-frame");
  await page.click("text=Показать целиком"); await page.waitForTimeout(100);
  await shot("9-fit");
  // ключевые кадры: ключ в начале, в другом месте другой размер → второй ключ, между ними — плавно
  await ed(() => window.__ed.seek(0.3)); await page.waitForTimeout(150);
  await page.click('.keys [data-key="add"]');
  await ed(() => window.__ed.seek(2.1)); await page.waitForTimeout(150);
  await page.locator('input[aria-label="Размер"]').fill("2.4"); await page.waitForTimeout(100);
  const kk = await ed(() => { const c = window.__ed.P.clips[0]; return { n: c.keys?.length, mid: window.__ed.frameAt(c, 1.2).scale, a: c.keys?.[0]?.scale, b: c.keys?.[1]?.scale }; });
  ok(kk.n === 2 && kk.b === 2.4 && kk.mid > kk.a && kk.mid < kk.b, `ключевые кадры: 2 ключа, между ними размер плавно растёт (${kk.a} → ${kk.mid?.toFixed(2)} → ${kk.b})`);
  ok(await page.locator(".clip").first().locator(".kf").count() === 2 && await ed(() => window.__ed.job().timeline[0].keys?.length === 2), "ключи видны ◆ на клипе и уходят сборщику");
  await shot("9k-keys");
  await page.click('.keys [aria-label="Предыдущий ключ"]'); await page.waitForTimeout(100);
  ok(Math.abs(await ed(() => window.__ed.t) - 0.3) < 0.05, "◀ — к предыдущему ключу" + " " + JSON.stringify(await ed(() => ({ t: window.__ed.t, keys: window.__ed.P.clips[0].keys }))));
  await page.click('.keys [data-key="del"]');
  ok(await ed(() => window.__ed.P.clips[0].keys?.length) === 1, "«Убрать ключ»");
  await ed(() => { delete window.__ed.P.clips[0].keys; window.__ed.seek(1); });
  // ключ кнопками над таймлайном: ◆+ ставит, ◆− убирает (на месте линии)
  await page.click('[data-tool="key-add"]'); await page.waitForTimeout(100);
  ok(await ed(() => window.__ed.P.clips.some((c) => c.keys?.length === 1)) && await page.locator('[data-tool="key-del"]').isEnabled(), "◆+ над таймлайном ставит ключ, ◆− становится доступна");
  await shot("9l-keybtns");
  await page.click('[data-tool="key-del"]'); await page.waitForTimeout(100);
  ok(await ed(() => !window.__ed.P.clips.some((c) => c.keys)) && await page.locator('[data-tool="key-del"]').isDisabled(), "◆− убирает ключ");
  await page.click(".panel-head >> text=Готово");
  // маска
  await tool("mask"); await page.click(".tiles >> text=Круг");
  await page.locator('input[aria-label="Растушёвка края"]').fill("0.2");
  const corner = () => page.evaluate(() => { const c = document.querySelector("canvas.over"); return [...c.getContext("2d").getImageData(3, 3, 1, 1).data, ...c.getContext("2d").getImageData(c.width >> 1, c.height >> 1, 1, 1).data]; });
  const mk = await corner();
  ok(mk[3] > 240 && mk[7] < 20 && await ed(() => window.__ed.vmasks()[0]?.shape) === "ellipse" && await page.locator(".tl-sc .sc.sel").count() === 1, "маска «Круг» — на дорожке «Графика»: угол кадра закрыт, центр виден");
  // маска анимируется ключами: ◆ здесь, линия дальше, размер больше — встаёт второй ключ
  const vmT = await ed(() => window.__ed.titles && (() => { const E = window.__ed, id = E.vmasks()[0].id; return E.job().scene.elements.find((e) => e.id === id).life.from.t; })());
  await ed((s) => window.__ed.seek(s + 0.2), vmT); await page.click('[data-tool="key-add"]'); await page.waitForTimeout(100);
  await ed((s) => window.__ed.seek(s + 1.5), vmT); await page.waitForTimeout(150);
  await page.locator('input[aria-label="Ширина"]').fill("1.3");
  { const v = await ed(() => window.__ed.vmasks()[0]), j = await ed(() => { const E = window.__ed, id = E.vmasks()[0].id, sc = E.job().scene; return sc.anims.filter((a) => a.target === id && a.keys).length; });
    ok(v.keys.some(([p, n]) => p === "w" && n === 2) && Math.abs(v.w - 1.3) < 1e-6 && j >= 1 && await page.locator('[data-tool="key-del"]').isEnabled() && await page.locator(".tl-sc .sc.sel .kf").count() === 2 && !(await page.locator(".tl-sca .sca").count()), "маска с ключами: ◆ здесь и правка дальше — второй ключ (два ◆ на её полоске), растёт, уходит сборщику " + JSON.stringify(v.keys)); }
  await shot("9a-mask");
  await page.click(".panel-head >> text=Готово");
  // скорость клипа
  const T0 = await ed(() => window.__ed.total()), L0 = await ed(() => { const c = window.__ed.P.clips[0]; return c.out - c.in; });
  await ed(() => window.__ed.seek(0.2));
  await tool("speed"); await page.click(".panel .tiles >> text=0,5×");
  await page.evaluate(() => { const d = document.querySelector(".panel details.adv"); if (d) d.open = true; }); await page.waitForTimeout(100);   // «Дополнительно» — свёрнуто
  ok(await page.locator('.panel [data-interp="auto"].on').count() === 1 && /Авто выбрал «(Поток|Смешивание кадров|Поток\+)»/.test(await page.locator(".panel details.adv").first().innerText()) && !!(await ed(() => window.__ed.job().timeline[0].interp)),
    "«Авто» по умолчанию: при замедлении сам выбрал способ и объяснил почему");
  await page.click('.panel [data-interp="flow"]');
  ok(await ed(() => window.__ed.P.clips[0].interp === "flow" && window.__ed.job().timeline[0].interp === "flow" && !!document.querySelector(".clip-sm")), "обработка кадров «Поток» (плавное слоумо) у клипа и в задании");
  await page.click('.panel [data-interp="blend"]'); await page.click('.panel [data-pitch="natural"]');
  ok(await ed(() => { const j = window.__ed.job().timeline[0]; return j.interp === "blend" && j.pitch === "natural"; }), "«Смешивание» кадров и «Натуральный» звук уходят сборщику");
  await page.click('.panel [data-srcfps="50"]');
  await page.click('.panel [data-fps="25"]');
  await page.click('.panel [data-natural]');
  ok(await ed(() => window.__ed.P.clips[0].speed === 0.5 && window.__ed.job().fps === 25), "снято 50 к/с, ролик 25 к/с: «Естественное слоумо ×0,5» одним касанием");
  await shot("9b2-retime");
  await page.click('.panel [data-interp="nearest"]'); await page.click('.panel [data-pitch="keep"]'); await page.click('.panel [data-fps=""]');
  await page.click(".panel .tiles >> text=2×");
  await page.click('.panel [data-shutter="180"]');
  ok(await ed(() => window.__ed.job().timeline[0].shutter === 180), "смаз при ускорении (выдержка 180°)");
  await page.click('.panel [data-shutter="0"]');
  ok(Math.abs(await ed(() => window.__ed.total()) - (T0 - L0 / 2)) < 0.02 && await ed(() => window.__ed.P.clips[0].speed) === 2, "скорость 2×: клип стал вдвое короче на таймлайне");
  await shot("9b-speed");
  await page.click(".panel .seg >> text=Кривая"); await page.click(".tiles.curves >> text=Герой");
  const Tc = await ed(() => window.__ed.total());
  ok(await ed(() => Array.isArray(window.__ed.P.clips[0].curve)) && Math.abs(Tc - T0) > 0.1, `кривая скорости «Герой»: длина ролика ${T0.toFixed(2)} → ${Tc.toFixed(2)} с`);
  await page.locator("canvas.curve").scrollIntoViewIfNeeded(); const cvb = await page.locator("canvas.curve").boundingBox();
  const p2 = await ed(() => window.__ed.P.clips[0].curve[2]);
  await page.mouse.move(cvb.x + cvb.width * p2[0], cvb.y + cvb.height * 0.75); await page.mouse.down(); await page.mouse.move(cvb.x + cvb.width * p2[0], cvb.y + cvb.height * 0.15, { steps: 5 }); await page.mouse.up();
  ok(await ed(() => window.__ed.P.clips[0].curve[2][1]) > p2[1] * 3, "точку кривой можно тянуть пальцем");
  // секунды меняются, пока палец ещё на точке; видео встаёт на кадр под точкой
  const p3 = await ed(() => window.__ed.P.clips[0].curve[3]), info0 = await page.textContent(".speed-info");
  const cvb2 = await page.locator("canvas.curve").boundingBox(), yOf = (v) => (160 - 8 - Math.log(v / 0.1) / Math.log(100) * (160 - 8 - 18)) / 160;
  await page.mouse.move(cvb2.x + cvb2.width * p3[0], cvb2.y + cvb2.height * yOf(p3[1])); await page.mouse.down();
  await page.mouse.move(cvb2.x + cvb2.width * (p3[0] - 0.05), cvb2.y + cvb2.height * 0.15, { steps: 5 });
  const info1 = await page.textContent(".speed-info"), tAt = await ed(() => window.__ed.t);
  const want = await ed(() => { const c = window.__ed.P.clips[0]; return c.curve[3][0]; });
  await page.mouse.up();
  ok(info1 !== info0, `секунды видны сразу, пока тянете точку (${info0} → ${info1})`);
  ok(Math.abs(await ed(() => { const c = window.__ed.P.clips[0]; return (window.__ed.srcAt(c, window.__ed.t) - c.in) / (c.out - c.in); }) - want) < 0.03, `видео показывает кадр под точкой (t = ${tAt.toFixed(2)})`);
  // добавить и убрать точку
  const nP = await ed(() => window.__ed.P.clips[0].curve.length);
  await page.locator("canvas.curve").scrollIntoViewIfNeeded(); const cvb3 = await page.locator("canvas.curve").boundingBox();
  await page.mouse.click(cvb3.x + cvb3.width * 0.12, cvb3.y + cvb3.height * 0.9);   // листать по пустому месту
  await page.click(".curve-box >> text=Точка");
  ok(await ed(() => window.__ed.P.clips[0].curve.length) === nP + 1, "«+ Точка» ставит новую точку там, где белая линия");
  await page.click(".curve-box >> text=Убрать точку");
  ok(await ed(() => window.__ed.P.clips[0].curve.length) === nP, "«Убрать точку»");
  ok(await page.locator(".tiles.curves button.on[data-curve=custom]").count() === 1, "изменённая кривая — «Своя»");
  await shot("9c-curve2");
  await shot("9c-curve");
  await page.click(".panel .seg >> text=Обычная");
  await page.click(".panel .tiles >> text=1×");
  ok(Math.abs(await ed(() => window.__ed.total()) - T0) < 0.02 && !(await ed(() => window.__ed.P.clips[0].speed)), "скорость возвращается к 1×");
  // воспроизведение с ускорением и кривой: время на таймлайне не встаёт
  for (const [name, fn] of [["4×", (c) => { c.speed = 4; }], ["кривая «Вспышка»", (c) => { delete c.speed; c.curve = [[0, 5], [0.3, 4], [0.5, 1], [1, 1]]; }]]) {
    await ed(`(${fn})(window.__ed.P.clips[0]); window.__ed.seek(0.01)`);
    await page.click('[aria-label="Пуск"]'); await page.waitForTimeout(700);
    const tp = await ed(() => window.__ed.t); await page.click('[aria-label="Пуск"]').catch(() => {});
    await ed(() => { window.__ed.pause?.(); });
    ok(tp > 0.35, `воспроизведение ${name}: время идёт (${tp.toFixed(2)} с за 0,7 с)`);
  }
  await ed(() => { const c = window.__ed.P.clips[0]; delete c.speed; delete c.curve; window.__ed.seek(0.2); });
  await page.click(".panel-head >> text=Готово");
  // нажали на клип — внизу его действия
  await page.evaluate(() => document.querySelector(".tl-ruler").click());
  await page.locator(".tl-track .clip").nth(1).click();
  ok(await page.locator("nav.clipbar:not([hidden])").count() === 1 && !!(await ed(() => window.__ed.sel)), "нажатие на клип открывает строку его действий");
  await shot("9d-clipbar");
  const nC = await ed(() => window.__ed.P.clips.length);
  // «Цвет» из строки клипа: окно не пустое. У ролика уже есть пресет, у клипа своего цвета нет (так было у владельца —
  // «Сила пресета» читала пресет клипа и окно падало)
  const lookId = await page.evaluate(async () => (await import("./js/looks.js")).LOOKS.find((x) => x[0] !== "natural")[0]);
  await page.evaluate((id) => { window.__ed.P.look = { id, k: 1 }; window.__ed.P.clips.forEach((c) => { delete c.grade; delete c.look; }); }, lookId);
  await page.click("nav.clipbar [data-tool=color]"); await page.waitForTimeout(300);
  await page.click('.panel .seg.scroll button >> text=Пресеты'); await page.waitForTimeout(200);
  ok(!(await page.locator(".panel >> text=Ошибка окна").count()) && await page.locator('.panel input[aria-label="Сила пресета"]').count() === 1, "«Цвет» клипа при пресете у ролика: окно открывается, «Сила пресета» есть");
  await page.locator('.panel input[aria-label="Сила пресета"]').fill("0.5");
  ok(await ed(() => { const c = window.__ed.P.clips.find((x) => x.id === window.__ed.sel); return !!c.grade && c.look?.k === 0.5 && window.__ed.P.look.k === 1; }), "«Сила пресета» у клипа даёт клипу свой цвет, ролик не меняется");
  await page.click('[aria-label="Отменить"]'); await ed(() => { delete window.__ed.P.look; });
  const colN = await page.evaluate(() => ({ kids: document.querySelector(".panel")?.children.length || 0, txt: (document.querySelector(".panel")?.textContent || "").slice(0, 80) }));
  ok(colN.kids > 2 && /Цвет/.test(colN.txt), "«Цвет» из строки клипа: окно с настройками " + JSON.stringify(colN));
  await page.click('.panel .seg.scroll button >> text=Пресеты');
  await page.waitForFunction(() => [...document.querySelectorAll(".looks img")].filter((i) => (i.src || "").startsWith("data:image")).length >= 3, null, { timeout: 8000 }).then(() => ok(true, "миниатюры пресетов цвета дорисовались после показа окна"), () => ok(false, "миниатюры пресетов цвета дорисовались после показа окна"));
  await shot("8c-clipcolor");
  await page.click('.panel-head >> text=Готово');
  if (await page.locator("nav.clipbar[hidden]").count()) await page.locator(".tl-track .clip").first().click();
  await page.click("nav.clipbar [data-tool=c-dup]");
  ok(await ed(() => window.__ed.P.clips.length) === nC + 1, "«Копия» клипа");
  await page.click('[aria-label="Отменить"]');
  ok(!(await page.locator("nav.clipbar [data-tool=c-split], nav.clipbar [data-tool=c-delete]").count()), "в строке клипа нет повторов «Разрезать» и «Удалить» (они у ▶)");
  // громкость клипа: прямо в строке клипа
  if (!(await page.locator("nav.clipbar:not([hidden])").count())) await page.locator(".tl-track .clip").nth(1).click();
  await page.click("nav.clipbar [data-tool=cvol]");
  await page.locator('.panel input[aria-label="Громкость"]').fill("0.5");
  const cv = await ed(() => { const c = window.__ed.P.clips.find((x) => x.id === window.__ed.sel), j = window.__ed.job(); return { v: c.volume, jv: j.timeline[window.__ed.P.clips.indexOf(c)].volume }; });
  ok(cv.v === 0.5 && cv.jv === 0.5, "«Громкость» клипа: 50 %, уходит сборщику");
  await page.click(".panel >> text=Без звука");
  ok(await ed(() => window.__ed.job().timeline.some((s) => s.mute)), "«Без звука» у клипа");
  await shot("9e-clipvol");
  await page.click('[aria-label="Отменить"]');   // «Без звука» отменяется стрелкой
  ok(await ed(() => !window.__ed.job().timeline.some((s) => s.mute)), "«Без звука» отменяется");
  await ed(() => { for (const c of window.__ed.P.clips) delete c.volume; });
  // стоп-кадр и обратный ход (Скорость)
  if (!(await page.locator("nav.clipbar:not([hidden])").count())) await page.locator(".tl-track .clip").nth(1).click();
  await page.click("nav.clipbar [data-tool=speed]");
  const nc0 = await ed(() => window.__ed.P.clips.length), tt0 = await ed(() => window.__ed.total());
  await ed(() => { const i = window.__ed.P.clips.findIndex((c) => c.id === window.__ed.sel); window.__ed.seek(window.__ed.startOf(i) + 0.5); });
  await page.click(".panel [data-freeze]");
  const fz = await ed(() => ({ n: window.__ed.P.clips.length, f: window.__ed.P.clips.filter((c) => c.freeze != null).length, j: window.__ed.job().timeline.filter((s) => s.freeze != null).length, T: window.__ed.total() }));
  ok(fz.f === 1 && fz.j === 1 && fz.n >= nc0 + 1 && Math.abs(fz.T - tt0 - 1) < 0.05, `стоп-кадр 1 с встал под линией (ролик ${tt0.toFixed(1)} → ${fz.T.toFixed(1)} с)`);
  await page.click('[aria-label="Отменить"]');
  ok(await ed(() => window.__ed.P.clips.length) === nc0, "стоп-кадр отменяется одной стрелкой");
  if (!(await page.locator("nav.clipbar:not([hidden])").count())) await page.locator(".tl-track .clip").nth(1).click();
  if (!(await page.locator(".panel [data-reverse]").count())) await page.click("nav.clipbar [data-tool=speed]");
  await page.click(".panel [data-reverse]");
  ok(await ed(() => window.__ed.job().timeline.some((s) => s.reverse)) && Math.abs(await ed(() => window.__ed.total()) - tt0) < 0.02, "обратный ход: длина та же, уходит сборщику");
  await page.click(".panel [data-reverse]");
  // стабилизация: движение камеры считает сборщик (здесь — подставной), потом сила — сразу в превью
  if (!(await page.locator("nav.clipbar:not([hidden])").count())) await page.locator(".tl-track .clip").nth(1).click();
  await page.click("nav.clipbar [data-tool=stab]");
  if (await page.locator(".panel >> text=Посчитать движение камеры").count()) {
    await page.click(".panel >> text=Посчитать движение камеры");
    await page.click("nav.clipbar [data-tool=speed]");   // ушли в другую вкладку — задача идёт дальше сама
    await page.waitForSelector("text=Движение камеры посчитано", { timeout: 45000 });
    ok(await ed(() => window.__ed.panel) === "speed", "расчёт движения не прервался при переходе в другую вкладку — пришло сообщение о готовности");
    await page.click("nav.clipbar [data-tool=stab]");
  }
  await page.waitForSelector('.panel [data-stab="mid"]', { timeout: 45000 });
  const pix = () => page.evaluate(() => { const c = document.querySelector(".view canvas"), g = c.getContext("webgl"), d = new Uint8Array(4 * c.width); g.readPixels(0, c.height >> 1, c.width, 1, g.RGBA, g.UNSIGNED_BYTE, d); return [...d].join(","); });
  await ed(() => window.__ed.seek(window.__ed.startOf(window.__ed.P.clips.findIndex((c) => c.id === window.__ed.sel)) + 0.7)); await page.waitForTimeout(900);
  const sp0 = await pix();
  await page.click('.panel [data-stab="mid"]'); await page.waitForTimeout(300);
  const sp1 = await pix();
  const stj = await ed(() => { const i = window.__ed.P.clips.findIndex((c) => c.id === window.__ed.sel), s = window.__ed.job().timeline[i].stab; return { lvl: window.__ed.P.clips[i].stab, n: s?.c?.length, z: s?.z, badge: document.querySelectorAll(".clip-st").length }; });
  ok(stj.lvl === "mid" && stj.n > 5 && stj.z > 1 && stj.badge === 1 && sp1 !== sp0, `стабилизация «Средне»: кадр в превью поправлен, увеличен на ${Math.round((stj.z - 1) * 100)} %, поправки ушли сборщику ${JSON.stringify({ ...stj, same: sp1 === sp0 })}`);
  // индикатор: отчёт «дрожание меньше в N раз», график, значок на видео; «держите — до» показывает кадр без поправки
  const rep = await page.evaluate(() => ({ big: document.querySelector(".stab-report .stab-big")?.textContent || "", graph: !!document.querySelector(".stab-report canvas.stab-graph"), badge: document.querySelector(".stab-badge:not([hidden])")?.textContent || "" }));
  ok(/Дрожание (меньше|убрано)/.test(rep.big) && rep.graph && rep.badge.includes("Стабилизация"), "индикатор стабилизации: " + JSON.stringify(rep));
  await page.locator(".panel [data-stab-compare]").scrollIntoViewIfNeeded();
  const cmpBox = await page.locator(".panel [data-stab-compare]").boundingBox();
  await page.mouse.move(cmpBox.x + cmpBox.width / 2, cmpBox.y + cmpBox.height / 2); await page.mouse.down(); await page.waitForTimeout(250);
  const before = await pix(), bb = await page.evaluate(() => document.querySelector(".stab-badge")?.textContent);
  await page.mouse.up(); await page.waitForTimeout(250);
  ok(before === sp0 && bb === "До стабилизации" && (await pix()) === sp1, "«Держите — посмотреть до»: кадр без поправки, отпустили — снова с поправкой " + JSON.stringify({ w: await page.evaluate(() => document.querySelector(".view canvas").width), after1: (await pix()) === sp1, same0: before === sp0, bb }));
  await page.click('.panel [data-stab-crop="1.06"]'); await page.waitForTimeout(200);
  const z6 = await ed(() => { const i = window.__ed.P.clips.findIndex((c) => c.id === window.__ed.sel); return window.__ed.job().timeline[i].stab.z; });
  ok(z6 <= 1.0601, "обрезка краёв 6 %: увеличение не больше 6 % (" + z6 + ")");
  await page.click('.panel [data-stab-type="tr"]'); await page.waitForTimeout(200);
  ok(await ed(() => { const i = window.__ed.P.clips.findIndex((c) => c.id === window.__ed.sel); return window.__ed.P.clips[i].stabMode === "tr" && window.__ed.job().timeline[i].stab.c.every((q) => q[2] === 0); }), "«Только сдвиг»: поворот не поправляется");
  await page.click('.panel [data-stab-type="sim"]'); await page.click('.panel [data-stab-crop="1.15"]');
  await shot("9f-stab");
  await page.click('.panel [data-stab="off"]');
  ok(await ed(() => !window.__ed.P.clips.some((c) => c.stab)), "стабилизация выключается");
  // стабилизация по точке: «Точку или объект» → касание по видео → сборщик следит (подставной) → «Как штатив»
  await page.click('.panel [data-stabmode="obj"]');
  const small = await page.locator(".view canvas").first().boundingBox();
  await page.click(".panel [data-pick]"); await page.waitForTimeout(300);
  const vbp = await page.locator(".view canvas").first().boundingBox();
  ok(await page.locator(".ed.pickfull").count() === 1 && (vbp.height > small.height * 1.2 || vbp.height > (await page.viewportSize()).height * 0.9) && await page.locator(".pick-seek:not([hidden])").count() === 1 && await page.locator(".pick-cancel:not([hidden])").count() === 1,
    `выбор точки — на весь экран (видео ${Math.round(small.height)} → ${Math.round(vbp.height)} px), есть перемотка и «Отмена»`);
  await shot("9g-pick");
  await page.click(".pick-cancel"); await page.waitForTimeout(200);
  ok(await page.locator(".ed.pickfull").count() === 0 && await page.locator(".panel [data-pick]").count() === 1, "«Отмена» возвращает обычный вид");
  await page.click(".panel [data-pick]"); await page.waitForTimeout(300);
  const vbp2 = await page.locator(".view canvas").first().boundingBox();
  await page.mouse.click(vbp2.x + vbp2.width * 0.55, vbp2.y + vbp2.height * 0.45);
  await page.waitForFunction(() => window.__ed.P.clips.some((c) => c.track), null, { timeout: 45000 });
  await page.waitForTimeout(300);
  ok(await page.locator(".ed.pickfull").count() === 0 && await ed(() => window.__ed.P.clips.find((c) => c.track).stab === "auto") && await page.locator(".panel [data-stab-auto]").count() === 1,
    "после выбора — обычный вид, сила «Авто» (видно, что выбрал)");
  await page.click('.panel [data-stab="center"]'); await page.waitForTimeout(200);
  ok(await ed(() => { const i = window.__ed.P.clips.findIndex((c) => c.track); return window.__ed.P.clips[i].stab === "center" && window.__ed.job().timeline[i].stab?.c?.length > 5; }), "«В центр» уходит сборщику");
  await page.click('.panel [data-stab="lock"]');
  const tj = await ed(() => { const i = window.__ed.P.clips.findIndex((c) => c.track), c = window.__ed.P.clips[i], j = window.__ed.job().timeline[i]; return { lvl: c.stab, x: c.track.x, n: j.stab?.c?.length, z: j.stab?.z }; });
  ok(tj.lvl === "lock" && tj.x > 0 && tj.x < 1 && tj.n > 5 && tj.z >= 1, `стабилизация по точке: выбрана касанием, сборщик проследил, «Как штатив» ушёл сборщику (увеличение ${Math.round((tj.z - 1) * 100)} %)`);
  await shot("9g-track");
  await page.click(".panel-head >> text=Сбросить");
  ok(await ed(() => !window.__ed.P.clips.some((c) => c.stab || c.track)), "«Сбросить» убирает стабилизацию и точку");
  // объект — рамкой: провести пальцем по видео; подсказка внизу видео, а не поверх
  await page.click('.panel [data-stabmode="obj"]'); await page.click(".panel [data-pick]"); await page.waitForTimeout(400);   // видео раскрылось на весь экран
  ok(await page.locator(".pick-hint:not([hidden])").count() === 1 && !(await page.locator(".toast", { hasText: "Нажмите" }).count()), "выбор точки: подсказка внизу видео, уведомление не закрывает кадр");
  const vbq = await page.locator(".view canvas").first().boundingBox();
  await page.mouse.move(vbq.x + vbq.width * 0.3, vbq.y + vbq.height * 0.3); await page.mouse.down();
  await page.mouse.move(vbq.x + vbq.width * 0.6, vbq.y + vbq.height * 0.45, { steps: 6 }); await page.mouse.up();
  await page.waitForFunction(() => window.__ed.P.clips.some((c) => c.track), null, { timeout: 45000 });
  const tsz = await ed(() => window.__ed.P.clips.find((c) => c.track).track.size);
  ok(tsz > 0.2 && tsz < 0.5 && await page.locator(".pick-hint[hidden]").count() === 1, `объект выбран рамкой (размер ${tsz.toFixed(2)}), подсказка скрылась`);
  await page.click(".panel-head >> text=Сбросить");
  await page.click('.panel [data-stabmode="cam"]');
  if (await page.locator("nav.clipbar:not([hidden])").count()) await page.click("nav.clipbar [data-tool=back]");
  ok(await page.locator("nav.clipbar[hidden]").count() === 1, "«Назад» возвращает общую строку");
  // переход на стыке клипов
  await page.evaluate(() => document.querySelector(".tl-ruler").click());   // снять выделение клипа
  await page.click(".trb");
  await page.click(".panel .tiles >> text=Затемнение"); await page.waitForFunction(() => !window.__ed.playing, null, { timeout: 8000 });
  ok(await ed(() => window.__ed.P.clips[0].tr?.kind) === "black", "переход «Затемнение» на стыке клипов");
  await ed(() => window.__ed.seek(window.__ed.trList()[0].at)); await page.waitForTimeout(250);
  ok(await page.evaluate(() => { const c = document.querySelector("canvas.over"); return c.getContext("2d").getImageData(c.width >> 1, c.height >> 1, 1, 1).data[3]; }) > 240, "на стыке кадр закрыт переходом");
  await shot("9d-transition");
  // наплыв: клипы накладываются, ролик короче на длину наплыва; на стыке видны оба
  const Tn = await ed(() => window.__ed.total());
  await page.click(".panel .tiles >> text=Наплыв"); await page.waitForTimeout(300); await page.waitForFunction(() => !window.__ed.playing, null, { timeout: 8000 });
  const Td = await ed(() => window.__ed.total()), ovd = await ed(() => window.__ed.ovl(0));
  ok(ovd > 0.2 && Math.abs(Tn - Td - ovd) < 0.01, `наплыв: ролик короче на ${ovd.toFixed(2)} с (${Tn.toFixed(2)} → ${Td.toFixed(2)})`);
  await ed(() => { const E = window.__ed; E.seek(E.startOf(1) + E.ovl(0) / 2); }); await page.waitForTimeout(600);
  ok(await ed(() => { const m = window.__ed.mixAt(window.__ed.t); return !!m && Math.abs(m.w - 0.5) < 0.05; }), "в середине наплыва смешиваются оба клипа поровну");
  await shot("9e-dissolve");
  ok(await ed(() => { const j = window.__ed.job(); return j.timeline[0].xfade > 0.2 && !(j.subs?.transitions || []).some((x) => x.kind === "dissolve"); }), "сборщику уходит наплыв (xfade) у клипа");
  await ed(() => window.__ed.seek(window.__ed.startOf(1) - 0.4)); await page.click('[aria-label="Пуск"]');
  const passed = await page.waitForFunction(() => window.__ed.t > window.__ed.startOf(1) + window.__ed.ovl(0) + 0.2, null, { timeout: 8000 }).then(() => true, () => false);
  ok(passed, "воспроизведение проходит наплыв и идёт дальше" + (passed ? "" : " " + JSON.stringify(await ed(() => ({ t: window.__ed.t, playing: window.__ed.playing, s1: window.__ed.startOf(1), o: window.__ed.ovl(0), m: window.__ed.P.clips.map((c) => [c.media.slice(0, 4), c.in, c.out]) })))));
  await ed(() => { window.__ed.pause(); window.__ed.P.clips[0].tr = { kind: "black", dur: 0.6 }; });
  await page.click(".panel-head >> text=Готово");

  // субтитры
  await tool("subs");
  await page.click("text=Создать субтитры");
  await page.waitForFunction(() => window.__ed.lines.length > 0);
  const nl = await ed(() => window.__ed.lines.length);
  ok(nl >= 2 && await page.locator(".sub").count() === nl, `авто-субтитры: ${nl} строк, на дорожке столько же`);
  const inked = () => page.evaluate(() => { const c = document.querySelector("canvas.over"), d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i] > 128) n++; return n; });
  await ed(() => window.__ed.seek(window.__ed.lines[0].words[0].start + 0.2)); await page.waitForTimeout(400);
  ok(await inked() > 300, "субтитры видны на превью");
  await shot("7a-subs");
  await page.click('.presets [aria-label="Плашка"]'); await page.waitForTimeout(300);
  ok(await ed(() => window.__ed.P.subs.style.hl) === "box", "шаблон субтитров применяется одним нажатием");
  await page.waitForFunction(() => !window.__ed.playing, null, { timeout: 8000 });
  // текст: правка, ключевое слово, разделить
  await page.click(".panel .tabs >> text=Текст");
  const le = page.locator(".line-edit").first();
  await le.click(); await le.fill("Новый текст строки"); await page.locator(".panel-head b").click();
  await page.waitForTimeout(200);
  ok((await ed(() => window.__ed.lines[0].raw)).startsWith("Новый текст") && !(await page.locator(".sheet").count()), "текст правится прямо в списке, без отдельного окна");
  await page.click('[aria-label="Отменить"]');
  ok(!(await ed(() => window.__ed.lines[0].raw)).startsWith("Новый"), "правка текста отменяется");
  const n0 = await ed(() => window.__ed.lines.length), raw0 = await ed(() => window.__ed.lines[0].raw), raw1 = await ed(() => window.__ed.lines[1].raw);
  await page.locator(".line-edit").first().click();
  await page.evaluate((n) => { const el = document.querySelector(".line-edit"); el.setSelectionRange(n, n); }, raw0.indexOf(" "));
  await page.keyboard.press("Enter"); await page.waitForTimeout(250);
  ok(await ed(() => window.__ed.lines.length) === n0 + 1 && await ed(() => window.__ed.lines[2].raw) === raw1, "Enter: слова после курсора стали отдельным субтитром, нижние сдвинулись");
  ok(await page.evaluate(() => document.activeElement?.dataset?.i) === "1", "курсор перешёл в новую строку");
  await page.keyboard.press("Backspace"); await page.waitForTimeout(250);
  ok(await ed(() => window.__ed.lines.length) === n0 && await ed(() => window.__ed.lines[0].raw) === raw0, "стирание в начале строки склеивает её с верхней");
  await page.locator(".panel-head b").click();
  await page.locator('.lrow [aria-label^="Ещё"]').first().click();
  await page.locator(".sheet .wchip").first().click();
  ok(await ed(() => window.__ed.lines[0].words[0].em) === true, "слово отмечается ключевым");
  await shot("7b-line");
  await page.click(".sheet >> text=Готово");
  await page.click('[aria-label="Отменить"]');
  // шрифт из MEGA
  await page.click(".panel .tabs >> text=Шрифт");
  await page.waitForFunction(() => document.fonts.check('20px "Pacifico"') && document.fonts.check('20px "Unbounded"'), null, { timeout: 15000 });
  const fsec = await page.evaluate(() => [...document.querySelectorAll(".panel .sec span")].map((x) => x.textContent));
  ok(fsec.includes("Печатные") && fsec.includes("Рукописные") && await page.locator(".panel .fonts:not(.font-now):not(.font-fav):not(.font-recent)").first().locator("button").count() >= 19 && await page.locator(".panel .fonts:not(.font-now):not(.font-fav):not(.font-recent)").nth(1).locator("button").count() >= 16, "35 шрифтов с кириллицей: печатные и рукописные, названия своим шрифтом");
  await page.click(".fonts >> text=Marck Script"); await page.waitForFunction(() => window.__ed.P.subs.style.font === "Marck Script");
  ok(await ed(() => window.__ed.job().subs.style.font) === "Marck Script" && !(await ed(() => window.__ed.job().subs.fonts)), "рукописный шрифт выбран; сборщик возьмёт его из приложения");
  await shot("7c2-fonts");
  await page.click(".fonts >> text=Мой шрифт");
  await page.waitForFunction(() => window.__ed.P.subs.style.font === "Мой шрифт");
  ok(await page.evaluate(() => document.fonts.check('20px "Мой шрифт"')), "свой шрифт из MEGA «Для монтажа ПАК» скачан и подключён");
  ok(await page.locator(".fonts >> text=Второй").count() === 1, "шрифты находятся и во вложенных папках");
  await page.locator('input[aria-label="Высота букв"]').fill("2"); await page.locator('input[aria-label="Ширина букв"]').fill("0.7");
  await page.locator('input[aria-label="Между словами"]').fill("0.4"); await page.locator('input[aria-label="Между строками"]').fill("1.6");
  ok(await ed(() => { const s = window.__ed.P.subs.style; return s.sy === 2 && s.sx === 0.7 && s.ws === 0.4 && s.lh === 1.6; }), "высота и ширина букв, расстояния между словами и строками настраиваются");
  await ed(() => window.__ed.seek(window.__ed.lines[0].words[0].start + 0.5)); await page.waitForTimeout(300);
  await shot("7c-font");
  // цвет: палитра
  await page.click(".panel .tabs >> text=Цвет");
  await page.fill(".cp-hex", "#12ab34"); await page.locator(".cp-hex").blur();
  ok(await ed(() => window.__ed.P.subs.style.color) === "#12ab34", "цвет текста задаётся кодом");
  await page.locator(".cp-sq").scrollIntoViewIfNeeded();
  const sq = await page.locator(".cp-sq").boundingBox();
  await page.mouse.click(sq.x + sq.width * 0.9, sq.y + sq.height * 0.8);
  const col = await ed(() => window.__ed.P.subs.style.color);
  ok(col !== "#12ab34" && /^#[0-9a-f]{6}$/.test(col), `цвет выбирается на палитре (${col})`);
  await page.locator(".cp-hue").fill("200"); await page.waitForTimeout(100);
  await shot("7d-color");
  await page.click(".panel .seg >> text=Плашка"); await page.locator('input[aria-label="Плотность фона"]').fill("0.7");
  await page.click(".panel .seg >> text=Свечение"); await page.locator('input[aria-label="Сила свечения"]').fill("0.5");
  // анимация
  await page.click(".panel .tabs >> text=Анимация");
  await page.click(".tiles >> text=Шторка вверх");
  ok(await ed(() => window.__ed.P.subs.style.in) === "wipeUp", "анимация появления выбирается");
  await page.waitForFunction(() => !window.__ed.playing, null, { timeout: 8000 });
  await page.click(".panel .seg >> text=Слова"); await page.click(".tiles >> text=Заливка");
  await page.waitForFunction(() => !window.__ed.playing, null, { timeout: 8000 });
  await shot("7e-anim");
  // перетаскивание пальцем по видео
  const cb = await page.locator(".view canvas").first().boundingBox(), y0 = await ed(() => window.__ed.P.subs.style.y ?? 0.72);
  await page.mouse.move(cb.x + cb.width / 2, cb.y + cb.height * 0.7); await page.mouse.down(); await page.mouse.move(cb.x + cb.width / 2 + 1, cb.y + cb.height * 0.5, { steps: 4 }); await page.mouse.up();
  const y1 = await ed(() => window.__ed.P.subs.style.y);
  ok(y1 < y0 - 0.1 && await ed(() => window.__ed.P.subs.style.x) === 0.5, `субтитры двигаются пальцем по видео (${y0.toFixed(2)} → ${y1.toFixed(2)}), по центру «прилипают»`);
  await ed(() => window.__ed.seek(window.__ed.lines[0].words[0].start + 0.3)); await page.waitForTimeout(300);
  await shot("7f-moved");
  // только выбранные субтитры и одно слово
  await page.evaluate(() => document.querySelector(".tl-scroll").scrollTo(0, 0)); await page.waitForTimeout(200);
  const gFont = await ed(() => window.__ed.P.subs.style.font);
  await page.locator(".sub").nth(0).click();
  ok(await ed(() => window.__ed.subApi.scope()) === "lines" && await page.locator(".sub.sel").count() === 1, "нажатие на субтитр выбирает его, галочка «все сразу» снимается");
  await page.locator(".sub").nth(2).click({ modifiers: ["Shift"] });
  ok(await page.locator(".sub.sel").count() === 3, "Shift + нажатие выбирает несколько подряд");
  await page.click(".panel .tabs >> text=Шрифт"); await page.click(".fonts >> text=Oswald");
  await page.waitForFunction(() => window.__ed.lines[0].style?.font === "Oswald");
  ok(await ed(() => { const L = window.__ed.lines; return L[1].style?.font === "Oswald" && L[2].style?.font === "Oswald" && window.__ed.P.subs.style.font; }) === gFont, "шрифт сменился только у выбранных строк, остальные и общий стиль не тронуты");
  await ed(() => window.__ed.subApi.clearSel());
  const wi = await ed(() => window.__ed.lines.findIndex((l) => l.words.length > 1));
  await page.locator(".sub").nth(wi).click();
  await page.click('.scope [data-scope="word"]');
  await page.locator(".scope .wchip").first().click();
  ok(await ed(() => window.__ed.subApi.scope()) === "word", "можно выбрать одно слово");
  await page.click(".panel .tabs >> text=Цвет");
  await page.locator(".cp-hex").scrollIntoViewIfNeeded(); await page.fill(".cp-hex", "#ff00aa"); await page.locator(".cp-hex").blur();
  ok(await page.evaluate((wi) => { const l = window.__ed.lines[wi]; return l.words[0].style?.color === "#ff00aa" && !l.words[1]?.style && l.style?.color !== "#ff00aa" && window.__ed.P.subs.style.color !== "#ff00aa"; }, wi), "цвет сменился только у одного слова");
  await page.evaluate((wi) => window.__ed.seek(window.__ed.lines[wi].words[0].start + 0.2), wi); await page.waitForTimeout(300);
  await shot("7g-word");
  // ряды внутри субтитра: со второго слова — новый ряд со своим стилем (размер, цвет)
  await page.evaluate((wi) => window.__ed.subApi.setWord(window.__ed.lines[wi].words.length > 1 ? window.__ed.subApi.selLines()[0].i0 + 1 : null), wi);
  await page.click("[data-rowbreak]");
  const rb = await page.evaluate((wi) => { const l = window.__ed.lines[wi]; return { rb: !!l.words[0].rb, n: l.words.length }; }, wi);
  ok(rb.rb && rb.n >= 2, "«С этого слова — новый ряд»: субтитр тот же, слова в два ряда");
  await page.evaluate((wi) => window.__ed.subApi.setWord(window.__ed.subApi.selLines()[0].i0 + 1), wi);
  await page.click("[data-rowstyle]");
  ok(await ed(() => window.__ed.subApi.scope()) === "row", "«Стиль этого ряда» — правка ряда");
  await ed(() => { window.__ed.subApi.st().size = 0.13; window.__ed.subApi.st().color = "#00ff88"; window.__ed.subApi.live(); });
  ok(await page.evaluate((wi) => { const l = window.__ed.lines[wi]; return l.words[1].rs?.size === 0.13 && l.words[1].rs?.color === "#00ff88" && !l.words[0].rs && window.__ed.job().subs.lines.some((x) => x.words.some((w) => w.rs?.size === 0.13)); }, wi), "у ряда свой размер и цвет, они уходят сборщику");
  await page.evaluate((wi) => window.__ed.seek(window.__ed.lines[wi].words[1].start + 0.4), wi); await page.waitForTimeout(300);
  await shot("7g1-rows");
  await page.evaluate((wi) => window.__ed.subApi.setWord(window.__ed.subApi.selLines()[0].i0 + 1), wi);
  await page.click("[data-rowbreak]");   // убрать ряд — как было
  ok(await page.evaluate((wi) => !window.__ed.lines[wi].words[0].rb && !window.__ed.lines[wi].words[1].rs, wi), "ряд убирается той же кнопкой");
  // слои: субтитр уходит на второй этаж и двигается по времени
  await ed(() => window.__ed.subApi.setWord(null));
  await page.click('.layers [aria-label="Слой 2"]');
  ok(await page.evaluate((wi) => window.__ed.lines[wi].layer === 1, wi) && await page.locator(".tl-subs .srow").count() === 2, "субтитр отправляется на второй слой — на таймлайне появляется второй этаж");
  const s0 = await page.evaluate((wi) => window.__ed.lines[wi].start, wi);
  await page.waitForTimeout(300);   // слой сменился — дорожка перестраивается; тянуть после
  const cb2 = await page.locator(".sub.one").boundingBox();
  await page.mouse.move(cb2.x + cb2.width / 2, cb2.y + 10); await page.mouse.down(); await page.mouse.move(cb2.x + cb2.width / 2 + 40, cb2.y + 10, { steps: 4 }); await page.mouse.up();
  const s1 = await page.evaluate((wi) => window.__ed.lines[wi].start, wi);
  ok(s1 > s0 + 0.05, `субтитр на слое двигается по времени (${s0.toFixed(2)} → ${s1.toFixed(2)} с)`);
  const gr2 = await page.locator(".sub.one .g.r").boundingBox(), e0 = await page.evaluate((wi) => window.__ed.lines[wi].end, wi);
  await page.mouse.move(gr2.x + 4, gr2.y + 10); await page.mouse.down(); await page.mouse.move(gr2.x + 44, gr2.y + 10, { steps: 4 }); await page.mouse.up();
  ok(await page.evaluate((wi) => window.__ed.lines[wi].end, wi) > e0 + 0.05, "и удлиняется за край");
  await page.evaluate((wi) => window.__ed.seek(window.__ed.lines[wi].start + 0.3), wi); await page.waitForTimeout(300);
  await shot("7g2-layers");
  await page.click('.scope [data-scope="all"]');
  ok(await ed(() => window.__ed.subApi.scope()) === "all", "галочка возвращает режим «все субтитры»");
  ok(await page.locator(".sub i.ain").count() > 0, "на плашках субтитров видна длительность анимации");
  // облако — элемент графики сцены (мягкое пятно): «Облако» в эффектах ставит его в месте линии
  await tool("fx"); await page.click(".fx-tiles >> text=Облако");
  const cl = () => ed(() => { const E = window.__ed, el = E.P.scene.elements.find((e) => e.name === "Облако"); return el && JSON.parse(JSON.stringify({ el, sel: E.scSel === el.id, bar: window.__ed.job().scene?.elements?.find((e) => e.name === "Облако")?.life })); });
  let c0 = await cl();
  ok(c0 && c0.sel && c0.el.style.fill.type === "soft" && await page.locator(".sc.sel").count() === 1, "облако — графика сцены: добавляется, выбрано, на дорожке «Графика»");
  await page.locator("nav.ctxbar:not([hidden]) [data-tool=sc-edit]").click(); await page.waitForTimeout(150);
  await page.locator('.panel input[aria-label="Плотность"]').fill("0.8"); await page.waitForTimeout(100);
  const gr = await page.locator(".sc.sel .g.r").boundingBox();
  await page.mouse.move(gr.x + 5, gr.y + 10); await page.mouse.down(); await page.mouse.move(gr.x - 25, gr.y + 10, { steps: 4 }); await page.mouse.up();
  const c1 = await cl(), L = (c) => c.bar.to.t - c.bar.from.t;
  ok(L(c1) < L(c0) - 0.1 && Math.abs(c1.el.style.fill.a - 0.8) < 0.01, `облако: плотность 80 %, укорачивается за край (${L(c0).toFixed(1)} → ${L(c1).toFixed(1)} с)`);
  const vb = await page.locator(".view canvas").first().boundingBox(), cy = vb.y + vb.height * c1.el.box.y;
  await ed(() => window.__ed.seek(window.__ed.job().scene.elements.find((e) => e.name === "Облако").life.from.t + 0.5)); await page.waitForTimeout(200);
  await page.mouse.move(vb.x + vb.width / 2, cy); await page.mouse.down(); await page.mouse.move(vb.x + vb.width / 2 + 1, cy - vb.height * 0.4, { steps: 4 }); await page.mouse.up();
  ok((await cl()).el.box.y < c1.el.box.y - 0.2, "облако двигается пальцем по видео");
  await shot("7h-cloud");
  await page.click(".guide-btn"); await page.waitForTimeout(200);
  ok(await page.locator(".guides").isVisible(), "рамка Instagram включается одной кнопкой");
  await shot("7i-guides");
  await page.click(".guide-btn");
  ok(!(await page.locator(".guides").isVisible()), "и выключается той же кнопкой");
  // наложения: стикер из ПАК и видео поверх основного — теперь это графика сцены (слой «с видео»)
  await tool("scene"); await page.click(".panel [data-sc-overlay]");   // «Графика → Картинка или видео поверх» — сразу выбор файла
  await page.click(".sheet .item >> text=Звезда.png");
  await page.waitForFunction(() => window.__ed.P.scene?.elements?.some((e) => e.kind === "image") && document.querySelector(".sc.sel"));
  const scEl = (kind) => ed((kind) => { const E = window.__ed, el = E.P.scene.elements.filter((e) => e.kind === kind).at(-1), j = E.job().scene?.elements.find((e) => e.id === el.id);
    return { ...JSON.parse(JSON.stringify(el)), from: j?.life.from.t, to: j?.life.to?.t, sel: E.scSel === el.id, n: E.P.scene.elements.length }; }, kind);
  const ov0 = await scEl("image");
  await ed((t) => window.__ed.seek(t), ov0.from + 0.5); await page.waitForTimeout(400);
  const alphaAt = (fx, fy) => page.evaluate(([fx, fy]) => { const c = document.querySelector("canvas.over"); return c.getContext("2d").getImageData(Math.round(c.width * fx), Math.round(c.height * fy), 1, 1).data[3]; }, [fx, fy]);
  ok(ov0.sel && ov0.under && await alphaAt(ov0.box.x, ov0.box.y) > 200, "стикер из «Для монтажа ПАК» лёг поверх видео (графика «с видео»)");
  await page.locator("nav.ctxbar:not([hidden]) [data-tool=sc-edit]").click(); await page.waitForTimeout(150);
  await page.locator('.panel input[aria-label="Размер"]').fill("0.5"); await page.locator('.panel input[aria-label="Прозрачность"]').fill("0.9");
  ok((await scEl("image")).style.scale === 0.5, "размер меняется ползунком");
  const vb2 = await page.locator(".view canvas").first().boundingBox(), b0 = (await scEl("image")).box;
  await page.mouse.move(vb2.x + vb2.width * b0.x, vb2.y + vb2.height * b0.y); await page.mouse.down(); await page.mouse.move(vb2.x + vb2.width * 0.75, vb2.y + vb2.height * 0.3, { steps: 5 }); await page.mouse.up();
  const ov1 = await scEl("image");
  ok(ov1.box.x > 0.65 && ov1.box.y < 0.4, `картинка двигается пальцем по видео (${ov1.box.x.toFixed(2)}, ${ov1.box.y.toFixed(2)})`);
  await page.locator("nav.ctxbar:not([hidden]) [data-tool=sc-anim]").click(); await page.waitForTimeout(150);
  const na0 = await ed(() => window.__ed.P.scene.anims.length);
  await page.locator('.panel [data-preset="pop"]').click(); await page.waitForTimeout(150);
  await page.locator("nav.ctxbar:not([hidden]) [data-tool=sc-edit]").click(); await page.waitForTimeout(150);
  await page.locator('.panel [data-sc-mask="ellipse"]').click(); await page.waitForTimeout(150);
  ok(await ed(() => window.__ed.P.scene.anims.length) > na0 && (await scEl("image")).style.mask?.shape === "ellipse", "у картинки своя анимация и маска");
  await page.locator('.panel [data-blend="screen"]').click(); await page.waitForTimeout(250);
  const ob = await page.evaluate(() => { const b = document.querySelector("canvas.blend:not([hidden])"), el = window.__ed.P.scene.elements.filter((e) => e.kind === "image").at(-1); return { m: el.style.blend, css: b && getComputedStyle(b).mixBlendMode, job: window.__ed.job().scene.elements.find((e) => e.id === el.id).style.blend }; });
  ok(ob.m === "screen" && ob.css === "screen" && ob.job === "screen", "режим смешивания: «Осветление» в превью и у сборщика");
  await shot("10l-blend");
  await page.locator('.panel [data-blend="normal"]').click(); await page.waitForTimeout(150);
  ok(!(await scEl("image")).style.blend, "и обратно «Обычный»");
  await page.evaluate(() => { const P = window.__ed.P, k = window.__ed.P.clips[0].media; window.__ed.addOverlayVideo({ key: k, ...P.media[k] }); });
  await page.waitForFunction(() => window.__ed.P.scene.elements.some((e) => e.kind === "video"), null, { timeout: 8000 });
  const ovv = await scEl("video");
  await ed((t) => window.__ed.seek(t), ovv.from + 0.6); await page.waitForTimeout(900);
  ok(await alphaAt(ovv.box.x, ovv.box.y) > 200, "видео поверх основного видно на превью (своё <video>)");
  await shot("7j-overlay");
  const gro = await page.locator(".sc.sel .g.r").boundingBox(), oe0 = ovv.to - ovv.from;
  await page.mouse.move(gro.x + 5, gro.y + 10); await page.mouse.down(); await page.mouse.move(gro.x - 30, gro.y + 10, { steps: 4 }); await page.mouse.up();
  const ovv2 = await scEl("video");
  ok(ovv2.to - ovv2.from < oe0 - 0.1, "видео укорачивается за край");
  await page.click('[data-tool="delete"]');   // удалить — корзина у ▶ (одна на всё)
  ok(!(await ed(() => window.__ed.P.scene.elements.some((e) => e.kind === "video"))), "видео удаляется");
  // титры: свой текст поверх видео
  await page.click('.panel-head >> text=Готово', { timeout: 2000 }).catch(() => {});   // после удаления панель уже закрыта
  await ed(() => window.__ed.seek(0.5));   // титр — в начале, чтобы его копии было куда встать
  await tool("text");   // одно касание — текст уже стоит здесь (титр — элемент сцены со стилем субтитров)
  const TT = () => ed(() => { const E = window.__ed, els = E.P.scene.elements.filter((e) => e.kind === "title"), j = E.job().scene?.elements.filter((e) => e.kind === "title") || [];
    return { n: els.length, el: els[0], sel: E.scSel, ids: els.map((e) => e.id), t0: j[0]?.life?.from?.t, t1: j.at(-1)?.life?.from?.t }; });
  await page.waitForFunction(() => window.__ed.P.scene.elements.some((e) => e.kind === "title" && e.id === window.__ed.scSel) && document.querySelector(".sc.sel"));
  ok(await page.locator("nav.ctxbar:not([hidden]) [data-tool=t-font]").count() === 1 && await page.locator("nav.tools:not(.ctxbar):not([hidden]) [data-tool=media]").count() === 0, "выбран текст: внизу его строка (Стиль, Шрифт, Цвет, Анимация, Движение, Копия)");
  await page.fill("textarea.txt", "ЗАГОЛОВОК\nвторая строка");
  const tx0 = await TT();
  await ed((t) => window.__ed.seek(t + 1), tx0.t0); await page.waitForTimeout(300);
  ok(tx0.el.style.text === "ЗАГОЛОВОК\nвторая строка" && tx0.el.top && await alphaAt(0.5, 0.3) >= 0, "титр добавлен в графику, текст правится, Enter — новая строка");
  const subs0 = await ed(() => JSON.stringify(window.__ed.P.subs.style));
  await page.click("nav.ctxbar:not([hidden]) [data-tool=t-style]"); await page.click('.presets [aria-label="Неон"]'); await page.waitForTimeout(200);
  ok((await TT()).el.style.glow > 0 && await ed(() => JSON.stringify(window.__ed.P.subs.style)) === subs0, "стиль титра меняется, субтитры не задеты");
  await page.waitForFunction(() => !window.__ed.playing, null, { timeout: 8000 });
  await ed((t) => window.__ed.seek(t + 1), tx0.t0); await page.waitForTimeout(400);   // показ стиля мог доиграть до конца титра
  const vb3 = await page.locator(".view canvas").first().boundingBox(), ty0 = (await TT()).el.box.y;
  await page.mouse.move(vb3.x + vb3.width * 0.5, vb3.y + vb3.height * ty0); await page.mouse.down(); await page.mouse.move(vb3.x + vb3.width * 0.5 + 1, vb3.y + vb3.height * (ty0 - 0.15), { steps: 4 }); await page.mouse.up();
  const ty1 = (await TT()).el.box.y;
  ok(ty1 < ty0 - 0.1, `титр двигается пальцем по видео (${ty0.toFixed(2)} → ${ty1.toFixed(2)})`);
  ok(await ed(() => { const j = window.__ed.job(); return j.scene?.elements.some((e) => e.kind === "title" && e.style.text.startsWith("ЗАГОЛОВОК")) && !(j.subs?.lines || []).some((l) => l.words?.some((w) => w.text === "ЗАГОЛОВОК")); }), "титр уходит сборщику графикой сцены (не строкой субтитров)");
  // ◆+ у титра — его «Движение» (анимации сцены с ключами)
  await page.click('[data-tool="key-add"]'); await page.waitForTimeout(200);
  ok(await ed(() => { const E = window.__ed, id = E.scSel; return ["x", "y", "size"].every((p) => E.P.scene.anims.some((a) => a.target === id && a.prop === p && a.keys?.length === 1)); }) && await page.locator('[data-tool="key-del"]').isEnabled(), "◆+ у текста — ключи места и размера здесь, ◆− доступна");
  await page.click('[data-tool="key-del"]'); await page.waitForTimeout(150);
  ok(await ed(() => !window.__ed.P.scene.anims.some((a) => a.target === window.__ed.scSel && a.keys)), "◆− убирает ключи текста");
  await page.click("nav.ctxbar:not([hidden]) [data-tool=t-anim]"); await page.click(".panel .seg >> text=Появление"); await page.click(".panel .tiles.anim button[aria-label='Печать']");
  ok((await TT()).el.style.in === "type", "у титра своя анимация");
  await ed((t) => window.__ed.seek(t + 1.5), tx0.t0); await page.waitForTimeout(300);
  await shot("7l-text");
  // «Копия» текста — одной кнопкой
  await page.click("nav.ctxbar:not([hidden]) [data-tool=dup]");
  const tc = await TT();
  ok(tc.n === 2 && tc.t1 > tc.t0 && tc.sel === tc.ids[1], "«Копия» текста встаёт после него и выбрана " + JSON.stringify(tc));
  await page.click('[aria-label="Отменить"]');
  // эффекты: касание — эффект здесь; вспышка белит кадр, тряска двигает кадр, всё уходит сборщику
  await page.click('.panel-head >> text=Готово');
  await ed(() => { window.__ed.pause(); window.__ed.seek(1); });
  await tool("fx"); await page.waitForTimeout(400);
  await page.locator(".fx-tiles [data-fx=zoom]").first().scrollIntoViewIfNeeded(); await page.waitForTimeout(300);
  const demo = await page.evaluate(() => { const cs = [...document.querySelectorAll(".fx-tiles canvas")], px = (c) => [...c.getContext("2d").getImageData(0, 0, c.width, c.height).data].reduce((a, v) => a + v, 0);
    const v = cs.find((c) => c.closest("[data-fx=zoom]")), a = px(v); return { n: cs.length, a, g: document.querySelectorAll(".fx-gname").length }; });
  let demo2 = demo.a;   // плитка играет: за секунду картинка хоть раз меняется
  for (let i = 0; i < 6 && demo2 === demo.a; i++) { await page.waitForTimeout(230); demo2 = await page.evaluate(() => { const c = document.querySelector(".fx-tiles [data-fx=zoom] canvas"); return [...c.getContext("2d").getImageData(0, 0, c.width, c.height).data].reduce((a, v) => a + v, 0); }); }
  ok(demo.n >= 41 && demo.g >= 10 && demo.a > 0 && demo2 !== demo.a, `40 эффектов и облако по ${demo.g} группам, на плитках живые образцы (играют)`);
  // библиотека: вкладка группы — с вариантами; поиск; ★ — вкладка «Избранное»
  {
    await page.click('[data-fxtab=cam]'); await page.waitForTimeout(200);
    const nCam = await page.locator(".fx-tiles [data-fx]").count();
    await page.fill(".fx-search", "тряска"); await page.waitForTimeout(250);
    const nQ = await page.locator(".fx-tiles [data-fx]").count();
    await page.fill(".fx-search", ""); await page.waitForTimeout(200);
    await page.click('[data-fxtab=all]'); await page.waitForTimeout(200);
    await page.locator('.fx-tiles [data-fx="shake"] .star').click(); await page.waitForTimeout(200);
    const favTab = await page.locator('[data-fxtab=fav]').count(), total = await page.evaluate(() => (document.querySelector(".fx-search").placeholder.match(/\d+/) || [0])[0]);
    ok(nCam > 10 && nQ >= 3 && favTab === 1 && +total >= 190, `библиотека эффектов: ${total} шт., вкладки групп с вариантами (${nCam} в «Камера»), поиск (${nQ}), ★ — своя вкладка`);
    await page.click('[data-fxtab=cam]'); await page.waitForTimeout(200);
    await page.locator('.fx-tiles [data-fx="shake.hi"]').click(); await page.waitForTimeout(300);
    const fv = await ed(() => { const f = window.__ed.P.effects.at(-1); return { k: f.kind, v: f.v, a: f.amount, j: (window.__ed.job().effects || window.__ed.job().subs?.effects || []).length }; });
    ok(fv.k === "shake" && fv.v === "shake.hi" && fv.a === 1.4, "вариант «Тряска сильно»: тот же эффект с силой 140 % " + JSON.stringify(fv));
    await page.click('[aria-label="Отменить"]'); await page.waitForTimeout(200);
    await shot("7m2-fxlib");
    await page.click('[data-fxtab=all]'); await page.waitForTimeout(200);   // вкладка запоминается — дальше нужен весь список
  }
  await shot("7m0-fxlist");
  await page.evaluate(() => { const p = document.querySelector(".panel"); p.scrollTop = p.scrollHeight; });   // список пролистан вниз, как у владельца
  await page.click('.fx-tiles [data-fx="flash"]');
  await page.waitForFunction(() => window.__ed.P.effects.length === 1 && document.querySelector(".fx.sel"));
  await page.waitForTimeout(200);
  const vis = await page.evaluate(() => { const p = document.querySelector(".panel").getBoundingClientRect();
    return ['Сила', 'Частота (повторов)'].every((n) => { const r = document.querySelector(`.panel input[aria-label="${n}"]`)?.getBoundingClientRect(); return !!r && r.top >= p.top && r.bottom <= p.bottom; }); });
  await shot("7m1-fxnew");
  ok(vis && await page.locator(".panel .fx-tiles").count() === 0, "после выбора эффекта сразу видны «Сила» и «Частота» (список замены — по кнопке)");
  await ed(() => window.__ed.pause());
  const fx0 = await ed(() => window.__ed.P.effects[0]);
  await ed(() => window.__ed.seek(window.__ed.P.effects[0].start + 0.12)); await page.waitForTimeout(250);
  // вспышка — свет к кадру (по точкам, до текста): кадр светлее, но не белая заливка поверх (детали видны)
  const lum = (amount) => page.evaluate(async (a) => { window.__ed.P.effects[0].amount = a; window.__ed.seek(window.__ed.P.effects[0].start + 0.12); await new Promise((r) => setTimeout(r, 250));
    const c = [...document.querySelectorAll("canvas")].find((x) => !x.classList.contains("over") && x.width > 100), s = document.createElement("canvas"); s.width = 32; s.height = 32; s.getContext("2d").drawImage(c, 0, 0, 32, 32);
    const d = s.getContext("2d").getImageData(0, 0, 32, 32).data, o = document.querySelector("canvas.over"), od = o.getContext("2d").getImageData(o.width >> 1, o.height >> 1, 1, 1).data; let m = 0, lo = 255;
    for (let i = 0; i < d.length; i += 4) { const y = (d[i] + d[i + 1] + d[i + 2]) / 3; m += y; lo = Math.min(lo, y); } return { m: m / 256, lo, over: od[3] }; }, amount);
  const F0 = await lum(0), F1 = await lum(1);
  ok(fx0.kind === "flash" && F1.m > F0.m + 25 && F1.over < 10 && F1.lo < 250, "«Вспышка» встала с места линии: кадр светлее, без белой заливки " + JSON.stringify({ F0, F1 }));
  await page.click('.panel [data-fx-replace]'); await page.click('.fx-tiles [data-fx="shake"]');
  ok(await ed(() => window.__ed.P.effects[0].kind) === "shake" && await page.locator(".panel .fx-tiles").count() === 0, "«Заменить эффект…» → плитка: эффект меняется, снова видны ползунки");
  if (label !== "iphone") {   // на iPad с клавиатурой; на iPhone клавиатуры нет — не проверяем
    // стрелки клавиатуры: нажали на ползунок «Сила» — ↑ прибавляет шаг, ↓ убавляет, Shift — ×10, отмена работает
    const sil = page.locator('.panel input[aria-label="Сила"]'); await sil.scrollIntoViewIfNeeded(); const sb = await sil.boundingBox();
    await page.mouse.click(sb.x + sb.width * 0.5, sb.y + sb.height / 2);
    const a0 = await ed(() => window.__ed.P.effects[0].amount);
    for (let i = 0; i < 3; i++) await page.keyboard.press("ArrowUp");
    const a1 = await ed(() => window.__ed.P.effects[0].amount);
    await page.keyboard.press("ArrowDown"); await page.keyboard.press("Shift+ArrowUp");
    const a2 = await ed(() => window.__ed.P.effects[0].amount);
    const shown = await page.locator(".panel .kb-on").count();
    await page.click('[aria-label="Отменить"]'); const a3 = await ed(() => window.__ed.P.effects[0].amount);
    ok(Math.abs(a1 - a0 - 0.03) < 1e-6 && Math.abs(a2 - a1 - 0.09) < 1e-6 && shown === 1 && a3 < a2 - 1e-6 && a3 >= a0 - 1e-6, `ползунок стрелками: ${a0} → ↑↑↑ ${a1} → ↓ Shift+↑ ${a2}, синий кружок ${shown}, отмена → ${a3}`);
    await page.keyboard.press("Escape");
  }
  await page.locator('.panel input[aria-label="Сила"]').fill("1.2");
  await page.locator('.panel input[aria-label="Частота"]').fill("2");
  ok(await ed(() => window.__ed.job().effects[0].rate) === 2, "«Частота» эффекта ×2 уходит сборщику");
  const jf = await ed(() => window.__ed.job().effects);
  ok(jf?.length === 1 && jf[0].kind === "shake" && jf[0].amount === 1.2, "эффект и его сила уходят сборщику");
  await shot("7m-fx");
  await page.click("nav.ctxbar:not([hidden]) [data-tool=dup]");
  ok(await ed(() => window.__ed.P.effects.length) === 2, "«Копия» эффекта");
  await page.click('[data-tool="delete"]');
  ok(await ed(() => window.__ed.P.effects.length) === 1 && await page.locator(".fx-tiles [data-fx=leak]").count() === 1, "эффект удаляется, видно все эффекты");
  await page.locator(".tl-fx .fx").first().click();
  ok(await page.locator("nav.ctxbar:not([hidden]) [data-tool=f-edit]").count() === 1 && await page.locator("nav.ctxbar:not([hidden]) [data-tool=dup]").count() === 1, "выбран эффект: внизу его строка (Эффект, Копия)");
  await page.click("nav.ctxbar:not([hidden]) [data-tool=back]"); await page.click('[data-tool="fx"]');   // «‹» и «Эффекты» — снова список
  ok(await page.locator(".fx-tiles [data-fx=leak]:not(.on)").count() === 1, "«‹» и «Эффекты» — снова все эффекты");
  await page.click('.fx-tiles [data-fx="leak"]'); await ed(() => window.__ed.pause());
  await ed(() => window.__ed.seek(window.__ed.P.effects[1].start + 1)); await page.waitForTimeout(250);
  const bl = await page.evaluate(() => { const b = document.querySelector("canvas.blend:not([hidden])"); return b && getComputedStyle(b).mixBlendMode; });
  ok(bl === "screen", "«Блик» смешивается с видео (Осветление)");
  await shot("7n-leak");
  await ed(() => { window.__ed.P.effects.length = 0; window.__ed.layout(); window.__ed.seek(0); });
  // музыка и звуки
  await page.click('.panel-head >> text=Готово');
  await ed(() => window.__ed.seek(0));
  await tool("sound"); await page.click("text=Добавить музыку или звук здесь");
  await page.click(".sheet .item.snd >> text=Добавить");
  await page.waitForFunction(() => window.__ed.P.sounds.length === 1 && document.querySelector(".sn.sel"));
  ok(true, "музыка из «Для монтажа ПАК» встала на свою дорожку");
  await page.locator('input[aria-label="Громкость"]').fill("0.4"); await page.locator('input[aria-label="Плавное начало"]').fill("0.5");
  await page.click(".panel >> text=Приглушать, когда говорят");
  const sx = await ed(() => window.__ed.P.sounds[0]);
  ok(sx.volume === 0.4 && sx.fadeIn === 0.5 && sx.duck === true, "громкость, плавное начало и приглушение под голос настраиваются");
  const grs = await page.locator(".sn.sel .g.r").boundingBox();
  await page.mouse.move(grs.x + 5, grs.y + 10); await page.mouse.down(); await page.mouse.move(grs.x - 30, grs.y + 10, { steps: 4 }); await page.mouse.up();
  ok(await ed(() => window.__ed.P.sounds[0].end) < sx.end - 0.1, "звук обрезается за край");
  // ключи громкости: ◆ в начале, дальше громче — между ключами плавно
  await ed(() => window.__ed.seek(window.__ed.P.sounds[0].start + 0.2)); await page.click('[data-tool="key-add"]');
  await ed(() => window.__ed.seek(window.__ed.P.sounds[0].start + 1.2)); await page.waitForTimeout(100);
  await page.locator('.panel input[aria-label="Громкость"]').last().fill("1.5");
  const vk = await ed(() => window.__ed.P.sounds[0].keys);
  ok(vk?.length === 2 && Math.abs(vk[0].volume - 0.4) < 0.01 && Math.abs(vk[1].volume - 1.5) < 0.01 && await ed(() => window.__ed.job().sounds?.[0]?.keys?.length === 2), "громкость по ключам: 40 % → 150 %, уходит сборщику");
  await ed(() => window.__ed.seek(window.__ed.P.sounds[0].start)); await page.click(".play"); await page.waitForTimeout(700);
  ok(await ed(() => { const r = [...window.__ed.sndEls.values()][0]; return r && r.ok && !r.el.paused && r.el.currentTime > 0.15; }), "музыка играет вместе с видео в превью");
  await page.click(".play"); await page.waitForTimeout(150);
  ok(await ed(() => [...window.__ed.sndEls.values()][0].el.paused), "и останавливается вместе с ним");
  // «Звук отдельно»: звук клипа — своим отрезком на дорожке звуков, клип без звука; сдвиг, разрезать, удалить кусок
  await ed(() => window.__ed.seek(0.3)); await page.locator(".clip").first().click(); await page.click('[data-tool="extract"]');
  const ex = await ed(() => { const P = window.__ed.P, x = P.sounds.find((y) => y.media); return x && { x, mute: P.clips[0].mute, job: window.__ed.job().sounds.find((y) => y.media) }; });
  ok(ex && ex.mute && ex.x.media === (await ed(() => window.__ed.P.clips[0].media)) && ex.x.asVoice && ex.job && !ex.job.path, "звук отдельно: свой отрезок, клип без звука, в задании — media");
  await ed(() => window.__ed.seek(window.__ed.P.sounds.find((y) => y.media).start + 0.8)); await page.click('[data-tool="split"]');
  ok(await ed(() => window.__ed.P.sounds.filter((y) => y.media).length === 2 && Math.abs(window.__ed.P.sounds.filter((y) => y.media)[1].from - window.__ed.P.sounds.filter((y) => y.media)[0].from - 0.8) < 0.01), "звук разрезается в месте линии");
  await page.click('[data-tool="delete"]');
  ok(await ed(() => window.__ed.P.sounds.filter((y) => y.media).length === 1), "кусок звука удаляется");
  await page.click('[data-tool="undo"]'); await page.click('[data-tool="undo"]'); await page.click('[data-tool="undo"]');
  ok(await ed(() => !window.__ed.P.sounds.some((y) => y.media) && !window.__ed.P.clips[0].mute), "отмена возвращает звук в клип");
  await page.click(".panel >> text=Улучшить голос");
  ok(await ed(() => window.__ed.P.voice.denoise > 0 && window.__ed.P.voice.lufs === -14), "«Улучшить голос» одной кнопкой");
  await page.click(".panel >> text=Тонкая настройка"); await page.locator('input[aria-label="Убрать шум (фон, вентилятор)"]').fill("0.7");
  ok(await ed(() => window.__ed.P.voice.denoise) === 0.7, "тонкая настройка голоса");
  await shot("7k-sound");
  await page.click(".panel-head >> text=Готово");

  // воспроизведение через склейку
  await ed(() => window.__ed.seek(0));
  await page.click(".play"); await page.waitForTimeout(1500);
  const tp = await ed(() => window.__ed.t);
  ok(tp > 0.8 && tp < 2.5, `воспроизведение идёт (за 1,5 с ушло на ${tp.toFixed(2)} с)`);
  await page.waitForFunction(() => !window.__ed.playing, null, { timeout: 15000 });
  ok(Math.abs(await ed(() => window.__ed.t - window.__ed.total())) < 0.1, "доиграло до конца через склейки и остановилось");
  // полноэкранный просмотр
  if (await page.locator(".panel-head >> text=Готово").count()) await page.click(".panel-head >> text=Готово");
  const cw0 = (await page.locator(".view canvas").first().boundingBox()).height;
  await page.click(".full-btn"); await page.waitForTimeout(400);
  const cw1 = (await page.locator(".view canvas").first().boundingBox()).height;
  ok(await page.locator(".ed.full").count() === 1 && !(await page.locator(".tl").isVisible()) && (cw1 > cw0 * 1.1 || cw1 >= (page.viewportSize().height) * 0.9), `на весь экран: только видео, оно больше (${Math.round(cw0)} → ${Math.round(cw1)})`);
  await ed(() => window.__ed.seek(1)); await page.click(".fs-ctl .fs-play");
  ok(await page.waitForFunction(() => window.__ed.playing && window.__ed.t > 1.1, null, { timeout: 5000 }).then(() => true, () => false), "на весь экране видео играет");
  await page.mouse.click(10, 10); await page.waitForTimeout(150);   // кнопки ещё видны (прячутся через 2,5 с) — касание ставит паузу
  ok(!(await ed(() => window.__ed.playing)), "касание по видео — пауза");
  await shot("16-full");
  await page.click(".fs-ctl >> text=Свернуть"); await page.waitForTimeout(300);
  ok(await page.locator(".ed.full").count() === 0 && await page.locator(".tl").isVisible(), "«Свернуть» возвращает монтаж");
  await ed(() => window.__ed.seek(2)); await page.waitForTimeout(200);
  await shot("10-editor");

  // подготовка второго файла закончилась?
  await tool("media");
  await page.waitForSelector(".lib .item >> text=Съёмка 2.mov");
  await page.waitForFunction(() => [...document.querySelectorAll(".lib .item")].some((i) => i.textContent.includes("Съёмка 2") && i.querySelector(".badge.ok")), null, { timeout: 60000 });
  ok(true, "файл без копии: сборщик подготовил, копия скачалась");
  const disp = await page.evaluate(() => window.__fakeLog.find((l) => l.startsWith("dispatch prepare")));
  ok(/"file":"#[0-9a-f]{16}"/.test(disp) && !disp.includes("Съёмка"), "сборщику ушёл хеш имени, а не имя");
  await page.click('.sheet [aria-label="Закрыть"]');

  // экспорт
  await page.click(".bar .btn.primary");
  await page.waitForSelector(".spec");
  await shot("11-export");
  await page.click(".export .seg >> text=На это устройство");
  await page.click("text=Собрать видео");
  await page.waitForSelector(".step.now");
  await shot("12-export-progress");
  await page.waitForSelector("text=Сохранить в «Файлы»", { timeout: 60000 });
  ok(true, "«На это устройство»: готовое видео само скачалось из облака");
  await shot("13-export-done");
  await page.click("text=Сохранить в «Файлы»"); await page.waitForTimeout(400);
  ok(await page.evaluate(() => !Object.keys(window.__fakeFiles).some((k) => k.startsWith("10 бит/.studio/out/"))) && await page.locator("text=Видео сохранено на устройство").count() === 1, "после сохранения временная копия в облаке удалена");
  const job = await page.evaluate(async () => { const k = Object.keys(window.__fakeFiles).find((x) => /\/jobs\/e[^/]*\.json$/.test(x)); return JSON.parse(await window.__fakeFiles[k].text()); });
  const d2 = await page.evaluate(() => window.__fakeLog.find((l) => l.startsWith("dispatch export")));
  ok(job.deliver === "device", "сборщику передано: положить для устройства");
  ok(job.subs.transitions?.[0]?.kind === "black", "переход ушёл сборщику");
  ok(job.output.w === 2160 && job.output.h === 3840 && job.timeline.length === 2 && job.grade.exposure === 0.8 && Object.values(job.clips)[0].file.startsWith("#"), "проект для сборщика лёг в MEGA: 4K, клипы, цвет, имена хешем");
  ok(job.subs && job.subs.lines.length >= 2 && job.subs.lines[0].words[0].text && job.subs.style.font, "субтитры ушли сборщику вместе с проектом");
  ok(job.subs.fonts?.[0]?.path === "Для монтажа ПАК/Шрифты/Мой шрифт.ttf", "сборщику передан путь к своему шрифту в MEGA");
  ok(job.subs.lines.some((l) => l.style?.font === "Oswald") && job.subs.lines.some((l) => l.words.some((w) => w.style?.color === "#ff00aa")) && !job.subs.clouds?.length && job.scene?.elements?.some((e) => e.name === "Облако" && e.style.fill.type === "soft" && Math.abs(e.style.fill.a - 0.8) < 0.01), "свои настройки строк и слов и облако (графикой сцены) ушли сборщику");
  ok(job.subs.lines.some((l) => l.style?.layer === 1), "слой субтитра ушёл сборщику");
  ok(!job.overlays?.length && Object.values(job.scene?.paths || {}).includes("Для монтажа ПАК/Стикеры/Звезда.png") && job.scene.elements.some((e) => e.kind === "image" && e.under), "картинка ушла сборщику графикой (путь к картинке в MEGA)");
  ok(job.scene?.elements?.some((e) => e.kind === "title" && e.style.in === "type" && e.style.text.includes("\n")), "титр ушёл сборщику вместе со своим стилем (графикой сцены)");
  ok(job.audio.denoise === 0.7 && job.audio.comp > 0, "обработка голоса ушла сборщику");
  ok(job.sounds?.length === 1 && job.sounds[0].path === "Для монтажа ПАК/Музыка/Спокойная.webm" && job.sounds[0].volume === 0.4 && job.sounds[0].duck, "музыка ушла сборщику (путь в MEGA, громкость, приглушение)");
  ok(!job.subs.masks?.length && job.scene?.elements?.some((e) => e.kind === "vmask" && e.style.shape === "ellipse" && e.life.from.t === 0), "маска ушла сборщику графикой (маска видео)");
  ok(!d2.includes(job.name) && !d2.includes("clips"), "в GitHub ушёл только номер задания");
  await page.click('.sheet [aria-label="Закрыть"]');

  // проект в облаке: уходит сам, новая версия «из чата» подтягивается
  await ed(() => window.__ed.push()); await page.waitForTimeout(300);
  const pid = await ed(() => window.__ed.P.id);
  ok(await page.evaluate((id) => !!window.__fakeFiles["10 бит/.studio/projects/" + id + ".json"], pid), "версия владельца сама сохраняется в MEGA, в папку приложения");
  await page.evaluate(async (id) => { const k = "10 бит/.studio/projects/" + id + ".json", p = JSON.parse(await window.__fakeFiles[k].text()); p.name = "Правка из чата"; p.by = "claude"; p.updated = Date.now() + 5000; p.grade.contrast = 0.33; await window.__fakeCloud.putText("10 бит/.studio/from-chat", id + ".json", JSON.stringify(p)); }, pid);
  await ed(() => window.__ed.checkRemote()); await page.waitForTimeout(400);
  ok(await ed(() => window.__ed.P.name) === "Правка из чата" && await ed(() => window.__ed.P.grade.contrast) === 0.33 && (await page.locator(".bar .title").textContent()) === "Правка из чата", "открытый проект обновился версией из чата");
  await page.evaluate(() => window.__fakeCloud.putText("10 бит/.studio/from-chat", "mchat1.json", JSON.stringify({ id: "mchat1", name: "Ролик от Claude", by: "claude", created: 1, updated: Date.now(), format: "9:16", clips: [], media: {}, grade: {}, volume: 1, words: {}, clouds: [] })));

  // назад и снова открыть — проект сохранился
  await page.click(".bar .link");
  await page.waitForSelector(".card:not(.new)");
  await page.waitForSelector(".newtag", { timeout: 10000 });
  ok((await page.locator(".card >> text=Ролик от Claude").count()) === 1, "проект, положенный чатом, появился на главном экране с пометкой");
  await shot("14-home-projects");
  // удаление в приложении не трогает файл чата, и проект сам не возвращается
  await page.locator(".card", { hasText: "Ролик от Claude" }).locator(".del").click(); await page.click(".sheet .btn.danger"); await page.waitForTimeout(400);
  ok(await page.evaluate(() => !!window.__fakeFiles["10 бит/.studio/from-chat/mchat1.json"]) && !(await page.locator(".card >> text=Ролик от Claude").count()), "удаление проекта в приложении не удаляет файл чата");
  await page.reload(); await page.waitForSelector(".card:not(.new)"); await page.waitForTimeout(1200);
  ok(!(await page.locator(".card >> text=Ролик от Claude").count()), "удалённый проект сам не возвращается из облака");
  await page.click(".card >> text=Правка из чата");
  await page.waitForFunction(() => window.__ed && window.__ed.P.clips.length === 2);
  await page.waitForFunction(() => { const c = document.querySelector(".view canvas"), g = c.getContext("webgl"), b = new Uint8Array(4); g.readPixels(c.width >> 1, c.height >> 1, 1, 1, g.RGBA, g.UNSIGNED_BYTE, b); return b[0] + b[1] + b[2] > 30; });
  ok(true, "после перезапуска проект и превью на месте");
  // быстрый монтаж в новом проекте: добавить видео → одна кнопка
  await page.click(".bar .link"); await page.waitForSelector(".card.new"); await page.click(".card.new");
  await page.click(".empty .btn"); await page.waitForSelector(".lib .item >> text=Съёмка 1.mov");
  await page.click(".lib .item >> text=Съёмка 1.mov"); await page.waitForSelector(".lib .badge.on"); await page.click(".lib-foot .btn");
  await page.waitForSelector(".panel >> text=Сделать монтаж");
  ok(true, "после первого видео сразу открылся «Быстрый монтаж»");
  await shot("15-quick");
  await page.click(".panel >> text=Сделать монтаж");
  await page.waitForFunction(() => window.__ed.P.subs && window.__ed.P.voice?.denoise > 0, null, { timeout: 15000 });
  ok(await ed(() => window.__ed.P.clips[0].in > 0.1 && !window.__ed.P.look?.id && window.__ed.lines.length > 0), "быстрый монтаж: паузы обрезаны, субтитры, голос — одной кнопкой; цвет «Не менять» (решение владельца)");
  await page.click('[aria-label="Отменить"]');
  ok(await ed(() => !window.__ed.P.subs && window.__ed.P.clips[0].in === 0), "и отменяется одной стрелкой");
  // «Мои видео»: × — сразу пропадает (оригинал в MEGA остаётся); удалить из MEGA — в окне «Из MEGA»; «Очистить» — весь список
  await tool("media"); await page.waitForSelector(".lib .item >> text=Съёмка 1.mov");
  await page.click('.lib .item-x[aria-label="Убрать Съёмка 1.mov"]');
  ok(await page.evaluate(() => ![...document.querySelectorAll(".lib .item")].some((i) => i.textContent.includes("Съёмка 1"))), "× в «Моих видео»: пропало сразу");
  await page.waitForTimeout(600);
  ok(await page.evaluate(() => ![...document.querySelectorAll(".lib .item")].some((i) => i.textContent.includes("Съёмка 1")) && Object.keys(window.__fakeFiles).some((k) => k === "Исходники/Съёмка 1.mov")), "и не вернулось; оригинал в MEGA остался");
  await shot("5b-clean");
  await page.click(".lib [data-from-mega]"); await page.waitForSelector('.mega .item-x[aria-label="Удалить из MEGA Съёмка 1.mov"]');
  await page.click('.mega .item-x[aria-label="Удалить из MEGA Съёмка 1.mov"]');
  await page.waitForSelector(".sheet >> text=Удалить из MEGA?", { timeout: 5000 });
  ok(await page.locator(".sheet p >> text=/Видео есть в проектах/").count() > 0, "перед удалением из MEGA предупреждает, что видео есть в проектах");
  await page.click(".sheet .btn.danger >> text=Удалить"); await page.waitForTimeout(100);
  ok(await page.evaluate(() => ![...document.querySelectorAll(".mega .item")].some((i) => i.textContent.includes("Съёмка 1"))), "удаление из MEGA: пропало из списка сразу");
  await page.waitForFunction(() => window.__fakeLog.some((l) => l.startsWith("trash Исходники/Съёмка 1")), null, { timeout: 10000 });
  ok(await page.evaluate(() => !Object.keys(window.__fakeFiles).some((k) => k === "Исходники/Съёмка 1.mov")), "файл ушёл в Корзину MEGA");
  await page.click('.sheet:has(.mega) [aria-label="Закрыть"]'); await page.waitForSelector(".mega", { state: "detached" });   // закрыли «Из MEGA»
  await page.click('.lib [data-clean="all"]'); await page.click(".sheet .btn.danger >> text=Очистить");
  await page.waitForSelector(".lib >> text=Здесь будут видео", { timeout: 5000 });
  ok(true, "«Очистить»: «Мои видео» пусты сразу");
  while (await page.locator('.sheet [aria-label="Закрыть"]').count()) { await page.locator('.sheet [aria-label="Закрыть"]').last().click(); await page.waitForTimeout(300); }
  ok(errors.length === 0, "нет ошибок в консоли" + (errors.length ? ": " + errors.slice(0, 5).join(" | ") : ""));
  await ctx.close();
}
{
  const page = await browser.newPage(); await page.goto(URL0);
  ok(await page.evaluate(async () => typeof (await import("./vendor/mega.mjs")).Storage === "function"), "библиотека MEGA загружается в браузере");
  await page.close();
}
const only = process.env.ONLY;   // ONLY=iphone — одно устройство
if (!only || only === "ipad") await run("ipad", { width: 1180, height: 820 }, 2);
if (!only || only === "iphone") await run("iphone", { width: 390, height: 844 }, 2);
if (!only || only === "ipad-portrait") await run("ipad-portrait", { width: 820, height: 1180 }, 1);
await browser.close();
console.log(failed ? `НЕ ПРОШЛО: ${failed}` : "всё прошло");
process.exit(failed ? 1 : 0);
