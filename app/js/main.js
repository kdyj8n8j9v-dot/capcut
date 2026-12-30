// Главный экран (проекты) и «Настройки».
import { startVersion, verText, freshVer, check, update, boot } from "./version.js";
import { h, icon, sheet, toast, ask, askText, fmtTime, fmtSize, hooks } from "./ui.js";
import { db, settings, uid } from "./store.js";
import { cloud } from "./cloud.js";
import { github, REPO } from "./github.js";
import { openEditor } from "./editor.js";
import { clipStarts } from "./speed.mjs";
import { resumePending, resumeJobs, onMedia, uploadsState, lutInfo, clearLutCache, lutUploadsLeft, lutSha, glState } from "./media.js";
import { pullProjects, removeProject } from "./sync.js";

const root = document.getElementById("app");
const day = (ts) => new Date(ts).toLocaleDateString("ru-RU", { day: "numeric", month: "long" });

let pulling = false;
async function home(pull = true) {
  const projects = (await db.all("projects")).sort((a, b) => b.updated - a.updated);
  const ready = cloud.signedIn() && github.has();
  const open = (p) => { if (p.fresh) { delete p.fresh; db.put("projects", p); } openEditor(p, home); };
  const create = async () => {
    const p = { id: uid(), name: "Проект " + (projects.length + 1), created: Date.now(), updated: Date.now(), format: "9:16", clips: [], media: {}, grade: {}, volume: 1 };
    await db.put("projects", p); open(p);
  };
  const del = async (p, e) => {
    e.stopPropagation();
    if (await ask("Удалить проект?", `«${p.name}» исчезнет из приложения. Видео в MEGA и версия в чате «Монтаж» останутся.`)) { await db.del("projects", p.id); removeProject(p.id); home(false); }
  };
  // ⋯ на карточке (как в CapCut / Resolve Project Manager): переименовать, копия
  const more = (p, e) => {
    e.stopPropagation();
    let s; const go = (fn) => async () => { s.close(); await fn(); home(false); };
    s = sheet(p.name, h("div.find-list", {},
      h("button.find-row", { "data-pmore": "rename", onclick: go(async () => { const n = await askText("Название проекта", p.name); if (n && n.trim()) { p.name = n.trim(); p.updated = Date.now(); await db.put("projects", p); } }) }, h("b", {}, "Переименовать")),
      h("button.find-row", { "data-pmore": "copy", onclick: go(async () => { const c = JSON.parse(JSON.stringify(p)); Object.assign(c, { id: uid(), name: p.name + " (копия)", created: Date.now(), updated: Date.now() }); delete c.export; delete c.fresh; delete c.by; await db.put("projects", c); toast("Копия: «" + c.name + "»"); }) }, h("b", {}, "Сделать копию"), h("small", {}, "те же видео, отдельная правка"))));
  };
  root.replaceChildren(h("div.home", {},
    h("header.home-head", {}, h("h1", {}, "Проекты"), h("button.round", { onclick: () => openSettings(), "aria-label": "Настройки" }, icon("gear", 22))),
    !ready && h("button.setup", { onclick: () => openSettings() },
      h("b", {}, cloud.signedIn() ? "Подключите GitHub — для сборки видео" : github.has() ? "Подключите MEGA" : "Подключите MEGA и GitHub"), h("span", {}, "Один раз, около трёх минут. Без этого не открыть видео из облака и не собрать готовый файл."), h("span.link.strong", {}, "Открыть настройки")),
    h("div.grid", {},
      h("button.card.new", { onclick: create }, h("div.thumb", {}, icon("plus", 34)), h("b", {}, "Новый проект")),
      projects.map((p) => h("div.card", { onclick: () => open(p), role: "button", tabIndex: 0 },
        h("div.thumb", { style: p.thumb ? { backgroundImage: `url(${p.thumb})` } : {} }, !p.thumb && icon("film", 30),
          h("button.round.del", { onclick: (e) => del(p, e), "aria-label": "Удалить проект" }, icon("trash", 16)),
          h("button.round.pmore", { onclick: (e) => more(p, e), "aria-label": "Переименовать или копия" }, icon("more", 16))),
        h("b", {}, p.name), h("small", {}, p.fresh ? h("span.newtag", {}, p.by === "claude" ? "новое из чата «Монтаж»" : "обновлён с другого устройства") : `${fmtTime(p.duration || (p.clips ? clipStarts(p.clips).total : 0) || 0)} · ${day(p.updated)}`))))));
  // проекты из облака: от чата «Монтаж» и с других устройств
  if (pull && !pulling && cloud.signedIn()) { pulling = true; pullProjects().then((n) => { pulling = false; if (n && document.querySelector(".home")) home(false); }).catch(() => { pulling = false; }); }
}

