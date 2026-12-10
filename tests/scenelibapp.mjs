// Библиотека приёмов в приложении: меню «Графика» с живыми плитками, вставка в месте линии с привязкой к слову,
// поля приёма в «Свойствах». Запуск: node tests/scenelibapp.mjs (сервер tests/serve.py 8765)
import fs from "fs";
import { browser, openApp, parity } from "./sceneapp.mjs";
let failed = 0;
const ok = (c, name) => { console.log((c ? "  ✓ " : "  ✗ ") + name); if (!c) failed++; };
const br = await browser();
async function run(label, viewport, scale) {
  console.log(label);
  const { ctx, page, errors, ed } = await openApp(br, viewport, scale);
  await ed(() => { const P = window.__ed.P, k = P.clips[0].media; P.words = { [k]: Array.from({ length: 14 }, (_, i) => ({ text: "слово" + i, start: 0.3 + i * 0.5, end: 0.7 + i * 0.5 })) }; window.__ed.pause(); window.__ed.seek(2.4); });
  await page.locator("nav.tools:not([hidden]) [data-tool=scene]").click(); await page.waitForTimeout(600);
  const tiles = await page.locator(".panel .sc-lib [data-comp]").count();
  const inked = await ed(() => { let n = 0; for (const c of document.querySelectorAll(".panel .sc-lib canvas")) { const d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data; for (let i = 3; i < d.length; i += 4) if (d[i] > 0) n++; } return n; });
  ok(tiles >= 8 && inked > 100, `меню «Графика»: ${tiles} приёмов, плитки живые (${inked} точек)`);
  await page.waitForSelector('.panel [data-comp="lib:Плашка чата.json"]', { timeout: 5000 }).catch(() => {});
  const lt = await page.locator('.panel [data-comp="lib:Плашка чата.json"]').textContent().catch(() => "");
  ok(lt.includes("Плашка чата") && lt.includes("⚠"), "приём из MEGA «.studio/lib» в меню; неизвестный вид помечен ⚠ (" + lt.trim() + ")");
  await page.screenshot({ path: `tests/shots/scene-lib-${label}.png` });
  await page.locator('.panel [data-comp="card-shine"]').click(); await page.waitForTimeout(300);
  const root = await ed(() => window.__ed.P.scene.elements[0]);
  ok(root.comp?.id === "card-shine" && root.life.from.w && Math.abs(root.life.from.w[1] - 2.3) < 0.01, "вставка: привязка к слову под линией " + JSON.stringify(root.life.from));
  ok(await ed(() => window.__ed.scSel) === root.id, "вставленный приём выбран");
  // поля приёма в «Свойствах»: текст и цвет карточки
  await page.locator("nav.ctxbar:not([hidden]) [data-tool=sc-edit]").click(); await page.waitForTimeout(200);
  await page.locator('.panel textarea[data-field="title"]').fill("Новый заголовок"); await page.waitForTimeout(150);
  const tx = await ed(() => window.__ed.P.scene.elements.find((e) => e.kind === "text").style.text);
  ok(tx === "Новый заголовок", "поле приёма «Текст» меняет текст внутри карточки");
  await page.screenshot({ path: `tests/shots/scene-comp-${label}.png` });
  await page.locator('.panel [data-sc-lib]').click(); await page.waitForTimeout(400);
  ok(await ed(async () => { const { cloud, PATHS } = await import("/app/js/cloud.js"); return ((await cloud.list(PATHS.lib)) || []).length; }) === 2, "«В библиотеку MEGA»: файл приёма сохранён");
  // вырезали начало клипа — приём поехал за словом
  await ed(() => { const c = window.__ed.P.clips[0]; c.in += 1; window.__ed.layout(); });
  const t1 = await ed(() => window.__ed.job().scene.elements[0].life.from.t);
  ok(Math.abs(t1 - 1.4) < 0.05, "вырезали 1 с в начале — приём на 1 с раньше (" + t1 + ")");
  await ed(() => { const c = window.__ed.P.clips[0]; c.in -= 1; window.__ed.layout(); });
  // все встроенные приёмы сразу (каждый — в свои 3 с по очереди): превью = сборщик
  await ed((lib) => { const P = window.__ed.P; P.scene = { v: 1, elements: [], anims: [] }; window.__ed.layout(); }, null);
  for (const [i, id] of ["card-shine", "card-blinds", "ring-word", "checklist", "plate", "blur-title", "arrow"].entries()) {
    await ed(([i]) => window.__ed.seek(0.02 + i * 1.1), [i]);
    await page.locator("nav.tools:not([hidden]) [data-tool=scene], nav.ctxbar:not([hidden]) [data-tool=back]").first().click(); await page.waitForTimeout(100);
    if (!(await page.locator(".panel .sc-lib").count())) { await page.locator("nav.tools:not([hidden]) [data-tool=scene]").click(); await page.waitForTimeout(150); }
    await page.locator(`.panel [data-comp="${id}"]`).click(); await page.waitForTimeout(100);
  }
  await page.locator("nav.ctxbar:not([hidden]) [data-tool=back]").click();
  for (const t of [1.5, 3.3, 6.6]) { const r = await parity(ed, t); ok(r.mean < 1.5 && r.share < 0.008, `приёмы: сборщик = превью в ${t} с — ${r.mean.toFixed(2)}/255, ${(r.share * 100).toFixed(2)} % (${r.w}×${r.h})`); }
  await ed(() => window.__ed.seek(3.3)); await page.waitForTimeout(300);
  await page.screenshot({ path: `tests/shots/scene-comps-${label}.png` });
  // 4.4: готовый кусок — значок, «Кусок», рецепт, заявка на пересборку в MEGA to-chat
  await ed(() => { const E = window.__ed; E.P.scene = { v: 1, elements: [], anims: [] }; E.P.clips[0].baked = { by: "Монтаж", recipe: "карточка с отражением, 3D-поворот" }; E.layout(); });
  await page.locator("nav.ctxbar:not([hidden]) [data-tool=back]").first().click().catch(() => {});
  await page.locator(".clip.baked").first().click(); await page.waitForTimeout(200);
  ok(await page.locator("nav.clipbar:not([hidden]) [data-tool=baked]:not([hidden])").count() === 1, "у готового куска на дорожке — значок ⚙ и кнопка «Кусок»");
  await page.locator("nav.clipbar:not([hidden]) [data-tool=baked]").click(); await page.waitForTimeout(200);
  ok((await page.locator(".panel .baked-recipe").textContent()).includes("3D-поворот"), "панель куска: рецепт");
  await page.locator(".panel [data-rebuild]").click(); await page.waitForTimeout(400);
  const req = await ed(async () => { const { cloud, PATHS } = await import("/app/js/cloud.js"); const f = ((await cloud.list(PATHS.toChat)) || [])[0]; return f ? JSON.parse(await cloud.getText(PATHS.toChat, f.name)) : null; });
  ok(req && req.kind === "rebuild" && req.recipe.includes("3D") && req.target.kind === "clip", "«Пересобрать»: заявка чату в MEGA «.studio/to-chat»");
  await page.screenshot({ path: `tests/shots/scene-baked-${label}.png` });
  // 5.2: проверка сцены в приложении — ⚠ на полоске, замечание в панели
  await ed(() => { const E = window.__ed; E.P.scene = { v: 1, elements: [{ id: "g", kind: "group", life: { from: { t: 0 }, to: { t: 3 } }, box: { x: 0.5, y: 0.5, w: 0.5, h: 0.2 } }, { id: "z", parent: "g", kind: "sparkle" }, { id: "r", parent: "g", kind: "shape", box: { x: 0.25, y: 0.1, w: 0.5, h: 0.2 } }], anims: [] }; E.layout(); E.seek(1); });
  await page.waitForTimeout(300);
  ok((await page.locator(".tl-sc .sc").first().textContent()).includes("⚠"), "⚠ на полоске элемента с неподдержанным");
  const [gx, gy] = await ed(() => { const r = document.querySelector("canvas.over").getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; });
  await page.touchscreen.tap(gx, gy); await page.waitForTimeout(200);
  await page.locator("nav.ctxbar:not([hidden]) [data-tool=sc-edit]").click(); await page.waitForTimeout(200);
  ok((await page.locator(".panel .sc-issues").textContent()).includes("sparkle"), "в «Свойствах» — что именно не поддержано");
  // 6.6b: у картинки графики — маска и хромакей в «Свойствах»
  await ed(() => { const E = window.__ed; E.P.images.k1 = { name: "Звезда.png", w: 300, h: 200, path: "Для монтажа ПАК/Стикеры/Звезда.png" }; E.P.scene = { v: 1, elements: [{ id: "im", kind: "image", life: { from: { t: 0 }, to: { t: 3 } }, box: { x: 0.5, y: 0.5, w: 0.6, h: 0.3 }, style: { src: "k1", fit: "fill" } }], anims: [] }; E.layout(); E.seek(1); });
  await page.waitForTimeout(300);
  const [ix, iy] = await ed(() => { const r = document.querySelector("canvas.over").getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; });
  await page.touchscreen.tap(ix, iy); await page.waitForTimeout(200);
  await page.locator("nav.ctxbar:not([hidden]) [data-tool=sc-edit]").click(); await page.waitForTimeout(200);
  await page.locator('.panel [data-sc-mask="ellipse"]').click(); await page.waitForTimeout(150);
  await page.locator('.panel input[aria-label="Растушёвка"]').fill("0.3"); await page.waitForTimeout(100);
  await page.locator('.panel [data-sc-chroma]').click(); await page.waitForTimeout(150);
  const st = await ed(() => window.__ed.P.scene.elements[0].style);
  ok(st.mask?.shape === "ellipse" && Math.abs(st.mask.feather - 0.3) < 0.01 && st.chroma?.sim > 0, "картинка графики: маска с растушёвкой и хромакей из «Свойств»");
  ok(!errors.length, "без ошибок " + errors.join("; "));
  await ctx.close();
}
fs.mkdirSync("tests/shots", { recursive: true });
const only = process.env.ONLY;
if (!only || only === "ipad") await run("ipad", { width: 1180, height: 820 }, 2);
if (!only || only === "iphone") await run("iphone", { width: 390, height: 844 }, 2);
await br.close();
console.log(failed ? "библиотека: ошибок " + failed : "библиотека: всё верно");
process.exit(failed ? 1 : 0);
