// Окно «Медиа»: видео, уже взятые на это устройство (их можно сразу добавить в проект), и откуда взять новые —
// с устройства или из MEGA «Исходники» (отдельное окно выбора). Убрать из списка — сразу, без ожидания MEGA.
import { h, icon, sheet, toast, fmtSize, fmtTime } from "./ui.js";
import { cloud } from "./cloud.js";
import { github } from "./github.js";
import { ask } from "./ui.js";
import { library, localLibrary, ensure, addFromDevice, looksCompressed, onMedia, busyOf, removeMedia, forgetLocal, projectsUsing, addImageFromDevice, packImages, addPackImage, addAudioFromDevice, packAudio, addPackAudio, audioUrl, FOOT_VIDEO, footFolder, footFind, footThumb, footBlob, takeFootage, takeFootImage, builtinSounds, addBuiltinAudio } from "./media.js";
import { settings, nameKey } from "./store.js";
import { PATHS } from "./cloud.js";

export function openLibrary({ onPick, title, action, foot }) {
  let items = null, picked = [];
  const pending = new Map();   // взятые из MEGA, пока скачиваются/готовятся (в списке — с ходом работы)
  const gone = new Set();      // только что убранные: не возвращаются в список, пока идёт удаление
  const list = h("div.list"), addBtn = h("button.btn.primary.wide", { onclick: done }, action || "Добавить");
  const file = h("input", { type: "file", accept: "video/*", multiple: true, hidden: true, onchange: fromDevice });
  const body = h("div.lib", {},
    h("button.item.accent", { onclick: () => file.click() }, icon("device"), h("span.item-main", {}, h("b", {}, "С этого устройства"), h("small", {}, "Оригинал сам загрузится в MEGA. Из «Фото» iOS может сжать видео — лучше «Параметры» → «Текущий» или выбрать в «Файлах».")), file),
    h("button.item.accent", { "data-from-mega": "1", onclick: () => openMegaPicker({ onPick: takeFromMega }) }, icon("film"), h("span.item-main", {}, h("b", {}, "Из MEGA · Исходники"), h("small", {}, "Видео, которые уже лежат в MEGA."))),
    foot ? h("button.item.accent", { "data-footage": "1", onclick: () => { s.close(); openFootage({ onClip: (rec) => onPick([rec]), ...foot }); } }, icon("folder"), h("span.item-main", {}, h("b", {}, "Футажи · папки MEGA"), h("small", {}, "Подборки по папкам: миниатюры, поиск, ★. В ролик или наложением."))) : null,
    h("div.sec", {}, h("span", {}, "Мои видео"), h("span.sec-links", {}, h("button.link.danger-link", { "data-clean": "all", onclick: cleanAll }, "Очистить"))),
    list, h("div.lib-foot", {}, addBtn));
  const s = sheet(title || "Медиа", body, { wide: true, onclose: () => off() });
  let reT; const off = onMedia(() => { render(); clearTimeout(reT); reT = setTimeout(() => s.el.isConnected && load(), 250); });

  async function load() {
    try { items = await localLibrary(); } catch { items = []; }
    render();
  }
  const shown = () => {
    const have = new Set((items || []).map((m) => m.key));
    return [...[...pending.values()].filter((m) => !have.has(m.key)), ...(items || [])].filter((m) => !gone.has(m.key));
  };
  function state(m) {
    const b = busyOf(m.key);
    if (b && !(m.local && m.dur && /^Обновляю копию/.test(b.text))) return h("span.badge.busy", {}, b.text + (b.p != null ? ` ${Math.round(b.p * 100)} %` : "…"));
    if (!m.local) return h("span.badge.busy", {}, "Жду…");
    if (m.local && m.dur) return picked.includes(m.key) ? h("span.badge.on", {}, icon("check", 16)) : h("span.badge.ok", {}, fmtTime(m.dur));
    return h("span.badge", {}, "Готовлю…");
  }
  function render() {
    const ms = shown();
    picked = picked.filter((k) => ms.some((m) => m.key === k));
    addBtn.hidden = !picked.length; addBtn.textContent = action ? action : picked.length > 1 ? `Добавить ${picked.length}` : "Добавить";
    if (!items) return list.replaceChildren(h("p.muted.pad", {}, "Загружаю…"));
    if (!ms.length) return list.replaceChildren(h("p.muted.pad", {}, "Здесь будут видео, которые вы взяли с устройства или из MEGA."));
    list.replaceChildren(...ms.map((m) => h("div.item-row", {}, h("button.item" + (picked.includes(m.key) ? ".picked" : ""), { onclick: () => tap(m) },
      icon("film"), h("span.item-main", {}, h("b", {}, m.name), h("small", {}, fmtSize(m.size) + (m.inCloud || m.uploaded ? " · есть в MEGA" : busyOf(m.key) ? "" : " · только на устройстве") + (/^Обновляю копию/.test(busyOf(m.key)?.text || "") ? " · обновляю копию до 60 к/с" : ""))), state(m)),
      h("button.item-x", { "aria-label": "Убрать " + m.name, onclick: () => dropAsk(m) }, icon("close", 16)))));
  }
  function tap(m) {
    if (!(m.local && m.dur)) return toast("Ещё не готово — подождите", 2500);
    picked = picked.includes(m.key) ? picked.filter((k) => k !== m.key) : [...picked, m.key]; render();
  }
  // убрать из списка: сразу пропадает; копия стирается с устройства, оригинал в MEGA остаётся
  // ещё не в MEGA — это единственная копия для проектов (оригинал остался только в «Фото»/«Файлах»): сперва спросить
  const onlyHere = (m) => !(m.inCloud || m.uploaded);
  async function dropAsk(m) {
    if (onlyHere(m) && !(await ask("Убрать видео?", `«${m.name}» ещё не загружено в MEGA. Проекты с ним останутся без файла (оригинал в «Фото»/«Файлах» не тронется) — потом его можно будет «Восстановить».`, "Убрать"))) return;
    drop(m);
  }
  function drop(m) {
    gone.add(m.key); pending.delete(m.key); render();
    forgetLocal(m.key).catch(() => {}).finally(() => { items = (items || []).filter((x) => x.key !== m.key); gone.delete(m.key); render(); });
    toast(m.inCloud || m.uploaded ? "Убрано с устройства. Оригинал остался в MEGA" : "Убрано", 2500);
  }
  async function cleanAll() {
    const ms = shown();
    if (!ms.length) return toast("Список пуст");
    const here = ms.filter(onlyHere).length;
    if (!(await ask("Очистить список?", `${ms.length} видео пропадут из списка и с этого iPad. ` + (here ? `${here} из них ещё не в MEGA — проекты с ними останутся без файла («Восстановить»). Остальные можно снова взять «Из MEGA».` : "Оригиналы в MEGA останутся — их можно снова взять «Из MEGA»."), "Очистить"))) return;
    for (const m of ms) drop(m);
  }
  // из MEGA: сразу в списке (с ходом работы), готовые — отмечены для добавления
  function takeFromMega(ms) {
    if (ms.some((m) => !m.local && !m.proxy) && !github.has()) return toast("Для подготовки нужен токен GitHub — добавьте его в «Настройках»", 5000);
    for (const m of ms) {
      pending.set(m.key, m);
      ensure(m).then((rec) => { if (rec && !gone.has(m.key)) { if (!picked.includes(m.key)) picked.push(m.key); } })
        .catch((e) => toast(e.message, 5000))
        .finally(() => { pending.delete(m.key); load(); });
    }
    render();
  }
  async function fromDevice() {
    const fs = [...file.files]; file.value = "";
    if (!fs.length) return;
    if (!cloud.signedIn()) return toast("Сначала войдите в MEGA в «Настройках»: оригинал нужен сборщику", 5000);
    const recs = [];
    for (const f of fs) {
      try {
        const { rec, upload } = await addFromDevice(f);
        upload.then(() => toast("Оригинал в MEGA: можно экспортировать")).catch((e) => toast("Не удалось загрузить в MEGA: " + e.message, 6000));
        if (looksCompressed(rec)) toast("Похоже, iOS сжала это видео при выборе из «Фото» — в 4K выйдет хуже оригинала. Возьмите оригинал: в окне выбора «Параметры» → «Текущий», или сохраните видео в «Файлы» и выберите оттуда.", 9000);
        if (rec) recs.push(rec); else toast("Это устройство не показывает такой формат. После загрузки подготовлю копию — она появится в списке.", 6000);
      } catch (e) { toast(e.message, 5000); }
    }
    if (recs.length) { onPick(recs); s.close(); toast("Не закрывайте приложение, пока оригинал загружается в MEGA", 5000); } else load();
  }
  function done() { const recs = picked.map((k) => shown().find((m) => m.key === k)).filter(Boolean); s.close(); onPick(recs); }
  load();
}