hooks.settings = (onclose) => openSettings(onclose);   // из редактора: закрыли — остаёмся в редакторе
function openSettings(onclose = home) {
  const body = h("div.settings");
  const s = sheet("Настройки", body, { onclose });
  const render = () => {
    // ——— MEGA
    const mail = h("input.field", { type: "email", placeholder: "Почта MEGA", autocomplete: "username", autocapitalize: "off" });
    const pass = h("input.field", { type: "password", placeholder: "Пароль MEGA", autocomplete: "current-password" });
    const code = h("input.field", { inputMode: "numeric", placeholder: "Код из приложения-аутентификатора", hidden: true });
    const mErr = h("p.error", { hidden: true });
    const mBtn = h("button.btn.primary.wide", { onclick: async () => {
      mErr.hidden = true; mBtn.disabled = true; mBtn.textContent = "Вхожу…";
      try { await cloud.login(mail.value.trim(), pass.value, code.value.trim()); toast("MEGA подключена"); render(); }
      catch (e) {
        if (e.message === "MFA") { code.hidden = false; mErr.textContent = "Введите код двухэтапной проверки."; } else mErr.textContent = e.message;
        mErr.hidden = false; mBtn.disabled = false; mBtn.textContent = "Войти";
      }
    } }, "Войти");
    const mega = cloud.signedIn()
      ? [h("div.ok-row", {}, icon("check", 18), h("span", {}, "Вход выполнен: " + cloud.account())), h("button.btn.wide", { onclick: () => { cloud.logout(); render(); } }, "Выйти из MEGA")]
      : [h("p.muted", {}, "Отсюда берутся исходники и сюда же попадает готовое видео."), mail, pass, code, mErr, mBtn];
    // ——— GitHub
    const tok = h("input.field", { type: "password", placeholder: "Токен (начинается с github_pat_)", autocomplete: "off", autocapitalize: "off" });
    const gErr = h("p.error", { hidden: true });
    const gBtn = h("button.btn.primary.wide", { onclick: async () => {
      gErr.hidden = true; gBtn.disabled = true; gBtn.textContent = "Проверяю…";
      settings.set("gh", tok.value.trim());
      try { await github.check(); toast("GitHub подключён"); render(); }
      catch (e) { settings.set("gh", null); gErr.textContent = e.message; gErr.hidden = false; gBtn.disabled = false; gBtn.textContent = "Сохранить и проверить"; }
    } }, "Сохранить и проверить");
    const steps = h("ol.steps-how", {},
      h("li", {}, "Откройте страницу ", h("a", { href: "https://github.com/settings/personal-access-tokens/new", target: "_blank", rel: "noopener" }, "создания токена"), " и войдите в GitHub."),
      h("li", {}, "Token name — напишите «Монтаж». Expiration — выберите самый долгий срок."),
      h("li", {}, "Repository access → Only select repositories → выберите ", h("b", {}, REPO), "."),
      h("li", {}, "Permissions → Repository permissions → Actions → ", h("b", {}, "Read and write"), "."),
      h("li", {}, "Внизу нажмите Generate token, скопируйте его и вставьте сюда."));
    const gh = github.has()
      ? [h("div.ok-row", {}, icon("check", 18), h("span", {}, "Токен сохранён и работает")), h("button.btn.wide", { onclick: () => { settings.set("gh", null); render(); } }, "Удалить токен")]
      : [h("p.muted", {}, "Токен — это ключ, которым приложение запускает сборку видео в облаке."), h("details", {}, h("summary", {}, "Как получить токен — 5 шагов"), steps), tok, gErr, gBtn];
    body.replaceChildren(
      h("section", {}, h("h3", {}, icon("cloud", 20), "MEGA"), mega),
      h("section", {}, h("h3", {}, icon("gear", 20), "GitHub"), gh),
      h("section", {}, h("h3", {}, icon("play", 20), "Воспроизведение"),
        ...[["fastplay", "Новый способ (WebCodecs)", "Кадры декодирует видеочип, звук идёт отдельно. Попробуйте, если видео дёргается."],
          ["perfhud", "Показывать замер плавности", "Цифры поверх видео: кадры в секунду, отставание, способ. По ним видно, где тормозит."]].map(([k, label, hint]) =>
          h("button.check" + (settings.get(k) ? ".on" : ""), { onclick: () => { settings.set(k, !settings.get(k)); render(); } },
            h("i", {}, settings.get(k) ? icon("check", 14) : null), h("span", {}, label, h("small.muted", {}, " " + hint))))),
      h("section", {}, h("h3", {}, icon("device", 20), "Приложение на экране «Домой»"),
        h("p.muted", {}, "В Safari нажмите «Поделиться» → «На экран Домой». Приложение будет открываться как обычная программа.")),
      h("section", {}, h("h3", {}, icon("color", 20), "LUT"), h("button.btn.wide", { "data-lut-diag": "1", onclick: () => lutDiag() }, "Диагностика LUT")),
      h("section", {}, h("h3", {}, icon("check", 20), "Версия"),
        h("p.muted", { "data-ver": "1" }, "Сейчас: " + verText() + (freshVer() ? " · есть новая: " + verText(freshVer()) : "")),
        h("button.btn.wide", { onclick: async () => { await check(); if (freshVer()) update(); else toast(boot ? "Это последняя версия" : "Своя сборка — проверять нечего"); } }, freshVer() ? "Обновить сейчас" : "Проверить обновление")),
      h("p.muted.small", {}, "Пароль не сохраняется. Ключ входа MEGA и токен хранятся только на этом устройстве и никуда, кроме MEGA и GitHub, не отправляются."));
  };
  render();
}

