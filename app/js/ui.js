// Мелкие помощники интерфейса: элементы, значки, листы (окна снизу), сообщения.
// окна главного экрана, нужные и в редакторе (main.js кладёт сюда openSettings): без кругового импорта
export const hooks = {};
export function h(tag, attrs, ...kids) {
  const [name, ...cls] = tag.split(".");
  const e = document.createElement(name || "div");
  if (cls.length) e.className = cls.join(" ");
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith("on")) e.addEventListener(k.slice(2), v);
    else if (k === "html") e.innerHTML = v;
    else if (k === "style" && typeof v === "object") Object.assign(e.style, v);
    else if (k in e && k !== "list") e[k] = v;
    else e.setAttribute(k, v);
  }
  for (const c of kids.flat(9)) if (c != null && c !== false) e.append(c.nodeType ? c : document.createTextNode(c));
  return e;
}
const P = {
  folder: "M3 6h6l2 2h10v11H3z", search: "M10.5 17a6.5 6.5 0 100-13 6.5 6.5 0 000 13zM15.5 15.5L20 20",
  person: "M12 3.5a3.2 3.2 0 1 1 0 6.4a3.2 3.2 0 1 1 0-6.4M5.5 20.5c0-4.2 3-6.6 6.5-6.6s6.5 2.4 6.5 6.6", bgblur: "M12 6a2.6 2.6 0 1 1 0 5.2a2.6 2.6 0 1 1 0-5.2M7.5 20c0-3.4 2-5.6 4.5-5.6s4.5 2.2 4.5 5.6M3 5h.01M3 12h.01M3 19h.01M21 5h.01M21 12h.01M21 19h.01M6 8h.01M18 8h.01",
  erase: "M4 20h16M7.5 16.5l8.5-11 4.2 3.2-8.5 11H7.5zM11 10.5l4.2 3.2", sun: "M12 8a4 4 0 1 1 0 8a4 4 0 1 1 0-8M12 2v2.2M12 19.8V22M2 12h2.2M19.8 12H22M4.9 4.9l1.6 1.6M17.5 17.5l1.6 1.6M4.9 19.1l1.6-1.6M17.5 6.5l1.6-1.6", onion: "M4 6h11v11H4zM9 3h11v11",
  freeze: "M4 5h16v14H4zM10 9v6M14 9v6", reverse: "M20 12H6M10 7l-5 5 5 5M20 7v10",
  tracks: "M3 6h12M3 12h12M3 18h12M18 5l3 3-3 3M18 13v6", unlink: "M4 9h9M4 15h6M16 6v12M19 9v6M13 9l0 0",
  duck: "M3 14h3l4 4V6l-4 4H3zM14 9h7M14 15h4", panes: "M3 5h18v14H3zM14 5v14M3 13h11", star: "M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z",
  back: "M15 5l-7 7 7 7", gear: "M12 15.5a3.5 3.5 0 100-7 3.5 3.5 0 000 7zM19.4 13a7.6 7.6 0 000-2l2-1.5-2-3.4-2.3 1a7.5 7.5 0 00-1.8-1L15 3.5h-4l-.4 2.6a7.5 7.5 0 00-1.7 1l-2.4-1-2 3.4L6.6 11a7.6 7.6 0 000 2l-2 1.5 2 3.4 2.3-1a7.5 7.5 0 001.8 1l.3 2.6h4l.4-2.6a7.5 7.5 0 001.7-1l2.4 1 2-3.4z",
  plus: "M12 5v14M5 12h14", play: "M8 5v14l11-7z", pause: "M7 5h3.5v14H7zM13.5 5H17v14h-3.5z",
  undo: "M9 7L4 12l5 5M4 12h10a6 6 0 010 12h-1", redo: "M15 7l5 5-5 5M20 12H10a6 6 0 000 12h1",
  zoom: "M10.5 4a6.5 6.5 0 100 13 6.5 6.5 0 000-13zM15.2 15.2L20 20M10.5 7.8v5.4M7.8 10.5h5.4",
  copy: "M8 8h11v11H8zM5 16V5h11", stab: "M12 3v4M12 17v4M3 12h4M17 12h4M12 8a4 4 0 100 8 4 4 0 000-8zM5 5l2 2M19 19l-2-2", fx: "M12 3l2.2 5.8L20 11l-5.8 2.2L12 19l-2.2-5.8L4 11l5.8-2.2zM19 17l.6 1.4 1.4.6-1.4.6L19 21l-.6-1.4-1.4-.6 1.4-.6z", keyplus: "M10 9l5.5 6.5L10 22l-5.5-6.5zM18 2v7M14.5 5.5h7", keyminus: "M10 9l5.5 6.5L10 22l-5.5-6.5zM14.5 5.5h7", expand: "M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5", shrink: "M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5", transition: "M4 5h7v14H4zM13 5l7 7-7 7", split: "M12 3v18M7 8l-3 4 3 4M17 8l3 4-3 4", trash: "M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13",
  crop: "M7 3v14h14M3 7h14v14", color: "M12 3a9 9 0 100 18c1.5 0 2-1 2-2s-.7-1.6-.7-2.5c0-1 .8-1.5 1.7-1.5H17a4 4 0 004-4c0-4.4-4-8-9-8zM7.5 12.5h.01M9.5 8h.01M14.5 7.5h.01",
  share: "M12 15V3M8 7l4-4 4 4M5 12v8h14v-8", cloud: "M7 18a4.5 4.5 0 01-.6-9A6 6 0 0118 10.5 3.8 3.8 0 0117.5 18z",
  device: "M8 3h8a2 2 0 012 2v14a2 2 0 01-2 2H8a2 2 0 01-2-2V5a2 2 0 012-2zM11 18h2", check: "M5 12.5l4.5 4.5L19 7.5",
  close: "M6 6l12 12M18 6L6 18", film: "M4 5h16v14H4zM8 5v14M16 5v14M4 9.7h4M4 14.3h4M16 9.7h4M16 14.3h4", more: "M6 12h.01M12 12h.01M18 12h.01",
  zoomin: "M11 4a7 7 0 100 14 7 7 0 000-14zM20 20l-4-4M11 8v6M8 11h6", zoomout: "M11 4a7 7 0 100 14 7 7 0 000-14zM20 20l-4-4M8 11h6",
  sound: "M4 10v4h3l5 4V6l-5 4zM16 9a4 4 0 010 6M18.5 6.5a8 8 0 010 11", arrow: "M4 18C9 10 13 8 20 6M14 5l6 1-2 6", layout: "M3 5h18v14H3zM12 5v14M3 12h9", lup: "M12 3l-6 6h4v6h4V9h4zM5 19h14", magnet: "M6 4v8a6 6 0 0012 0V4h-4v8a2 2 0 01-4 0V4zM6 8h4M14 8h4", flag: "M5 21V4M5 4h11l-2 4 2 4H5", ldown: "M12 21l6-6h-4V9h-4v6H6zM5 5h14", spark: "M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8zM19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z", text: "M4 6h16v11H9l-4 3v-3H4zM8 10.5h8M8 13.5h5", mask: "M4 5h16v14H4zM12 8.5a3.5 3.5 0 100 7 3.5 3.5 0 000-7z", layers: "M12 4l8 4-8 4-8-4zM4 12l8 4 8-4M4 16l8 4 8-4", type: "M5 6V4h14v2M12 4v16M9 20h6", speed: "M12 13l4-4M4 18a8 8 0 1116 0", magic: "M4 20L15 9M14 4v3M19 9h-3M17.5 5.5l-2 2M7 3l.7 1.8L9.5 5.5 7.7 6.2 7 8l-.7-1.8L4.5 5.5l1.8-.7zM19 14l.5 1.3 1.3.5-1.3.5L19 17.6l-.5-1.3-1.3-.5 1.3-.5z", photo: "M4 5h16v14H4zM8.5 10a1.5 1.5 0 100-3 1.5 1.5 0 000 3zM20 15l-5-5-9 9", down: "M12 4v12M7 11l5 5 5-5M5 20h14",
};
export function icon(name, size = 24) {
  const fill = name === "play" || name === "pause";
  return h("span.ic", { html: `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="${fill ? "currentColor" : "none"}" stroke="${fill ? "none" : "currentColor"}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="${P[name]}"/></svg>` });
}
const layer = () => document.getElementById("layer");
// Лист: окно поверх экрана (на iPhone выезжает снизу, на iPad — по центру). Возвращает { el, body, close }.
export function sheet(title, body, { onclose, wide } = {}) {
  const close = () => { if (!back.isConnected) return; back.remove(); onclose && onclose(); };
  const box = h("div.sheet" + (wide ? ".wide" : ""), { role: "dialog", "aria-label": title },
    h("div.sheet-head", {}, h("div.sheet-title", {}, title), h("button.round", { onclick: close, "aria-label": "Закрыть" }, icon("close", 18))),
    h("div.sheet-body", {}, body));
  const back = h("div.backdrop", { onpointerdown: (e) => { if (e.target === back) close(); } }, box);
  const onEsc = (e) => { if (!back.isConnected) return document.removeEventListener("keydown", onEsc); if (e.key === "Escape" && back === [...document.querySelectorAll(".backdrop")].at(-1)) { e.stopPropagation(); close(); } };
  document.addEventListener("keydown", onEsc);   // Esc закрывает окно (верхнее)
  layer().append(back);
  return { el: box, body: box.querySelector(".sheet-body"), close };
}
let toastT;
export function toast(msg, ms = 2600) {
  document.querySelector(".toast")?.remove();
  const t = h("div.toast", {}, msg);
  layer().append(t);
  clearTimeout(toastT);
  toastT = setTimeout(() => t.remove(), ms);
}
export function ask(title, text, okLabel = "Удалить", danger = true) {
  return new Promise((res) => {
    let done = false;
    const s = sheet(title, [
      text && h("p.muted", {}, text),
      h("div.row-btns", {},
        h("button.btn", { onclick: () => s.close() }, "Отмена"),
        h("button.btn" + (danger ? ".danger" : ".primary"), { onclick: () => { done = true; s.close(); } }, okLabel)),
    ], { onclose: () => res(done) });
  });
}
export function askText(title, value, placeholder = "") {
  return new Promise((res) => {
    let out = null;
    const inp = h("input.field", { value, placeholder, onkeydown: (e) => { if (e.key === "Enter") ok(); } });
    const ok = () => { out = inp.value.trim(); s.close(); };
    const s = sheet(title, [inp, h("div.row-btns", {}, h("button.btn", { onclick: () => s.close() }, "Отмена"), h("button.btn.primary", { onclick: ok }, "Готово"))],
      { onclose: () => res(out) });
    setTimeout(() => { inp.focus(); inp.select(); }, 50);
  });
}
export const fmtTime = (t, frac = false) => {
  t = Math.max(0, t || 0);
  const m = Math.floor(t / 60), s = Math.floor(t % 60);
  return `${m}:${String(s).padStart(2, "0")}` + (frac ? "," + Math.floor((t % 1) * 10) : "");
};
export const fmtSize = (b) => b >= 1e9 ? (b / 1e9).toFixed(1).replace(".", ",") + " ГБ" : Math.max(1, Math.round(b / 1e6)) + " МБ";
export const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
export const fill = (el, ...kids) => el.replaceChildren(...kids.flat(9).filter((k) => k != null && k !== false));