// Окно выбора из MEGA «Исходники»: отметить видео → «Взять»; × — удалить из MEGA (в Корзину MEGA, сразу пропадает из списка).
export function openMegaPicker({ onPick }) {
  let items = null, error = null, sel = [];
  const upd = h("button.link", { "data-mega-refresh": "1", onclick: () => load(true) }, "Обновить");
  const list = h("div.list"), take = h("button.btn.primary.wide", { "data-mega-take": "1", onclick: () => { const ms = items.filter((m) => sel.includes(m.key)); s.close(); onPick(ms); } }, "Взять");
  const body = h("div.lib.mega", {},
    h("div.sec", {}, h("span", {}, "MEGA · Исходники"), h("span.sec-links", {}, upd)),
    cloud.account() ? h("p.hint.pad", {}, "Аккаунт MEGA: " + cloud.account()) : null,
    list, h("div.lib-foot", {}, take));
  const s = sheet("Из MEGA", body, { wide: true });
  // список — всегда свежий из MEGA (удалили или добавили файл в приложении MEGA — сразу видно); пока идёт — прежний с пометкой
  let fresh = false;
  async function load(refresh) {
    error = null; fresh = false; render();
    try {
      if (!items && cloud.signedIn()) { items = await library(false); render(); }   // сразу то, что уже знаем
      items = cloud.signedIn() ? await library(true) : []; fresh = true;
    } catch (e) { error = e.message; items = items || []; }
    render();
  }
  function render() {
    upd.textContent = fresh || error ? "Обновить" : "Обновляю…";
    take.hidden = !sel.length; take.textContent = sel.length > 1 ? `Взять ${sel.length}` : "Взять";
    if (!cloud.signedIn()) return list.replaceChildren(h("p.muted.pad", {}, "Войдите в MEGA в «Настройках» на главном экране."));
    if (!items) return list.replaceChildren(h("p.muted.pad", {}, "Загружаю список из MEGA…"));
    if (error) return list.replaceChildren(h("p.muted.pad", {}, error));
    if (!items.length) return list.replaceChildren(h("p.muted.pad", {}, "В папке «Исходники» нет видео."));
    list.replaceChildren(...items.map((m) => h("div.item-row", {}, h("button.item" + (sel.includes(m.key) ? ".picked" : ""), { onclick: () => { if (m.local && m.dur) return toast("Уже в «Моих видео»", 2000); sel = sel.includes(m.key) ? sel.filter((k) => k !== m.key) : [...sel, m.key]; render(); } },
      icon("film"), h("span.item-main", {}, h("b", {}, m.name), h("small", {}, fmtSize(m.size) + (m.local ? " · уже на устройстве" : m.proxy ? " · скачать копию" : " · подготовка около 4 минут"))),
      sel.includes(m.key) ? h("span.badge.on", {}, icon("check", 16)) : m.local && m.dur ? h("span.badge.ok", {}, "✓") : null),
      h("button.item-x", { "aria-label": "Удалить из MEGA " + m.name, onclick: () => del(m) }, icon("trash", 16)))));
  }
  async function del(m) {
    const used = await projectsUsing([m.key]);
    if (!(await ask("Удалить из MEGA?", `«${m.name}» уйдёт в Корзину MEGA (можно вернуть 30 дней) и пропадёт с этого устройства.` + (used.length ? ` Видео есть в проектах: ${[...new Set(used)].slice(0, 5).join(", ")} — без оригинала они не соберутся.` : ""), "Удалить"))) return;
    const i = items.indexOf(m); items = items.filter((x) => x !== m); sel = sel.filter((k) => k !== m.key); render();   // сразу пропадает
    try { await removeMedia(m, true, true); toast("Удалено — в Корзине MEGA", 2500); }
    catch (e) { items.splice(Math.max(0, i), 0, m); render(); toast("Не удалось удалить: " + e.message, 5000); }
  }
  load();
}

