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
  ok(!errors.length, "без ошибок" + (errors.length ? ": " + errors.join(" | ") : ""));
  await ctx.close();
}
await br.close();
process.exit(failed ? 1 : 0);