// «Диагностика LUT»: предел видеокарты, раскладка, каждый LUT на устройстве — где, размер, состояние, ошибка; «Очистить кэш LUT»
async function lutDiag() {
  const body = h("div.lut-diag"), s = sheet("Диагностика LUT", body);
  const render = async () => {
    const { cubes, lutGrid, CUBE_V, LUT_TEX_V } = await import("./cube.mjs");
    let mx = 0; try { const c = document.createElement("canvas").getContext("webgl2") || document.createElement("canvas").getContext("webgl"); mx = c ? c.getParameter(c.MAX_TEXTURE_SIZE) : 0; } catch {}
    const G = lutGrid(65), keys = (await db.keys("blobs")).map(String), maps = keys.filter((k) => k.startsWith("lutmap:")), left = new Set(lutUploadsLeft());
    const paths = [...new Set([...maps.map((k) => k.slice(7)), ...lutInfo.keys(), ...cubes.keys()])];
    const rows = await Promise.all(paths.map(async (p) => {
      const m = await db.get("blobs", "lutmap:" + p).catch(() => null), sha = lutSha(m), i = lutInfo.get(p) || {}, L = cubes.get(p);
      const onDev = sha && keys.includes("lut:" + sha), src = sha && keys.includes("lutsrc:" + sha);
      const where = L ? "в памяти" : onDev ? "на устройстве" : src ? "исходник на устройстве" : "в MEGA";
      const st = i.err ? "⚠ " + i.err : L ? (L.n ? `✓ ${L.n}³` : "✓") : "не открыт";
      return h("div.diag-row", { "data-diag": p }, h("b", {}, (m && m.name) || p.split("/").pop()), h("small.muted", {}, p),
        h("span", {}, `${where} · ${L ? fmtSize(L.d.length * 4 + (L.tex?.length || 0)) : i.size ? fmtSize(i.size) : "—"} · ${st}` + (left.has(p) ? " · ещё не в MEGA" : "") + (i.up ? " · " + i.up : "")));
    }));
    const t = await import("./lutcheck.mjs").then((m) => m.lutSelfTest()).catch((e) => ({ ok: false, err: e.message, tests: [] }));
    const g = glState;
    body.replaceChildren(
      h("p.diag-self" + (t.ok ? ".ok" : ".err"), { "data-self": t.ok ? "ok" : "err" }, t.ok ? "✓ Самопроверка: LUT на этом устройстве работает" : "⚠ Самопроверка: LUT на этом устройстве НЕ работает" + (t.err ? " — " + t.err : "")),
      h("p.muted.small", {}, t.tests.map((x) => `${x.n}³: ${x.ok ? "✓" : "⚠"} отклонение ${x.err ?? "—"}/255, сдвиг ${x.moved ?? "—"}` + (x.fail ? " · " + x.fail : "")).join(" · ") +
        ` · точность шейдера: ${t.highp == null ? "—" : t.highp ? "highp" : "mediump"} · uniform: ${t.maxFragVec ?? "—"}`),
      h("p.muted.small", {}, `Превью в редакторе: ${g.err ? "⚠ " + g.err : "ок"} · сбросы видеокарты: ${g.lost}` + (g.lostAt ? " (последний " + new Date(g.lostAt).toLocaleTimeString("ru") + ")" : "")),
      h("p", {}, `Предел текстуры видеокарты: ${mx || "нет WebGL"} · LUT 65³ — плитка ${G.cols}×${G.rows}, ${G.W}×${G.H}` + (mx && (G.W > mx || G.H > mx) ? " — НЕ помещается" : " — помещается")),
      h("p.muted.small", {}, `Версии: разбор ${CUBE_V}, раскладка ${LUT_TEX_V} · ${navigator.userAgent.match(/(iPad|iPhone|Mac OS X|Windows|Android|Linux)[^;)]*/)?.[0] || ""}`),
      ...(rows.length ? rows : [h("p.muted", {}, "На устройстве LUT нет.")]),
      h("button.btn.wide", { "data-lut-clear": "1", onclick: async () => { await clearLutCache(); toast("Кэш LUT очищен — LUT возьмутся заново при открытии проекта"); render(); } }, "Очистить кэш LUT"),
      h("p.muted.small", {}, "Если LUT не применяется — сделайте снимок экрана этого окна и пришлите."));
  };
  render();
  return s;
}

