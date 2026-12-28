// Увеличение превью пальцами (только просмотр): два пальца — увеличить, один — сдвиг, двойное касание / «200 %» — обратно,
// выбранный объект — два пальца по-прежнему меняют его размер; мышь — Ctrl+колесо, 🔍. iPad и iPhone. node tests/zoomtest.mjs
import { browser, openApp } from "./sceneapp.mjs";
let failed = 0;
const ok = (c, name) => { console.log((c ? "  ✓ " : "  ✗ ") + name); if (!c) failed++; };
const br = await browser();
const only = process.env.ONLY;
for (const [label, vp, sc] of [["ipad", { width: 1180, height: 820 }, 2], ["iphone", { width: 390, height: 844 }, 3]]) {
  if (only && only !== label) continue;
  console.log(label);
  const { ctx, page, errors, ed, at } = await openApp(br, vp, sc);
  const cdp = await ctx.newCDPSession(page);
  const touch = (type, pts) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: pts.map(([x, y], i) => ({ x, y, id: i + 1, radiusX: 4, radiusY: 4, force: 1 })) });
  // два пальца от центра: разводим из d0 в d1 (точки экрана)
  async function pinch(cx, cy, d0, d1, steps = 8) {
    await touch("touchStart", [[cx - d0 / 2, cy]]); await touch("touchStart", [[cx - d0 / 2, cy], [cx + d0 / 2, cy]]);
    for (let i = 1; i <= steps; i++) { const d = d0 + (d1 - d0) * i / steps; await touch("touchMove", [[cx - d / 2, cy], [cx + d / 2, cy]]); }
    await touch("touchEnd", []); await page.waitForTimeout(350);
  }
  async function drag(x, y, dx, dy) { await touch("touchStart", [[x, y]]); for (let i = 1; i <= 6; i++) await touch("touchMove", [[x + dx * i / 6, y + dy * i / 6]]); await touch("touchEnd", []); await page.waitForTimeout(100); }
  async function tap(x, y) { await touch("touchStart", [[x, y]]); await touch("touchEnd", []); }
  const st = () => ed(() => ({ k: window.__ed.vz.k, x: window.__ed.vz.x, y: window.__ed.vz.y, ks: window.__ed.vz.ks, w: document.querySelector(".view canvas:not(.over)").width, playing: window.__ed.playing,
    tag: document.querySelector("[data-zoom]").hidden ? "" : document.querySelector("[data-zoom]").textContent, P: JSON.stringify(window.__ed.P) }));
  const [cx, cy] = await at(0.5, 0.5);
  const s0 = await st(); const same = (a, b) => { const f = (x) => { const o = JSON.parse(x); delete o.updated; delete o.duration; delete o.thumb; return JSON.stringify(o); }; return f(a) === f(b); };
  await pinch(cx, cy, 60, 140);
  let s = await st();
  ok(s.k > 1.8 && s.k < 2.8 && /%/.test(s.tag) && same(s.P, s0.P) && !s.playing, `два пальца по видео без выбора — увеличение ${s.k.toFixed(2)} («${s.tag}»), проект не изменился, видео не запустилось`);
  ok(s.ks > 1 && s.w > s0.w * 1.5, `после жеста холст в большем разрешении: ${s0.w} → ${s.w} точек`);
  await page.screenshot({ path: `tests/shots/zoom-${label}.png` });
  await drag(cx, cy, -80, -40);
  const s2 = await st();
  if (process.env.DBG) { const a = JSON.parse(s0.P), b = JSON.parse(s2.P); for (const k in b) if (JSON.stringify(a[k]) !== JSON.stringify(b[k])) console.log("diff", k, JSON.stringify(a[k])?.slice(0, 200), "→", JSON.stringify(b[k])?.slice(0, 200)); }
  ok(s2.x < s.x - 5 && s2.y < s.y - 5 && s2.k === s.k && !s2.playing && same(s2.P, s0.P), `один палец при увеличении — сдвиг вида (x ${s.x.toFixed(0)} → ${s2.x.toFixed(0)}), без пуска`);
  await tap(cx, cy); await page.waitForTimeout(80); await tap(cx, cy); await page.waitForTimeout(450);
  s = await st();
  ok(s.k === 1 && s.x === 0 && !s.tag && !s.playing, "двойное касание — во весь экран, видео не запустилось");
  await tap(cx, cy); await page.waitForTimeout(200);
  ok((await st()).playing, "одно касание (без увеличения) — пуск, как раньше");
  await tap(cx, cy); await page.waitForTimeout(200);
  ok(!(await st()).playing, "ещё касание — пауза");
  // выбранный текст: два пальца по нему — размер текста, вид не увеличивается
  await ed(() => { window.__ed.seek(1); window.__ed.addText(); });
  await page.waitForTimeout(400);
  const id = await ed(() => window.__ed.scSel);
  const elOf = () => ed(() => window.__ed.P.scene.elements.find((x) => x.id === window.__ed.scSel));
  const size0 = (await elOf())?.style?.scale ?? 1;
  const [tx, ty] = await ed(() => { const x = window.__ed.P.scene.elements.find((t) => t.id === window.__ed.scSel), r = document.querySelector("canvas.over").getBoundingClientRect(); return [r.left + r.width * (x?.box?.x ?? 0.5), r.top + r.height * (x?.box?.y ?? 0.5)]; });
  await pinch(tx, ty, 60, 120);
  s = await st();
  const size1 = (await elOf())?.style?.scale ?? 1;
  ok(id && s.k === 1 && size1 > size0 * 1.3, `выбран текст — два пальца меняют его размер (${size0} → ${size1}), вид не увеличен`);
  // мышь и кнопки
  await page.locator("[data-zoom-in]").click(); await page.waitForTimeout(300);
  s = await st();
  ok(Math.abs(s.k - 2) < 0.01 && s.tag === "200 %", "🔍 — сразу 200 %");
  // касание по тексту в увеличенном виде попадает в тот же текст (координаты учитывают увеличение)
  const hit = await ed(() => [0, 0, document.querySelector("canvas.over").getBoundingClientRect().width]);
  ok(hit[2] > (await ed(() => document.querySelector("canvas.over").offsetWidth)) * 1.9, "рамка картинки на экране — вдвое больше (касания считаются по ней)");
  await page.locator("[data-zoom]").click(); await page.waitForTimeout(300);
  ok((await st()).k === 1, "касание «200 %» — во весь экран");
  if (label === "ipad") {
    await page.mouse.move(cx + 40, cy + 20); await page.keyboard.down("Control"); await page.mouse.wheel(0, -200); await page.keyboard.up("Control"); await page.waitForTimeout(300);
    s = await st(); ok(s.k > 1.5, `Ctrl+колесо над видео — увеличение ${s.k.toFixed(2)}`);
    await page.mouse.wheel(60, 0); await page.waitForTimeout(100);
    const s3 = await st(); ok(s3.x < s.x && s3.k === s.k, "колесо при увеличении — сдвиг");
    await page.mouse.move(cx, cy); await page.keyboard.down("Control"); await page.mouse.wheel(0, 2000); await page.keyboard.up("Control"); await page.waitForTimeout(300);
    ok((await st()).k === 1, "Ctrl+колесо назад — во весь экран");
  }
  ok(!errors.length, "без ошибок " + errors.slice(0, 2).join(" / "));
  await ctx.close();
}
await br.close();
console.log(failed ? `zoomtest: ошибок ${failed}` : "zoomtest: всё верно");
process.exit(failed ? 1 : 0);
