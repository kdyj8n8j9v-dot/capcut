// Панель «Субтитры»: шаблоны, текст, шрифт, цвет, анимация; редактор одной строки; палитра цветов.
import { h, icon, sheet, toast, askText, ask, fmtTime, clamp } from "./ui.js";
import { settings } from "./store.js";
import { cloud } from "./cloud.js";
import { WORD_IN, FONTS, HAND_FONTS, SUB_DEFAULT, PRESETS, ANIM_IN, ANIM_OUT, ANIM_LOOP, HL, drawSubs } from "./subs.mjs";
import { packFonts, useFont, fontReady, haveLocal } from "./fonts.js";
import { favStar, favSort, easePicker, favList, recentList, useRecent } from "./fav.js";

// плитки стилей рисуются не все сразу при открытии панели, а по кадрам (≤6 мс за кадр): панель появляется сразу
const paintQ = new Set(); let paintRaf = 0;
const later = (f) => { paintQ.add(f); if (!paintRaf) paintRaf = requestAnimationFrame(paintRun); };
function paintRun() { paintRaf = 0; const t = performance.now(); for (const f of paintQ) { paintQ.delete(f); f(); if (performance.now() - t > 6 && paintQ.size) { paintRaf = requestAnimationFrame(paintRun); break; } } }