// Окно «Наложение»: что положить поверх основного видео.
export function openOverlayPicker({ onImage, onVideo, onShape, shapes, onClip }) {
  const file = h("input", { type: "file", accept: "image/*,video/*", hidden: true, onchange: fromDevice });
  const list = h("div.list");
  let items = null, error = null, q = "";
  const body = h("div.lib", {},
    h("button.item.accent", { onclick: () => file.click() }, icon("photo"), h("span.item-main", {}, h("b", {}, "Фото или видео с этого устройства"), h("small", {}, "Копия сама загрузится в MEGA — её возьмёт сборщик.")), file),
    h("button.item.accent", { onclick: () => { s.close(); openLibrary({ title: "Видео поверх ролика", action: "Добавить поверх", onPick: (recs) => recs.forEach(onVideo) }); } }, icon("film"), h("span.item-main", {}, h("b", {}, "Видео из MEGA"), h("small", {}, "Из папки «Исходники»."))),
    h("button.item.accent", { "data-footage": "1", onclick: () => { s.close(); openFootage({ overlay: true, onClip: onClip || onVideo, onOverlay: onVideo, onImage }); } }, icon("folder"), h("span.item-main", {}, h("b", {}, "Футажи · папки MEGA"), h("small", {}, "Видео и картинки из любых папок: миниатюры, поиск, ★"))),
    onShape ? [h("div.sec", {}, h("span", {}, "Линии и стрелки")), h("div.seg.shapes", {}, (shapes || []).map(([k, n]) => h("button", { "data-shape": k, onclick: () => { s.close(); onShape(k); } }, n)))] : null,
    h("div.sec", {}, h("span", {}, "Для монтажа ПАК · картинки и стикеры"), h("button.link", { onclick: () => load(true) }, "Обновить")),
    list);
  const s = sheet("Поверх видео", body, { wide: true, onclose: () => off() });
  const off = onMedia(render);
  async function load(refresh) {
    error = null; if (refresh) { items = null; render(); }
    try { items = cloud.signedIn() ? await packImages(refresh) : []; } catch (e) { error = e.message; items = []; }
    render();
  }
  function render() {
    if (!cloud.signedIn()) return list.replaceChildren(h("p.muted.pad", {}, "Войдите в MEGA в «Настройках», чтобы видеть картинки из «Для монтажа ПАК»."));
    if (!items) return list.replaceChildren(h("p.muted.pad", {}, "Ищу картинки…"));
    if (error) return list.replaceChildren(h("p.muted.pad", {}, error));
    if (!items.length) return list.replaceChildren(h("p.muted.pad", {}, "В «Для монтажа ПАК» не нашлось картинок (PNG, JPG, WebP)."));
    const shown = items.filter((f) => !q || (f.path + "/" + f.name).toLowerCase().includes(q.toLowerCase()));
    list.replaceChildren(items.length > 10 ? h("input.field", { placeholder: `Поиск среди ${items.length}`, value: q, oninput: (e) => { q = e.target.value; render(); list.querySelector("input").focus(); } }) : "",
      ...shown.slice(0, 80).map((f) => h("button.item", { onclick: () => pick(f) }, icon("photo"),
        h("span.item-main", {}, h("b", {}, f.name), h("small", {}, f.path.replace(/^Для монтажа ПАК\/?/, "") || "ПАК")))),
      shown.length > 80 ? h("p.hint", {}, `Показаны первые 80 из ${shown.length}. Уточните поиск.`) : "");
  }
  async function pick(f) {
    try { const rec = await addPackImage(f); s.close(); onImage(rec); } catch (e) { toast(e.message, 5000); }
  }
  async function fromDevice() {
    const fs = [...file.files]; file.value = "";
    for (const f of fs) {
      try {
        if (f.type.startsWith("image/") || /\.(png|jpe?g|webp|gif|heic)$/i.test(f.name)) {
          const { rec, upload } = await addImageFromDevice(f);
          upload.catch((e) => toast("Не удалось загрузить картинку в MEGA: " + e.message, 6000));
          s.close(); onImage(rec);
        } else {
          if (!cloud.signedIn()) throw new Error("Сначала войдите в MEGA в «Настройках»: оригинал нужен сборщику");
          const { rec, upload } = await addFromDevice(f);
          upload.catch((e) => toast("Не удалось загрузить в MEGA: " + e.message, 6000));
          if (!rec) throw new Error("Это устройство не показывает такой формат видео.");
          s.close(); onVideo(rec);
        }
      } catch (e) { toast(e.message, 5000); }
    }
  }
  load();
}