// Значок загрузки с устройства (на любом экране): сколько загружено; касание — как это устроено и что делать
function uploadBadge() {
  const el = h("button.upl", { hidden: true, onclick: () => sheet("Загрузка в MEGA", h("div.upl-help", {},
    h("p", {}, "Оригинал грузится в MEGA для сборки в 4K. Монтировать можно сразу — превью уже на устройстве."),
    h("p", {}, "Safari не умеет грузить в фоне: если закрыть программу или переключиться, iOS её усыпит. Пока идёт загрузка, экран не гаснет. Закроете — загрузка продолжится с того же места при следующем открытии."),
    h("p", {}, "Можно загрузить этот же файл приложением MEGA (оно грузит и в фоне) в папку «Исходники» — программа сама его найдёт и остановит свою загрузку.")
  )) });
  document.body.append(el);
  const upd = () => { const s = uploadsState(); el.hidden = !s; if (s) el.textContent = `⬆ MEGA ${Math.floor(s.p * 100)} %` + (s.n > 1 ? ` · ${s.n} файла` : ""); };
  onMedia(upd); upd();
}

if ("serviceWorker" in navigator && location.protocol === "https:") navigator.serviceWorker.register("sw.js").catch(() => {});
navigator.storage?.persist?.().catch(() => {});
startVersion();
home();
resumePending().catch(() => {});
uploadBadge();
resumeJobs().catch(() => {});   // стабилизация и слежение, начатые до перезапуска, — продолжают ждать сами