// Ползунки — стрелками клавиатуры (iPad с клавиатурой и мышью): нажали на ползунок — он «активный» (рамка);
// ↑ / → — прибавить на шаг, ↓ / ← — убавить, с Shift — шаг ×10, Esc или касание в другом месте — снять.
// Изменение идёт тем же путём, что и движение пальцем (события pointerdown → input → change), поэтому
// отмена стрелкой «назад» и сохранение работают как обычно. Safari не даёт ползунку фокус от касания —
// поэтому свой обработчик, а не встроенный в браузер.
let kbRange = null, kbT = 0;
const kbSet = (el) => { if (kbRange && kbRange !== el) kbRange.classList.remove("kb-on"); kbRange = el; el?.classList.add("kb-on"); };   // выбранный — синий кружок
if (typeof window !== "undefined" && !window.__kbRanges) {
  window.__kbRanges = true;
  window.addEventListener("pointerdown", (e) => {
    const r = e.target.closest && e.target.closest('input[type="range"]');
    if (r) kbSet(r); else if (kbRange && !e.target.closest(".sl, label")) kbSet(null);
  }, true);
  window.addEventListener("keydown", (e) => {
    if (!kbRange) return;
    if (!kbRange.isConnected) {   // окно перерисовалось — тот же ползунок по подписи
      const lb = kbRange.getAttribute("aria-label"), again = lb && [...document.querySelectorAll('input[type="range"]')].find((x) => x.getAttribute("aria-label") === lb);
      kbRange = null; if (again) kbSet(again); else return;
    }
    if (kbRange.disabled || kbRange.offsetParent === null) { kbSet(null); return; }
    if (e.key === "Escape") { kbSet(null); return; }
    const up = e.key === "ArrowUp" || e.key === "ArrowRight", down = e.key === "ArrowDown" || e.key === "ArrowLeft";
    if (!up && !down) return;
    const t = e.target;
    if (t && t !== kbRange && t.closest && t.closest("input:not([type=range]), textarea, [contenteditable]")) return;   // печатают текст
    e.preventDefault(); e.stopImmediatePropagation();
    const min = +kbRange.min || 0, max = kbRange.max === "" ? 100 : +kbRange.max, st = kbRange.step === "any" || !+kbRange.step ? (max - min) / 100 : +kbRange.step;
    const d = st * (e.shiftKey ? 10 : 1) * (up ? 1 : -1), v = Math.min(max, Math.max(min, +kbRange.value + d));
    const dec = (String(st).split(".")[1] || "").length;
    if (Date.now() - kbT > 800) kbRange.dispatchEvent(new Event("pointerdown", { bubbles: true }));   // новая серия нажатий — новая точка отмены
    kbT = Date.now();
    kbRange.value = String(+v.toFixed(Math.min(6, dec + 1)));
    kbRange.dispatchEvent(new Event("input", { bubbles: true }));
    kbRange.dispatchEvent(new Event("change", { bubbles: true }));
  }, true);
}