// Окно «Звуки» (как библиотека звуков CapCut): «Встроенные» (свои, синтез scripts/sfx.py — свободно), «Мои папки» —
// «Для монтажа ПАК» по разделам-подпапкам (эффекты, переходы, музыка…), ★ избранное, недавние, поиск, прослушивание.
export function openSoundPicker({ onSound }) {
  const file = h("input", { type: "file", accept: "audio/*,.mp3,.m4a,.wav,.aac", hidden: true, onchange: fromDevice });
  const fav = () => settings.get("sndFav") || [], recent = () => settings.get("sndRecent") || [];
  const idOf = (f) => (f.file ? "sfx:" + f.file : f.path + "/" + f.name);
  const groupOf = (f) => (f.file ? f.group : f.path.replace(/^Для монтажа ПАК\/?/, "").split("/")[0] || "Без раздела");
  let tab = settings.get("sndTab") || "pack", group = null, items = null, builtin = null, error = null, q = "", player = null, playing = null;
  const top = h("div"), list = h("div.list");
  const body = h("div.lib", {},
    h("button.item.accent", { onclick: () => file.click() }, icon("sound"), h("span.item-main", {}, h("b", {}, "Музыка или звук с этого устройства"), h("small", {}, "Из «Файлов». Копия сама загрузится в MEGA."))),
    file, top, list);
  const stop = () => { if (player) { player.pause(); player.src = ""; } playing = null; };
  const s = sheet("Звуки", body, { wide: true, onclose: () => { stop(); off(); } });
  const off = onMedia(render);
  async function load(refresh) {
    error = null; if (refresh) { items = null; render(); }
    try {
      builtin ||= await builtinSounds();
      if (tab === "pack" || tab === "fav" || tab === "recent") items = cloud.signedIn() ? await packAudio(refresh) : [];
    } catch (e) { error = e.message; items ||= []; }
    render();
  }
  function row(f) {
    const id = idOf(f), starred = fav().some((x) => idOf(x) === id);
    return h("div.item.snd", { "data-snd": f.name }, h("button.round.sm", { "aria-label": "Послушать", onclick: () => listen(f) }, icon(playing === id ? "pause" : "play", 16)),
      h("button.item-main", { onclick: () => pick(f) }, h("b", {}, f.name.replace(/\.[^.]+$/, "")), h("small", {}, groupOf(f) + (f.dur ? " · " + (f.dur < 10 ? f.dur.toFixed(1).replace(".", ",") + " с" : fmtTime(f.dur)) : f.size ? " · " + fmtSize(f.size) : ""))),
      h("button.round.sm" + (starred ? ".on" : ""), { "aria-label": starred ? "Из избранного" : "В избранное", "data-snd-star": "1", onclick: () => { settings.set("sndFav", starred ? fav().filter((x) => idOf(x) !== id) : [f, ...fav()]); render(); } }, icon("star", 16)),
      h("button.badge", { onclick: () => pick(f) }, "Добавить"));
  }
  function render() {
    top.replaceChildren(h("div.seg", {}, [["pack", "ПАК"], ["sfx", "Встроенные"], ["fav", "★"], ["recent", "Недавние"]].map(([k, n]) =>
      h("button" + (tab === k ? ".on" : ""), { "data-snd-tab": k, onclick: () => { tab = k; group = null; q = ""; settings.set("sndTab", k); load(); } }, n))));
    if (tab === "pack" && !cloud.signedIn()) return list.replaceChildren(h("p.muted.pad", {}, "Войдите в MEGA в «Настройках», чтобы видеть музыку и звуки из «Для монтажа ПАК»."));
    if (error) return list.replaceChildren(h("p.muted.pad", {}, error));
    let all = tab === "sfx" ? builtin : tab === "pack" ? items : tab === "fav" ? fav() : recent();
    if (!all) return list.replaceChildren(h("p.muted.pad", {}, "Ищу музыку и звуки…"));
    const groups = [...new Set(all.map(groupOf))];
    if ((tab === "pack" || tab === "sfx") && groups.length > 1) top.append(h("div.chips", {}, [null, ...groups].map((g) =>
      h("button.chip" + (group === g ? ".on" : ""), { "data-snd-group": g || "", onclick: () => { group = g; render(); } }, g || "Все"))));
    if (all.length > 8) top.append(h("input.field", { type: "search", placeholder: `Поиск среди ${all.length}`, value: q, oninput: (e) => { q = e.target.value; render(); const i = top.querySelector("input"); i.focus(); i.setSelectionRange(q.length, q.length); } }));
    if (group) all = all.filter((f) => groupOf(f) === group);
    if (q) all = all.filter((f) => (groupOf(f) + "/" + f.name).toLowerCase().includes(q.toLowerCase()));
    if (!all.length) return list.replaceChildren(h("p.muted.pad", {}, tab === "fav" ? "Отметьте звуки ☆ — они будут здесь." : tab === "recent" ? "Здесь будут звуки, которые вы добавляли." : q ? "Ничего не нашлось." : "В «Для монтажа ПАК» не нашлось звуков (MP3, M4A, WAV)."));
    list.replaceChildren(...all.slice(0, 150).map(row), all.length > 150 ? h("p.hint", {}, `Показаны первые 150 из ${all.length}. Уточните поиск или выберите раздел.`) : "");
  }
  const recOf = (f) => (f.file ? addBuiltinAudio(f) : addPackAudio(f));
  async function listen(f) {
    const id = idOf(f);
    if (playing === id) { stop(); return render(); }
    try {
      const rec = f.file ? null : await addPackAudio(f);
      stop(); player ||= new Audio(); player.src = f.file ? "sfx/" + f.file : await audioUrl(rec.key); player.play().catch(() => {}); playing = id; player.onended = () => { playing = null; render(); };
    } catch (e) { toast(e.message, 5000); }
    render();
  }
  async function pick(f) {
    try {
      const rec = await recOf(f);
      settings.set("sndRecent", [f, ...recent().filter((x) => idOf(x) !== idOf(f))].slice(0, 40));
      s.close(); onSound(rec);
    } catch (e) { toast(e.message, 5000); }
  }
  async function fromDevice() {
    const fs = [...file.files]; file.value = "";
    for (const f of fs) {
      try {
        const { rec, upload } = await addAudioFromDevice(f);
        upload.catch((e) => toast("Не удалось загрузить звук в MEGA: " + e.message, 6000));
        s.close(); onSound(rec);
      } catch (e) { toast(e.message, 5000); }
    }
  }
  load();
}

