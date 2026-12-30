// «Вырезать человека», «Смена фона на ударе», «Размыть фон» в приложении (iPad и iPhone). node tests/personapp.mjs
import { browser, openApp } from "./sceneapp.mjs";
let failed = 0;
const ok = (c, name) => { console.log((c ? "  ✓ " : "  ✗ ") + name); if (!c) failed++; };
const br = await browser();
for (const [label, vp, mob] of [["ipad", { width: 1180, height: 820 }, false], ["iphone", { width: 390, height: 844 }, true]]) {
  if (process.env.ONLY && process.env.ONLY !== label) continue;
  console.log(label);
  const { page, errors, ed } = await openApp(br, vp, 1, { mobile: mob });
  const cuts = () => ed(() => (window.__ed.P.scene?.elements || []).filter((e) => e.kind === "video" && e.style?.cut).map((e) => ({ src: e.style.src, from: e.style.from, life: e.life })));
  await page.locator(".clip").first().click(); await page.waitForTimeout(200);
  const b = page.locator("[data-tool=cutout]:visible").first();
  if (!(await b.isVisible())) await page.locator(".clipbar").evaluate((n) => (n.scrollLeft = 400));
  await b.click(); await page.waitForTimeout(400);
  const c1 = await cuts();
  ok(c1.length === 1 && c1[0].life.from.c && c1[0].life.to.edge === "end", "клип → «Вырезать человека»: слой человека поверх клипа, время — от клипа " + JSON.stringify(c1[0]));
  let pex = null;
  for (let i = 0; i < 120 && !(pex && pex.matte); i++) { await page.waitForTimeout(300); await ed(() => window.__ed.seek(1)); pex = await ed(() => window.__pex); }
  ok(pex && pex.cuts === 1 && pex.matte, "сборщик вырезал человека (job person) — превью рисует слой с маской " + JSON.stringify(pex));
  const j = await ed(() => window.__ed.job());
  ok((j.scene?.elements || []).some((e) => e.style?.cut === "person") && (j.scene?.videos || []).length >= 1, "в задании сборщику — графика style.cut и её видео");
  // Размыть фон
  for (let i = 0; i < 3 && await ed(() => document.querySelector(".clipbar").hidden); i++) { await page.locator(".tools:visible [data-tool=back], .ctxbar:visible [data-tool=back]").first().click().catch(() => {}); await page.waitForTimeout(200); await page.locator(".clip").first().click(); await page.waitForTimeout(300); }
  await ed(() => document.querySelector(".clipbar [data-tool=person]").click());
  await page.waitForTimeout(300);
  const r = page.locator(".sliders input[type=range]").first();
  await r.evaluate((n) => { n.value = 0.6; n.dispatchEvent(new Event("input", { bubbles: true })); n.dispatchEvent(new Event("change", { bubbles: true })); });
  await page.waitForTimeout(500); await ed(() => window.__ed.seek(1.2)); await page.waitForTimeout(300);
  const j2 = await ed(() => window.__ed.job()), p2 = await ed(() => window.__pex);
  ok(j2.timeline.some((s) => s.pbg && s.pbg.blur > 0.5) && p2.pbg, "«Размыть фон»: превью размывает по маске, в задании pbg " + JSON.stringify({ pbg: j2.timeline.map((s) => s.pbg), p2 }));
  await page.screenshot({ path: `tests/shots/person-${label}.png` });
  // Смена фона на ударе — одна отмена
  const n0 = await ed(() => window.__ed.P.clips.length), k0 = (await cuts()).length;
  await ed(() => window.__ed.seek(2.2)); await page.waitForTimeout(200);
  await page.locator("[data-bgswap]").first().click(); await page.waitForTimeout(600);
  const n1 = await ed(() => window.__ed.P.clips.length), k1 = (await cuts()).length, lib = await page.locator(".lib").count();
  ok(n1 === n0 + 1 && k1 === k0 + 1 && lib > 0, "«Смена фона»: разрезано, человек вырезан из правой части, открыт выбор нового фона " + JSON.stringify({ n0, n1, k0, k1, lib }));
  await page.locator('.sheet [aria-label="Закрыть"]').first().click().catch(() => {}); await page.waitForTimeout(300);
  await page.locator('[data-tool="undo"]').first().click(); await page.waitForTimeout(400);
  const n2 = await ed(() => window.__ed.P.clips.length), k2 = (await cuts()).length;
  ok(n2 === n0 && k2 === k0, "одна отмена — как было " + JSON.stringify({ n2, k2 }));
  // поиск
  await page.keyboard.press("Escape");
  await ed(() => document.querySelector(".find-btn, [data-find]")?.click());
  await page.waitForTimeout(300);
  const inp = page.locator(".find input").first();
  if (await inp.count()) { await inp.fill("удалить фон"); await page.waitForTimeout(200); }
  const found = await page.locator(".find >> text=Вырезать человека").count();
  ok(found > 0, "поиск 🔍 «удалить фон» → «Вырезать человека»");
  ok(!errors.length, "без ошибок " + errors.join("; "));
}
await br.close(); process.exit(failed ? 1 : 0);
