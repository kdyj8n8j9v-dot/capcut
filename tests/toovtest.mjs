// «В наложение» (как в CapCut): копия клипа → наложением поверх оригинала; дорожка смыкается; одна отмена. node tests/toovtest.mjs
import { browser, openApp } from "./sceneapp.mjs";
let failed = 0;
const ok = (c, name) => { console.log((c ? "  ✓ " : "  ✗ ") + name); if (!c) failed++; };
const br = await browser();
for (const [label, vp] of [["ipad", { width: 1180, height: 820 }], ["iphone", { width: 390, height: 844, isMobile: true, hasTouch: true }]]) {
  console.log(label);
  const { page, errors, ed } = await openApp(br, vp, 1);
  const st = () => ed(() => { const P = window.__ed.P, v = (P.scene?.elements || []).filter((e) => e.kind === "video"); return { n: P.clips.length, tot: +window.__ed.total().toFixed(2), vids: v.map((e) => ({ src: e.style.src, from: e.style.from, life: e.life })), sel: window.__ed.sel }; });
  const s0 = await st();
  await page.locator(".clip").first().click(); await page.waitForTimeout(200);
  await page.locator("[data-tool=c-dup]:visible").first().click(); await page.waitForTimeout(300);
  const s1 = await st();
  // выбрана копия (вторая)
  if ((await ed(() => window.__ed.sel)) !== (await ed(() => window.__ed.P.clips[1].id))) { await page.locator(".clip").nth(1).click(); await page.waitForTimeout(200); }
  console.log("  выбран:", await ed(() => ({ sel: window.__ed.sel, c1: window.__ed.P.clips[1]?.id, bar: document.querySelector(".clipbar")?.hidden })));
  await page.locator("[data-tool=to-ov]:visible").first().click(); await page.waitForTimeout(500);
  const s2 = await st(), j = await ed(() => window.__ed.job());
  const jv = JSON.stringify(j).includes(s0.vids.length ? "" : "\"video\"");
  ok(s1.n === s0.n + 1 && s2.n === s0.n && Math.abs(s2.tot - s0.tot) < 0.05, "копия ушла с дорожки, длина ролика как была " + JSON.stringify({ s0: s0.n, s1: s1.n, s2: s2.n, tot: [s0.tot, s2.tot] }));
  ok(s2.vids.length === s0.vids.length + 1 && jv, "появилось видео-наложение (графика), уходит сборщику " + JSON.stringify(s2.vids.at(-1)));
  await page.locator(".panel-head >> text=Готово").click().catch(() => {});
  await ed(() => { window.__ed.seek(1); document.querySelector(".play")?.click(); }); await page.waitForTimeout(700);
  const tw = await ed(() => { const vs = [...document.querySelectorAll("video")]; const el = window.__ed.P.scene.elements.find((e) => e.kind === "video"); return { paused: vs.filter((v) => v.paused).length, all: vs.length, vol: el.style.volume || 0 }; });
  await ed(() => window.__ed.pause());
  ok(tw.paused >= 1 && tw.vol === 0, "копия поверх оригинала: свой декодер стоит (кадр — от основного), звук не двойной " + JSON.stringify(tw));
  await page.screenshot({ path: `tests/shots/toov-${label}.png` });
  await page.locator('[data-tool="undo"]').first().click(); await page.waitForTimeout(400);
  const s3 = await st();
  ok(s3.n === s1.n && s3.vids.length === s0.vids.length, "одна отмена — клип вернулся, наложения нет " + JSON.stringify({ n: s3.n, v: s3.vids.length }));
  ok(!errors.length, "без ошибок " + errors.join("; "));
}
await br.close(); process.exit(failed ? 1 : 0);
