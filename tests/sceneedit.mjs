// Ручная правка графики сцены в приложении: выбор касанием (группа → глубже), рамка, тянуть, ручки размера и поворота,
// два пальца; анимации едут вместе с элементом; отмена одним шагом. Запуск: node tests/sceneedit.mjs (сервер tests/serve.py 8765)
import fs from "fs";
import { browser, openApp } from "./sceneapp.mjs";
let failed = 0;
const ok = (c, name) => { console.log((c ? "  ✓ " : "  ✗ ") + name); if (!c) failed++; };
const near = (a, b, d = 0.01) => Math.abs(a - b) <= d;
const br = await browser();
async function run(label, viewport, scale) {
  console.log(label);
  const { ctx, page, errors, ed, at } = await openApp(br, viewport, scale);
  const SC = { v: 1, elements: [
    { id: "g", kind: "group", box: { x: 0.5, y: 0.4, w: 0.6, h: 0.3 } },
    { id: "a", parent: "g", kind: "shape", box: { x: 0.15, y: 0.15, w: 0.2, h: 0.1 }, style: { fill: "#ff0000" } },
    { id: "b", parent: "g", kind: "shape", box: { x: 0.45, y: 0.15, w: 0.2, h: 0.1 }, style: { fill: "#0000ff" } }],
    anims: [{ id: "m", target: "a", prop: "x", from: 0.05, to: 0.15, at: { t: 0 }, dur: 0.5 }] };
  const cid = await ed(() => window.__ed.P.clips[0].id);
  SC.elements[0].life = { from: { c: cid }, to: { c: cid, edge: "end", d: -4 } };
  await ed((sc) => { const E = window.__ed; E.P.scene = sc; E.pause(); E.layout(); E.seek(2); }, SC);
  await page.waitForTimeout(300);
  const tap = async (fx, fy) => { const [x, y] = await at(fx, fy); await page.touchscreen.tap(x, y); await page.waitForTimeout(250); };
  await tap(0.35, 0.4);   // по красному
  ok(await ed(() => window.__ed.scSel) === "g", "первое касание — группа");
  ok(await page.locator(".scgz:not([hidden])").count() === 1 && await page.locator("nav.ctxbar:not([hidden])").count() === 1, "рамка и строка объекта видны");
  await tap(0.35, 0.4);
  ok(await ed(() => window.__ed.scSel) === "a", "повторное — сам элемент внутри группы");
  // тянуть мышью на 0,1 ширины кадра
  const [x0, y0] = await at(0.35, 0.4), [x1] = await at(0.45, 0.4);
  await page.mouse.move(x0, y0); await page.mouse.down(); await page.mouse.move((x0 + x1) / 2, y0, { steps: 3 }); await page.mouse.move(x1, y0, { steps: 3 }); await page.mouse.up();
  await page.waitForTimeout(200);
  let s = await ed(() => { const sc = window.__ed.P.scene; return { x: sc.elements[1].box.x, f: sc.anims[0].from, t: sc.anims[0].to }; });
  ok(near(s.x, 0.25) && near(s.f, 0.15) && near(s.t, 0.25), "тянуть: элемент и его анимация сдвинулись вместе " + JSON.stringify(s));
  await page.click('[aria-label="Отменить"]'); await page.waitForTimeout(200);
  s = await ed(() => { const sc = window.__ed.P.scene; return { x: sc.elements[1].box.x, f: sc.anims[0].from }; });
  ok(near(s.x, 0.15) && near(s.f, 0.05), "отмена одним шагом");
  // ручка размера: от центра вдвое дальше
  await ed(() => window.__ed.seek(2.01)); await page.waitForTimeout(200);
  const hz = await page.locator(".scgz .sh-sz").boundingBox(), [cx, cy] = await at(0.35, 0.4);
  const hx = hz.x + hz.width / 2, hy = hz.y + hz.height / 2;
  await page.mouse.move(hx, hy); await page.mouse.down(); await page.mouse.move(cx + (hx - cx) * 1.5, cy + (hy - cy) * 1.5, { steps: 3 }); await page.mouse.move(cx + (hx - cx) * 2, cy + (hy - cy) * 2, { steps: 3 }); await page.mouse.up();
  s = await ed(() => window.__ed.P.scene.elements[1].style.scale);
  const px = await ed(() => { const c = document.querySelector("canvas.over"); return [...c.getContext("2d").getImageData(Math.round(c.width * 0.35), Math.round(c.height * 0.48), 1, 1).data]; });
  ok(near(s, 2, 0.08) && px[0] > 200 && px[2] < 60, "ручка ⤡: размер ×2 (" + s + ") — и на картинке " + px);
  // ручка поворота: на четверть оборота по часовой
  const hr = await page.locator(".scgz .sh-rot").boundingBox(), rx = hr.x + hr.width / 2, ry = hr.y + hr.height / 2, R = Math.hypot(rx - cx, ry - cy);
  await page.mouse.move(rx, ry); await page.mouse.down(); await page.mouse.move(cx + R * 0.7, cy - R * 0.7, { steps: 3 }); await page.mouse.move(cx + R, cy, { steps: 3 }); await page.mouse.up();
  s = await ed(() => window.__ed.P.scene.elements[1].style.rot);
  ok(near(s, 90, 1), "ручка ⟳: поворот 90° (" + s + ")");
  // два пальца (синтетические касания): развести вдвое — размер ещё ×2
  const sc0 = await ed(() => window.__ed.P.scene.elements[1].style.scale), [ax, ay] = await at(0.33, 0.4), [bx, by] = await at(0.37, 0.4);
  await ed(([ax, ay, bx, by]) => {
    const c = document.querySelector("canvas:not(.over)") || document.querySelector("canvas"), cv = [...document.querySelectorAll("canvas")].find((x) => x.getBoundingClientRect().width > 100 && getComputedStyle(x).pointerEvents !== "none");
    const fire = (type, id, x, y) => cv.dispatchEvent(new PointerEvent(type, { pointerId: id, clientX: x, clientY: y, bubbles: true, pointerType: "touch", isPrimary: id === 11 }));
    const mx = (ax + bx) / 2, d = (bx - ax) / 2;
    fire("pointerdown", 11, ax, ay); fire("pointerdown", 12, bx, by);
    for (const k of [1.5, 2]) { fire("pointermove", 11, mx - d * k, ay); fire("pointermove", 12, mx + d * k, by); }
    fire("pointerup", 11, mx - d * 2, ay); fire("pointerup", 12, mx + d * 2, by);
  }, [ax, ay, bx, by]);
  s = await ed(() => window.__ed.P.scene.elements[1].style.scale);
  ok(near(s / sc0, 2, 0.08), `два пальца: размер ×2 (${sc0} → ${s})`);
  await ed(() => window.__ed.seek(2.01)); await page.waitForTimeout(300);
  await page.screenshot({ path: `tests/shots/scene-edit-${label}.png` });
  // панель «Свойства»: фигура → круг, прозрачность; «Копия»; удалить
  await page.locator("nav.ctxbar:not([hidden]) [data-tool=sc-edit]").click(); await page.waitForTimeout(200);
  await page.locator(".panel .seg button >> text=Круг").click();
  await page.locator('.panel input[aria-label="Прозрачность"]').fill("0.5");
  s = await ed(() => window.__ed.P.scene.elements[1].style);
  ok(s.shape === "ellipse" && Math.abs(s.opacity - 0.5) < 0.01, "панель: фигура «Круг», прозрачность 50 %");
  await page.screenshot({ path: `tests/shots/scene-panel-${label}.png` });
  await page.locator("nav.ctxbar:not([hidden]) [data-tool=dup]").click(); await page.waitForTimeout(200);
  const n1 = await ed(() => ({ n: window.__ed.P.scene.elements.length, a: window.__ed.P.scene.anims.length, sel: window.__ed.scSel }));
  ok(n1.n === 4 && n1.a === 2 && n1.sel !== "a", "«Копия»: элемент и его анимация, выбрана копия");
  await page.locator('[aria-label="Удалить"]').first().click(); await page.waitForTimeout(200);
  ok(await ed(() => window.__ed.P.scene.elements.length) === 3, "удалить выбранный");
  await tap(0.35, 0.4); await tap(0.35, 0.4);
  // дорожка «Графика»: полоска группы тянется на 1 с — опора (клип) та же, меняется сдвиг d
  const pps = await ed(() => window.__ed.pps), bar = await page.locator(".tl-sc .sc").first().boundingBox();
  ok(await page.locator(".tl-sc .sc").count() === 1, "на дорожке «Графика» — одна полоска (дети живут с группой)");
  const drag = async (x, y, dx) => { await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x + dx / 2, y, { steps: 3 }); await page.mouse.move(x + dx, y, { steps: 3 }); await page.mouse.up(); await page.waitForTimeout(150); };
  await drag(bar.x + bar.width / 2, bar.y + bar.height / 2, pps);
  let lf = await ed(() => window.__ed.P.scene.elements[0].life);
  ok(lf.from.c && Math.abs(lf.from.d - 1) < 0.08, "полоска сдвинута на 1 с: опора — клип, сдвиг " + JSON.stringify(lf.from));
  // полоски анимаций выбранного элемента: правый край — длительность
  await ed(() => window.__ed.seek(1.5)); await tap(0.35, 0.4); await tap(0.35, 0.4);
  const sa = await ed(() => [window.__ed.scSel, document.querySelectorAll(".tl-sca .sca").length, window.__ed.P.scene.anims.map((a) => a.target).join()]);
  ok(sa[0] === "a" && sa[1] === 1, "под ней — полоска анимации выбранного элемента " + sa[1]);
  await page.locator(".tl-sca .sca").first().click(); await page.waitForTimeout(150);
  const ab = await page.locator(".tl-sca .sca.sel .g.r").boundingBox();
  await drag(ab.x + ab.width / 2, ab.y + ab.height / 2, pps * 0.5);
  const dur = await ed(() => window.__ed.P.scene.anims[0].dur);
  ok(Math.abs(dur - 1) < 0.08, "край полоски анимации: длительность 0,5 → " + dur);
  await page.screenshot({ path: `tests/shots/scene-track-${label}.png` });
  // панель «Анимация»: кривая, готовая анимация в месте линии
  await ed(() => window.__ed.seek(1.6)); await page.waitForTimeout(150);
  await page.locator("nav.ctxbar:not([hidden]) [data-tool=sc-anim]").click(); await page.waitForTimeout(200);
  await page.locator(".panel .sc-anims button").first().click(); await page.waitForTimeout(150);
  await page.locator('.panel .sc-ease [data-ease="back"]').click(); await page.waitForTimeout(150);
  ok(await ed(() => window.__ed.P.scene.anims[0].ease) === "back.out", "кривая «С заходом»: back.out");
  await ed(() => window.__ed.seek(1.6)); await page.waitForTimeout(150);
  await page.locator('.panel [data-preset="pop"]').click(); await page.waitForTimeout(150);
  const pa = await ed(() => window.__ed.P.scene.anims.at(-1));
  ok(pa.prop === "scale" && pa.target === "a" && pa.from === 0 && Math.abs((pa.at.t ?? 0) + (pa.at.d || 0) - 1.6) < 0.05, "готовая «Прыжок» в месте линии " + JSON.stringify(pa.at));
  await page.screenshot({ path: `tests/shots/scene-anim-${label}.png` });
  // 2.6: в «Мои», копировать/вставить клавишами, добавить новое из «Графики»
  await page.locator("nav.ctxbar:not([hidden]) [data-tool=sc-edit]").click(); await page.waitForTimeout(150);
  await page.locator(".panel [data-sc-mine]").click(); await page.waitForTimeout(150);
  const n0 = await ed(() => window.__ed.P.scene.elements.length);
  await page.keyboard.press("Control+c"); await ed(() => window.__ed.seek(5)); await page.keyboard.press("Control+v"); await page.waitForTimeout(200);
  const pv = await ed(() => ({ n: window.__ed.P.scene.elements.length, el: window.__ed.P.scene.elements.at(-1) }));
  ok(pv.n === n0 + 1 && pv.el.life.from.c && Math.abs(pv.el.life.from.d - 5) < 0.05, "Ctrl+C / Ctrl+V: вставлено в месте линии, привязано к клипу " + JSON.stringify(pv.el.life.from));
  await page.locator("nav.ctxbar:not([hidden]) [data-tool=back]").click(); await page.waitForTimeout(150);
  await page.locator("nav.tools:not([hidden]) [data-tool=scene]").click(); await page.waitForTimeout(200);
  ok(await page.locator(".panel [data-sc-mine-use]").count() === 1, "«Мои»: сохранённое видно в «Графике»");
  // один «Текст» (решение владельца 12-28): «Графика → Текст» ставит тот же титр, что вкладка «Текст»
  await page.locator('.panel [data-sc-new="text"]').click(); await page.waitForTimeout(200);
  const tt = await ed(() => window.__ed.P.scene.elements.at(-1));
  ok(tt.kind === "title" && await ed(() => window.__ed.scSel) === tt.id, "«Текст» из «Графики» — тот же титр, что вкладка «Текст»");
  await page.locator(".panel textarea").first().evaluate((e) => e.blur()); await page.keyboard.press("Delete"); await page.waitForTimeout(150);
  // текст-элемент сцены (так пишет чат) по-прежнему правится
  await ed(() => window.__ed.scNew("text")); await page.waitForTimeout(200);
  const nt = await ed(() => window.__ed.P.scene.elements.at(-1));
  ok(nt.kind === "text" && await ed(() => window.__ed.scSel) === nt.id, "текст-элемент сцены (от чата): добавлен и выбран");
  await page.locator(".panel textarea.sc-text").fill("Привет"); await page.waitForTimeout(150);
  ok(await ed(() => window.__ed.P.scene.elements.at(-1).style.text) === "Привет", "текст правится в панели");
  await page.screenshot({ path: `tests/shots/scene-add-${label}.png` });
  await page.locator(".panel textarea.sc-text").evaluate((e) => e.blur()); await page.keyboard.press("Delete"); await page.waitForTimeout(150);
  ok(await ed(() => window.__ed.P.scene.elements.length) === n0 + 1, "Delete удаляет выбранный элемент");
  await tap(0.35, 0.4);
  // касание мимо — выбор снят
  await tap(0.5, 0.9);
  ok(await ed(() => window.__ed.scSel) === null, "касание мимо снимает выбор");
  ok(!errors.length, "без ошибок " + errors.join("; "));
  await ctx.close();
}
fs.mkdirSync("tests/shots", { recursive: true });
const only = process.env.ONLY;
if (!only || only === "ipad") await run("ipad", { width: 1180, height: 820 }, 2);
if (!only || only === "iphone") await run("iphone", { width: 390, height: 844 }, 2);
await br.close();
console.log(failed ? "правка сцены: ошибок " + failed : "правка сцены: всё верно");
process.exit(failed ? 1 : 0);
