// Проверка как у владельца: само приложение (app/js/cloud.js, media.js) в браузере, настоящая MEGA.
// Вход → список «Из MEGA»; потом «перезапуск» (новая страница, вход из сохранённого сеанса) → снова список.
// Печатает только размеры и даты (имён файлов в журнал нет). Нужен сервер: python3 tests/serve.py 8765.
import { createRequire } from "module";
const { chromium } = createRequire(import.meta.url)("playwright");
const b = await chromium.launch();
const page = await b.newPage();
page.on("console", (m) => { if (m.type() === "error") console.log("  консоль:", m.text().slice(0, 200)); });
const URL0 = "http://127.0.0.1:8765/app/index.html";
await page.goto(URL0);
const look = (label) => page.evaluate(async (label) => {
  const { cloud, PATHS } = await import("./js/cloud.js");
  const { library } = await import("./js/media.js");
  const out = [label];
  try {
    const s = await cloud.open();
    out.push(`  корень: ${(s.root.children || []).length} узлов, без имени: ${(s.root.children || []).filter((c) => !c.name).length}, ключей общих папок: ${Object.keys(s.shareKeys || {}).length}`);
    const f = await cloud.folder(PATHS.in);
    const hh = (x) => { let a = 7; for (const ch of String(x)) a = (a * 31 + ch.charCodeAt(0)) >>> 0; return a.toString(16).slice(-5); };
    out.push(`  «Исходники» найдена: ${!!f} [${f && hh(f.nodeId)}], файлов: ${f ? (f.children || []).length : "-"}`);
    if (f) for (const c of f.children || []) out.push(`    · [${hh(c.nodeId)}] ${Math.round(c.size / 1e6)} МБ ${new Date(c.timestamp * 1000).toISOString().slice(0, 16)}, родитель в ответе: ${c.parent === f}`);
    const raw = await new Promise((ok, no) => s.api.request({ a: "f", c: 1 }, (e, r) => (e ? no(e) : ok(r))));
    const kids = raw.f.filter((n) => f && n.p === f.nodeId);
    out.push(`  в ответе сервера прямо сейчас у «Исходников» детей: ${kids.length} — ` + kids.map((n) => `[${hh(n.h)}] ${Math.round((n.s || 0) / 1e6)} МБ ${new Date(n.ts * 1000).toISOString().slice(0, 16)}`).join("; "));
    out.push(`  узлов в ответе: ${raw.f.length}, в дереве: ${Object.keys(s.files).length}`);
    for (const refresh of [false, true]) {
      const lib = await library(refresh);
      out.push(`  список «Из MEGA» (обновить: ${refresh}): ${lib.length} — ` + lib.map((m) => `${Math.round(m.size / 1e6)} МБ ${new Date((m.ts || 0) * 1000).toISOString().slice(0, 10)}${m.proxy ? " копия" : ""}`).join("; "));
    }
  } catch (e) { out.push("  ошибка: " + e.message); }
  return out.join("\n");
}, label);
const login = await page.evaluate(async ([e, p]) => { const { cloud } = await import("./js/cloud.js"); try { await cloud.login(e, p); return "вход: ок"; } catch (x) { return "вход: " + x.message; } }, [process.env.MEGA_EMAIL, process.env.MEGA_PASSWORD]);
console.log(login);
console.log(await look("После входа:"));
// сверка: тот же запрос «f» с тем же сеансом — из браузера по-разному и из Node
const probe = await page.evaluate(async () => {
  const { cloud, PATHS } = await import("./js/cloud.js");
  const s = await cloud.open(), f = await cloud.folder(PATHS.in), out = { sid: s.sid, h: f.nodeId, r: {} };
  const ask = async (body, qs = "") => { const r = await fetch(`https://g.api.mega.co.nz/cs?id=${Date.now() % 1e6}&sid=${s.sid}${qs}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify([body]) }); const j = await r.json(); const x = j[0]; return typeof x === "number" ? "ошибка " + x : `${x.f.length} узлов, детей «Исходников»: ${x.f.filter((n) => n.p === f.nodeId).length}`; };
  out.r["браузер f c:1"] = await ask({ a: "f", c: 1 });
  out.r["браузер f c:1 r:1"] = await ask({ a: "f", c: 1, r: 1 });
  out.r["браузер f c:1 ca:1"] = await ask({ a: "f", c: 1, ca: 1 });
  out.r["браузер f c:1 + v=3"] = await ask({ a: "f", c: 1 }, "&v=3");
  return out;
});
for (const [k, v] of Object.entries(probe.r)) console.log("  " + k + ": " + v);
{
  const r = await fetch(`https://g.api.mega.co.nz/cs?id=1&sid=${probe.sid}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify([{ a: "f", c: 1 }]) });
  const x = (await r.json())[0];
  console.log("  Node с тем же сеансом f c:1: " + (typeof x === "number" ? "ошибка " + x : `${x.f.length} узлов, детей «Исходников»: ${x.f.filter((n) => n.p === probe.h).length}`));
  const r2 = await fetch(`https://g.api.mega.co.nz/cs?id=2&sid=${probe.sid}`, { method: "POST", headers: { "Content-Type": "application/json", Origin: "http://127.0.0.1:8765" }, body: JSON.stringify([{ a: "f", c: 1 }]) });
  const x2 = (await r2.json())[0];
  console.log("  Node с тем же сеансом и заголовком Origin: " + (typeof x2 === "number" ? "ошибка " + x2 : `${x2.f.length} узлов, детей «Исходников»: ${x2.f.filter((n) => n.p === probe.h).length}`));
}
await page.reload();   // как перезапуск приложения: вход из сохранённого сеанса (fromJSON)
console.log(await look("После перезапуска:"));
await page.evaluate(() => localStorage.clear());   // сеанс не оставляем
await b.close();
