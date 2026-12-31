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
  // «Убрать предмет»: кисть по кадру → сборщик → заплатка на весь клип (в превью и в задании)
  if (await ed(() => document.querySelector(".clipbar").hidden)) { await page.locator(".clip").first().click(); await page.waitForTimeout(300); }
  await ed(() => document.querySelector(".clipbar [data-tool=erase]").click()); await page.waitForTimeout(300);
  const pc = await page.locator("canvas.paint").boundingBox();
  ok(!!pc, "кисть поверх кадра");
  await page.mouse.move(pc.x + pc.width * 0.2, pc.y + pc.height * 0.2); await page.mouse.down();
  for (let i = 1; i <= 8; i++) await page.mouse.move(pc.x + pc.width * (0.2 + i * 0.02), pc.y + pc.height * 0.22);
  await page.mouse.up();
  await page.locator("[data-erase-go]").click();
  let er = null;
  for (let i = 0; i < 120 && !er; i++) { await page.waitForTimeout(300); er = await ed(() => window.__ed.P.clips.find((c) => c.erase?.length)?.erase[0] || null); }
  await ed(() => window.__ed.seek(0.5)); await page.waitForTimeout(500);
  const j3 = await ed(() => window.__ed.job());
  ok(er && er.file && j3.timeline.some((s) => s.erase?.[0]?.file === er.file), "заплатка встала на клип и уходит сборщику " + JSON.stringify(er));
  // «Выровнять свет»: замер у сборщика → множители в превью и в задании
  if (await ed(() => document.querySelector(".clipbar").hidden)) { await page.locator(".clip").first().click(); await page.waitForTimeout(300); }
  await ed(() => document.querySelector(".clipbar [data-tool=light]").click());
  let li = null;
  for (let i = 0; i < 120 && !li; i++) { await page.waitForTimeout(300); li = await ed(() => window.__ed.P.clips.find((c) => c.light) ? Object.keys(window.__ed.P.lights || {}).length : 0); }
  const j4 = await ed(() => window.__ed.job());
  ok(li && j4.timeline.some((s) => s.light && s.light.g.length && s.light.fps === 10), "«Выровнять свет»: измерено, клип выровнен, в задании множители");
  // «Лук»: соседний клип полупрозрачно поверх, в панели «Кадр»; в задание не попадает
  await page.locator(".clip").last().click(); await page.waitForTimeout(300);
  if (await ed(() => window.__ed.P.clips.length) < 2) { await page.keyboard.press("Control+d"); await page.waitForTimeout(300); await page.locator(".clip").last().click(); await page.waitForTimeout(300); }
  await ed(() => document.querySelector(".clipbar [data-tool=frame]").click()); await page.waitForTimeout(300);
  const j5a = JSON.stringify((await ed(() => window.__ed.job())).timeline);
  await ed(() => document.querySelector("[data-onion-side='-1']").click());
  let on = null;
  for (let i = 0; i < 40 && !on?.px; i++) { await page.waitForTimeout(250); on = await ed(() => { const c = document.querySelector("canvas.onion"); if (!c || c.hidden || !c.width) return null;
    const d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data; let px = 0, a = 0; for (let k = 3; k < d.length; k += 64) if (d[k]) { px++; a = Math.max(a, d[k]); } return { px, a, w: c.style.width }; }); }
  if (!on?.px) console.log(JSON.stringify(await ed(() => ({ o: window.__ed.onion, n: window.__ed.P.clips.length, b: [...document.querySelectorAll("[data-onion-side]")].map((x) => x.disabled) }))));
  const j5b = JSON.stringify((await ed(() => window.__ed.job())).timeline);
  await page.screenshot({ path: `tests/shots/onion-${label}.png` });
  ok(on?.px > 100 && on.a > 80 && on.a < 200 && j5a === j5b, "«Лук»: кадр соседнего клипа полупрозрачно поверх, проект не меняется " + JSON.stringify(on));
  await ed(() => document.querySelector("[data-onion-side='-1']").click()); await page.waitForTimeout(200);
  ok(await ed(() => document.querySelector("canvas.onion").hidden), "«Лук» выключается той же кнопкой");
  // эффект «только фон»: ряд «Где» в панели эффекта → f.only, маска человека просится, в задании
  await ed(() => { window.__ed.seek(0.3); window.__ed.addFx("bw"); }); await page.waitForTimeout(400);
  const hasRow = await ed(() => !!document.querySelector("[data-fx-only] [data-only=bg]"));
  if (hasRow) await ed(() => document.querySelector("[data-fx-only] [data-only=bg]").click());
  await ed(() => window.__ed.seek(0.9)); await page.waitForTimeout(500);
  await page.screenshot({ path: `tests/shots/fxonly-${label}.png` });
  const satC = await ed(() => { const c = document.querySelector(".view canvas:not(.over):not(.paint):not(.blend):not(.onion)"), s = document.createElement("canvas"); s.width = 16; s.height = 16; s.getContext("2d").drawImage(c, 0, 0, 16, 16);
    const d = s.getContext("2d").getImageData(0, 0, 16, 16).data; const sat = (x, y) => { const i = (y * 16 + x) * 4; return Math.max(d[i], d[i + 1], d[i + 2]) - Math.min(d[i], d[i + 1], d[i + 2]); }; return { corner: sat(1, 1), mid: sat(7, 5) }; });
  ok(satC.corner < 12 && satC.mid > 60, "превью: фон Ч/Б, человек цветной " + JSON.stringify(satC));
  const fo = await ed(() => { const f = window.__ed.P.effects.find((x) => x.kind === "bw"); const j = window.__ed.job(); return { only: f?.only, job: j.effects?.find((x) => x.kind === "bw")?.only, on: document.querySelector("[data-only=bg]")?.classList.contains("on") }; });
  ok(hasRow && fo.only === "bg" && fo.job === "bg" && fo.on, "эффект «Только фон»: ряд «Где», сохраняется и уходит сборщику " + JSON.stringify(fo));
  await ed(() => { const P = window.__ed.P; P.effects = P.effects.filter((x) => x.kind !== "bw"); });
  // вспышка и толчок — на удар «Ритма»; «На удары»
  const fx = await ed(() => { const P = window.__ed.P; P.audios.beat = { beats: [1, 1.5, 2, 2.5, 3, 3.5], bpm: 120 }; P.sounds.push({ id: "sb", audio: "beat", start: 0, end: 4, from: 0, volume: 0 });
    window.__ed.seek(1.62); window.__ed.addFx("zoom"); const f = P.effects.find((x) => x.id === window.__ed.fxSel); const a = { start: f.start, len: +(f.end - f.start).toFixed(3) };
    window.__ed.fxOnBeats(); return { a, n: P.effects.filter((x) => x.kind === "zoom").length, starts: P.effects.filter((x) => x.kind === "zoom").map((x) => x.start) }; });
  ok(fx.a.start === 1.5 && Math.abs(fx.a.len - 0.25) < 0.01 && fx.n === 5, "«Толчок» встаёт на удар, длина — половина доли; «На удары» — на каждый следующий " + JSON.stringify(fx));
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
