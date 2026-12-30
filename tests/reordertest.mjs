// Поменять клипы местами: пальцем — долгое нажатие и тянуть; мышью — сразу; меню «Переставить правее». node tests/reordertest.mjs
import { browser, openApp } from "./sceneapp.mjs";
let failed = 0;
const ok = (c, name) => { console.log((c ? "  ✓ " : "  ✗ ") + name); if (!c) failed++; };
const br = await browser();
const order = (ed) => ed(() => window.__ed.P.clips.map((c) => c.id));
// касание через CDP: палец держит, ждёт, ведёт
async function touchDrag(page, x0, y, x1, hold) {
  const cdp = await page.context().newCDPSession(page);
  const tp = (type, x) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x, y }] });
  await tp("touchStart", x0); await page.waitForTimeout(hold);
  for (let k = 1; k <= 12; k++) { await tp("touchMove", x0 + (x1 - x0) * k / 12); await page.waitForTimeout(30); }
  await page.waitForTimeout(150); await tp("touchEnd", x1);
}
for (const [label, vp, mobile, mouse] of [["ipad", { width: 1180, height: 820 }, false, false], ["iphone", { width: 390, height: 844 }, true, false], ["мышь", { width: 1180, height: 820 }, false, true]]) {
  console.log(label);
  const { page, errors, ed } = await openApp(br, vp, 1, { mobile, touch: !mouse });
  await page.locator(".clip").first().click(); await page.waitForTimeout(200);
  await ed(() => window.__ed.seek(4)); await page.locator('[data-tool="split"]').first().click().catch(() => {}); await page.waitForTimeout(300);
  await ed(() => window.__ed.P.clips.length < 2 && window.__ed.split?.());
  const o0 = await order(ed), o1 = [o0[1], o0[0], ...o0.slice(2)];
  const b0 = await page.locator(".clip").nth(0).boundingBox(), b1 = await page.locator(".clip").nth(1).boundingBox();
  if (!mouse) {
  await touchDrag(page, b0.x + b0.width / 2, b0.y + b0.height / 2, b1.x + b1.width - 4, 500); await page.waitForTimeout(300);
  const got = await order(ed);
  ok(o0.length >= 2 && got[0] === o0[1] && got[1] === o0[0], "пальцем: долгое нажатие и тянуть — клипы поменялись " + JSON.stringify({ o0, got }));
  // короткое касание с движением — это прокрутка, не перестановка
  const c0 = await page.locator(".clip").nth(0).boundingBox();
  await touchDrag(page, c0.x + c0.width / 2, c0.y + c0.height / 2, c0.x + c0.width / 2 + 60, 40); await page.waitForTimeout(300);
  ok(JSON.stringify(await order(ed)) === JSON.stringify(o1), "быстрое движение пальцем — прокрутка, порядок не меняется");
  await page.locator('[data-tool="undo"]').first().click(); await page.waitForTimeout(300);
  ok(JSON.stringify(await order(ed)) === JSON.stringify(o0), "отмена возвращает порядок");
  } else {
  // меню: выбрать первый → «Переставить правее»
  await page.locator(".clip").first().click({ button: "right" }); await page.waitForTimeout(200);
  await page.locator("text=Переставить правее").click(); await page.waitForTimeout(300);
  ok(JSON.stringify(await order(ed)) === JSON.stringify(o1), "меню: «Переставить правее»");
  // мышью — тянуть сразу, без ожидания
    const m0 = await page.locator(".clip").nth(1).boundingBox(), m1 = await page.locator(".clip").nth(0).boundingBox();
    await page.mouse.move(m0.x + m0.width / 2, m0.y + m0.height / 2); await page.mouse.down();
    await page.mouse.move(m0.x + m0.width / 2 - 20, m0.y + m0.height / 2, { steps: 3 }); await page.mouse.move(m1.x + 4, m1.y + m1.height / 2, { steps: 8 }); await page.mouse.up(); await page.waitForTimeout(300);
    ok(JSON.stringify(await order(ed)) === JSON.stringify(o0), "мышью: тянуть тело клипа сразу — порядок вернулся");
  }
  await page.screenshot({ path: `tests/shots/reorder-${label}.png` });
  ok(!errors.length, "без ошибок " + errors.join("; "));
}
await br.close(); process.exit(failed ? 1 : 0);
