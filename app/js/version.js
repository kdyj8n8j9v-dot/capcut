// Версия приложения: version.json пишет публикация (.github/workflows/pages.yml) — sha и время.
// Раз в 5 минут и при возврате на экран — проверка; новая — плашка «Есть новая версия — Обновить»
// (проект сохраняется, затем перезагрузка: все модули сразу новой версии, без смеси старых и новых).
import { h, hooks } from "./ui.js";

export let boot = null;   // версия, с которой запущено: { sha, date } или null (своя сборка, без version.json)
const get = async () => { try { const r = await fetch("version.json?t=" + Date.now(), { cache: "no-store" }); return r.ok ? await r.json() : null; } catch { return null; } };
export const verText = (v = boot) => (v && v.sha && v.sha !== "dev" ? v.sha.slice(0, 7) + (v.date ? " · " + new Date(v.date).toLocaleString("ru", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" }) : "") : "своя сборка");

// модули, которые грузятся по ходу работы, — сразу при запуске той же версии (иначе после публикации новый модуль встретится со старым)
const LAZY = ["./cube.mjs", "./megathumb.mjs", "./person.mjs", "./megaup.mjs", "./megasync.mjs", "./megakeys.mjs", "./megadown.mjs"];

let bar = null, fresh = null;
function show(v) {
  fresh = v;
  if (bar) return;
  bar = h("div.upd", { role: "status" }, h("span", {}, "Есть новая версия"),
    h("button.btn.sm.primary", { "data-upd": "1", onclick: update }, "Обновить"),
    h("button.icon-btn", { "aria-label": "Позже", onclick: () => { bar.remove(); bar = null; later = Date.now(); } }, "×"));
  document.body.append(bar);
}
let later = 0;
export async function update() {
  if (bar) bar.querySelector("[data-upd]").textContent = "Сохраняю…";
  try { await hooks.flush?.(); } catch {}
  location.reload();
}
export async function check() {
  if (!boot || boot.sha === "dev" || document.hidden || Date.now() - later < 30 * 60e3) return;
  const v = await get();
  if (v && v.sha && v.sha !== boot.sha) show(v);
}
export async function startVersion() {
  boot = await get();
  setTimeout(() => LAZY.forEach((m) => import(m).catch(() => {})), 3000);
  if (!boot || boot.sha === "dev") return;   // своя сборка (app/version.json из git) — сверять не с чем
  setInterval(check, 5 * 60e3);
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") check(); });
}
export const freshVer = () => fresh;