// Окно «Футажи»: подборки владельца в любых папках MEGA — папки и подпапки, миниатюры MEGA, поиск, ★ избранное, недавние.
// Нажать на плитку — сверху предпросмотр и «В ролик» (клип на основную дорожку) / «Наложение» (видео поверх).
export function openFootage({ onClip, onOverlay, onImage, overlay }) {
  const fav = () => settings.get("footFav") || [], recent = () => settings.get("footRecent") || [];
  const idOf = (f) => f.path + "/" + f.name;
  let tab = "dirs", path = settings.get("footPath") || null, q = "", data = null, found = null, error = null, pick = null, gen = 0, box = null;
  const top = h("div.foot-top"), list = h("div.foot-list");
  const s = sheet("Футажи", h("div.lib.foot", {}, top, list), { wide: true, onclose: () => { off(); stopPv(); } });
  const off = onMedia(() => { if (pick) renderPick(); });
  let pv = null; const stopPv = () => { if (pv) { pv.pause(); pv.removeAttribute("src"); pv = null; } };
  async function load() {
    const g = ++gen; error = null; data = null; found = null; render();
    if (!cloud.signedIn()) return render();
    try {
      if (tab === "dirs" && q.trim()) found = await footFind(path || PATHS.pack);
      else if (tab === "dirs") data = path ? await footFolder(path) : { dirs: ((await cloud.browse("")) || []).filter((f) => f.dir && !f.name.startsWith(".")).sort((a, b) => (b.name === PATHS.pack) - (a.name === PATHS.pack) || a.name.localeCompare(b.name, "ru")), files: [] };
    } catch (e) { error = e.message; }
    if (g === gen) render();
  }
  const go = (p) => { path = p; q = ""; pick = null; box = null; stopPv(); settings.set("footPath", p); load(); };
  function tile(f) {
    const th = h("div.th", {}, icon(FOOT_VIDEO.test(f.name) ? "film" : "photo", 28));
    footThumb(f).then((u) => { if (u) { th.style.backgroundImage = `url(${u})`; th.replaceChildren(); } });
    return h("button.ft" + (pick && idOf(pick) === idOf(f) ? ".on" : ""), { "data-foot": f.name, onclick: () => { pick = f; box = null; stopPv(); render(); } }, th,
      h("b", {}, f.name), h("small", {}, (f.size ? fmtSize(f.size) : "") + (tab !== "dirs" || q ? " · " + f.path.split("/").slice(-1)[0] : "")),
      fav().some((x) => idOf(x) === idOf(f)) ? h("i.fstar", {}, icon("star", 14)) : null);
  }
  function render() {
    top.replaceChildren(h("div.seg", {}, [["dirs", "Папки"], ["fav", "★ Избранное"], ["recent", "Недавние"]].map(([k, n]) =>
      h("button" + (tab === k ? ".on" : ""), { "data-foot-tab": k, onclick: () => { tab = k; pick = null; box = null; stopPv(); load(); } }, n))));
    if (tab === "dirs") {
      const parts = (path || "").split("/").filter(Boolean);
      top.append(h("div.foot-crumbs", {}, h("button", { onclick: () => go(null) }, "MEGA"), ...parts.flatMap((p, i) => ["›", i === parts.length - 1 ? h("b", {}, p) : h("button", { onclick: () => go(parts.slice(0, i + 1).join("/")) }, p)])),
        h("input.field", { type: "search", placeholder: "Поиск в " + (path ? "этой папке и подпапках" : "«" + PATHS.pack + "»"), value: q, "data-foot-q": "1",
          oninput: (e) => { q = e.target.value; clearTimeout(top._t); top._t = setTimeout(() => { load().then(() => { const i = top.querySelector("input"); if (i) { i.focus(); i.setSelectionRange(q.length, q.length); } }); }, 300); } }));
    }
    if (pick) top.append(renderPick());
    if (!cloud.signedIn()) return list.replaceChildren(h("p.muted.pad", {}, "Войдите в MEGA в «Настройках» на главном экране."));
    if (error) return list.replaceChildren(h("p.muted.pad", {}, error));
    let dirs = [], files = [];
    if (tab === "fav") files = fav(); else if (tab === "recent") files = recent();
    else if (found) files = found.filter((f) => (f.path + "/" + f.name).toLowerCase().includes(q.trim().toLowerCase()));
    else if (data) { dirs = data.dirs; files = data.files; }
    else return list.replaceChildren(h("p.muted.pad", {}, "Загружаю…"));
    if (!dirs.length && !files.length) return list.replaceChildren(h("p.muted.pad", {}, tab === "fav" ? "Отметьте футажи ★ — они будут здесь." : tab === "recent" ? "Здесь будут футажи, которые вы вставляли." : q ? "Ничего не нашлось." : "В этой папке нет видео и картинок."));
    list.replaceChildren(h("div.foot-grid", {},
      ...dirs.map((d) => h("button.ft.dir", { "data-foot-dir": d.name, onclick: () => go((path ? path + "/" : "") + d.name) }, h("div.th", {}, icon("folder", 34)), h("b", {}, d.name), h("small", {}, "папка"))),
      ...files.slice(0, 300).map(tile)),
      files.length > 300 ? h("p.hint", {}, `Показаны первые 300 из ${files.length}. Уточните поиск или откройте подпапку.`) : "");
  }
  function renderPick() {
    const f = pick, video = FOOT_VIDEO.test(f.name), starred = fav().some((x) => idOf(x) === idOf(f));
    box ||= h("div.foot-pick");
    const b = busyNow(f);
    const watch = video ? h("button.btn", { "data-foot-watch": "1", onclick: () => watchIt(f, box) }, icon("play", 16), f.size > 300e6 ? "Большой — только миниатюра" : "Посмотреть") : null;
    if (video && f.size > 300e6) watch.disabled = true;
    const keep = box.querySelector("video, img.pv");
    box.replaceChildren(...[keep || h("img.pv", { alt: "" })].filter(Boolean),
      h("b", {}, f.name), h("small.muted", {}, f.path + (f.size ? " · " + fmtSize(f.size) : "") + (b ? " · " + b : "")),
      h("div.row", {}, watch,
        video ? h("button.btn.primary", { "data-foot-clip": "1", onclick: () => take(f, "clip") }, icon("plus", 16), "В ролик") : null,
        h("button.btn" + (overlay || !video ? ".primary" : ""), { "data-foot-ov": "1", onclick: () => take(f, "overlay") }, icon("layers", 16), "Поверх видео"),
        h("button.btn", { "data-foot-star": "1", onclick: () => { settings.set("footFav", starred ? fav().filter((x) => idOf(x) !== idOf(f)) : [{ name: f.name, path: f.path, size: f.size, th: f.th }, ...fav()]); render(); } }, icon("star", 16), starred ? "Из избранного" : "В избранное")));
    if (!keep) { const img = box.querySelector("img.pv"); footThumb(f).then((u) => { if (u) img.src = u; else img.remove(); });
      cloud.thumb && f.th !== undefined && cloud.thumb(f.path, f.name, 1).then((bl) => { if (bl && img.isConnected) img.src = URL.createObjectURL(bl); }).catch(() => {}); }
    return box;
  }
  const busyKeys = new Map();
  function busyNow(f) { const k = busyKeys.get(idOf(f)); const b = k && busyOf(k); return b ? b.text + (b.p != null ? ` ${Math.round(b.p * 100)} %` : "…") : ""; }
  async function watchIt(f, box) {
    busyKeys.set(idOf(f), await nameKey(f.name)); renderPick();
    try {
      const blob = await footBlob(f); if (!blob || pick !== f) return;
      stopPv(); pv = h("video.pv", { controls: true, playsinline: true, autoplay: true, src: URL.createObjectURL(blob) });
      box.querySelector("img.pv, video")?.replaceWith(pv); renderPick();
    } catch (e) { toast(e.message, 4000); }
  }
  async function take(f, how) {
    const id = idOf(f); busyKeys.set(id, await nameKey(f.name)); renderPick();
    try {
      settings.set("footRecent", [{ name: f.name, path: f.path, size: f.size, th: f.th }, ...recent().filter((x) => idOf(x) !== id)].slice(0, 40));
      if (!FOOT_VIDEO.test(f.name)) { const rec = await takeFootImage(f); s.close(); return onImage(rec); }
      const rec = await takeFootage(f); if (!rec) return toast("Уже готовится — подождите", 2500);
      s.close(); (how === "clip" ? onClip : onOverlay)(rec);
    } catch (e) { toast(e.message, 6000); renderPick(); }
  }
  load();
}
