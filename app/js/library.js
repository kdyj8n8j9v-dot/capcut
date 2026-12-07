// Окно «Медиа»: видео из MEGA «Исходники» и с этого устройства.
import { h, icon, sheet, toast, fmtSize, fmtTime } from "./ui.js";
import { cloud } from "./cloud.js";
import { github } from "./github.js";
import { ask } from "./ui.js";
import { library, ensure, addFromDevice, onMedia, busyOf, removeMedia, projectsUsing, hiddenCount, showHidden, addImageFromDevice, packImages, addPackImage, addAudioFromDevice, packAudio, addPackAudio, audioUrl } from "./media.js";

export function openLibrary({ onPick }) {
  let items = null, error = null, picked = [];
  const list = h("div.list"), addBtn = h("button.btn.primary.wide", { onclick: done }, "Добавить");
  const file = h("input", { type: "file", accept: "video/*", multiple: true, hidden: true, onchange: fromDevice });
  const body = h("div.lib", {},
    h("button.item.accent", { onclick: () => file.click() }, icon("device"), h("span.item-main", {}, h("b", {}, "С этого устройства"), h("small", {}, "«Фото» или «Файлы». Оригинал сам загрузится в MEGA.")), file),
    h("div.sec", {}, h("span", {}, "MEGA · Исходники"), h("span.sec-links", {}, h("button.link.danger-link", { "data-clean": "all", onclick: () => clean(items || []) }, "Очистить"),
      h("button.link", { onclick: () => load(true) }, "Обновить"))),
    list, h("div.lib-foot", {}, addBtn));
  // очистка: убрать копии с устройства (место) или удалить и из MEGA (в Корзину MEGA — можно вернуть)
  function clean(ms) {
    if (!ms.length) return toast("Список пуст");
    const one = ms.length === 1, what = one ? `«${ms[0].name}»` : `${ms.length} видео`;
    const run = async (cloudToo) => {
      c.close();
      if (cloudToo) {
        const used = await projectsUsing(ms.map((m) => m.key));
        if (used.length && !(await ask("Видео есть в проектах", `Оно используется в: ${[...new Set(used)].slice(0, 5).join(", ")}. Без оригинала эти проекты не соберутся. Всё равно удалить?`, "Удалить"))) return;
      }
      let bad = 0;
      for (const m of ms) { try { await removeMedia(m, cloudToo); } catch { bad++; } }
      picked = picked.filter((k) => !ms.some((m) => m.key === k));
      toast(bad ? `Не удалось удалить: ${bad}` : cloudToo ? "Удалено. В MEGA файлы лежат в Корзине — их можно вернуть 30 дней" : "Убрано из списка и с устройства. В MEGA всё осталось");
      load(cloudToo);
    };
    const c = sheet(one ? "Убрать видео" : "Очистить список", [
      h("p.muted", {}, `Что сделать с ${what}?`),
      h("button.btn.wide", { "data-clean-local": "1", onclick: () => run(false) }, "Убрать из списка"),
      h("p.hint", {}, "Пропадёт из списка и освободит место на iPad. Оригиналы в MEGA останутся — их можно вернуть ссылкой «Показать убранные»."),
      h("button.btn.wide.danger", { "data-clean-cloud": "1", onclick: () => run(true) }, "Удалить из MEGA и с устройства"),
      h("p.hint", {}, "Оригиналы и копии уйдут в Корзину MEGA (их можно вернуть в приложении MEGA)."),
      h("button.btn.wide", { onclick: () => c.close() }, "Отмена")]);
  }
  const s = sheet("Медиа", body, { wide: true, onclose: () => off() });
  let reT; const off = onMedia(() => { render(); clearTimeout(reT); reT = setTimeout(() => s.el.isConnected && load(), 400); });

  async function load(refresh) {
    error = null; if (refresh) { items = null; render(); }
    try { items = cloud.signedIn() ? await library(refresh) : []; } catch (e) { error = e.message; items = []; }
    render();
  }
  function state(m) {
    const b = busyOf(m.key);
    if (b) return h("span.badge.busy", {}, b.text + (b.p != null ? ` ${Math.round(b.p * 100)} %` : "…"));
    if (m.local && m.dur) return picked.includes(m.key) ? h("span.badge.on", {}, icon("check", 16)) : h("span.badge.ok", {}, fmtTime(m.dur));
    if (m.local || m.proxy) return h("span.badge", {}, icon("down", 16), "Скачать");
    return h("span.badge", {}, "Подготовить");
  }
  function render() {
    addBtn.hidden = !picked.length; addBtn.textContent = picked.length > 1 ? `Добавить ${picked.length}` : "Добавить";
    if (!cloud.signedIn()) return list.replaceChildren(h("p.muted.pad", {}, "Чтобы видеть свои видео из MEGA, войдите в MEGA в «Настройках» на главном экране."));
    if (!items) return list.replaceChildren(h("p.muted.pad", {}, "Загружаю список…"));
    if (error) return list.replaceChildren(h("p.muted.pad", {}, error));
    const nh = hiddenCount(), more = nh ? [h("button.link.pad", { "data-show-hidden": "1", onclick: () => { showHidden(); load(); } }, `Показать убранные (${nh})`)] : [];
    if (!items.length) return list.replaceChildren(h("p.muted.pad", {}, nh ? "Список пуст." : "В папке «Исходники» пока нет видео."), ...more);
    list.replaceChildren(...more.slice(0, 0), ...items.map((m) => h("div.item-row", {}, h("button.item" + (picked.includes(m.key) ? ".picked" : ""), { onclick: () => tap(m) },
      icon("film"), h("span.item-main", {}, h("b", {}, m.name), h("small", {}, fmtSize(m.size) + (m.local ? " · на устройстве" : m.proxy ? " · в MEGA" : " · нужна подготовка, около 4 минут"))), state(m)),
      h("button.item-x", { "aria-label": "Убрать " + m.name, onclick: () => clean([m]) }, icon("close", 16)))), ...more);
  }
  async function tap(m) {
    if (busyOf(m.key)) return;
    if (m.local && m.dur) { picked = picked.includes(m.key) ? picked.filter((k) => k !== m.key) : [...picked, m.key]; return render(); }
    if (!m.local && !m.proxy && !github.has()) return toast("Для подготовки нужен токен GitHub — добавьте его в «Настройках»");
    try {
      const rec = await ensure(m);
      if (rec) { Object.assign(m, rec, { local: true }); picked.push(m.key); }
    } catch (e) { toast(e.message, 5000); }
    load();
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
  function done() { const recs = picked.map((k) => items.find((m) => m.key === k)).filter(Boolean); s.close(); onPick(recs); }
  load();
}

// Окно «Наложение»: что положить поверх основного видео.
export function openOverlayPicker({ onImage, onVideo }) {
  const file = h("input", { type: "file", accept: "image/*,video/*", hidden: true, onchange: fromDevice });
  const list = h("div.list");
  let items = null, error = null, q = "";
  const body = h("div.lib", {},
    h("button.item.accent", { onclick: () => file.click() }, icon("photo"), h("span.item-main", {}, h("b", {}, "Фото или видео с этого устройства"), h("small", {}, "Копия сама загрузится в MEGA — её возьмёт сборщик.")), file),
    h("button.item.accent", { onclick: () => { s.close(); openLibrary({ onPick: (recs) => recs.forEach(onVideo) }); } }, icon("film"), h("span.item-main", {}, h("b", {}, "Видео из MEGA"), h("small", {}, "Из папки «Исходники»."))),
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