// ——— цвет: #rrggbb ↔ тон, насыщенность, яркость
function toHsv(hex) {
  const n = parseInt((hex || "#ffffff").slice(1), 16), r = (n >> 16 & 255) / 255, g = (n >> 8 & 255) / 255, b = (n & 255) / 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
  let hh = 0;
  if (d) hh = mx === r ? ((g - b) / d + 6) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [hh * 60, mx ? d / mx : 0, mx];
}
function toHex(hh, s, v) {
  const f = (n) => { const k = (n + hh / 60) % 6; return Math.round(255 * (v - v * s * Math.max(0, Math.min(k, 4 - k, 1)))).toString(16).padStart(2, "0"); };
  return "#" + f(5) + f(3) + f(1);
}
const QUICK = ["#ffffff", "#000000", "#ffd60a", "#ff9f0a", "#ff453a", "#ff375f", "#bf5af2", "#5e5ce6", "#0a84ff", "#40c8e0", "#30d158", "#a2845e"];
// Палитра: быстрые цвета, недавние, поле «насыщенность × яркость», полоса тона, код цвета.
export function colorPicker(get, set, begin) {
  let [hue, sat, val] = toHsv(get());
  const sq = h("div.cp-sq"), dot = h("i"), hueIn = h("input.cp-hue", { type: "range", min: 0, max: 359, step: 1, "aria-label": "Тон" });
  const hex = h("input.field.cp-hex", { maxLength: 7, "aria-label": "Код цвета", autocapitalize: "off", spellcheck: false });
  const quick = h("div.cp-quick");
  sq.append(dot);
  const paint = (fromHex) => {
    sq.style.background = `linear-gradient(to top, #000, rgba(0,0,0,0)), linear-gradient(to right, #fff, hsl(${hue},100%,50%))`;
    dot.style.left = sat * 100 + "%"; dot.style.top = (1 - val) * 100 + "%"; dot.style.background = toHex(hue, sat, val);
    hueIn.value = hue; if (!fromHex) hex.value = toHex(hue, sat, val).toUpperCase();
    const recent = settings.get("colors") || [];
    quick.replaceChildren(...[...QUICK, ...recent.filter((c) => !QUICK.includes(c)).slice(0, 6)].map((c) => h("button" + (c === get() ? ".on" : ""), { style: { background: c }, "aria-label": "Цвет " + c, onclick: () => { begin(); [hue, sat, val] = toHsv(c); set(c); paint(); } })));
  };
  const remember = () => { const c = get(); if (!QUICK.includes(c)) settings.set("colors", [c, ...(settings.get("colors") || []).filter((x) => x !== c)].slice(0, 6)); };
  const pick = (e) => { const r = sq.getBoundingClientRect(); sat = clamp((e.clientX - r.left) / r.width, 0, 1); val = 1 - clamp((e.clientY - r.top) / r.height, 0, 1); set(toHex(hue, sat, val)); paint(); };
  sq.addEventListener("pointerdown", (e) => { begin(); sq.setPointerCapture(e.pointerId); pick(e); });
  sq.addEventListener("pointermove", (e) => { if (sq.hasPointerCapture(e.pointerId)) pick(e); });
  sq.addEventListener("pointerup", () => { remember(); paint(); });
  hueIn.addEventListener("pointerdown", begin);
  hueIn.addEventListener("input", () => { hue = +hueIn.value; if (sat < 0.05) sat = 1; if (val < 0.05) val = 1; set(toHex(hue, sat, val)); paint(); });
  hueIn.addEventListener("change", () => { remember(); paint(); });
  hex.addEventListener("change", () => { let v = hex.value.trim(); if (!v.startsWith("#")) v = "#" + v; if (/^#[0-9a-f]{6}$/i.test(v)) { begin(); [hue, sat, val] = toHsv(v); set(v.toLowerCase()); remember(); paint(true); } else paint(); });
  paint();
  return h("div.cp", {}, quick, sq, h("div.cp-row", {}, hueIn, hex));
}

// Записать новый текст строки. Каждая строчка текста (через Enter) становится отдельным субтитром.
export function applyLineText(api, l, value) {
  const src = api.P.words[l.key], n = l.i1 - l.i0 + 1;
  const pieces = value.split("\n").map((x) => x.trim().split(/\s+/).filter(Boolean)).filter((x) => x.length), flat = pieces.flat();
  if (pieces.length <= 1 && flat.join(" ") === l.raw) return false;
  if (!flat.length) { api.change(() => src.splice(l.i0, n)); return true; }
  const a = src[l.i0].start, b = src[l.i1].end, tail = { br: src[l.i1].br, nb: src[l.i1].nb };
  const neu = flat.length === n ? flat.map((x, k) => ({ ...src[l.i0 + k], text: x }))
    : flat.map((x, k) => ({ text: x, start: a + (b - a) * k / flat.length, end: a + (b - a) * (k + 1) / flat.length, ...(k === 0 && src[l.i0].ls ? { ls: src[l.i0].ls } : {}) }));
  let at = 0;
  pieces.forEach((pc, pi) => { for (let k = 0; k < pc.length; k++) { const w = neu[at + k]; delete w.br; delete w.nb; if (k === pc.length - 1) { if (pi < pieces.length - 1) w.br = true; else { if (tail.br) w.br = true; if (tail.nb) w.nb = true; } } else if (pieces.length > 1 || flat.length !== n) w.nb = true; } at += pc.length; });
  api.change(() => src.splice(l.i0, n, ...neu));
  return true;
}
let wordsOpen = false, tab = 0, colorTab = 0, animTab = 0, fontQuery = "", packList = null, packLocal = new Set(), packErr = "";

// api: { P, cur, st, lines, change(fn), live(), begin, slider, head, rerender, seek, playLine, makeSubs, making, toastErr }
export function subsPanel(api) {
  const { P, change, live, begin, slider, head, rerender } = api, cur = api.cur(), st = api.st;
  const lines = api.lines(), scope = api.scope(), wordMode = scope === "word", rowMode = scope === "row";
  const GATE = ["cloud", "stroke", "bg", "shadow", "glow"];   // ползунки, которые открывают дополнительные настройки
  const sl = (label, key, min, max, show, step) => {
    const el = slider(label, () => api.cur()[key], (v) => { st()[key] = v; live(); }, { min, max, step, def: SUB_DEFAULT[key], show });
    if (GATE.includes(key)) el.querySelector("input").addEventListener("change", rerender);
    return el;
  };
  const pct = (v) => Math.round(v * 100), sec = (v) => v.toFixed(2).replace(".", ",") + " с";
  const seg = (items, on, pick, scroll = true) => h("div.seg" + (scroll ? ".scroll" : ""), {}, items.map(([k, n]) => h("button" + (on === k ? ".on" : ""), { onclick: () => pick(k) }, n)));
  const picker = (key) => colorPicker(() => api.cur()[key] || "#ffffff", (c) => { st()[key] = c; live(); }, begin);
  const toggle = (label, key) => h("button.check" + (cur[key] ? ".on" : ""), { onclick: () => change(() => st()[key] = !cur[key]) }, h("i", {}, cur[key] ? icon("check", 14) : null), label);
  const tiles = (list, on, pick) => h("div.tiles", {}, list.map(([k, n]) => h("button" + (on === k ? ".on" : ""), { onclick: () => pick(k) }, n)));
  // плитки анимаций: на каждой кнопке анимация играет сама
  const animTiles = (list, on, pick, kind) => {
    const cvs = [], t0 = performance.now();
    const box = h("div.tiles.anim", {}, favSort("anim-" + kind, list).map(([k, n]) => { const cv = h("canvas", { width: 180, height: 76 }); cvs.push([cv, k]); return h("button" + (on === k ? ".on" : ""), { onclick: () => { useRecent("anim-" + kind, k); pick(k); }, "aria-label": n }, cv, k !== "none" && favStar("anim-" + kind, k, rerender), h("span", {}, n)); }));
    const base = { font: "Montserrat", size: 0.2, x: 0.5, y: 0.5, color: "#ffffff", stroke: 0, shadow: 0, hl: "none", in: "none", out: "none", loop: "none", maxChars: 99, hlColor: "#ffd60a" };
    const one = (a, b) => [{ start: a, end: b, words: [{ text: "Текст", start: a, end: b }] }];
    const three = [{ start: -1, end: 9, words: ["Раз", "два", "три"].map((x, i) => ({ text: x, start: 0.15 + i * 0.6, end: 0.7 + i * 0.6 })) }];
    let odd = false;
    const frame = (now) => {
      if (!box.isConnected && now - t0 > 800) return;
      requestAnimationFrame(frame);
      if ((odd = !odd) || !box.isConnected) return;
      const sec = (now - t0) / 1000, tt = sec % 2;
      for (const [cv, k] of cvs) {
        const c = cv.getContext("2d"); c.clearRect(0, 0, 180, 76);
        if (kind === "in") drawSubs(c, 180, 76, tt, one(0.25, 9), { ...base, in: k, inDur: 0.7 });
        else if (kind === "out") drawSubs(c, 180, 76, tt, one(-1, 1.5), { ...base, out: k, outDur: 0.7 });
        else if (kind === "loop") drawSubs(c, 180, 76, sec + 1, one(0, 1e9), { ...base, loop: k });
        else drawSubs(c, 180, 76, tt, three, { ...base, size: 0.13, hl: k });
      }
    };
    useFont("Montserrat").catch(() => {}); requestAnimationFrame(frame);
    return box;
  };
  let body;

  if (tab === 0) {            // ——— стили
    const mine = settings.get("subStyles") || [];
    const apply = (v) => { useFont(v.font).catch(() => {}); change(() => api.applyStyle(v)); api.playLine(); };
    const same = (v) => Object.keys(v).every((k) => ["x", "y", "rot", "shift"].includes(k) || cur[k] === v[k]);
    const tile = (name, v, del) => {
      const cv = h("canvas", { width: 320, height: 120 });
      const paint = () => { const c = cv.getContext("2d"); c.clearRect(0, 0, 320, 120); drawSubs(c, 320, 120, 0.3, [{ start: 0, end: 9, words: [{ text: name.split(" ")[0], start: 0, end: 0.2 }, ...(name.includes(" ") ? [{ text: name.split(" ").slice(1).join(" "), start: 0.2, end: 9 }] : [])] }], { ...v, size: Math.min(0.15, 1.5 / Math.max(6, name.length)), x: 0.5, y: 0.5, rot: 0, in: "none", out: "none", loop: "none", reveal: false, maxChars: 99 }); };
      later(paint); useFont(v.font).then(() => later(paint)).catch(() => {});
      return h("button" + (same(v) ? ".on" : ""), { onclick: () => { if (!del) useRecent("style", name); apply(v); }, "aria-label": name }, cv, !del && favStar("style", name, rerender), del && h("span.x", { onclick: (e) => { e.stopPropagation(); del(); } }, icon("close", 12)));
    };
    body = [h("div.presets", {}, favSort("style", PRESETS).map(([name, v]) => tile(name, v))),
      h("div.sec", {}, h("span", {}, "Мои стили"), h("button.link", { onclick: async () => {
        const name = await askText("Название стиля", "Мой стиль " + (mine.length + 1));
        if (name) { const v = { ...cur }; for (const k of ["x", "y", "rot", "shift"]) delete v[k]; settings.set("subStyles", [...mine, { name, style: v }]); rerender(); toast("Стиль сохранён"); }
      } }, "Сохранить текущий")),
      mine.length ? h("div.presets", {}, mine.map((m, i) => tile(m.name, m.style, async () => { if (await ask("Удалить стиль?", `«${m.name}»`)) { settings.set("subStyles", mine.filter((_, k) => k !== i)); rerender(); } })))
        : h("p.hint", {}, "Настройте вид как нравится и сохраните — стиль появится здесь и в других проектах."),
      // стили, записанные в самом проекте (P.subs.styles — их кладёт и чат «Монтаж»): видно, какой стоит на субтитре
      api.kind !== "text" && [h("div.sec", {}, h("span", {}, "Стили этого проекта"), h("button.link", { "data-projstyle": "save", onclick: async () => {
        const list = (P.subs.styles ||= []);
        const name = await askText("Название стиля в проекте", "Стиль " + (list.length + 1));
        if (name) { const v = { ...cur }; for (const k of ["x", "y", "rot", "shift"]) delete v[k]; change(() => { P.subs.styles = [...list.filter((x) => x.name !== name), { name, style: v }]; }); toast("Стиль сохранён в проект"); }
      } }, "Сохранить текущий")),
        (P.subs?.styles || []).length ? h("div.presets", {}, P.subs.styles.map((m, i) => tile(m.name, m.style, async () => { if (await ask("Убрать стиль из проекта?", `«${m.name}»`)) change(() => { P.subs.styles = P.subs.styles.filter((_, k) => k !== i); }); })))
          : h("p.hint", {}, "Стили, сохранённые здесь, лежат в самом проекте — их видно на любом устройстве и в чате «Монтаж».")]];
  } else if (tab === 1) {     // ——— текст
    // правка прямо в списке: Enter — слова после курсора уходят в новый субтитр ниже; стирание в начале строки склеивает с верхней
    const focusLine = (k, pos) => requestAnimationFrame(() => { const el = document.querySelector(`.panel .line-edit[data-i="${k}"]`); if (el) { el.focus(); const p = pos < 0 ? el.value.length : pos; el.setSelectionRange(p, p); } });
    const grow = (el) => { el.style.height = "auto"; el.style.height = el.scrollHeight + "px"; };
    const row = (l, i) => {
      const ta = h("textarea.line-edit", { value: l.raw, rows: 1, "data-i": i, "aria-label": "Субтитр " + (i + 1), autocapitalize: "off", spellcheck: false,
        onfocus: () => api.seek(l.start + Math.min(0.2, (l.end - l.start) / 2)),
        oninput: () => grow(ta),
        onblur: (e) => { if (ta.dataset.skip) return; const to = e.relatedTarget && e.relatedTarget.classList && e.relatedTarget.classList.contains("line-edit") ? +e.relatedTarget.dataset.i : null;
          if (applyLineText(api, l, ta.value) && to != null) focusLine(to, -1); },
        onkeydown: (e) => {
          if (e.key === "Enter" && !e.isComposing) {
            e.preventDefault();
            const a = ta.value.slice(0, ta.selectionStart).trim(), b = ta.value.slice(ta.selectionEnd).trim();
            if (!a || !b) return;
            ta.dataset.skip = "1"; applyLineText(api, l, a + "\n" + b); focusLine(i + 1, 0);
          } else if (e.key === "Backspace" && ta.selectionStart === 0 && ta.selectionEnd === 0 && i > 0) {
            const prev = lines[i - 1];
            if (prev.key !== l.key || prev.i1 + 1 !== l.i0) return;
            e.preventDefault(); ta.dataset.skip = "1";
            const at = prev.raw.length + 1, src = P.words[l.key], text = ta.value;
            // сначала записать то, что набрано в этой строке, потом склеить с верхней
            if (text.trim() !== l.raw && text.trim()) applyLineText(api, l, text.replace(/\n/g, " "));
            change(() => { const w = src[prev.i1]; w.nb = true; delete w.br; const f = src[prev.i1 + 1]; if (f && f.ls) delete f.ls; });
            focusLine(i - 1, at);
          }
        } });
      requestAnimationFrame(() => grow(ta));
      return h("div.lrow" + (l.layer ? ".up" : ""), {}, h("small", {}, fmtTime(l.start, true)), ta,
        h("button.round.sm", { onclick: () => { api.seek(l.start + 0.02); openLine(api, i); }, "aria-label": "Ещё: ключевые слова, время" }, icon("more", 16)));
    };
    body = [h("p.hint", {}, "Нажмите на текст и правьте. Enter — слова после курсора станут отдельным субтитром ниже. Стирание в самом начале строки склеивает её с верхней."),
      h("div.lines", {}, lines.length ? lines.map(row) : h("p.muted", {}, "В ролике нет распознанной речи.")),
      sl("Букв в строке", "maxChars", 1, 40, (v) => Math.round(v), 1),
      seg([["none", "Как есть"], ["upper", "ЗАГЛАВНЫЕ"], ["lower", "строчные"]], cur.case, (k) => change(() => st().case = k), false),
      toggle("Знаки препинания", "punct"),
      slider("Сдвиг всех субтитров по времени", () => api.gst().shift || 0, (v) => { api.gst().shift = v; live(); }, { min: -0.5, max: 0.5, def: 0, show: (v) => (v > 0 ? "+" : "") + sec(v) }),
      h("button.btn.wide", { onclick: api.makeSubs, disabled: api.making }, "Распознать речь заново")];
  } else if (tab === 2) {     // ——— шрифт
    const setFont = async (name) => { try { api.busy(true); await useFont(name); packLocal.add(name); useRecent("font", name); change(() => st().font = name); } catch (e) { toast(e.message, 5000); rerender(); } finally { api.busy(false); } };
    // сверху: шрифт, который стоит сейчас; ниже — избранные (★) и недавние, отдельными рядами
    const fontBtn = (f) => h("button" + (cur.font === f ? ".on" : ""), { style: fontReady(f) || FONTS[f] ? { fontFamily: `"${f}"` } : {}, onclick: () => setFont(f) }, f === "Press Start 2P" ? "Press Start" : f, favStar("font", f, rerender));
    const favF = favList("font").filter((f) => f !== cur.font), recF = recentList("font").filter((f) => f !== cur.font && !favF.includes(f)).slice(0, 6);
    for (const f of [cur.font, ...favF, ...recF]) if (f && !fontReady(f)) useFont(f).then(rerender).catch(() => {});
    const loadPack = async (refresh) => { packErr = ""; try { packList = await packFonts(refresh); packLocal = await haveLocal(); } catch (e) { packErr = e.message; packList = packList || []; } rerender(); };
    if (!packList && !packErr && cloud.signedIn()) loadPack(false);
    const q = fontQuery.trim().toLowerCase(), shown = (packList || []).filter((f) => !q || f.name.toLowerCase().includes(q));
    for (const f of shown.slice(0, 60)) if (packLocal.has(f.name) && !fontReady(f.name)) useFont(f.name).then(rerender).catch(() => {});
    const miss = Object.keys(FONTS).filter((f) => !fontReady(f));   // названия — своим же шрифтом: догрузить разом, перерисовать один раз
    if (miss.length) Promise.allSettled(miss.map(useFont)).then(rerender);
    body = [
      h("div.sec", {}, h("span", {}, "Сейчас")), h("div.fonts.font-now", { "data-font-now": cur.font }, fontBtn(cur.font)),
      favF.length ? [h("div.sec", {}, h("span", {}, "★ Избранные")), h("div.fonts.font-fav", {}, favF.map(fontBtn))] : null,
      recF.length ? [h("div.sec", {}, h("span", {}, "Недавние")), h("div.fonts.font-recent", {}, recF.map(fontBtn))] : null,
      ...[["Печатные", (f) => !HAND_FONTS.has(f)], ["Рукописные", (f) => HAND_FONTS.has(f)]].flatMap(([title, ok]) => [h("div.sec", {}, h("span", {}, title)),
        h("div.fonts", {}, favSort("font", Object.keys(FONTS).filter(ok), (f) => f).map((f) => {
          return h("button" + (cur.font === f ? ".on" : ""), { style: { fontFamily: `"${f}"` }, onclick: () => setFont(f) }, f === "Press Start 2P" ? "Press Start" : f, favStar("font", f, rerender)); }))]),
      h("div.sec", {}, h("span", {}, "Мои шрифты · MEGA"), h("button.link", { onclick: () => { packList = null; rerender(); loadPack(true); } }, "Обновить")),
      !cloud.signedIn() ? h("p.hint", {}, "Войдите в MEGA в «Настройках» — здесь появятся шрифты из папки «Для монтажа ПАК».")
        : packErr ? h("p.hint", {}, packErr) : !packList ? h("p.hint", {}, "Ищу шрифты в «Для монтажа ПАК»…")
        : !packList.length ? h("p.hint", {}, "В «Для монтажа ПАК» не нашлось файлов шрифтов (.ttf, .otf).")
        : [packList.length > 8 && h("input.field", { placeholder: `Поиск среди ${packList.length} шрифтов`, value: fontQuery, oninput: (e) => { fontQuery = e.target.value; clearTimeout(subsPanel.t); subsPanel.t = setTimeout(() => { rerender(); const i = document.querySelector(".panel input.field"); if (i) { i.focus(); i.setSelectionRange(99, 99); } }, 350); } }),
          h("div.fonts", {}, favSort("font", shown, (f) => f.name).slice(0, 60).map((f) => h("button" + (cur.font === f.name ? ".on" : "") + (packLocal.has(f.name) ? "" : ".cloud"), { style: fontReady(f.name) ? { fontFamily: `"${f.name}"` } : {}, onclick: () => setFont(f.name) }, f.name, favStar("font", f.name, rerender)))),
          shown.length > 60 && h("p.hint", {}, `Показаны первые 60 из ${shown.length}. Уточните поиск.`),
          h("p.hint", {}, "Серые ещё не скачаны: нажмите — шрифт загрузится и применится. Если вместо русских букв другой шрифт, значит в этом шрифте нет кириллицы.")],
      sl("Размер", "size", 0.025, 0.2, (v) => Math.round(v * 1000)),
      // ЗАГЛАВНЫЕ одной галочкой: стоит — все буквы заглавные, снята — обычные (как написано: строчные, заглавные только где надо)
      !wordMode && h("button.check" + (cur.case === "upper" ? ".on" : ""), { "data-case": "upper", onclick: () => change(() => st().case = cur.case === "upper" ? "none" : "upper") },
        h("i", {}, cur.case === "upper" ? icon("check", 14) : null), "ЗАГЛАВНЫЕ БУКВЫ"),
      wordMode && toggle("Наклон (курсив)", "italic"),
      !wordMode && [sl("Ширина букв", "sx", 0.4, 2.5, pct), sl("Высота букв", "sy", 0.4, 3, pct),
      sl("Между буквами", "ls", -0.08, 0.6, pct), sl("Между словами", "ws", -0.25, 1.5, pct), sl("Между строками", "lh", 0.7, 3, pct),
      sl("Ширина текста на экране", "wrap", 0.3, 1, pct),
      api.selLines().some((l) => l.words.some((w) => w.rb)) && !rowMode && [h("div.sl-top.strong", {}, "Ряды субтитра"),
        sl("Между рядами", "rowGap", -0.5, 2, pct),
        seg([["bottom", "Низ блока на месте"], ["center", "По центру"]], cur.anchor, (k) => change(() => st().anchor = k), false),
        seg([["speech", "Ряд — когда звучит"], ["together", "Все ряды сразу"]], cur.rowsAt, (k) => change(() => st().rowsAt = k), false)],
      seg([["left", "Влево"], ["center", "По центру"], ["right", "Вправо"]], cur.align, (k) => change(() => st().align = k), false),
      toggle("Наклон (курсив)", "italic"),
      h("p.hint", {}, "Положение: двигайте субтитры пальцем прямо на видео, двумя пальцами — размер."),
      sl("Высота на экране", "y", 0.05, 0.95, (v) => Math.round((1 - v) * 100)), sl("Поворот", "rot", -45, 45, (v) => Math.round(v) + "°", 1),
      h("button.btn.wide", { onclick: () => change(() => Object.assign(st(), { x: 0.5, rot: 0 })) }, "Поставить по центру")]];
  } else if (tab === 3) {     // ——— цвет
    const parts = wordMode ? [["text", "Текст"], ["stroke", "Обводка"]] : [["text", "Текст"], ["stroke", "Обводка"], ["bg", "Плашка"], ["shadow", "Тень"], ["glow", "Свечение"]];
    if (colorTab >= parts.length) colorTab = 0;
    const k = parts[colorTab][0];
    body = [seg(parts, k, (x) => { colorTab = parts.findIndex((p) => p[0] === x); rerender(); }),
      k === "text" ? [picker("color"), h("button.check" + (cur.color2 ? ".on" : ""), { onclick: () => change(() => st().color2 = cur.color2 ? "" : "#ff375f") }, h("i", {}, cur.color2 ? icon("check", 14) : null), "Градиент (второй цвет снизу)"), cur.color2 && picker("color2"), !wordMode && sl("Непрозрачность", "opacity", 0.1, 1, pct)]
      : k === "stroke" ? [!wordMode && sl("Толщина", "stroke", 0, 0.4, pct), (wordMode || cur.stroke > 0) && picker("strokeColor")]
      : k === "bg" ? [sl("Плотность фона", "bg", 0, 1, pct), cur.bg > 0 && [picker("bgColor"), sl("Скругление", "bgRadius", 0, 0.7, pct), sl("Отступ", "bgPad", 0, 0.6, pct)]]
      : k === "shadow" ? [sl("Сила тени", "shadow", 0, 1, pct), cur.shadow > 0 && [sl("Размытие", "shadowBlur", 0, 1, pct), picker("shadowColor")]]
      : [sl("Сила свечения", "glow", 0, 1, pct), cur.glow > 0 && picker("glowColor")]];
  } else {                    // ——— анимация
    const parts = [["in", "Появление"], ["out", "Исчезание"], ["loop", "В кадре"], ["hl", "Слова"]];
    const k = parts[animTab][0], pick = (key) => (v) => { change(() => st()[key] = v); api.playLine(); };
    body = [seg(parts, k, (x) => { animTab = parts.findIndex((p) => p[0] === x); rerender(); }),
      k === "in" ? [animTiles(ANIM_IN, cur.in, pick("in"), "in"), cur.in !== "none" && [sl("Длительность", "inDur", 0.05, 1.5, sec), ...easePicker(cur.inEase, pick("inEase")),
          ["up", "down", "left", "right", "drop"].includes(cur.in) && sl("Дистанция", "inDist", 0.05, 3, pct)]]
      : k === "out" ? [animTiles(ANIM_OUT, cur.out, pick("out"), "out"), cur.out !== "none" && [sl("Длительность", "outDur", 0.05, 1.5, sec), ...easePicker(cur.outEase, pick("outEase"))]]
      : k === "loop" ? [animTiles(ANIM_LOOP, cur.loop, pick("loop"), "loop"), h("p.hint", {}, "Движение, которое идёт всё время, пока строка на экране.")]
      : [h("p.hint", {}, "Как выделяется слово, которое сейчас звучит."), animTiles(HL, cur.hl, pick("hl"), "hl"),
        cur.hl !== "none" && [h("div.sl-top", {}, "Цвет звучащего слова"), picker("hlColor")],
        toggle("Слова появляются по одному", "reveal"), toggle("Ещё не сказанные — бледные", "dim"),
        h("div.sl-top", {}, "Каждое слово появляется, когда звучит"), seg(WORD_IN, cur.wordIn, pick("wordIn")),
        cur.wordIn !== "none" && [sl("Длительность появления слова", "wordInDur", 0.05, 1.5, sec), ["up", "down", "left", "right"].includes(cur.wordIn) && sl("Дистанция", "wordInDist", 0.05, 2, pct)],
        h("div.sl-top", {}, "Цвет ключевых слов"), h("p.hint", {}, "Ключевое слово отмечается так: вкладка «Текст» → нажать на строку → нажать на слово."), picker("emColor")]];
  }
  const TABS = ["Стили", "Текст", "Шрифт", "Цвет", "Анимация"];
  const allowed = api.kind === "text" ? [0, 2, 3, 4] : wordMode ? [2, 3] : rowMode ? [0, 2, 3, 4] : [0, 1, 2, 3, 4];
  if (!allowed.includes(tab)) { tab = allowed[0]; return subsPanel(api); }
  // ——— что меняем: все субтитры, выбранные или одно слово
  const sel = api.selLines(), one = sel.length === 1 ? sel[0] : null;
  const own = sel.some((l) => l.style || l.words.some((w) => w.style));
  const cut = (x) => (x.length > 26 ? x.slice(0, 25) + "…" : x);
  const rowInfo = () => { const r = api.row, src = P.words[r.key]; const ws = []; for (let k = r.idx; k < src.length; k++) { ws.push(src[k].text); if (src[k].rb) break; } return ws.join(" "); };
  const info = !sel.length ? "Нажмите на субтитр на дорожке внизу" : rowMode ? `Ряд: «${cut(rowInfo())}»` : wordMode ? `Слово: «${cut(P.words[api.word.key][api.word.idx].text)}»` : one ? `Выбрано: «${cut(one.raw)}»` : `Выбрано субтитров: ${sel.length}`;
  const scopeBox = h("div.scope", {},
    // что меняем — одним рядом: все субтитры / выбранные на дорожке / одно слово (вместо галочки и ссылки внутри)
    h("div.seg.scope-seg", {}, [["all", "Все"], ["sel", "Выбранные"], ["word", "Одно слово"]].map(([k, n]) =>
      h("button" + ((api.all ? "all" : wordMode || wordsOpen ? "word" : "sel") === k ? ".on" : ""), { "data-scope": k, onclick: () => {
        if (k === "all") { wordsOpen = false; return api.setAll(true); }
        wordsOpen = k === "word"; if (k === "sel" && api.word) api.setWord(null);
        if (api.all) api.setAll(false); else rerender();
      } }, n))),
    !api.all && wordsOpen && !one ? h("p.hint", {}, "Нажмите на строку субтитров на дорожке — появятся её слова.") : null,
    !api.all && h("div.scope-info", {}, h("span", {}, info), own && h("button.link", { onclick: () => change(() => api.resetOwn()) }, "Вернуть общий вид")),
    !api.all && sel.length > 0 && !wordMode && h("div.layers", {}, h("small.muted", {}, "Слой"),
      [0, 1, 2, 3, 4, 5, 6, 7].map((n) => h("button" + ((sel[0].layer | 0) === n ? ".on" : ""), { onclick: () => change(() => api.setLayer(n)), "aria-label": "Слой " + (n + 1) }, n + 1)),
      h("small.muted", {}, sel[0].layer ? "поверх" : "основной")),
    !api.all && one && (wordsOpen || wordMode || rowMode
      ? h("div.wrow", {}, P.words[one.key].slice(one.i0, one.i1 + 1).map((w, k) => [h("button.wchip.sm" + (api.word && api.word.idx === one.i0 + k ? ".on" : ""), { onclick: () => api.setWord(api.word && api.word.idx === one.i0 + k ? null : one.i0 + k) }, w.text),
          w.rb && k < one.i1 - one.i0 ? h("span.rowbr", { title: "Новый ряд" }, "↵") : null]))
      : null),
    // ряды внутри одного субтитра (строка сверху мелко + ключевое слово крупно снизу): с выбранного слова — новый ряд со своим стилем
    !api.all && one && api.word && api.word.idx > one.i0 && api.word.key === one.key && h("div.row-btns", {},
      h("button.btn.sm" + (P.words[one.key][api.word.idx - 1].rb ? ".primary" : ""), { "data-rowbreak": "1", onclick: () => api.toggleRowBreak(one.key, api.word.idx) },
        P.words[one.key][api.word.idx - 1].rb ? "✓ С этого слова — новый ряд" : "С этого слова — новый ряд"),
      P.words[one.key][api.word.idx - 1].rb && h("button.btn.sm", { "data-rowstyle": "1", onclick: () => api.setRow({ key: one.key, idx: api.word.idx }) }, "Стиль этого ряда")),
    rowMode && h("p.hint", {}, "Шрифт, размер, цвет и анимация этого ряда — свои; остальное как у всего субтитра."));
  // сводка «что стоит» одной строкой: стиль (если совпадает с известным), шрифт, размер, цвет, появление/исчезание, слой
  const known = [...(P.subs?.styles || []).map((m) => [m.name, m.style]), ...(settings.get("subStyles") || []).map((m) => [m.name, m.style]), ...PRESETS];
  const styleName = (known.find(([, v]) => Object.keys(v).every((k) => ["x", "y", "rot", "shift"].includes(k) || JSON.stringify(cur[k]) === JSON.stringify(v[k]))) || [])[0];
  const an = (list, k, d) => (k === "none" ? "нет" : ((list.find(([x]) => x === k) || [, k])[1] + " " + String(d).replace(".", ",") + " с"));
  const summary = api.kind !== "text" && h("div.sub-sum", { "data-summary": "1" },
    styleName && h("b", {}, styleName), h("span", {}, cur.font), h("span", {}, Math.round(cur.size * 1000)),
    h("i.sw", { style: { background: cur.color } }), h("span", {}, "↑ " + an(ANIM_IN, cur.in, cur.inDur)), h("span", {}, "↓ " + an(ANIM_OUT, cur.out, cur.outDur)),
    !api.all && sel.length ? h("span", {}, "слой " + ((sel[0].layer | 0) + 1)) : null, cur.wordIn !== "none" ? h("span", {}, "слова по речи") : null);
  // у текста разделы выбираются кнопками строки внизу (Стиль, Шрифт, Цвет, Анимация) — без вкладок внутри
  if (api.kind === "text") return [head("Текст · " + (tab === 0 ? "Стиль" : TABS[tab])), ...(api.top || []),
    h("div.sliders", {}, body), ...(api.bottom || [])];
  return [head("Субтитры"), summary, scopeBox,
    h("div.seg.scroll.tabs", {}, TABS.map((n, i) => allowed.includes(i) && h("button" + (i === tab ? ".on" : ""), { onclick: () => { tab = i; rerender(); } }, n))),
    h("div.sliders", {}, body),
    api.all && h("button.btn.wide", { onclick: () => change(() => P.subs.on = !P.subs.on) }, P.subs.on ? "Скрыть субтитры" : "Показать субтитры")];
}
export const openSubsTab = (i) => { tab = i; };

// Редактор одной строки: текст, ключевые слова, разделить, склеить, время, удалить.
export function openLine(api, index) {
  const { P, change } = api;
  let s;
  const render = () => {
    const l = api.lines()[index];
    if (!l) return s && s.close();
    const src = P.words[l.key], n = l.i1 - l.i0 + 1, next = api.lines()[index + 1];
    const canJoin = next && ((next.key === l.key && next.i0 === l.i1 + 1) || next.key !== l.key);   // другой клип — строка продолжится через склейку
    const inp = h("textarea.field.area", { value: l.raw, rows: 3, "aria-label": "Текст строки", autocapitalize: "off" });
    const applyText = () => applyLineText(api, l, inp.value);
    const nudge = (which, d) => change(() => { const w = which ? src[l.i1] : src[l.i0]; if (which) w.end = Math.max(w.start + 0.05, w.end + d); else w.start = Math.max(0, Math.min(w.end - 0.05, w.start + d)); });
    const words = [];
    for (let k = 0; k < n; k++) {
      const w = src[l.i0 + k];
      words.push(h("button.wchip" + (w.em ? ".on" : ""), { onclick: () => { change(() => { w.em = !w.em; }); render(); } }, w.text));
    }
    const box = [inp,
      h("p.hint", {}, "Enter в тексте делит строку: каждая строчка станет отдельным субтитром. Ниже нажмите на слово — оно станет ключевым (другой цвет)."),
      h("div.wrow", {}, words),
      h("div.times", {}, h("span", {}, "Начало"), h("button.btn", { onclick: () => { nudge(0, -0.1); render(); } }, "раньше"), h("button.btn", { onclick: () => { nudge(0, 0.1); render(); } }, "позже"),
        h("span", {}, "Конец"), h("button.btn", { onclick: () => { nudge(1, -0.1); render(); } }, "раньше"), h("button.btn", { onclick: () => { nudge(1, 0.1); render(); } }, "позже")),
      h("div.row-btns", {},
        h("button.btn", { disabled: !canJoin, onclick: () => { change(() => { src[l.i1].nb = true; delete src[l.i1].br; }); render(); } }, "Склеить со следующей"),
        h("button.btn.danger", { onclick: () => { change(() => src.splice(l.i0, n)); s.close(); } }, "Удалить строку")),
      h("button.btn.primary.wide", { onclick: () => { applyText(); s.close(); } }, "Готово")];
    if (s) s.body.replaceChildren(...box); else s = sheet("Строка субтитров", box);
  };
  render();
}
