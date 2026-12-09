// Окно «Медиа»: видео, уже взятые на это устройство (их можно сразу добавить в проект), и откуда взять новые —
// с устройства или из MEGA «Исходники» (отдельное окно выбора). Убрать из списка — сразу, без ожидания MEGA.
import { h, icon, sheet, toast, fmtSize, fmtTime } from "./ui.js";
import { cloud } from "./cloud.js";
import { github } from "./github.js";
import { ask } from "./ui.js";
import { library, localLibrary, ensure, addFromDevice, onMedia, busyOf, removeMedia, forgetLocal, projectsUsing, addImageFromDevice, packImages, addPackImage, addAudioFromDevice, packAudio, addPackAudio, audioUrl } from "./media.js";

export function openLibrary({ onPick, title, action }) {
  let items = null, picked = [];
  const pending = new Map();   // взятые из MEGA, пока скачиваются/готовятся (в списке — с ходом работы)
  const gone = new Set();      // только что убранные: не возвращаются в список, пока идёт удаление
  const list = h("div.list"), addBtn = h("button.btn.primary.wide", { onclick: done }, action || "Добавить");
  const file = h("input", { type: "file", accept: "video/*", multiple: true, hidden: true, onchange: fromDevice });
  const body = h("div.lib", {},
    h("button.item.accent", { onclick: () => file.click() }, icon("device"), h("span.item-main", {}, h("b", {}, "С этого устройства"), h("small", {}, "«Фото» или «Файлы». Оригинал сам загрузится в MEGA.")), file),
    h("button.item.accent", { "data-from-mega": "1", onclick: () => openMegaPicker({ onPick: takeFromMega }) }, icon("film"), h("span.item-main", {}, h("b", {}, "Из MEGA · Исходники"), h("small", {}, "Видео, которые уже лежат в MEGA."))),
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
    if (b) return h("span.badge.busy", {}, b.text + (b.p != null ? ` ${Math.round(b.p * 100)} %` : "…"));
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
      icon("film"), h("span.item-main", {}, h("b", {}, m.name), h("small", {}, fmtSize(m.size) + (m.inCloud || m.uploaded ? " · есть в MEGA" : busyOf(m.key) ? "" : " · только на устройстве"))), state(m)),
      h("button.item-x", { "aria-label": "Убрать " + m.name, onclick: () => drop(m) }, icon("close", 16)))));
  }
  function tap(m) {
    if (!(m.local && m.dur)) return toast("Ещё не готово — подождите", 2500);
    picked = picked.includes(m.key) ? picked.filter((k) => k !== m.key) : [...picked, m.key]; render();
  }
  // убрать из списка: сразу пропадает; копия стирается с устройства, оригинал в MEGA остаётся
  function drop(m) {
    gone.add(m.key); pending.delete(m.key); render();
    forgetLocal(m.key).catch(() => {}).finally(() => { items = (items || []).filter((x) => x.key !== m.key); gone.delete(m.key); render(); });
    toast(m.inCloud || m.uploaded ? "Убрано с устройства. Оригинал остался в MEGA" : "Убрано", 2500);
  }
  async function cleanAll() {
    const ms = shown();
    if (!ms.length) return toast("Список пуст");
    if (!(await ask("Очистить список?", `${ms.length} видео пропадут из списка и с этого iPad. Оригиналы в MEGA останутся — их можно снова взять «Из MEGA».`, "Очистить"))) return;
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
export function openOverlayPicker({ onImage, onVideo, onShape, shapes }) {
  const file = h("input", { type: "file", accept: "image/*,video/*", hidden: true, onchange: fromDevice });
  const list = h("div.list");
  let items = null, error = null, q = "";
  const body = h("div.lib", {},
    h("button.item.accent", { onclick: () => file.click() }, icon("photo"), h("span.item-main", {}, h("b", {}, "Фото или видео с этого устройства"), h("small", {}, "Копия сама загрузится в MEGA — её возьмёт сборщик.")), file),
    h("button.item.accent", { onclick: () => { s.close(); openLibrary({ onPick: (recs) => recs.forEach(onVideo) }); } }, icon("film"), h("span.item-main", {}, h("b", {}, "Видео из MEGA"), h("small", {}, "Из папки «Исходники»."))),
    onShape ? [h("div.sec", {}, h("span", {}, "Линии и стрелки")), h("div.seg.shapes", {}, (shapes || []).map(([k, n]) => h("button", { "data-shape": k, onclick: () => { s.close(); onShape(k); } }, n)))] : null,
    h("div.sec", {}, h("span", {}, "Для монтажа ПАК · картинки и стикеры"), h("button.link", { onclick: () => load(true) }, "Обновить")),
    list);
  const s = sheet("Наложение", body, { wide: true, onclose: () => off() });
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

// Окно «Музыка и звуки»: с устройства или из «Для монтажа ПАК» (с прослушиванием перед добавлением).
export function openSoundPicker({ onSound }) {
  const file = h("input", { type: "file", accept: "audio/*,.mp3,.m4a,.wav,.aac", hidden: true, onchange: fromDevice });
  const list = h("div.list");
  let items = null, error = null, q = "", player = null, playing = null;
  const body = h("div.lib", {},
    h("button.item.accent", { onclick: () => file.click() }, icon("sound"), h("span.item-main", {}, h("b", {}, "Музыка или звук с этого устройства"), h("small", {}, "Из «Файлов». Копия сама загрузится в MEGA — её возьмёт сборщик.")), file),
    h("div.sec", {}, h("span", {}, "Для монтажа ПАК · музыка и звуки"), h("button.link", { onclick: () => load(true) }, "Обновить")),
    list);
  const stop = () => { if (player) { player.pause(); player.src = ""; } playing = null; };
  const s = sheet("Музыка и звуки", body, { wide: true, onclose: () => { stop(); off(); } });
  const off = onMedia(render);
  async function load(refresh) {
    error = null; if (refresh) { items = null; render(); }
    try { items = cloud.signedIn() ? await packAudio(refresh) : []; } catch (e) { error = e.message; items = []; }
    render();
  }
  function render() {
    if (!cloud.signedIn()) return list.replaceChildren(h("p.muted.pad", {}, "Войдите в MEGA в «Настройках», чтобы видеть музыку и звуки из «Для монтажа ПАК»."));
    if (!items) return list.replaceChildren(h("p.muted.pad", {}, "Ищу музыку и звуки…"));
    if (error) return list.replaceChildren(h("p.muted.pad", {}, error));
    if (!items.length) return list.replaceChildren(h("p.muted.pad", {}, "В «Для монтажа ПАК» не нашлось звуков (MP3, M4A, WAV)."));
    const shown = items.filter((f) => !q || (f.path + "/" + f.name).toLowerCase().includes(q.toLowerCase()));
    list.replaceChildren(items.length > 10 ? h("input.field", { placeholder: `Поиск среди ${items.length}`, value: q, oninput: (e) => { q = e.target.value; render(); list.querySelector("input").focus(); } }) : "",
      ...shown.slice(0, 100).map((f) => {
        const id = f.path + "/" + f.name;
        return h("div.item.snd", {},
          h("button.round.sm", { "aria-label": "Послушать", onclick: () => listen(f) }, icon(playing === id ? "pause" : "play", 16)),
          h("button.item-main", { onclick: () => pick(f) }, h("b", {}, f.name), h("small", {}, (f.path.replace(/^Для монтажа ПАК\/?/, "") || "ПАК"))),
          h("button.badge", { onclick: () => pick(f) }, "Добавить"));
      }),
      shown.length > 100 ? h("p.hint", {}, `Показаны первые 100 из ${shown.length}. Уточните поиск.`) : "");
  }
  async function listen(f) {
    const id = f.path + "/" + f.name;
    if (playing === id) { stop(); return render(); }
    try {
      const rec = await addPackAudio(f);
      stop(); player ||= new Audio(); player.src = await audioUrl(rec.key); player.play().catch(() => {}); playing = id; player.onended = () => { playing = null; render(); };
    } catch (e) { toast(e.message, 5000); }
    render();
  }
  async function pick(f) {
    try { const rec = await addPackAudio(f); s.close(); onSound(rec); } catch (e) { toast(e.message, 5000); }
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
