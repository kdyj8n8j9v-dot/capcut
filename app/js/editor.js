// Редактор: превью, таймлайн (резка, обрезка краёв, перестановка), кадр, цвет, звук.
import { h, icon, sheet, toast, ask, askText, fmtTime, clamp, hooks } from "./ui.js";
import { db, uid, settings } from "./store.js";
import { createRenderer, GRADE_DEFAULT, FRAME_DEFAULT, HSL_BANDS } from "./gl.js";
import { requestErase, eraseImg, requestLight } from "./media.js";
import { mediaUrl, mediaBlob, library, ensure, onMedia, addFromDevice, lightCopy, copyFps, upgradeOld, busyOf, ensureWords, imageUrl, ensureImage, audioUrl, ensureAudio, motions, motionOf, tracks, trackOf, requestTrack, jobFor, resumeJobs, personOf, requestPerson, persons, addAudioFromDevice, ensureCube, packCubes, addCubeFromDevice, lutPaths, lutInfo, glState } from "./media.js";
import { CHROMA_DEFAULT, drawOverlays, ovAt, ovPose, OV_DEFAULT, OV_IN, OV_OUT, OV_LOOP, SHAPES, SHAPE_DEFAULT, shapeSize } from "./overlays.mjs";
import { buildLines, drawSubs, drawClouds, drawMask, drawMaskCached, drawTransitions, TRANSITIONS, textLines, TEXT_DEFAULT, normStyle, PRESETS, CLOUD_DEFAULT, MASK_DEFAULT, MASK_SHAPES, maskAt, masksAt } from "./subs.mjs";
import { useFont, packFonts, fontReady } from "./fonts.js";
import { subsPanel, openLine, openSubsTab, colorPicker } from "./subsui.js";
import { FONTS as SUB_FONTS } from "./subs.mjs";
import { sceneBlends, sceneVideos, sceneBehinds, drawScene, resolveScene, STYLE_DEFAULT as SCENE_STYLE, sceneGeo, sceneHit, sceneQuad, shiftProp, snapEl, restoreEl, parentDelta, setProp, propOf, copyEl, PATHS as SCENE_PATHS, lifeBars, animBars as scAnimBars, PROP_NAMES, PROP_RANGE, ANIM_PRESETS, addPreset, EASE_NAMES, easeFn, packEls, unpackEls, insertComp, applyParams, timeOf, checkComp, checkScene, migrateClouds, cloudComp, migrateOverlays, migrateTexts, migrateMasks as migrateTrackMasks, clipXf, addKeys, delKeys, keysAt, keyTimes, editProp, keyAnim, valueAt, ovComp, rippleScene, detachClip, hideTracks } from "./scene.mjs";
import { pbgOn, lightAt } from "./person.mjs";
import { SCENE_LIB, libGroups } from "./scenelib.mjs";
import { speechSpans, duckGain, DUCK } from "./duck.mjs";
import { cloud, PATHS as CPATHS } from "./cloud.js";
import { STAB, STAB_CAM, STAB_MODES, STAB_CROPS, stabCorr, stabAt, trackMotion, stabOpt, stabName } from "./stab.mjs";
import { INTERP, interpName, autoInterp, interpFor, mediaFps as mfpsOf, filmFps as ffpsOf } from "./retime.mjs";
import { EFFECTS, FX_GROUPS, FX_LEN, fxName, FX_VARIANTS, fxSplit, FX_KEYS, BLENDS, blendOf, blendGroups, drawBlend, drawEffects, withFx, drawDemo, fxDemoLen, pfxAt, ONE_SHOT, FADE_FX, PFX } from "./effects.mjs";
import { openLibrary, openOverlayPicker, openSoundPicker } from "./library.js";
import { openExport, buildJob, watchExport } from "./export.js";
import { LOOKS, scaleLook } from "./looks.js";
import { favStar, favSort, easePicker, mine, favList, recentList, useRecent } from "./fav.js";
import { askPilot, pilotKey, setPilotKey, PANELS, PROVIDERS, pilotProvider, setPilotProvider } from "./pilot.mjs";
import { curveTable, CURVE_CH, WHEELS, isIdentity } from "./curves.mjs";
import { cubes, lutsOf, lutsOn, LUT_MAX } from "./cube.mjs";
import { detectBeats } from "./beats.mjs";
import { CURVES, clipLen, srcAt, outAt, rateAt, splitCurve, speedAt, VMIN, VMAX, overlapAfter, clipStarts } from "./speed.mjs";
import { pushProject, remoteNewer } from "./sync.js";
import { openFast, Stream } from "./fastplay.mjs";
import { frameAt, keyAt, addKey, splitKeys, keyedAt, objKeyAt, addObjKey, OV_KEYS, TXT_KEYS, KEY_CURVES, CLOUD_KEYS, SND_KEYS, MASK_KEYS, MASKT_KEYS, camAt, withCam, CAM0, KEY_PROPS } from "./keys.mjs";

export const FORMATS = {
  "9:16": { w: 2160, h: 3840, label: "Вертикальное", hint: "Reels, Shorts, TikTok" },
  "16:9": { w: 3840, h: 2160, label: "Горизонтальное", hint: "YouTube, телевизор" },
  "1:1": { w: 2160, h: 2160, label: "Квадрат", hint: "Лента" },
  "4:5": { w: 2160, h: 2700, label: "Портрет 4:5", hint: "Лента Instagram" },
};
const MIN_LEN = 0.2;
const GROUPS = [
  ["Свет", [["exposure", "Экспозиция"], ["brightness", "Яркость"], ["contrast", "Контраст"], ["highlights", "Света"], ["shadows", "Тени"], ["whites", "Белые"], ["blacks", "Чёрные"]]],
  ["Цвет", [["temp", "Температура"], ["tint", "Оттенок"], ["saturation", "Насыщенность"], ["vibrance", "Сочность"]]],
  ["Детали", [["sharpness", "Резкость"], ["clarity", "Чёткость"], ["vignette", "Виньетка"]]],
  ["Кожа", [["skin_smooth", "Сглаживание", 0], ["skin_tone", "Выравнивание тона", 0], ["skin_sat", "Насыщенность"], ["skin_light", "Светлота"]]],
];
const BAND_COLORS = ["#ff453a", "#ff9f0a", "#ffd60a", "#30d158", "#40c8e0", "#0a84ff", "#bf5af2", "#ff375f"];

export async function openEditor(P, onExit) {
  P.clips ||= []; P.media ||= {}; P.grade ||= {}; P.format ||= "9:16"; P.volume ??= 1; P.words ||= {}; P.clouds ||= []; P.overlays ||= []; P.images ||= {}; P.sounds ||= []; P.audios ||= {}; P.texts ||= []; P.voice ||= {}; P.effects ||= []; P.masks ||= []; migrateClouds(P, uid);   // старые облака → графика сцены (рисуется так же)
  const root = document.getElementById("app");
  let t = 0, sel = null, pps = 40, playing = false, pi = 0, panel = null, alive = true, lastTick = 0;
  let fxReplace = false;   // в окне эффекта открыт список «Заменить на»
  let stabMode = "cam", pickPoint = false, trackSize = 0.12, pickDrag = null, stabCompare = false, stabGraph = null;   // стабилизация по точке: выбор на видео
  const undo = [], redo = [];
  const vids = new Map();     // key → { v, w, h, ok }
  const thumbs = new Map();   // key → [{ t, c }]
  const out = () => FORMATS[P.format] || FORMATS["9:16"];
  const sp = (c) => c.speed || 1, len = clipLen;   // длина на таймлайне с учётом скорости и кривой
  // начало клипов и длина ролика — с учётом наплывов (клипы на стыке перекрываются, как в CapCut)
  const total = () => clipStarts(P.clips).total;
  const startOf = (i) => (i >= P.clips.length ? total() : clipStarts(P.clips).starts[i] || 0);
  const ovl = (i) => overlapAfter(P.clips, i);
  function locate(time) {
    const { starts } = clipStarts(P.clips);
    for (let i = 0; i < P.clips.length; i++) {
      const a = starts[i], d = len(P.clips[i]);
      if (time < a + d || i === P.clips.length - 1) return { i, clip: P.clips[i], local: clamp(time - a, 0, d) };
    }
    return null;
  }
  // цвет клипа: свой (clip.grade) или общий цвет ролика
  let gradeCompare = false;   // «До/после» в «Цвете»: пока держите — кадр без цветокоррекции
  // LUT цвета (grade.lut.path) — скачать и разобрать один раз; пока грузится, кадр без него
  // LUT никогда не пропускается молча: «загружается / применён / ошибка» — на строке стопки в «Цвете» (lutState)
  const cubeWant = new Set(), cubeErr = new Map();
  const lutRe = () => { if (panel === "color") renderPanel(); };
  const needCube = (g) => { for (const { path: p } of lutsOn(g)) if (!cubes.has(p) && !cubeWant.has(p) && !cubeErr.has(p)) { cubeWant.add(p);
    ensureCube(p).then(() => { cubeWant.delete(p); draw(); lutRe(); }).catch((e) => { cubeWant.delete(p); cubeErr.set(p, e.message || String(e)); toast("LUT не применён: " + (e.message || e), 5000); lutRe(); }); } return g; };
  const lutState = (p) => { const e = cubeErr.get(p) || R?.lutFail?.get(p); return e ? { err: e } : cubes.has(p) ? { ok: true } : { loading: true }; };
  let lutFails = 0;   // видеокарта отказала новому LUT — перерисовать панель, чтобы появилось ⚠
  const gradeOf = (c) => (gradeCompare ? {} : needCube((c && c.grade) || P.grade));
  // наплыв в момент time: { i — первый клип, b — второй, w — доля второго, localB — время от начала второго }
  function mixAt(time) {
    const { starts } = clipStarts(P.clips);
    for (let i = 0; i < P.clips.length - 1; i++) {
      const o = ovl(i), s0 = starts[i + 1];
      if (o > 0 && time >= s0 && time < s0 + o) return { i, b: P.clips[i + 1], w: (time - s0) / o, localB: time - s0 };
    }
    return null;
  }
  // кадр, скорость, маску меняем у выбранного клипа, а если ничего не выбрано — у того, что сейчас на экране
  const target = () => (sel && P.clips.find((c) => c.id === sel)) || locate(t)?.clip || null;
  let shown = null;

  // ——— история и сохранение
  const snap = () => JSON.stringify({ clips: P.clips, grade: P.grade, format: P.format, volume: P.volume, subs: P.subs || null, words: P.words, clouds: P.clouds, overlays: P.overlays, images: P.images, sounds: P.sounds, audios: P.audios, texts: P.texts, voice: P.voice, effects: P.effects, masks: P.masks, markers: P.markers ?? null, look: P.look ?? null, cam: P.cam ?? null, fps: P.fps ?? null, scene: P.scene ?? null });
  let saveT;
  function save() {
    clearTimeout(saveT);
    saveT = setTimeout(() => { P.updated = Date.now(); P.duration = total(); db.put("projects", P).catch(() => {}); }, 300);
    dirty = true; clearTimeout(pushT); pushT = setTimeout(push, 4000);
  }
  // перед обновлением приложения (version.js): проект — на устройство сразу и в MEGA, если есть несохранённое
  hooks.flush = async () => { if (!alive) return; clearTimeout(saveT); P.updated = Date.now(); P.duration = total(); await db.put("projects", P).catch(() => {});
    if (dirty) { clearTimeout(pushT); await Promise.race([push(), new Promise((r) => setTimeout(r, 8000))]).catch(() => {}); } };
  // облако: проект уходит в MEGA через несколько секунд после правки; новые версии из чата «Монтаж» подтягиваются сами
  let dirty = false, pushT, pushing = false;
  async function push() {
    if (pushing || !alive || !dirty || !cloud.signedIn()) return;
    pushing = true; dirty = false;
    try { await pushProject(P); } catch { dirty = true; }
    pushing = false;
  }
  async function checkRemote() {
    if (!alive || pushing || document.hidden) return;
    try {
      const r = await remoteNewer(P);
      if (!r || !alive) return;
      if (dirty && !(await ask("В облаке новая версия проекта", (r.by === "claude" ? "Её прислал чат «Монтаж»." : "Она сохранена с другого вашего устройства.") + " Загрузить её? Ваши последние правки на этом устройстве заменятся.", "Загрузить", false))) return;
      for (const k of Object.keys(P)) delete P[k];
      Object.assign(P, r); queueMicrotask(() => { if (migrateOvs()) { layout(); draw(); } }); P.clips ||= []; P.media ||= {}; P.grade ||= {}; P.words ||= {}; P.clouds ||= []; P.overlays ||= []; P.images ||= {}; P.sounds ||= []; P.audios ||= {}; P.texts ||= []; P.voice ||= {}; P.effects ||= []; P.masks ||= []; migrateClouds(P, uid);   // старые облака → графика сцены (рисуется так же)
      dirty = false; undo.length = redo.length = 0; sel = null; cloudSel = null; subSel = []; subAll = true; subWord = null; subRowSel = null;
      await db.put("projects", P); titleBtn.textContent = P.name;
      pause(); await loadAll(); fit(); renderPanel(); syncBar(); seek(Math.min(t, total()));
      toast(r.by === "claude" ? "Проект обновлён: чат «Монтаж» прислал новую версию" : "Проект обновлён с другого устройства", 4000);
    } catch {}
  }
  const remoteTimer = setInterval(checkRemote, 25000);
  // дорожки (как в CapCut Pro / Resolve): P.tracks[вид] = { hide, mute, lock } — скрыть (и в готовом видео), без звука, закрепить
  const TRK = [["vid", "Видео", ["mute", "lock"]], ["ov", "Наложения", ["hide", "lock"]], ["sc", "Графика", ["hide", "lock"]], ["tx", "Текст", ["hide", "lock"]], ["sub", "Субтитры", ["hide"]],
    ["fx", "Эффекты", ["hide", "lock"]], ["cl", "Облака", ["hide", "lock"]], ["mk", "Маски", ["hide", "lock"]], ["sn", "Музыка и звуки", ["mute", "lock"]]];
  const trk = (k) => (P.tracks && P.tracks[k]) || {}, hiddenT = (k) => !!trk(k).hide, lockedT = (k) => !!trk(k).lock, fxOn = () => (hiddenT("fx") ? [] : P.effects);
  let oneStep = false;   // помощник: много действий — один шаг отмены
  function begin() { if (oneStep === 2) return; if (oneStep === 1) oneStep = 2; const s = snap(); if (undo[undo.length - 1] !== s) undo.push(s); if (undo.length > 100) undo.shift(); redo.length = 0; syncBar(); }
  function restore(from, to) {
    if (!from.length) return;
    to.push(snap());
    Object.assign(P, JSON.parse(from.pop()));
    if (!P.clips.some((c) => c.id === sel)) sel = null;
    if (!(P.scene?.elements || []).some((e) => e.id === scSel)) scSel = null;   // отменили добавление графики — выбор снят
    pause(); layout(); seek(Math.min(t, total())); renderPanel(); syncBar(); save();
  }

  // ——— экран
  const canvas = h("canvas"), over = h("canvas.over");
  const vz = { k: 1, x: 0, y: 0, ks: 1 };   // увеличение превью (только просмотр): масштаб, сдвиг; ks — под какой масштаб холст в разрешении
  const blendCvs = new Map();   // режим смешивания → холст между видео и обычным слоем
  function blendCv(m) {
    let b = blendCvs.get(m);
    if (b) return b;
    b = h("canvas.blend", { style: { mixBlendMode: blendOf(m)[2], width: canvas.style.width, height: canvas.style.height, transform: canvas.style.transform } });
    b.width = canvas.width; b.height = canvas.height; canvas.after(b); blendCvs.set(m, b);
    return b;
  }
  // превью видеокартой; шейдер не собрался — сказать (диагностика), а не молчать; потеря контекста (iPhone сбрасывает при нехватке памяти) —
  // пересоздать и заново загрузить LUT
  let R = null;
  const mkR = () => { try { R = createRenderer(canvas); glState.err = R ? null : "нет WebGL"; } catch (e) { R = null; glState.err = e.message || String(e); toast("Превью: " + glState.err, 8000); } };
  mkR();
  canvas.addEventListener("webglcontextlost", (e) => { e.preventDefault(); glState.lost++; glState.lostAt = Date.now(); });
  canvas.addEventListener("webglcontextrestored", () => { mkR(); for (const p of lutPaths(P)) ensureCube(p).then((L) => R?.warmLut?.(p, L)).catch(() => {}); draw(); });
  const empty = h("div.empty", {},
    h("div.empty-title", {}, "Начните с видео"),
    h("div.muted", {}, "Возьмите его из MEGA или с этого устройства."),
    h("button.btn.primary.big", { onclick: addMedia }, icon("plus", 20), "Добавить видео"));
  const guides = h("div.guides", { hidden: true });
  const guideBtn = h("button.chip.guide-btn", { title: "Рамка: где интерфейс соцсетей закроет кадр", "aria-label": "Рамка: зоны соцсетей", onclick: () => { settings.set("guides", !settings.get("guides")); fit(); } }, "Рамка");
  const fullBtn = h("button.chip.full-btn", { onclick: () => setFull(true), "aria-label": "На весь экран" }, icon("expand", 18));
  // «Сохранить кадр»: снимок того, что видно в превью (видео, слои смешивания, графика) — PNG в «Фото»/«Файлы»
  const snapBtn = h("button.chip.snap-btn", { onclick: () => snapshot(), "aria-label": "Сохранить кадр", "data-snap": "1" }, icon("photo", 18));
  let snapRes = false;
  async function snapshot() {
    pause(); snapRes = true; fit(); draw();
    const c = document.createElement("canvas"); c.width = canvas.width; c.height = canvas.height; const g = c.getContext("2d");
    g.drawImage(canvas, 0, 0);
    for (const [m, b] of blendCvs) if (!b.hidden && b.isConnected) { g.globalCompositeOperation = blendOf(m)[2] || "source-over"; g.drawImage(b, 0, 0, c.width, c.height); }
    g.globalCompositeOperation = "source-over"; g.drawImage(over, 0, 0, c.width, c.height);
    snapRes = false; fit(); draw();
    const blob = await new Promise((r) => c.toBlob(r, "image/png")); if (!blob) return toast("Не удалось снять кадр");
    const name = `Кадр ${fmtTime(t, true).replace(/[:,]/g, "-")}.png`, file = new File([blob], name, { type: "image/png" });
    window.__lastSnap = { w: c.width, h: c.height, size: blob.size };
    if (navigator.canShare && navigator.canShare({ files: [file] })) { try { await navigator.share({ files: [file] }); return; } catch (e) { if (e && e.name === "AbortError") return; } }
    const a = h("a", { href: URL.createObjectURL(blob), download: name }); document.body.append(a); a.click(); a.remove();
    toast("Кадр сохранён: " + name, 2500);
  }
  // полноэкранный просмотр: только видео и простые кнопки внизу (сами прячутся во время воспроизведения)
  const fsPlay = h("button.round.fs-play", { onclick: (e) => { e.stopPropagation(); toggle(); fsShow(); }, "aria-label": "Пуск или пауза" }, icon("play", 22));
  const fsTime = h("span.fs-time", {}, "0:00");
  const fsSeek = h("input.fs-seek", { type: "range", min: 0, max: 1, step: 0.01, value: 0, "aria-label": "Перемотка",
    oninput: (e) => { e.stopPropagation(); pause(); seek(+fsSeek.value); fsShow(); } });
  const fsCtl = h("div.fs-ctl", { onclick: (e) => e.stopPropagation() }, fsPlay, fsTime, fsSeek,
    h("button.chip", { onclick: (e) => { e.stopPropagation(); setFull(false); } }, icon("shrink", 16), "Свернуть"));
  const pickHint = h("div.pick-hint", { hidden: true }, "Нажмите на точку или обведите объект пальцем");   // внизу видео, касаниям не мешает
  const stabBadge = h("div.stab-badge", { hidden: true });   // «Стабилизация ✓» / «До» — пока открыта панель стабилизации
  // в режиме выбора — перемотка по клипу (найти кадр, где объект хорошо виден)
  const pickSeek = h("input.pick-seek", { type: "range", min: 0, max: 1000, value: 0, hidden: true, "aria-label": "Кадр для выбора точки",
    oninput: (e) => { const loc = locate(t); if (!loc) return; const a = startOf(loc.i), b = a + len(loc.clip); seek(a + (b - a - 0.001) * (+e.target.value / 1000)); }, onpointerdown: (e) => e.stopPropagation() });
  const pickCancel = h("button.pick-cancel", { hidden: true, "data-pick-cancel": "1", onclick: (e) => { e.stopPropagation(); pickPoint = false; pickDrag = null; syncPick(); renderPanel(); draw(); } }, "Отмена");
  // частота того, что играет превью: копия сборщика (её частота) или оригинал — чтобы плавность оценивать честно
  const fpsTag = h("span.fps-tag", { "data-fps-tag": "1" });
  const paintCv = h("canvas.paint", { hidden: true, "aria-label": "Кисть: закрасьте предмет" });
  const onionCv = h("canvas.onion", { hidden: true });   // «лук»: полупрозрачный кадр соседнего клипа (только превью)
  const view = h("div.view", {}, canvas, over, onionCv, paintCv, guides, empty, guideBtn, fullBtn, snapBtn, fpsTag, fsCtl, pickHint, stabBadge, pickCancel, pickSeek);
  const side = h("aside.panel", { hidden: true });
  { const rc = side.replaceChildren.bind(side); side.replaceChildren = (...a) => rc(...a.flat(9).filter((x) => x != null && x !== false && x !== "")); }   // «нет элемента» не печатается словом null
  const tNow = h("span.t-now", {}, "0:00,0"), tAll = h("span.t-all", {}, "0:00");
  const playBtn = h("button.round.play", { onclick: toggle, "aria-label": "Пуск", title: "Пуск / пауза (пробел; J — назад, K — пауза, L — вперёд)" }, icon("play", 22));
  const msel = new Set();   // выделение рамкой: "вид:id" (см. «выделение рамкой» ниже)
  const scroll = h("div.tl-scroll"), ruler = h("div.tl-ruler"), track = h("div.tl-track"), subRow = h("div.tl-subs"), cloudRow = h("div.tl-clouds"), maskRow = h("div.tl-masks"), ovRow = h("div.tl-ovs"), sndRow = h("div.tl-snds"), txtRow = h("div.tl-txts"), fxRow = h("div.tl-fx"), scRow = h("div.tl-sc"), scaRow = h("div.tl-sca"), inner = h("div.tl-inner", {}, ruler, track, scRow, scaRow, maskRow, ovRow, txtRow, subRow, fxRow, cloudRow, sndRow);
  scroll.append(inner);
  const titleBtn = h("button.title", { onclick: rename }, P.name);
  const fmtBtn = h("button.chip", { onclick: pickFormat, "aria-label": "Формат" }, P.format);
  const keysBtn = h("button.round.keys-btn", { onclick: () => showKeys(), title: "Клавиши (?)", "aria-label": "Клавиши" }, "⌨");
  const expBtn = h("button.btn.primary.exp-btn", { onclick: () => doExport(), title: "Собрать видео 4K" }, icon("share", 18), h("span.exp-lab", {}, "Экспорт"));
  const findBtn = h("button.round.find-btn", { onclick: () => openFind(), title: "Где что лежит: поиск инструментов (/)", "aria-label": "Поиск инструментов" }, icon("search", 20));
  const undoBtn = h("button.round", { onclick: () => restore(undo, redo), "aria-label": "Отменить", title: "Отменить (⌘Z)" }, icon("undo", 20));
  const redoBtn = h("button.round", { onclick: () => restore(redo, undo), "aria-label": "Вернуть" }, icon("redo", 20));
  const layoutBtn = h("button.round.layout-btn", { "aria-label": "Раскладка: картинка справа", title: "Раскладка: картинка справа, настройки и дорожка слева",
    onclick: () => { settings.set("layout", ed.classList.contains("studio") ? "classic" : "studio"); applyLayout(); toast(ed.classList.contains("studio") ? "Картинка справа, настройки и дорожка слева" : "Обычная раскладка"); } }, icon("panes", 20));
  const undoBtn2 = h("button.round.act", { "data-tool": "undo", onclick: () => restore(undo, redo), "aria-label": "Шаг назад", title: "Шаг назад (⌘Z)" }, icon("undo", 20));
  const redoBtn2 = h("button.round.act", { "data-tool": "redo", onclick: () => restore(redo, undo), "aria-label": "Шаг вперёд", title: "Шаг вперёд (⇧⌘Z)" }, icon("redo", 20));
  const tool = (id, ic, label, fn) => h("button.tool", { "data-tool": id, onclick: fn }, icon(ic), h("span", {}, label));
  // нижняя строка как в CapCut: без выбора — что добавить в ролик; выбран клип — всё, что можно сделать с ним
  const tools = h("nav.tools", {},
    // порядок как в CapCut Pro (решение владельца 12-28): добавить в ролик | обработать | сделать за меня.
    // «Наложение» (картинка, видео поверх) — внутри «Графики»; «Текст» — один (титр), и в «Графике» тоже он
    tool("media", "plus", "Медиа", addMedia), tool("clip", "crop", "Клип", pickClip), tool("sound", "sound", "Звук", () => openPanel("sound")),
    // одно касание — сразу дело: «Текст» ставит текст здесь; править старое — нажать на него на дорожке
    tool("text", "type", "Текст", addText), tool("subs", "text", "Субтитры", () => openPanel("subs")),
    tool("scene", "layout", "Графика", () => { scSel = null; openPanel("scene"); }), h("i.tsep"),
    tool("fx", "fx", "Эффекты", () => { const back = panel === "fx" && fxSel; fxSel = null; layoutFx(); if (back) { renderPanel(); syncBar(); } else openPanel("fx"); }),
    tool("mask", "mask", "Маска", () => { maskSel = null; layoutMasks(); openPanel("mask"); }),
    tool("color", "color", "Цвет", () => { colorScope = 0; openPanel("color"); }), h("i.tsep"),
    tool("quick", "magic", "Быстро", () => openPanel("quick")), tool("pilot", "spark", "Помощник", () => openPanel("pilot")));
  const clipBar = h("nav.tools.clipbar", { hidden: true },
    // «Разрезать» и «Удалить» — круглые кнопки у ▶ (всегда под рукой), здесь не повторяются
    tool("back", "back", "Назад", unselect), tool("speed", "speed", "Скорость", () => openPanel("speed")), tool("freeze", "freeze", "Стоп-кадр", () => freezeHere()), tool("reverse", "reverse", "Наоборот", () => toggleReverse()),
    tool("cvol", "sound", "Громкость", () => openPanel("cvol")), tool("extract", "unlink", "Звук отдельно", extractAudio),
    tool("frame", "crop", "Кадр", () => openPanel("frame")), tool("cutout", "person", "Вырезать человека", () => cutPerson()), tool("person", "bgblur", "Человек и фон", () => openPanel("person")), tool("erase", "erase", "Убрать предмет", () => startErase()), tool("light", "sun", "Выровнять свет", () => { openPanel("light"); const c = target(); if (c && !P.lights?.[c.media]) measureLight(c); }), tool("stab", "stab", "Стабилизация", () => openPanel("stab")), tool("replace", "film", "Заменить", replaceClip), tool("mask", "mask", "Маска", () => openPanel("mask")),
    tool("transition", "transition", "Переход", clipTransition), tool("color", "color", "Цвет", () => { colorScope = 1; openPanel("color"); }), tool("baked", "magic", "Кусок", () => openPanel("baked")), tool("to-ov", "layers", "В наложение", clipToOverlay), tool("c-dup", "copy", "Копия", duplicate));
  // строки выбранного объекта (как у клипа): каждая кнопка — сразу нужная панель; «‹» снимает выбор; «Копия» — последняя
  const ctxBars = {
    text: h("nav.tools.ctxbar", { hidden: true }, tool("back", "back", "Назад", unselectObj), tool("t-style", "magic", "Стиль", () => openText(0)),
      tool("t-font", "type", "Шрифт", () => openText(2)), tool("t-color", "color", "Цвет", () => openText(3)), tool("t-anim", "speed", "Анимация", () => openText(4)), tool("o-up", "lup", "Выше", () => layerStep(1)), tool("o-down", "ldown", "Ниже", () => layerStep(-1)), tool("dup", "copy", "Копия", copyObj)),
    overlay: h("nav.tools.ctxbar", { hidden: true }, tool("back", "back", "Назад", unselectObj), tool("o-view", "crop", "Вид", () => openOv(0)),
      tool("o-anim", "speed", "Анимация", () => openOv(1)), tool("o-mask", "mask", "Маска", () => openOv(2)), tool("o-up", "lup", "Выше", () => layerStep(1)), tool("o-down", "ldown", "Ниже", () => layerStep(-1)), tool("baked", "magic", "Кусок", () => openObj("overlay", "baked")), tool("dup", "copy", "Копия", copyObj)),
    sound: h("nav.tools.ctxbar", { hidden: true }, tool("back", "back", "Назад", unselectObj), tool("s-vol", "sound", "Громкость", () => openObj("sound")),
      tool("s-duck", "duck", "Под голос", toggleDuck), tool("dup", "copy", "Копия", copyObj)),
    fx: h("nav.tools.ctxbar", { hidden: true }, tool("back", "back", "Назад", unselectObj), tool("f-edit", "fx", "Эффект", () => openObj("fx")),
      tool("f-replace", "magic", "Заменить", () => { fxReplace = true; openObj("fx"); }),
      tool("f-all", "layout", "На весь ролик", () => { const f = P.effects.find((x) => x.id === fxSel); if (!f) return; begin(); f.start = 0; f.end = total(); layoutFx(); draw(); renderPanel(); save(); toast("Эффект — на весь ролик"); }),
      tool("f-beats", "flag", "На удары", () => fxOnBeats()), tool("dup", "copy", "Копия", copyObj)),
    cloud: h("nav.tools.ctxbar", { hidden: true }, tool("back", "back", "Назад", unselectObj), tool("cl-edit", "cloud", "Облако", () => openObj("cloud")), tool("dup", "copy", "Копия", copyObj)),
    mask: h("nav.tools.ctxbar", { hidden: true }, tool("back", "back", "Назад", unselectObj), tool("mk-edit", "mask", "Маска", () => openObj("mask")), tool("dup", "copy", "Копия", copyObj)),
    scene: h("nav.tools.ctxbar", { hidden: true }, tool("back", "back", "Назад", unselectObj), tool("sc-edit", "magic", "Свойства", () => openObj("scene", "sc-edit")), tool("sc-anim", "speed", "Анимация", () => openObj("scene", "sc-anim")),
      tool("sc-up", "lup", "Выше", () => sceneOrder(1)), tool("sc-down", "ldown", "Ниже", () => sceneOrder(-1)), tool("dup", "copy", "Копия", copyObj)),
    // титр (элемент сцены со стилем субтитров): строка как у текста; «Движение» — анимации сцены (ключи, кривые)
    title: h("nav.tools.ctxbar", { hidden: true }, tool("back", "back", "Назад", unselectObj), tool("t-style", "magic", "Стиль", () => openTitle(0)),
      tool("t-font", "type", "Шрифт", () => openTitle(2)), tool("t-color", "color", "Цвет", () => openTitle(3)), tool("t-anim", "speed", "Анимация", () => openTitle(4)),
      tool("sc-anim", "arrow", "Движение", () => openObj("scene", "sc-anim")),
      tool("sc-up", "lup", "Выше", () => sceneOrder(1)), tool("sc-down", "ldown", "Ниже", () => sceneOrder(-1)), tool("dup", "copy", "Копия", copyObj)),
  };
  const CLIP_PANELS = new Set(["frame", "speed", "mask", "transition", "cvol", "stab", "baked"]);
  const acts = h("div.acts", {}, h("button.round.act", { "data-tool": "split", onclick: split, "aria-label": "Разрезать", title: "Разрезать в месте линии (⌘B)" }, icon("split", 20)), h("button.round.act.act-del", { "data-tool": "delete", onclick: remove, "aria-label": "Удалить", title: "Удалить выбранное (Delete)" }, icon("trash", 18)),
    // ключевые кадры кадра клипа под линией: поставить / убрать ключ здесь
    h("button.round.act", { "data-tool": "key-add", onclick: () => keyHere(true), "aria-label": "Поставить ключ", title: "Ключ ◆ в месте линии для выбранного объекта" }, icon("keyplus", 20)),
    h("button.round.act", { "data-tool": "key-del", onclick: () => keyHere(false), "aria-label": "Убрать ключ", title: "Убрать ключ ◆ под линией" }, icon("keyminus", 20)),
    // шаг назад / вперёд — под рукой у дорожки (те же, что вверху)
    undoBtn2, redoBtn2);
  const ed = h("div.ed", {},
    h("header.bar", {},
      h("button.link", { onclick: exit }, icon("back", 20), "Проекты"), titleBtn,
      h("div.bar-right", {}, findBtn, keysBtn, layoutBtn, undoBtn, redoBtn, fmtBtn, expBtn)),
    h("div.stage", {}, view, side),
    h("div.transport", {}, h("div.times", {}, tNow, h("span.muted", {}, " / "), tAll), playBtn,
      h("div.zoom", {}, acts,
        h("button.round.magnet-btn" + (settings.get("magnet") !== false ? ".on" : ""), { "data-tool": "magnet", "aria-label": "Прилипание", title: "Прилипание к линии, склейкам и краям (Alt — без него)", onclick: (e) => { magnet = !magnet; settings.set("magnet", magnet); e.currentTarget.classList.toggle("on", magnet); toast(magnet ? "Прилипание включено" : "Прилипание выключено"); } }, icon("magnet", 18)),
        h("button.round", { "data-tool": "tracks", "aria-label": "Дорожки", title: "Дорожки: скрыть, без звука, закрепить", onclick: () => openTracks() }, icon("tracks", 18)),
        h("button.round", { "data-tool": "marker", "aria-label": "Метка", title: "Метка здесь (M); ещё раз — убрать", onclick: () => toggleMarker() }, icon("flag", 18)),
        h("button.round", { onclick: () => zoom(1 / 1.5), "aria-label": "Мельче", title: "Мельче (⌘−, колесо с ⌘)" }, icon("zoomout", 18)),
        h("button.round", { onclick: () => zoom(1.5), "aria-label": "Крупнее", title: "Крупнее (⌘+, колесо с ⌘)" }, icon("zoomin", 18)),
        // iPhone: значкам выше нет места — те же дела списком с названиями
        h("button.round.more-btn", { "data-tool": "more", "aria-label": "Ещё: прилипание, дорожки, метка, масштаб", onclick: () => moreSheet() }, icon("more", 18)))),
    h("div.tl", {}, h("div.tl-grab", { title: "Потяните, чтобы изменить высоту дорожек" }), scroll, h("div.tl-head")),
    tools, clipBar, ...Object.values(ctxBars));
  root.replaceChildren(ed); setTimeout(() => expWatch(), 0);   // сборка шла, когда проект закрыли — ход снова на кнопке

  function syncBar() {
    undoBtn.disabled = undoBtn2.disabled = !undo.length; redoBtn.disabled = redoBtn2.disabled = !redo.length;
    const none = !P.clips.length;
    empty.hidden = !none; canvas.hidden = over.hidden = guideBtn.hidden = fullBtn.hidden = snapBtn.hidden = none;
    fsPlay.replaceChildren(icon(playing ? "pause" : "play", 22)); fsUpd();
    if (full) { if (playing) fsHide(); else fsShow(true); }
    const ok = objKind(), clipMode = !ok && !!sel && (!panel || CLIP_PANELS.has(panel) || panel === "color");
    clipBar.querySelector('[data-tool="reverse"]').classList.toggle("on", !!P.clips.find((c) => c.id === sel)?.reverse);
    ctxBars.sound.querySelector('[data-tool="s-duck"]').classList.toggle("on", !!P.sounds.find((x) => x.id === sndSel)?.duck);   // «Под голос» включён — видно
    tools.hidden = clipMode || !!ok; clipBar.hidden = !clipMode;
    for (const [k, b] of Object.entries(ctxBars)) b.hidden = k !== ok;
    const bk = bakedObj();   // «Кусок» — только у готового куска (клип или видео-наложение с baked)
    for (const b of document.querySelectorAll("[data-tool=baked]")) b.hidden = !bk;
    requestAnimationFrame(moreTools); keepSel();   // строка сменилась — пересчитать «есть ещё →»; выбранное — на виду
    const bar = ok ? ctxBars[ok] : clipMode ? clipBar : tools;
    for (const b of [...bar.children, ...acts.children]) {
      const id = b.dataset.tool;
      if (id === "key-add" || id === "key-del") { syncKeys(); continue; }
      if (bar === clipBar && id !== "delete") { b.disabled = false; b.classList.toggle("on", id === panel); continue; }
      if (ok && bar.contains(b)) { b.disabled = false; b.classList.toggle("on", !!panel && b.dataset.tool === objView); continue; }
      b.disabled = id !== "media" && none || id === "delete" && !sel && !ok && msel.size < 2;
      b.classList.toggle("on", id === panel || id === "fx" && panel === "cloud");
      if (id === panel && b.scrollIntoView && bar.scrollWidth > bar.clientWidth) b.scrollIntoView({ block: "nearest", inline: "nearest" });
    }
    tAll.textContent = fmtTime(total());
    tNow.textContent = fmtTime(t, true);
    playBtn.replaceChildren(icon(playing ? "pause" : "play", 22));
    fmtBtn.textContent = P.format;
  }

  // ——— размер превью
  // «студия»: колонка картинки ровно по ширине видео во всю высоту (без пустых полей по бокам), остальное — настройкам и дорожке
  function studioCols() {
    if (!ed.classList.contains("studio") || ed.classList.contains("full")) { ed.style.removeProperty("--vcol"); return; }
    const o = out(), hgt = Math.max(200, (ed.clientHeight || innerHeight) - 20), want = Math.round(hgt * o.w / o.h) + 20;
    const vw = Math.max(260, Math.min(want, innerWidth - 700, Math.round(innerWidth * 0.62)));   // слева нужно ≥700: ряд у ▶ и нижняя строка целиком (16:9 иначе обрезал «Экспорт»)
    ed.style.setProperty("--vcol", vw + "px");
  }
  // долгое нажатие на круглую кнопку-значок — её название (на iPad нет наведения мыши); само дело при этом не делается
  { let lpT = 0, lpEat = false, lp0 = null;
    const tip = h("div.lp-tip", { hidden: true });
    ed.addEventListener("pointerdown", (e) => {
      const b = e.target.closest?.("button.round, button.chip, .tool"); clearTimeout(lpT); if (!b || e.pointerType === "mouse") return;
      const name = b.getAttribute("aria-label") || b.title; if (!name) return; lp0 = [e.clientX, e.clientY];
      lpT = setTimeout(() => { const r = b.getBoundingClientRect(); tip.textContent = (b.title || name).split(" (")[0]; tip.hidden = false; if (!tip.isConnected) document.body.append(tip);
        const w = tip.offsetWidth; tip.style.left = Math.max(6, Math.min(innerWidth - w - 6, r.left + r.width / 2 - w / 2)) + "px"; tip.style.top = Math.max(6, r.top - 40) + "px";
        lpEat = true; setTimeout(() => { tip.hidden = true; }, 1800); }, 550);
    }, true);
    ed.addEventListener("pointermove", (e) => { if (lp0 && Math.hypot(e.clientX - lp0[0], e.clientY - lp0[1]) > 10) clearTimeout(lpT); }, true);
    ed.addEventListener("pointerup", () => { clearTimeout(lpT); lp0 = null; }, true);
    ed.addEventListener("click", (e) => { if (lpEat) { lpEat = false; e.preventDefault(); e.stopPropagation(); } }, true);
  }
  ed.addEventListener("scroll", (e) => { if (e.target.matches?.("nav.tools")) moreTools(); }, true);
  function moreTools() { for (const n of ed.querySelectorAll("nav.tools:not([hidden])")) { n.classList.toggle("more", n.scrollWidth > n.clientWidth + 2); n.classList.toggle("at-end", n.scrollLeft + n.clientWidth >= n.scrollWidth - 4); } }
  let ptrDown = false;
  ed.addEventListener("pointerdown", () => { ptrDown = true; }, true); for (const ev of ["pointerup", "pointercancel"]) ed.addEventListener(ev, () => { ptrDown = false; }, true);
  // панель открылась и дорожки стали ниже — выбранный объект (эффект, звук…) остаётся на виду (не во время перетаскивания)
  let keepQ = false;
  function keepSel() {
    if (keepQ) return; keepQ = true;
    requestAnimationFrame(() => { keepQ = false;
      const o = scroll.querySelector(".sel:not(.clip):not(.trb)"); if (!o || ptrDown) return;   // объект дорожки, не клип и не значок перехода
      const r = o.getBoundingClientRect(), b = scroll.getBoundingClientRect(); if (b.height < 30) return;
      if (r.top < b.top || r.bottom > b.bottom) scroll.scrollTop += r.top - b.top - Math.max(4, (b.height - r.height) / 2);
    });
  }
  function fit() {
    studioCols(); requestAnimationFrame(moreTools);
    keepSel();
    const o = out(), bw = view.clientWidth - 16, bh = view.clientHeight - 16;
    if (bw <= 0 || bh <= 0) return;
    const k = Math.min(bw / o.w, bh / o.h), cw = Math.round(o.w * k), ch = Math.round(o.h * k);
    canvas.style.width = cw + "px"; canvas.style.height = ch + "px";
    // снимок кадра — в 1080 по короткой стороне; увеличенное превью — точнее, до 2160 (детали чёткие)
    const dpr = Math.min(2, devicePixelRatio || 1), zk = vz.ks, q = snapRes ? 1080 / (Math.min(cw, ch) * dpr) : Math.min(zk, 1080 * Math.min(2, zk) / (Math.min(cw, ch) * dpr));
    canvas.width = Math.max(2, Math.round(cw * dpr * q)); canvas.height = Math.max(2, Math.round(ch * dpr * q));
    over.style.width = cw + "px"; over.style.height = ch + "px";
    for (const x of [paintCv, onionCv]) { x.style.width = cw + "px"; x.style.height = ch + "px"; }
    sizeVids(cw, ch); over.width = canvas.width; over.height = canvas.height;
    for (const b of blendCvs.values()) { b.style.width = cw + "px"; b.style.height = ch + "px"; b.width = canvas.width; b.height = canvas.height; }
    if (onion) requestAnimationFrame(() => paintOnion());
    // рамка Instagram: где интерфейс закрывает картинку (в готовое видео не попадает)
    const gOn = !!settings.get("guides") && P.clips.length > 0;
    guides.hidden = !gOn; guideBtn.classList.toggle("on", gOn);
    guides.style.width = cw + "px"; guides.style.height = ch + "px";
    guides.replaceChildren(...(P.format === "9:16"
      ? [h("i.gz", { style: { top: 0, height: "12%" } }, h("b", {}, "шапка")), h("i.gz", { style: { bottom: 0, height: "21%" } }, h("b", {}, "подпись и кнопки")),
        h("i.gz", { style: { right: 0, width: "15%", top: "45%", height: "34%" } }), h("i.gl", { style: { top: "14.85%" } }, h("b", {}, "лента 4:5")), h("i.gl", { style: { top: "85.15%" } }),
        h("i.gv", { style: { left: "5.5%" } }), h("i.gv", { style: { left: "94.5%" } })]
      : [h("i.gv", { style: { left: "5%" } }), h("i.gv", { style: { left: "95%" } }), h("i.gl", { style: { top: "5%" } }), h("i.gl", { style: { top: "95%" } }), h("i.gv.c", { style: { left: "50%" } }), h("i.gl.c", { style: { top: "50%" } })]));
    const pad = scroll.clientWidth / 2;
    inner.style.padding = `0 ${pad}px`;
    tlSettle();
    if (vz.k > 1 && typeof zoomApply === "function") zoomApply();
    draw();
  }
  const grab = ed.querySelector(".tl-grab"), tl = ed.querySelector(".tl");
  // «студия»: высота дорожки помнится отдельно — с открытой панелью (дорожка внизу, низкая) и без (дорожка с середины до низа)
  const tlVar = () => (panel ? "--tlrow" : "--tlrow0"), tlKey = () => (panel ? "tlrowP" : "tlrow0");
  const setTlh = (v) => {
    if (ed.classList.contains("studio")) { ed.style.setProperty(tlVar(), clamp(v, 104, Math.round(innerHeight * 0.75)) + "px"); return; }   // «студия»: высота дорожки — строка сетки (своя для «с панелью» и «без»)
    tl.style.height = clamp(v, 96, Math.round(innerHeight * 0.55)) + "px";
  };
  // Раскладка «Студия» (iPad альбомно, компьютер): картинка справа во всю высоту, слева сверху — настройки, снизу — дорожка
  // (как «большой экран» в CapCut на компьютере). Кнопка вверху переключает на обычную; выбор помнится.
  const wide = () => innerWidth >= 1000 && innerWidth > innerHeight * 1.15;
  function applyLayout() {
    const on = wide() && settings.get("layout") !== "classic";
    if (on === ed.classList.contains("studio")) return;
    ed.classList.toggle("studio", on);
    if (on) tl.style.height = "";
    layoutBtn.classList.toggle("on", on);
    requestAnimationFrame(() => { fit(); autoTl(); layout(); });
  }

  let gdrag = null;
  grab.addEventListener("pointerdown", (e) => { gdrag = { y: e.clientY, h: tl.offsetHeight }; grab.setPointerCapture(e.pointerId); });
  grab.addEventListener("pointermove", (e) => { if (gdrag) setTlh(gdrag.h + gdrag.y - e.clientY); });
  grab.addEventListener("pointerup", () => { if (gdrag) { if (ed.classList.contains("studio")) settings.set(tlKey(), tl.offsetHeight); else settings.set("tlh", tl.offsetHeight); gdrag = null; } });
  addEventListener("resize", applyLayout); applyLayout();
  const ro = new ResizeObserver(fit); ro.observe(view); ro.observe(scroll);

  // ——— видео
  let vw = 2, vh = 2;
  function sizeVids(w = vw, h = vh) { vw = w; vh = h; for (const v of view.querySelectorAll("video.src")) { v.style.width = w + "px"; v.style.height = h + "px"; } }
  // отметка каждого показанного кадра — на самом элементе (на наплыве элементы меняются местами)
  function watchFrames(v) {
    v.__f = 0;
    if (!v.requestVideoFrameCallback) return;
    const onF = (n, m) => { v.__f++; if (!v.paused && !v.seeking && m) { v.__mt = m.mediaTime; v.__mw = m.expectedDisplayTime || n; } v.requestVideoFrameCallback(onF); };
    v.requestVideoFrameCallback(onF);
  }
  // второй элемент того же файла: наплыв между двумя кусками одного видео (после «Разрезать») — играют оба сразу
  const vids2 = new Map();
  function vid2(key) {
    const r = vids.get(key);
    if (!r || !r.url || r.heavy) return null;   // второй 4K-декодер того же файла — нет (наплыв появится с лёгкой копией)
    let x = vids2.get(key);
    if (x && x.url === r.url) return x;
    if (x) { x.v.src = ""; x.v.remove(); }
    const v = h("video.src", { playsInline: true, preload: "auto", crossOrigin: "anonymous" });
    v.setAttribute("playsinline", ""); v.setAttribute("webkit-playsinline", "");
    x = { v, ok: false, url: r.url, w: 0, h: 0 };
    v.addEventListener("loadeddata", () => { x.ok = true; x.w = v.videoWidth; x.h = v.videoHeight; seek(t); });
    v.addEventListener("seeked", draw);
    watchFrames(v); v.src = r.url; view.prepend(v); sizeVids(); vids2.set(key, x);
    return x;
  }
  // элемент, который показывает второй клип наплыва
  function mixEl(m) {
    const a = P.clips[m.i];
    return a.media === m.b.media ? vid2(m.b.media) : vids.get(m.b.media);
  }
  const fmtFps = (f) => String(Math.round(f * 100) / 100).replace(".", ",");
  function fpsUpd() {
    const loc = locate(t), rec = loc && vids.get(loc.clip.media), b = loc && busyOf(loc.clip.media);
    const txt = !rec ? "" : rec.cf ? (rec.cf.old ? `${fmtFps(rec.cf.fps)} к/с · старая копия` : `${fmtFps(rec.cf.fps)} к/с · копия`) + (b && b.text.startsWith("Обновляю") ? " · обновляю" : "") : rec.heavy ? "оригинал 4K" : "оригинал";
    if (fpsTag.textContent !== txt) fpsTag.textContent = txt;
    fpsTag.hidden = !txt;
  }
  // Тяжёлое видео (больше 1080p — оригинал с устройства, пока нет лёгкой копии): в памяти держим только одно — то, что
  // сейчас под линией; остальные отпускаем (несколько 4K-декодеров на iPad — нехватка памяти, iOS перезапускает страницу)
  function parkHeavy(active) {
    for (const [k, r] of vids) {
      if (!r.heavy) continue;
      if (k === active) { if (r.parked) { r.parked = false; r.v.src = r.url; } }
      else if (!r.parked) { r.parked = true; r.ok = false; r.v.pause(); if (r.stream) r.stream.stop(); r.v.removeAttribute("src"); r.v.load(); }
    }
  }
  async function video(key) {
    if (vids.has(key)) return vids.get(key);
    const url = await mediaUrl(key);
    if (!url) return null;
    if (vids.has(key)) return vids.get(key);
    const v = h("video.src", { playsInline: true, preload: "auto", crossOrigin: "anonymous" });
    v.setAttribute("playsinline", ""); v.setAttribute("webkit-playsinline", "");
    const rec = { v, w: 0, h: 0, ok: false };
    vids.set(key, rec);
    v.addEventListener("loadeddata", () => { rec.w = v.videoWidth; rec.h = v.videoHeight; rec.ok = true; rec.heavy = rec.w * rec.h > 2.2e6; if (rec.heavy) parkHeavy(locate(t)?.clip.media); seek(t); makeThumbs(key); });
    v.addEventListener("seeked", draw);
    // счётчик новых кадров: пока видео играет, превью перерисовывает картинку только с новым кадром
    rec.frame = 0; watchFrames(v);
    // и отметка каждого показанного кадра: какой кадр исходника (mediaTime) и когда он на экране — по ней идут часы
    if (v.requestVideoFrameCallback) {
      rec.rvfc = true;
      const onF = () => { rec.frame++; v.requestVideoFrameCallback(onF); };
      v.requestVideoFrameCallback(onF);
    }
    // видео — настоящего размера прямо под картинкой превью (её закрывает холст). Раньше оно было 2×2 точки и прозрачным:
    // Safari такое видео считает невидимым и отдаёт меньше кадров (замер на iPad: 20 к/с вместо 30)
    v.src = url; rec.url = url; view.prepend(v); sizeVids();
    loadFast(key, rec);
    copyFps(key).then((c) => { rec.cf = c; fpsUpd(); });
    return rec;
  }
  // быстрый путь воспроизведения: кадры — из декодера WebCodecs, звук — отдельный <audio> (см. fastplay.mjs)
  async function loadFast(key, rec) {
    const url = rec.url, f = await openFast(await mediaBlob(key).catch(() => null));
    if (!f || rec.url !== url || !alive) return;
    if (rec.stream) rec.stream.stop();
    rec.fast = f; rec.stream = null;
    if (f.audio) {
      const a = rec.a || new Audio();
      a.preload = "auto"; a.preservesPitch = true; a.src = url; rec.a = a;
      a.volume = clamp(P.volume, 0, 1); a.muted = P.volume <= 0;
    } else rec.a = null;
  }
  function startFast(rec, c, local) {
    const src = Math.min(srcAt(c, local), c.out - 0.001);
    // подготовленный на паузе поток с того же места — берём его (пуск без задержки на декодирование)
    if (!(rec.stream && rec.stream.alive && !rec.stream.cur && Math.abs(rec.stream.start - src) < 0.02)) {
      if (rec.stream) rec.stream.stop();
      rec.stream = new Stream(rec.fast, src);
    }
    rec.vt = undefined; rec.rateT = 0;
    if (rec.a) { rec.a.currentTime = src; setRate(rec.a, rateAt(c, local)); rec.a.play().catch(() => {}); }
  }
  // новый способ (WebCodecs) — по переключателю в «Настройках»: на проверке в Chrome прежний способ вышел ровнее
  function fastOn(rec) { return !!rec.fast && !rec.fastOff && !window.__noFast && (!!settings.get("fastplay") || !!window.__fastplay); }
  function stopFast(rec) { if (rec.stream) { if (rec.stream.cur) rec.hold = rec.stream.cur; rec.stream.stop(); } if (rec.a) rec.a.pause(); }
  async function loadAll() {
    if (migrateMasks()) save();   // маски клипов → дорожка масок
    if (migrateOvs()) save();   // наложения → графика сцены (рисуется так же)
    await Promise.all(Object.keys(P.media).map(video));
    P.overlays.forEach(loadOv); P.sounds.forEach(loadSnd);
    for (const o of [...P.overlays, ...sceneBehinds(P, null, total())]) if (o.behind) for (const k of Object.keys(personRanges(o))) personOf(k, P.media[k]?.name, draw).then(() => alive && draw()).catch(() => {});
    layout(); seek(t);
    restoreMissing().then(checkProject);
    upgradeOld(Object.keys(P.media), (k) => P.media[k]?.name).catch(() => {});   // старые копии 30 к/с у видео 50/60 к/с — обновить в фоне
  }
  // Проверка проекта (особенно из чата «Монтаж»): чего нет ни на устройстве, ни в MEGA — показать списком, а не рисовать
  // молча запасным шрифтом или пустым местом. Один раз на версию проекта.
  async function checkProject() {
    if (!alive || !cloud.signedIn()) return;
    const mark = "checked:" + P.id + ":" + (P.updated || 0);
    if (settings.get(mark)) return;
    const miss = { video: [], image: [], audio: [], font: [] };
    try {
      for (const k of Object.keys(P.media)) if (!vids.has(k) && !(await mediaUrl(k))) {
        const lib = await library().catch(() => []);
        if (!lib.some((m) => m.key === k)) miss.video.push(P.media[k]?.name || k);
      }
      for (const [k, rec] of Object.entries(P.images || {})) if (P.overlays.some((o) => o.image === k) && !(await imageUrl(k)) && !(await ensureImage(k, rec).catch(() => null))) miss.image.push(rec?.name || k);
      for (const [k, rec] of Object.entries(P.audios || {})) if (P.sounds.some((x) => x.audio === k) && !(await audioUrl(k)) && !(await ensureAudio(k, rec).catch(() => null))) miss.audio.push(rec?.name || k);
      const st = [P.subs?.style, ...(P.subs?.styles || []).map((m) => m.style), ...Object.values(P.words || {}).flat().flatMap((w) => [w.ls, w.ws, w.rs]), ...(P.texts || []).map((x) => x.style)];
      const names = [...new Set(st.map((x) => x && x.font).filter((f) => f && !SUB_FONTS[f]))];
      if (names.length) {
        let list = await packFonts(false);
        if (names.some((n) => !list.some((f) => f.name === n))) list = await packFonts(true);
        for (const n of names) if (!list.some((f) => f.name === n)) miss.font.push(n);
      }
    } catch (e) { console.warn("проверка проекта:", e); return; }   // нет связи — проверим в другой раз
    if (!alive) return;
    settings.set(mark, 1);
    const parts = [["video", "Видео (MEGA «Исходники»)"], ["image", "Картинки"], ["audio", "Звуки и музыка"], ["font", "Шрифты (будет запасной шрифт)"]].filter(([k]) => miss[k].length);
    if (!parts.length) return;
    sheet("В проекте не всё нашлось", [
      h("p.hint", {}, "Этого нет ни на устройстве, ни в MEGA. Положите файлы в MEGA («Для монтажа ПАК» — шрифты, картинки, звуки; «Исходники» — видео) и откройте проект заново."),
      ...parts.flatMap(([k, n]) => [h("div.sl-top.strong", {}, n), h("ul.miss", { "data-miss": k }, miss[k].map((x) => h("li", {}, x)))])]);
  }
  // копии для превью, которых нет на этом устройстве, — подтянуть из MEGA
  let restoring = false;
  const restoreErr = new Map();   // key → почему не вышло восстановить
  // «Восстановить»: какие клипы без файла и что с каждым можно сделать — одним касанием все из MEGA, остальные — файлом с устройства
  async function openRestore() {
    const miss = [...new Set([...P.clips.map((c) => c.media), ...P.overlays.filter((o) => o.kind === "video").map((o) => o.media)])].filter((k) => k && P.media[k] && !vids.has(k));
    if (!miss.length) return toast("Все файлы на месте");
    const lib = cloud.signedIn() ? await library().catch(() => []) : [];
    const pick = h("input", { type: "file", accept: "video/*", hidden: true });
    const row = (k) => {
      const m = lib.find((x) => x.key === k), b = busyOf(k), name = P.media[k].name;
      const st = b ? b.text + (b.p != null ? " " + Math.round(b.p * 100) + " %" : "…") : restoreErr.get(k) || (m ? (m.proxy ? "Есть в MEGA — скачаю копию" : "Оригинал в MEGA — сборщик сделает копию (~3 мин)") : "Нет ни на устройстве, ни в MEGA");
      return h("div.rs-row", { "data-restore-key": k }, h("div.rs-main", {}, h("b", {}, name), h("small", {}, st)),
        m ? null : h("button.btn.small", { "data-restore-pick": k, onclick: () => { pick.onchange = () => relink(k, pick.files[0]); pick.click(); } }, "Выбрать файл"));
    };
    const list = h("div.rs-list", {}, miss.map(row));
    const s = sheet("Клипы без файла", h("div.rs", {},
      h("p.hint", {}, "Файл клипа не на этом устройстве (iOS могла очистить память или проект открыт на другом устройстве). Монтаж не потерян — нужен только файл."),
      list, pick,
      lib.some((m) => miss.includes(m.key)) ? h("button.btn.primary.wide", { "data-restore-all": "1", onclick: () => { restoreErr.clear(); restoreMissing(); toast("Восстанавливаю из MEGA"); } }, "Взять всё из MEGA") : null));
    const off = onMedia(() => { if (!s.el.isConnected) return off(); const left = miss.filter((k) => P.media[k] && !vids.has(k)); if (!left.length) { off(); s.close(); toast("Файлы на месте"); } else list.replaceChildren(...left.map(row)); });
  }
  // файл с устройства вместо пропавшего (то же видео, возможно под другим именем): клипы переходят на него, монтаж прежний
  async function relink(old, file) {
    if (!file) return;
    try {
      const { rec, upload } = await addFromDevice(file);
      upload.catch((e) => toast("Не удалось загрузить в MEGA: " + e.message, 6000));
      if (!rec) return toast("Это устройство не показывает такой формат", 5000);
      const oldDur = P.media[old]?.dur || 0;
      begin();
      if (rec.key !== old) {
        const np = JSON.parse(JSON.stringify(P).split(old).join(rec.key));   // ключ — 16 знаков sha256: встречается только как ключ файла
        for (const k of Object.keys(np)) P[k] = np[k];
      }
      P.media[rec.key] = { name: rec.name, dur: rec.dur, w: rec.w, h: rec.h };
      await video(rec.key); layout(); seek(t); save();
      if (oldDur && Math.abs((rec.dur || 0) - oldDur) > 0.5) toast("Длина видео другая — проверьте клипы", 5000);
    } catch (e) { toast(e.message, 5000); }
  }
  async function restoreMissing() {
    const miss = Object.keys(P.media).filter((k) => !vids.has(k));
    if (!miss.length || restoring || !cloud.signedIn()) return;
    restoring = true;
    try {
      const lib = await library();
      // в MEGA есть: копия готова — скачать, нет — сборщик сделает (все сразу; продолжится и после перезапуска)
      await Promise.all(miss.map(async (k) => {
        const m = lib.find((x) => x.key === k);
        if (!m) return;
        try { if (m.proxy || m.local) await ensure(m); else await lightCopy(m); await video(k); layout(); } catch (e) { restoreErr.set(k, e.message); layout(); }
      }));
    } catch {} finally { restoring = false; }
  }
  const offMedia = onMedia(() => { if (alive) { for (const k of Object.keys(P.media)) if (!vids.has(k)) video(k).then((r) => r && layout()); else swapLight(k); layoutBusy(); } });
  // пришла лёгкая копия (1080p) вместо тяжёлого оригинала с устройства — превью переходит на неё: iPad не тянет 4K, особенно на ускорении
  async function swapLight(k) {
    const r = vids.get(k), url = await mediaUrl(k);
    if (!r || !url || r.url === url || playing) return;
    r.url = url; r.ok = false; r.heavy = false; r.parked = false; r.v.src = url; r.fast = null; loadFast(k, r);
    copyFps(k).then((c) => { r.cf = c; fpsUpd(); });
  }

  // «За человеком»: поверх наложений — человек из готового кадра (холст превью) по его маске (worker/person.py; та же
  // геометрия кадра, что у видео: размер, сдвиг, поворот, ключи, стабилизация)
  let cutCv = null;
  function personCut(c2, loc, rec, fr) {
    if (!loc || !rec || !rec.ok) return;
    const pm = persons.get(loc.clip.media); if (!pm) return;
    const ts = playing && rec.v.__mt != null ? rec.v.__mt : srcAt(loc.clip, loc.local), m = pm.peek(pm.index(ts));
    if (!m) return;
    const W = over.width, H = over.height, o = out();
    if (!cutCv) cutCv = document.createElement("canvas");
    if (cutCv.width !== W || cutCv.height !== H) { cutCv.width = W; cutCv.height = H; }
    const g = cutCv.getContext("2d");
    g.setTransform(1, 0, 0, 1, 0, 0); g.globalCompositeOperation = "copy"; g.drawImage(canvas, 0, 0, W, H);
    const [x0, y0] = srcToView(fr, rec.w, rec.h, o, 0, 0), [x1, y1] = srcToView(fr, rec.w, rec.h, o, 1, 0), [x2, y2] = srcToView(fr, rec.w, rec.h, o, 0, 1);
    g.globalCompositeOperation = "destination-in";
    g.setTransform((x1 - x0) * W, (y1 - y0) * H, (x2 - x0) * W, (y2 - y0) * H, x0 * W, y0 * H); g.drawImage(m, 0, 0, 1, 1);
    g.setTransform(1, 0, 0, 1, 0, 0); g.globalCompositeOperation = "source-over";
    c2.drawImage(cutCv, 0, 0);
  }
  // места исходников под наложением (секунды каждого файла) — для задания «вырезать человека»
  function personRanges(o) {
    const r = {};
    P.clips.forEach((c, i) => {
      const s0 = startOf(i), e0 = s0 + len(c), a = Math.max(o.start, s0), b = Math.min(o.end, e0);
      if (b <= a) return;
      const sa = srcAt(c, a - s0), sb = srcAt(c, b - s0);
      (r[c.media] ||= []).push([Math.round(Math.min(sa, sb) * 100) / 100, Math.round(Math.max(sa, sb) * 100) / 100]);
    });
    return r;
  }
  const covered = (pm, rs) => rs.every(([a, b]) => pm.ranges.some(([x, y]) => x <= a + 0.05 && y >= b - 0.05));
  async function ensurePerson(o) {
    for (const [k, rs] of Object.entries(personRanges(o))) {
      const name = P.media[k]?.name;
      let pm = await personOf(k, name, () => alive && draw()).catch(() => null);
      if (pm && covered(pm, rs)) continue;
      const all = [...(pm ? pm.ranges : []), ...[...P.overlays, ...sceneBehinds(P, null, total())].filter((x) => x.behind).flatMap((x) => personRanges(x)[k] || [])];
      try { pm = await requestPerson(k, name, all, () => alive && draw()); if (pm) { persons.set(k, pm); draw(); } } catch (e) { if (alive) toast(e.message, 5000); }
    }
    if (alive) { draw(); renderPanel(); }
  }

  // гистограмма (как «Гистограмма» в Resolve): R, G, B по кадру превью — видно пересвет справа и провалы слева
  const histo = h("canvas.histo", { width: 256, height: 72, "aria-label": "Гистограмма" }), hsmall = document.createElement("canvas");
  let histT = 0, histTO = 0, slideT = 0, drawReq = 0;
  function histSoon() { const n = performance.now(); clearTimeout(histTO);
    if (n - slideT > 300 && n - histT > 250) { histT = n; updHisto(); }
    else histTO = setTimeout(() => { if (histo.isConnected) { histT = performance.now(); updHisto(); } }, Math.max(320 - (n - slideT), 260)); }
  const drawRaf = () => { slideT = performance.now(); if (!drawReq) drawReq = requestAnimationFrame(() => { drawReq = 0; draw(); }); };   // ползунок: одна перерисовка на кадр экрана
  function updHisto() {
    const W0 = 120, H0 = Math.max(2, Math.round(W0 * canvas.height / Math.max(1, canvas.width)));
    hsmall.width = W0; hsmall.height = H0; const sg = hsmall.getContext("2d", { willReadFrequently: true });
    try { sg.drawImage(canvas, 0, 0, W0, H0); } catch { return; }
    const d = sg.getImageData(0, 0, W0, H0).data, N = 64, cnt = [new Float32Array(N), new Float32Array(N), new Float32Array(N)];
    for (let i = 0; i < d.length; i += 4) for (let c = 0; c < 3; c++) cnt[c][d[i + c] >> 2]++;
    const g = histo.getContext("2d"), w = histo.width, hh = histo.height, mx = Math.sqrt(Math.max(1, ...cnt.flatMap((a) => [...a.slice(1, N - 1)]))) * 1.1;
    g.globalCompositeOperation = "source-over"; g.fillStyle = "#111114"; g.fillRect(0, 0, w, hh);
    g.strokeStyle = "rgba(255,255,255,.08)"; for (const q of [0.25, 0.5, 0.75]) { g.beginPath(); g.moveTo(q * w, 0); g.lineTo(q * w, hh); g.stroke(); }
    g.globalCompositeOperation = "lighter";
    ["rgba(255,60,60,.75)", "rgba(60,255,90,.7)", "rgba(70,120,255,.8)"].forEach((col, c) => {
      g.fillStyle = col; g.beginPath(); g.moveTo(0, hh);
      for (let i = 0; i < N; i++) { const y = hh - Math.min(1, Math.sqrt(cnt[c][i]) / mx) * (hh - 2); g.lineTo((i + 0.5) * w / N, y); }
      g.lineTo(w, hh); g.closePath(); g.fill();
    });
    g.globalCompositeOperation = "source-over";
    const tot = d.length / 4, lo = cnt.some((a) => a[0] / tot > 0.02), hi = cnt.some((a) => a[N - 1] / tot > 0.02);   // >2 % точек в крайнем — обрезано
    g.fillStyle = "#ff453a"; if (lo) g.fillRect(0, 0, 3, hh); if (hi) g.fillRect(w - 3, 0, 3, hh);
    histo.dataset.clip = (lo ? "lo" : "") + (hi ? "hi" : "");
  }
  // человек и фон (docs/PERSON-PLAN.md) — для видеокарты, до цвета: «Размыть фон» клипа по его маске и вырезанные люди
  // (графика style.cut: место — тем же рисовальщиком сцены, scene.mjs cutMatrix; кадр — её видео, маска — уменьшенная .lo.pm)
  let cutCtx = null;
  const eraseBm = new Map();   // файл заплатки → картинка (загружается один раз)
  function personEx(loc, rec, fr) {
    const ex = {};
    const er = loc && rec && rec.ok && fr && (loc.clip.erase || []).filter((e) => e.file && e.on !== false);
    if (er && er.length) {   // «Убрать предмет»: заплатка в точках исходника → кадр клипа (тем же преобразованием, что видео)
      const o = out(), s2v = (x, y) => srcToView(fr, rec.w, rec.h, o, fr.fh ? 1 - x : x, fr.fv ? 1 - y : y);
      const list = [];
      for (const e of er) {
        const bm = eraseBm.get(e.file);
        if (bm === undefined) { eraseBm.set(e.file, null); eraseImg(e.file).then((b) => { eraseBm.set(e.file, b); draw(); }).catch(() => eraseBm.delete(e.file)); continue; }
        if (!bm) continue;
        const [x0, y0] = s2v(e.x, e.y), [x1, y1] = s2v(e.x + e.w, e.y), [x2, y2] = s2v(e.x, e.y + e.h);
        list.push({ video: bm, A: [x1 - x0, y1 - y0, x2 - x0, y2 - y0, x0, y0], a: 1, rect: [e.x, e.y, e.w, e.h] });
      }
      if (list.length) { ex.erase = list; const q = persons.get(loc.clip.media); if (q) { const ts = playing && rec.v.__mt != null ? rec.v.__mt : srcAt(loc.clip, loc.local), m = q.peek(q.index(ts)); if (m) ex.pm = m; } }
    }
    const pb = loc && loc.clip.pbg, pm = pbgOn(pb) && rec && rec.ok ? persons.get(loc.clip.media) : null;
    if (pm) { const ts = playing && rec.v.__mt != null ? rec.v.__mt : srcAt(loc.clip, loc.local), m = pm.peek(pm.index(ts)); if (m) ex.pbg = { ...pb, matte: m }; }
    const PS = P.scene?.elements?.some((e) => e.kind === "video" && e.style?.cut) ? hideTracks(P, hiddenT) : null;
    if (PS && PS.scene?.elements?.length) {
      const env = sceneEnv(), roots = new Set(), up = (e) => { while (e && e.parent) e = PS.scene.elements.find((x) => x.id === e.parent); return e; };
      for (const e of PS.scene.elements) if (e.kind === "video" && e.style?.cut) { const r = up(e); if (r) roots.add(r.id); }
      cutCtx ||= document.createElement("canvas").getContext("2d");
      const cuts = [];
      drawScene(cutCtx, over.width, over.height, t, PS, { ...env, only: roots, cut: (el, M, a) => {
        const v = env.img(el.style.src, el), r = ovVids.get("sc:" + el.id); if (!v) return;
        const w = v.videoWidth || r?.w || 1, hh = v.videoHeight || r?.h || 1, q = persons.get(el.style.src);
        const ts = v.__mt != null && playing ? v.__mt : v.currentTime, mt = q ? q.peek(q.index(ts)) : null;
        cuts.push({ video: v, matte: mt, A: M(w, hh), a, wait: !mt });
      } });
      if (cuts.length) ex.cuts = cuts;
    }
    if (loc && (P.effects || []).some((f) => f.only && f.start <= t && t < f.end)) {   // эффект «только фон / только человек» — нужна маска человека клипа
      const q = rec && rec.ok ? persons.get(loc.clip.media) : null, ts = q && (playing && rec.v.__mt != null ? rec.v.__mt : srcAt(loc.clip, loc.local));
      ex.mk = { matte: q ? q.peek(q.index(ts)) : null };
    }
    window.__pex = { cuts: ex.cuts?.length || 0, matte: !!ex.cuts?.some((c) => c.matte), pbg: !!ex.pbg };   // для тестов
    return ex.pbg || ex.cuts || ex.erase || ex.mk ? ex : null;
  }
  let lastBlend = 0;
  function draw() {
    if (!R || !alive) return;
    const loc = locate(t), rec = loc && vids.get(loc.clip.media);
    const D = window.__perfD, q = () => D && performance.now(), a0 = q();
    // кадр декодера: при воспроизведении — текущий; сразу после паузы, пока видео-элемент ищет точный кадр, — последний показанный
    const fz = !rec || !rec.ok ? null : playing ? (fastOn(rec) ? rec.stream?.cur : null) : rec.v.seeking ? rec.hold : null;
    // наплыв: второй клип смешивается с первым (его видео играет одновременно)
    const mx = loc && mixAt(t), eb = mx && mx.i === loc.i ? mixEl(mx) : null;
    const mix = eb && eb.ok ? { video: eb.v, sw: eb.w, sh: eb.h, fr: frameAt(mx.b, mx.localB), frame: playing && eb.v.__mt != null ? eb.v.__f : null, w: mx.w } : null;
    if (mix) mix.fr = withCam(withFx(mix.fr, fxOn(), t), P.cam, t);
    let fr = loc && withCam(withFx(frameAt(loc.clip, loc.local), fxOn(), t), P.cam, t);   // «Тряска», «Наезд-рывок»; движение всего ролика
    const st = loc && !stabCompare && loc.clip.stab && loc.clip.stab !== "off" && stabCorr(stabSrc(loc.clip), loc.clip.stab, stabOpt(loc.clip));
    if (fr && (loc.clip.flipH || loc.clip.flipV)) fr = { ...fr, fh: !!loc.clip.flipH, fv: !!loc.clip.flipV };
    if (fr && loc.clip.bg) fr = { ...fr, bg: loc.clip.bg };   // «Фон» клипа: размытие или цвет вместо чёрных полей
    if (mix && mx.b.bg) mix.fr = { ...mix.fr, bg: mx.b.bg };
    if (st) fr = { ...fr, stab: stabAt(st, playing && rec && rec.v.__mt != null ? rec.v.__mt : srcAt(loc.clip, loc.local)) };   // стабилизация — по показанному кадру
    if (fr && loc.clip.light && P.lights?.[loc.clip.media]) fr = { ...fr, gain: lightAt(P.lights[loc.clip.media], playing && rec && rec.v.__mt != null ? rec.v.__mt : srcAt(loc.clip, loc.local), typeof loc.clip.light === "number" ? loc.clip.light : 1) };   // «Выровнять свет»
    if (mix && mx.b.light && P.lights?.[mx.b.media]) mix.fr = { ...mix.fr, gain: lightAt(P.lights[mx.b.media], srcAt(mx.b, mx.localB), typeof mx.b.light === "number" ? mx.b.light : 1) };
    const px = P.effects.length ? pfxAt(fxOn(), t) : null;   // размытие, глитч, Ч/Б, зеркало… — по точкам кадра
    const ex = personEx(loc, rec, fr);
    if (fz) R.draw(fz.canvas, rec.w, rec.h, out(), fr, gradeOf(loc.clip), ex ? null : fz.timestamp, mix, px, 0, ex);
    else if (rec && rec.ok) {
      // замедление: кадры исходника реже, чем экран, — новый кадр плавно проявляется поверх прошлого (смешивание)
      const rt = rateAt(loc.clip, loc.local), cf = (rec.cf?.fps || 30) * rt, blend = playing && rec.rvfc && rt < 0.99 && cf < 45 && !loc.clip.reverse && loc.clip.freeze == null ? 1000 / cf : 0;
      // на паузе тот же кадр не грузится в видеокарту заново (правка текста, ползунков — только перерисовка): ключ — время, кадр, размер
      const v = rec.v, fk = playing && rec.rvfc ? v.__f : !v.seeking && v.readyState >= 2 ? `p${v.currentTime}|${v.__f}|${canvas.width}x${canvas.height}|${fr?.scale ?? 1}` : null;
      R.draw(v, rec.w, rec.h, out(), fr, gradeOf(loc.clip), fk, mix, px, blend, ex);
      lastBlend = blend;
    }
    else R.draw(null);
    if ((R.lutFail?.size || 0) !== lutFails) { lutFails = R.lutFail.size; if (lutFails) toast("LUT не применён: " + [...R.lutFail.values()][0], 6000); lutRe(); }   // видеокарта отказала — сказать, не молчать
    // гистограмма читает кадр с видеокарты (дорого на iPad): пока тянут ползунок — нет, через 0,3 с после; не чаще 4 раз/с
    if (panel === "color" && histo.isConnected) histSoon();
    const a1 = q();
    const c2 = over.getContext("2d");
    c2.clearRect(0, 0, over.width, over.height);
    { const ms = masksAt(hiddenT("mk") ? [] : P.masks, t, maskXf), io = (m) => (m.fillImg ? ovImgs.get(m.fillImg)?.img || (loadMaskImg(m.fillImg), null) : null);
      if (ms.length) for (const m of ms) drawMaskCached(c2, over.width, over.height, m, newCv, io); else drawMaskCached(c2, over.width, over.height, loc && loc.clip.mask, newCv); }   // все маски в этот миг: видно только там, где видно в каждой   // маска ролика: своя дорожка, ключи
    poolN = 0;
    const PS = hideTracks(P, hiddenT);   // скрытые «глазом» дорожки сцены (текст, наложения, облака) — как у сборщика
    // смешивание: свой холст на режим (залит нейтральным цветом), CSS mix-blend-mode — как ffmpeg blend у сборщика
    const scB = PS.scene?.elements?.length ? sceneBlends(PS, sceneEnv().res, total()) : [];   // графика со смешиванием — в тех же слоях
    const groups = blendGroups(t, [...P.overlays, ...scB], P.effects);
    for (const [m, b] of blendCvs) if (!groups.has(m)) b.hidden = true;
    for (const [m, g] of groups) {
      const b = blendCv(m), bx = b.getContext("2d"); b.hidden = false;
      drawBlend(bx, b.width, b.height, t, m, g, (list) => { drawOverlays(bx, b.width, b.height, t, list.filter((o) => !o.scene), ovSource, makeCv, newCv);
        const only = new Set(list.filter((o) => o.scene).map((o) => o.scene)); if (only.size) drawScene(bx, b.width, b.height, t, PS, { ...sceneEnv(), only }); });
    }
    const plain = (hiddenT("ov") ? [] : P.overlays).filter((o) => !blendOf(o.blend)).map((o) => (!playing && o.id === ovSel ? { ...o, in: "none", out: "none" } : o)), behind = plain.filter((o) => o.behind && t >= o.start && t < o.end);
    const scBh = PS.scene?.elements?.length ? sceneBehinds(PS, sceneEnv().res, total()).filter((o) => t >= o.start && t < o.end) : [];
    if (behind.length || scBh.length) {   // «за человеком»: наложения и графика — в слой под человеком
      drawOverlays(c2, over.width, over.height, t, behind, ovSource, makeCv, newCv);
      if (scBh.length) drawScene(c2, over.width, over.height, t, PS, { ...sceneEnv(), only: new Set(scBh.map((o) => o.scene)) });
      personCut(c2, loc, rec, fr);
    }
    drawOverlays(c2, over.width, over.height, t, plain.filter((o) => !o.top && !(behind.length && o.behind)), ovSource, makeCv, newCv);
    const sc = PS.scene?.elements?.length ? sceneEnv() : null;   // графика сцены: слой «с видео» (under) — здесь, как наложения
    if (sc) drawScene(c2, over.width, over.height, t, PS, { ...sc, under: true });
    drawTransitions(c2, over.width, over.height, t, trList());
    if (P.effects.length && !hiddenT("fx")) drawEffects(c2, over.width, over.height, t, P.effects, newCv, true);
    if (!hiddenT("cl")) drawClouds(c2, over.width, over.height, t, P.clouds);
    if (sc) drawScene(c2, over.width, over.height, t, PS, { ...sc, under: false, top: false });   // текстовый слой: над облаками, под субтитрами
    const a2 = q();
    if (P.subs?.on && lines.length && !hiddenT("sub")) drawSubs(c2, over.width, over.height, t, lines, subStyle());
    const a3 = q();
    if (P.texts.length && !hiddenT("tx")) drawSubs(c2, over.width, over.height, t, tlines(), {});
    const tops = plain.filter((o) => o.top && !o.behind);   // «Поверх текста»: наложение выше субтитров и титров
    if (tops.length) drawOverlays(c2, over.width, over.height, t, tops, ovSource, makeCv, newCv);
    if (sc) drawScene(c2, over.width, over.height, t, PS, { ...sc, under: false, top: true });
    if (P.effects.length && !hiddenT("fx")) drawEffects(c2, over.width, over.height, t, P.effects, newCv, false);
    if (!playing && ovSel && (panel !== "overlay" || ovTab !== 2)) {   // рамка выбранного наложения (как в CapCut Pro)
      const o = P.overlays.find((x) => x.id === ovSel && t >= x.start && t < x.end), sz = o && ovSize(o);
      const F = sz && ovPose({ ...o, in: "none", out: "none" }, t, over.width, over.height, sz.w, sz.h);
      if (F) { c2.save(); c2.translate(F.cx, F.cy); c2.rotate(F.rot); c2.strokeStyle = "#ffffff"; c2.lineWidth = Math.max(1.5, over.width / 400); c2.setLineDash([6, 4]); c2.shadowColor = "rgba(0,0,0,.6)"; c2.shadowBlur = 3; c2.strokeRect(-F.w / 2, -F.h / 2, F.w, F.h); c2.restore(); }
    }
    syncStabBadge(loc); if (typeof syncGizmo === "function") try { syncGizmo(); syncScGizmo(); } catch {}
    if (stabGraph && stabGraph.isConnected && loc) drawStabGraph(stabGraph, loc.clip, srcAt(loc.clip, loc.local));
    const tr = panel === "stab" && loc && loc.clip.track && rec && tracks.get(loc.clip.track.req);
    if (tr) {   // крестик выбранной точки: где сборщик её нашёл в этом кадре (при «Как штатив» стоит на месте)
      const ts = playing && rec.v.__mt != null ? rec.v.__mt : srcAt(loc.clip, loc.local), q = tr.p[Math.max(0, Math.min(tr.p.length - 1, Math.round(ts * (tr.fps || 30))))];
      if (q) {
        const [vx, vy] = srcToView(fr, rec.w, rec.h, out(), q[0], q[1]), X = vx * over.width, Y = vy * over.height, r = Math.min(over.width, over.height) * 0.04;
        c2.save(); c2.lineWidth = Math.max(2, r / 6); c2.strokeStyle = "#30d158"; c2.shadowColor = "#000"; c2.shadowBlur = 3;
        c2.beginPath(); c2.arc(X, Y, r, 0, Math.PI * 2); c2.moveTo(X - r * 1.6, Y); c2.lineTo(X - r * 0.5, Y); c2.moveTo(X + r * 0.5, Y); c2.lineTo(X + r * 1.6, Y);
        c2.moveTo(X, Y - r * 1.6); c2.lineTo(X, Y - r * 0.5); c2.moveTo(X, Y + r * 0.5); c2.lineTo(X, Y + r * 1.6); c2.stroke(); c2.restore();
      }
    }
    if (pickDrag) {   // рамка выбора объекта, пока ведёте пальцем
      const d = pickDrag, X0 = Math.min(d.x0, d.x1) * over.width, Y0 = Math.min(d.y0, d.y1) * over.height, X1 = Math.max(d.x0, d.x1) * over.width, Y1 = Math.max(d.y0, d.y1) * over.height;
      c2.save(); c2.lineWidth = 3; c2.setLineDash([10, 6]); c2.strokeStyle = "#30d158"; c2.fillStyle = "rgba(48,209,88,.15)";
      if (X1 - X0 > 6 || Y1 - Y0 > 6) { c2.fillRect(X0, Y0, X1 - X0, Y1 - Y0); c2.strokeRect(X0, Y0, X1 - X0, Y1 - Y0); }
      else { c2.setLineDash([]); c2.beginPath(); c2.arc(X0, Y0, Math.min(over.width, over.height) * 0.03, 0, Math.PI * 2); c2.stroke(); }
      c2.restore();
    }
    if (D) D.push([a1 - a0, a2 - a1, a3 - a2, q() - a3]);
  }
  function seek(time, fromScroll) {
    t = clamp(time, 0, total());
    const loc = locate(t);
    parkHeavy(loc?.clip.media); fpsUpd();
    for (const [k, r] of vids) if (!loc || k !== loc.clip.media) r.v.pause();
    if (loc) {
      const rec = vids.get(loc.clip.media);
      if (rec && rec.ok) {
        const want = Math.min(srcAt(loc.clip, loc.local), loc.clip.out - 0.001);
        setRate(rec.v, rateAt(loc.clip, loc.local));
        if (Math.abs(rec.v.currentTime - want) > 0.005) rec.v.currentTime = want;
      }
    }
    const mx = loc && mixAt(t), eb = mx && mx.i === loc.i ? mixEl(mx) : null;
    if (eb && eb.ok && !playing) {   // наплыв на паузе: второе видео — на свой кадр
      const want = Math.min(srcAt(mx.b, mx.localB), mx.b.out - 0.001);
      eb.v.pause(); if (Math.abs(eb.v.currentTime - want) > 0.005) eb.v.currentTime = want;
    }
    if (!fromScroll) tlSettle();
    tNow.textContent = fmtTime(t, true);
    syncKeys();
    syncOv(); syncSnd();
    draw();
    if (!playing) prime();
    if ((panel === "frame" || panel === "mask" || panel === "speed") && loc?.clip.id !== shown && !ptrs.size && !sel) renderPanel();
    else if (panel === "frame" && !playing && !ptrs.size) renderPanel();   // кнопки ключей и ползунки — для места линии   // ключи: ползунки — вид кадра в этом месте
    if (panel === "speed" && curveHook && side.querySelector("canvas.curve")) curveHook();
  }
  // скорость видео меняем, только если она заметно другая: частые смены на iPad останавливают картинку и звук
  // меняем скорость, только если она разошлась с нужной больше чем на tol: каждая смена в Safari на миг останавливает
  // видео и звук (замер на iPad: на кривой время стояло 19 раз в секунду, на 1× — 1 раз)
  let rateN = 0;
  function setRate(v, r, tol = 0.04) { r = clamp(r, 0.0625, 16); if (Math.abs(v.playbackRate - r) > r * tol) try { v.playbackRate = r; rateN++; } catch {} }
  // на паузе заранее готовим поток кадров с текущего места: по ▶ первый кадр уже декодирован
  let primeT = 0;
  function prime() {
    clearTimeout(primeT);
    primeT = setTimeout(() => {
      if (playing) return;
      const loc = locate(t), rec = loc && vids.get(loc.clip.media);
      if (!rec || !fastOn(rec)) return;
      const src = Math.min(srcAt(loc.clip, loc.local), loc.clip.out - 0.001);
      if (rec.stream && rec.stream.alive && !rec.stream.cur && Math.abs(rec.stream.start - src) < 0.02) return;
      if (rec.stream) rec.stream.stop();
      rec.stream = new Stream(rec.fast, src);
    }, 150);
  }
  const cvol = (c) => (!c ? 1 : c.mute || c.pitch === "mute" || c.freeze != null || c.reverse ? 0 : c.volume ?? 1);   // громкость клипа; у стоп-кадра и обратного хода в превью звука нет
  function setVolume() {
    const c = playing ? P.clips[pi] : locate(t)?.clip;
    let vol = trk("vid").mute ? 0 : P.volume * cvol(c);
    if (c && (c.fadeIn || c.fadeOut)) {   // плавное появление и затухание звука клипа
      const i = P.clips.indexOf(c), loc = t - startOf(i), ln = len(c);
      if (c.fadeIn > 0) vol *= clamp(loc / c.fadeIn, 0, 1);
      if (c.fadeOut > 0) vol *= clamp((ln - loc) / c.fadeOut, 0, 1);
    }
    const keep = !(c && c.pitch === "natural");   // «Натуральный» звук: высота меняется вместе со скоростью, как у плёнки
    for (const r of [...vids.values(), ...vids2.values()]) for (const m of [r.v, r.a]) if (m) { m.volume = clamp(vol, 0, 1); m.muted = vol <= 0; m.preservesPitch = keep; m.webkitPreservesPitch = keep; }
  }
  function play() {
    if (!P.clips.length) return;
    if (t >= total() - 0.05) seek(0);
    const loc = locate(t);
    pi = loc.i; playing = true; lastTick = performance.now();
    setVolume();
    // iPad/iPhone: каждое видео должно быть запущено касанием хотя бы раз
    for (const [k, r] of vids) if (k !== loc.clip.media && !r.unlocked) { r.unlocked = true; const p = r.v.play(); p && p.then(() => { if (!playing || P.clips[pi]?.media !== k) r.v.pause(); }).catch(() => {}); }
    const rec = vids.get(loc.clip.media);
    // iPad: звук каждого <audio> тоже надо один раз запустить касанием
    for (const [k, r] of vids) if (r.a && !r.aUnlocked && k !== loc.clip.media) { r.aUnlocked = true; const p = r.a.play(); p && p.then(() => { if (!playing || P.clips[pi]?.media !== k) r.a.pause(); }).catch(() => {}); }
    if (rec && fastOn(rec)) { rec.unlocked = rec.aUnlocked = true; rec.v.pause(); startFast(rec, loc.clip, loc.local); }
    else if (rec && (loc.clip.freeze != null || loc.clip.reverse)) { rec.unlocked = true; rec.v.pause(); }   // стоп-кадр и обратный ход: видео не играет, кадр ставится по часам
    else if (rec) { rec.unlocked = true; rec.vt = undefined; rec.v.__mt = null; rec.rateT = 0; setRate(rec.v, rateAt(loc.clip, loc.local)); rec.v.play().catch(() => {}); }
    for (const [id, r] of ovVids) if (!r.unlocked) { r.unlocked = true; const o = [...P.overlays, ...scVids].find((x) => x.id === id); if (o && (o.volume ?? 0) > 0) r.v.muted = false; const p = r.v.play(); p && p.then(() => syncOv()).catch(() => {}); }
    for (const a of sndEls.values()) if (a.el && !a.unlocked) { a.unlocked = true; const p = a.el.play(); p && p.then(() => syncSnd()).catch(() => {}); }
    syncOv(); syncSnd();
    syncBar(); requestAnimationFrame(tick);
  }
  function pause() {
    stopAt = null; if (!playing) return; playing = false; tlSettle();
    if (rec0 && rec0.mr.state === "recording") try { rec0.mr.stop(); } catch {}   // ролик остановился — запись голоса тоже
    for (const r of vids.values()) { r.v.pause(); r.v.__on = false; stopFast(r); r.fastOff = false; r.lagMs = 0; }
    for (const r of vids2.values()) { r.v.pause(); r.v.__on = false; }
    setVolume();
    seek(t);   // видео-элемент встаёт на точный кадр паузы (пока он ищет — виден последний кадр декодера)
    syncOv(); syncSnd(); syncBar(); for (const k of vids.keys()) swapLight(k);
  }
  function toggle() { if (playing) pause(); else { stopAt = null; play(); } }   // ▶ — без ограничения показа перехода
  // таймлайн при воспроизведении едет как картинка на видеочипе (transform), а не прокруткой: на iPad прокрутку ведёт
  // отдельный системный процесс, и команда «прокрутить» каждый кадр давала рывки и отставание дорожки
  let flow = null;
  // Начало ролика — у левого края, а не посреди экрана: пока линия ближе к началу, чем середина экрана, дорожка стоит
  // (сдвинута влево на edgeShift), а линия едет к ней. Прокрутка при этом прежняя (время = прокрутка / pps), поэтому
  // перемотка пальцем, колесо и воспроизведение работают как раньше; дальше середины — линия снова посередине.
  const EDGE = 14, tlHead = ed.querySelector(".tl-head");
  const edgeShift = () => Math.min(0, EDGE + t * pps - scroll.clientWidth / 2);
  function edgeApply(base) {
    const d = edgeShift(), x = base + d;
    inner.style.transform = x ? `translate3d(${x.toFixed(1)}px,0,0)` : "";
    if (tlHead) tlHead.style.transform = d ? `translateX(${d.toFixed(1)}px)` : "";
  }
  function tlMove() {
    if (!flow) { flow = { base: scroll.scrollLeft }; inner.style.willChange = "transform"; }
    edgeApply(flow.base - t * pps);
  }
  function tlSettle() {
    if (flow) { flow = null; inner.style.willChange = ""; }
    scroll.scrollLeft = t * pps;
    edgeApply(0);
  }
  // замер плавности поверх видео (переключатель в «Настройках»): кадров экрана/с, новых кадров видео/с, отставание
  // картинки от таймлайна, сколько раз время стояло, способ и размер источника — владелец присылает эти цифры
  const hud = settings.get("perfhud") ? h("div.hud") : null;
  if (hud) view.append(hud);
  let hs = null;
  function hudTick(now, c, rec, fast) {
    if (!hs || now - hs.t0 > 1000) {
      if (hs) hud.textContent = `экран ${hs.n} к/с · видео ${hs.vf} из ${rec ? fmtFps((rec.cf?.fps || 30) * rateAt(c, t - startOf(pi))) : "—"} к/с (${rec?.cf ? (rec.cf.old ? "старая копия " : "копия ") + fmtFps(rec.cf.fps) : "оригинал"}${lastBlend ? ", смешивание" : ""}) · время стояло ${hs.st} · отставание ${Math.round(hs.lag * 1000)} мс · ` +
        `рисование ${(hs.dr / Math.max(1, hs.n)).toFixed(1).replace(".", ",")} мс · смен скорости ${rateN - hs.r0} · ${fast ? "WebCodecs" : "плеер"}${rec?.stream?.err ? " (WebCodecs, " + rec.stream.err + ")" : ""} · ` +
        `${rec ? rec.w + "×" + rec.h : "нет видео"} · ${String(rateAt(c, t - startOf(pi)).toFixed(2)).replace(".", ",")}×`;
      hs = { t0: now, n: 0, vf: 0, st: 0, lag: 0, dr: 0, r0: rateN, lastT: t, lastF: null };
    }
    hs.n++;
    const f = fast ? rec.stream.cur?.timestamp : rec?.v.__f;
    if (f !== hs.lastF) { hs.vf++; hs.lastF = f; }
    if (t === hs.lastT) hs.st++; hs.lastT = t;
    if (rec && rec.ok) { const have = fast ? (rec.stream.cur ? rec.stream.cur.timestamp - rec.fast.off : null) : (rec.v.__mt != null ? rec.v.__mt : rec.v.currentTime); /* отметка показанного кадра точнее currentTime */ if (have != null) hs.lag = Math.max(hs.lag, srcAt(c, t - startOf(pi)) - have); }
  }
  function tick(now) {
    if (!playing || !alive) return;
    const c = P.clips[pi], rec = c && vids.get(c.media), dt = (now - lastTick) / 1000; lastTick = now;
    if (c && (c.fadeIn || c.fadeOut)) setVolume();
    if (!c) return pause();
    let local;
    // Главное — само видео со звуком: оно играет подряд и во время воспроизведения НИКОГДА не перематывается
    // (каждая перемотка рвёт звук на «слоги» и даёт скачки кадров). Таймлайн и субтитры плавно идут за видео:
    // между редкими обновлениями времени видео время досчитывается по часам, назад не идёт и не прыгает.
    // Не успевает устройство — таймлайн чуть притормозит, но кадры и звук идут подряд.
    const step = Math.min(dt, 0.1), prev = t - startOf(pi);
    const fast = rec && rec.ok && fastOn(rec) && rec.stream;
    const still = c.freeze != null || !!c.reverse;   // стоп-кадр / обратный ход: время идёт по часам, видео стоит на нужном кадре
    const clk = rec && rec.ok && !still ? (fast ? rec.a : rec.v) : null;   // по чему идёт время: звук быстрого пути или видео
    if (fast && !rec.stream.cur && !rec.stream.ready(srcAt(c, prev))) local = prev;   // декодер ещё не дал первый кадр — ждём
    else if (clk) {
      const v = clk, vt = v.currentTime;
      // на кривой скорость меняем не чаще 3 раз в секунду и только при расхождении больше 12 %; таймлайн всё равно
      // считается по точному месту в видео (outAt), так что субтитры не разъезжаются — чуть неточна лишь сама скорость
      if (now - (rec.rateT || 0) > 330) { rec.rateT = now; setRate(v, rateAt(c, prev), 0.12); }
      if (vt !== rec.vt) { rec.vt = vt; rec.vWall = now; rec.vLocal = outAt(c, vt); }
      const moving = !v.paused && !v.seeking && v.readyState >= 3;
      let est;
      if (!fast && v.__mt != null && moving) {
        // по отметке показанного кадра: сколько прошло с его показа × скорость видео, но не дальше ~1,5 кадра —
        // время не убегает вперёд картинки (раньше убегало до 0,4 с исходника и потом стояло, ожидая видео)
        const ahead = clamp((now - v.__mw) / 1000, 0, 0.05) * v.playbackRate;
        est = outAt(c, Math.min(v.__mt + ahead, c.out));
      } else est = rec.vLocal + (moving ? Math.min((now - rec.vWall) / 1000, 0.05) : 0);
      // плавные часы: каждый кадр экрана время идёт на столько, сколько прошло (с учётом скорости видео и кривой),
      // а по отметке показанного кадра лишь мягко подправляется (≤60 % шага) — не стоит и не уходит от картинки.
      // (раньше «догоняли» отметку: новый кадр приходил с отметкой ≈ прошлой оценке, и время стояло — замер iPad: 7–14 раз/с)
      const nominal = step * v.playbackRate / Math.max(0.05, rateAt(c, prev)), err = est - prev;
      if (!moving) local = prev + Math.max(0, err);                  // видео стоит (догрузка) — ждём его
      else if (err > 0.25) local = est;                              // сильно позади видео (после старта) — сразу к нему
      else local = prev + Math.max(0, nominal + clamp(err * 0.15, -0.6 * nominal, 0.6 * nominal));
      if (v.paused && !v.ended && !v.seeking && now - (rec.playT || 0) > 300) { rec.playT = now; v.play().catch(() => {}); }
    } else local = prev + step;   // нет копии — чёрный кадр, время идёт по часам
    if (still && rec && rec.ok) {   // обратный ход в превью — по кадрам (≈12 в секунду), в готовом видео — плавно
      if (!rec.v.paused) rec.v.pause();
      if (c.reverse && !rec.v.seeking && now - (rec.revT || 0) > 80) { rec.revT = now; rec.v.currentTime = Math.max(c.in, Math.min(c.out - 0.001, srcAt(c, local))); }
    }
    // страховка: если декодер не успевает за звуком (кадр отстаёт больше 0,3 с исходника дольше 1,2 с) — до конца
    // этого воспроизведения переходим на прежний путь (плеер браузера), чтобы картинка не отставала
    if (fast && rec.stream.cur) {
      const lag = srcAt(c, local) - (rec.stream.cur.timestamp - rec.fast.off);
      rec.lagMs = lag > 0.3 ? (rec.lagMs || 0) + dt * 1000 : Math.max(0, (rec.lagMs || 0) - dt * 500);
      if (rec.lagMs > 1200) {
        rec.fastOff = true; rec.lagMs = 0; stopFast(rec); rec.hold = null;
        rec.v.currentTime = Math.min(srcAt(c, local), c.out - 0.001); setRate(rec.v, rateAt(c, local)); rec.vt = undefined; rec.v.play().catch(() => {});
      }
    }
    if (local >= len(c) - 0.015 || (clk && (clk.ended || clk.currentTime >= c.out - 0.02))) {
      if (rec) { rec.v.pause(); stopFast(rec); }
      const endA = startOf(pi) + len(c);
      pi++;
      if (pi >= P.clips.length) { playing = false; t = total(); tlSettle(); syncBar(); draw(); return; }
      const n = P.clips[pi], nr = vids.get(n.media);
      parkHeavy(n.media);
      t = startOf(pi); setVolume(); setTimeout(fpsUpd);
      const eb = ovl(pi - 1) > 0 ? mixEl({ i: pi - 1, b: n }) : null;
      if (eb && eb.ok && eb.v.__on && nr) {
        // после наплыва второй клип уже играет — продолжаем его, без перемотки (тот же файл — меняем элементы местами)
        if (eb !== nr) { const tmp = nr.v; nr.v = eb.v; eb.v = tmp; }
        nr.v.__on = false; nr.vt = undefined; nr.rateT = 0; setVolume();
        t = Math.max(t, endA);
      } else if (nr && nr.ok && fastOn(nr)) startFast(nr, n, 0);
      else if (nr && nr.ok && (n.freeze != null || n.reverse)) { nr.v.pause(); nr.v.currentTime = Math.min(srcAt(n, 0), n.out - 0.001); }
      else if (nr && nr.ok) { nr.vt = undefined; nr.v.__mt = null; nr.rateT = 0; nr.v.currentTime = n.in; setRate(nr.v, rateAt(n, 0)); nr.v.play().catch(() => {}); }
    } else {
      t = startOf(pi) + Math.max(0, local);
      const mx = mixAt(t);
      if (mx && mx.i === pi) {   // наплыв: второй клип уже играет вместе с первым, звук плавно переходит
        const eb = mixEl(mx);
        if (eb && eb.ok) {
          if (!eb.v.__on) { eb.v.__on = true; eb.v.__mt = null; eb.v.currentTime = Math.min(srcAt(mx.b, mx.localB), mx.b.out - 0.001); setRate(eb.v, rateAt(mx.b, mx.localB)); eb.v.play().catch(() => {}); }
          eb.v.volume = clamp(P.volume * cvol(mx.b), 0, 1) * mx.w; if (rec) rec.v.volume = clamp(P.volume * cvol(c), 0, 1) * (1 - mx.w);
        }
      }
    }
    const pf = window.__perf, p0 = pf && performance.now(), p0d = performance.now();
    tlMove();
    tNow.textContent = fmtTime(t, true);
    if (full) fsUpd();
    const p1 = pf && performance.now();
    syncOv(); syncSnd();
    const p2 = pf && performance.now();
    draw();
    if (pf) { const p3 = performance.now(); pf.push([p1 - p0, p2 - p1, p3 - p2, p0 - now]); }   // замер: прокрутка, синхронизация, рисование
    if (hud) { hs && (hs.dr += performance.now() - p0d); hudTick(now, c, rec, fast); }
    if (stopAt != null && t >= stopAt) return pause();
    requestAnimationFrame(tick);
  }

  // ——— субтитры
  let lines = [];
  const subStyle = () => normStyle(P.subs?.style);
  function loadFont(name) { useFont(name).then(draw).catch(() => {}); }
  // что меняем: все субтитры, выбранные строки или одно слово
  let subAll = true, subSel = [], subWord = null, lastPick = null;
  let subRowSel = null;   // правится стиль ряда субтитра (его первое слово: { key, idx })
  const lineId = (l) => l.key + ":" + l.i0;
  const isSel = (l) => subSel.includes(lineId(l));
  const selLines = () => lines.filter(isSel);
  function relines() {
    lines = P.subs ? buildLines(P.clips, P.words, P.subs.style) : [];
    subSel = subSel.filter((id) => lines.some((l) => lineId(l) === id));
    if (subWord && !(selLines().length === 1 && subWord.idx >= selLines()[0].i0 && subWord.idx <= selLines()[0].i1 && subWord.key === selLines()[0].key)) subWord = null; subRowSel = null;
    if (P.subs) for (const f of new Set([subStyle().font, ...lines.flatMap((l) => [l.style?.font, ...l.words.flatMap((w) => [w.style?.font, w.rs?.font])])])) if (f) loadFont(f);
    subRow.style.width = total() * pps + "px";
    subRow.hidden = !lines.length;
    subRow.classList.toggle("off", !P.subs?.on);
    const one = !subAll && subSel.length === 1 ? subSel[0] : null, nLayers = Math.max(1, ...lines.map((l) => (l.layer | 0) + 1));
    const chip = (l, i) => h("button.sub" + (isSel(l) ? ".sel" : "") + (lineId(l) === one ? ".one" : "") + (l.style || l.words.some((w) => w.style) ? ".own" : ""), { "data-i": i,
      style: { left: l.start * pps + "px", width: Math.max(4, (l.end - l.start) * pps - 2) + "px" } }, l.words.map((w) => w.text).join(" "), ...animBars(l),
      ...(l.keys || []).map((k) => h("i.kf", { style: { left: k.t * pps + "px" } })),
      h("i.g.l", { "data-side": "l" }), h("i.g.r", { "data-side": "r" }));
    requestAnimationFrame(autoTl);
    subRow.replaceChildren(...Array.from({ length: nLayers }, (_, n) => h("div.srow", {}, lines.map((l, i) => ((l.layer | 0) === n ? chip(l, i) : null)))));
    if (!sdrag) reveal(subRow.querySelector(".sub.one"));
  }
  // полоски на плашке: сколько длится появление и исчезание
  // высота таймлайна сама подстраивается под число дорожек (пока владелец не задал свою за «ручку»)
  function autoTl() {
    const tlEl = ed.querySelector(".tl"), narrow = innerWidth < 820;
    const rows0 = () => ruler.offsetHeight + track.offsetHeight + [subRow, cloudRow, maskRow, fxRow, ovRow, txtRow, sndRow, scRow, scaRow].reduce((a, r) => a + (r && !r.hidden ? r.offsetHeight + 3 : 0), 0);
    if (ed.classList.contains("studio")) {   // «студия»: дорожка по числу рядов (+ запас), остальное — панели; своя высота за «ручку» — главнее
      tlEl.style.height = "";
      // с панелью — дорожка опущена до упора (настройкам больше места); без панели — с середины до низа, над строкой инструментов
      const want = settings.get(tlKey()) || (panel ? clamp(rows0() + 12, 112, Math.round(innerHeight * 0.3)) : Math.min(Math.round(innerHeight * 0.75), Math.max(rows0() + 40, Math.round(innerHeight * 0.5))));
      if (Math.abs((parseFloat(ed.style.getPropertyValue(tlVar())) || 0) - want) > 6) ed.style.setProperty(tlVar(), want + "px");
      return;
    }
    // на телефоне с открытой панелью превью важнее: таймлайн низкий и прокручивается
    const cap = narrow && panel ? 104 : Math.round(innerHeight * (narrow ? 0.3 : 0.45));
    const rows = ruler.offsetHeight + track.offsetHeight + (subRow.hidden ? 0 : subRow.offsetHeight + 3) + (cloudRow.hidden ? 0 : cloudRow.offsetHeight + 3) + (maskRow.hidden ? 0 : maskRow.offsetHeight + 3) + (fxRow.hidden ? 0 : fxRow.offsetHeight + 3) + (ovRow.hidden ? 0 : ovRow.offsetHeight + 3) + (sndRow.hidden ? 0 : sndRow.offsetHeight + 3) + (txtRow.hidden ? 0 : txtRow.offsetHeight + 3) + (scRow.hidden ? 0 : scRow.offsetHeight + 3) + (scaRow.hidden ? 0 : scaRow.offsetHeight + 3);
    const want = Math.min(cap, settings.get("tlh") || Math.max(112, rows + 30));
    if (Math.abs(tlEl.offsetHeight - want) > 2) tlEl.style.height = want + "px";
  }
  // выбранный субтитр или облако должны быть видны: прокрутить дорожки по вертикали
  function reveal(el) {
    if (!el) return;
    requestAnimationFrame(() => { if (!el.isConnected) return; const r = el.getBoundingClientRect(), b = scroll.getBoundingClientRect(); if (r.bottom > b.bottom - 2) scroll.scrollTop += r.bottom - b.bottom + 6; else if (r.top < b.top + 2) scroll.scrollTop -= b.top - r.top + 6; });
  }
  function animBars(l) {
    const st = normStyle({ ...(P.subs.style || {}), ...(l.style || {}) }), len = l.end - l.start, out = [];
    if (st.in !== "none") out.push(h("i.ain", { style: { width: Math.min(len, st.inDur) * pps + "px" } }));
    if (st.out !== "none") out.push(h("i.aout", { style: { width: Math.min(len, st.outDur) * pps + "px" } }));
    return out;
  }
  // ——— наложения: фото, стикеры и видео поверх основного; своя дорожка (этажи по слоям)
  let ovSel = null, odrag = null, ovTab = 0, poolN = 0;
  let scSel = null;   // выбранный элемент графики сцены (id)
  const ovVids = new Map(), ovImgs = new Map(), pool = [];
  const newCv = (w, h) => { const c = document.createElement("canvas"); c.width = w; c.height = h; return c; };
  const makeCv = (w, h) => { const c = pool[poolN] ||= document.createElement("canvas"); poolN++; c.width = w; c.height = h; return c; };
  const ovSize = (o) => { if (o.kind === "shape") return shapeSize(o); if (o.kind === "video") { const r = ovVids.get(o.id); return r && r.ok ? { w: r.w, h: r.h } : P.media[o.media] || null; } return P.images[o.image] || null; };
  function ovSource(o) {
    if (o.kind === "video") { const r = ovVids.get(o.id); return r && r.ok ? { img: r.v, w: r.w, h: r.h } : null; }
    const r = ovImgs.get(o.image); return r && r.img ? r : null;
  }
  // сцена: время пересчитывается, когда меняется монтаж (клипы, метки, слова) или сама сцена; шрифты — при каждом пересчёте
  let scKey = "", scRes = null, scCheck = null, scCheckSaid = false, scVids = [];
  // замечания проверки сцены по элементу (с детьми): «упрощено» / «не поддержано» — ⚠ на полоске и список в панели
  function sceneIssues(id) {
    if (!P.scene?.elements?.length) return [];
    if (!scCheck) {
      scCheck = checkScene(P, { fonts: Object.keys(SUB_FONTS) });
      const n = scCheck.n;   // числа — сейчас: к моменту сообщения проверка может уже пересчитываться
      if (!scCheckSaid && (n.simplified || n.unsupported)) { scCheckSaid = true; setTimeout(() => toast(`Графика: упрощено — ${n.simplified}, не поддержано — ${n.unsupported}. Подробнее — у элементов со значком ⚠`), 600); }
    }
    if (id == null) return scCheck.items;
    const ids = new Set([id]);
    for (let n = 0; n !== ids.size;) { n = ids.size; for (const e of P.scene.elements) if (e.parent && ids.has(e.parent)) ids.add(e.id); }
    const anims = new Set((P.scene.anims || []).filter((a) => ids.has(a.target)).map((a) => a.id));
    return scCheck.items.filter((x) => ids.has(x.id) || anims.has(x.id));
  }
  function sceneEnv() {
    const key = JSON.stringify([P.scene, P.clips.map((c) => [c.id, c.media, c.in, c.out, c.speed, c.curve, c.reverse, c.freeze, c.tr]), P.markers, Object.values(P.words || {}).map((l) => l.length)]);
    if (key !== scKey) {
      scKey = key; scRes = resolveScene(P); scCheck = null;
      scVids = sceneVideos(P, scRes, total()); for (const o of scVids) loadOv(o);   // видео в графике: свой <video>, как у видео-наложения
      for (const el of P.scene.elements) if (el.kind === "text" || el.kind === "title") { const f = el.style?.font || (el.kind === "title" ? TEXT_DEFAULT.font : SCENE_STYLE.text.font); if (!fontReady(f)) loadFont(f); }
    }
    return { res: scRes, img: (k, el) => { if (el && el.kind === "video") { const tw = twinOv(scVids.find((o) => o.id === "sc:" + el.id)); if (tw) return tw; const r = ovVids.get("sc:" + el.id); return r && r.ok ? r.v : null; } return k ? ovImgs.get(k)?.img || (loadMaskImg(k), null) : null; }, mk: newCv, cut: () => {} };   // вырезанный человек — не здесь, а в видео (personEx)
  }
  function loadMaskImg(k) { if (k && !ovImgs.has(k)) loadOv({ kind: "image", image: k }); }
  async function loadOv(o) {
    if (o.kind === "shape") return;   // фигура рисуется сама
    if (o.kind === "video") {
      if (ovVids.has(o.id)) return;
      const r = { v: null, ok: false, w: 0, h: 0 }; ovVids.set(o.id, r);
      const url = await mediaUrl(o.media);
      if (!url) { ovVids.delete(o.id); return; }
      const v = h("video.src", { playsInline: true, preload: "auto", muted: true, crossOrigin: "anonymous" });
      v.muted = true; v.setAttribute("playsinline", ""); v.setAttribute("muted", "");
      r.v = v;
      v.addEventListener("loadeddata", () => { r.ok = true; r.w = v.videoWidth; r.h = v.videoHeight; syncOv(); draw(); });
      v.addEventListener("seeked", draw);
      v.src = url; view.prepend(v); sizeVids();
    } else {
      if (ovImgs.has(o.image)) return;
      ovImgs.set(o.image, { loading: true });
      try {
        const url = (await imageUrl(o.image)) || (await ensureImage(o.image, P.images[o.image]));
        if (!url) throw 0;
        const img = new Image(); img.src = url; await img.decode();
        ovImgs.set(o.image, { img, w: img.naturalWidth, h: img.naturalHeight }); draw(); layoutOvs();
      } catch { ovImgs.delete(o.image); }
    }
  }
  // звук видео-наложения: громкость и плавные края (как у сборщика, render.py build_audio → mix_sounds)
  const ovGain = (o) => { const v = o.volume ?? 0; if (v <= 0) return 0; const a = t - o.start, b = o.end - t, fi = o.fadeIn || 0, fo = o.fadeOut || 0;
    return v * (fi > 0 ? Math.min(1, a / fi) : 1) * (fo > 0 ? Math.min(1, b / fo) : 1); };
  // видео-наложения идут вместе с основным: на паузе стоят на нужном кадре, при воспроизведении — играют
  // видео поверх, которое сейчас показывает тот же файл и тот же момент, что основной клип (копия → «В наложение»),
  // берёт кадр у основного видео: второй декодер того же кадра не нужен (на телефоне два видео сразу — вдвое тяжелее)
  function twinOv(o) {
    if (!o || o.kind !== "video" || (o.volume ?? 0) > 0 || t < o.start || t >= o.end) return null;
    const loc = locate(t); if (!loc || loc.clip.media !== o.media || loc.clip.reverse || loc.clip.freeze != null) return null;
    const rec = vids.get(o.media); if (!rec || !rec.ok) return null;
    const want = (o.from || 0) + (t - o.start), have = srcAt(loc.clip, loc.local);
    return Math.abs(want - have) < 0.02 && Math.abs(rateAt(loc.clip, loc.local) - 1) < 0.01 ? rec.v : null;
  }
  function syncOv() {
    for (const o of [...P.overlays, ...scVids]) {   // и видео графики сцены (те же правила)
      if (o.kind !== "video") continue;
      const r = ovVids.get(o.id); if (!r || !r.ok) continue;
      if (twinOv(o)) { if (!r.v.paused) r.v.pause(); continue; }   // кадр берётся у основного видео
      const on = t >= o.start && t < o.end, want = (o.from || 0) + (t - o.start);
      if (!on) { if (!r.v.paused) r.v.pause(); continue; }
      // muted меняется только вместе с громкостью (на iPad включать звук можно лишь после касания), края — через volume
      const mute = !((o.volume ?? 0) > 0) || hiddenT("ov");
      if (r.v.muted !== mute) r.v.muted = mute;
      if (!mute) r.v.volume = clamp(ovGain(o), 0, 1);
      if (playing) { if (r.v.paused) { r.v.currentTime = want; r.v.play().catch(() => {}); } else if (Math.abs(r.v.currentTime - want) > 0.25) r.v.currentTime = want; }
      else { if (!r.v.paused) r.v.pause(); if (Math.abs(r.v.currentTime - want) > 0.02) r.v.currentTime = want; }
    }
  }
  const freeLayer = (s, e, skip) => { for (let n = 0; ; n++) if (!P.overlays.some((o) => o !== skip && (o.layer | 0) === n && o.start < e && o.end > s)) return n; };
  // наложения стали графикой сцены: размер картинки/кадра для перевода; R — ширина кадра / высота
  const ovSizeOf = (o) => (o.kind === "video" ? P.media[o.media] : P.images[o.image]) || null;
  const migrateOvs = () => migrateOverlays(P, uid, ovSizeOf, out().w / out().h) + migrateTexts(P, uid) + migrateTrackMasks(P, uid);   // наложения, титры, маски → сцена
  // новое наложение (картинка, видео, линия) — сразу графикой сцены: тот же вид и анимации, что были у наложения
  function ovToScene(o, msg) {
    const sz = o.kind === "shape" ? { w: 1000, h: 1000 } : ovSizeOf(o);
    if (!sz || !sz.w || !sz.h) return toast("Нет размера картинки — попробуйте ещё раз");
    sceneInsert(ovComp(o, sz.w, sz.h, out().w / out().h), msg, true);
  }
  function placeOverlay(o) {
    if (o.kind === "image" || o.kind === "video") return ovToScene({ ...o, start: 0, end: Math.min(o.end - o.start, Math.max(0.5, total())) }, (o.kind === "video" ? "Видео" : "Картинка") + " — в месте линии. Анимация — в строке внизу; маска, смешивание, прозрачность — в «Свойствах»");
    const tot = total(), len = Math.min(o.end - o.start, Math.max(0.5, tot));
    o.start = Math.max(0, Math.min(t, tot - len)); o.end = Math.min(tot, o.start + len);
    o.layer = freeLayer(o.start, o.end);
    clearObjSel("overlay"); ovTab = 0; objView = "o-view"; P.overlays.push(o); ovSel = o.id; loadOv(o);
    if (panel !== "overlay") { panel = "overlay"; requestAnimationFrame(fit); }
    layoutOvs(); syncOv(); draw(); renderPanel(); syncBar(); save();
  }
  function addOverlayImage(rec) {
    pause();
    P.images[rec.key] = { name: rec.name, w: rec.w, h: rec.h, path: rec.path };
    const o = out(), fit0 = Math.min(0.6, 0.6 * (o.h / o.w) * (rec.w / rec.h));
    placeOverlay({ id: uid(), kind: "image", image: rec.key, start: 0, end: 3, ...OV_DEFAULT, scale: Math.round(fit0 * 100) / 100 });
  }
  function addOverlayVideo(rec) {
    pause();
    P.media[rec.key] = { name: rec.name, dur: rec.dur, w: rec.w, h: rec.h };
    placeOverlay({ id: uid(), kind: "video", media: rec.key, from: 0, start: 0, end: rec.dur, ...OV_DEFAULT, scale: 0.5, radius: 0.15, volume: 1 });
  }
  function removeOverlay() { begin(); P.overlays = P.overlays.filter((o) => o.id !== ovSel); const r = ovVids.get(ovSel); if (r && r.v) { r.v.src = ""; r.v.remove(); } ovVids.delete(ovSel); ovSel = null; layoutOvs(); draw(); renderPanel(); syncBar(); save(); }
  const ovName = (o) => (o.kind === "shape" ? (SHAPES.find(([k]) => k === (o.shape || SHAPE_DEFAULT.shape)) || [, "Фигура"])[1] : o.kind === "video" ? P.media[o.media]?.name : P.images[o.image]?.name) || "Наложение";
  // векторная фигура (линия, стрелка, пунктир, кривая) — наложение со своим цветом и прорисовкой
  function addShape(shape) {
    if (true) {   // линия — графикой сцены
      const o = { kind: "shape", ...SHAPE_DEFAULT, shape, start: 0, end: 3, x: 0.5, y: 0.45, rot: shape.startsWith("curve") ? 0 : -20 };
      ovToScene(o, "Линия — в месте линии. Изгиб, свечение, наконечник — в «Свойствах»");
      if (!playing && o.draw > 0) { const s0 = t; stopAt = Math.min(total(), s0 + o.draw + 0.4); play(); }   // сразу показать прорисовку
      return;
    }
    begin(); pause();
    const tot = total(), start = Math.max(0, Math.min(t, tot - 0.3)), o = { id: uid(), kind: "shape", ...SHAPE_DEFAULT, shape, start, end: Math.min(tot, start + 3), x: 0.5, y: 0.45, rot: shape.startsWith("curve") ? 0 : -20, layer: 0 };
    o.layer = Math.max(0, ...P.overlays.filter((x) => x.start < o.end && x.end > o.start).map((x) => (x.layer | 0) + 1));
    clearObjSel("overlay"); ovTab = 0; objView = "o-view"; P.overlays.push(o); ovSel = o.id;
    if (panel !== "overlay") { panel = "overlay"; requestAnimationFrame(fit); }
    layoutOvs(); draw(); renderPanel(); syncBar(); save();
    if (!playing && o.draw > 0) { stopAt = Math.min(o.end, start + o.draw + 0.4); play(); }   // сразу показать прорисовку
  }
  // порядок слоёв выбранного наложения или титра (как «На передний / задний план»): «Выше» с верхнего слоя наложений —
  // «Поверх текста» (o.top: наложение рисуется выше субтитров и титров), «Ниже» — обратно
  function layerStep(dir) {
    const kind = objKind();
    if (kind === "overlay") {
      const o = P.overlays.find((x) => x.id === ovSel); if (!o) return;
      const others = P.overlays.filter((x) => x !== o && x.start < o.end && x.end > o.start), top = Math.max(-1, ...others.map((x) => x.layer | 0));
      begin();
      if (dir > 0) { if (o.top) return toast("Уже поверх всего"); if ((o.layer | 0) > top) { o.top = true; toast("Наложение поверх текста и субтитров"); } else { o.layer = (o.layer | 0) + 1; toast(`Слой ${(o.layer | 0) + 1}`); } }
      else { if (o.top) { delete o.top; toast("Наложение под текстом"); } else if (!(o.layer | 0)) return toast("Уже в самом низу"); else { o.layer = (o.layer | 0) - 1; toast(`Слой ${(o.layer | 0) + 1}`); } }
      layoutOvs(); draw(); renderPanel(); save(); return;
    }
    if (kind === "text") {
      const x = P.texts.find((y) => y.id === txtSel); if (!x) return;
      if (dir < 0 && !(x.layer | 0)) return toast("Уже в самом низу");
      begin(); x.layer = Math.max(0, (x.layer | 0) + dir); toast(`Слой текста ${(x.layer | 0) + 1}`);
      layoutTexts(); draw(); renderPanel(); save(); return;
    }
    toast("Выберите наложение или текст на дорожке");
  }
  function layoutOvs() {
    ovRow.style.width = total() * pps + "px"; ovRow.hidden = !P.overlays.length;
    const n = Math.max(0, ...P.overlays.map((o) => (o.layer | 0) + 1));
    ovRow.replaceChildren(...Array.from({ length: n }, (_, k) => h("div.orow", {}, P.overlays.filter((o) => (o.layer | 0) === n - 1 - k).map((o) => {
      const r = o.kind === "image" ? ovImgs.get(o.image) : null;
      return h("div.ov" + (o.id === ovSel ? ".sel" : "") + (o.kind === "video" ? ".vid" : "") + (o.top ? ".top" : "") + (o.baked ? ".baked" : ""), { "data-id": o.id, style: { left: o.start * pps + "px", width: Math.max(8, (o.end - o.start) * pps - 2) + "px", ...(r && r.img ? { backgroundImage: `url(${r.img.src})` } : {}) } },
        o.kind === "video" ? h("canvas.ovt") : null,
        h("span", {}, icon(o.kind === "video" ? "film" : o.kind === "shape" ? "arrow" : "photo", 12), ovName(o)), h("i.g.l", { "data-side": "l" }), h("i.g.r", { "data-side": "r" }),
        ...(o.keys || []).map((k) => h("i.kf", { style: { left: k.t * pps + "px" } })));
    }))));
    paintOvs(); autoTl(); reveal(ovRow.querySelector(".ov.sel"));
  }
  // кадры видео-наложения на его полоске (как у клипов): та же лента миниатюр, время — от «from»
  function paintOvs(key) {
    for (const el of ovRow.querySelectorAll(".ov.vid")) {
      const o = P.overlays.find((x) => x.id === el.dataset.id); if (!o || (key && o.media !== key)) continue;
      const list = thumbs.get(o.media); if (!list) { makeThumbs(o.media); continue; }
      const cv = el.querySelector("canvas.ovt"); if (!cv || !list.length) continue;
      const w = Math.min(8000, Math.max(1, Math.round((o.end - o.start) * pps))), hh = 40; cv.width = w; cv.height = hh;
      const g = cv.getContext("2d"), tw = Math.round(hh * list[0].c.width / list[0].c.height);
      for (let x = 0; x < w; x += tw) {
        const time = (o.from || 0) + (x + tw / 2) / pps;
        let best = list[0]; for (const th of list) if (Math.abs(th.t - time) < Math.abs(best.t - time)) best = th;
        g.drawImage(best.c, x, 0, tw, hh);
      }
    }
  }
  function selectOverlay(id) {
    clearObjSel("overlay"); ovSel = id; pause(); objView = "o-view"; ovTab = 0;
    const o = P.overlays.find((x) => x.id === id);
    if (o && (t < o.start || t >= o.end)) seek(o.start + Math.min(0.3, (o.end - o.start) / 2));
    if (panel !== "overlay") { panel = "overlay"; requestAnimationFrame(fit); }
    layoutOvs(); renderPanel(); syncBar();
  }
  ovRow.addEventListener("click", (e) => { const el = e.target.closest(".ov"); if (!el || ovRow.dataset.drag) return; e.stopPropagation(); selectOverlay(el.dataset.id); });
  ovRow.addEventListener("pointerdown", (e) => {
    const el = e.target.closest(e.pointerType === "mouse" ? ".ov" : ".ov.sel"); if (!el || e.button > 0) return;   // мышью — любой, пальцем — выбранный
    if (lockedT("ov") && e.target.dataset.side) return toast("Дорожка наложений закреплена (🔒 в «Дорожках»)");
    const o = P.overlays.find((x) => x.id === el.dataset.id);
    e.preventDefault(); pause();
    odrag = { o, el, side: e.target.dataset.side || "m", x: e.clientX, y: e.clientY, L0: o.layer | 0, L: o.layer | 0, s0: o.start, e0: o.end, f0: o.from || 0, id: e.pointerId, moved: false };
    if (odrag.side !== "m" || el.classList.contains("sel")) ovRow.setPointerCapture(e.pointerId);   // щелчок по невыбранному — выбор (захват — когда потянули)
  });
  ovRow.addEventListener("pointermove", (e) => {
    if (!odrag || e.pointerId !== odrag.id) return;
    const o = odrag.o, d = snapD(o, odrag.side, odrag.s0, odrag.e0, (e.clientX - odrag.x) / pps, e), tot = total(), len = odrag.e0 - odrag.s0;
    if (!odrag.moved && lockedT("ov")) return;
    if (!odrag.moved) { if (Math.abs(e.clientX - odrag.x) < 4 && Math.abs(e.clientY - odrag.y) < 8) return; odrag.moved = true; begin(); try { ovRow.setPointerCapture(e.pointerId); } catch {} }
    if (odrag.side === "m") {   // вверх-вниз — на другой слой (ряд выше — слой выше, как в CapCut)
      const maxL = Math.max(0, ...P.overlays.map((x) => x.layer | 0)), rowH = 32;
      odrag.L = clamp(odrag.L0 - Math.round((e.clientY - odrag.y) / rowH), 0, maxL + 1);
      odrag.el.style.transform = odrag.L !== odrag.L0 ? `translateY(${(odrag.L0 - odrag.L) * rowH}px)` : "";
      odrag.el.classList.toggle("lmove", odrag.L !== odrag.L0);
    }
    const vid = o.kind === "video", dur = vid ? (P.media[o.media]?.dur || 1e9) : 1e9;
    if (odrag.side === "l") {   // левый край: у видео сдвигается и точка начала в исходнике
      const lo = vid ? Math.max(0, odrag.s0 - odrag.f0) : 0;
      o.start = clamp(odrag.s0 + d, lo, o.end - 0.2); if (vid) o.from = odrag.f0 + (o.start - odrag.s0);
    } else if (odrag.side === "r") o.end = clamp(odrag.e0 + d, o.start + 0.2, Math.min(tot, o.start + dur - (o.from || 0)));
    else { o.start = clamp(odrag.s0 + d, 0, Math.max(0, tot - len)); o.end = o.start + len; }
    odrag.el.style.left = o.start * pps + "px"; odrag.el.style.width = Math.max(8, (o.end - o.start) * pps - 2) + "px";
    syncOv(); draw();
  });
  const odragEnd = (e) => { if (!odrag || e.pointerId !== odrag.id) return; snapOff(); const m = odrag.moved;
    if (m && odrag.L !== odrag.L0) {   // новый слой; пустые ряды убираются
      odrag.o.layer = odrag.L;
      const used = [...new Set(P.overlays.map((x) => x.layer | 0))].sort((a, b) => a - b);
      for (const x of P.overlays) x.layer = used.indexOf(x.layer | 0);
      toast(`Слой ${(odrag.o.layer | 0) + 1} из ${used.length}`);
    }
    odrag = null; if (m) { ovRow.dataset.drag = "1"; setTimeout(() => delete ovRow.dataset.drag, 60); layoutOvs(); syncOv(); draw(); save(); } };
  ovRow.addEventListener("pointerup", odragEnd); ovRow.addEventListener("pointercancel", odragEnd);

  // ——— прилипание (магнит): край или начало объекта липнет к линии, склейкам, краям других объектов и меткам (8 px);
  // Alt при перетаскивании мышью — без прилипания; выключается кнопкой-магнитом у ▶ (settings.magnet)
  let magnet = settings.get("magnet") !== false;
  const snapLine = h("div.snapline", { hidden: true });
  function snapPoints(self) {
    const pts = [0, total(), t, ...(P.markers || []).map((m) => m.t)];
    P.clips.forEach((c, i) => pts.push(startOf(i), startOf(i) + len(c)));
    for (const l of [P.overlays, P.texts, P.sounds, P.effects, P.clouds, P.masks]) for (const o of l || []) if (o !== self) pts.push(o.start, o.end);
    for (const x of P.sounds || []) if (x !== self) pts.push(...sndBeats(x));   // удары музыки («Ритм»)
    return pts;
  }
  function snapD(self, side, s0, e0, d, ev) {
    snapLine.hidden = true;
    if (!magnet || (ev && ev.altKey)) return d;
    const thr = 8 / pps, pts = snapPoints(self);
    let best = null;
    const tryEdge = (v) => { for (const p of pts) { const dd = p - v; if (Math.abs(dd) < thr && (!best || Math.abs(dd) < Math.abs(best.dd))) best = { dd, p }; } };
    if (side !== "r") tryEdge(s0 + d);
    if (side !== "l") tryEdge(e0 + d);
    if (!best) return d;
    if (!snapLine.isConnected) ruler.append(snapLine);
    snapLine.style.left = best.p * pps + "px"; snapLine.hidden = false;
    return d + best.dd;
  }
  const snapOff = () => { snapLine.hidden = true; };
  // объекты после места правки едут вслед за клипами (ripple, как в Resolve): удалили или укоротили клип на ln —
  // всё, что начиналось после его конца, сдвигается на ln; что было внутри удалённого куска — прижимается к месту склейки
  function ripple(at, delta) {
    if (Math.abs(delta) < 0.001) return;
    const cut = at + Math.min(0, delta), tot = total();
    for (const l of [P.texts, P.overlays, P.sounds, P.effects, P.clouds, P.masks]) for (const o of l || []) {
      if (o.clip) continue;   // маска клипа едет с клипом сама (syncMaskClips)
      if (o.start >= at - 0.001) { o.start += delta; o.end += delta; }
      else if (delta < 0 && o.start >= cut) { const ln = o.end - o.start; o.start = cut; o.end = cut + ln; }
      o.start = Math.max(0, o.start); o.end = Math.min(Math.max(o.start + 0.1, o.end), Math.max(tot, o.start + 0.1));
    }
    for (const m of P.markers || []) if (m.t >= at - 0.001) m.t = Math.max(0, m.t + delta);
    for (const k of P.cam || []) if (k.t >= at - 0.001) k.t = Math.max(0, k.t + delta);
    rippleScene(P.scene, at, delta);   // графика со временем «от начала ролика» — тоже (от слов и клипов едет сама)
    layoutOvs(); layoutTexts(); layoutSnds(); layoutFx(); layoutClouds(); layoutMasks(); layoutMarkers(); layoutScene();
  }
  // окно «Дорожки» (заголовки дорожек CapCut Pro / Resolve): 👁 скрыть (и в готовом видео), 🔇 без звука, 🔒 закрепить
  function openTracks() {
    pause();
    const NM = { hide: ["👁", "Скрыть"], mute: ["🔇", "Без звука"], lock: ["🔒", "Закрепить"] };
    const body = h("div.trk-list");
    const render = () => body.replaceChildren(...TRK.map(([k, n, ops]) => h("div.trk-row", {}, h("span.trk-n", {}, n), h("span.trk-ops", {}, ops.map((op) => {
      const on = !!trk(k)[op];
      return h("button.chip" + (on ? ".on" : ""), { "data-trk": k + ":" + op, title: NM[op][1], onclick: () => { begin(); P.tracks ||= {}; const r = (P.tracks[k] ||= {}); if (r[op]) delete r[op]; else r[op] = true; if (!Object.keys(r).length) delete P.tracks[k]; render(); layout(); setVolume(); syncSnd(); draw(); save(); } }, NM[op][0] + " " + NM[op][1]);
    })))), h("p.hint", {}, "Скрытое и без звука не попадает и в готовое видео. Закреплённое нельзя сдвинуть или обрезать на дорожке."));
    render(); sheet("Дорожки", body);
  }
  // ——— метки на линейке (как маркеры в Resolve): ⚑ или M — метка в месте линии, ещё раз — убрать; нажать на метку — перейти
  function toggleMarker() {
    P.markers ||= [];
    begin();
    const have = P.markers.find((m) => Math.abs(m.t - t) < 0.05);
    if (have) { P.markers = P.markers.filter((m) => m !== have); toast("Метка убрана"); }
    else { P.markers.push({ id: uid(), t: Math.round(t * 1000) / 1000 }); P.markers.sort((a, b) => a.t - b.t); toast("Метка поставлена. Края объектов к ней прилипают"); }
    layoutMarkers(); save();
  }
  function layoutMarkers() {
    for (const el of ruler.querySelectorAll(".mkr")) el.remove();
    for (const m of P.markers || []) ruler.append(h("button.mkr", { style: { left: m.t * pps + "px" }, title: "Метка " + fmtTime(m.t, true), onclick: (e) => { e.stopPropagation(); pause(); seek(m.t); } }));
  }
  // ——— музыка и звуки: своя дорожка внизу; в превью играют вместе с видео, в готовом видео — смешиваются сборщиком
  let sndSel = null, sdragS = null;
  const sndEls = new Map();
  // форма волны звука на дорожке (как в CapCut Pro): один раз на файл, картинкой во всю длину звука
  const waves = new Map();
  // источник звука: файл звука (audio) или видео (media — «Звук отдельно»: звук клипа своим отрезком); rate — скорость клипа
  const sndKey = (x) => x.audio || "m:" + x.media;
  const sndDur = (x) => (x.media ? P.media[x.media]?.dur : P.audios[x.audio]?.dur) || 0;
  const sndRate = (x) => x.rate || 1;
  const sndUrl = async (x) => (x.media ? mediaUrl(x.media) : (await audioUrl(x.audio)) || (await ensureAudio(x.audio, P.audios[x.audio])));
  async function waveOf(key) {
    if (waves.has(key)) return; waves.set(key, 1);
    try {
      const url = key.startsWith("m:") ? await mediaUrl(key.slice(2)) : (await audioUrl(key)) || (await ensureAudio(key, P.audios[key])); if (!url) throw 0;
      const buf = await (await fetch(url)).arrayBuffer(), AC = window.AudioContext || window.webkitAudioContext, ac = new AC();
      const ab = await new Promise((res, rej) => { const p = ac.decodeAudioData(buf, res, rej); if (p && p.then) p.then(res, rej); }); ac.close?.();
      const d = ab.getChannelData(0), N = 1200, step = Math.max(1, Math.floor(d.length / N)), cv = document.createElement("canvas"); cv.width = N; cv.height = 48;
      const g = cv.getContext("2d"); g.fillStyle = "rgba(255,255,255,.55)";
      for (let i = 0; i < N; i++) { let m = 0; for (let j = i * step, e = Math.min(d.length, j + step); j < e; j += 8) m = Math.max(m, Math.abs(d[j])); const hh = Math.max(1, m * 44); g.fillRect(i, 24 - hh / 2, 1, hh); }
      waves.set(key, cv.toDataURL()); layoutSnds();
    } catch { waves.set(key, 1); }
  }
  async function loadSnd(x) {
    if (sndEls.has(x.id)) return;
    const r = { el: null, ok: false }; sndEls.set(x.id, r);
    try {
      const url = await sndUrl(x);
      if (!url) throw 0;
      const a = new Audio(); a.preload = "auto"; a.src = url; r.el = a;
      if (x.pitch === "natural") a.preservesPitch = a.webkitPreservesPitch = false;   // «как плёнка»: быстрее — выше
      a.addEventListener("loadedmetadata", () => { r.ok = true; syncSnd(); });
    } catch { sndEls.delete(x.id); }
  }
  // громкость звука в момент t: своя громкость, плавные начало и конец, приглушение под голос (если есть субтитры)
  const sndVol = (x) => (x.keys && x.keys.length ? keyedAt(x.keys, t - x.start, SND_KEYS, { volume: x.volume ?? 1 }).volume : x.volume ?? 1);
  const clNow = (c) => ({ ...CLOUD_DEFAULT, ...c, ...(c.keys && c.keys.length ? keyedAt(c.keys, t - c.start, CLOUD_KEYS, { ...CLOUD_DEFAULT, ...c }) : {}) });
  // что правится: с ключами — ключ в этом месте (новый — с тем, что видно сейчас), без ключей — сам объект
  const fxBase = (f) => ({ amount: f.amount ?? 1, x: f.x ?? 0.5, y: f.y ?? 0.55 });
  const fxNow = (f) => ({ ...fxBase(f), ...(f.keys?.length ? keyedAt(f.keys, clamp(t - f.start, 0, f.end - f.start), FX_KEYS, fxBase(f)) : {}) });
  function fxSet(f, k, v) { const had = f.keys?.length && objKeyAt(f, t - f.start); objEdit(f, FX_KEYS, fxNow(f))[k] = v; if (f.keys?.length && !had) layoutFx(); }
  const objEdit = (o, props, base) => (o.keys && o.keys.length ? addObjKey(o, clamp(t - o.start, 0, o.end - o.start), props, base) : o);
  // окна речи во времени ролика (из слов и клипов) — для приглушения музыки; пересчёт, когда меняется монтаж
  let spKey = "", spVal = [];
  function speechNow() {
    const key = JSON.stringify([P.clips.map((c) => [c.media, c.in, c.out, c.speed, c.curve, c.reverse, c.tr]), Object.values(P.words || {}).map((l) => l.length)]);
    if (key !== spKey) { spKey = key; spVal = speechSpans(buildLines(P.clips, P.words || {}, {}).flatMap((l) => l.words)); }
    return spVal;
  }
  function sndGain(x) {
    let g = x.mute || trk("sn").mute ? 0 : sndVol(x) * (x.asVoice ? P.volume : 1);   // «как голос» — с общей громкостью голоса и видео
    const fi = x.fadeIn || 0, fo = x.fadeOut || 0;
    if (fi > 0) g *= clamp((t - x.start) / fi, 0, 1);
    if (fo > 0) g *= clamp((x.end - t) / fo, 0, 1);
    if (x.duck) g *= duckGain(speechNow(), t, x.duckDb ?? DUCK.db);   // по словам, как у сборщика

    return clamp(g, 0, 1);
  }
  function syncSnd() {
    for (const x of P.sounds) {
      const r = sndEls.get(x.id); if (!r || !r.ok) continue;
      const a = r.el, on = t >= x.start && t < x.end, want = (x.from || 0) + (t - x.start) * sndRate(x);
      if (a.playbackRate !== sndRate(x)) a.playbackRate = sndRate(x);
      if (!on || !playing) { if (!a.paused) a.pause(); if (on && Math.abs(a.currentTime - want) > 0.05) a.currentTime = want; continue; }
      a.volume = sndGain(x);
      if (a.paused) { a.currentTime = want; a.play().catch(() => {}); } else if (Math.abs(a.currentTime - want) > 0.25) a.currentTime = want;
    }
  }
  const freeSndLayer = (s, e) => { for (let n = 0; ; n++) if (!P.sounds.some((x) => (x.layer | 0) === n && x.start < e && x.end > s)) return n; };
  // ——— голос за кадром: микрофон → MediaRecorder, пока ролик играет без звука; файл — как звук с устройства (MEGA)
  let rec0 = null;
  async function startVoice() {
    if (rec0) return;
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") return toast("Это устройство не даёт записывать звук в браузере");
    let stream;
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } }); }
    catch { return toast("Нет доступа к микрофону — разрешите его в настройках браузера", 5000); }
    const mime = ["audio/mp4", "audio/webm;codecs=opus", "audio/webm"].find((m) => MediaRecorder.isTypeSupported?.(m)) || "";
    const mr = new MediaRecorder(stream, mime ? { mimeType: mime } : {}), parts = [];
    rec0 = { mr, stream, at: t, vol: P.volume };
    mr.ondataavailable = (e) => { if (e.data && e.data.size) parts.push(e.data); };
    mr.onstop = async () => {
      const r = rec0; rec0 = null; stream.getTracks().forEach((x) => x.stop()); P.volume = r.vol; setVolume(); renderPanel();
      const type = mr.mimeType || mime || "audio/webm", ext = type.includes("mp4") ? ".m4a" : ".webm";
      const blob = new Blob(parts, { type }); if (blob.size < 2000) return toast("Запись слишком короткая");
      const d = new Date(), name = `Голос ${d.toLocaleDateString("ru")} ${String(d.getHours()).padStart(2, "0")}-${String(d.getMinutes()).padStart(2, "0")}-${String(d.getSeconds()).padStart(2, "0")}${ext}`;
      try {
        const { rec, upload } = await addAudioFromDevice(new File([blob], name, { type }));
        upload.catch((e) => toast("Не удалось загрузить голос в MEGA: " + e.message, 6000));
        seek(r.at); addSound(rec);
        const x = P.sounds.find((y) => y.id === sndSel); if (x) { x.volume = 1; x.fadeIn = 0; x.fadeOut = 0; x.duck = false; x.voice = true; layoutSnds(); save(); }
        toast("Голос записан и стоит на дорожке звука");
      } catch (e) { toast(e.message, 6000); }
    };
    P.volume = 0; setVolume();   // ролик без звука, чтобы микрофон не записал его
    mr.start(500); stopAt = null; play(); renderPanel();
    toast("Запись пошла");
  }
  function stopVoice() { if (!rec0) return; pause(); try { rec0.mr.stop(); } catch {} }
  function addSound(rec) {
    begin(); pause();
    P.audios[rec.key] = { name: rec.name, dur: rec.dur, path: rec.path };
    const tot = total(), start = Math.max(0, Math.min(t, tot - 0.3)), end = Math.min(tot, start + rec.dur);
    const music = rec.dur > 20, x = { id: uid(), audio: rec.key, from: 0, start, end, volume: music ? 0.35 : 1, fadeIn: music ? 1 : 0, fadeOut: music ? 1.5 : 0, duck: music };
    x.layer = freeSndLayer(start, end);
    clearObjSel("sound"); objView = "s-vol"; P.sounds.push(x); sndSel = x.id; loadSnd(x);
    if (panel !== "sound") { panel = "sound"; requestAnimationFrame(fit); }
    layoutSnds(); renderPanel(); syncBar(); save();
    toast(music ? "Музыка: тише (35 %), плавные края, приглушается, когда говорят" : "Звук эффекта: громкость как есть; приглушать под голос — «Под голос» внизу", 3500);
  }
  // «Звук отдельно» (как «Извлечь звук» в CapCut): звук клипа — свой отрезок на дорожке звуков (тот же кусок исходника,
  // та же скорость), клип — без звука. Дальше звук живёт сам: сдвиг, обрезка, разрезать, громкость, ключи, удалить.
  function extractAudio() {
    const c = target(); if (!c) return toast("Выберите клип");
    if (c.curve || c.reverse || c.freeze != null) return toast("Звук клипа с кривой скорости, обратным ходом или стоп-кадром не отделить: уберите их в «Скорости»", 5000);
    if (c.mute || c.pitch === "mute") return toast("У клипа выключен звук — отделять нечего", 3000);
    const i = P.clips.indexOf(c), s0 = startOf(i);
    begin(); pause();
    const x = { id: uid(), media: c.media, from: c.in, start: s0, end: Math.min(total(), s0 + len(c)), volume: c.volume ?? 1, fadeIn: c.fadeIn || 0, fadeOut: c.fadeOut || 0, asVoice: true,
      ...((c.speed || 1) !== 1 ? { rate: c.speed } : {}), ...(c.pitch === "natural" ? { pitch: "natural" } : {}) };
    x.layer = freeSndLayer(x.start, x.end); c.mute = true;
    clearObjSel("sound"); objView = "s-vol"; P.sounds.push(x); sndSel = x.id; loadSnd(x);
    if (panel !== "sound") { panel = "sound"; requestAnimationFrame(fit); }
    setVolume(); layout(); layoutSnds(); renderPanel(); syncBar(); save();
    toast("Звук отделён: он на дорожке звуков, клип — без звука", 3000);
  }
  // то же у видео в графике: звук — на дорожку звуков (тот же кусок исходника), у видео громкость 0
  function extractSceneAudio(el) {
    const o = sceneVideos(P, null, total()).find((v) => v.scene === el.id); if (!o) return;
    begin(); pause();
    const x = { id: uid(), media: o.media, from: o.from, start: o.start, end: o.end, volume: o.volume || 1, fadeIn: o.fadeIn || 0, fadeOut: o.fadeOut || 0 };
    x.layer = freeSndLayer(x.start, x.end); setProp(P.scene, el.id, "volume", 0);
    clearObjSel("sound"); scSel = null; objView = "s-vol"; P.sounds.push(x); sndSel = x.id; loadSnd(x);
    panel = "sound"; requestAnimationFrame(fit);
    layout(); layoutSnds(); renderPanel(); syncBar(); save();
    toast("Звук видео отделён: он на дорожке звуков", 3000);
  }
  // разрезать выбранный звук в месте линии: две части того же файла (ключи громкости делятся, затухания — по краям)
  function splitSound() {
    const x = P.sounds.find((y) => y.id === sndSel);
    if (!x || t <= x.start + 0.05 || t >= x.end - 0.05) return toast("Поставьте линию на звук, где разрезать");
    begin(); pause();
    const cut = t - x.start, b = { ...x, id: uid(), start: t, from: (x.from || 0) + cut * sndRate(x), fadeIn: 0 };
    if (x.keys?.length) { b.keys = x.keys.filter((k) => k.t >= cut).map((k) => ({ ...k, t: k.t - cut })); x.keys = x.keys.filter((k) => k.t <= cut); if (!b.keys.length) delete b.keys; if (!x.keys.length) delete x.keys; }
    x.end = t; x.fadeOut = 0;
    P.sounds.push(b); sndSel = b.id; loadSnd(b); layoutSnds(); renderPanel(); save();
  }
  function removeSound() { begin(); const r = sndEls.get(sndSel); if (r && r.el) { r.el.pause(); r.el.src = ""; } sndEls.delete(sndSel); P.sounds = P.sounds.filter((x) => x.id !== sndSel); sndSel = null; layoutSnds(); renderPanel(); syncBar(); save(); }
  // «Ритм»: удары файла (P.audios[ключ].beats, секунды файла) → моменты ролика на отрезке этого звука
  const sndBeats = (x) => (x.audio && P.audios[x.audio]?.beats || []).map((b) => x.start + (b - (x.from || 0)) / sndRate(x)).filter((v) => v >= x.start && v <= x.end);
  async function markBeats(x) {
    const a = P.audios[x.audio]; if (!a) return;
    if (a.beats) { begin(); delete a.beats; delete a.bpm; layoutSnds(); renderPanel(); save(); return; }
    toast("Слушаю ритм…", 1500);
    try {
      const url = await sndUrl(x), buf = await (await fetch(url)).arrayBuffer(), AC = window.AudioContext || window.webkitAudioContext, ac = new AC();
      const ab = await new Promise((res, rej) => { const p = ac.decodeAudioData(buf, res, rej); if (p && p.then) p.then(res, rej); }); ac.close?.();
      const r = detectBeats(ab.getChannelData(0), ab.sampleRate);
      if (!r.beats.length) return toast("Ритм не нашёлся — звук слишком короткий или без ударов", 4000);
      begin(); a.beats = r.beats; a.bpm = r.bpm; layoutSnds(); renderPanel(); save();
      toast(`Ритм ${r.bpm} уд/мин: удары отмечены — клипы и объекты к ним прилипают`, 3500);
    } catch { toast("Не удалось послушать звук", 3000); }
  }
  const sndName = (x) => (x.media ? "Звук · " + (P.media[x.media]?.name || "клип") : P.audios[x.audio]?.name || "Звук");
  function layoutSnds() {
    sndRow.style.width = total() * pps + "px"; sndRow.hidden = !P.sounds.length;
    const n = Math.max(0, ...P.sounds.map((x) => (x.layer | 0) + 1));
    sndRow.replaceChildren(...Array.from({ length: n }, (_, k) => h("div.orow", {}, P.sounds.filter((x) => (x.layer | 0) === k).map((x) => {
      const len = x.end - x.start, fi = Math.min(len, x.fadeIn || 0), fo = Math.min(len, x.fadeOut || 0);
      const wv = waves.get(sndKey(x)), dur = sndDur(x) / sndRate(x); if (!wv) waveOf(sndKey(x));
      return h("div.sn" + (x.id === sndSel ? ".sel" : "") + (x.duck ? ".duck" : ""), { "data-id": x.id, style: { left: x.start * pps + "px", width: Math.max(8, len * pps - 2) + "px",
        ...(wv && wv !== 1 && dur ? { backgroundImage: `url(${wv})`, backgroundSize: `${dur * pps}px 100%`, backgroundPosition: `${-(x.from || 0) / sndRate(x) * pps}px 0`, backgroundRepeat: "no-repeat" } : {}) } },
        fi > 0 ? h("i.fin", { style: { width: fi * pps + "px" } }) : null, fo > 0 ? h("i.fout", { style: { width: fo * pps + "px" } }) : null,
        h("span", {}, icon("sound", 12), sndName(x) + (x.volume != null && x.volume !== 1 ? ` · ${Math.round(x.volume * 100)} %` : "")),
        h("i.g.l", { "data-side": "l" }), h("i.g.r", { "data-side": "r" }), ...(x.keys || []).map((k) => h("i.kf", { style: { left: k.t * pps + "px" } })),
        ...sndBeats(x).map((b) => h("i.bt", { style: { left: (b - x.start) * pps + "px" } })));
    }))));
    autoTl(); reveal(sndRow.querySelector(".sn.sel"));
  }
  function selectSound(id) {
    clearObjSel("sound"); sndSel = id; pause(); objView = "s-vol";
    const x = P.sounds.find((y) => y.id === id);
    if (x && (t < x.start || t >= x.end)) seek(x.start);
    if (panel !== "sound") { panel = "sound"; requestAnimationFrame(fit); }
    layoutSnds(); renderPanel(); syncBar();
  }
  sndRow.addEventListener("click", (e) => { const el = e.target.closest(".sn"); if (!el || sndRow.dataset.drag) return; e.stopPropagation(); selectSound(el.dataset.id); });
  sndRow.addEventListener("pointerdown", (e) => {
    const el = e.target.closest(e.pointerType === "mouse" ? ".sn" : ".sn.sel"); if (!el || e.button > 0) return;   // мышью — любой, пальцем — выбранный
    const x = P.sounds.find((y) => y.id === el.dataset.id);
    e.preventDefault(); pause();
    sdragS = { x, el, side: e.target.dataset.side || "m", px: e.clientX, s0: x.start, e0: x.end, f0: x.from || 0, id: e.pointerId, moved: false };
    if (sdragS.side !== "m" || el.classList.contains("sel")) sndRow.setPointerCapture(e.pointerId);
  });
  sndRow.addEventListener("pointermove", (e) => {
    const g = sdragS; if (!g || e.pointerId !== g.id) return;
    const x = g.x, d = snapD(x, g.side, g.s0, g.e0, (e.clientX - g.px) / pps, e), tot = total(), len = g.e0 - g.s0, r = sndRate(x), dur = sndDur(x) || 1e9;
    if (!g.moved && lockedT("sn")) return;
    if (!g.moved) { if (Math.abs(e.clientX - g.px) < 4) return; g.moved = true; begin(); try { sndRow.setPointerCapture(e.pointerId); } catch {} }
    if (g.side === "l") { x.start = clamp(g.s0 + d, Math.max(0, g.s0 - g.f0 / r), x.end - 0.1); x.from = g.f0 + (x.start - g.s0) * r; }
    else if (g.side === "r") x.end = clamp(g.e0 + d, x.start + 0.1, Math.min(tot, x.start + (dur - (x.from || 0)) / r));
    else { x.start = clamp(g.s0 + d, 0, Math.max(0, tot - len)); x.end = x.start + len; }
    g.el.style.left = x.start * pps + "px"; g.el.style.width = Math.max(8, (x.end - x.start) * pps - 2) + "px";
  });
  const sdragSEnd = (e) => { if (!sdragS || e.pointerId !== sdragS.id) return; snapOff(); const m = sdragS.moved; sdragS = null; if (m) { sndRow.dataset.drag = "1"; setTimeout(() => delete sndRow.dataset.drag, 60); layoutSnds(); renderPanel(); save(); } };
  sndRow.addEventListener("pointerup", sdragSEnd); sndRow.addEventListener("pointercancel", sdragSEnd);

  // ——— титры: свой текст поверх видео (не из речи); своя дорожка, стили — как у субтитров
  let txtSel = null, tdrag = null;
  // на паузе выбранный титр показан целиком (без появления и исчезания) — его сразу видно и удобно править
  const tlines = () => textLines(!playing && txtSel ? P.texts.map((x) => (x.id === txtSel ? { ...x, style: { ...(x.style || {}), in: "none", out: "none", loop: "none" } } : x)) : P.texts);
  const freeTxtLayer = (s, e) => { for (let n = 0; ; n++) if (!P.texts.some((x) => (x.layer | 0) === n && x.start < e && x.end > s)) return n; };
  function addText() {
    const { x, y, ...st } = TEXT_DEFAULT;
    sceneInsert({ elements: [{ id: "n", kind: "title", name: "Текст", top: true, box: { x: 0.5, y }, style: { ...st, text: "Текст" }, life: { from: { t: 0 }, to: { t: 3 } } }], anims: [] });
    objView = null; renderPanel(); loadFont(TEXT_DEFAULT.font);
    requestAnimationFrame(() => { const ta = side.querySelector("textarea.txt"); if (ta) { ta.focus(); ta.select(); } });
  }
  function removeText() { begin(); P.texts = P.texts.filter((x) => x.id !== txtSel); txtSel = null; layoutTexts(); draw(); renderPanel(); syncBar(); save(); }
  function layoutTexts() {
    txtRow.style.width = total() * pps + "px"; txtRow.hidden = !P.texts.length;
    for (const x of P.texts) loadFont(normStyle({ ...TEXT_DEFAULT, ...x.style }).font);
    const n = Math.max(0, ...P.texts.map((x) => (x.layer | 0) + 1));
    txtRow.replaceChildren(...Array.from({ length: n }, (_, k) => h("div.orow", {}, P.texts.filter((x) => (x.layer | 0) === n - 1 - k).map((x) =>
      h("div.tx" + (x.id === txtSel ? ".sel" : ""), { "data-id": x.id, style: { left: x.start * pps + "px", width: Math.max(8, (x.end - x.start) * pps - 2) + "px" } },
        h("span", {}, icon("type", 12), (x.text || "").replace(/\n/g, " ")), h("i.g.l", { "data-side": "l" }), h("i.g.r", { "data-side": "r" }),
        ...(x.keys || []).map((k) => h("i.kf", { style: { left: k.t * pps + "px" } })))))));
    autoTl(); reveal(txtRow.querySelector(".tx.sel"));
  }
  function selectText(id) {
    clearObjSel("text"); txtSel = id; pause(); objView = null;
    const x = P.texts.find((y) => y.id === id);
    if (x && (t < x.start || t >= x.end)) seek(x.start + Math.min(0.5, (x.end - x.start) / 2));
    if (panel !== "text") { panel = "text"; requestAnimationFrame(fit); }
    layoutTexts(); renderPanel(); syncBar();
  }
  txtRow.addEventListener("click", (e) => { const el = e.target.closest(".tx"); if (!el || txtRow.dataset.drag) return; e.stopPropagation(); selectText(el.dataset.id); });
  txtRow.addEventListener("pointerdown", (e) => {
    const el = e.target.closest(e.pointerType === "mouse" ? ".tx" : ".tx.sel"); if (!el || e.button > 0) return;   // мышью — любой, пальцем — выбранный
    const x = P.texts.find((y) => y.id === el.dataset.id);
    e.preventDefault(); pause();
    tdrag = { x, el, side: e.target.dataset.side || "m", px: e.clientX, s0: x.start, e0: x.end, id: e.pointerId, moved: false };
    if (tdrag.side !== "m" || el.classList.contains("sel")) txtRow.setPointerCapture(e.pointerId);
  });
  txtRow.addEventListener("pointermove", (e) => {
    const g = tdrag; if (!g || e.pointerId !== g.id) return;
    const x = g.x, d = snapD(x, g.side, g.s0, g.e0, (e.clientX - g.px) / pps, e), tot = total(), len = g.e0 - g.s0;
    if (!g.moved && lockedT("tx")) return;
    if (!g.moved) { if (Math.abs(e.clientX - g.px) < 4) return; g.moved = true; begin(); try { txtRow.setPointerCapture(e.pointerId); } catch {} }
    if (g.side === "l") x.start = clamp(g.s0 + d, 0, x.end - 0.2);
    else if (g.side === "r") x.end = clamp(g.e0 + d, x.start + 0.2, tot);
    else { x.start = clamp(g.s0 + d, 0, Math.max(0, tot - len)); x.end = x.start + len; }
    g.el.style.left = x.start * pps + "px"; g.el.style.width = Math.max(8, (x.end - x.start) * pps - 2) + "px";
    draw();
  });
  const tdragEnd = (e) => { if (!tdrag || e.pointerId !== tdrag.id) return; snapOff(); const m = tdrag.moved; tdrag = null; if (m) { txtRow.dataset.drag = "1"; setTimeout(() => delete txtRow.dataset.drag, 60); layoutTexts(); draw(); save(); } };
  txtRow.addEventListener("pointerup", tdragEnd); txtRow.addEventListener("pointercancel", tdragEnd);
  // что сейчас настраивается в панели «Текст»: стиль выбранного титра
  // титр — элемент сцены (kind "title"): место x/y — в box, остальное — стиль субтитров в style
  const POS_T = ["x", "y", "rot"];
  const titleEl = () => P.scene?.elements.find((e) => e.id === scSel && e.kind === "title");
  const titleSt = (el) => new Proxy(el.style ||= {}, {
    get: (o, k) => (k === "x" || k === "y" ? el.box?.[k] : o[k]),
    set: (o, k, v) => { if (typeof v === "number" && keyAnim(P.scene, el.id, k)) scEdit(el.id, k, v); else if (k === "x" || k === "y") (el.box ||= {})[k] = v; else o[k] = v; return true; } });   // есть ключи — правка встаёт ключом здесь
  const txtApi = {
    kind: "text", P, lines: () => [], begin, seek, all: true, word: null, selLines: () => [], scope: () => "all",
    cur: () => { const el = titleEl(), kv = {}; if (el) for (const k of ["x", "y", "size", "rot"]) if (keyAnim(P.scene, el.id, k)) kv[k] = valueAt(P, el.id, k, t);
      return normStyle({ ...TEXT_DEFAULT, ...(el?.style || {}), ...(el?.box?.x != null ? { x: el.box.x } : {}), ...(el?.box?.y != null ? { y: el.box.y } : {}), ...kv }); },
    st: () => titleSt(titleEl()), gst: () => titleSt(titleEl()),
    applyStyle(v) { const el = titleEl(), { x, y, rot, ...rest } = v; el.style = { ...rest, maxChars: 99, wrap: 0.85, text: el.style?.text ?? "", ...(el.style?.rot != null ? { rot: el.style.rot } : {}) }; },
    playLine() { const el = titleEl(), r = el && resolveScene(P).els.get(el.id); if (!r || r.from == null) return; pause(); seek(Math.max(0, r.from - 0.05)); stopAt = Math.min(r.to, r.from + 2.5); play(); },
    change: (fn) => { begin(); fn(); layoutScene(); draw(); renderPanel(); save(); },
    live: () => { draw(); save(); },
    rerender: () => { if (panel === "scene") renderPanel(); },
    busy: () => {}, making: false, makeSubs: () => {},
  };
  function titlePanel(el, head) {
    const fitTa = () => { ta.style.height = "auto"; ta.style.height = Math.min(120, ta.scrollHeight) + "px"; };   // поле по тексту: одна строка — одна строка
    const ta = h("textarea.field.area.txt.compact", { value: el.style?.text ?? "", rows: 1, "aria-label": "Текст", autocapitalize: "sentences",
      onfocus: () => { begin(); }, oninput: () => { (el.style ||= {}).text = ta.value; fitTa(); draw(); layoutScene(); save(); } });
    requestAnimationFrame(fitTa);
    loadFont(txtApi.cur().font);
    txtApi.slider = slider; txtApi.head = head;
    const keyed = (P.scene.anims || []).some((a) => a.target === el.id && a.keys);
    txtApi.top = [ta, keyed ? h("p.hint", {}, "У текста есть ключи ◆: место и размер меняйте пальцем на видео — правка встанет ключом в этом месте.") : null];
    txtApi.bottom = [];
    return subsPanel(txtApi).flat(9).filter(Boolean);
  }

  // ——— облака: отдельные объекты на своей дорожке
  // дорожки «отрезков» (облака, эффекты): тянуть, растягивать за края, нажать — выбрать
  function spanRow(row, list, getSel, setSel, cls, label, pn) {
    let drag = null;
    const layoutRow = () => {
      const items = list();   // один раз: у графики это новые объекты-полоски при каждом вызове
      row.style.width = total() * pps + "px"; row.hidden = !items.length;
      // одновременные объекты — каждый в своём ряду (не налезают друг на друга)
      const lanes = [], laneOf = new Map();
      for (const c of [...items].sort((a, b) => a.start - b.start)) { let k = lanes.findIndex((e) => e <= c.start + 0.001); if (k < 0) { k = lanes.length; lanes.push(0); } lanes[k] = c.end; laneOf.set(c, k); }
      row.style.height = Math.max(1, lanes.length) * 28 - 4 + "px";
      row.replaceChildren(...items.map((c) => h("div." + cls + (c.id === getSel() ? ".sel" : ""), { "data-id": c.id, style: { left: c.start * pps + "px", top: (laneOf.get(c) || 0) * 28 + "px", width: Math.max(8, (c.end - c.start) * pps - 2) + "px" } },
        h("span", {}, label(c)), h("i.g.l", { "data-side": "l" }), h("i.g.r", { "data-side": "r" }), ...(c.keys || []).map((k) => h("i.kf", { style: { left: k.t * pps + "px" } })))));
      autoTl(); reveal(row.querySelector("." + cls + ".sel"));
    };
    row.addEventListener("click", (e) => {
      const el = e.target.closest("." + cls); if (!el || row.dataset.drag) return;
      e.stopPropagation(); setSel(el.dataset.id); pause();
      const c = list().find((x) => x.id === el.dataset.id); if (t < c.start || t >= c.end) seek(c.start + Math.min(0.3, (c.end - c.start) / 2));
      if (panel !== pn) { panel = pn; requestAnimationFrame(fit); }
      layoutRow(); renderPanel(); syncBar();
    });
    row.addEventListener("pointerdown", (e) => {
      const el = e.target.closest(e.pointerType === "mouse" ? "." + cls : "." + cls + ".sel"); if (!el || e.button > 0) return;
      const c = list().find((x) => x.id === el.dataset.id);
      e.preventDefault(); pause();
      drag = { c, el, side: e.target.dataset.side || "m", x: e.clientX, s0: c.start, e0: c.end, id: e.pointerId, moved: false };
      if (drag.side !== "m" || el.classList.contains("sel")) row.setPointerCapture(e.pointerId);
    });
    row.addEventListener("pointermove", (e) => {
      if (!drag || e.pointerId !== drag.id) return;
      const c = drag.c, d = snapD(c, drag.side, drag.s0, drag.e0, (e.clientX - drag.x) / pps, e), tot = total(), ln = drag.e0 - drag.s0;
      if (!drag.moved && lockedT(cls === "mk" ? "mk" : cls)) return;
      if (!drag.moved) { if (Math.abs(e.clientX - drag.x) < 4) return; drag.moved = true; begin(); try { row.setPointerCapture(e.pointerId); } catch {} }
      if (drag.side === "l") c.start = clamp(drag.s0 + d, 0, c.end - 0.2);
      else if (drag.side === "r") c.end = clamp(drag.e0 + d, c.start + 0.2, tot);
      else { c.start = clamp(drag.s0 + d, 0, Math.max(0, tot - ln)); c.end = c.start + ln; }
      drag.el.style.left = c.start * pps + "px"; drag.el.style.width = Math.max(8, (c.end - c.start) * pps - 2) + "px";
      draw();
    });
    const end = (e) => { if (!drag || e.pointerId !== drag.id) return; snapOff(); const m = drag.moved; drag = null; if (m) { row.dataset.drag = "1"; setTimeout(() => delete row.dataset.drag, 60); layoutRow(); draw(); save(); } };
    row.addEventListener("pointerup", end); row.addEventListener("pointercancel", end);
    return layoutRow;
  }
  // ——— дорожка «Графика»: полоска жизни каждого элемента сцены (тянуть, края), под ней — полоски анимаций выбранного
  let scAnim = null;   // выбранная анимация (id)
  const scLabel = (b) => (sceneIssues(b.id).length ? "⚠ " : "") + scLabel0(b);
  const maskLabel = (el) => { const f = MASK_SHAPES.find(([k]) => k === el.style?.shape)?.[1]; return el.name && el.name !== "Маска" ? el.name : "Маска" + (f ? " · " + f : ""); };   // какая форма — видно на дорожке
  const scLabel0 = (b) => (b.el.kind === "vmask" ? maskLabel(b.el) : b.el.name) || (b.el.kind === "text" ? String(propOf(b.el, "text") || "").slice(0, 24) : ({ group: "Группа", shape: "Фигура", image: "Картинка", video: "Видео" })[b.el.kind] || "Элемент");
  const layoutScRow = spanRow(scRow, () => lifeBars(P, total()), () => scSel, (id) => { clearObjSel("scene"); scSel = id; scAnim = null; objView = "sc-edit"; }, "sc", scLabel, "scene");
  const layoutScaRow = spanRow(scaRow, () => (scSel ? scAnimBars(P, scSel) : []), () => scAnim, (id) => { scAnim = id; objView = "sc-anim"; }, "sca", (b) => PROP_NAMES[b.a.prop] || b.a.prop, "scene");
  function layoutScene() {
    scCheck = null; layoutScRow(); layoutScaRow();
    for (const b of scRow.querySelectorAll(".sc[data-id]")) {   // ключи ◆ — на полоске элемента (как у клипа)
      const r = sceneEnv().res.els.get(b.dataset.id); if (!r) continue;
      for (const kt of keyTimes(P, b.dataset.id)) if (kt >= r.from && kt <= Math.min(r.to, total())) b.append(h("i.kf", { style: { left: (kt - r.from) * pps + "px" } }));
    }
  }
  // ——— облака: отдельные объекты на своей дорожке
  let cloudSel = null;
  const layoutClouds = spanRow(cloudRow, () => P.clouds, () => cloudSel, (id) => { clearObjSel("cloud"); cloudSel = id; objView = "cl-edit"; }, "cl", () => "Облако", "cloud");
  // «Облако» — элемент графики сцены (мягкое пятно под текстом): в месте линии, у слова; правится как любая графика
  function addCloud() {
    const comp = cloudComp({ ...CLOUD_DEFAULT, start: 0, end: 3, y: subStyle().y });
    sceneInsert(comp, "Облако — тяните пальцем, плотность и мягкость — в «Свойствах»", true);
    const el = P.scene.elements.find((e) => e.id === scSel); if (el?.comp) el.comp.values = comp.values;
  }
  // ——— маски: отдельные объекты на своей дорожке (как в CapCut/Resolve — анимируются ключами, не «впечатаны» в клип)
  let maskSel = null;
  const mkNow = (m) => ({ ...MASK_DEFAULT, ...m, ...(m.keys && m.keys.length ? keyedAt(m.keys, t - m.start, MASKT_KEYS, { ...MASK_DEFAULT, ...m }) : {}) });
  // значок формы маски на плитке: та же фигура, что в кадре (белое — видно)
  const MASK_IC = {};
  const maskIcon = (k) => {
    if (k === "none") return null;
    if (!MASK_IC[k]) { const c = document.createElement("canvas"); c.width = 56; c.height = 40; const g = c.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, 56, 40); drawMask(g, 56, 40, { ...MASK_DEFAULT, shape: k, w: 0.62, h: k === "band" ? 0.45 : 0.86, feather: 0, round: 0.25 }); MASK_IC[k] = c.toDataURL(); }
    return h("img.mask-ic", { src: MASK_IC[k], alt: "" });
  };
  const maskName = (m) => "Маска · " + ((MASK_SHAPES.find(([k]) => k === m.shape) || [, "?"])[1]);
  const layoutMasks = spanRow(maskRow, () => P.masks, () => maskSel, (id) => { clearObjSel("mask"); maskSel = id; objView = "mk-edit"; }, "mk", maskName, "mask");
  // маска видео — элемент графики (kind "vmask"): выбран клип или клип под линией — маска на нём, едет и растёт с ним (как в CapCut Pro)
  function newVMask(shape, s0, e0, clipId) {
    const { x, y, w, h, ...st } = MASK_DEFAULT;
    P.scene ||= { v: 1, elements: [], anims: [] };
    const life = clipId ? { from: { c: clipId }, to: { c: clipId, edge: "end" } } : { from: { t: +s0.toFixed(3) }, to: { t: +e0.toFixed(3) } };
    const el = { id: uid(), kind: "vmask", name: "Маска", life, box: { x, y, w, h }, style: { ...st, shape, under: true, ...(clipId ? { follow: clipId } : {}) } };
    P.scene.elements.unshift(el);   // маски — в самом низу, сразу над видео
    return el;
  }
  function addMask(shape) {
    begin(); pause();
    const si = sel ? P.clips.findIndex((c) => c.id === sel) : -1, loc = si < 0 && locate(t);
    const i = si >= 0 ? si : loc ? loc.i : -1, s0 = i >= 0 ? startOf(i) : t, e0 = i >= 0 ? s0 + len(P.clips[i]) : Math.min(total(), t + 3);
    if (si >= 0 && (t < s0 || t >= e0)) seek(s0 + Math.min(0.1, len(P.clips[si]) / 2));
    const el = newVMask(shape, Math.max(0, Math.min(s0, total() - 0.2)), Math.max(s0 + 0.2, e0), i >= 0 ? P.clips[i].id : null);
    clearObjSel("scene"); scSel = el.id; scAnim = null; objView = "sc-edit";
    if (panel !== "scene") { panel = "scene"; requestAnimationFrame(fit); }
    layoutScene(); draw(); renderPanel(); syncBar(); save();
  }
  // правка свойства графики в месте линии: есть ключи — ключ здесь; новый ◆ — сразу на полоске
  function scEdit(id, k, v) { const had = keysAt(P, id, t); editProp(P, id, k, () => v, t); if (!had && keysAt(P, id, t)) layoutScene(); syncKeys(); }
  const vmaskEl = () => P.scene?.elements.find((e) => e.id === scSel && e.kind === "vmask");
  const vNow = (el) => { const g = sceneGeo(P, 1000, 1000, t, sceneEnv().res).get(el.id); return { ...MASK_DEFAULT, ...(g ? g.p : propsBase(el)) }; };
  const propsBase = (el) => ({ ...SCENE_STYLE.vmask, ...(el.style || {}), ...(el.box || {}) });
  function vmaskPanel(el, head) {
    const sc = P.scene, now = vNow(el), set = (k, v) => scEdit(el.id, k, v);
    const ch = (fn) => { begin(); fn(); layoutScene(); draw(); renderPanel(); save(); };
    const st = el.style ||= {};
    const sl = (label, key, min, max, show, step) => slider(label, () => vNow(el)[key], (v) => set(key, v), { min, max, step, def: MASK_DEFAULT[key], show });
    const keyed = (sc.anims || []).some((a) => a.target === el.id);
    return [head(MASK_SHAPES.find(([k]) => k === now.shape)?.[1] ? "Маска · " + MASK_SHAPES.find(([k]) => k === now.shape)[1] : "Маска"),
      h("div.tiles", {}, MASK_SHAPES.filter(([k]) => k !== "none").map(([k, n]) => h("button.mtile" + (now.shape === k ? ".on" : ""), { onclick: () => ch(() => { st.shape = k; }) }, maskIcon(k), h("span", {}, n)))),
      h("div.sliders", {},
        now.shape !== "line" && now.shape !== "band" ? slider("Размер (целиком)", () => vNow(el).w, (v) => {   // ширина и высота вместе, пропорции те же
          const n = vNow(el), r = n.h / Math.max(1e-6, n.w); set("w", v); set("h", clamp(v * r, 0.01, 4)); }, { min: 0.03, max: 2, def: MASK_DEFAULT.w, show: (v) => Math.round(v * 100) + " %" }) : null,
        now.shape !== "line" && now.shape !== "band" ? sl("Ширина", "w", 0.05, 1.5) : null, now.shape !== "line" ? sl("Высота", "h", 0.03, 1.5) : null,
        sl("Место: влево — вправо", "x", -0.2, 1.2), sl("Место: вверх — вниз", "y", -0.2, 1.2),
        sl("Поворот", "rot", -180, 180, (v) => Math.round(v) + "°", 1), sl("Растушёвка края", "feather", 0, 0.5),
        now.shape === "rect" ? sl("Скругление углов", "round", 0, 1) : null),
      h("button.check" + (st.invert ? ".on" : ""), { onclick: () => ch(() => { st.invert = !st.invert; }) }, h("i", {}, st.invert ? icon("check", 14) : null), "Наоборот: закрыть то, что внутри"),
      // как в CapCut Pro: маска клипа живёт от клипа и повторяет его кадр (место, размер, поворот, ключи)
      h("button.check" + (st.follow ? ".on" : ""), { "data-mask-clip": "1", onclick: () => ch(() => {
        const r = sceneEnv().res.els.get(el.id) || { from: t, to: t + 1 };
        if (st.follow) { delete st.follow; el.life = { from: { t: +r.from.toFixed(3) }, to: { t: +Math.min(r.to, total()).toFixed(3) } }; return; }
        const loc = locate(clamp(t, r.from, Math.min(r.to, total()) - 0.01)); if (!loc) return toast("Под маской нет клипа");
        const cs = startOf(loc.i); st.follow = loc.clip.id; el.life = { from: { c: loc.clip.id, d: +(r.from - cs).toFixed(3) }, to: { c: loc.clip.id, d: +(Math.min(r.to, total()) - cs).toFixed(3) } };
      }) }, h("i", {}, st.follow ? icon("check", 14) : null), "Вместе с клипом (двигается и растёт с ним)"),
      // фон за маской: картинка (как в CapCut Pro), цвет или градиент сверху вниз (fill → fill2)
      h("div.sl-top", {}, "Фон за маской"),
      h("div.row-btns.mfill", {},
        h("button.btn.sm", { "data-mask-img": "1", onclick: () => { pause(); openOverlayPicker({ onImage: (rec) => { begin(); P.images[rec.key] = { name: rec.name, w: rec.w, h: rec.h, path: rec.path }; st.src = rec.key; loadMaskImg(rec.key); draw(); renderPanel(); save(); }, onVideo: () => toast("Фоном маски может быть только картинка") }); } }, icon("photo", 14), st.src ? "Другая картинка" : "Картинка"),
        st.src ? h("span.muted", {}, P.images[st.src]?.name || "картинка") : null,
        st.src ? h("button.link", { onclick: () => ch(() => { delete st.src; }) }, "Убрать картинку") : null),
      st.src ? null : h("div.sl-top", {}, "Цвет за маской"),
      h("div.row-btns.mfill", {},
        h("input", { type: "color", "data-mask-fill": "1", value: st.fill || "#000000", "aria-label": "Цвет за маской", oninput: (e) => { begin(); if (e.target.value === "#000000" && !st.fill2) delete st.fill; else st.fill = e.target.value; draw(); save(); } }),
        h("button.check" + (st.fill2 ? ".on" : ""), { "data-mask-grad": "1", onclick: () => ch(() => { if (st.fill2) delete st.fill2; else { st.fill ||= "#c47868"; st.fill2 = "#28161c"; } }) }, h("i", {}, st.fill2 ? icon("check", 14) : null), "Градиент сверху вниз"),
        st.fill2 ? h("input", { type: "color", "data-mask-fill2": "1", value: st.fill2, "aria-label": "Второй цвет (низ)", oninput: (e) => { begin(); st.fill2 = e.target.value; draw(); save(); } }) : null,
        (st.fill || st.fill2) ? h("button.link", { onclick: () => ch(() => { delete st.fill; delete st.fill2; }) }, "Чёрный") : null),
      h("p.hint", {}, keyed ? "У маски есть движение (ключи ◆) — правка ползунком сдвигает его целиком. Ключи — кнопка «Анимация» внизу." : "Чтобы маска двигалась, росла или поворачивалась — кнопка «Анимация» внизу (ключи ◆ или готовые движения)."),
    ];
  }
  // маски, привязанные к клипу: клип переехал на дорожке (перестановка, удаление соседа, обрезка) — маска вместе с ним
  function syncMaskClips() {
    for (const m of P.masks || []) {
      if (!m.clip) continue;
      const i = P.clips.findIndex((c) => c.id === m.clip);
      if (i < 0) { delete m.clip; delete m.cs; continue; }   // клип удалён — маска остаётся сама по себе
      const s0 = startOf(i);
      if (m.cs != null && Math.abs(s0 - m.cs) > 1e-6) { const d = s0 - m.cs; m.start = Math.max(0, m.start + d); m.end += d; }
      m.cs = s0;
    }
  }
  // кадр клипа маски в момент t (место, размер, поворот клипа с ключами и движением всего ролика)
  function maskXf(m, tt) {
    if (!m.clip) return null;
    const i = P.clips.findIndex((c) => c.id === m.clip); if (i < 0) return null;
    const c = P.clips[i], fr = withCam(frameAt(c, clamp(tt - startOf(i), 0, len(c))), P.cam, tt);
    return { x: fr.x || 0, y: fr.y || 0, s: fr.scale ?? 1, rot: fr.rot || 0 };
  }
  function removeMask() { begin(); P.masks = P.masks.filter((m) => m.id !== maskSel); maskSel = null; layoutMasks(); draw(); renderPanel(); syncBar(); save(); }
  // старые маски клипов («впечатанные») — на дорожку масок, с тем же местом и временем
  function migrateMasks() {
    let n = 0;
    P.clips.forEach((c, i) => { if (c.mask && c.mask.shape && c.mask.shape !== "none") { P.masks.push({ id: uid(), start: startOf(i), end: startOf(i) + len(c), ...c.mask }); n++; } delete c.mask; });
    return n;
  }
  function removeCloud() { begin(); P.clouds = P.clouds.filter((c) => c.id !== cloudSel); cloudSel = null; layoutClouds(); draw(); renderPanel(); syncBar(); save(); }
  // ——— эффекты: своя дорожка (вспышка, затемнение, зерно, блик, тряска…)
  let fxSel = null;
  const layoutFx = spanRow(fxRow, () => P.effects, () => fxSel, (id) => { clearObjSel("fx"); fxSel = id; objView = "f-edit"; fxReplace = false; }, "fx", (f) => fxName(f.kind, f.v), "fx");
  // удары «Ритма» в ролике (все звуки с отмеченным ритмом) и длина такта-доли
  function beatInfo() {
    const xs = (P.sounds || []).filter((x) => x.audio && P.audios[x.audio]?.beats), beats = xs.flatMap(sndBeats).sort((a, b) => a - b);
    const bpm = xs.map((x) => P.audios[x.audio].bpm).find(Boolean);
    return { beats, period: bpm ? 60 / bpm : 0 };
  }
  const SNAP_FX = new Set(["zoom", "zshake", "flash", "flash2", "shot", "bflash", "photo"]);   // разовые — ставятся на удар
  // «На удары»: копия выбранного эффекта на каждый следующий удар (длина — не длиннее доли), одна отмена
  function fxOnBeats() {
    const f = P.effects.find((x) => x.id === fxSel); if (!f) return;
    const { beats, period } = beatInfo();
    if (!beats.length) return toast("Сначала «Ритм» у музыки: Звук → выбрать музыку → «Ритм»", 4000);
    const d = Math.min(f.end - f.start, period ? period * 0.9 : 1), next = beats.filter((b) => b > f.start + 0.05).slice(0, 63);
    if (!next.length) return toast("После этого эффекта ударов нет");
    begin();
    for (const b of next) P.effects.push({ ...f, id: uid(), start: +b.toFixed(3), end: +Math.min(total(), b + d).toFixed(3) });
    layoutFx(); draw(); renderPanel(); save();
    toast(`Эффект — на ${next.length} ${next.length === 1 ? "удар" : next.length < 5 ? "удара" : "ударов"}`, 3000);
  }
  function addFx(id) {
    begin(); pause();
    const [kind, pr] = fxSplit(id);
    const bi = SNAP_FX.has(kind) ? beatInfo() : null, nb = bi && bi.beats.reduce((b, x) => (Math.abs(x - t) < Math.abs(b - t) ? x : b), Infinity);
    if (nb != null && Math.abs(nb - t) < 0.25) seek(nb);   // рядом удар «Ритма» — точно на него
    const tot = total(), d = (bi && bi.period && (kind === "zoom" || kind === "zshake") ? Math.max(0.2, bi.period / 2) : FX_LEN[kind]) || 3, start = Math.max(0, Math.min(t, tot - 0.3)), f = { id: uid(), kind, start, end: Math.min(tot, start + d), amount: 1, ...pr, ...(id !== kind ? { v: id } : {}) };
    clearObjSel("fx"); P.effects.push(f); fxSel = f.id; objView = "f-edit"; fxReplace = false;
    if (panel !== "fx") { panel = "fx"; requestAnimationFrame(fit); }
    layoutFx(); draw(); renderPanel(); syncBar(); save();
    // как в CapCut Pro: эффект ставится без запуска воспроизведения; «Посмотреть» в панели — показать его
  }
  function removeFx() { begin(); P.effects = P.effects.filter((f) => f.id !== fxSel); fxSel = null; layoutFx(); draw(); renderPanel(); syncBar(); save(); }
  function pickLine(i, e) {
    const l = lines[i]; if (!l) return;
    if (e && e.shiftKey && lastPick != null) { const [a, b] = [Math.min(lastPick, i), Math.max(lastPick, i)]; subSel = [...new Set([...subSel, ...lines.slice(a, b + 1).map(lineId)])]; }
    else subSel = isSel(l) && subSel.length === 1 ? [] : [lineId(l)];   // нажатие — выбрать только этот (несколько — рамкой или Shift)
    lastPick = i; subWord = null; subRowSel = null; subAll = !subSel.length && subAll;
    if (subSel.length) subAll = false;
    pause(); if (isSel(l)) seek(l.start + Math.min(0.3, (l.end - l.start) / 2));
    if (panel !== "subs") { panel = "subs"; requestAnimationFrame(fit); }
    relines(); renderPanel(); syncBar();
  }
  subRow.addEventListener("click", (e) => { if (subRow.dataset.lasso) return; const b = e.target.closest(".sub"); if (b) { e.stopPropagation(); pickLine(+b.dataset.i, e); } });
  subRow.addEventListener("dblclick", (e) => { const b = e.target.closest(".sub"); if (b) { e.stopPropagation(); const l = lines[+b.dataset.i]; subSel = [lineId(l)]; subAll = false; relines(); renderPanel(); openLine(subApi, +b.dataset.i); } });
  // мышь: протянуть по дорожке субтитров — выбрать несколько подряд
  let lasso = null;
  let sdrag = null;
  subRow.addEventListener("pointerdown", (e) => {
    // одна выбранная строка — тянуть целиком или за край; мышью — за край любой строки (тело — рамка выбора)
    const el = e.target.closest(e.pointerType === "mouse" && e.target.dataset.side ? ".sub" : ".sub.one"); if (!el || e.button > 0) return;
    const l = lines[+el.dataset.i], o = P.words[l.key][l.i0].ls || {};
    e.stopPropagation(); pause();
    sdrag = { key: l.key, i0: l.i0, i1: l.i1, side: e.target.dataset.side || "m", x: e.clientX, mv: o.mv || 0, ds: o.ds || 0, de: o.de || 0, id: e.pointerId, moved: false };
    subRow.setPointerCapture(e.pointerId);
  }, true);
  subRow.addEventListener("pointermove", (e) => {
    if (!sdrag || e.pointerId !== sdrag.id) return;
    if (!sdrag.moved) { if (Math.abs(e.clientX - sdrag.x) < 4) return; sdrag.moved = true; begin(); P.words[sdrag.key][sdrag.i1].br = true; }
    const d = (e.clientX - sdrag.x) / pps, o = (P.words[sdrag.key][sdrag.i0].ls ||= {});
    if (sdrag.side === "l") o.ds = sdrag.ds + d; else if (sdrag.side === "r") o.de = sdrag.de + d; else o.mv = sdrag.mv + d;
    relines(); draw();
  });
  const sdragEnd = (e) => { if (!sdrag || e.pointerId !== sdrag.id) return; const m = sdrag.moved; sdrag = null; if (m) { subRow.dataset.lasso = "1"; setTimeout(() => delete subRow.dataset.lasso, 60); renderPanel(); save(); } };
  subRow.addEventListener("pointerup", sdragEnd); subRow.addEventListener("pointercancel", sdragEnd);
  // рамка мышью — общая для всей дорожки (выделение рамкой ниже); эта, только для субтитров, больше не начинается
  subRow.addEventListener("pointermove", (e) => {
    if (!lasso || e.pointerId !== lasso.id) return;
    if (!lasso.on) { if (Math.abs(e.clientX - lasso.x) < 6) return; lasso.on = true; subRow.setPointerCapture(e.pointerId); lasso.box = h("div.lasso"); subRow.append(lasso.box); }
    const r = subRow.getBoundingClientRect(), a = Math.min(lasso.x, e.clientX) - r.left, b = Math.max(lasso.x, e.clientX) - r.left;
    lasso.box.style.left = a + "px"; lasso.box.style.width = b - a + "px";
    for (const c of subRow.querySelectorAll(".sub")) { const l = lines[+c.dataset.i], hit = l.end * pps > a && l.start * pps < b; c.classList.toggle("sel", hit); }
  });
  const lassoEnd = (e) => {
    if (!lasso || e.pointerId !== lasso.id) return;
    const was = lasso; lasso = null;
    if (!was.on) return;
    subSel = [...subRow.querySelectorAll(".sub.sel")].map((c) => lineId(lines[+c.dataset.i]));
    subAll = !subSel.length; subWord = null; subRowSel = null;
    subRow.dataset.lasso = "1"; setTimeout(() => delete subRow.dataset.lasso, 60);
    if (panel !== "subs") { panel = "subs"; requestAnimationFrame(fit); }
    relines(); renderPanel(); syncBar();
  };
  subRow.addEventListener("pointerup", lassoEnd); subRow.addEventListener("pointercancel", lassoEnd);
  // показать анимацию: проиграть строку под линией
  let stopAt = null;
  function playLine() {
    const l = (!subAll && selLines()[0]) || lines.find((x) => t >= x.start - 0.05 && t < x.end) || lines.find((x) => x.start >= t) || lines[0];
    if (!l) return;
    pause(); seek(Math.max(0, l.start - 0.05)); stopAt = l.end + 0.05; play();
  }
  const POS = ["x", "y", "rot", "shift"];
  // куда записываются изменения: общий стиль, свои настройки выбранных строк (у первого слова строки) или одного слова
  const lineOfLs = (o) => lines.find((l) => P.words[l.key]?.[l.i0]?.ls === o) || null;
  const targets = () => {
    if (subAll || !P.subs) return [P.subs.style ||= {}];
    if (subRowSel) return [(P.words[subRowSel.key][subRowSel.idx].rs ||= {})];
    if (subWord) return [(P.words[subWord.key][subWord.idx].ws ||= {})];
    return selLines().map((l) => (P.words[l.key][l.i0].ls ||= {}));
  };
  const subApi = {
    P, lines: () => lines, begin, seek, playLine,
    get all() { return subAll; }, get word() { return subWord; }, selLines,
    scope: () => (subAll ? "all" : subRowSel ? "row" : subWord ? "word" : "lines"),
    // ряды внутри субтитра: rb — после слова новый ряд; стиль ряда (rs) — у его первого слова
    get row() { return subRowSel; },
    rowOf(key, idx) { const src = P.words[key], l = selLines()[0]; if (!l) return null; let a = l.i0; for (let k = l.i0; k < idx; k++) if (src[k].rb) a = k + 1; return a > l.i0 ? { key, idx: a } : null; },
    setRow(r) { subRowSel = r; renderPanel(); },
    toggleRowBreak(key, idx) { const src = P.words[key]; if (!src[idx - 1]) return; begin(); if (src[idx - 1].rb) { delete src[idx - 1].rb; delete src[idx].rs; } else { src[idx - 1].rb = true; delete src[idx - 1].br; } subRowSel = null; relines(); draw(); renderPanel(); save(); },
    setAll(v) { subAll = v; subWord = null; subRowSel = null; if (!v && !subSel.length) { const l = lines.find((x) => t >= x.start && t < x.end) || lines.find((x) => x.start >= t) || lines[0]; if (l) subSel = [lineId(l)]; } if (v) subSel = []; relines(); renderPanel(); },
    setWord(idx) { const l = selLines()[0]; subWord = idx == null || !l ? null : { key: l.key, idx }; subRowSel = null; renderPanel(); },
    clearSel() { subSel = []; subWord = null; subRowSel = null; relines(); renderPanel(); },
    // настройки, которые сейчас видит панель
    cur: () => { const l = !subAll && selLines()[0]; const w = l && subWord && P.words[subWord.key][subWord.idx], r = l && subRowSel && P.words[subRowSel.key][subRowSel.idx];
      return normStyle({ ...(P.subs?.style || {}), ...((l && l.style) || {}), ...((r && r.rs) || {}), ...((!r && w && w.ws) || {}) }); },
    st: () => new Proxy({}, { set: (_, k, v) => { for (const o of targets()) o[k] = v; return true; }, get: (_, k) => subApi.cur()[k] }),
    gst: () => (P.subs.style ||= {}),
    applyStyle(v) {
      if (subAll) { const c = subStyle(), keep = {}; for (const k of POS) keep[k] = c[k]; P.subs.style = { ...v, ...keep }; }
      else for (const l of selLines()) { const w = P.words[l.key][l.i0], keep = {}; for (const k of POS) if (w.ls && k in w.ls) keep[k] = w.ls[k]; w.ls = { ...v, ...keep }; }
    },
    // отправить выбранные субтитры на другой слой; строка при этом «замораживается» (её слова больше не перегруппируются)
    setLayer(n) { for (const l of selLines()) { const src = P.words[l.key], o = (src[l.i0].ls ||= {}); if (n) o.layer = n; else delete o.layer; src[l.i1].br = true; delete src[l.i1].nb; } },
    resetOwn() { for (const l of selLines()) { if (subWord) delete P.words[subWord.key][subWord.idx].ws; else { for (let k = l.i0; k <= l.i1; k++) { delete P.words[l.key][k].ls; delete P.words[l.key][k].ws; } } } },
    change: (fn) => { begin(); fn(); relines(); draw(); renderPanel(); save(); },
    live: () => { relines(); draw(); save(); },
    rerender: () => { if (panel === "subs") renderPanel(); },
    busy: () => {}, get making() { return making; }, makeSubs: () => makeSubs(),
  };
  let making = false;
  // ——— быстрый монтаж: паузы, субтитры, голос, цвет — одним нажатием
  const Q = { cut: true, gap: 0.6, subs: true, style: "Караоке", voice: true, look: "none" };
  Object.assign(Q, settings.get("quick") || {});
  if (!Q.lookSet) Q.look = "none";   // раньше по умолчанию был «Сочный» (решение владельца 12-28: цвет — только если выбран самому)
  let quickBusy = "";
  // убрать паузы: из каждого клипа оставить только куски с речью (паузы длиннее gap вырезаются)
  function cutPauses(gap) {
    const pad = 0.12, outClips = []; let removed = 0;
    for (const c of P.clips) {
      const ws = (P.words[c.media] || []).filter((w) => w.end > c.in && w.start < c.out);
      if (!ws.length || c.curve) { outClips.push(c); continue; }
      const parts = []; let a = Math.max(c.in, ws[0].start - pad), b = Math.min(c.out, ws[0].end + pad);
      for (const w of ws.slice(1)) {
        if (w.start - b > gap) { parts.push([a, b]); a = Math.max(c.in, w.start - pad); }
        b = Math.min(c.out, Math.max(b, w.end + pad));
      }
      parts.push([a, b]);
      const keep = parts.filter(([x, y]) => y - x >= 0.25);
      if (!keep.length) { outClips.push(c); continue; }
      removed += (c.out - c.in) - keep.reduce((s, [x, y]) => s + y - x, 0);
      keep.forEach(([x, y], k) => { const n = { ...c, id: k ? uid() : c.id, in: x, out: y }; if (k < keep.length - 1) delete n.tr; outClips.push(n); });
    }
    P.clips = outClips;
    return removed / (P.clips[0]?.speed || 1);
  }
  // ——— «Помощник»: сводка проекта для модели и выполнение её действий (один шаг отмены)
  let pilotLog = [], pilotBusy = false, pilotDraft = "";
  const r2 = (v) => Math.round(v * 100) / 100;
  function pilotSummary() {
    const o = out(), ls = (P.subs?.on ? lines : []).slice(0, 60);
    return JSON.stringify({
      длина: r2(total()), кадр: o.w + "×" + o.h, линия: r2(t),
      клипы: P.clips.map((c, i) => ({ n: i + 1, начало: r2(startOf(i)), длина: r2(len(c)), ...(c.speed ? { скорость: c.speed } : {}), ...(c.tr ? { переход: c.tr.kind } : {}), ...(c.volume != null ? { громкость: c.volume } : {}) })),
      субтитры: P.subs?.on ? ls.map((l) => [r2(l.start), r2(l.end), l.words.map((w) => w.text).join(" ")]) : "нет",
      титры: (() => { const R = resolveScene(P); return (P.scene?.elements || []).filter((e) => e.kind === "title").map((e) => { const r = R.els.get(e.id) || {}; return [r2(r.from || 0), r2(Math.min(r.to ?? 0, total())), e.style?.text || ""]; }); })(), эффекты: P.effects.map((f) => [r2(f.start), r2(f.end), f.v || f.kind]),
      маски: P.masks.map((m) => [r2(m.start), r2(m.end), m.shape]), цвет: P.look?.id || "нет", наезд: (P.cam || []).length ? "есть" : "нет",
    });
  }
  const pilotLists = () => ({ effects: EFFECTS.map(([k, n]) => [k, n]), variants: FX_VARIANTS.map((v) => v[0]), looks: LOOKS.map(([k, n]) => [k, n]),
    transitions: TRANSITIONS, subs: PRESETS.map((x) => x[0]), masks: MASK_SHAPES.filter(([k]) => k !== "none") });
  async function runPilot(acts) {
    const tot = () => total(), cl = (v, d) => clamp(v ?? d, 0, tot()), done = [], bad = [];
    const clip = (a) => P.clips[(a.index | 0) - 1];
    pause(); begin(); oneStep = 2;
    try {
      for (const a of acts) {
        const s0 = cl(a.start, t), e0 = Math.max(s0 + 0.1, cl(a.end, s0 + 2));
        switch (a.op) {
          case "seek": seek(s0); break;
          case "effect": { const [kind, pr] = fxSplit(a.name || ""); if (!EFFECTS.some((x) => x[0] === kind)) { bad.push(a.name); break; }
            P.effects.push({ id: uid(), kind, start: s0, end: a.end != null ? e0 : Math.min(tot(), s0 + (FX_LEN[kind] || 3)), amount: 1, ...pr, ...(a.name !== kind ? { v: a.name } : {}) }); done.push(fxName(kind, a.name)); break; }
          case "text": { const { x, y, ...st } = TEXT_DEFAULT; P.scene ||= { v: 1, elements: [], anims: [] }; P.scene.elements.push({ id: uid(), kind: "title", name: "Текст", top: true, box: { x: 0.5, y }, style: { ...st, text: a.text || "Текст" }, life: { from: { t: r2(s0) }, to: { t: r2(e0) } } }); loadFont(TEXT_DEFAULT.font); done.push("титр"); break; }
          case "look": { const L = LOOKS.find((x) => x[0] === a.name); if (!L) { bad.push(a.name); break; } const k = clamp(a.value ?? 1, 0, 1.5); P.look = { id: L[0], k }; P.grade = scaleLook(L[2], k); done.push("цвет «" + L[1] + "»"); break; }
          case "subs_style": { const pr = PRESETS.find((x) => x[0] === a.name); if (!pr || !P.subs) { bad.push(a.name || "субтитры"); break; } P.subs.style = { ...(P.subs.style || {}), ...pr[1] }; done.push("стиль «" + pr[0] + "»"); break; }
          case "cut_pauses": case "subtitles": {   // как «Быстро»: распознавание речи может занять время
            const keep = { ...Q }; Object.assign(Q, { cut: a.op === "cut_pauses", subs: a.op === "subtitles", voice: false, look: "none", ...(a.op === "subtitles" && PRESETS.some((x) => x[0] === a.name) ? { style: a.name } : {}) });
            oneStep = 0; try { await quickEdit(); } finally { Object.assign(Q, keep); oneStep = 2; }
            done.push(a.op === "cut_pauses" ? "паузы убраны" : "субтитры"); break; }
          case "speed": { const c = clip(a); if (!c || !(a.value > 0)) { bad.push("скорость"); break; } delete c.curve; c.speed = clamp(a.value, 0.1, 10); if (c.speed === 1) delete c.speed; done.push("скорость клипа " + a.index); break; }
          case "transition": { const c = clip(a); if (!c || !TRANSITIONS.some(([k]) => k === a.name)) { bad.push("переход"); break; } if (a.name === "none") delete c.tr; else c.tr = { kind: a.name, dur: 0.6 }; done.push("переход"); break; }
          case "split": seek(s0); split(); done.push("разрез"); break;
          case "delete_clip": { const c = clip(a); if (!c || P.clips.length < 2) { bad.push("удаление"); break; } detachClip(P, c.id); P.clips = P.clips.filter((x) => x !== c); done.push("клип удалён"); break; }
          case "volume": { const c = clip(a); if (!c || a.value == null) { bad.push("громкость"); break; } c.volume = clamp(a.value, 0, 2); done.push("громкость"); break; }
          case "mask": { if (!MASK_SHAPES.some(([k]) => k === a.name && k !== "none")) { bad.push(a.name); break; } newVMask(a.name, s0, e0, null); done.push("маска"); break; }
          case "zoom": { const z = clamp(a.value ?? 1.2, 1, 3); P.cam = [...(P.cam || []).filter((k) => k.t < s0 - 0.05 || k.t > e0 + 0.05), { t: r2(s0), scale: 1, x: 0, y: 0, rot: 0 }, { t: r2(e0), scale: z, x: 0, y: 0, rot: 0 }].sort((p, q) => p.t - q.t); done.push("наезд"); break; }
        }
      }
    } finally { oneStep = 0; }
    layout(); layoutFx(); layoutTexts(); layoutMasks(); relines(); draw(); save(); syncBar();
    return { done, bad };
  }
  async function sendPilot(text) {
    if (pilotBusy || !text.trim()) return;
    pilotLog.push({ role: "user", content: text.trim() }); pilotDraft = ""; pilotBusy = true; renderPanel();
    try {
      const hist = pilotLog.filter((m) => !m.err).slice(-12).map((m) => ({ role: m.role, content: m.role === "assistant" ? JSON.stringify({ say: m.content, actions: m.acts || [] }) : m.content }));
      const r = await askPilot(hist, pilotSummary(), pilotLists());
      const work = r.actions.filter((a) => a.op !== "open"), opens = r.actions.filter((a) => a.op === "open" && PANELS.includes(a.name)).map((a) => a.name);
      const res = work.length ? await runPilot(work) : { done: [], bad: [] };
      pilotLog.push({ role: "assistant", content: r.say, acts: r.actions, done: res.done, bad: res.bad, opens, undo: work.length > 0 });
    } catch (e) { pilotLog.push({ role: "assistant", content: e.message || String(e), err: true }); }
    pilotBusy = false; if (panel === "pilot") renderPanel();
  }

  async function quickEdit() {
    if (quickBusy) return;
    settings.set("quick", Q);
    try {
      pause();
      if (Q.cut || Q.subs) {
        quickBusy = "Распознаю речь…"; renderPanel();
        for (const k of new Set(P.clips.map((c) => c.media))) if (!(P.words[k] || []).length) { const w = await ensureWords(k, P.media[k].name); P.words[k] = JSON.parse(JSON.stringify(w)); }
      }
      begin();
      let removed = 0;
      if (Q.cut) removed = cutPauses(Q.gap);
      if (Q.subs && P.clips.some((c) => (P.words[c.media] || []).length)) { const pr = PRESETS.find((x) => x[0] === Q.style) || PRESETS[1]; P.subs = { on: true, style: { ...(P.subs?.style || {}), ...pr[1] } }; }
      if (Q.voice) P.voice = { ...VOICE_ON };
      if (Q.look && Q.look !== "none") { const L = LOOKS.find((x) => x[0] === Q.look); if (L) { P.look = { id: L[0], k: 1 }; P.grade = scaleLook(L[2], 1); } }
      quickBusy = "";
      layout(); seek(0); renderPanel(); save();
      toast(`Готово${Q.cut ? `: убрано ${removed.toFixed(1).replace(".", ",")} с пауз` : ""}. Отменить — стрелка вверху`, 5000);
    } catch (e) { quickBusy = ""; renderPanel(); toast(e.message, 6000); }
  }
  async function makeSubs() {
    if (making) return;
    making = true; renderPanel();
    try {
      const got = {};
      for (const k of new Set(P.clips.map((c) => c.media))) got[k] = await ensureWords(k, P.media[k].name);
      if (!Object.values(got).some((w) => w.length)) throw new Error("В этих видео не нашлось речи.");
      begin();
      Object.assign(P.words, JSON.parse(JSON.stringify(got)));
      P.subs = { on: true, style: { ...(P.subs?.style || PRESETS[1][1]) } };
      openSubsTab(0); relines(); draw(); save(); toast("Субтитры готовы. Выберите стиль");
    } catch (e) { toast(e.message, 6000); }
    making = false; renderPanel();
  }

  // ——— миниатюры на дорожке. Делаются по одной задаче за раз и только пока ролик не играет: второй декодер 4K иначе
  // отнимает видеоускоритель у превью. С тяжёлого оригинала (больше 1080p) — реже. Готовые — в память устройства
  // («ключ.th»): после перезапуска сразу, без декодирования.
  let thumbQ = Promise.resolve();
  function makeThumbs(key) {
    if (thumbs.has(key)) return;
    const list = []; thumbs.set(key, list);
    thumbQ = thumbQ.then(() => buildThumbs(key, list)).catch(() => {});
  }
  const calm = async () => { while (alive && playing) await new Promise((r) => setTimeout(r, 400)); await new Promise((r) => (window.requestIdleCallback || setTimeout)(r, { timeout: 400 })); };
  const thumbsShown = (key, list) => {
    paintClips(key); paintOvs(key);
    if (!P.thumb && P.clips[0]?.media === key && list[0]) { try { P.thumb = list[Math.min(1, list.length - 1)].c.toDataURL("image/jpeg", 0.7); save(); } catch {} }
  };
  async function buildThumbs(key, list) {
    const m = P.media[key];
    if (!m || !alive) return;
    const saved = await db.get("blobs", key + ".th").catch(() => null);
    if (saved && saved.length) {
      for (const { t: time, b } of saved) {
        const bm = await createImageBitmap(b), c = document.createElement("canvas");
        c.width = bm.width; c.height = bm.height; c.getContext("2d").drawImage(bm, 0, 0); bm.close?.();
        list.push({ t: time, c });
      }
      return thumbsShown(key, list);
    }
    await calm();
    const url = await mediaUrl(key);
    if (!url || !alive) return;
    const v = document.createElement("video");
    v.muted = true; v.playsInline = true; v.preload = "auto"; v.src = url;
    await new Promise((r) => { v.onloadeddata = r; v.onerror = r; });
    if (!v.videoWidth) return;
    const heavy = v.videoWidth * v.videoHeight > 2.2e6;
    const n = clamp(Math.ceil(m.dur / (heavy ? 4 : 2)), 1, heavy ? 16 : 40), th = 96, tw = Math.round(th * v.videoWidth / v.videoHeight);
    for (let i = 0; i < n && alive; i++) {
      await calm();
      const time = Math.min(m.dur - 0.05, (i + 0.5) * m.dur / n);
      await new Promise((r) => { v.onseeked = r; v.currentTime = time; setTimeout(r, 1500); });
      const c = document.createElement("canvas"); c.width = tw; c.height = th;
      c.getContext("2d").drawImage(v, 0, 0, tw, th);
      list.push({ t: time, c });
      if (i === 0 || i % 4 === 3 || i === n - 1) { paintClips(key); paintOvs(key); }
    }
    v.removeAttribute("src"); v.load();
    thumbsShown(key, list);
    if (alive && list.length === n) {
      const out = [];
      for (const { t: time, c } of list) out.push({ t: time, b: await new Promise((r) => c.toBlob(r, "image/jpeg", 0.75)) });
      db.put("blobs", out, key + ".th").catch(() => {});
    }
  }
  function paint(el, clip) {
    const cv = el.querySelector("canvas"), list = thumbs.get(clip.media) || [];
    const w = Math.min(8000, Math.max(1, Math.round(len(clip) * pps))), hh = 56;
    cv.width = w; cv.height = hh;
    if (!list.length) return;
    const g = cv.getContext("2d"), tw = Math.round(hh * list[0].c.width / list[0].c.height), k = w / (len(clip) * pps);
    for (let x = 0; x < w; x += tw) {
      const time = srcAt(clip, (x + tw / 2) / k / pps);
      let best = list[0];
      for (const th of list) if (Math.abs(th.t - time) < Math.abs(best.t - time)) best = th;
      g.drawImage(best.c, x, 0, tw, hh);
    }
  }
  function paintClips(key) { for (const el of track.querySelectorAll(".clip")) { const c = P.clips.find((x) => x.id === el.dataset.id); if (c && (!key || c.media === key)) paint(el, c); } }

  // ——— таймлайн
  function layout() {
    syncMaskClips();
    const tot = total();
    track.replaceChildren(...P.clips.map((c) => {
      const el = h("div.clip" + (c.id === sel ? ".sel" : "") + (vids.has(c.media) ? "" : ".missing") + (c.baked ? ".baked" : ""), { "data-id": c.id, style: { width: len(c) * pps + "px", marginRight: -ovl(P.clips.indexOf(c)) * pps + "px" } },
        h("canvas"), h("span.clip-len", {}, fmtTime(len(c), true)), c.grade ? h("span.clip-cc", { title: "Свой цвет" }, "◐") : null, interpFor(c, P, motions) !== "nearest" ? h("span.clip-sm", { title: "Плавные кадры в сборке: " + interpName(interpFor(c, P, motions)) }, "≋") : null, c.reverse ? h("span.clip-rv", { title: "Обратный ход" }, "⟲") : null, c.freeze != null ? h("span.clip-rv", { title: "Стоп-кадр" }, "❚❚") : null, c.stab && c.stab !== "off" ? h("span.clip-st", { title: "Стабилизация" }, "⌖") : null,
        ...(c.keys || []).map((k) => h("i.kf", { style: { left: clamp(outAt(c, k.src), 0, len(c)) * pps + "px" } })),
        vids.has(c.media) ? null : h("button.clip-note", { "data-restore": "1", onpointerdown: (e) => e.stopPropagation(), onclick: (e) => { e.stopPropagation(); openRestore(); } }, busyOf(c.media) ? "Восстанавливаю…" : "Нет файла · Восстановить"),
        h("div.grip.l", { "data-side": "l" }), h("div.grip.r", { "data-side": "r" }));
      paint(el, c);
      return el;
    }), h("button.tl-add", { onclick: addMedia, "aria-label": "Добавить видео" }, icon("plus", 22)));
    // линейка
    const step = [0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300].find((s) => s * pps >= 64) || 600;
    const marks = [];
    for (let s = 0; s <= tot + 1e-6; s += step) marks.push(h("span", { style: { left: s * pps + "px" } }, step < 1 ? fmtTime(s, true) : fmtTime(s)));
    ruler.replaceChildren(...marks); ruler.style.width = tot * pps + "px"; layoutMarkers();
    // значки переходов на стыках клипов
    let at = 0;
    const si = P.clips.findIndex((c) => c.id === sel);   // у выделенного клипа края тянутся — значки его стыков опускаем под полоску (не прячем)
    P.clips.forEach((c, i) => { at = startOf(i + 1) + ovl(i) / 2; if (i < P.clips.length - 1) { const on = c.tr && c.tr.kind !== "none";
      track.append(h("button.trb" + (on ? ".on" : "") + (trSel === c.id ? ".sel" : "") + (i === si || i === si - 1 ? ".low" : ""), { "data-id": c.id, "aria-label": "Переход", title: on ? "Переход между клипами — изменить" : "Добавить переход между клипами", style: { left: at * pps + "px" } }, icon("transition", 14))); } });
    relines(); layoutClouds(); layoutMasks(); layoutFx(); layoutOvs(); layoutSnds(); layoutTexts(); layoutScene(); layoutBusy(); syncBar();
  }
  function layoutBusy() {
    for (const el of track.querySelectorAll(".clip")) {
      const c = P.clips.find((x) => x.id === el.dataset.id), b = c && busyOf(c.media);
      let tag = el.querySelector(".clip-busy");
      if (!b) { tag && tag.remove(); continue; }
      if (!tag) el.append(tag = h("span.clip-busy"));
      tag.textContent = b.text + (b.p != null ? " " + Math.round(b.p * 100) + " %" : "…");
    }
  }
  function zoom(k) { pps = clamp(pps * k, 3, 240); layout(); tlSettle(); }
  // при воспроизведении таймлайн крутит сама программа; паузу ставит только палец (или колесо), а не запоздавшее
  // событие прокрутки от iPad — раньше из-за него воспроизведение само останавливалось и дёргалось
  let userAt = 0;
  for (const ev of ["touchstart", "touchmove", "pointerdown", "wheel"]) scroll.addEventListener(ev, () => { userAt = performance.now(); }, { passive: true });
  scroll.addEventListener("scroll", () => {
    if (drag) return;
    if (playing && (flow || performance.now() - userAt > 1200)) { if (flow && performance.now() - userAt < 300) pause(); return; }
    const ts = scroll.scrollLeft / pps;
    if (Math.abs(ts - t) * pps < 1.5) return;
    if (playing) pause();
    seek(ts, true);
    edgeApply(0);
  });
  // щипок двумя пальцами — масштаб дорожки
  let pinch = null;
  scroll.addEventListener("touchstart", (e) => { if (e.touches.length === 2) pinch = { d: Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY), pps }; }, { passive: true });
  scroll.addEventListener("touchmove", (e) => {
    if (pinch && e.touches.length === 2) {
      e.preventDefault();
      const d = Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY);
      pps = clamp(pinch.pps * d / pinch.d, 3, 240); layout(); tlSettle();
    } else if (drag) e.preventDefault();
  }, { passive: false });
  scroll.addEventListener("touchend", () => { pinch = null; }, { passive: true });
  // Ctrl (или ⌘) + колесо мыши — приблизить/отдалить дорожку; Shift + колесо — листать (это делает сам браузер).
  // На iPad Safari может не передать Ctrl в событии колеса — поэтому помним, что Ctrl зажат, по клавиатуре.
  let ctrlHeld = false;
  const kd = (e) => { if (e.key === "Control" || e.key === "Meta") ctrlHeld = true; }, ku = (e) => { if (e.key === "Control" || e.key === "Meta") ctrlHeld = false; };
  document.addEventListener("keydown", kd); document.addEventListener("keyup", ku); window.addEventListener("blur", () => { ctrlHeld = false; });
  const wheelZoom = (e) => {
    if (!(e.ctrlKey || e.metaKey || ctrlHeld)) return;
    e.preventDefault(); e.stopPropagation();
    const d = e.deltaY || e.deltaX; if (!d) return;
    zoom(Math.exp(-clamp(d * (e.deltaMode === 1 ? 16 : 1), -120, 120) * 0.004));   // плавно: колесо со щелчками и трекпад
  };
  ed.addEventListener("wheel", (e) => { if (e.target.closest && e.target.closest(".tl")) wheelZoom(e); }, { passive: false, capture: true });
  // щипок двумя пальцами на трекпаде iPad/Mac (Safari шлёт «gesture»-события) — тоже масштаб дорожки
  let gsc = 1;
  scroll.addEventListener("gesturestart", (e) => { e.preventDefault(); gsc = 1; }, { passive: false });
  scroll.addEventListener("gesturechange", (e) => { e.preventDefault(); if (e.scale > 0) { zoom(e.scale / gsc); gsc = e.scale; } }, { passive: false });

  // касания клипов: выбор, края (обрезка), долгое нажатие (перестановка)
  let drag = null, press = null;
  track.addEventListener("click", (e) => {
    const tb = e.target.closest(".trb");
    if (tb) { e.stopPropagation(); trSel = tb.dataset.id; pause(); const i = P.clips.findIndex((c) => c.id === trSel); seek(Math.max(0, startOf(i + 1) - 0.6)); panel = "transition"; renderPanel(); syncBar(); layout(); requestAnimationFrame(fit); return; }
    if (drag || track.dataset.justDragged) return;
    const el = e.target.closest(".clip");
    if (!el) return;
    if (sel === el.dataset.id) return unselect();
    selectClip(el.dataset.id);
  });
  scroll.addEventListener("click", (e) => { if (e.target === scroll || e.target === inner || e.target === track || e.target === ruler || e.target === subRow || e.target === cloudRow || e.target === fxRow || e.target === ovRow || e.target === sndRow || e.target === txtRow || e.target === scRow || e.target === scaRow) { if (msel.size && !mclick) { msel.clear(); markSel(); syncBar(); } if (sel) unselect(); } });
  track.addEventListener("pointerdown", (e) => {
    const el = e.target.closest(".clip");
    if (!el || e.button > 0) return;
    const clip = P.clips.find((c) => c.id === el.dataset.id), side = e.target.dataset.side;
    if (side && (clip.id === sel || e.pointerType === "mouse")) {   // мышью — край любого клипа
      e.preventDefault(); pause(); begin();
      if (lockedT("vid")) return toast("Дорожка видео закреплена (🔒 в «Дорожках»)");
      drag = { kind: "trim", side, clip, el, x: e.clientX, in0: clip.in, out0: clip.out, id: e.pointerId, t0: startOf(P.clips.indexOf(clip)), len0: len(clip) };
      track.setPointerCapture(e.pointerId);
      return;
    }
    // перестановка: пальцем — долгое нажатие (0,38 с), мышью — сразу, как в CapCut Pro (тянуть тело клипа)
    const startMove = () => {
      if (!press) return;
      if (lockedT("vid")) { press = null; return toast("Дорожка видео закреплена (🔒 в «Дорожках»)"); }
      pause(); begin();
      const rects = [...track.querySelectorAll(".clip")].map((c) => c.getBoundingClientRect());
      drag = { kind: "move", clip, el, x: press.x, id: press.id, rects, sl0: scroll.scrollLeft, from: P.clips.indexOf(clip), to: P.clips.indexOf(clip) };
      el.classList.add("lift"); track.classList.add("moving");
      try { track.setPointerCapture(press.id); } catch {}
      navigator.vibrate && navigator.vibrate(10);
      press = null;
    };
    press = { el, clip, x: e.clientX, y: e.clientY, id: e.pointerId, mouse: e.pointerType === "mouse", start: startMove, timer: e.pointerType === "mouse" ? 0 : setTimeout(startMove, 380) };
  });
  // пока клип поднят пальцем, дорожка не прокручивается (иначе iOS отменяет касание и перестановка срывается)
  track.addEventListener("touchmove", (e) => { if (drag && drag.kind === "move") e.preventDefault(); }, { passive: false });
  // клип у края дорожки — дорожка сама едет в ту сторону (длинный ролик)
  let edgeRaf = 0;
  const edgeScroll = () => {
    edgeRaf = 0; if (!drag || drag.kind !== "move" || drag.ex == null) return;
    const b = scroll.getBoundingClientRect(), z = 48, v = drag.ex < b.left + z ? -(b.left + z - drag.ex) : drag.ex > b.right - z ? drag.ex - (b.right - z) : 0;
    if (!v) return;
    scroll.scrollLeft += v * 0.35; moveTo(drag.ex); edgeRaf = requestAnimationFrame(edgeScroll);
  };
  function moveTo(cx) {
    const dx = cx - drag.x + (scroll.scrollLeft - drag.sl0);   // с учётом прокрутки дорожки
    drag.el.style.transform = `translateX(${dx}px) scale(1.04)`;
    const r = drag.rects, mid = r[drag.from].left + r[drag.from].width / 2 + dx;
    let to = 0;
    r.forEach((q, i) => { if (i !== drag.from && mid > q.left + q.width / 2) to = i < drag.from ? i + 1 : i; });
    if (!r.some((q, i) => i !== drag.from && mid > q.left + q.width / 2)) to = 0;
    drag.to = to;
    [...track.querySelectorAll(".clip")].forEach((c, i) => {
      if (i === drag.from) return;
      const w = r[drag.from].width + 2;
      c.style.transform = i > drag.from && i <= to ? `translateX(${-w}px)` : i < drag.from && i >= to ? `translateX(${w}px)` : "";
    });
  }
  track.addEventListener("pointermove", (e) => {
    if (press && press.mouse && Math.abs(e.clientX - press.x) > 4) press.start();   // мышью — тянуть сразу
    else if (press && Math.hypot(e.clientX - press.x, e.clientY - press.y) > 8) { clearTimeout(press.timer); press = null; }
    if (!drag || e.pointerId !== drag.id) return;
    const dx = e.clientX - drag.x;
    if (drag.kind === "trim") {
      const c = drag.clip, m = P.media[c.media] || { dur: c.out };
      if (drag.side === "l") c.in = clamp(drag.in0 + dx / pps * rateAt(c, 0), 0, c.out - MIN_LEN);
      else c.out = clamp(drag.out0 + dx / pps * rateAt(c, len(c)), c.in + MIN_LEN, m.dur);
      drag.el.style.width = len(c) * pps + "px";
      drag.el.querySelector(".clip-len").textContent = fmtTime(len(c), true);
      // показать кадр на краю, который двигаем
      t = drag.side === "l" ? drag.t0 : drag.t0 + len(c) - 0.03;
      const rec = vids.get(c.media);
      if (rec && rec.ok) rec.v.currentTime = drag.side === "l" ? c.in : c.out - 0.03;
      tAll.textContent = fmtTime(total()); draw();
    } else {
      drag.ex = e.clientX; moveTo(e.clientX);
      if (!edgeRaf) edgeRaf = requestAnimationFrame(edgeScroll);
    }
  });
  const endDrag = (e) => {
    if (press) { clearTimeout(press.timer); press = null; }
    if (!drag || (e.pointerId != null && e.pointerId !== drag.id)) return;
    const d = drag; drag = null;
    track.classList.remove("moving");
    if (d.kind === "trim") { track.dataset.justDragged = "1"; setTimeout(() => delete track.dataset.justDragged, 50); ripple(d.t0 + d.len0, len(d.clip) - d.len0); }   // не снимать выбор щелчком; объекты после клипа — следом
    if (d.kind === "move") {
      if (d.to !== d.from) { P.clips.splice(d.to, 0, P.clips.splice(d.from, 1)[0]); sel = d.clip.id; toast("Клип переставлен"); } else undo.pop();
      track.dataset.justDragged = "1"; setTimeout(() => delete track.dataset.justDragged, 50);
    }
    layout(); seek(d.kind === "trim" ? (d.side === "l" ? d.t0 : d.t0 + len(d.clip) - 0.03) : startOf(P.clips.indexOf(d.clip)));
    save();
  };
  track.addEventListener("pointerup", endDrag);
  track.addEventListener("pointercancel", endDrag);
  // правая кнопка мыши по клипу — меню дел с клипом (как в CapCut Pro / Resolve); долгое касание занято перестановкой
  track.addEventListener("contextmenu", (e) => {
    e.preventDefault();
    const el = e.target.closest(".clip"); if (!el || e.pointerType === "touch" || !matchMedia("(any-pointer: fine)").matches) return;
    const c = P.clips.find((x) => x.id === el.dataset.id); if (!c) return;
    const i = P.clips.indexOf(c), a = startOf(i), b = a + len(c), tx = clamp(a + (e.clientX - el.getBoundingClientRect().left) / pps, a + 0.02, b - 0.02);
    selectClip(c.id); seek(tx);
    ctxMenu(e.clientX, e.clientY, [["Разрезать здесь", "⌘B", () => split()], ["Копия", "⌘D", () => duplicate()], ["Стоп-кадр здесь", "", () => freezeHere()],
      [c.reverse ? "Снова вперёд" : "Наоборот", "", () => toggleReverse()], ["Звук отдельно", "", () => extractAudio()], ["В наложение", "", () => clipToOverlay()], ["Переставить левее", "", () => shiftClip(-1)], ["Переставить правее", "", () => shiftClip(1)], ["Скорость…", "", () => { if (panel !== "speed") openPanel("speed"); }],
      ["Кадр…", "", () => { if (panel !== "frame") openPanel("frame"); }], ["Цвет клипа…", "", () => { colorScope = 1; if (panel !== "color") openPanel("color"); else renderPanel(); }], null, ["Удалить", "Delete", () => remove(), true]]);
  });

  // ——— выбор клипа: внизу появляются его действия, открытая панель клипа сразу показывает его
  function selectClip(id) {
    clearObjSel(null); sel = id; trSel = null; pause();
    const i = P.clips.findIndex((c) => c.id === id), a = startOf(i), b = a + len(P.clips[i]);
    if (t < a || t >= b - 0.02) seek(a + Math.min(0.05, (b - a) / 2));   // линию — в начало клипа, чтобы видеть, что меняем
    if (panel && !CLIP_PANELS.has(panel) && panel !== "color") panel = null;
    if (panel === "transition") panel = null;
    renderPanel(); layout(); syncBar(); requestAnimationFrame(fit);
  }
  // какой объект выбран (его строка внизу): текст, наложение, звук, эффект, облако — пока открыта его панель или никакая
  function objKind() {
    const m = { text: txtSel, overlay: ovSel, sound: sndSel, fx: fxSel, cloud: cloudSel, mask: maskSel, scene: scSel };
    let k = panel && m[panel] ? panel : null;
    if (!panel) for (const q of ["text", "overlay", "sound", "fx", "cloud", "mask", "scene"]) if (m[q]) { k = q; break; }
    return k === "scene" && titleEl() ? "title" : k;
  }
  let objView = null;   // какая кнопка строки объекта сейчас открыта
  function clearObjSel(keep) {
    if (keep !== "text") txtSel = null; if (keep !== "overlay") ovSel = null; if (keep !== "sound") sndSel = null;
    if (keep !== "fx") fxSel = null; if (keep !== "cloud") cloudSel = null; if (keep !== "mask") maskSel = null; if (keep !== "scene") scSel = null; if (keep) sel = null;
  }
  function unselectObj() { clearObjSel(null); panel = null; objView = null; layoutTexts(); layoutOvs(); layoutSnds(); layoutFx(); layoutClouds(); layoutMasks(); layoutScene(); renderPanel(); syncBar(); requestAnimationFrame(fit); }
  function openObj(p, view) { objView = view || ({ sound: "s-vol", fx: "f-edit", cloud: "cl-edit" })[p]; if (panel !== p) { panel = p; requestAnimationFrame(fit); } renderPanel(); syncBar(); }
  function openTitle(i) { openSubsTab(i); openObj("scene", ["t-style", , "t-font", "t-color", "t-anim"][i]); }
  function openText(i) { openSubsTab(i); openObj("text", ["t-style", , "t-font", "t-color", "t-anim"][i]); }
  function openOv(i) { ovTab = i; openObj("overlay", ["o-view", "o-anim", "o-mask"][i]); }
  function toggleDuck() { const x = P.sounds.find((y) => y.id === sndSel); if (!x) return; begin(); x.duck = !x.duck; layoutSnds(); syncSnd(); renderPanel(); syncBar(); save(); toast(x.duck ? "Приглушается, когда говорят" : "Не приглушается"); }
  function unselect() {
    sel = null; trSel = null;
    if (CLIP_PANELS.has(panel)) panel = null;
    renderPanel(); layout(); syncBar(); requestAnimationFrame(fit);
  }
  function pickClip() { const c = locate(t)?.clip; if (c) selectClip(c.id); }
  function clipTransition() {
    let i = P.clips.findIndex((c) => c.id === sel);
    if (P.clips.length < 2) return toast("Переход нужен между двумя клипами — добавьте ещё видео");
    if (i === P.clips.length - 1) i--;   // у последнего клипа — стык слева
    trSel = P.clips[i].id; pause(); seek(Math.max(0, startOf(i + 1) - 0.6));
    panel = panel === "transition" ? null : "transition"; renderPanel(); syncBar(); layout(); requestAnimationFrame(fit);
  }
  // плитки эффектов: на каждой эффект сам играет на кадре этого видео (как плитки анимаций у субтитров)
  // плитки эффектов по группам: на каждой эффект сам играет на кадре этого видео (как плитки анимаций у субтитров)
  const stabBusy = new Set();   // движение камеры, которое уже ищем на устройстве и в MEGA

  // значок на видео: работает ли стабилизация в этом кадре (и «До» — пока держите «Сравнить»)
  function syncStabBadge(loc) {
    const c = loc && loc.clip, on = panel === "stab" && c && c.stab && c.stab !== "off";
    const st = on && stabCorr(stabSrc(c), c.stab, stabOpt(c));
    stabBadge.hidden = !(on || (panel === "stab" && stabCompare));
    if (stabBadge.hidden) return;
    const txt = stabCompare ? "До стабилизации" : st ? "Стабилизация ✓" : "Стабилизация: ждёт анализа";
    if (stabBadge.textContent !== txt) stabBadge.textContent = txt;
    stabBadge.classList.toggle("before", stabCompare); stabBadge.classList.toggle("wait", !stabCompare && !st);
  }
  // график пути кадра по клипу: серый — как снято (тряска), синий — после стабилизации; линия — где сейчас
  function drawStabGraph(cv, c, ts) {
    const st = c.stab && c.stab !== "off" && stabCorr(stabSrc(c), c.stab, stabOpt(c));
    const W = cv.width = cv.clientWidth * 2 || 600, H = cv.height = cv.clientHeight * 2 || 180, g = cv.getContext("2d");
    g.clearRect(0, 0, W, H);
    if (!st) return;
    const { X, S } = st.info, fps = st.fps, n = st.n, i0 = Math.max(0, Math.floor(c.in * fps)), i1 = Math.min(n - 1, Math.ceil(c.out * fps));
    if (i1 <= i0) return;
    const lane = (k, y0, hh, label) => {
      let lo = Infinity, hi = -Infinity;
      for (let i = i0; i <= i1; i++) { lo = Math.min(lo, X[k][i], S[k][i]); hi = Math.max(hi, X[k][i], S[k][i]); }
      const pad = Math.max(1e-6, (hi - lo) * 0.08), sx = (i) => ((i - i0) / (i1 - i0)) * W, sy = (v) => y0 + hh - ((v - lo + pad) / (hi - lo + 2 * pad)) * hh;
      const line = (A, col, wd) => { g.strokeStyle = col; g.lineWidth = wd; g.beginPath(); for (let i = i0; i <= i1; i++) { const x = sx(i), y = sy(A[i]); i === i0 ? g.moveTo(x, y) : g.lineTo(x, y); } g.stroke(); };
      line(X[k], "rgba(255,255,255,.45)", 2); line(S[k], "#0a84ff", 4);
      g.fillStyle = "rgba(255,255,255,.6)"; g.font = `${Math.round(H * 0.11)}px -apple-system, sans-serif`; g.fillText(label, 8, y0 + H * 0.12);
    };
    lane(0, 0, H / 2 - 4, "влево — вправо"); lane(1, H / 2 + 4, H / 2 - 4, "вверх — вниз");
    const x = ((ts * fps - i0) / (i1 - i0)) * W; g.fillStyle = "#ffd60a"; g.fillRect(x - 2, 0, 4, H);
  }
  // выбор точки — на весь экран (видео крупно, панели и дорожка спрятаны), «Отмена» — в углу видео
  function syncPick() {
    if (panel !== "stab") pickPoint = false;
    const on = pickPoint && panel === "stab";
    pickHint.hidden = !on; pickCancel.hidden = !on; pickSeek.hidden = !on; view.classList.toggle("picking", on);
    if (on) { const loc = locate(t); if (loc) { const a = startOf(loc.i); pickSeek.value = String(Math.round(((t - a) / Math.max(0.001, len(loc.clip))) * 1000)); } }
    if (ed.classList.contains("pickfull") !== on) { ed.classList.toggle("pickfull", on); requestAnimationFrame(() => { fit(); draw(); }); }
  }
  // откуда стабилизация: след выбранной точки (clip.track) или движение камеры
  const stabSrc = (c) => (c.track ? trackMotion(tracks.get(c.track.req), motions.get(c.media)) : motions.get(c.media)) || null;
  // точка превью (доли кадра на экране) → точка исходника (доли), с учётом кадра клипа и стабилизации — как FS_FRAME
  function viewToSrc(fr, sw, sh, o, vx, vy) {
    const f = { ...FRAME_DEFAULT, ...fr }, th = (-f.rot * Math.PI) / 180, S = Math.max(o.w / sw, o.h / sh) * (f.scale || 1);
    const px = vx * o.w - 0.5 * o.w - f.x * o.w, py = vy * o.h - 0.5 * o.h - f.y * o.h;
    let qx = (Math.cos(th) * px - Math.sin(th) * py) / S, qy = (Math.sin(th) * px + Math.cos(th) * py) / S;
    if (f.stab) { const [dx, dy, a, k] = f.stab; qx -= dx * sw; qy -= dy * sh; const ca = Math.cos(a), sa = Math.sin(a); [qx, qy] = [(ca * qx + sa * qy) / k, (-sa * qx + ca * qy) / k]; }
    return [qx / sw + 0.5, qy / sh + 0.5];
  }
  // обратно: точка исходника → точка превью (крестик выбранной точки)
  function srcToView(fr, sw, sh, o, sx, sy) {
    const f = { ...FRAME_DEFAULT, ...fr }, th = (-f.rot * Math.PI) / 180, S = Math.max(o.w / sw, o.h / sh) * (f.scale || 1);
    let qx = (sx - 0.5) * sw, qy = (sy - 0.5) * sh;
    if (f.stab) { const [dx, dy, a, k] = f.stab, ca = Math.cos(a), sa = Math.sin(a); [qx, qy] = [(ca * qx - sa * qy) * k + dx * sw, (sa * qx + ca * qy) * k + dy * sh]; }
    const px = (Math.cos(th) * qx + Math.sin(th) * qy) * S, py = (-Math.sin(th) * qx + Math.cos(th) * qy) * S;
    return [(px + 0.5 * o.w + f.x * o.w) / o.w, (py + 0.5 * o.h + f.y * o.h) / o.h];
  }
  async function pickTrackAt(vx, vy, size) {
    const loc = locate(t); pickPoint = false; syncPick(); if (!loc) return;
    const c = loc.clip, rec = vids.get(c.media), sw = rec?.w || P.media[c.media]?.w || 1080, sh = rec?.h || P.media[c.media]?.h || 1920;
    const st = c.stab && c.stab !== "off" && stabCorr(stabSrc(c), c.stab, stabOpt(c)), ts = srcAt(c, loc.local);
    const fr = { ...frameAt(c, loc.local), ...(st ? { stab: stabAt(st, ts) } : {}) };
    const [x, y] = viewToSrc(fr, sw, sh, out(), vx, vy);
    if (x < 0 || y < 0 || x > 1 || y > 1) return toast("Эта точка вне кадра клипа");
    sel = c.id; renderPanel();
    try {
      const sz = size || trackSize;
      const req = await requestTrack(c.media, P.media[c.media]?.name, { x, y, t: ts, size: sz });
      if (req && alive) { begin(); c.track = { req, x, y, t: ts, size: sz }; if (!c.stab || c.stab === "off") c.stab = "auto"; layout(); draw(); renderPanel(); save(); }
    } catch (e) { toast(e.message, 5000); if (alive) renderPanel(); }
  }
  let demoGl = null; const demoCv = document.createElement("canvas");
  let fxTab = "all", fxQuery = "";
  function fxTiles(list, cur, pick) {
    const o = out(), W = 120, H = Math.round(W * Math.min(1.25, o.h / o.w));
    const bg = newCv(240, Math.max(2, Math.round(240 * o.h / o.w))), bx = bg.getContext("2d");
    const gr = bx.createLinearGradient(0, 0, bg.width, bg.height); gr.addColorStop(0, "#3a6ea5"); gr.addColorStop(1, "#c86b3c");
    bx.fillStyle = gr; bx.fillRect(0, 0, bg.width, bg.height);
    if (P.clips.length) { draw(); try { bx.drawImage(canvas, 0, 0, bg.width, bg.height); } catch {} }   // кадр под линией (сразу после рисования)
    demoCv.width = W; demoCv.height = H; try { demoGl ||= createRenderer(demoCv); } catch { demoGl = null; }
    loadFont("Montserrat");
    const cvs = [], t0 = performance.now();
    // библиотека: вкладки-группы (как в CapCut), поиск, «★ Избранное», «Недавние»; у каждого эффекта — варианты (сила, частота)
    const full = [...list, ...FX_VARIANTS], byId = new Map(full.map((x) => [x[0], x]));
    const choose = (k) => { useRecent("fx", k); pick(k); };
    const tileOf = ([k, n]) => { const cv = h("canvas", { width: W, height: H }); cvs.push([cv, k]); return h("button" + (cur === k ? ".on" : ""), { "data-fx": k, "aria-label": n, onclick: () => choose(k) }, cv, h("span", {}, n), favStar("fx", k, () => renderPanel())); };
    const favs = favList("fx").filter((k) => byId.has(k)), recent = recentList("fx").filter((k) => byId.has(k)).slice(0, 8);
    const tabs = [["all", "Все"], ...(favs.length ? [["fav", "★ Избранное"]] : []), ...(recent.length ? [["recent", "Недавние"]] : []), ...FX_GROUPS.filter(([g]) => full.some((x) => x[2] === g)), ...(full.some((x) => !x[2]) ? [["under", "Под текст"]] : [])];
    if (!tabs.some(([g]) => g === fxTab)) fxTab = "all";
    const q = fxQuery.trim().toLowerCase();
    const shown = () => {
      if (q) return [["Найдено", full.filter((x) => x[1].toLowerCase().includes(q))]];
      if (fxTab === "fav") return [["★ Избранное", favs.map((k) => byId.get(k))]];
      if (fxTab === "recent") return [["Недавние", recent.map((k) => byId.get(k))]];
      if (fxTab === "under") return [["Под текст", full.filter((x) => !x[2])]];
      if (fxTab !== "all") return [[FX_GROUPS.find(([g]) => g === fxTab)[1], full.filter((x) => x[2] === fxTab)]];
      return [...(favs.length ? [["★ Избранное", favs.map((k) => byId.get(k))]] : []), ...(recent.length ? [["Недавние", recent.map((k) => byId.get(k))]] : []),
        ...FX_GROUPS.map(([g, gn]) => [gn, list.filter((x) => x[2] === g)]), ["Под текст", list.filter((x) => !x[2])]];   // «Все» — основные, варианты — во вкладке группы
    };
    const search = h("input.fx-search", { type: "search", placeholder: "Поиск эффекта (" + full.length + ")", value: fxQuery, oninput: (e) => { fxQuery = e.target.value; const p = e.target.selectionStart; renderPanel(); const i = side.querySelector(".fx-search"); if (i) { i.focus(); i.setSelectionRange(p, p); } } });
    const chips = h("div.fx-tabs", {}, tabs.map(([g, gn]) => h("button.chip" + (fxTab === g && !q ? ".on" : ""), { "data-fxtab": g, onclick: () => { fxTab = g; fxQuery = ""; renderPanel(); } }, gn)));
    const groups = shown().filter(([, l]) => l.length);
    const box = h("div.fx-groups", {}, search, chips, ...groups.flatMap(([gn, l]) => [h("div.sl-top.fx-gname", {}, gn + " · " + l.length), h("div.tiles.anim.fx-tiles", {}, l.map(tileOf))]),
      q && !groups.length ? h("p.hint.fx-none", {}, `Ничего не найдено по «${fxQuery.trim()}». Попробуйте другое слово: «размытие», «свет», «глитч», «тряска».`) : null);
    const cloud0 = [{ ...CLOUD_DEFAULT, start: 0, end: 1e9, y: 0.72 }];
    let odd = false;
    const frame = (now) => {
      if (!box.isConnected && now - t0 > 800) return;
      requestAnimationFrame(frame);
      if ((odd = !odd) || !box.isConnected) return;
      const sec = (now - t0) / 1000, top = side.getBoundingClientRect(), y0 = top.top - 50, y1 = top.bottom + 50;
      for (const [cv, k] of cvs) {
        const r = cv.getBoundingClientRect(); if (r.bottom < y0 || r.top > y1) continue;   // рисуем только видимые плитки
        const c = cv.getContext("2d");
        if (k === "cloud") { c.drawImage(bg, 0, (bg.height - bg.width * H / W) / 2, bg.width, bg.width * H / W, 0, 0, W, H); drawClouds(c, W, H, 1, cloud0); }
        else drawDemo(c, W, H, bg, k, sec % fxDemoLen(k), newCv, demoGl);
      }
    };
    requestAnimationFrame(frame);
    return box;
  }
  function pickOverlay() { pause(); openOverlayPicker({ onImage: addOverlayImage, onVideo: addOverlayVideo, onShape: addShape, shapes: SHAPES, onClip: (rec) => addClips([rec]) }); }
  // «Копия» выбранного текста, наложения, звука, облака, эффекта: встаёт сразу после него (или на свободный ряд)
  function copyObj() {
    if (/^(scene|title)$/.test(objKind()) && scSel) {
      begin(); const src = scSel, el0 = titleEl(); scSel = copyEl(P.scene, scSel, uid);
      if (el0) {   // титр, как в CapCut: копия — следом по времени, на том же месте
        const el = P.scene.elements.find((e) => e.id === scSel), B = lifeBars(P, 1e9), b0 = B.find((b) => b.id === src), b1 = B.find((b) => b.id === scSel);
        el.box = { ...el0.box }; if (b0 && b1) { const ln = b0.end - b0.start, st = Math.max(0, Math.min(b0.end, total() - ln)); b1.start = st; b1.end = st + ln; }
      }
      layoutScene(); draw(); syncBar(); renderPanel(); save(); toast("Копия"); return; }
    const kinds = { text: [P.texts, txtSel], overlay: [P.overlays, ovSel], sound: [P.sounds, sndSel], cloud: [P.clouds, cloudSel], fx: [P.effects, fxSel], mask: [P.masks, maskSel] };
    const kind = objKind() || panel, [list, id] = kinds[kind] || [];
    const o = list && list.find((x) => x.id === id); if (!o) return;
    begin(); pause();
    const b = JSON.parse(JSON.stringify(o)), ln = o.end - o.start, tot = total();
    b.id = uid(); b.start = Math.max(0, Math.min(o.end, tot - ln)); b.end = Math.min(tot, b.start + ln);
    if (kind === "text") { b.layer = freeTxtLayer(b.start, b.end); P.texts.push(b); txtSel = b.id; layoutTexts(); }
    else if (kind === "overlay") { b.layer = freeLayer(b.start, b.end); P.overlays.push(b); ovSel = b.id; loadOv(b); layoutOvs(); syncOv(); }
    else if (kind === "sound") { b.layer = freeSndLayer(b.start, b.end); P.sounds.push(b); sndSel = b.id; loadSnd(b); layoutSnds(); }
    else if (kind === "cloud") { P.clouds.push(b); cloudSel = b.id; layoutClouds(); }
    else if (kind === "mask") { P.masks.push(b); maskSel = b.id; layoutMasks(); }
    else { P.effects.push(b); fxSel = b.id; layoutFx(); }
    seek(b.start + Math.min(0.3, ln / 2)); draw(); renderPanel(); syncBar(); save();
    toast("Копия — сразу после");
  }
  function duplicate() {
    const i = P.clips.findIndex((c) => c.id === sel); if (i < 0) return;
    begin(); pause();
    const c = P.clips[i], b = JSON.parse(JSON.stringify(c)); b.id = uid(); delete b.tr;
    P.clips.splice(i + 1, 0, b); sel = b.id; layout(); seek(startOf(i + 1) + 0.05); save(); syncBar();
    toast("Копия — сразу после клипа");
  }

  // ключи наложения и текста: что видно сейчас и что править (есть ключи — правка ставит/меняет ключ в этом месте)
  const ovBase = (o) => ({ ...OV_DEFAULT, ...o });
  const ovNow = (o) => (o.keys?.length ? { ...ovBase(o), ...keyedAt(o.keys, t - o.start, OV_KEYS, ovBase(o)) } : ovBase(o));
  const ovEdit = (o) => (o.keys?.length ? addObjKey(o, t - o.start, OV_KEYS, ovBase(o)) : o);
  const txBase = (x) => normStyle({ ...TEXT_DEFAULT, ...x.style });
  const txNow = (x) => (x.keys?.length ? { ...txBase(x), ...keyedAt(x.keys, t - x.start, TXT_KEYS, txBase(x)) } : txBase(x));
  const txEdit = (x) => (x.keys?.length ? addObjKey(x, t - x.start, TXT_KEYS, txBase(x)) : (x.style ||= {}));
  // ——— ключи кнопками над таймлайном (у клипа под линией или выбранного)
  // куда ставится ключ: на выбранный объект дорожки (маска, звук, наложение, эффект, текст, облако), на выбранную строку
  // субтитров, и только если ничего такого не выбрано — на кадр клипа. Линия не на объекте — { miss } (ключ не ставится).
  const KEY_OBJ = { overlay: ["ov", () => P.overlays, () => ovSel], mask: ["mk", () => P.masks, () => maskSel], cloud: ["cl", () => P.clouds, () => cloudSel],
    sound: ["sn", () => P.sounds, () => sndSel], fx: ["fx", () => P.effects, () => fxSel], text: ["txt", () => P.texts, () => txtSel] };
  const KEY_NAME = { ov: "наложение", mk: "маску", cl: "облако", sn: "звук", fx: "эффект", txt: "текст", sub: "строку субтитров" };
  function keySpot() {
    const k0 = (panel && KEY_OBJ[panel] && KEY_OBJ[panel][2]() && panel) || objKind() || Object.keys(KEY_OBJ).find((k) => KEY_OBJ[k][2]());
    if (k0 && KEY_OBJ[k0]) {
      const [kind, list, id] = KEY_OBJ[k0], o = list().find((x) => x.id === id());
      if (o) return t >= o.start && t < o.end ? { kind, obj: o, tau: t - o.start } : { miss: kind };
    }
    if (panel === "subs" && P.subs && !subAll && !subWord && !subRowSel && selLines().length === 1) {   // одна строка субтитров: ключи места и размера
      const l = selLines()[0]; if (!(t >= l.start && t < l.end)) return { miss: "sub" };
      return { kind: "sub", obj: (P.words[l.key][l.i0].ls ||= {}), tau: t - l.start };
    }
    if (panel === "subs" && P.subs) return { miss: "suball" };   // «Все» — ключ ставится одной строке, не кадру клипа
    const c = target(); if (!c) return null;
    const i = P.clips.indexOf(c), local = t - startOf(i);
    if (local < -0.01 || local > len(c) + 0.01) return null;   // выбранный клип не под линией — не трогаем
    return { c, local: clamp(local, 0, len(c)) };
  }
  let hereKey = null;
  function syncKeys() {
    const k = keySpot(), add = acts.querySelector('[data-tool="key-add"]'), del = acts.querySelector('[data-tool="key-del"]');
    const scK = /^(scene|title)$/.test(objKind()) && scSel;   // графика: ключ в месте линии
    const here = scK ? (keysAt(P, scSel, t) ? "sc" : null) : k && !k.miss ? (k.obj ? objKeyAt(k.obj, k.tau) : keyAt(k.c, k.local)) : null;
    if (here !== hereKey) { const was = hereKey; hereKey = here; if (!playing && panel && (was || here)) renderPanel(); }   // линия встала на ◆ или ушла с него — панель показывает настройку ключа
    if (!add) return;
    add.disabled = scK ? false : !k || !!k.miss; del.disabled = !here;
  }
  function keyHere(on) {
    if (/^(scene|title)$/.test(objKind()) && scSel) {   // графика: ключи ◆ всех главных свойств (место, размер, поворот, прозрачность; у маски — и растушёвка)
      begin(); const n = on ? addKeys(P, scSel, t, uid) : delKeys(P, scSel, t);
      if (!n) { undo.pop(); return toast(on ? "Поставьте линию на выбранный элемент" : "Здесь нет ключа"); }
      layoutScene(); draw(); renderPanel(); syncBar(); save();
      return toast(on ? "Ключ ◆ здесь: переставьте линию и поправьте — встанет второй" : "Ключ убран");
    }
    const k = keySpot(); if (!k) return toast("Поставьте линию на клип или выберите объект на дорожке");
    if (k.miss === "suball") return toast("Ключ ◆ ставится одной строке: «Выбранные» → нажмите строку");
    if (k.miss) return toast("Поставьте линию на выбранн" + (k.miss === "mk" ? "ую" : "ый") + " " + KEY_NAME[k.miss]);
    if (k.obj) {   // наложение или текст
      const have = objKeyAt(k.obj, k.tau);
      if (on && have) return toast("Здесь уже есть ключ");
      if (!on && !have) return toast("Здесь нет ключа — поставьте линию на ◆");
      begin(); pause();
      if (on) {
        if (k.kind === "ov") addObjKey(k.obj, k.tau, OV_KEYS, ovBase(k.obj));
        else if (k.kind === "cl") addObjKey(k.obj, k.tau, CLOUD_KEYS, clNow(k.obj));
        else if (k.kind === "mk") addObjKey(k.obj, k.tau, MASKT_KEYS, mkNow(k.obj));
        else if (k.kind === "sn") addObjKey(k.obj, k.tau, SND_KEYS, { volume: sndVol(k.obj) });
        else if (k.kind === "fx") addObjKey(k.obj, k.tau, FX_KEYS, { amount: k.obj.amount ?? 1, x: k.obj.x ?? 0.5, y: k.obj.y ?? 0.55 });
        else if (k.kind === "sub") addObjKey(k.obj, k.tau, TXT_KEYS, normStyle({ ...(P.subs.style || {}), ...k.obj }));
        else addObjKey(k.obj, k.tau, TXT_KEYS, txBase(k.obj));
        toast(k.kind === "sn" ? "Ключ громкости поставлен. Переставьте линию и поменяйте громкость — появится второй" : k.kind === "fx" ? "Ключ эффекта поставлен. Переставьте линию и поменяйте «Силу» — появится второй" : "Ключ поставлен на " + (KEY_NAME[k.kind] || "объект") + ". Переставьте линию и поменяйте — появится второй");
      }
      else { k.obj.keys = k.obj.keys.filter((x) => x !== have); if (!k.obj.keys.length) delete k.obj.keys; }
      if (k.kind === "ov") layoutOvs(); else if (k.kind === "cl") layoutClouds(); else if (k.kind === "mk") layoutMasks(); else if (k.kind === "sn") { layoutSnds(); syncSnd(); } else if (k.kind === "fx") layoutFx(); else if (k.kind === "sub") relines(); else { layoutTexts(); relines(); }
      renderPanel(); draw(); save(); syncKeys();
      return;
    }
    const have = keyAt(k.c, k.local);
    if (on && have) return toast("Здесь уже есть ключ");
    if (!on && !have) return toast("Здесь нет ключа — поставьте линию на ◆");
    begin(); pause();
    if (on) { k.c.frame ||= { ...FRAME_DEFAULT }; addKey(k.c, k.local); toast("Ключ поставлен. Переставьте линию и поменяйте кадр — появится второй"); }
    else { k.c.keys = k.c.keys.filter((x) => x !== have); if (!k.c.keys.length) delete k.c.keys; }
    layout(); if (panel === "frame") renderPanel(); draw(); save(); syncKeys();
  }

  // ——— действия
  const interpOf = (c) => c.interp || (c.smooth ? "flow" : "auto");   // выбранное в «Обработке кадров» («Авто» по умолчанию)
  const mediaFps = (k) => mfpsOf(P, motions, k);   // частота съёмки оригинала (копия всегда 30 к/с)
  const filmFps = () => ffpsOf(P, motions);       // частота ролика: задана или как у первого клипа
  // стоп-кадр: кадр под линией стоит 1 с (дальше клип продолжается), звука нет — как Frame Hold в Premiere
  // «Наоборот» из строки клипа (как Reverse в CapCut): в превью — по кадрам без звука, в готовом — плавно
  function toggleReverse() {
    const c = P.clips.find((x) => x.id === sel); if (!c) return;
    begin(); if (c.reverse) delete c.reverse; else c.reverse = true; layout(); draw(); if (panel === "speed") renderPanel(); syncBar(); save();
    toast(c.reverse ? "Клип наоборот. В превью — по кадрам без звука, в готовом видео — плавно" : "Клип снова вперёд");
  }
  function freezeHere() {
    const loc = locate(t); if (!loc) return;
    const c = loc.clip, ts = srcAt(c, loc.local);
    const fz = { id: uid(), media: c.media, in: ts, out: ts + 1, freeze: ts, ...(c.frame ? { frame: { ...c.frame } } : {}), ...(c.grade ? { grade: JSON.parse(JSON.stringify(c.grade)) } : {}) };
    let at;
    if (loc.local > MIN_LEN && len(c) - loc.local > MIN_LEN) { split(); at = loc.i + 1; }
    else { begin(); pause(); at = loc.local <= MIN_LEN ? loc.i : loc.i + 1; }
    P.clips.splice(at, 0, fz); sel = fz.id; layout(); seek(startOf(at) + 0.01); renderPanel(); syncBar(); save();
    toast("Стоп-кадр 1 с — тяните край клипа, чтобы изменить длину");
  }
  function split() {
    if (objKind() === "sound") return splitSound();
    const loc = locate(t);
    if (!loc || loc.local < MIN_LEN || len(loc.clip) - loc.local < MIN_LEN) return toast("Поставьте линию туда, где нужно разрезать");
    begin(); pause();
    const c = loc.clip, cut = srcAt(c, loc.local);
    const b = { ...c, id: uid(), in: cut, frame: c.frame && { ...c.frame }, ...(c.grade ? { grade: JSON.parse(JSON.stringify(c.grade)) } : {}), ...(c.mask ? { mask: { ...c.mask } } : {}) };
    if (c.freeze != null) { c.out = c.in + loc.local; b.in = c.out; }   // стоп-кадр: две части того же кадра
    else if (c.reverse) { b.in = c.in; b.out = cut; c.in = cut; }      // обратный ход: сначала идёт конец исходника
    else {
      if (c.curve) { const [ca, cb] = splitCurve(c.curve, (cut - c.in) / (c.out - c.in)); c.curve = ca; b.curve = cb; }   // кривая делится вместе с клипом
      splitKeys(c, b, cut);
      c.out = cut;
    }
    delete c.tr;   // стык справа (и его переход) теперь у правой половины
    P.clips.splice(loc.i + 1, 0, b);
    sel = b.id; layout(); seek(t); save();
  }
  function remove() {
    if (msel.size > 1) return removeMany();
    const ok = objKind();
    if (ok === "overlay") return removeOverlay();
    if (ok === "sound") return removeSound();
    if (ok === "text") return removeText();
    if (ok === "cloud") return removeCloud();
    if (ok === "fx") return removeFx();
    if (ok === "mask") return removeMask();
    if (ok === "scene" || ok === "title") return removeSceneEl();
    const i = P.clips.findIndex((c) => c.id === sel);
    if (i < 0) return;
    begin(); pause();
    const at = startOf(i), ln = len(P.clips[i]);
    detachClip(P, P.clips[i].id); P.clips.splice(i, 1); sel = null;
    ripple(at + ln, -ln);
    layout(); seek(Math.min(at, total())); save();
    toast("Удалено. Вернуть — стрелка «Отменить» вверху");
  }
  // переставить выбранный клип на одно место влево/вправо (меню клипа, «⋯» на iPhone, поиск) — без перетаскивания
  function shiftClip(d) {
    const i = P.clips.findIndex((c) => c.id === sel), j = i + d; if (i < 0) return toast("Выберите клип");
    if (j < 0 || j >= P.clips.length) return toast(d < 0 ? "Клип уже первый" : "Клип уже последний");
    if (lockedT("vid")) return toast("Дорожка видео закреплена (🔒 в «Дорожках»)");
    begin(); pause(); const [c] = P.clips.splice(i, 1); P.clips.splice(j, 0, c); sel = c.id;
    layout(); seek(startOf(j)); save(); toast(d < 0 ? "Клип левее" : "Клип правее");
  }
  // «В наложение» (как Switch to overlay в CapCut): клип уходит с основной дорожки на слой поверх — видео графики сцены.
  // Если это копия соседнего клипа слева (то же видео, тот же отрезок) — наложение встаёт ровно поверх оригинала
  // (обычный приём: копия → в наложение → маска/кадр); иначе — на то же место, где был клип. Дорожка смыкается.
  // короткая подсказка при первом использовании (один раз на устройстве)
  function tip(key, text) { const s = settings.get("tips") || {}; if (s[key]) return; s[key] = 1; settings.set("tips", s); setTimeout(() => toast(text, 7000), 5200); }
  // ——— «Убрать предмет» (камера неподвижна): закрасить предмет кистью или рамкой на кадре → сборщик (LaMa) дорисовывает
  // этот кадр → заплатка на весь клип, до цвета, под человеком (если он вырезан). Камера двигалась — предупредить честно.
  let erasing = null;
  function startErase() {
    let c = P.clips.find((x) => x.id === sel); const loc = locate(t);
    if (!c) c = loc && loc.clip; if (!c) return toast("Выберите клип");
    pause();
    if (!loc || loc.clip !== c) { sel = c.id; seek(startOf(P.clips.indexOf(c)) + Math.min(len(c) / 2, 0.5)); }
    erasing = { id: c.id, tool: "brush", size: 0.06, any: false };
    paintCv.width = over.width; paintCv.height = over.height; paintCv.getContext("2d").clearRect(0, 0, paintCv.width, paintCv.height); paintCv.hidden = false;
    paintCv.style.opacity = "0.55";
    openPanel("erase");
    tip("erase", "Закрасьте предмет пальцем. Лучше всего — снято со штатива: одна заплатка на весь клип.");
  }
  function stopErase() { erasing = null; paintCv.hidden = true; }
  // ——— «лук»: соседний клип (его последний или первый кадр, в его кадрировании) полупрозрачно поверх — совместить две сцены
  let onion = null;   // { id, side: -1 | 1, a, img, nid, sw, sh }
  function stopOnion() { onion = null; onionCv.hidden = true; }
  async function showOnion(c, side, a) {
    const i = P.clips.indexOf(c), n = P.clips[i + side];
    if (!n) { stopOnion(); return toast(side < 0 ? "Перед этим клипом ничего нет" : "После этого клипа ничего нет"); }
    const keep = onion?.nid === n.id && onion.img ? onion.img : null;
    onion = { id: c.id, side, a, img: keep, nid: n.id };
    if (!keep) {
      const url = await mediaUrl(n.media); if (!url || onion?.nid !== n.id) return;
      const v = h("video", { muted: true, playsInline: true, preload: "auto", crossOrigin: "anonymous" }); v.muted = true; v.src = url;
      await new Promise((r) => { v.addEventListener("loadeddata", r, { once: true }); v.addEventListener("error", r, { once: true }); setTimeout(r, 8000); });
      const local = side < 0 ? Math.max(0, len(n) - 0.04) : 0.02;
      await new Promise((r) => { v.addEventListener("seeked", r, { once: true }); v.currentTime = Math.max(0, srcAt(n, local)); setTimeout(r, 4000); });
      if (onion?.nid !== n.id || !v.videoWidth) return;
      const im = h("canvas"); im.width = v.videoWidth; im.height = v.videoHeight; im.getContext("2d").drawImage(v, 0, 0);
      onion.img = im; onion.local = local; v.removeAttribute("src"); v.load();
    }
    paintOnion();
  }
  // строка «Лук» в панели «Кадр»: соседний кадр полупрозрачно — подогнать место и размер, чтобы сцены совпали
  // «Где»: эффект по точкам кадра — на весь кадр, только на фон или только на человека (по маске человека; превью = сборщик)
  function fxOnlyRow(f, ch) {
    if (!PFX.includes(f.kind === "backdrop" ? "blur" : f.kind) || f.kind === "trail") return [];
    const set = (v) => ch(() => {
      if (v) f.only = v; else delete f.only;
      if (!v) return;
      tip("fxonly", "Человек находится сам (сборщик считает маску 1–3 мин). Вырезанные люди из «Графики» — тоже человек.");
      P.clips.forEach((c, i) => { if (f.start < startOf(i) + len(c) && f.end > startOf(i)) { const rs = [[+Math.min(c.in, c.out).toFixed(2), +Math.max(c.in, c.out).toFixed(2)]]; if (!matteOk(c.media, rs) && !matteBusy(c.media)) ensureMatte(c.media, rs); } });
    });
    const cur = f.only || "";
    return [h("div.sl-top", {}, "Где"), h("div.seg", { "data-fx-only": "1" }, [["", "Весь кадр"], ["bg", "Только фон"], ["person", "Только человек"]].map(([k, n]) =>
      h("button" + (cur === k ? ".on" : ""), { "data-only": k, onclick: () => set(k) }, n)))];
  }
  function onionBox(c) {
    const i = P.clips.indexOf(c); if (i < 0 || P.clips.length < 2) return [];
    const on = onion?.id === c.id ? onion.side : 0, a = onion?.a ?? 0.5;
    const set = (side) => { if (on === side) { stopOnion(); renderPanel(); return; } tip("onion", "«Лук» виден только здесь, в готовое видео не попадает. Двигайте и меняйте размер клипа, пока сцены не совпадут."); showOnion(c, side, a).then(renderPanel); };
    return [h("div.sl-top.strong", {}, "Совместить с соседним (лук)"),
      h("div.seg", { "data-onion": "1" },
        h("button" + (on === -1 ? ".on" : ""), { "data-onion-side": "-1", disabled: i === 0, onclick: () => set(-1) }, "‹ Предыдущий"),
        h("button" + (on === 1 ? ".on" : ""), { "data-onion-side": "1", disabled: i === P.clips.length - 1, onclick: () => set(1) }, "Следующий ›")),
      on ? h("label.sl-top", {}, "Насколько виден", h("input", { type: "range", min: 0.1, max: 0.9, step: 0.05, value: a, "aria-label": "Насколько виден лук",   // не правка проекта: без отмены и сохранения
        oninput: (e) => { if (onion) { onion.a = +e.target.value; paintOnion(); } } })) : null];
  }
  function paintOnion() {
    const n = P.clips.find((x) => x.id === onion?.nid);
    if (!onion?.img || !n || panel !== "frame" || target()?.id !== onion.id) { onionCv.hidden = true; return; }
    onionCv.width = over.width; onionCv.height = over.height; onionCv.hidden = false;
    const x = onionCv.getContext("2d"), W = onionCv.width, H = onionCv.height, im = onion.img, sw = im.width, sh = im.height;
    const fr = frameAt(n, onion.local ?? 0), m = (u, v) => srcToView(fr, sw, sh, out(), u, v);
    const [ex, ey] = m(0, 0), [ax, ay] = m(1, 0), [bx, by] = m(0, 1);
    x.setTransform(1, 0, 0, 1, 0, 0); x.clearRect(0, 0, W, H); x.globalAlpha = onion.a;
    x.setTransform(((ax - ex) * W) / sw, ((ay - ey) * H) / sw, ((bx - ex) * W) / sh, ((by - ey) * H) / sh, ex * W, ey * H);
    x.drawImage(im, 0, 0); x.setTransform(1, 0, 0, 1, 0, 0);
  }
  {
    let p0 = null, snapImg = null;
    const pt = (e) => { const r = paintCv.getBoundingClientRect(); return [(e.clientX - r.left) * paintCv.width / r.width, (e.clientY - r.top) * paintCv.height / r.height]; };
    const g = () => paintCv.getContext("2d");
    paintCv.addEventListener("pointerdown", (e) => {
      if (!erasing) return; e.preventDefault(); paintCv.setPointerCapture(e.pointerId);
      p0 = pt(e); const x = g(); x.fillStyle = x.strokeStyle = "#ff3b30"; x.lineCap = x.lineJoin = "round"; x.lineWidth = erasing.size * paintCv.width;
      if (erasing.tool === "rect") snapImg = x.getImageData(0, 0, paintCv.width, paintCv.height);
      else { x.beginPath(); x.arc(p0[0], p0[1], x.lineWidth / 2, 0, 7); x.fill(); }
      erasing.any = true;
    });
    paintCv.addEventListener("pointermove", (e) => {
      if (!erasing || !p0) return; const p = pt(e), x = g();
      if (erasing.tool === "rect") { x.putImageData(snapImg, 0, 0); x.fillRect(Math.min(p0[0], p[0]), Math.min(p0[1], p[1]), Math.abs(p[0] - p0[0]), Math.abs(p[1] - p0[1])); }
      else { x.beginPath(); x.moveTo(p0[0], p0[1]); x.lineTo(p[0], p[1]); x.stroke(); p0 = p; }
    });
    const up = () => { p0 = null; snapImg = null; };
    paintCv.addEventListener("pointerup", up); paintCv.addEventListener("pointercancel", up);
  }
  // закрашенное на экране → маска в точках исходника (обратным преобразованием кадра клипа), длинная сторона 512
  function eraseMask(c, local) {
    const rec = vids.get(c.media), sw = rec?.w || P.media[c.media]?.w || 1080, sh = rec?.h || P.media[c.media]?.h || 1920, o = out();
    let fr = frameAt(c, local); if (c.flipH || c.flipV) fr = { ...fr, fh: !!c.flipH, fv: !!c.flipV };
    const s2v = (x, y) => srcToView(fr, sw, sh, o, fr.fh ? 1 - x : x, fr.fv ? 1 - y : y);
    const [x0, y0] = s2v(0, 0), [x1, y1] = s2v(1, 0), [x2, y2] = s2v(0, 1), a = x1 - x0, b = y1 - y0, cc = x2 - x0, d = y2 - y0, det = a * d - b * cc;
    const ia = d / det, ib = -b / det, ic = -cc / det, id = a / det, ie = -(ia * x0 + ic * y0), iff = -(ib * x0 + id * y0);   // кадр → исходник (доли)
    const k = 512 / Math.max(sw, sh), mw = Math.max(8, Math.round(sw * k)), mh = Math.max(8, Math.round(sh * k)), W = paintCv.width, H = paintCv.height;
    const m = document.createElement("canvas"); m.width = mw; m.height = mh; const x = m.getContext("2d");
    x.setTransform(mw * ia / W, mh * ib / W, mw * ic / H, mh * id / H, mw * ie, mh * iff); x.drawImage(paintCv, 0, 0);
    const im = x.getImageData(0, 0, mw, mh); let n = 0;
    for (let i = 0; i < im.data.length; i += 4) { const on = im.data[i + 3] > 40; n += on; im.data[i] = im.data[i + 1] = im.data[i + 2] = on ? 255 : 0; im.data[i + 3] = 255; }
    x.setTransform(1, 0, 0, 1, 0, 0); x.putImageData(im, 0, 0);
    return { canvas: m, n };
  }
  async function finishErase() {
    const c = P.clips.find((x) => x.id === erasing?.id); if (!c) return stopErase();
    const loc = locate(t), local = loc && loc.clip === c ? loc.local : Math.min(len(c) / 2, 0.5);
    const { canvas: m, n } = eraseMask(c, local);
    if (n < 4) return toast("Закрасьте предмет на кадре (пальцем или рамкой)");
    const blob = await new Promise((r) => m.toBlob(r, "image/png")), job = { t: +srcAt(c, local).toFixed(3), from: +Math.min(c.in, c.out).toFixed(3), to: +Math.max(c.in, c.out).toFixed(3) };
    stopErase(); renderPanel();
    toast("Сборщик убирает предмет — около минуты. Можно работать дальше.", 5000);
    try {
      const r = await requestErase(c.media, P.media[c.media]?.name, job, blob); if (!r || !alive) return;
      begin(); (c.erase ||= []).push({ id: uid(), file: r.file, x: +r.x.toFixed(5), y: +r.y.toFixed(5), w: +r.w.toFixed(5), h: +r.h.toFixed(5), t: job.t, moving: r.moving, model: r.model });
      draw(); renderPanel(); save();
      toast(r.moving > 0.03 ? "Предмет убран, но камера двигалась — заплатка может «плыть». Лучше всего — со штатива." : "Предмет убран на весь клип" + (r.model === "lama" ? "" : " (простая дорисовка — нейросеть не загрузилась)"), 6000);
    } catch (e) { if (alive) toast(e.message, 5000); }
  }
  // «Выровнять свет»: сборщик меряет копию (worker/light.py) — множители по времени файла; клип включает их (сила 0…1)
  async function measureLight(c) {
    if (busyOf(c.media)?.text === "Выравниваю свет") return;
    try {
      const pr = requestLight(c.media, P.media[c.media]?.name);
      setTimeout(() => { if (alive && panel === "light") renderPanel(); }, 60);   // кнопка сразу показывает «меряет…», без второго нажатия
      const d = await pr; if (!d || !alive) return;
      begin(); (P.lights ||= {})[c.media] = d; for (const x of P.clips) if (x.media === c.media && x.id === c.id) x.light = 1;
      draw(); renderPanel(); save();
      const g = d.g.flat(), lo = Math.min(...g), hi = Math.max(...g);
      toast(hi - lo < 0.06 ? "Свет и так ровный — поправка почти не нужна" : `Свет выровнен: поправка от ×${lo.toFixed(2)} до ×${hi.toFixed(2)}`, 4000);
    } catch (e) { if (alive) toast(e.message, 5000); }
  }
  // ——— Человек и фон (docs/PERSON-PLAN.md) ———
  // маска человека файла k на секундах rs (job person у сборщика; уже посчитанное — не заново)
  async function ensureMatte(k, rs) {
    const name = P.media[k]?.name;
    let pm = await personOf(k, name, () => alive && draw()).catch(() => null);
    if (pm && covered(pm, rs)) return pm;
    const need = [...(pm ? pm.ranges : []), ...rs, ...matteNeeds(k)];
    try { pm = await requestPerson(k, name, need, () => alive && draw()); if (pm) { persons.set(k, pm); draw(); } } catch (e) { if (alive) toast(e.message, 5000); }
    if (alive) { draw(); renderPanel(); }
    return pm;
  }
  // где ещё в проекте нужна маска этого файла: вырезанные люди и «Размыть фон»
  function matteNeeds(k) {
    const r = [];
    for (const e of P.scene?.elements || []) if (e.kind === "video" && e.style?.cut && e.style.src === k) { const x = sceneEnv().res.els.get(e.id); if (x && x.from != null) r.push([+(e.style.from || 0).toFixed(2), +((e.style.from || 0) + Math.min(x.to, total()) - x.from).toFixed(2)]); }
    P.clips.forEach((c, i) => { if (c.media === k && !pbgOn(c.pbg) && (P.effects || []).some((f) => f.only && f.start < startOf(i) + len(c) && f.end > startOf(i))) r.push([+Math.min(c.in, c.out).toFixed(2), +Math.max(c.in, c.out).toFixed(2)]); });   // эффект «только фон / человек»
    for (const c of P.clips) if (c.media === k && pbgOn(c.pbg)) r.push([+Math.min(c.in, c.out).toFixed(2), +Math.max(c.in, c.out).toFixed(2)]);
    return r;
  }
  const matteBusy = (k) => busyOf(k)?.text === "Вырезаю человека";
  const matteOk = (k, rs) => { const pm = persons.get(k); return !!pm && covered(pm, rs); };
  // «Вырезать человека»: человек этого клипа — слоем поверх (графика «видео» со style.cut: двигать, ключи ◆, анимации,
  // прозрачность — как у любой графики). Слой — часть видео (до цвета), поэтому фон под ним можно заменить другим клипом.
  function cutPerson(c = P.clips.find((x) => x.id === sel), quiet = false) {
    if (!c) { const loc = locate(t); c = loc && loc.clip; }
    if (!c) return toast("Выберите клип с человеком");
    const m = P.media[c.media]; if (!m || !m.w || !m.h) return toast("Видео клипа ещё не готово — попробуйте, когда загрузится");
    const slow = (c.speed && c.speed !== 1) || c.curve || c.reverse || c.freeze != null;
    if (!quiet) { begin(); pause(); }
    const fr = { ...FRAME_DEFAULT, ...(c.frame || {}) }, id = uid();
    const el = { id, kind: "video", name: "Человек", life: { from: { c: c.id }, to: { c: c.id, edge: "end" } }, box: { x: +(0.5 + (fr.x || 0)).toFixed(4), y: +(0.5 + (fr.y || 0)).toFixed(4), w: 1, h: 1 },
      style: { src: c.media, from: +Math.min(c.in, c.out).toFixed(3), fit: "cover", cut: "person", volume: 0, ...(fr.scale !== 1 ? { scale: fr.scale } : {}), ...(fr.rot ? { rot: fr.rot } : {}) } };
    P.scene ||= { v: 1, elements: [], anims: [] }; (P.scene.elements ||= []).push(el); P.scene.anims ||= [];
    scSel = id; scKey = null; layout(); draw(); save();
    ensureMatte(c.media, [[+Math.min(c.in, c.out).toFixed(2), +Math.max(c.in, c.out).toFixed(2)]]);
    if (!quiet) { tip("cutout", "Человек — отдельным слоем поверх клипа. Под ним можно «Заменить» фон другим клипом; двигайте, ◆ — ключи, «Анимация» — «Упасть вниз».");
      toast(slow ? "Человек вырезан. Скорость/обратный ход клипа у слоя — обычные." : (matteOk(c.media, [[c.in, c.out]]) ? "Человек вырезан — слой поверх клипа" : "Вырезаю человека у сборщика — пару минут на минуту видео; пока слой — весь кадр"), 5000);
      renderPanel(); }
    return el;
  }
  // «Смена фона на ударе» (как в образце): разрезать клип в месте линии (рядом удар «Ритма» — на нём), из правой части —
  // вырезать человека, затем «Заменить» фон под ним другим клипом. Одна отмена.
  function bgSwap() {
    pause();
    const beats = (P.sounds || []).flatMap(sndBeats), near = beats.reduce((b, x) => (Math.abs(x - t) < Math.abs(b - t) ? x : b), Infinity);
    if (Math.abs(near - t) < 0.35) seek(near);
    const loc = locate(t); if (!loc) return toast("Поставьте линию на клип с человеком — там, где меняется фон");
    oneStep = 0; begin(); oneStep = 2;
    try {
      let c = loc.clip;
      if (loc.local >= MIN_LEN && len(c) - loc.local >= MIN_LEN) { split(); c = P.clips[P.clips.indexOf(loc.clip) + 1] || c; }
      sel = c.id; cutPerson(c, true);
    } finally { oneStep = 0; }
    toast(Math.abs(near - t) < 0.01 ? "Разрезал на ударе. Выберите новый фон" : "Разрезал по линии. Выберите новый фон", 4000);
    replaceClip();
  }
  function clipToOverlay() {
    const i = P.clips.findIndex((c) => c.id === sel); if (i < 0) return toast("Выберите клип на дорожке");
    if (P.clips.length < 2) return toast("Это единственный клип: сначала добавьте видео или сделайте «Копию»");
    const c = P.clips[i], prev = P.clips[i - 1];
    const twin = prev && prev.media === c.media && Math.abs(prev.in - c.in) < 0.05 && Math.abs(prev.out - c.out) < 0.05;
    const m = P.media[c.media]; if (!m || !m.w || !m.h) return toast("Видео клипа ещё не готово — попробуйте, когда загрузится");
    const ln = len(c), slow = (c.speed && c.speed !== 1) || c.curve || c.reverse || c.freeze != null;
    oneStep = 0; begin(); oneStep = 2; pause();   // одна отмена — вернуть всё как было
    const at = twin ? startOf(i - 1) : startOf(i);
    detachClip(P, c.id); P.clips.splice(i, 1); sel = null;
    ripple(startOf(i) + ln, -ln);   // startOf(i) — уже следующего клипа: место, где кончался убранный
    layout(); t = Math.min(at, Math.max(0, total() - 0.05)); seek(t);
    const o = out(), cover = Math.max(o.w / (m.w || o.w), o.h / (m.h || o.h)) * (m.w || o.w) / o.w;   // во весь кадр, как клип
    ovToScene({ id: uid(), kind: "video", media: c.media, from: c.in, start: 0, end: slow ? Math.abs(c.out - c.in) : ln, x: 0.5, y: 0.5, scale: +cover.toFixed(4), rot: 0, opacity: 1, radius: 0,
      in: "none", out: "none", inDur: 0.3, outDur: 0.3, loop: "none", volume: twin || c.mute ? 0 : (c.volume ?? 1) },   // копия поверх оригинала — без звука (иначе звук двойной)
      (twin ? "Копия — наложением поверх оригинала. " : "Клип — наложением. ") + (slow ? "Скорость/обратный ход у наложения — обычные. " : "") + "Двигайте, маска и кадр — в «Свойствах».");
    oneStep = 0;
  }
  function addClips(recs) {
    if (!recs.length) return;
    begin(); pause();
    let i = sel ? P.clips.findIndex((c) => c.id === sel) + 1 : P.clips.length, at = null;
    for (const m of recs) {
      P.media[m.key] = { name: m.name, dur: m.dur, w: m.w, h: m.h };
      const c = { id: uid(), media: m.key, in: 0, out: m.dur };
      P.clips.splice(i++, 0, c);
      at ??= c;
    }
    Promise.all(recs.map((m) => video(m.key))).then(() => { layout(); seek(startOf(P.clips.indexOf(at))); });
    if (P.clips.length === recs.length) { pps = clamp((scroll.clientWidth * 0.8) / Math.max(1, total()), 3, 240); panel = "quick"; renderPanel(); requestAnimationFrame(fit); }
    layout(); save();
  }
  function addMedia() { pause(); openLibrary({ onPick: addClips, foot: { onOverlay: addOverlayVideo, onImage: addOverlayImage } }); }
  // «Заменить»: другое видео на месте выбранного клипа — длина, скорость, цвет, кадр, ключи, переход остаются (как в CapCut)
  function replaceClip() {
    const c = P.clips.find((x) => x.id === sel); if (!c) return toast("Выберите клип");
    pause();
    openLibrary({ title: "Заменить клип " + (P.clips.indexOf(c) + 1) + " (" + fmtTime(len(c), true) + ")", action: "Заменить", onPick: (recs) => {
      const m = recs[0]; if (!m) return;
      begin();
      const ln = c.out - c.in, i0 = P.clips.indexOf(c), l0 = len(c), e0 = startOf(i0) + l0;
      P.media[m.key] = { name: m.name, dur: m.dur, w: m.w, h: m.h };
      c.media = m.key; c.in = 0; c.out = Math.min(m.dur, ln);
      delete c.track; delete c.stabData;   // слежение и движение камеры считались по старому видео
      ripple(e0, len(c) - l0);
      video(m.key).then(() => { layout(); seek(startOf(P.clips.indexOf(c))); });
      layout(); save(); toast(m.dur < ln ? "Заменено: новое видео короче — клип стал короче" : "Клип заменён, настройки сохранены");
    } });
  }
  async function rename() {
    const n = await askText("Название проекта", P.name);
    if (n) { P.name = n; titleBtn.textContent = n; save(); }
  }
  function pickFormat() {
    const s = sheet("Формат видео", h("div.list", {}, Object.entries(FORMATS).map(([k, f]) =>
      h("button.item", { onclick: () => { begin(); P.format = k; s.close(); fit(); syncBar(); save(); } },
        h("span.fmt-ic", {}, h("i", { style: { aspectRatio: `${f.w}/${f.h}` } })),
        h("span.item-main", {}, h("b", {}, f.label + " · " + k), h("small", {}, `${f.hint} · ${f.w}×${f.h}`)),
        k === P.format ? icon("check", 20) : null))));
  }
  function doExport() {
    pause();
    if (!P.clips.length) return toast("Сначала добавьте видео");
    clearTimeout(saveT); P.updated = Date.now(); P.duration = total();
    db.put("projects", P).then(() => openExport(P, out(), { restore: openRestore, onclose: expWatch }));
  }
  // ход сборки на кнопке «Экспорт», пока окно закрыто: «Собирается…» → «Готово ✓»
  let expWatching = false;
  function expMark(ph) {
    const lab = ph === "done" || P.export?.done ? "Готово ✓" : ph === "failed" ? "Не собралось" : P.export ? "Собирается…" : "Экспорт";
    expBtn.querySelector(".exp-lab").textContent = lab; expBtn.classList.toggle("busy", lab === "Собирается…"); expBtn.classList.toggle("ready", lab === "Готово ✓");
  }
  function expWatch() {
    expMark(); if (expWatching || !P.export || P.export.done) return;
    expWatching = true; watchExport(P, expMark, () => ed.isConnected, () => db.put("projects", P)).finally(() => { expWatching = false; expMark(); });
  }

  // ——— панели: кадр, цвет, звук
  function openPanel(id) { panel = panel === id ? null : id; renderPanel(); syncBar(); requestAnimationFrame(fit); }
  function slider(label, get, set, { min = -1, max = 1, step = 0.01, def = 0, show } = {}) {
    show ||= (v) => Math.round(v * 100);
    const num = (x) => { const m = String(x).replace(",", ".").match(/-?\d+(\.\d+)?/); return m ? +m[0] : NaN; };
    const k1 = num(show(1)) || 1;   // во сколько раз показанное число больше значения (проценты, ×, градусы)
    let inp, val, rs;
    const apply = (v, commit) => { v = clamp(v, +min, +max); inp.value = v; set(v); val.textContent = show(v); rs.hidden = Math.abs(v - def) < 1e-9; draw(); save(); if (commit) inp.dispatchEvent(new Event("change")); };
    val = h("button.sl-val", { title: "Нажмите и введите число", onclick: (e) => {   // точное значение с клавиатуры (как в Resolve)
      e.preventDefault();
      const f = h("input.sl-num", { type: "text", inputMode: "decimal", value: String(show(get())).replace(/[^\d,.\-]/g, "") });
      const fin = (ok) => { if (!f.isConnected) return; if (ok) { const n = num(f.value); if (!isNaN(n)) { begin(); apply(n / k1, true); } } f.replaceWith(val); };
      f.addEventListener("keydown", (ev) => { if (ev.key === "Enter") fin(true); else if (ev.key === "Escape") fin(false); ev.stopPropagation(); });
      f.addEventListener("blur", () => fin(true));
      val.replaceWith(f); f.focus(); f.select();
    } }, show(get()));
    inp = h("input", { type: "range", min, max, step, value: get(), "aria-label": label,
      onpointerdown: begin, onkeydown: begin,
      oninput: () => { set(+inp.value); val.textContent = show(+inp.value); rs.hidden = Math.abs(+inp.value - def) < 1e-9; drawRaf(); save(); } });
    inp.addEventListener("wheel", (e) => {   // колесо или трекпад над ползунком — шаг за шагом
      if (Math.abs(e.deltaY) < 1 && Math.abs(e.deltaX) < 1) return;
      e.preventDefault(); begin(); apply(+inp.value + (e.deltaY < 0 || e.deltaX > 0 ? 1 : -1) * +step, false);
    }, { passive: false });
    rs = h("button.sl-rs", { title: "Сбросить", "aria-label": "Сбросить " + label, hidden: Math.abs(get() - def) < 1e-9, onclick: (e) => { e.preventDefault(); begin(); apply(def, true); } }, "↺");
    return h("label.sl", {}, h("span.sl-top", {}, h("span", {}, label), h("span.sl-side", {}, rs, val)), inp);
  }
  let colorTab = 0, band = 0, colorScope = 0;   // colorScope: 0 — весь ролик, 1 — выбранный клип
  // «Мои» в каждой вкладке: что сохранить и как применить (служебные поля — время, файл, слой — не трогаем)
  const strip = (o, keys) => { if (!o) return null; const r = { ...o }; for (const k of keys) delete r[k]; return r; };
  const OWN = ["id", "start", "end", "layer", "from", "media", "audio", "image", "img", "key", "kind", "src", "name", "text"];
  function myFor(p) {
    const c = target(), apply = (fn) => (d) => { begin(); fn(d); layout(); renderPanel(); draw(); save(); };
    const find = (list, id) => list.find((x) => x.id === id);
    switch (p) {
      case "color": { const S = colorScope === 1 && c ? c : P, g0 = S.grade || P.grade;
        return ["color", () => (Object.keys(g0 || {}).length ? { grade: g0, look: (S.grade ? S.look : P.look) || null } : null), apply((d) => { S.grade = d.grade || {}; if (d.look) S.look = d.look; else delete S.look; })]; }
      case "frame": return c && ["frame", () => c.frame || null, apply((d) => { c.frame = d; })];
      case "mask": { const o = find(P.masks, maskSel); return o && ["mask", () => strip(o, OWN), apply((d) => { Object.assign(o, d); })]; }
      case "speed": return c && ["speed", () => (c.curve || c.speed ? { speed: c.speed || null, curve: c.curve || null } : null), apply((d) => { delete c.speed; delete c.curve; if (d.curve) c.curve = d.curve; else if (d.speed) c.speed = d.speed; })];
      case "transition": { const t0 = find(P.clips, trSel); return t0 && ["transition", () => t0.tr || null, apply((d) => { t0.tr = d; })]; }
      case "subs": return P.subs && ["subs", () => P.subs.style, apply((d) => { P.subs.style = d; })];
      case "text": { const x = find(P.texts, txtSel); return x && ["text", () => x.style, apply((d) => { x.style = d; })]; }
      case "overlay": { const o = find(P.overlays, ovSel); return o && ["overlay", () => strip(o, OWN), apply((d) => { Object.assign(o, d); })]; }
      case "cloud": { const o = find(P.clouds, cloudSel); return o && ["cloud", () => strip(o, OWN), apply((d) => { Object.assign(o, d); })]; }
      case "sound": { const o = find(P.sounds, sndSel); return o ? ["sound", () => strip(o, OWN), apply((d) => { Object.assign(o, d); })]
        : ["voice", () => (Object.keys(P.voice || {}).length ? P.voice : null), apply((d) => { P.voice = d; })]; }
    }
    return null;
  }
  // окно открывается сверху, когда сменилось, что настраиваем (иначе прокрутка от списка эффектов прятала ползунки)
  let panelKey = "";
  // движение всего ролика (P.cam): ключи по времени ролика — наезд и сдвиг идут через склейки, поверх кадра клипов
  function camBox() {
    const cam = P.cam || [], here = cam.find((k) => Math.abs(k.t - t) < 0.04) || null, now = camAt(cam, t);
    const edit = () => { let k = cam.find((x) => Math.abs(x.t - t) < 0.04); if (!k) { k = { t: Math.round(t * 1000) / 1000, ...now }; P.cam = [...cam, k].sort((a, b) => a.t - b.t); } return k; };
    const csl = (label, key, opt) => slider(label, () => camAt(P.cam, t)[key], (v) => { edit()[key] = v; }, { def: CAM0[key], ...opt });
    const K = cam.map((k) => k.t), prev = [...K].reverse().find((x) => x < t - 0.03), next = K.find((x) => x > t + 0.03);
    return [h("div.sl-top.strong", {}, "Движение всего ролика"),
      h("p.hint", {}, cam.length ? "Ключи по времени ролика: наезд идёт через склейки, поверх кадра каждого клипа. Переставьте линию и поменяйте — там появится ключ."
        : "Наезд или сдвиг через несколько клипов сразу: «◆ Ключ ролика», переставьте линию дальше и поменяйте размер — между ключами плавно."),
      h("div.keys", {},
        h("button.btn.sm" + (here ? ".primary" : ""), { "data-cam": "add", onclick: () => { if (here) return; begin(); edit(); renderPanel(); draw(); save(); } }, "◆ ", here ? "Ключ ролика здесь" : "Ключ ролика"),
        h("button.btn.sm", { disabled: !here, onclick: () => { begin(); P.cam = cam.filter((k) => k !== here); if (!P.cam.length) delete P.cam; renderPanel(); draw(); save(); } }, "Убрать"),
        h("button.round.sm", { disabled: prev == null, "aria-label": "Предыдущий ключ ролика", onclick: () => { pause(); seek(prev + 0.001); renderPanel(); } }, "◀"),
        h("button.round.sm", { disabled: next == null, "aria-label": "Следующий ключ ролика", onclick: () => { pause(); seek(next + 0.001); renderPanel(); } }, "▶")),
      ...(cam.length ? [csl("Наезд ролика", "scale", { min: 0.5, max: 3 }), csl("Ролик: влево — вправо", "x", { min: -1, max: 1 }), csl("Ролик: вверх — вниз", "y", { min: -1, max: 1 }),
        csl("Ролик: поворот", "rot", { min: -45, max: 45, step: 0.5, show: (v) => Math.round(v) + "°" }), curveRow(here, cam)] : [])];
  }
  // кривая от ключа k до следующего (последнему ключу не нужна): «Плавно» — одна кривая через все ключи, «Ровно», «Скачком»
  // настройка ключа под линией: кривая до следующего, торможение к ключу (ein) и разгон от него (eout) — 0…100 %
  const curveRow = (k, keys) => {
    const i = k && keys ? keys.indexOf(k) : -1;
    if (i < 0) return null;
    const first = i === 0, last = i === keys.length - 1;
    if (first && last) return h("p.hint", {}, "◆ Ключ поставлен. Переставьте линию и поменяйте вид — появится второй, и между ними пойдёт движение.");
    const pc = (v) => Math.round(v * 100) + " %", put = (f) => (v) => { if (v > 0) k[f] = +v.toFixed(2); else delete k[f]; };
    return h("div.keybox", {}, h("div.sl-top.strong", {}, "◆ Ключ " + (i + 1) + " из " + keys.length),
      !last ? h("div", {}, h("div.sl-top", {}, "Движение до следующего ключа"),
        h("div.seg.curve", {}, KEY_CURVES.map(([id, n]) => h("button" + ((k.curve || "smooth") === id ? ".on" : ""), { "data-curve": id, onclick: () => { begin(); if (id === "smooth") delete k.curve; else k.curve = id; draw(); renderPanel(); save(); } }, n)))) : null,
      !first && (keys[i - 1].curve || "") !== "hold" ? h("div", { "data-ease": "in" }, slider("Торможение к ключу", () => k.ein || 0, put("ein"), { min: 0, max: 1, step: 0.05, def: 0, show: pc })) : null,
      !last && (k.curve || "") !== "hold" ? h("div", { "data-ease": "out" }, slider("Разгон от ключа", () => k.eout || 0, put("eout"), { min: 0, max: 1, step: 0.05, def: 0, show: pc })) : null,
      h("p.hint", {}, "Разгон и торможение: 0 % — движение сразу, 100 % — очень мягко трогается и мягко встаёт."));
  };
  function renderPanel() {
    syncPick();
    if (erasing && panel !== "erase") stopErase();
    if (onion && (panel !== "frame" || target()?.id !== onion.id)) stopOnion();
    try { renderPanel0(); }
    catch (e) {   // окно не должно оставаться пустым: показать, что сломалось (скриншот — разработчику)
      console.error(e);
      side.hidden = false;
      side.replaceChildren(h("div.panel-head", {}, h("b", {}, "Ошибка окна"), h("div", {}, h("button.link.strong", { onclick: () => openPanel(panel) }, "Закрыть"))),
        h("p.hint.warn", {}, "Окно не открылось. Пришлите, пожалуйста, скриншот этого текста:"), h("p.hint", { style: { userSelect: "text", wordBreak: "break-word" } }, String(e && e.stack || e).slice(0, 600)));
      return;
    }
    const m = panel && myFor(panel), hd = side.querySelector(".panel-head");
    if (m && hd) side.append(mine(m[0], m[1], m[2], renderPanel));   // «Мои» — внизу панели: нужно реже, чем сами настройки
    let key = panel || "";
    try { key = [panel, fxSel, txtSel, ovSel, sndSel, cloudSel, maskSel, sel].join("|"); } catch {}   // при запуске часть ещё не объявлена
    if (key !== panelKey) { panelKey = key; side.scrollTop = 0; }
  }
  function renderPanel0() {
    side.hidden = !panel;
    ed.classList.toggle("with-panel", !!panel);
    ed.dataset.panel = panel || "";   // выделение показываем только у того, что сейчас настраивается
    ed.classList.toggle("tall", (panel === "subs" && !!P.subs) || (panel === "fx" && (!fxSel || fxReplace)) || panel === "pilot");
    requestAnimationFrame(autoTl);
    if (!panel) return side.replaceChildren();
    // «Копия» и «Удалить» выбранного объекта — в его строке внизу и корзиной у ▶ (одно место на всё)
    const head = (title, onReset) => h("div.panel-head", {}, h("b", {}, title),
      h("div", {}, onReset && h("button.link", { onclick: onReset }, "Сбросить"),
        h("button.link.strong", { onclick: () => openPanel(panel) }, "Готово")));
    if (panel === "frame") {
      const c = target(); shown = c?.id;
      if (!c) return side.replaceChildren(head("Кадр"), h("p.muted", {}, "Добавьте видео."));
      // ключевые кадры: если у клипа есть ключи, правка в этом месте ставит (или меняет) ключ здесь — как в CapCut
      const ci = P.clips.indexOf(c), L = () => clamp(t - startOf(ci), 0, len(c)), keyed = !!(c.keys && c.keys.length);   // место линии — в момент действия
      const fr = () => { if (!keyed) return (c.frame ||= { ...FRAME_DEFAULT }); const had = keyAt(c, L()), k = addKey(c, L()); if (!had) layout(); return k; };   // что правим (новый ключ — сразу ◆ на клипе)
      const now = () => frameAt(c, L());                                               // что видно сейчас
      const m = P.media[c.media] || { w: 16, h: 9 }, o = out();
      const fitScale = Math.min(o.w / m.w, o.h / m.h) / Math.max(o.w / m.w, o.h / m.h);
      const setScale = (s) => { begin(); Object.assign(fr(), { scale: s, x: 0, y: 0 }); layout(); renderPanel(); draw(); save(); };
      const here = keyAt(c, L()), K = (c.keys || []).map((k) => startOf(ci) + clamp(outAt(c, k.src), 0, len(c)));
      const go = (x) => { pause(); seek(x + 0.001); renderPanel(); };
      const prevK = [...K].reverse().find((x) => x < t - 0.03), nextK = K.find((x) => x > t + 0.03);
      const keyRow = h("div.keys", {},
        h("button.btn.sm" + (here ? ".primary" : ""), { "data-key": "add", onclick: () => { if (here) return; begin(); if (!keyed) c.frame ||= { ...FRAME_DEFAULT }; addKey(c, L()); layout(); renderPanel(); save(); } }, "◆ ", here ? "Ключ здесь" : "Ключ"),
        h("button.btn.sm", { "data-key": "del", disabled: !here, onclick: () => { begin(); c.keys = c.keys.filter((k) => k !== here); if (!c.keys.length) delete c.keys; layout(); renderPanel(); draw(); save(); } }, "Убрать ключ"),
        h("button.round.sm", { disabled: prevK == null, "aria-label": "Предыдущий ключ", onclick: () => go(prevK) }, "◀"),
        h("button.round.sm", { disabled: nextK == null, "aria-label": "Следующий ключ", onclick: () => go(nextK) }, "▶"));
      side.replaceChildren(head("Кадр", () => { begin(); c.frame = { ...FRAME_DEFAULT }; delete c.keys; layout(); renderPanel(); draw(); save(); }),
        h("p.hint", {}, "Двигайте видео пальцем прямо на экране, двумя пальцами — меняйте размер."),
        h("div.seg", {}, h("button", { onclick: () => setScale(1) }, "Заполнить кадр"), h("button", { onclick: () => setScale(fitScale) }, "Показать целиком")),
        h("div.seg.wrap", {}, h("button" + (c.flipH ? ".on" : ""), { "data-flip": "h", title: "Отразить по горизонтали", onclick: () => { begin(); if (c.flipH) delete c.flipH; else c.flipH = true; layout(); renderPanel(); draw(); save(); } }, "⇋ Отразить"),
          h("button" + (c.flipV ? ".on" : ""), { "data-flip": "v", title: "Отразить по вертикали", onclick: () => { begin(); if (c.flipV) delete c.flipV; else c.flipV = true; layout(); renderPanel(); draw(); save(); } }, "⇵ Вверх ногами"),
          ...[[-90, "⟲ 90°"], [90, "⟳ 90°"]].map(([d, n]) => h("button", { "data-rot90": d, title: "Повернуть кадр на 90°", onclick: () => { begin(); const f = fr(); let r = Math.round(((now().rot || 0) + d) / 90) * 90; r = ((r + 540) % 360) - 180; f.rot = r; layout(); renderPanel(); draw(); save(); } }, n))),
        slider("Размер", () => now().scale, (v) => fr().scale = v, { min: 0.2, max: 4, def: 1 }),
        slider("Влево — вправо", () => now().x, (v) => fr().x = v),
        slider("Вверх — вниз", () => now().y, (v) => fr().y = v),
        slider("Поворот", () => now().rot, (v) => fr().rot = v, { min: -180, max: 180, step: 0.5, show: (v) => Math.round(v) + "°" }),
        h("div.sl-top.strong", {}, "Ключевые кадры"), keyRow, curveRow(here, c.keys),
        h("div.sl-top.strong", {}, "Фон (где нет видео)"),
        h("div.seg", { "data-bg": "1" }, [["", "Чёрный"], ["blur", "Размытие"], ["color", "Цвет"]].map(([k, n]) => h("button" + ((c.bg?.kind || "") === k ? ".on" : ""), { "data-bg-kind": k || "none", onclick: () => { begin(); if (!k) delete c.bg; else c.bg = { a: 0.5, color: "#000000", ...(c.bg || {}), kind: k }; renderPanel(); draw(); save(); } }, n))),
        c.bg?.kind === "blur" ? slider("Сила размытия", () => c.bg.a ?? 0.5, (v) => { c.bg.a = v; }, { min: 0, max: 1, def: 0.5, show: (v) => Math.round(v * 100) + " %" }) : null,
        c.bg?.kind === "color" ? colorPicker(() => c.bg.color || "#000000", (v) => { c.bg.color = v; draw(); save(); }, begin) : null,
        P.clips.length > 1 ? h("button.btn.sm.wide", { "data-bg-all": "1", onclick: () => { begin(); for (const x of P.clips) { if (c.bg) x.bg = { ...c.bg }; else delete x.bg; } draw(); save(); toast(c.bg ? "Фон — у всех клипов" : "Фон убран у всех клипов"); } }, "Применить ко всем клипам") : null,
        c.bg ? null : h("p.hint", {}, "Когда видео меньше кадра (горизонтальное в вертикальном ролике или «Показать целиком»), поля можно залить размытой копией видео или цветом."),
        ...camBox(),
        ...onionBox(c),
        h("p.hint", {}, keyed ? "Между ключами кадр движется одной плавной кривой (не замирает на каждом ключе). Поставьте линию в другое место и поменяйте кадр — там появится новый ключ (◆ на клипе)."
          : "Чтобы кадр двигался (наезд, отъезд, панорама): нажмите «◆ Ключ», переставьте линию и поменяйте размер или положение."));
    } else if (panel === "color") {
      // что красим: весь ролик (P.grade) или только этот клип (clip.grade — появляется при первой правке)
      const cc = target(), own = colorScope === 1 && cc, S = own ? cc : P;
      if (own && locate(t)?.clip !== cc) { const ci = P.clips.indexOf(cc); t = startOf(ci) + Math.min(0.05, len(cc) / 2); requestAnimationFrame(() => seek(t)); }   // показать тот клип, который красим
      // у клипа без своего цвета показываем цвет и пресет ролика; первая правка даёт клипу свою копию
      const cur = () => S.grade || P.grade || {}, look = own ? (cc.grade ? cc.look : P.look) : P.look;
      const g = new Proxy({}, { get: (_, k) => cur()[k], set: (_, k, v) => { if (own && !cc.grade) { cc.grade = JSON.parse(JSON.stringify(P.grade)); if (P.look) cc.look = { ...P.look }; layout(); } (S.grade ||= {})[k] = v && typeof v === "object" ? JSON.parse(JSON.stringify(v)) : v; return true; }, has: (_, k) => k in cur() });
      const tabs = ["Пресеты", ...GROUPS.map((x) => x[0]), "Оттенки", "Колёса", "Кривые", "LUT"];
      // что красим — подписью, а переключить — одной ссылкой (без отдельной вкладки)
      const scope = cc ? h("div.cscope", {}, h("span", {}, own ? "Красим этот клип" : "Красим весь ролик"),
        h("button.link", { onclick: () => { colorScope = own ? 0 : 1; renderPanel(); } }, own ? "Весь ролик" : "Только этот клип")) : null;
      let body;
      if (colorTab === 0) {
        const lk = look && LOOKS.find((x) => x[0] === look.id);
        const apply = (id, k) => { const L = LOOKS.find((x) => x[0] === id); S.look = { id, k }; S.grade = scaleLook(L[2], k); if (own) layout(); draw(); };
        body = [h("div.looks", {}, favSort("look", LOOKS).map(([id, name]) => h("button" + (look?.id === id || (!look && id === "natural") ? ".on" : ""), { "data-look": id, onclick: () => { begin(); useRecent("look", id); apply(id, look?.k ?? 1); renderPanel(); save(); } },
            h("img", { alt: "" }), h("span", {}, name), id !== "natural" && favStar("look", id, renderPanel)))),
          lk && lk[0] !== "natural" ? slider("Сила пресета", () => (S.look || look).k ?? 1, (v) => apply((S.look || look).id, v), { min: 0, max: 1.5, def: 1, show: (v) => Math.round(v * 100) + " %" }) : null,
          h("p.hint", {}, "Пресет ставит ползунки во вкладках «Свет», «Цвет», «Детали» — их можно подправить после.")].filter(Boolean);
        lookThumbs();
      } else if (colorTab <= GROUPS.length) body = GROUPS[colorTab - 1][1].map(([k, label, min]) => slider(label, () => g[k] ?? GRADE_DEFAULT[k], (v) => g[k] = v, { min: min ?? -1 }));
      else if (colorTab === GROUPS.length + 2) body = wheelsUI(g, cur);
      else if (colorTab === GROUPS.length + 4) body = lutUI(g, cur);
      else if (colorTab === GROUPS.length + 3) body = curvesUI(g, cur);
      else {
        const b = HSL_BANDS[band], arr = () => ((g.hsl ||= {})[b] ||= [0, 0, 0]);
        body = [h("div.bands", {}, BAND_COLORS.map((col, i) => h("button" + (i === band ? ".on" : ""), { style: { background: col }, "aria-label": "Цвет " + (i + 1), onclick: () => { band = i; renderPanel(); } }))),
          ...["Тон", "Насыщенность", "Светлота"].map((label, i) => slider(label, () => (cur().hsl?.[b] || [0, 0, 0])[i], (v) => { g.hsl = g.hsl || {}; arr()[i] = v; }))];
      }
      // «Сбросить»: у ролика — без цвета; у клипа — снова как у ролика
      side.replaceChildren(head(own ? "Цвет · этот клип" : "Цвет", () => { begin(); if (own) { delete cc.grade; delete cc.look; layout(); } else { P.grade = {}; delete P.look; } renderPanel(); draw(); save(); }),
        h("div.seg.scroll.ctabs", {}, tabs.map((n, i) => h("button" + (i === colorTab ? ".on" : ""), { onclick: () => { colorTab = i; renderPanel(); } }, n))),
        ...(scope ? [scope] : []),
        h("div.histo-box", {}, histo, h("small.muted", {}, "Тени · Середина · Света — красная черта у края: обрезано")),
        h("button.btn.wide.cmp-hold", { "data-grade-compare": "1", title: "Держите — видно без цвета; отпустите — с цветом (\\)",
          onpointerdown: (e) => { e.preventDefault(); gradeCompare = true; draw(); }, onpointerup: () => { gradeCompare = false; draw(); }, onpointerleave: () => { if (gradeCompare) { gradeCompare = false; draw(); } } }, "◐ Держите — до / отпустите — после"),
        h("div.sliders", {}, body), h("p.hint", {}, own ? (cc.grade ? "У этого клипа свой цвет; остальные — по цвету ролика. «Сбросить» вернёт ему цвет ролика." : "Сейчас клип в цвете ролика. Любая правка здесь даст ему свой цвет.")
          : "Цвет всего ролика. У клипов со своим цветом (значок ◐ на дорожке) — их цвет. Нажмите на число, чтобы вернуть ноль."));
      requestAnimationFrame(() => { if (histo.isConnected) histSoon(); });
    } else if (panel === "subs") {
      if (!P.subs) {
        return side.replaceChildren(head("Субтитры"),
          h("p.muted", {}, "Приложение само расставит слова по времени речи. Потом текст можно поправить, а вид — выбрать из готовых стилей."),
          h("button.btn.primary.wide.big", { onclick: makeSubs, disabled: making }, making ? "Готовлю… это может занять до 4 минут" : "Создать субтитры"));
      }
      subApi.slider = slider; subApi.head = head;
      side.replaceChildren(...subsPanel(subApi).flat(9).filter(Boolean));
      const sk = keySpot();   // одна строка выбрана — её ключи (место и размер во времени)
      if (sk && sk.kind === "sub" && sk.obj.keys?.length) side.querySelector(".panel-head")?.after(curveRow(objKeyAt(sk.obj, sk.tau), sk.obj.keys) || h("p.hint", {}, "◆ У строки есть ключи — поставьте линию на ◆, чтобы настроить движение."));
    } else if (panel === "pilot") {
      const NAMES = { quick: "Быстро", subs: "Субтитры", text: "Текст", sound: "Звук", fx: "Эффекты", mask: "Маска", color: "Цвет", speed: "Скорость", frame: "Кадр", person: "Человек и фон", erase: "Убрать предмет", light: "Выровнять свет", stab: "Стабилизация", cvol: "Громкость", overlay: "Наложение" };
      const prov = PROVIDERS.find((x) => x[0] === pilotProvider()) || PROVIDERS[0];
      const provSeg = h("div.seg.pilot-prov", {}, PROVIDERS.map(([id, n]) => h("button" + (id === prov[0] ? ".on" : ""), { "data-ai": id, onclick: () => { setPilotProvider(id); renderPanel(); } }, n)));
      if (!pilotKey()) {
        const inp = h("input.pilot-key", { type: "password", placeholder: prov[3] + "…", autocomplete: "off" });
        return side.replaceChildren(head("Помощник"),
          h("p.hint", {}, "Напишите словами, что сделать, — помощник сделает это в монтаже сам или подскажет, где что нажать."),
          h("div.sl-top", {}, "Кто отвечает"), provSeg,
          h("p.hint", {}, "Ключ: ", ((u) => u ? h("a", { href: "https://" + u, target: "_blank", rel: "noopener" }, u) : null)((prov[2].match(/^[a-z0-9.-]+\.[a-z]{2,}/) || [])[0]), prov[2].replace(/^[a-z0-9.-]+\.[a-z]{2,}/, ""), ". Хранится только на этом устройстве: в проект, MEGA и GitHub не попадает."),
          inp, h("button.btn.primary.wide", { "data-pilot-key": "save", onclick: () => { if (!inp.value.trim().startsWith(prov[3])) return toast("Ключ " + prov[1].split(" —")[0] + " начинается с «" + prov[3] + "»"); setPilotKey(inp.value); renderPanel(); } }, "Сохранить ключ"));
      }
      const ta = h("textarea.pilot-in", { rows: 2, placeholder: "Например: добавь тряску на 3-й секунде и сделай ролик тёплым", value: pilotDraft,
        oninput: (e) => { pilotDraft = e.target.value; }, onkeydown: (e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); sendPilot(ta.value); } } });
      const ex = ["Убери паузы и сделай субтитры", "Добавь вспышку в начале", "Сделай ролик тёплым", "Как поставить ключи на текст?"];
      const bubble = (m, i) => h("div.pmsg." + m.role + (m.err ? ".err" : ""), {}, h("div", {}, m.content),
        m.done && m.done.length ? h("div.pdone", {}, "✓ " + m.done.join(", ")) : null,
        m.bad && m.bad.length ? h("div.pdone.warn", {}, "Не получилось: " + m.bad.join(", ")) : null,
        h("div.prow", {}, ...(m.opens || []).map((p) => h("button.chip", { onclick: () => openPanel(p) }, "Открыть «" + (NAMES[p] || p) + "»")),
          m.undo && i === pilotLog.length - 1 ? h("button.chip", { "data-pilot-undo": "1", onclick: () => { restore(undo, redo); m.undo = false; m.done = []; m.content += " (отменено)"; renderPanel(); } }, "Отменить") : null));
      side.replaceChildren(head("Помощник"),
        h("div.plog", {}, pilotLog.length ? pilotLog.map(bubble) : h("p.hint", {}, "Напишите, что сделать с роликом, или спросите, как что-то сделать. Всё сделанное отменяется одной кнопкой.")),
        pilotBusy ? h("p.hint", {}, "Думаю…") : "",
        h("div.pform", {}, ta, h("button.btn.primary", { "data-pilot-send": "1", disabled: pilotBusy, onclick: () => sendPilot(ta.value) }, "Сделать")),
        !pilotLog.length ? h("div.prow", {}, ex.map((x) => h("button.chip", { onclick: () => sendPilot(x) }, x))) : "",
        h("div.prow", {}, pilotLog.length ? h("button.link", { onclick: () => { pilotLog = []; renderPanel(); } }, "Новый разговор") : null,
          h("button.link", { onclick: () => { setPilotKey(null); renderPanel(); } }, "Сменить ключ"),
          h("small.muted", {}, "Отвечает: " + prov[1])),
        h("div.pilot-prov-row", {}, provSeg));
      requestAnimationFrame(() => { const lg = side.querySelector(".plog"); if (lg) lg.scrollTop = lg.scrollHeight; });
    } else if (panel === "quick") {
      const tog = (k, label, sub) => h("button.check" + (Q[k] ? ".on" : ""), { onclick: () => { Q[k] = !Q[k]; settings.set("quick", Q); renderPanel(); } }, h("i", {}, Q[k] ? icon("check", 14) : null), h("span", {}, label, sub ? h("small.muted", {}, " " + sub) : null));
      side.replaceChildren(head("Быстрый монтаж"),
        h("p.hint", {}, "Отметьте, что сделать, и нажмите одну кнопку. Всё можно поправить потом или отменить стрелкой вверху."),
        tog("cut", "Убрать паузы", "и тишину в начале и конце"),
        Q.cut ? slider("Паузы длиннее", () => Q.gap, (v) => { Q.gap = v; settings.set("quick", Q); }, { min: 0.3, max: 2, step: 0.05, def: 0.6, show: (v) => v.toFixed(1).replace(".", ",") + " с" }) : null,
        tog("subs", "Субтитры"),
        Q.subs ? h("div.seg.scroll", {}, favSort("style", PRESETS).slice(0, 8).map(([n]) => h("button" + (Q.style === n ? ".on" : ""), { onclick: () => { Q.style = n; settings.set("quick", Q); renderPanel(); } }, n))) : null,
        tog("voice", "Улучшить голос"),
        h("div.sl-top", {}, "Цвет"),
        h("div.seg.scroll", {}, [["none", "Не менять"], ...favSort("look", LOOKS.filter((x) => x[0] !== "natural"))].map(([id, n]) => h("button" + (Q.look === id ? ".on" : ""), { onclick: () => { Q.look = id; Q.lookSet = true; settings.set("quick", Q); renderPanel(); } }, n))),
        h("button.btn.primary.wide.big.sticky-go", { onclick: quickEdit, disabled: !!quickBusy }, quickBusy || "Сделать монтаж"),
        h("p.hint", {}, "Паузы и субтитры берутся из распознанной речи. Если видео ещё не готовилось, распознавание займёт до 4 минут."));
    } else if (panel === "fx") {
      const f = P.effects.find((x) => x.id === fxSel);
      const all = [...EFFECTS, ["cloud", "Облако"]];   // облако — без группы, отдельным рядом «Под текст»
      if (!f) return side.replaceChildren(head("Эффекты"),
        h("p.hint.fx-hint", {}, "Нажмите — эффект встанет с места линии и сразу покажется. На дорожке его можно двигать и растягивать за края."),
        fxTiles(all, null, (k) => (k === "cloud" ? addCloud() : addFx(k))),
        h("p.hint", {}, "Облако — мягкое затемнение под текстом, чтобы он читался на любом фоне."));
      const ch = (fn) => { begin(); fn(); layoutFx(); draw(); renderPanel(); save(); };
      side.replaceChildren(head(fxName(f.kind, f.v)),
        h("div.sliders", {}, slider("Сила", () => fxNow(f).amount, (v) => { fxSet(f, "amount", v); delete f.v; }, { min: 0, max: 1.5, def: 1, show: (v) => Math.round(v * 100) + " %" }),
          // «Частота»: разовый эффект повторяется N раз за свою длину, у эффекта с ритмом ритм быстрее или медленнее
          ONE_SHOT.has(f.kind) ? slider("Частота (повторов)", () => f.rate ?? 1, (v) => { if (v === 1) delete f.rate; else f.rate = v; }, { min: 1, max: 8, step: 1, def: 1, show: (v) => "×" + v })
            : slider("Частота", () => f.rate ?? 1, (v) => { if (v === 1) delete f.rate; else f.rate = v; }, { min: 0.25, max: 4, step: 0.05, def: 1, show: (v) => "×" + v.toFixed(2).replace(".", ",") }),
          ...fxOnlyRow(f, ch),
          // длительность числом (как Duration в Resolve): короткий эффект за края на дорожке не ухватить
          slider("Длительность", () => f.end - f.start, (v) => { f.end = Math.min(total(), f.start + v); layoutFx(); }, { min: 0.1, max: Math.max(0.2, total() - f.start), step: 0.05, def: Math.min(1, total() - f.start), show: (v) => v.toFixed(2).replace(".", ",") + " с" }),
          // «Выстрел»: где вспышка (доли кадра); несколько повторов — очередь
          ...(f.kind === "shot" ? [slider("Место: влево — вправо", () => fxNow(f).x, (v) => { fxSet(f, "x", v); }, { min: 0, max: 1, step: 0.01, def: 0.5, show: (v) => Math.round(v * 100) + " %" }),
            slider("Место: вверх — вниз", () => fxNow(f).y, (v) => { fxSet(f, "y", v); }, { min: 0, max: 1, step: 0.01, def: 0.55, show: (v) => Math.round(v * 100) + " %" })] : [])),
        ...(f.kind === "shot" ? [h("p.hint", {}, "Поставьте вспышку на дуло ползунками «Место». «Частота (повторов)» больше 1 — очередь выстрелов.")] : []),
        ...(FADE_FX.has(f.kind) ? [h("div.sliders", {}, slider("Плавный вход и выход", () => f.fade ?? (f.kind === "blur" ? 0.2 : 0.5), (v) => { f.fade = v; }, { min: 0, max: 2, step: 0.05, def: f.kind === "blur" ? 0.2 : 0.5, show: (v) => v.toFixed(2).replace(".", ",") + " с" })),
          f.kind === "backdrop" ? h("p.hint", {}, "Видео под наложениями темнеет и размывается — наложения (например, спикер в круге) и текст остаются чёткими.") : null] : []),
        curveRow(objKeyAt(f, t - f.start), f.keys) || h("p.hint", {}, "◆ Ключи: нажмите ◆+ у ▶ — сила эффекта запомнится в этом месте; переставьте линию, поменяйте «Силу» — эффект будет плавно нарастать или стихать."),
        h("button.btn.wide", { onclick: () => { const s0 = f.start; pause(); seek(Math.max(0, s0 - 0.3)); stopAt = f.end + 0.2; play(); } }, icon("play", 16), "Посмотреть"),
        // замена — по кнопке, чтобы ползунки «Сила» и «Частота» всегда были на виду
        fxReplace ? h("div.sl-top", {}, "Заменить на") : h("button.btn.wide", { "data-fx-replace": "1", onclick: () => { fxReplace = true; renderPanel(); } }, "Заменить эффект…"),
        ...(fxReplace ? [fxTiles(EFFECTS, f.v || f.kind, (k) => ch(() => { const [kind, pr] = fxSplit(k); f.kind = kind; f.amount = 1; delete f.rate; delete f.v; Object.assign(f, pr); if (k !== kind) f.v = k; fxReplace = false; }))] : []));
    } else if (panel === "stab") {
      const c = target(); shown = c?.id;
      if (!c) return side.replaceChildren(head("Стабилизация"), h("p.muted", {}, "Добавьте видео."));
      const name = P.media[c.media]?.name, objMode = stabMode === "obj" || !!c.track, mo = stabSrc(c), lvl = c.stab || "off", opt = stabOpt(c), st = mo && stabCorr(mo, lvl, opt);
      const set = (k) => { begin(); if (k === "off") delete c.stab; else c.stab = k; layout(); draw(); renderPanel(); save(); };
      const setOpt = (f) => { begin(); f(); layout(); draw(); renderPanel(); save(); };
      const ask = async (redo) => { renderPanel(); try { await motionOf(c.media, name, true, redo === true); } catch (e) { toast(e.message, 5000); } if (alive) { draw(); renderPanel(); } };
      // движение камеры нужно и для точки: поворот кадра — по нему
      if (!motions.get(c.media) && !stabBusy.has(c.media)) { stabBusy.add(c.media); motionOf(c.media, name).then(() => { if (alive) { draw(); renderPanel(); } }).catch(() => {}); }
      const job = busyOf(c.media), tr = c.track && tracks.get(c.track.req);
      const okPct = tr ? Math.round((tr.ok.reduce((x, y) => x + y, 0) / Math.max(1, tr.ok.length)) * 100) : 0;
      const pickBtn = (label) => h("button.btn.wide" + (pickPoint ? ".on" : ".primary"), { "data-pick": "1", onclick: () => { pickPoint = !pickPoint; pickDrag = null; pause(); renderPanel(); syncPick(); } }, pickPoint ? "Отмена выбора" : label);
      const old = !objMode && mo && !(mo.v >= 2);   // анализ старого вида (до 12-07): без сетки точек, склеек и проверки
      const motionJob = job && jobFor("motion", c.media);
      // индикатор: насколько меньше дрожание, увеличение, где не хватило краёв, надёжность анализа
      let report = null;
      if (st) {
        const I = st.info, ratio = I.ratio, pct = (x) => Math.max(1, Math.round(x * 100)) + " %";
        const good = ratio >= 4 && I.limited < 0.1 && I.weak < 0.15;
        stabGraph = h("canvas.stab-graph", { "aria-label": "Путь кадра до и после" });
        report = h("div.stab-report" + (good ? ".good" : ".warn"), {},
          h("div.stab-big", {}, h("b", {}, ratio >= 50 ? "Дрожание убрано почти полностью" : `Дрожание меньше в ${ratio >= 10 ? Math.round(ratio) : ratio.toFixed(1).replace(".", ",")} раз`)),
          stabGraph,
          h("div.stab-legend", {}, h("span.l-raw", {}, "как снято"), h("span.l-st", {}, "после стабилизации")),
          h("p.hint", {}, `Кадр увеличен на ${Math.round((st.z - 1) * 100)} %.` + (I.cuts ? ` Склеек в видео: ${I.cuts} — каждая часть стабилизируется отдельно.` : "")),
          I.limited > 0.005 ? h("p.hint.warn", {}, `На трудных местах (${pct(I.limited)} клипа) тряска слишком сильная для обрезки ${Math.round((opt.crop - 1) * 100)} % — там она убрана не вся. Выберите обрезку больше.`) : null,
          I.weak > 0.05 ? h("p.hint.warn", {}, objMode ? `Объект терялся в ${pct(I.weak)} кадров — там кадр ведётся по прямой.` : `На ${pct(I.weak)} кадров мало деталей (небо, стена, вода) — там анализ менее точный.`) : null);
        requestAnimationFrame(() => { const loc = locate(t); if (stabGraph && loc) drawStabGraph(stabGraph, loc.clip, srcAt(loc.clip, loc.local)); });
      } else stabGraph = null;
      const cmp = h("button.btn.wide", { "data-stab-compare": "1", onpointerdown: (e) => { e.preventDefault(); stabCompare = true; draw(); }, onpointerup: () => { stabCompare = false; draw(); }, onpointerleave: () => { if (stabCompare) { stabCompare = false; draw(); } }, onpointercancel: () => { stabCompare = false; draw(); } }, "Держите — посмотреть «до»");
      side.replaceChildren(...[head("Стабилизация", (lvl !== "off" || c.track) && (() => { begin(); delete c.stab; delete c.track; delete c.stabCrop; delete c.stabMode; delete c.stabFill; layout(); draw(); renderPanel(); save(); })),
        h("div.sl-top", {}, "Что держать"),
        h("div.seg.retime", {}, [["cam", "Камеру целиком"], ["obj", "Точку или объект"]].map(([k, n]) => h("button" + ((objMode ? "obj" : "cam") === k ? ".on" : ""), { "data-stabmode": k, onclick: () => {
          stabMode = k; pickPoint = false; if (k === "cam" && c.track) { begin(); delete c.track; layout(); save(); } renderPanel(); draw(); } }, n))),
        objMode ? h("p.hint", {}, "Сборщик проследит за выбранной точкой (лицо, предмет), и кадр будет держать её на месте или плавно вести за ней.") :
          h("p.hint", {}, "Сглаживает дрожание всего кадра. Кадр чуть увеличивается, чтобы не было видно краёв."),
        ...(objMode ? [
          h("div.sl-top", {}, "Размер объекта"),
          h("div.seg.retime", {}, [[0.06, "Точка"], [0.12, "Средний"], [0.22, "Крупный"]].map(([v, n]) => h("button" + (Math.abs(trackSize - v) < 1e-6 ? ".on" : ""), { onclick: () => { trackSize = v; renderPanel(); } }, n))),
          job && jobFor("track", c.media) ? h("p.hint.busy", {}, job.text + "… можно работать дальше — результат придёт сам") : pickBtn(c.track ? "Выбрать другую точку" : "Выбрать точку на видео"),
          tr ? h("p.hint", {}, `Точка найдена в ${okPct} % кадров` + (okPct < 70 ? " — объект часто теряется; попробуйте точку крупнее или контрастнее." : ".")) : null,
          tr && ((tr.uniq ?? 1) < 0.1 || (tr.corners ?? 99) < 6) ? h("p.hint.warn", { "data-track-weak": "1" }, "Выбранное место плохо отличается от соседних (однотонное или с повторяющимся узором) — слежение может сбиваться. Лучше обвести пальцем заметный предмет с деталями.") : null]
          : [!mo ? (motionJob ? h("p.hint.busy", {}, job.text + "… можно работать дальше — результат придёт сам")
            : h("button.btn.primary.wide", { onclick: ask }, "Посчитать движение камеры (1–2 минуты)")) : null,
            old ? (motionJob ? h("p.hint.busy", {}, job.text + "…") : h("button.btn.wide", { "data-stab-redo": "1", onclick: () => ask(true) }, "Пересчитать точнее (новый анализ)")) : null]),
        mo ? h("div.sl-top", {}, "Сила") : null,
        mo ? h("div.tiles", {}, (objMode ? STAB : STAB_CAM).map(([k, n]) => h("button" + (lvl === k ? ".on" : ""), { "data-stab": k, onclick: () => set(k) }, n))) : null,
        mo && lvl === "lock" ? h("p.hint", {}, objMode ? "«Как штатив»: точка стоит там же, где вы её выбрали." : "«Как штатив»: кадр стоит, как на штативе.") : null,
        mo && lvl === "center" ? h("p.hint", {}, "«В центр»: объект всё время в центре кадра. Если он уходит к краю, а картинки за краем нет, — держится так близко к центру, как позволяет обрезка (больше обрезка — ближе к центру).") : null,
        mo && lvl === "auto" && st ? h("p.hint", { "data-stab-auto": st.info.auto }, `«Авто» выбрал «${stabName(st.info.auto)}»: ` + (st.info.auto === "lock" ? (objMode ? "объект почти не двигается — держим его на месте." : "камера почти стоит — держим кадр неподвижным.") : "самое сильное сглаживание, при котором хватает обрезки краёв.")) : null,
        report, st ? cmp : null,
        mo && lvl !== "off" ? h("div.sl-top", {}, "Обрезка краёв (не больше)") : null,
        mo && lvl !== "off" ? h("div.seg.retime", {}, STAB_CROPS.map(([v, n]) => h("button" + (Math.abs(opt.crop - v) < 1e-6 ? ".on" : ""), { "data-stab-crop": v, onclick: () => setOpt(() => { if (v === 1.15) delete c.stabCrop; else c.stabCrop = v; }) }, n))) : null,
        mo && lvl !== "off" ? h("div.sl-top", {}, "Если картинки за краем не хватает") : null,
        mo && lvl !== "off" ? h("div.seg.retime", {}, [[false, "Слабее поправка"], [true, "Дорисовать края"]].map(([v, n]) => h("button" + (opt.fill === v ? ".on" : ""), { "data-stab-fill": v ? "1" : "0", onclick: () => setOpt(() => { if (v) c.stabFill = true; else delete c.stabFill; }) }, n))) : null,
        mo && lvl !== "off" && opt.fill ? h("p.hint", {}, "Поправка полная (объект держится точно), а недостающий край заполняется размытым отражением кадра — как «Synthesize edges» в Premiere." + (st && st.info.filled > 0.005 ? ` Дорисовано на ${Math.round(st.info.filled * 100)} % кадров.` : "")) : null,
        mo && lvl !== "off" ? h("div.sl-top", {}, "Что поправлять") : null,
        mo && lvl !== "off" ? h("div.seg.retime", {}, STAB_MODES.map(([k, n]) => h("button" + (opt.mode === k ? ".on" : ""), { "data-stab-type": k, onclick: () => setOpt(() => { if (k === "sim") delete c.stabMode; else c.stabMode = k; }) }, n))) : null,
        mo && lvl !== "off" ? h("p.hint", {}, "«Только сдвиг» — если широкий объектив и края кадра «плавают» при повороте.") : null,
        h("p.hint", {}, "Не убирает «желе» от быстрого движения (построчная съёмка) и не нужна, если на iPhone уже был режим «Экшн».")].filter(Boolean));
    } else if (panel === "light") {   // «Выровнять свет»: скачки экспозиции и баланса белого телефона
      const c = target(); shown = c?.id;
      if (!c) return side.replaceChildren(head("Выровнять свет"), h("p.muted", {}, "Выберите клип."));
      const L = P.lights?.[c.media], busy = busyOf(c.media)?.text === "Выравниваю свет", on = !!c.light;
      side.replaceChildren(head("Выровнять свет", on ? () => { begin(); delete c.light; draw(); renderPanel(); save(); } : null),
        L ? h("button.check" + (on ? ".on" : ""), { "data-light": "1", onclick: () => { begin(); if (on) delete c.light; else c.light = 1; draw(); renderPanel(); save(); } }, h("i", {}, on ? icon("check", 14) : null), "Убрать скачки света и цвета")
          : h("button.btn.wide", { "data-light-go": "1", disabled: busy, onclick: () => measureLight(c) }, icon("sun", 16), busy ? " Сборщик меряет свет…" : " Измерить и выровнять"),
        L && on ? h("div.sliders", {}, slider("Сила", () => (typeof c.light === "number" ? c.light : 1), (v) => { c.light = v > 0 ? +v.toFixed(2) : 0.01; draw(); }, { min: 0, max: 1, def: 1, show: (v) => Math.round(v * 100) + " %" })) : null,
        h("p.hint", {}, "Телефон сам меняет яркость и баланс белого посреди дубля — кадр темнеет или желтеет скачком. Сборщик меряет каждый кадр и плавно возвращает к ровному уровню (за ~3 с). Видно в превью и в готовом видео; задуманные перемены света (выключили лампу) тоже сгладятся — тогда уменьшите «Силу»."));
      side.querySelector("input[type=range]")?.addEventListener("change", save);
    } else if (panel === "erase") {   // «Убрать предмет»: кисть/рамка по кадру, заплатки клипа
      const c = target(); shown = c?.id;
      if (!c) return side.replaceChildren(head("Убрать предмет"), h("p.muted", {}, "Выберите клип."));
      const busy = busyOf(c.media)?.text === "Убираю предмет", list = c.erase || [];
      const segB = (k, n) => h("button" + (erasing?.tool === k ? ".on" : ""), { onclick: () => { if (erasing) erasing.tool = k; renderPanel(); } }, n);
      side.replaceChildren(head("Убрать предмет"),
        erasing ? h("div.seg", {}, segB("brush", "Кисть"), segB("rect", "Рамка")) : null,
        erasing ? h("div.sliders", {}, slider("Размер кисти", () => erasing?.size || 0.06, (v) => { if (erasing) erasing.size = v; }, { min: 0.01, max: 0.2, def: 0.06, show: (v) => Math.round(v * 100) + " %" })) : null,
        erasing ? h("div.row-btns", {}, h("button.btn.primary", { "data-erase-go": "1", onclick: finishErase }, "Убрать"),
          h("button.btn", { onclick: () => { paintCv.getContext("2d").clearRect(0, 0, paintCv.width, paintCv.height); } }, "Очистить"),
          h("button.btn", { onclick: () => { stopErase(); renderPanel(); } }, "Отмена"))
          : h("button.btn.wide", { "data-erase-start": "1", onclick: startErase }, icon("erase", 16), busy ? " Сборщик убирает предмет…" : " Закрасить предмет на кадре"),
        h("p.hint", {}, "Закрасьте предмет на кадре. Сборщик дорисует этот кадр нейросетью, заплатка встанет на весь клип. Лучше всего — снято со штатива; человек проходит перед заплаткой — остаётся сверху (если для клипа есть маска человека)."),
        ...list.map((e, i) => h("div.row-btns", {}, h("span", {}, `Заплатка ${i + 1}` + (e.moving > 0.03 ? " ⚠ камера двигалась" : "")),
          h("button.btn.sm" + (e.on === false ? "" : ".on"), { onclick: () => { begin(); if (e.on === false) delete e.on; else e.on = false; draw(); renderPanel(); save(); } }, e.on === false ? "Выкл" : "Вкл"),
          h("button.btn.sm", { onclick: () => { begin(); c.erase = list.filter((x) => x !== e); if (!c.erase.length) delete c.erase; draw(); renderPanel(); save(); } }, "Удалить"))));
    } else if (panel === "person") {   // Человек и фон: вырезать, смена фона, размыть фон (по маске человека этого клипа)
      const c = target(); shown = c?.id;
      if (!c) return side.replaceChildren(head("Человек и фон"), h("p.muted", {}, "Выберите клип с человеком."));
      const b = c.pbg || {}, rs = [[+Math.min(c.in, c.out).toFixed(2), +Math.max(c.in, c.out).toFixed(2)]], busy = matteBusy(c.media), ready = matteOk(c.media, rs);
      const setB = (k, v) => { c.pbg = { ...(c.pbg || {}), [k]: v }; if (!pbgOn(c.pbg)) delete c.pbg; draw(); };
      const pct = (v) => Math.round(v * 100) + " %";
      side.replaceChildren(head("Человек и фон", pbgOn(c.pbg) ? () => { begin(); delete c.pbg; draw(); renderPanel(); save(); } : null),
        h("div.row-btns", {}, h("button.btn", { "data-cutout": "1", onclick: () => cutPerson(c) }, icon("person", 16), " Вырезать человека"),
          h("button.btn", { "data-bgswap": "1", onclick: bgSwap }, icon("split", 16), " Смена фона на ударе")),
        h("p.hint", {}, "«Вырезать» — человек отдельным слоем (двигать, ◆ ключи, «Упасть вниз»). «Смена фона» — режет на ударе и ставит новый фон."),
        h("div.sl-top.strong", {}, "Фон за человеком"),
        h("div.sliders", {}, slider("Размытие", () => b.blur || 0, (v) => setB("blur", v), { min: 0, max: 1, def: 0, show: pct }),
          slider("Затемнение", () => b.dim || 0, (v) => setB("dim", v), { min: 0, max: 1, def: 0, show: pct }),
          slider("Бледнее", () => b.desat || 0, (v) => setB("desat", v), { min: 0, max: 1, def: 0, show: pct })),
        h("p.hint", {}, "Ещё с человеком: эффект только на фон или только на человека — «Эффекты» → эффект → «Где»; текст за человеком — «Графика» → «За человеком»."),
        h("p.hint", {}, busy ? "Сборщик вырезает человека нейросетью — пару минут на минуту видео. Можно работать дальше." : pbgOn(c.pbg) && !ready ? "Нужна маска человека этого клипа — нажмите ещё раз, если не началось." : "Размывается только фон — человек остаётся резким, без ореола. Видно в превью и в готовом видео."));
      side.querySelectorAll("input[type=range]").forEach((r) => r.addEventListener("change", () => { save(); if (pbgOn(c.pbg) && !matteOk(c.media, rs) && !matteBusy(c.media)) ensureMatte(c.media, rs); }));
    } else if (panel === "cvol") {
      const c = target(); shown = c?.id;
      if (!c) return side.replaceChildren(head("Громкость"), h("p.muted", {}, "Добавьте видео."));
      const pct = (v) => Math.round(v * 100) + " %";
      side.replaceChildren(head("Громкость клипа", (c.volume ?? 1) !== 1 || c.mute ? () => { begin(); delete c.volume; delete c.mute; setVolume(); renderPanel(); save(); } : null),
        h("div.sliders", {}, slider("Громкость", () => c.volume ?? 1, (v) => { c.volume = v; delete c.mute; setVolume(); }, { min: 0, max: 2, def: 1, show: pct }),
          slider("Плавное появление", () => c.fadeIn || 0, (v) => { if (v > 0) c.fadeIn = v; else delete c.fadeIn; setVolume(); }, { min: 0, max: Math.min(5, len(c) / 2), step: 0.1, def: 0, show: (v) => (v ? v.toFixed(1).replace(".", ",") + " с" : "нет") }),
          slider("Плавное затухание", () => c.fadeOut || 0, (v) => { if (v > 0) c.fadeOut = v; else delete c.fadeOut; setVolume(); }, { min: 0, max: Math.min(5, len(c) / 2), step: 0.1, def: 0, show: (v) => (v ? v.toFixed(1).replace(".", ",") + " с" : "нет") })),
        h("button.check" + (c.mute ? ".on" : ""), { onclick: () => { begin(); c.mute = !c.mute; if (!c.mute) delete c.mute; setVolume(); renderPanel(); save(); } }, h("i", {}, c.mute ? icon("check", 14) : null), "Без звука"),
        h("button.btn.wide", { onclick: () => { begin(); for (const x of P.clips) { if (c.mute) x.mute = true; else delete x.mute; if ((c.volume ?? 1) !== 1) x.volume = c.volume; else delete x.volume; } setVolume(); layout(); save(); toast("Так же — у всех клипов"); } }, "Так же у всех клипов"),
        h("button.btn.wide", { "data-extract": "1", onclick: extractAudio }, "Звук отдельно — своим отрезком"),
        h("p.hint", {}, "Только этот клип. Громче 100 % слышно в готовом видео. Общая громкость видео, музыка и голос — во вкладке «Звук»."));
    } else if (panel === "transition") {
      const i = P.clips.findIndex((c) => c.id === trSel), c = P.clips[i];
      if (!c || i >= P.clips.length - 1) return side.replaceChildren(head("Переход"), h("p.hint", {}, "Нажмите на значок перехода на стыке двух клипов на дорожке."));
      const tr = c.tr || { kind: "none", dur: 0.6 };
      const ch = (fn) => { begin(); fn(); layout(); renderPanel(); save(); preview(); };
      const preview = () => { const s0 = startOf(i + 1); pause(); seek(Math.max(0, s0 - (c.tr?.dur || 0.6) / 2 - 0.4)); stopAt = Math.min(total(), s0 + (c.tr?.dur || 0.6) / 2 + 0.4); play(); };
      side.replaceChildren(head("Переход"),
        h("p.hint", {}, tr.kind === "dissolve" ? `Между клипами ${i + 1} и ${i + 2}. Наплыв — клипы накладываются и плавно перетекают, как в CapCut; ролик короче на длину наплыва.` : `Между клипами ${i + 1} и ${i + 2}. Переход закрывает кадр и открывает следующий; текст и субтитры остаются поверх.`),
        h("div.tiles", {}, [...TRANSITIONS.filter(([k]) => k === "none"), ...favSort("transition", TRANSITIONS.filter(([k]) => k !== "none"))].map(([k, n]) => h("button" + (tr.kind === k ? ".on" : ""), { onclick: () => ch(() => { useRecent("transition", k); if (k === "none") delete c.tr; else c.tr = { ...tr, kind: k }; }) }, n, k !== "none" && favStar("transition", k, renderPanel)))),
        tr.kind !== "none" ? slider("Длительность", () => c.tr.dur || 0.6, (v) => { c.tr.dur = v; draw(); }, { min: 0.2, max: 2, def: 0.6, show: (v) => v.toFixed(1).replace(".", ",") + " с" }) : null,
        tr.kind !== "none" ? h("div.row-btns", {}, h("button.btn.sm", { onclick: preview }, "Показать"),
          h("button.btn.sm", { onclick: () => ch(() => { P.clips.forEach((x, k) => { if (k < P.clips.length - 1) x.tr = { ...c.tr }; }); }) }, "Применить ко всем стыкам")) : null);
      side.querySelector("input[type=range]")?.addEventListener("change", () => { save(); preview(); });
    } else if (panel === "speed") {
      const c = target(); shown = c?.id;
      if (!c) return side.replaceChildren(head("Скорость"), h("p.muted", {}, "Добавьте видео."));
      const ci = P.clips.indexOf(c), at = startOf(ci);
      // после правки линия остаётся там же в исходнике (тот же кадр), а не прыгает в начало клипа
      const keep = () => { const loc = locate(t); return loc && loc.clip === c ? srcAt(c, loc.local) : null; };
      const done = (src = keep()) => { layout(); seek(src == null ? at + 0.01 : startOf(ci) + Math.min(outAt(c, src), len(c) - 0.02)); renderPanel(); save(); };
      const set = (v) => { begin(); const i0 = P.clips.indexOf(c), e0 = startOf(i0) + len(c), l0 = len(c); delete c.curve; if (v === 1) delete c.speed; else c.speed = v; ripple(e0, len(c) - l0); done(); };
      const cur = sp(c), srcLen = c.out - c.in, mode = c.curve ? 1 : speedTab;
      const tabs = h("div.seg", {}, ["Обычная", "Кривая"].map((n, i) => h("button" + (mode === i ? ".on" : ""), { onclick: () => { speedTab = i; if (i === 0 && c.curve) { begin(); delete c.curve; done(); } else renderPanel(); } }, n)));
      const info = h("p.speed-info", {});
      // секунды — сразу, пока тянете: длина клипа на экране, длина ролика, ширина клипа на таймлайне
      const live = () => {
        info.replaceChildren(h("span", {}, "Было ", h("b", {}, fmtTime(srcLen, true))), h("span", {}, " → стало ", h("b", {}, fmtTime(len(c), true))));
        tAll.textContent = fmtTime(total());
        const el = track.querySelector(`.clip[data-id="${c.id}"]`); if (el) { el.style.width = len(c) * pps + "px"; const s = el.querySelector(".clip-len"); if (s) s.textContent = fmtTime(len(c), true); }
      };
      live();
      // как в Resolve/Premiere: обработка кадров, смаз при ускорении, звук, обратный ход, стоп-кадр, естественное слоумо
      const slowNow = c.curve ? c.curve.some(([, v]) => v < 1) : cur < 1, fastNow = c.curve ? c.curve.some(([, v]) => v > 1) : cur > 1;
      const setc = (fn) => { begin(); fn(); layout(); setVolume(); renderPanel(); save(); };
      const segRow = (label, opts, on, pick, attr, hint) => [h("div.sl-top", {}, label),
        h("div.seg.retime", {}, opts.map(([k, n]) => h("button" + (on === k ? ".on" : ""), { ["data-" + attr]: k, onclick: () => pick(k) }, n))), hint ? h("p.hint", {}, hint) : null];
      const im = interpOf(c), mf = mediaFps(c.media), fo = filmFps(), nat = mf && mf >= fo * 1.8 ? fo / mf : 0;
      const au = autoInterp(c, P, motions);
      const IM_HINT = { auto: `Авто выбрал «${interpName(au.mode)}»: ${au.why}.`, nearest: "Кадры исходника повторяются (как в Resolve «Nearest»). Быстро, при сильном замедлении — рывками.",
        blend: "Соседние кадры плавно перетекают друг в друга. Плавнее, но с лёгким двоением.",
        flow: "Сборщик дорисовывает промежуточные кадры по движению (оптический поток). Видно в готовом видео.",
        flowhq: "Оптический поток в высоком качестве: точнее на краях и руках, сборка дольше." };
      const natBtn = nat ? h("button.btn.wide" + (Math.abs(cur - nat) < 1e-3 && !c.curve ? ".on" : ".primary"), { "data-natural": "1", onclick: () => set(nat) }, h("b", {}, `Естественное слоумо ×${String(Math.round(nat * 1000) / 1000).replace(".", ",")}`), h("small", {}, `снято ${mf} к/с — каждый кадр настоящий`)) : null;
      // главное (множители, «Точно», естественное слоумо) — сверху; тонкие настройки — в «Дополнительно» (как в Resolve)
      const smooth = h("details.adv" + (settings.get("speedAdv") ? "" : ""), { open: !!settings.get("speedAdv") || !!(c.interp || c.shutter || c.pitch || c.reverse || P.fps), ontoggle: (e) => settings.set("speedAdv", e.target.open) },
        h("summary", {}, "Дополнительно: обработка кадров, звук, обратный ход, частота"),
        ...segRow("Обработка кадров", INTERP, im,
          (k) => setc(() => { delete c.smooth; if (k === "auto") delete c.interp; else c.interp = k; }), "interp", IM_HINT[im]),
        ...(fastNow || c.shutter ? segRow("Смаз при ускорении", [["0", "Нет"], ["180", "180°"], ["360", "360°"]], String(c.shutter || 0),
          (k) => setc(() => { if (k === "0") delete c.shutter; else c.shutter = +k; }), "shutter", "Как выдержка камеры: кадры исходника усредняются — движение смазывается, а не скачет. Видно в готовом видео.") : []),
        ...segRow("Звук", [["keep", "Голос как есть"], ["natural", "Натуральный"], ["mute", "Без звука"]], c.pitch || "keep",
          (k) => setc(() => { if (k === "keep") delete c.pitch; else c.pitch = k; }), "pitch", c.pitch === "natural" ? "Как у плёнки: медленнее — ниже, быстрее — выше." : null),
        h("div.row-btns", {}, h("button.btn.sm" + (c.reverse ? ".on" : ""), { "data-reverse": "1", onclick: () => setc(() => { if (c.reverse) delete c.reverse; else c.reverse = true; }) }, "⟲ Обратный ход"),
          h("button.btn.sm", { "data-freeze": "1", onclick: freezeHere }, "❚❚ Стоп-кадр здесь")),
        c.reverse ? h("p.hint", {}, "В превью обратный ход идёт по кадрам и без звука, в готовом видео — плавно, звук задом наперёд.") : null,
        ...(!mf ? segRow("Снято с частотой (к/с)", [["24", "24"], ["25", "25"], ["30", "30"], ["50", "50"], ["60", "60"], ["120", "120"]], "",
          (k) => setc(() => { (P.media[c.media] ||= {}).fps = +k; }), "srcfps", "Скажите, с какой частотой снят клип, — появится «Естественное слоумо».") : []),
        ...segRow("Частота ролика (к/с)", [["", "Как съёмка"], ["24", "24"], ["25", "25"], ["30", "30"], ["50", "50"], ["60", "60"]], String(P.fps || ""),
          (k) => setc(() => { if (k) P.fps = +k; else delete P.fps; }), "fps"));
      if (mode === 0) {
        side.replaceChildren(head("Скорость", (cur !== 1 || c.curve) && (() => set(1))), tabs, info,
          slowNow ? h("p.hint", { "data-slowhint": "1" }, "В превью замедление — смешиванием соседних кадров копии. Дорисовка кадров по движению («Плавное слоумо», оптический поток) — только в готовом видео.") : null,
          h("div.tiles", {}, [0.25, 0.5, 0.75, 1, 1.25, 1.5, 2, 3, 4].map((v) => h("button" + (!c.curve && Math.abs(cur - v) < 1e-6 ? ".on" : ""), { onclick: () => set(v) }, String(v).replace(".", ",") + "×"))),
          slider("Точно", () => cur, (v) => { c.speed = Math.round(v * 100) / 100; live(); }, { min: 0.25, max: 4, step: 0.05, def: 1, show: (v) => v.toFixed(2).replace(".", ",") + "×" }),
          natBtn, smooth,
          h("p.hint", {}, "Для выбранного клипа. Звук ускоряется и замедляется без изменения тона."));
        side.querySelector("input[type=range]").addEventListener("change", () => done());
      } else {
        const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
        const mine = settings.get("myCurves") || [];
        const preset = CURVES.find(([, , pts]) => same(pts, c.curve)) || mine.find(([, , pts]) => same(pts, c.curve));
        const pick = (pts) => { begin(); delete c.speed; c.curve = pts.map((p) => [...p]); curveSel = -1; done(); };
        const tile = (k, n, pts, extra) => h("button" + ((k === "custom" ? c.curve && !preset : preset && preset[0] === k) ? ".on" : ""), { "data-curve": k, onclick: () => { if (k !== "custom") useRecent("curve", k); pick(pts); } }, curveIcon(pts), h("span", {}, n), extra);
        const graph = c.curve ? curveEditor(c, done, live) : null;
        const saveMine = async () => {
          const name = await askText("Название шаблона", "Мой " + (mine.length + 1));
          if (!name) return;
          settings.set("myCurves", [...mine, ["my" + uid(), name.slice(0, 24), c.curve.map((p) => [...p])]]); renderPanel(); toast("Шаблон сохранён");
        };
        const dropMine = (k) => (e) => { e.stopPropagation(); settings.set("myCurves", mine.filter((x) => x[0] !== k)); renderPanel(); };
        side.replaceChildren(head("Скорость", c.curve && (() => set(1))), tabs,
          ...(c.curve ? [info, graph, smooth] : [h("p.hint", {}, "Нажмите «Своя» или шаблон — появится кривая с точками.")]),
          h("div.tiles.curves", {}, tile("custom", "Своя", c.curve && !preset ? c.curve : [[0, 1], [0.25, 1], [0.5, 1], [0.75, 1], [1, 1]]),
            ...mine.map(([k, n, pts]) => tile(k, n, pts, h("span.star", { onclick: dropMine(k), title: "Убрать шаблон" }, "×"))),
            ...favSort("curve", CURVES).map(([k, n, pts]) => tile(k, n, pts, favStar("curve", k, renderPanel)))),
          c.curve ? h("div.row-btns", {}, h("button.btn.sm", { onclick: saveMine }, "Сохранить кривую как шаблон")) : null);
      }
    } else if (panel === "mask") {   // маски — элементы графики (маска видео): здесь только «добавить»
      const addRow = h("div.tiles", {}, MASK_SHAPES.filter(([k]) => k !== "none").map(([k, n]) => h("button.mtile", { "data-mask-add": k, onclick: () => addMask(k) }, maskIcon(k), h("span", {}, n))));
      const n = (P.scene?.elements || []).filter((e) => e.kind === "vmask").length;
      side.replaceChildren(head(sel && P.clips.some((c) => c.id === sel) ? "Маска клипа " + (P.clips.findIndex((c) => c.id === sel) + 1) : "Маска"),
        h("p.hint", {}, "Маска — видно только то, что внутри фигуры; вокруг — чёрный, цвет или картинка. Живёт на дорожке «Графика»: её можно двигать по времени, тянуть за края и анимировать ключами ◆."),
        h("div.sl-top", {}, "Добавить маску здесь"), addRow,
        n ? h("p.hint", {}, "Чтобы изменить маску, нажмите на неё на дорожке «Графика».") : null);
    } else if (panel === "text") {   // титры — элементы сцены: здесь только «добавить»
      const add = h("button.btn.primary.wide", { onclick: addText }, icon("plus", 18), "Добавить текст здесь");
      const n = (P.scene?.elements || []).filter((e) => e.kind === "title").length;
      side.replaceChildren(head("Текст"),
        h("p.hint", {}, "Свой текст поверх видео: заголовок, подпись, призыв. Не зависит от речи. Стили, шрифты, цвета и анимации — те же, что у субтитров. Живёт на дорожке «Графика»."),
        add, n ? h("p.hint", {}, "Чтобы изменить текст, нажмите на него на дорожке «Графика» или прямо на видео.") : null);
    } else if (panel === "baked" || (panel === "overlay" && objView === "baked")) {
      side.replaceChildren(head("Готовый кусок"), ...bakedPanel());
    } else if (panel === "overlay") {
      const o = P.overlays.find((x) => x.id === ovSel);
      const add = h("button.btn.primary.wide", { onclick: () => { pause(); openOverlayPicker({ onImage: addOverlayImage, onVideo: addOverlayVideo, onShape: addShape, shapes: SHAPES, onClip: (rec) => addClips([rec]) }); } }, icon("plus", 18), "Добавить наложение здесь");
      if (!o) return side.replaceChildren(head("Наложение"),
        h("p.hint", {}, "Фото, стикер или видео поверх основного видео — например, картинка-в-картинке, логотип, скриншот. Каждое наложение живёт на своей дорожке: его можно двигать по времени, тянуть за края, поднимать выше других."),
        add, h("div.sl-top", {}, "Линии и стрелки"), h("div.seg.shapes", {}, SHAPES.map(([k, n]) => h("button", { "data-shape": k, onclick: () => addShape(k) }, n))),
        P.overlays.length ? h("p.hint", {}, "Чтобы изменить наложение, нажмите на него на дорожке внизу или прямо на видео.") : null);
      const ch = (fn) => { begin(); fn(); layoutOvs(); syncOv(); draw(); renderPanel(); save(); };
      const osl = (label, key, min, max, show, step) => OV_KEYS.includes(key)
        ? slider(label, () => ovNow(o)[key], (v) => { const had = !!objKeyAt(o, t - o.start); ovEdit(o)[key] = v; if (o.keys?.length && !had) layoutOvs(); }, { min, max, step, def: OV_DEFAULT[key], show })   // с ключами — правка в этом месте
        : slider(label, () => o[key] ?? OV_DEFAULT[key], (v) => { o[key] = v; }, { min, max, step, def: OV_DEFAULT[key], show });
      const pct = (v) => Math.round(v * 100), sec = (v) => v.toFixed(2).replace(".", ",") + " с";
      const tiles = (list, on, pick, fav) => h("div.tiles", {}, (fav ? favSort(fav, list) : list).map(([k, n]) => h("button" + (on === k ? ".on" : ""), { onclick: () => { if (fav) useRecent(fav, k); pick(k); } }, n, fav && k !== "none" && favStar(fav, k, renderPanel))));
      const sz = ovSize(o) || { w: 1, h: 1 }, fr = out(), cover = Math.max(1, (fr.h / fr.w) * (sz.w / sz.h));
      const maxL = Math.max(0, ...P.overlays.map((x) => x.layer | 0));
      const m = o.mask && o.mask.shape !== "none" ? o.mask : null;
      // маска с ключами: ползунок правит ключ в этом месте (как у наложения)
      const maskNow = (ob) => ({ ...MASK_DEFAULT, ...ob.mask, ...(ob.mask.keys?.length ? keyedAt(ob.mask.keys, t - ob.start, MASK_KEYS, { ...MASK_DEFAULT, ...ob.mask }) : {}) });
      const mslider = (label, key, min, max, def) => slider(label, () => maskNow(o)[key], (v) => { (o.mask.keys?.length && t >= o.start && t < o.end ? addObjKey(o.mask, t - o.start, MASK_KEYS, maskNow(o)) : o.mask)[key] = v; }, { min, max, def });
      let body;
      const shapeBox = o.kind === "shape" ? [
        h("div.seg.shapes", {}, SHAPES.map(([k, n]) => h("button" + ((o.shape || SHAPE_DEFAULT.shape) === k ? ".on" : ""), { onclick: () => ch(() => { o.shape = k; }) }, n))),
        slider("Толщина", () => o.width ?? SHAPE_DEFAULT.width, (v) => { o.width = v; }, { min: 0.002, max: 0.05, step: 0.001, def: SHAPE_DEFAULT.width, show: (v) => Math.round(v * 1000) }),
        (o.shape || "").startsWith("curve") && slider("Изгиб", () => o.bend ?? SHAPE_DEFAULT.bend, (v) => { o.bend = v; }, { min: -1, max: 1, step: 0.01, def: SHAPE_DEFAULT.bend, show: (v) => Math.round(v * 100) }),
        slider("Высота рамки", () => o.aspect ?? SHAPE_DEFAULT.aspect, (v) => { o.aspect = v; }, { min: 0.05, max: 1.5, step: 0.01, def: SHAPE_DEFAULT.aspect, show: (v) => Math.round(v * 100) + " %" }),
        slider("Прорисовка", () => o.draw ?? SHAPE_DEFAULT.draw, (v) => { o.draw = v; }, { min: 0, max: 3, step: 0.05, def: SHAPE_DEFAULT.draw, show: (v) => (v ? v.toFixed(2).replace(".", ",") + " с" : "сразу") }),
        slider("Свечение", () => o.glow ?? 0, (v) => { o.glow = v; }, { min: 0, max: 1, step: 0.01, def: 0, show: pct }),
        h("div.sl-top", {}, "Цвет"), colorPicker(() => o.color || SHAPE_DEFAULT.color, (v) => { o.color = v; draw(); save(); }, begin),
        (o.glow || 0) > 0 && [h("div.sl-top", {}, "Цвет свечения"), colorPicker(() => o.glowColor || SHAPE_DEFAULT.glowColor, (v) => { o.glowColor = v; draw(); save(); }, begin)]] : [];
      const pmBusy = o.behind && Object.keys(personRanges(o)).some((k) => busyOf(k)?.text === "Вырезаю человека");
      const pmMiss = o.behind && !pmBusy && Object.entries(personRanges(o)).some(([k, rs]) => !persons.get(k) || !covered(persons.get(k), rs));
      const behindBox = [h("button.check" + (o.behind ? ".on" : ""), { "data-behind": "1", onclick: () => { ch(() => { if (o.behind) delete o.behind; else o.behind = true; }); if (o.behind) ensurePerson(o); } },
          h("i", {}, o.behind ? icon("check", 14) : null), "За человеком (рисунок уходит за голову и руки)"),
        o.behind && h("p.hint", {}, pmBusy ? "Сборщик вырезает человека нейросетью — пару минут на минуту видео. Можно работать дальше."
          : pmMiss ? h("span", {}, "Маски человека для этого места ещё нет. ", h("button.link", { onclick: () => ensurePerson(o) }, "Вырезать человека")) : "Человек из кадра — поверх рисунка; в превью маска уменьшенная, в готовом видео — точная.")];
      if (ovTab === 0) body = [
        ...shapeBox, ...behindBox,
        h("p.hint", {}, "Двигайте пальцем прямо на видео, двумя пальцами — размер и поворот."),
        h("div.seg", {}, h("button", { onclick: () => ch(() => Object.assign(o, { x: 0.5, y: 0.5, scale: Math.round(cover * 100) / 100, rot: 0 })) }, "На весь кадр"),
          h("button", { onclick: () => ch(() => Object.assign(o, { x: 0.5, y: 0.5 })) }, "По центру")),
        osl("Размер", "scale", 0.05, 2.5, pct), osl("Прозрачность", "opacity", 0, 1, pct),
        ...(o.kind === "video" ? [h("div.sl-top", {}, "Звук этого видео"),
          slider("Громкость", () => o.volume ?? 0, (v) => { o.volume = v; syncOv(); }, { min: 0, max: 2, def: 1, show: pct }),
          ...((o.volume ?? 0) > 0 ? [slider("Плавное начало", () => o.fadeIn ?? 0, (v) => { o.fadeIn = v; }, { min: 0, max: Math.min(5, o.end - o.start), def: 0, show: sec }),
            slider("Плавный конец", () => o.fadeOut ?? 0, (v) => { o.fadeOut = v; }, { min: 0, max: Math.min(5, o.end - o.start), def: 0, show: sec })]
            : [h("p.hint", {}, "Сейчас без звука. Поднимите громкость — звук наложения смешается со звуком ролика и уйдёт в готовое видео.")])] : []),
        ...(o.kind === "shape" ? [] : [h("div.sl-top", {}, "Хромакей (убрать зелёный или синий фон)"),
          h("div.seg", {}, [["", "Нет"], ["#00d000", "Зелёный"], ["#0050ff", "Синий"]].map(([c, n]) => h("button" + ((o.chroma ? o.chroma.color : "") === c ? ".on" : ""), { "data-chroma": c || "off", onclick: () => ch(() => { if (!c) delete o.chroma; else o.chroma = { ...CHROMA_DEFAULT, ...(o.chroma || {}), color: c }; }) }, n)),
            h("input", { type: "color", value: o.chroma?.color || "#00d000", "aria-label": "Свой цвет фона", oninput: (e) => { begin(); o.chroma = { ...CHROMA_DEFAULT, ...(o.chroma || {}), color: e.target.value }; draw(); save(); } })),
          ...(o.chroma ? [slider("Сила (сколько цвета убрать)", () => o.chroma.sim, (v) => { o.chroma.sim = v; }, { min: 0, max: 0.8, def: CHROMA_DEFAULT.sim, step: 0.01, show: pct }),
            slider("Мягкость края", () => o.chroma.soft, (v) => { o.chroma.soft = v; }, { min: 0, max: 0.5, def: CHROMA_DEFAULT.soft, step: 0.01, show: pct }),
            slider("Убрать ореол", () => o.chroma.spill, (v) => { o.chroma.spill = v; }, { min: 0, max: 1, def: CHROMA_DEFAULT.spill, step: 0.05, show: pct })] : [])]),
        h("div.sl-top", {}, "Смешивание"), tiles(BLENDS.map(([k, n]) => [k, n]), o.blend || "normal", (k) => ch(() => { if (k === "normal") delete o.blend; else o.blend = k; })),
        blendOf(o.blend) ? h("p.hint", {}, "Со смешиванием наложение лежит прямо на видео — под обычными наложениями и текстом. «Осветление» убирает чёрный фон (блики, огонь, пыль), «Умножение» — белый.") : null,
        osl("Поворот", "rot", -180, 180, (v) => Math.round(v) + "°", 1),
        osl("Скругление углов", "radius", 0, 1, pct),
        h("button.check" + (o.flip ? ".on" : ""), { onclick: () => ch(() => { o.flip = !o.flip; }) }, h("i", {}, o.flip ? icon("check", 14) : null), "Отразить зеркально"),
        h("div.layers", {}, h("small.muted", {}, "Слой"),
          h("button", { disabled: !(o.layer | 0), onclick: () => ch(() => { o.layer = Math.max(0, (o.layer | 0) - 1); }) }, "Ниже"),
          h("button", { onclick: () => ch(() => { o.layer = (o.layer | 0) + 1; }) }, "Выше"),
          h("small.muted", {}, `${(o.layer | 0) + 1} из ${maxL + 1}`)),
        h("button.check" + (o.top ? ".on" : ""), { "data-ovtop": "1", onclick: () => ch(() => { if (o.top) delete o.top; else o.top = true; }) }, h("i", {}, o.top ? icon("check", 14) : null), "Поверх текста и субтитров"),
        curveRow(objKeyAt(o, t - o.start), o.keys)];
      else if (ovTab === 1) body = [
        h("div.sl-top", {}, "Появление"), tiles(OV_IN, o.in ?? OV_DEFAULT.in, (k) => ch(() => { o.in = k; }), "ov-in"), ...((o.in ?? OV_DEFAULT.in) !== "none" ? [osl("Длительность появления", "inDur", 0.05, 2, sec), ...easePicker(o.inEase, (k) => ch(() => { o.inEase = k; }))] : []),
        h("div.sl-top", {}, "Исчезание"), tiles(OV_OUT, o.out ?? OV_DEFAULT.out, (k) => ch(() => { o.out = k; }), "ov-out"), ...((o.out ?? OV_DEFAULT.out) !== "none" ? [osl("Длительность исчезания", "outDur", 0.05, 2, sec), ...easePicker(o.outEase, (k) => ch(() => { o.outEase = k; }))] : []),
        h("div.sl-top", {}, "Пока на экране"), tiles(OV_LOOP, o.loop ?? OV_DEFAULT.loop, (k) => ch(() => { o.loop = k; }), "ov-loop")];
      else body = [
        h("p.hint", {}, "Оставляет видимой только часть наложения, края можно растушевать."),
        tiles(MASK_SHAPES, m ? m.shape : "none", (k) => ch(() => { if (k === "none") delete o.mask; else o.mask = { ...MASK_DEFAULT, w: 0.9, h: 0.9, ...(o.mask || {}), shape: k }; })),
        ...(m ? [m.shape !== "line" && m.shape !== "band" ? slider("Размер (целиком)", () => maskNow(o).w, (v) => {
            const now = maskNow(o), r = now.h / Math.max(1e-6, now.w), k = o.mask.keys?.length && t >= o.start && t < o.end ? addObjKey(o.mask, t - o.start, MASK_KEYS, now) : o.mask;
            k.w = v; k.h = clamp(v * r, 0.01, 4); }, { min: 0.03, max: 2, def: 0.9, show: (v) => Math.round(v * 100) + " %" }) : null,
          mslider("Ширина", "w", 0.05, 1.5, 0.9), mslider("Высота", "h", 0.03, 1.5, 0.9), mslider("Место: влево — вправо", "x", 0, 1, 0.5), mslider("Место: вверх — вниз", "y", 0, 1, 0.5),
          slider("Растушёвка края", () => o.mask.feather, (v) => { o.mask.feather = v; }, { min: 0, max: 0.5, def: MASK_DEFAULT.feather }),
          slider("Поворот маски", () => o.mask.rot, (v) => { o.mask.rot = v; }, { min: -180, max: 180, step: 1, def: 0, show: (v) => Math.round(v) + "°" }),
          h("button.check" + (m.invert ? ".on" : ""), { onclick: () => ch(() => { o.mask.invert = !m.invert; }) }, h("i", {}, m.invert ? icon("check", 14) : null), "Наоборот: убрать то, что внутри"),
          h("div.keys", {}, h("button.btn.sm" + (objKeyAt(o.mask, t - o.start) ? ".primary" : ""), { "data-maskkey": "add", onclick: () => { if (t < o.start || t >= o.end) return toast("Поставьте линию на это наложение"); begin(); addObjKey(o.mask, t - o.start, MASK_KEYS, maskNow(o)); layoutOvs(); draw(); renderPanel(); save(); } }, "◆ ", objKeyAt(o.mask, t - o.start) ? "Ключ маски здесь" : "Ключ маски"),
            h("button.btn.sm", { disabled: !objKeyAt(o.mask, t - o.start), onclick: () => { begin(); o.mask.keys = o.mask.keys.filter((k) => k !== objKeyAt(o.mask, t - o.start)); if (!o.mask.keys.length) delete o.mask.keys; draw(); renderPanel(); save(); } }, "Убрать")),
          h("p.hint", {}, o.mask.keys?.length ? "Маска движется по ключам: переставьте линию и поменяйте размер или место — там появится ключ." : "Чтобы маска росла или ехала: «◆ Ключ маски», потом переставьте линию и поменяйте её размер или место."),
          curveRow(objKeyAt(o.mask, t - o.start), o.mask.keys)] : []),
        h("div.sl-top.strong", {}, "Обводка и тень"),
        slider("Обводка", () => o.ring ?? 0, (v) => { o.ring = v; }, { min: 0, max: 0.08, step: 0.001, def: 0, show: (v) => Math.round(v * 1000) }),
        (o.ring || 0) > 0 && colorPicker(() => o.ringColor || "#ffffff", (v) => { o.ringColor = v; draw(); save(); }, begin),
        slider("Тень", () => o.shadow ?? 0, (v) => { o.shadow = v; }, { min: 0, max: 1, step: 0.01, def: 0, show: (v) => Math.round(v * 100) + " %" })];
      side.replaceChildren(head("Наложение · " + ["Вид", "Анимация", "Маска"][ovTab]),
        h("div.ov-name", {}, icon(o.kind === "video" ? "film" : o.kind === "shape" ? "arrow" : "photo", 16), h("span", {}, ovName(o))),
        h("div.sliders", {}, body.filter(Boolean)));
    } else if (panel === "scene") {
      const tel = objView !== "sc-anim" && titleEl(), vel = objView !== "sc-anim" && vmaskEl();
      side.replaceChildren(...(tel ? titlePanel(tel, head) : vel ? vmaskPanel(vel, head) : [head("Графика"), ...scenePanel()]));
    } else if (panel === "cloud") {
      const c = P.clouds.find((x) => x.id === cloudSel);
      const csl = (label, key, min, max, show) => CLOUD_KEYS.includes(key)
        ? slider(label, () => clNow(c)[key], (v) => { const had = c.keys?.length && objKeyAt(c, t - c.start); objEdit(c, CLOUD_KEYS, clNow(c))[key] = v; if (c.keys?.length && !had) layoutClouds(); }, { min, max, def: CLOUD_DEFAULT[key], show })
        : slider(label, () => c[key] ?? CLOUD_DEFAULT[key], (v) => { c[key] = v; }, { min, max, def: CLOUD_DEFAULT[key], show });
      side.replaceChildren(head("Облако"),
        h("p.hint", {}, "Мягкое затемнение, чтобы текст читался на любом фоне. Живёт на своей дорожке: его можно двигать по времени, растягивать за края и удалять."),
        ...(c ? [h("p.hint", {}, "Двигайте облако пальцем прямо на видео, двумя пальцами — размер."),
          csl("Плотность", "a", 0.05, 1), csl("Ширина", "w", 0.1, 1.6), csl("Высота", "h", 0.03, 1.2), csl("Мягкость края", "soft", 0.05, 1),
          csl("Плавное появление", "fade", 0, 1.5, (v) => v.toFixed(2).replace(".", ",") + " с"),
          h("div.sl-top", {}, "Цвет"), colorPicker(() => c.color || "#000000", (v) => { c.color = v; draw(); save(); }, begin),
          h("p.hint", {}, c.keys?.length ? "С ключами облако плавно переезжает и меняет размер: поставьте линию в другое место и подвиньте его — там появится ключ."
            : "Чтобы облако переезжало от текста к тексту: «◆+» у ▶ — ключ здесь, потом переставьте линию и подвиньте облако."),
          curveRow(objKeyAt(c, t - c.start), c.keys)]
          : [h("button.btn.primary.wide", { onclick: addCloud }, icon("plus", 18), "Добавить облако здесь"), P.clouds.length ? h("p.hint", {}, "Чтобы изменить облако, нажмите на него на дорожке внизу.") : null].filter(Boolean)));
    } else if (panel === "sound") {
      const x = P.sounds.find((y) => y.id === sndSel);
      const add = h("button.btn.primary.wide", { onclick: () => { pause(); openSoundPicker({ onSound: addSound }); } }, icon("plus", 18), "Добавить музыку или звук здесь");
      const ch = (fn) => { begin(); fn(); layoutSnds(); syncSnd(); renderPanel(); save(); };
      const xsl = (label, key, min, max, def, show) => slider(label, () => x[key] ?? def, (v) => { x[key] = v; layoutSnds(); syncSnd(); }, { min, max, def, show });
      const pct = (v) => Math.round(v * 100) + " %", sec = (v) => v.toFixed(1).replace(".", ",") + " с";
      // выбран звук на дорожке — сверху его настройки (как в CapCut Pro), общий звук ролика — ниже
      const own = x ? [h("div.ov-name", {}, icon("sound", 16), h("span", {}, sndName(x))),
          slider("Громкость", () => sndVol(x), (v) => { const had = x.keys?.length && objKeyAt(x, t - x.start); objEdit(x, SND_KEYS, { volume: sndVol(x) }).volume = v; if (x.keys?.length && !had) layoutSnds(); else layoutSnds(); syncSnd(); }, { min: 0, max: 2, def: 1, show: pct }),
          curveRow(objKeyAt(x, t - x.start), x.keys),
          xsl("Плавное начало", "fadeIn", 0, Math.min(8, x.end - x.start), 0, sec), xsl("Плавный конец", "fadeOut", 0, Math.min(8, x.end - x.start), 0, sec),
          h("button.check" + (x.duck ? ".on" : ""), { onclick: () => ch(() => { x.duck = !x.duck; }) }, h("i", {}, x.duck ? icon("check", 14) : null), "Приглушать, когда говорят"),
          x.audio ? h("button.btn.wide" + (P.audios[x.audio]?.beats ? ".on" : ""), { "data-beats": "1", onclick: () => markBeats(x) }, P.audios[x.audio]?.beats ? `Ритм ${P.audios[x.audio].bpm || ""} уд/мин — убрать удары` : "Ритм: отметить удары") : null,
          h("button.check" + (x.asVoice ? ".on" : ""), { "data-asvoice": "1", onclick: () => ch(() => { if (x.asVoice) delete x.asVoice; else x.asVoice = true; }) }, h("i", {}, x.asVoice ? icon("check", 14) : null), "Обработка как у голоса"),
          x.duck ? slider("Тише под голосом", () => x.duckDb ?? DUCK.db, (v) => { x.duckDb = Math.round(v); syncSnd(); }, { min: -30, max: 0, step: 1, def: DUCK.db, show: (v) => Math.round(v) + " дБ" }) : null,
          ] : [];
      // общий звук ролика: голос, громкость видео, запись. Выбран звук — свёрнут (как Inspector: сверху только выбранное)
      const general = [h("div.sl-top.strong", {}, "Голос и звук видео"),
        slider("Громкость видео", () => P.volume, (v) => { P.volume = v; setVolume(); }, { min: 0, max: 2, def: 1, show: pct }),
        ...voiceBox(),
        h("div.sl-top.strong", {}, "Голос за кадром"),
        h("button.btn.wide" + (rec0 ? ".rec-on" : ""), { "data-voice-rec": "1", onclick: () => (rec0 ? stopVoice() : startVoice()) }, rec0 ? "■ Остановить запись" : "● Записать голос с места линии"),
        h("p.hint", {}, rec0 ? "Идёт запись — ролик играет без звука, говорите. Нажмите ещё раз, чтобы закончить." : "Ролик играет без звука, вы говорите — запись встанет на дорожку звука с этого места. Лучше в наушниках.")];
      side.replaceChildren(head(x ? (x.media ? sndName(x) : "Звук · " + sndName(x)) : "Звук"), ...own,
        h("div.sl-top.strong", {}, x ? "Ещё музыка или звук" : "Музыка и звуки"),
        add,
        ...(x ? [h("p.hint", {}, "Тяните звук на дорожке, за жёлтые края — обрезайте. Ключи громкости — ◆+ у ▶.")]
          : [P.sounds.length ? h("p.hint", {}, "Чтобы изменить звук, нажмите на него на дорожке внизу.") : h("p.hint", {}, "Фоновая музыка или звуковой эффект из «Для монтажа ПАК» или с устройства. Музыка сама встанет тише и будет приглушаться под голос.")]),
        x ? h("details.adv.snd-all", { open: !!settings.get("sndAll"), ontoggle: (e) => settings.set("sndAll", e.target.open) }, h("summary", {}, "Весь ролик: голос, громкость видео, запись голоса"), ...general) : null,
        ...(x ? [] : general));
    }
  }
  // ——— колёса цвета (как в Resolve): тени / середина / света — шайба (оттенок и сила) и яркость; формулы — app/js/curves.mjs
  function wheelsUI(g, cur) {
    const get = (k) => [...(cur().wheels?.[k] || [0, 0, 0])];
    const put = (k, w) => { const all = JSON.parse(JSON.stringify(cur().wheels || {})); all[k] = w.map((v) => Math.round(v * 1000) / 1000); g.wheels = all; draw(); };
    return [h("div.wheels", {}, WHEELS.map(([k, name]) => {
      const cv = h("canvas.wheel", { width: 220, height: 220, "data-wheel": k, "aria-label": "Колесо «" + name + "»" });
      const paint = () => {
        const c = cv.getContext("2d"), R = 100, [x, y] = get(k); c.clearRect(0, 0, 220, 220);
        for (let a = 0; a < 360; a += 3) { c.fillStyle = `hsl(${90 - a},70%,50%)`; c.beginPath(); c.moveTo(110, 110); c.arc(110, 110, R, ((a - 1.6) * Math.PI) / 180, ((a + 1.6) * Math.PI) / 180); c.fill(); }   // вверху — красный (как wheelRGB)
        const gr = c.createRadialGradient(110, 110, 0, 110, 110, R); gr.addColorStop(0, "#2c2c2e"); gr.addColorStop(0.92, "rgba(44,44,46,.55)"); gr.addColorStop(1, "rgba(44,44,46,0)");
        c.fillStyle = gr; c.beginPath(); c.arc(110, 110, R, 0, 7); c.fill();
        c.strokeStyle = "rgba(255,255,255,.25)"; c.beginPath(); c.moveTo(110, 20); c.lineTo(110, 200); c.moveTo(20, 110); c.lineTo(200, 110); c.stroke();
        c.fillStyle = "#fff"; c.strokeStyle = "#000"; c.lineWidth = 3; c.beginPath(); c.arc(110 + x * R, 110 - y * R, 11, 0, 7); c.fill(); c.stroke();
      };
      let drag = false;
      const move = (e) => { const r = cv.getBoundingClientRect(); let x = ((e.clientX - r.left) / r.width - 0.5) / (100 / 220), y = -((e.clientY - r.top) / r.height - 0.5) / (100 / 220); const d = Math.hypot(x, y); if (d > 1) { x /= d; y /= d; } const w = get(k); put(k, [x, y, w[2]]); paint(); };
      cv.addEventListener("pointerdown", (e) => { e.preventDefault(); begin(); drag = true; cv.setPointerCapture(e.pointerId); move(e); });
      cv.addEventListener("pointermove", (e) => { if (drag) move(e); });
      const up = () => { if (drag) { drag = false; save(); } };
      cv.addEventListener("pointerup", up); cv.addEventListener("pointercancel", up);
      cv.addEventListener("dblclick", () => { begin(); put(k, [0, 0, get(k)[2]]); paint(); save(); });
      requestAnimationFrame(paint);
      return h("div.wheel-box", {}, h("b", {}, name), cv, slider("Яркость", () => get(k)[2], (v) => { const w = get(k); w[2] = v; put(k, w); }, { min: -1, max: 1, def: 0 }));
    })), h("p.hint", {}, "Тяните шайбу к цвету — тени, середина или света уходят в этот оттенок; ползунок — светлее/темнее. Двойное касание — шайба в центр.")];
  }
  // ——— стопка LUT .cube (как ноды Resolve; из «Для монтажа ПАК» или с устройства → копия в MEGA): до 3, по порядку — выход одного
  // вход следующего; у каждого вкл/выкл, «Сила» (смешивание с входом), место — до основной коррекции или после кривых; порядок — за ≡
  let lutList = null;
  function lutUI(g, cur) {
    const stack = () => lutsOf(cur()).map((l) => ({ ...l }));
    const put = (arr, quiet) => { if (cur().lut) g.lut = undefined; g.luts = arr.length ? arr : undefined; if (!quiet) draw(); };   // g — Proxy: без delete
    const set = (arr) => { begin(); put(arr); renderPanel(); save(); };
    const S0 = stack(), out = []; needCube({ luts: S0 });   // состояние строки — не ждать перерисовки кадра
    const add = (l) => { const a = stack(); if (a.length >= LUT_MAX) return toast(`Не больше ${LUT_MAX} LUT — уберите один`, 3000); set([...a, l]); };
    const box = h("div.lut-stack", {});
    S0.forEach((L, i) => {
      const handle = h("span.lut-grip", { "data-lut-grip": i, "aria-label": "Перетащить" }, "≡");
      const card = h("div.lut-card" + (L.off ? ".off" : ""), { "data-lut-i": i },
        h("div.lut-row", {}, handle, h("b.lut-n", {}, `${i + 1}. ` + (L.name || L.path.split("/").pop().replace(/\.cube$/i, ""))),
          ((st) => h("span.lut-st" + (st.err ? ".err" : st.ok ? ".ok" : ""), { "data-lut-st": st.err ? "err" : st.ok ? "ok" : "loading", title: st.err || "" }, L.off ? "выкл" : st.err ? "⚠ ошибка" : st.ok ? "✓ применён" : "загружается…"))(lutState(L.path)),
          h("button.chip" + (L.off ? "" : ".on"), { "data-lut-on": i, title: "Включить / выключить", onclick: (e) => {   // мгновенно: только кадр и эта кнопка, панель не перестраивается
            const a = stack(); a[i].off = !a[i].off || undefined; begin(); put(a); save(); const b = e.currentTarget, off = !!a[i].off;
            b.classList.toggle("on", !off); b.textContent = off ? "Выкл" : "Вкл"; card.classList.toggle("off", off);
            const st = card.querySelector(".lut-st"), q = lutState(L.path); if (st) st.textContent = off ? "выкл" : q.err ? "⚠ ошибка" : q.ok ? "✓ применён" : "загружается…"; } }, L.off ? "Выкл" : "Вкл"),
          h("button.chip" + (L.pre ? ".on" : ""), { "data-lut-pre": i, title: "До основной коррекции (перевод из Log) или после кривых (вид)", onclick: () => { const a = stack(); a[i].pre = !a[i].pre || undefined; set(a); } }, L.pre ? "До коррекции" : "После"),
          h("button.icon-btn", { "data-lut-del": i, "aria-label": "Убрать", onclick: () => { const a = stack(); a.splice(i, 1); set(a); } }, "×")),
        lutState(L.path).err ? h("p.hint.lut-err", {}, "⚠ " + lutState(L.path).err + ". ", h("button.link", { "data-lut-retry": i, onclick: () => { cubeErr.delete(L.path); R?.lutFail?.delete(L.path); draw(); renderPanel(); } }, "Повторить")) : null,
        slider("Сила", () => lutsOf(cur())[i]?.k ?? 1, (v) => { const a = stack(); if (a[i]) { a[i].k = v; put(a, true); } }, { min: 0, max: 1, def: 1, show: (v) => Math.round(v * 100) + " %" }));
      // перетаскивание за ≡: карточка едет между соседями, на отпускании — новый порядок
      handle.addEventListener("pointerdown", (e) => {
        e.preventDefault(); card.classList.add("drag");
        const mv = (ev) => { const cards = [...box.children]; for (const c of cards) { if (c === card) continue; const r = c.getBoundingClientRect(), mid = r.top + r.height / 2;
          if (ev.clientY < mid && cards.indexOf(c) < cards.indexOf(card)) { box.insertBefore(card, c); break; }
          if (ev.clientY > mid && cards.indexOf(c) > cards.indexOf(card)) { box.insertBefore(card, c.nextSibling); } } };
        const up = () => { removeEventListener("pointermove", mv); removeEventListener("pointerup", up); removeEventListener("pointercancel", up); card.classList.remove("drag");
          const ord = [...box.children].map((c) => +c.dataset.lutI), a = stack(); if (ord.some((k, n) => k !== n)) set(ord.map((k) => a[k])); };
        addEventListener("pointermove", mv); addEventListener("pointerup", up); addEventListener("pointercancel", up);
      });
      box.append(card);
    });
    if (S0.length) out.push(h("div.sl-top.strong", {}, `Стопка LUT · ${S0.length} из ${LUT_MAX}`), box,
      h("button.link.danger-link", { "data-lut-off": "1", onclick: () => set([]) }, S0.length > 1 ? "Убрать все LUT" : "Убрать LUT"));
    const full = S0.length >= LUT_MAX;
    // без accept: на iPad «.cube» — неизвестный тип, и «Файлы» могли не дать его выбрать; проверяем сами
    const file = h("input", { type: "file", hidden: true, onchange: async () => { const f = file.files[0]; file.value = ""; if (!f) return;
      if (/\.(3dl|look|mga|csp|icc|xmp)$/i.test(f.name)) return toast("Это не .cube. Нужен 3D LUT в формате .cube — в Resolve: правой кнопкой по ноде → Generate LUT → 33 Point Cube", 7000);
      toast("LUT загружается…", 1500);
      try { const path = await addCubeFromDevice(f); add({ path, name: f.name.replace(/\.cube$/i, ""), k: 1 }); } catch (e) { toast("LUT не применён: " + e.message, 6000); } } });
    out.push(h("div.sl-top.strong", {}, S0.length ? (full ? "Стопка полная" : "+ Ещё LUT") : "Выбрать LUT"), file,
      h("button.btn.wide" + (full ? ".dis" : ""), { onclick: () => (full ? add() : file.click()) }, icon("device", 16), "Файл .cube с устройства"));
    if (!lutList) { lutList = []; packCubes().then((l) => { lutList = l; if (panel === "color") renderPanel(); }).catch(() => {}); }
    const used = new Set(S0.map((l) => l.path));
    out.push(lutList.length ? h("div.list.luts", {}, lutList.map((f) => h("button.item" + (used.has(f.path + "/" + f.name) ? ".picked" : ""), { "data-lut": f.name, onclick: () => add({ path: f.path + "/" + f.name, name: f.name.replace(/\.cube$/i, ""), k: 1 }) },
      icon("color"), h("span.item-main", {}, h("b", {}, f.name.replace(/\.cube$/i, "")), h("small", {}, f.path.replace(/^Для монтажа ПАК\/?/, "") || "ПАК")))))
      : h("p.hint", {}, "Положите файлы .cube в любую папку «Для монтажа ПАК» — они появятся здесь."));
    out.push(h("p.hint", {}, `До ${LUT_MAX} LUT, как ноды в Resolve: сверху вниз, выход одного — вход следующего. «До коррекции» — раньше ползунков (перевод из Log), «После» — после кривых (вид). ≡ — перетащить. Сборщик ставит те же файлы в готовое видео.`));
    return out;
  }
  // ——— кривые: яркость (на все каналы) и красный, зелёный, синий; касание — новая точка, тянуть — двигать, утащить за край — удалить
  let curveCh = "l";
  function curvesUI(g, cur) {
    const pts = () => (cur().curves?.[curveCh]?.length ? cur().curves[curveCh].map((p) => [...p]) : [[0, 0], [1, 1]]);
    const put = (p, fin) => { const all = JSON.parse(JSON.stringify(cur().curves || {})); if (fin && isIdentity(p)) delete all[curveCh]; else all[curveCh] = p.map(([x, y]) => [Math.round(x * 1000) / 1000, Math.round(y * 1000) / 1000]).sort((a, b) => a[0] - b[0]); g.curves = all; draw(); };
    const S = 300, M = 12, cv = h("canvas.curvebox", { width: S + 2 * M, height: S + 2 * M, "data-curve": curveCh, "aria-label": "Кривая" });
    const COL = { l: "#ffffff", r: "#ff453a", g: "#32d74b", b: "#0a84ff" };
    const paint = () => {
      const c = cv.getContext("2d"), p = pts(); c.clearRect(0, 0, cv.width, cv.height);
      c.fillStyle = "#111113"; c.fillRect(M, M, S, S); c.strokeStyle = "rgba(255,255,255,.12)"; c.lineWidth = 1;
      for (let i = 1; i < 4; i++) { c.beginPath(); c.moveTo(M + (S * i) / 4, M); c.lineTo(M + (S * i) / 4, M + S); c.moveTo(M, M + (S * i) / 4); c.lineTo(M + S, M + (S * i) / 4); c.stroke(); }
      c.beginPath(); c.moveTo(M, M + S); c.lineTo(M + S, M); c.stroke();
      for (const k of CURVE_CH) if (k !== curveCh && cur().curves?.[k]) { const T = curveTable(cur().curves[k]); c.strokeStyle = COL[k] + "55"; c.beginPath(); T.forEach((v, i) => c.lineTo(M + (S * i) / 255, M + S - v * S)); c.stroke(); }
      const T = curveTable(p); c.strokeStyle = COL[curveCh]; c.lineWidth = 2.5; c.beginPath(); T.forEach((v, i) => c.lineTo(M + (S * i) / 255, M + S - v * S)); c.stroke();
      c.fillStyle = "#fff"; c.strokeStyle = "#000"; c.lineWidth = 2; for (const [x, y] of p) { c.beginPath(); c.arc(M + x * S, M + S - y * S, 7, 0, 7); c.fill(); c.stroke(); }
    };
    let drag = null;
    const pos = (e) => { const r = cv.getBoundingClientRect(), k = cv.width / r.width; return [((e.clientX - r.left) * k - M) / S, 1 - ((e.clientY - r.top) * k - M) / S]; };
    cv.addEventListener("pointerdown", (e) => {
      e.preventDefault(); const [x, y] = pos(e), p = pts(); begin();
      let i = p.findIndex(([px, py]) => Math.hypot((px - x) * S, (py - y) * S) < 22 * (cv.width / cv.getBoundingClientRect().width));
      if (i < 0) { p.push([Math.min(0.99, Math.max(0.01, x)), Math.min(1, Math.max(0, y))]); p.sort((a, b) => a[0] - b[0]); i = p.findIndex(([px]) => px === Math.min(0.99, Math.max(0.01, x))); put(p); }
      drag = { i, end: p[i][0] <= 0 || p[i][0] >= 1 }; cv.setPointerCapture(e.pointerId); paint();
    });
    cv.addEventListener("pointermove", (e) => {
      if (!drag) return; const [x, y] = pos(e), p = pts(), q = p[drag.i]; if (!q) return;
      if (!drag.end && (y < -0.12 || y > 1.12 || x < -0.08 || x > 1.08)) { p.splice(drag.i, 1); drag = null; put(p); paint(); return; }   // утащили за край — точки нет
      const lo = drag.end ? q[0] : (p[drag.i - 1]?.[0] ?? 0) + 0.01, hi = drag.end ? q[0] : (p[drag.i + 1]?.[0] ?? 1) - 0.01;
      p[drag.i] = [Math.min(hi, Math.max(lo, x)), Math.min(1, Math.max(0, y))]; put(p); paint();
    });
    const up = () => { drag = null; if (isIdentity(pts())) put(pts(), true); save(); };   // прямая — кривой нет
    cv.addEventListener("pointerup", up); cv.addEventListener("pointercancel", up);
    requestAnimationFrame(paint);
    return [h("div.seg", {}, [["l", "Яркость"], ["r", "Красный"], ["g", "Зелёный"], ["b", "Синий"]].map(([k, n]) => h("button" + (curveCh === k ? ".on" : ""), { "data-curve-ch": k, onclick: () => { curveCh = k; renderPanel(); } }, n))),
      cv, h("button.link", { onclick: () => { begin(); put([[0, 0], [1, 1]], true); paint(); save(); } }, "Сбросить эту кривую"),
      h("p.hint", {}, "Касание — новая точка, тяните — двигать; утащите точку за край — она пропадёт. Яркость действует на все цвета, затем — свой канал.")];
  }
  // превью пресетов цвета на текущем кадре
  let lookR = null; const lookCv = document.createElement("canvas");
  // миниатюры пресетов цвета: после показа окна, из маленького снимка кадра (а не из полного видео 15 раз подряд —
  // на iPad это подвешивало отрисовку, и окно «Цвет» оставалось пустым), по одной за кадр анимации
  let lookGen = 0; const lookSnap = document.createElement("canvas");
  function lookThumbs() {
    const gen = ++lookGen;
    setTimeout(() => {
      try {
        const loc = locate(t), rec = loc && vids.get(loc.clip.media);
        if (gen !== lookGen || !rec || !rec.ok || !rec.v.videoWidth) return;
        const o = out(), sw = 192, sh = Math.max(2, Math.round((sw * rec.h) / Math.max(1, rec.w)));
        lookSnap.width = sw; lookSnap.height = sh; lookSnap.getContext("2d").drawImage(rec.v, 0, 0, sw, sh);
        lookCv.width = 96; lookCv.height = Math.round((96 * o.h) / o.w);
        lookR ||= createRenderer(lookCv);
        if (!lookR) return;
        const btns = [...side.querySelectorAll(".looks button")];
        const step = (i) => {
          if (gen !== lookGen || i >= btns.length || !btns[i].isConnected) return;
          try {
            const L = LOOKS.find((x) => x[0] === btns[i].dataset.look);
            lookR.draw(lookSnap, sw, sh, o, loc.clip.frame, scaleLook(L[2], 1));
            btns[i].querySelector("img").src = lookCv.toDataURL("image/jpeg", 0.75);
          } catch {}
          requestAnimationFrame(() => step(i + 1));
        };
        step(0);
      } catch {}
    }, 60);
  }
  // ——— переходы: стыки клипов (переход хранится у клипа слева: clip.tr)
  let trSel = null;
  function trList() { const out = []; P.clips.forEach((c, i) => { if (c.tr && c.tr.kind !== "none" && c.tr.kind !== "dissolve" && i < P.clips.length - 1) out.push({ at: startOf(i + 1), kind: c.tr.kind, dur: c.tr.dur || 0.6 }); }); return out; }
  // ——— кривая скорости: маленький график шаблона и редактор точек
  let speedTab = 0;
  const ly = (v) => Math.log(v / VMIN) / Math.log(VMAX / VMIN);   // скорость → высота (логарифмическая шкала)
  const vy = (y) => VMIN * Math.pow(VMAX / VMIN, y);
  function curveIcon(pts) {
    const d = Array.from({ length: 33 }, (_, i) => { const u = i / 32; return `${(u * 60).toFixed(1)},${(22 - ly(speedAt(pts, u)) * 20).toFixed(1)}`; }).join(" ");
    return h("span.cv", { html: `<svg viewBox="0 0 60 24" width="60" height="24"><line x1="0" x2="60" y1="${22 - ly(1) * 20}" y2="${22 - ly(1) * 20}" stroke="rgba(255,255,255,.25)" stroke-dasharray="2 2"/><polyline points="${d}" fill="none" stroke="currentColor" stroke-width="2"/></svg>` });
  }
  // редактор кривой как в CapCut: белая линия — где сейчас кадр; тяните по пустому месту — листать видео;
  // точку можно взять и двигать (видео показывает кадр под точкой), добавить или убрать кнопками
  let curveSel = -1;
  function curveEditor(c, done, live) {
    const W = 300, H = 160, T = 18, cv = h("canvas.curve", { width: W * 2, height: H * 2 }), g = cv.getContext("2d");
    const S = Math.max(1e-6, c.out - c.in), ci = () => P.clips.indexOf(c);
    const Y = (v) => H - 8 - ly(v) * (H - 8 - T);
    const nowU = () => { const loc = locate(t); return loc && loc.clip === c ? clamp((srcAt(c, loc.local) - c.in) / S, 0, 1) : null; };
    const goU = (u) => { const i = ci(); if (i < 0) return; seek(startOf(i) + clamp(outAt(c, c.in + u * S), 0, len(c) - 0.02)); };
    const addB = h("button.btn.sm", { onclick: () => {
      const u = nowU() ?? 0.5, near = c.curve.findIndex(([pu]) => Math.abs(pu - u) < 0.03);
      if (near >= 0) { curveSel = near; return paint(); }
      begin(); const v = Math.round(speedAt(c.curve, u) * 100) / 100, i = c.curve.findIndex(([pu]) => pu > u);
      c.curve.splice(i, 0, [Math.round(u * 1000) / 1000, v]); curveSel = i; done();
    } }, icon("plus", 16), "Точка");
    const delB = h("button.btn.sm", { onclick: () => {
      if (curveSel <= 0 || curveSel >= c.curve.length - 1) return toast("Выберите точку внутри кривой — крайние не убираются");
      begin(); c.curve.splice(curveSel, 1); curveSel = -1; done();
    } }, icon("trash", 16), "Убрать точку");
    const paint = () => {
      if (!c.curve || !cv.isConnected) return;
      g.setTransform(2, 0, 0, 2, 0, 0); g.clearRect(0, 0, W, H);
      g.strokeStyle = "rgba(255,255,255,.12)"; g.fillStyle = "rgba(255,255,255,.45)"; g.font = "10px -apple-system, sans-serif"; g.lineWidth = 1;
      for (const v of [0.25, 0.5, 1, 2, 4, 8]) { const y = Y(v); g.beginPath(); g.moveTo(0, y); g.lineTo(W, y); g.stroke(); g.fillText(String(v).replace(".", ",") + "×", 3, y - 2); }
      g.strokeStyle = "#ffd60a"; g.lineWidth = 2.5; g.beginPath();
      for (let i = 0; i <= 120; i++) { const u = i / 120, y = Y(speedAt(c.curve, u)); i ? g.lineTo(u * W, y) : g.moveTo(0, y); }
      g.stroke();
      const u0 = nowU();
      if (u0 != null) { g.strokeStyle = "#fff"; g.lineWidth = 1.5; g.beginPath(); g.moveTo(u0 * W, T - 4); g.lineTo(u0 * W, H); g.stroke(); }
      c.curve.forEach(([u, v], i) => {
        const x = clamp(u * W, 7, W - 7), y = Y(v), on = i === curveSel;
        g.fillStyle = on ? "#ffd60a" : "#fff"; g.beginPath(); g.arc(x, y, on ? 8 : 6.5, 0, 7); g.fill();
        if (on) {   // над выбранной точкой — её скорость и секунда ролика
          const sec = outAt(c, c.in + u * S), lbl = String(v).replace(".", ",") + "×  " + fmtTime(sec, true);
          g.font = "600 11px -apple-system, sans-serif"; const tw = g.measureText(lbl).width + 10, bx = clamp(x - tw / 2, 0, W - tw);
          g.fillStyle = "rgba(0,0,0,.75)"; g.fillRect(bx, 0, tw, 15); g.fillStyle = "#ffd60a"; g.fillText(lbl, bx + 5, 11);
        }
      });
      const inner = curveSel > 0 && curveSel < c.curve.length - 1;
      delB.disabled = !inner;
    };
    let dragI = -1, moved = false;
    const pt = (e) => { const r = cv.getBoundingClientRect(); return [clamp((e.clientX - r.left) / r.width, 0, 1), (e.clientY - r.top) / r.height * H]; };
    cv.addEventListener("pointerdown", (e) => {
      const [u, py] = pt(e); let best = -1, bd = 22;   // 22 точки экрана — палец попадает
      c.curve.forEach(([pu, pv], i) => { const d = Math.hypot((pu - u) * W, Y(pv) - py); if (d < bd) { bd = d; best = i; } });
      e.preventDefault(); pause(); cv.setPointerCapture(e.pointerId); moved = false;
      if (best >= 0) { dragI = best; curveSel = best; goU(c.curve[best][0]); }
      else { dragI = -2; goU(u); }
      paint();
    });
    cv.addEventListener("pointermove", (e) => {
      if (dragI === -1) return;
      const [u, py] = pt(e);
      if (dragI === -2) { goU(u); return paint(); }
      if (!moved) { begin(); moved = true; }
      const p = c.curve[dragI], n = c.curve.length;
      let v = Math.round(vy(clamp((H - 8 - py) / (H - 8 - T), 0, 1)) * 100) / 100;
      if (Math.abs(v - 1) < 0.06) v = 1;
      p[1] = v;
      if (dragI > 0 && dragI < n - 1) p[0] = Math.round(clamp(u, c.curve[dragI - 1][0] + 0.03, c.curve[dragI + 1][0] - 0.03) * 1000) / 1000;
      live(); goU(p[0]); paint();
    });
    const upC = () => { const was = dragI; dragI = -1; if (was >= 0 && moved) done(); };
    cv.addEventListener("pointerup", upC); cv.addEventListener("pointercancel", upC);
    curveHook = paint;   // при воспроизведении и прокрутке белая линия идёт вместе с видео
    paint(); requestAnimationFrame(paint);   // окно ещё не на экране — нарисовать, как только появится
    return h("div.curve-box", {}, cv, h("div.row-btns", {}, addB, delB),
      h("p.hint", {}, "Точку вверх — быстрее, вниз — медленнее. «Точка» — новая там, где белая линия."));
  }
  let curveHook = null;
  // обработка голоса: та же цепочка, что в «Студии 10 бит» (render.py audio_chain); слышна в готовом видео
  const VOICE_ON = { rumble: 0.5, denoise: 0.35, deess: 0.3, mud: 0.35, pres: 0.4, air: 0.2, comp: 0.5, leveler: 0.5, lufs: -14 };
  // пресеты голоса: «Мягко» — прежнее «Улучшить голос»; «Монтаж» — как у чата «Монтаж»: чистка сильнее, ровнее, нейросетевой шумодав у сборщика (dfn)
  // «Авто» и «Монтаж» — без чисел: сборщик сам меряет запись (шум, гул, шипящие, низ, перепады) и подбирает обработку под этот ролик
  // (render.py analyze_voice/auto_voice); «Монтаж» ещё и нейросетевой шумодав. Что подвинуто руками — в own, сборщик это не меняет.
  const VOICE_PRESETS = [["soft", "Мягко", VOICE_ON], ["auto", "Авто", { lufs: -14 }], ["montage", "Монтаж", { lufs: -14, dfn: true }]];
  const VOICE = [["rumble", "Убрать гул и низкий шум"], ["denoise", "Убрать шум (фон, вентилятор)"], ["deess", "Смягчить «с» и «ш»"], ["mud", "Убрать бубнение"],
    ["body", "Плотность голоса", -1], ["pres", "Разборчивость", -1], ["air", "Воздух, звонкость", -1], ["comp", "Ровнее по громкости"], ["leveler", "Подтянуть тихие фразы"]];
  let voiceOpen = false;
  function voiceBox() {
    const v = P.voice, on = Object.keys(VOICE_ON).some((k) => v[k]) || !!v.preset;
    const ch = (fn) => { begin(); fn(); renderPanel(); save(); };
    return [
      h("div.row-btns", {}, h("button.btn.sm" + (on ? ".primary" : ""), { onclick: () => ch(() => { P.voice = on ? {} : { ...VOICE_ON }; }) }, on ? "Голос улучшен ✓" : "Улучшить голос"),
        ...VOICE_PRESETS.map(([k, n, val]) => h("button.btn.sm" + (v.preset === k ? ".primary" : ""), { "data-voice": k, onclick: () => ch(() => { P.voice = { ...val, preset: k }; }) }, n)),
        h("button.btn.sm", { onclick: () => { voiceOpen = !voiceOpen; renderPanel(); } }, voiceOpen ? "Скрыть настройку" : "Тонкая настройка")),
      voiceOpen ? [
        ...VOICE.map(([k, label, min]) => slider(label, () => P.voice[k] || 0, (x) => { P.voice[k] = x; if (P.voice.preset === "auto" || P.voice.preset === "montage") P.voice.own = [...new Set([...(P.voice.own || []), k])]; }, { min: min ?? 0, max: 1, def: 0, show: (x) => Math.round(x * 100) })),
        h("button.check" + (v.dehum ? ".on" : ""), { onclick: () => ch(() => { v.dehum = v.dehum ? 0 : 50; }) }, h("i", {}, v.dehum ? icon("check", 14) : null), "Убрать гудение сети 50 Гц"),
        h("button.check" + (v.lufs ? ".on" : ""), { onclick: () => ch(() => { v.lufs = v.lufs ? 0 : -14; }) }, h("i", {}, v.lufs ? icon("check", 14) : null), "Громкость как в соцсетях (−14 LUFS)")] : null,
      h("p.hint", {}, v.preset === "auto" || v.preset === "montage" ? "Сборщик сам послушает эту запись — шум, гул сети, шипящие, низ, перепады громкости — и подберёт обработку под неё" + (v.preset === "montage" ? " (шум убирает нейросеть DeepFilterNet)" : "") + ". Что подвинете в «Тонкой настройке» — останется вашим. Итог замера — рядом с заданием в MEGA (jobs/<номер>.voice.json)." : on ? "Обработка голоса слышна в готовом видео; в превью звучит исходник." : "Одна кнопка — убирает гул и шум, делает голос разборчивее и ровнее. Слышно в готовом видео.")].flat().filter(Boolean);
  }
  // ——— рамка маски на видео (как в CapCut): контур, ручки ширины ↔ и высоты ↕, поворот ⟳, растушёвка (стрелка вниз),
  // скругление углов (◇ у прямоугольника); тело маски тянется пальцем по видео, двумя пальцами — размер.
  // Работает для маски на дорожке (вкладка «Маска») и маски наложения (вкладка наложения «Маска»).
  const mgz = h("div.mgz", { hidden: true }), mgzBox = h("div.mgz-box"), mgzShape = h("div.mgz-shape");
  const MH = { w: h("i.mh.mh-w", { "data-mh": "w", title: "Ширина" }), h: h("i.mh.mh-h", { "data-mh": "h", title: "Высота" }), rot: h("i.mh.mh-rot", { "data-mh": "rot", title: "Поворот" }, "⟳"),
    fea: h("i.mh.mh-fea", { "data-mh": "fea", title: "Растушёвка" }, "⇣"), sz: h("i.mh.mh-sz", { "data-mh": "sz", title: "Размер целиком (пропорции сохраняются)" }, "⤡"), rnd: h("i.mh.mh-rnd", { "data-mh": "rnd", title: "Скругление" }) };
  mgzBox.append(mgzShape, ...Object.values(MH)); mgz.append(mgzBox); view.append(mgz);
  let mgzDrag = null;
  // что сейчас правится: { m — маска в этот миг, set(k, v) — записать (с ключами — в ключ), frame — рамка на экране {l, t, w, h, rot} }
  function mgzTarget() {
    if (playing) return null;
    const cr = canvas.getBoundingClientRect(), vr = view.getBoundingClientRect();
    const vm = !playing && vmaskEl();
    if (vm && objView !== "sc-anim") {   // маска видео (графика): рамка в кадре клипа, правка — свойства элемента
      const g = sceneEnv().res.els.get(vm.id); if (!g || t < g.from || t >= g.to) return null;
      const xf = vm.style?.follow ? clipXf(P, vm.style.follow, t) || { x: 0, y: 0, s: 1, rot: 0 } : { x: 0, y: 0, s: 1, rot: 0 }, fw = cr.width * xf.s, fh = cr.height * xf.s;
      return { m: vNow(vm), set: (k, v) => scEdit(vm.id, k, v),
        frame: { l: cr.left - vr.left + cr.width / 2 + xf.x * cr.width - fw / 2, t: cr.top - vr.top + cr.height / 2 + xf.y * cr.height - fh / 2, w: fw, h: fh, rot: xf.rot } };
    }
    if (panel === "mask" && maskSel) {
      const o = P.masks.find((x) => x.id === maskSel && t >= x.start && t < x.end); if (!o) return null;
      const xf = maskXf(o, t) || { x: 0, y: 0, s: 1, rot: 0 }, fw = cr.width * xf.s, fh = cr.height * xf.s;   // маска клипа — в кадре клипа
      return { m: mkNow(o), set: (k, v) => { const had = o.keys?.length && objKeyAt(o, t - o.start); objEdit(o, MASKT_KEYS, mkNow(o))[k] = v; if (o.keys?.length && !had) layoutMasks(); },
        frame: { l: cr.left - vr.left + cr.width / 2 + xf.x * cr.width - fw / 2, t: cr.top - vr.top + cr.height / 2 + xf.y * cr.height - fh / 2, w: fw, h: fh, rot: xf.rot } };
    }
    if (panel === "overlay" && ovTab === 2 && ovSel) {
      const o = P.overlays.find((x) => x.id === ovSel && t >= x.start && t < x.end); if (!o || !o.mask || !o.mask.shape || o.mask.shape === "none") return null;
      const sz = ovSize(o); if (!sz) return null;
      const F = ovPose({ ...o, in: "none", out: "none" }, t, cr.width, cr.height, sz.w, sz.h); if (!F) return null;
      const mNow = { ...MASK_DEFAULT, ...o.mask, ...(o.mask.keys?.length ? keyedAt(o.mask.keys, t - o.start, MASK_KEYS, { ...MASK_DEFAULT, ...o.mask }) : {}) };
      return { m: mNow, set: (k, v) => { const ks = MASK_KEYS.includes(k) && o.mask.keys?.length ? addObjKey(o.mask, t - o.start, MASK_KEYS, mNow) : o.mask; ks[k] = v; },
        frame: { l: cr.left - vr.left + F.cx - F.w / 2, t: cr.top - vr.top + F.cy - F.h / 2, w: F.w, h: F.h, rot: F.rot * 180 / Math.PI, flip: F.sx < 0 } };
    }
    return null;
  }
  function syncGizmo() {
    const T = mgzTarget();
    mgz.hidden = !T; if (!T) return;
    const { m, frame: f } = T, sh = m.shape;
    Object.assign(mgz.style, { left: f.l + "px", top: f.t + "px", width: f.w + "px", height: f.h + "px", transform: `rotate(${f.rot}deg)${f.flip ? " scaleX(-1)" : ""}` });
    const wide = sh === "line" || sh === "band";
    Object.assign(mgzBox.style, { left: (wide ? m.x - 1.5 : m.x - m.w / 2) * 100 + "%", top: (sh === "line" ? m.y : m.y - m.h / 2) * 100 + "%", width: (wide ? 3 : m.w) * 100 + "%", height: (sh === "line" ? 0 : m.h) * 100 + "%", transform: `rotate(${m.rot || 0}deg)` });
    mgzBox.dataset.shape = sh;
    mgzShape.style.borderRadius = sh === "ellipse" ? "50%" : sh === "rect" ? (m.round || 0) * Math.min(m.w * f.w, m.h * f.h) / 2 + "px" : "0";
    MH.w.hidden = wide; MH.h.hidden = sh === "line"; MH.rnd.hidden = sh !== "rect"; MH.sz.hidden = wide;
    MH.fea.style.marginTop = 18 + (m.feather || 0) * 60 + "px";   // чем дальше стрелка — тем мягче край
  }
  mgz.addEventListener("pointerdown", (e) => {
    const k = e.target.dataset?.mh; if (!k) return;
    const T = mgzTarget(); if (!T) return;
    e.preventDefault(); e.stopPropagation(); e.target.setPointerCapture(e.pointerId); begin(); pause();
    const b = mgzBox.getBoundingClientRect();
    mgzDrag = { k, id: e.pointerId, x: e.clientX, y: e.clientY, m0: { ...T.m }, f: T.frame, cx: b.left + b.width / 2, cy: b.top + b.height / 2 };
  });
  mgz.addEventListener("pointermove", (e) => {
    const g = mgzDrag; if (!g || e.pointerId !== g.id) return;
    const T = mgzTarget(); if (!T) return;
    const a = -((g.f.rot || 0) + (g.m0.rot || 0)) * Math.PI / 180, dx0 = e.clientX - g.x, dy0 = e.clientY - g.y;
    const dx = dx0 * Math.cos(a) - dy0 * Math.sin(a), dy = dx0 * Math.sin(a) + dy0 * Math.cos(a), m0 = g.m0, mn = Math.min(g.f.w, g.f.h);
    if (g.k === "sz") {   // угол: размер целиком — во сколько раз дальше от центра, во столько больше
      const d0 = Math.hypot(g.x - g.cx, g.y - g.cy), d1 = Math.hypot(e.clientX - g.cx, e.clientY - g.cy), q = d0 > 1 ? d1 / d0 : 1;
      T.set("w", clamp(m0.w * q, 0.02, 4)); T.set("h", clamp(m0.h * q, 0.01, 4));
    } else if (g.k === "w") T.set("w", clamp(m0.w + 2 * dx / g.f.w, 0.03, 3));
    else if (g.k === "h") T.set("h", clamp(m0.h + 2 * dy / g.f.h, 0.02, 3));
    else if (g.k === "fea") T.set("feather", clamp((m0.feather || 0) + dy / (mn * 0.6), 0, 1));
    else if (g.k === "rnd") T.set("round", clamp((m0.round || 0) + (dx + dy) / (Math.min(m0.w * g.f.w, m0.h * g.f.h) * 0.7), 0, 1));
    else if (g.k === "rot") {
      let r = Math.atan2(e.clientY - g.cy, e.clientX - g.cx) * 180 / Math.PI + 90 - (g.f.rot || 0);
      r = ((r + 540) % 360) - 180; for (const s0 of [-180, -90, 0, 90, 180]) if (Math.abs(r - s0) < 4) r = s0;   // прилипает к 0° и 90°
      T.set("rot", Math.round(r));
    }
    draw();
  });
  const mgzEnd = (e) => { if (!mgzDrag || e.pointerId !== mgzDrag.id) return; mgzDrag = null; save(); renderPanel(); };
  mgz.addEventListener("pointerup", mgzEnd); mgz.addEventListener("pointercancel", mgzEnd);
  // ——— графика сцены (P.scene): касание по картинке выбирает элемент (первое — группу, повторное — глубже), рамка с ручками
  // размера ⤡ и поворота ⟳; палец тянет, два пальца — размер, поворот и сдвиг сразу. Анимации едут вместе с элементом.
  const scgz = h("div.mgz.scgz", { hidden: true }), scBox = h("div.mgz-box"), SH = { sz: h("i.mh.sh-sz", { "data-sh": "sz", title: "Размер" }, "⤡"), rot: h("i.mh.sh-rot", { "data-sh": "rot", title: "Поворот" }, "⟳") };
  scBox.append(h("div.mgz-shape"), SH.sz, SH.rot); scgz.append(scBox); view.append(scgz);
  const scGeo = () => { const r = canvas.getBoundingClientRect(); return { r, geo: sceneGeo(P, r.width, r.height, t, sceneEnv().res) }; };
  const SC_BUSY = new Set(["frame", "stab", "mask", "text", "overlay", "cloud", "subs"]);
  function removeSceneEl() {   // элемент вместе с детьми и их анимациями
    const sc = P.scene; if (!sc || !scSel) return;
    const gone = new Set([scSel]);
    for (let n = 0; n !== gone.size;) { n = gone.size; for (const e of sc.elements) if (e.parent && gone.has(e.parent)) gone.add(e.id); }
    begin(); sc.elements = sc.elements.filter((e) => !gone.has(e.id)); sc.anims = (sc.anims || []).filter((a) => !gone.has(a.target));
    unselectObj(); draw(); save(); toast(gone.size > 1 ? `Удалено: ${gone.size} элемента` : "Удалено");
  }
  // порядок рисования: выше/ниже среди соседей (того же родителя)
  function sceneOrder(dir) {
    const sc = P.scene, el = sc?.elements.find((e) => e.id === scSel); if (!el) return;
    const sib = sc.elements.filter((e) => (e.parent || null) === (el.parent || null)), i = sib.indexOf(el), j = i + dir;
    if (j < 0 || j >= sib.length) return toast(dir > 0 ? "Уже выше всех" : "Уже ниже всех");
    begin(); const a = sc.elements.indexOf(el), b = sc.elements.indexOf(sib[j]); sc.elements[a] = sib[j]; sc.elements[b] = el; draw(); save();
  }
  const SC_KIND = { text: "Текст", shape: "Фигура", image: "Картинка", video: "Видео", group: "Группа" };
  const SC_SHAPES = [["rect", "Прямоугольник"], ["ellipse", "Круг"], ["line", "Линия"], ["check", "Галочка"], ["cross", "Крестик"], ["arrow", "Стрелка"]];
  // панель свойств выбранного элемента: всё, что может записать чат, правится здесь
  function scenePanel() {
    const sc = P.scene, el = sc?.elements.find((e) => e.id === scSel);
    if (!el) return sceneAddPanel();
    const get = (k) => (keyAnim(sc, el.id, k) ? valueAt(P, el.id, k, t) : propOf(el, k)), set = (k) => (v) => { if (typeof v === "number") scEdit(el.id, k, v); else setProp(sc, el.id, k, v); };
    const pct = (v) => Math.round(v * 100) + " %", num2 = (v) => (Math.round(v * 1000) / 10).toString().replace(".", ",");
    const sl = (label, k, min, max, o = {}) => slider(label, () => get(k) ?? o.def ?? 0, set(k), { min, max, step: o.step || 0.001, def: o.def ?? 0, show: o.show || num2 });
    const seg = (k, opts) => h("div.seg", {}, opts.map(([v, n]) => h("button" + (get(k) === v ? ".on" : ""), { onclick: () => { begin(); setProp(sc, el.id, k, v); draw(); renderPanel(); save(); } }, n)));
    const color = (label, k) => [h("div.sl-top", {}, label), typeof get(k) === "string" || get(k) == null ? colorPicker(() => get(k) || "#ffffff", (v) => { setProp(sc, el.id, k, v); draw(); save(); }, begin) : h("p.hint", {}, "Градиент — правится в данных сцены (чат «Монтаж»).")];
    if (objView === "sc-anim") return sceneAnimPanel(sc, el);
    const anims = (sc.anims || []).filter((a) => a.target === el.id).length;
    const out = [h("div.ov-name", {}, h("span", {}, (el.name || SC_KIND[el.kind] || "Элемент") + (anims ? ` · анимаций: ${anims}` : "")))];
    const iss = sceneIssues(el.id);
    if (iss.length) out.push(h("div.sc-issues", {}, iss.map((x) => h("p.hint", {}, (x.level === "unsupported" ? "⛔ " : "⚠ ") + x.msg))));
    out.push(...compFields(sc, el));
    if (el.kind === "text") {
      const ta = h("textarea.sc-text", { rows: 2, "aria-label": "Текст", onfocus: begin, oninput: () => { setProp(sc, el.id, "text", ta.value); draw(); save(); } });
      ta.value = get("text") || "";
      out.push(ta, h("div.sl-top", {}, "Шрифт"), h("select.sc-font", { "aria-label": "Шрифт", onchange: (e) => { begin(); setProp(sc, el.id, "font", e.target.value); loadFont(e.target.value); draw(); save(); } },
        Object.keys(SUB_FONTS).map((f) => h("option", { value: f, selected: f === get("font") }, f))),
        sl("Размер", "size", 0.01, 0.3, { def: 0.06 }), ...color("Цвет", "color"),
        seg("align", [["left", "Слева"], ["center", "По центру"], ["right", "Справа"]]),
        sl("Разрядка", "ls", -0.1, 0.5), sl("Межстрочный", "lh", 0.7, 2, { def: 1.15, show: (v) => v.toFixed(2).replace(".", ",") }),
        sl("Обводка", "stroke", 0, 0.02), ...(get("stroke") > 0 ? color("Цвет обводки", "strokeColor") : []));
    } else if (el.kind === "shape") {
      out.push(seg("shape", SC_SHAPES), ...color("Заливка", "fill"),
        ...(get("shape") === "rect" ? [sl("Скругление", "radius", 0, 0.2)] : []),
        sl("Обводка", "stroke", 0, 0.03), ...(get("stroke") > 0 ? [...color("Цвет обводки", "strokeColor"), sl("Прорисовка линии", "draw", 0, 1, { def: 1, show: pct })] : []),
        ...(get("shape") === "line" ? [sl("Изгиб", "bend", -1, 1), sl("Свечение", "glow", 0, 2, { show: pct }), ...(get("glow") > 0 ? color("Цвет свечения", "glowColor") : []),
          ...[["head", "Наконечник-стрелка"], ["dash", "Пунктир"]].map(([k, n]) => h("button.check" + (get(k) ? ".on" : ""), { onclick: () => { begin(); setProp(sc, el.id, k, !get(k)); draw(); renderPanel(); save(); } }, h("i", {}, get(k) ? icon("check", 14) : null), n))] : []));
    } else if (el.kind === "image" || el.kind === "video") {
      out.push(seg("fit", [["cover", "Заполнить"], ["contain", "Вписать"], ["fill", "Растянуть"]]), sl("Скругление", "radius", 0, 0.2),
        sl("Наезд внутри рамки", "iscale", 1, 3, { def: 1, show: (v) => "×" + v.toFixed(2).replace(".", ",") }), sl("Сдвиг внутри ↔", "ix", -0.5, 0.5), sl("Сдвиг внутри ↕", "iy", -0.5, 0.5));
      // маска и хромакей — как во вкладках наложения (тот же код рисования)
      const mk = get("mask"), ck = get("chroma"), tog = (k, v) => { begin(); setProp(sc, el.id, k, v); draw(); renderPanel(); save(); };
      out.push(h("div.sl-top.strong", {}, "Маска"), h("div.seg.sc-presets", {}, MASK_SHAPES.map(([k, n]) => h("button" + ((mk?.shape || "none") === k ? ".on" : ""), { "data-sc-mask": k, onclick: () => tog("mask", k === "none" ? null : { ...MASK_DEFAULT, ...(mk || {}), shape: k }) }, n))),
        ...(mk ? [sl("Маска ↔", "mask.x", 0, 1, { def: 0.5, show: pct }), sl("Маска ↕", "mask.y", 0, 1, { def: 0.5, show: pct }), sl("Ширина маски", "mask.w", 0.02, 2, { def: MASK_DEFAULT.w, show: pct }),
          sl("Высота маски", "mask.h", 0.02, 2, { def: MASK_DEFAULT.h, show: pct }), sl("Поворот маски", "mask.rot", -180, 180, { step: 1, show: (v) => Math.round(v) + "°" }), sl("Растушёвка", "mask.feather", 0, 1, { def: MASK_DEFAULT.feather, show: pct }),
          ...(mk.shape === "rect" ? [sl("Скругление маски", "mask.round", 0, 1, { def: MASK_DEFAULT.round, show: pct })] : []),
          h("button.check" + (mk.invert ? ".on" : ""), { onclick: () => tog("mask.invert", !mk.invert) }, h("i", {}, mk.invert ? icon("check", 14) : null), "Наоборот (видно снаружи)")] : []),
        h("button.check" + (ck ? ".on" : ""), { "data-sc-chroma": "1", onclick: () => tog("chroma", ck ? null : { ...CHROMA_DEFAULT }) }, h("i", {}, ck ? icon("check", 14) : null), "Хромакей (убрать зелёный фон)"),
        ...(ck ? [h("div.sl-top", {}, "Цвет фона"), colorPicker(() => ck.color || CHROMA_DEFAULT.color, (v) => { setProp(sc, el.id, "chroma.color", v); draw(); save(); }, begin),
          sl("Похожесть", "chroma.sim", 0, 1, { def: CHROMA_DEFAULT.sim, show: pct }), sl("Мягкость края", "chroma.soft", 0, 1, { def: CHROMA_DEFAULT.soft, show: pct }), sl("Убрать зелёный ореол", "chroma.spill", 0, 1, { def: CHROMA_DEFAULT.spill, show: pct })] : []));
      if (el.kind === "video") out.push(h("div.sl-top.strong", {}, "Звук этого видео"), sl("Громкость", "volume", 0, 2, { def: 0, show: pct }),
        h("button.btn.wide", { "data-sc-extract": "1", onclick: () => extractSceneAudio(el) }, "Звук отдельно — своим отрезком"),
        sl("Плавное начало", "fadeIn", 0, 5, { show: (v) => v.toFixed(1).replace(".", ",") + " с" }), sl("Плавный конец", "fadeOut", 0, 5, { show: (v) => v.toFixed(1).replace(".", ",") + " с" }),
        sl("Начало в исходнике", "from", 0, Math.max(1, P.media[get("src")]?.dur || 60), { step: 0.01, show: (v) => v.toFixed(2).replace(".", ",") + " с" }));
    } else if (el.kind === "group") {
      out.push(h("button.check" + (get("overflow") === "hidden" ? ".on" : ""), { onclick: () => { begin(); setProp(sc, el.id, "overflow", get("overflow") === "hidden" ? "visible" : "hidden"); draw(); renderPanel(); save(); } },
        h("i", {}, get("overflow") === "hidden" ? icon("check", 14) : null), "Обрезать по рамке"), sl("Скругление", "radius", 0, 0.2));
    }
    if (!el.parent) { const bo = sceneBehinds(P, null, total()).find((x) => x.scene === el.id);
      out.push(h("button.check" + (get("behind") ? ".on" : ""), { "data-sc-behind": "1", onclick: () => { begin(); setProp(sc, el.id, "behind", !get("behind")); draw(); renderPanel(); save(); const b2 = sceneBehinds(P, null, total()).find((x) => x.scene === el.id); if (b2) ensurePerson(b2); } },
        h("i", {}, get("behind") ? icon("check", 14) : null), "За человеком (рисунок уходит за голову и руки)")); }
    if (!el.parent) out.push(h("div.sl-top", {}, "Смешивание с видео"), h("div.seg.sc-presets", {}, BLENDS.map(([k, n]) => h("button" + ((get("blend") || "normal") === k ? ".on" : ""), { "data-blend": k, onclick: () => { begin(); setProp(sc, el.id, "blend", k === "normal" ? null : k); draw(); renderPanel(); save(); } }, n))));
    out.push(h("div.sl-top.strong", {}, "Вид"),
      sl("Прозрачность", "opacity", 0, 1, { def: 1, show: pct }), sl("Размер", "scale", 0.05, 5, { def: 1, step: 0.01, show: (v) => "×" + v.toFixed(2).replace(".", ",") }),
      sl("Поворот", "rot", -180, 180, { step: 0.5, show: (v) => Math.round(v) + "°" }), sl("Размытие", "blur", 0, 0.05));
    const sh = get("shadow");
    if (el.kind !== "group") out.push(h("button.check" + (sh ? ".on" : ""), { onclick: () => { begin(); setProp(sc, el.id, "shadow", sh ? null : { x: 0, y: 0.006, blur: 0.012, color: "rgba(0,0,0,0.6)" }); draw(); renderPanel(); save(); } }, h("i", {}, sh ? icon("check", 14) : null), "Тень"),
      ...(sh ? [sl("Мягкость тени", "shadow.blur", 0, 0.05), sl("Сдвиг тени вниз", "shadow.y", -0.03, 0.03)] : []));
    out.push(h("button.btn.wide", { "data-sc-mine": "1", onclick: () => saveSceneMine(el) }, icon("layers", 16), "В «Мои» (с анимациями)"),
      h("button.btn.wide", { "data-sc-lib": "1", onclick: () => saveSceneLib(el) }, icon("cloud", 16), "В библиотеку MEGA (общая с чатом)"));
    out.push(h("div.sl-top.strong", {}, "Обрезка (шторка)"), sl("Слева", "clip.l", 0, 1, { show: pct }), sl("Справа", "clip.r", 0, 1, { show: pct }), sl("Сверху", "clip.t", 0, 1, { show: pct }), sl("Снизу", "clip.b", 0, 1, { show: pct }));
    return out;
  }
  // анимации элемента: список (выбранная — на дорожке тоже), свойство, от/до, кривая с графиком, длительность, повторы; готовые
  const EASE_RU = { none: "Ровно", power1: "Мягко", power2: "Средне", power3: "Сильно", power4: "Резко", sine: "Синус", expo: "Экспонента", circ: "Круг", back: "С заходом", elastic: "Пружина", bounce: "Отскок", steps: "Шаги" };
  function easeGraph(name) {
    const c = h("canvas.ease-graph", { width: 240, height: 120 }), g = c.getContext("2d"), f = easeFn(name);
    g.strokeStyle = "rgba(255,255,255,.2)"; g.strokeRect(20, 20, 200, 80); g.strokeStyle = "#ffd60a"; g.lineWidth = 2; g.beginPath();
    for (let i = 0; i <= 100; i++) { const x = 20 + i * 2, y = 100 - f(i / 100) * 80; i ? g.lineTo(x, y) : g.moveTo(x, y); }
    g.stroke(); return c;
  }
  // поля приёма (у корня, вставленного из библиотеки): одно поле меняет все свои элементы сразу
  function compFields(sc, el) {
    let root = el;
    while (root && !root.comp && root.parent) root = sc.elements.find((e) => e.id === root.parent);
    const c = root && root.comp; if (!c || !(c.schema || []).length) return [];
    const val = (f) => c.values?.[f.key] ?? f.def, put = (f, v) => { applyParams(sc, root.id, { [f.key]: v }); draw(); save(); };
    const rows = c.schema.map((f) => {
      if (f.type === "text") { const ta = h("textarea.sc-text", { rows: 1, "aria-label": f.label, "data-field": f.key, onfocus: begin, oninput: () => put(f, ta.value) }); ta.value = val(f) ?? ""; return [h("div.sl-top", {}, f.label), ta]; }
      if (f.type === "color") return [h("div.sl-top", {}, f.label), colorPicker(() => val(f) || "#ffffff", (v) => put(f, v), begin)];
      if (f.type === "number") return [slider(f.label, () => val(f) ?? 0, (v) => applyParams(sc, root.id, { [f.key]: v }), { min: f.min ?? 0, max: f.max ?? 1, step: 0.001, def: f.def ?? 0, show: (v) => (Math.round(v * 1000) / 10).toString().replace(".", ",") })];
      if (f.type === "select") return [h("div.sl-top", {}, f.label), h("div.seg", {}, (f.options || []).map(([v, n]) => h("button" + (val(f) === v ? ".on" : ""), { onclick: () => { begin(); put(f, v); renderPanel(); } }, n)))];
      if (f.type === "image") return [h("button.btn.wide", { "data-field": f.key, onclick: () => { pause(); openOverlayPicker({ onImage: (rec) => { begin(); P.images[rec.key] = { name: rec.name, w: rec.w, h: rec.h, path: rec.path }; loadMaskImg(rec.key); put(f, rec.key); renderPanel(); }, onVideo: () => toast("Здесь — картинка") }); } }, icon("photo", 16), val(f) ? "Другая картинка" : f.label)];
      return [h("p.hint", {}, f.label + ": поле вида «" + f.type + "» — правится в данных")];   // неизвестное не выбрасываем
    });
    return [h("div.sl-top.strong", {}, "Приём «" + (c.name || root.name || "") + "»"), ...rows.flat()];
  }
  function sceneAnimPanel(sc, el) {
    const list = (sc.anims || []).filter((a) => a.target === el.id);
    if (scAnim && !list.some((a) => a.id === scAnim)) scAnim = null;
    const a = list.find((x) => x.id === scAnim);
    const re = () => { layoutScene(); draw(); renderPanel(); save(); };
    const out = [h("div.ov-name", {}, h("span", {}, (el.kind === "vmask" ? maskLabel(el) : el.name || SC_KIND[el.kind] || "Элемент") + " · анимации"))];
    out.push(h("div.seg.sc-anims", {}, list.map((x) => h("button" + (x.id === scAnim ? ".on" : ""), { "data-anim": x.id, onclick: () => { scAnim = x.id; const b = scAnimBars(P, el.id).find((y) => y.id === x.id); if (b) seek(b.start); layoutScene(); renderPanel(); } }, PROP_NAMES[x.prop] || x.prop))));
    if (a) {
      const [lo, hi] = PROP_RANGE[a.prop] || [-1, 1], cur = propOf(el, a.prop), isNum = typeof cur === "number" || typeof a.to === "number";
      const ch = (fn) => { begin(); fn(); re(); };
      out.push(h("div.sl-top", {}, "Свойство"), h("select.sc-prop", { "aria-label": "Свойство", onchange: (e) => ch(() => { a.prop = e.target.value; const v = propOf(el, a.prop); a.to = v; if (a.from !== undefined) a.from = v; }) },
        Object.entries(PROP_NAMES).map(([k, n]) => h("option", { value: k, selected: k === a.prop }, n))));
      if (isNum) {
        const show = (v) => (Math.round(v * 1000) / 1000).toString().replace(".", ",");
        out.push(h("button.check" + (a.from !== undefined ? ".on" : ""), { onclick: () => ch(() => { if (a.from !== undefined) delete a.from; else a.from = cur; }) }, h("i", {}, a.from !== undefined ? icon("check", 14) : null), "Своё начальное значение (иначе — откуда было)"),
          ...(a.from !== undefined ? [slider("От", () => a.from, (v) => { a.from = v; }, { min: lo, max: hi, step: 0.001, def: cur, show })] : []),
          slider("До", () => a.to, (v) => { a.to = v; }, { min: lo, max: hi, step: 0.001, def: cur, show }));
      } else if (typeof a.to === "string" && a.to.startsWith("#") || /color|fill/i.test(a.prop)) {
        out.push(h("div.sl-top", {}, "До цвета"), colorPicker(() => (typeof a.to === "string" ? a.to : "#ffffff"), (v) => { a.to = v; draw(); save(); }, begin));
      }
      const [fam0, type0] = String(a.ease || "power1.out").split(/[.(]/), fam = EASE_NAMES.includes(fam0) ? fam0 : "power1", type = ["in", "out", "inOut"].includes(type0) ? type0 : "out";
      const setEase = (f, tp) => ch(() => { a.ease = f === "none" ? "none" : f === "steps" ? "steps(5)" : f + "." + tp; });
      out.push(h("div.sl-top", {}, "Кривая"), h("div.seg.sc-ease", {}, EASE_NAMES.map((f) => h("button" + (f === fam ? ".on" : ""), { "data-ease": f, onclick: () => setEase(f, type) }, EASE_RU[f] || f))),
        fam !== "none" && fam !== "steps" ? h("div.seg", {}, [["in", "Разгон"], ["out", "Торможение"], ["inOut", "Плавно"]].map(([k, n]) => h("button" + (k === type ? ".on" : ""), { onclick: () => setEase(fam, k) }, n))) : null,
        easeGraph(a.ease),
        slider("Длительность", () => a.dur ?? 0.5, (v) => { a.dur = v; layoutScene(); }, { min: 0, max: 5, step: 0.01, def: 0.5, show: (v) => v.toFixed(2).replace(".", ",") + " с" }),
        slider("Повторов", () => (a.repeat ?? 0), (v) => { a.repeat = Math.round(v); layoutScene(); }, { min: -1, max: 10, step: 1, def: 0, show: (v) => (v < 0 ? "∞" : String(Math.round(v))) }),
        h("button.check" + (a.yoyo ? ".on" : ""), { onclick: () => ch(() => { a.yoyo = !a.yoyo; }) }, h("i", {}, a.yoyo ? icon("check", 14) : null), "Туда и обратно"),
        h("button.btn.wide", { "data-anim-del": "1", onclick: () => ch(() => { sc.anims = sc.anims.filter((x) => x !== a); scAnim = null; }) }, icon("trash", 16), "Убрать эту анимацию"));
    }
    out.push(h("div.sl-top.strong", {}, "Добавить здесь (в месте линии)"), h("div.seg.sc-presets", {}, ANIM_PRESETS.filter(([k]) => k !== "draw" || el.kind === "shape").map(([k, n]) => h("button", { "data-preset": k, onclick: () => { begin(); const ids = addPreset(P, el.id, k, t, uid); scAnim = ids[0] || null; re(); } }, n))));
    return out;
  }
  // привязка нового в месте линии: к клипу под линией (едет вместе с клипом), без клипов — к секундам
  // привязка в месте линии: к слову под линией (или следующему в пределах 0,6 с) — едет за речью; иначе к клипу; без клипов — к секундам
  function sceneAnchor(rel) {
    const { starts } = clipStarts(P.clips), i = P.clips.findIndex((c, k) => t >= starts[k] && t < starts[k] + len(c));
    if (i < 0) return { t: +(t + rel).toFixed(3) };
    const c = P.clips[i], s = srcAt(c, t - starts[i]), ws = (P.words && P.words[c.media]) || [];
    const w = ws.find((x) => x.start <= s && x.end > s && x.start >= Math.min(c.in, c.out)) || ws.find((x) => x.start > s && x.start - s < 0.6 && x.start <= Math.max(c.in, c.out));
    if (w) { const at = { w: [c.media, w.start], c: c.id }, tw = timeOf(P, at); if (tw != null) return { ...at, d: +(t - tw + rel).toFixed(3) }; }
    return { c: c.id, d: +(t - starts[i] + rel).toFixed(3) };
  }
  function sceneInsert(pack, msg, comp) {
    begin(); pause(); P.scene ||= { v: 1, elements: [], anims: [] };
    const id = comp ? insertComp(P.scene, pack, sceneAnchor, uid) : unpackEls(P.scene, pack, sceneAnchor, uid);
    clearObjSel("scene"); scSel = id; scAnim = null; objView = "sc-edit"; if (panel !== "scene") { panel = "scene"; requestAnimationFrame(fit); }
    layoutScene(); draw(); renderPanel(); syncBar(); save(); if (msg) toast(msg);
  }
  const fitH = (w, iw, ih) => { const r = canvas.getBoundingClientRect(); return +(w * (r.width / Math.max(1, r.height)) * ih / iw).toFixed(4); };   // высота в долях кадра для картинки ширины w
  const SC_NEW = {
    text: () => ({ kind: "text", box: { x: 0.5, y: 0.4, w: 0.8, h: 0 }, style: { text: "Текст", size: 0.07, color: "#ffffff" } }),
    rect: () => ({ kind: "shape", box: { x: 0.5, y: 0.4, w: 0.7, h: 0.08 }, style: { fill: "#111118", radius: 0.025 } }),
    ellipse: () => ({ kind: "shape", box: { x: 0.5, y: 0.4, w: 0.5, h: 0.08 }, style: { shape: "ellipse", fill: null, stroke: 0.007, strokeColor: "#ff3b30" } }),
    check: () => ({ kind: "shape", box: { x: 0.5, y: 0.4, w: 0.12, h: 0.07 }, style: { shape: "check", fill: null, stroke: 0.014, strokeColor: "#34c759" } }),
    arrow: () => ({ kind: "shape", box: { x: 0.5, y: 0.4, w: 0.3, h: 0.06 }, style: { shape: "arrow", fill: null, stroke: 0.01, strokeColor: "#ffffff" } }),
  };
  const scNew = (k) => sceneInsert({ elements: [{ id: "n", ...SC_NEW[k](), life: { from: { t: 0 }, to: { t: 3 } } }], anims: [] }, "Добавлено в месте линии — тяните пальцем");
  function scNewImage() {
    pause(); openOverlayPicker({ onImage: (rec) => { P.images[rec.key] = { name: rec.name, w: rec.w, h: rec.h, path: rec.path }; loadMaskImg(rec.key);
      sceneInsert({ elements: [{ id: "n", kind: "image", life: { from: { t: 0 }, to: { t: 3 } }, box: { x: 0.5, y: 0.4, w: 0.7, h: fitH(0.7, rec.w || 1, rec.h || 1) }, style: { src: rec.key, radius: 0.02 } }], anims: [] }, "Картинка в рамке — внутри можно сделать наезд"); },
      onVideo: () => toast("Видео ставьте наложением — в графике пока картинки") });
  }
  const myScene = () => settings.get("myScene") || [];
  function saveSceneMine(el) {
    const pack = packEls(P, el.id), name = el.name || (el.kind === "text" ? String(propOf(el, "text") || "").slice(0, 20) : SC_KIND[el.kind]) || "Моё";
    settings.set("myScene", [{ id: uid(), name, pack }, ...myScene()].slice(0, 60)); toast("Сохранено в «Мои» — вставляется в любом проекте");
  }
  // живая плитка приёма: тот же drawScene на маленьком холсте, по кругу
  const libTiles = new Set(); let libRaf = 0;
  const tilePic = (() => { let c = null; return () => { if (c) return c; c = document.createElement("canvas"); c.width = 120; c.height = 80; const g = c.getContext("2d"), gr = g.createLinearGradient(0, 0, 120, 80); gr.addColorStop(0, "#ff9f0a"); gr.addColorStop(1, "#5e5ce6"); g.fillStyle = gr; g.fillRect(0, 0, 120, 80); return c; }; })();
  function libTile(comp) {
    const cv = h("canvas", { width: 240, height: 240 }), P1 = { clips: [], scene: { v: 1, elements: [], anims: [] } }; let n = 0;
    insertComp(P1.scene, comp, (s) => ({ t: s }), () => "e" + n++);
    const L = Math.max(2, ...comp.elements.map((e) => e.life?.to?.t || 0)), FW = 240, FH = Math.round(FW * 16 / 9);   // кадр 9:16 шириной с плитку
    let cy = FH / 2; try { const g = [...sceneGeo(P1, FW, FH, L * 0.6).values()].flatMap((x) => x.quad.map((q) => q[1])); if (g.length) cy = (Math.min(...g) + Math.max(...g)) / 2; } catch {}
    libTiles.add({ cv, P: P1, len: L + 0.4, FW, FH, dy: 120 - cy });   // приём — в середине квадратной плитки
    if (!libRaf) libRaf = requestAnimationFrame(libLoop);
    return cv;
  }
  function libLoop(now) {
    libRaf = 0;
    for (const x of libTiles) {
      if (!x.cv.isConnected) { libTiles.delete(x); continue; }
      const g = x.cv.getContext("2d"), tt = (now / 1000) % x.len;
      g.clearRect(0, 0, x.cv.width, x.cv.height);
      g.save(); g.translate(0, x.dy);
      try { drawScene(g, x.FW, x.FH, tt, x.P, { mk: newCv, img: (k) => (k ? ovImgs.get(k)?.img || null : tilePic()) }); } catch {}
      g.restore();
    }
    if (libTiles.size) libRaf = requestAnimationFrame(libLoop);
  }
  // своя библиотека приёмов в MEGA «10 бит/.studio/lib/*.json» (её пишет и чат «Монтаж»): читается при открытии «Графики»
  let megaLib = null, megaLibBusy = false;
  async function loadMegaLib(force) {
    if (megaLibBusy || (megaLib && !force)) return;
    megaLibBusy = true;
    try {
      const files = ((await cloud.list(CPATHS.lib)) || []).filter((f) => !f.dir && /\.json$/i.test(f.name)), out = [];
      for (const f of files) {
        try {
          const c = JSON.parse(await cloud.getText(CPATHS.lib, f.name)), chk = checkComp(c);
          if (!chk.ok) { console.warn("приём", f.name, chk.warn); continue; }
          out.push({ ...c, id: c.id || "lib:" + f.name, name: c.name || f.name.replace(/\.json$/i, ""), group: c.group || "Библиотека", warn: chk.warn });
        } catch (e) { console.warn("приём не прочитан", f.name); }
      }
      megaLib = out;
    } catch { megaLib = []; }
    megaLibBusy = false;
    if (panel === "scene" && !scSel) renderPanel();
  }
  async function saveSceneLib(el) {
    const pack = packEls(P, el.id), c = el.comp, name = el.name || SC_KIND[el.kind] || "Приём";
    const comp = { v: 1, id: "lib:" + uid(), name, group: "Мои в MEGA", ...pack,
      ...(c && c.schema ? { schema: c.schema.map((f) => ({ ...f, set: (f.set || []).map(([id, pr]) => [c.map[id] || id, pr]) })) } : {}) };
    try { await cloud.putText(CPATHS.lib, name.replace(/[\\/:*?"<>|]+/g, " ").slice(0, 60) + ".json", JSON.stringify(comp)); megaLib = null; toast("Приём сохранён в библиотеку MEGA — виден на всех устройствах и чату «Монтаж»"); }
    catch (e) { toast("Не сохранилось в MEGA: " + (e.message || e)); }
  }
  function sceneAddPanel() {
    const mine = myScene();
    const lib = [...SCENE_LIB, ...(megaLib || [])];
    if (!megaLib) loadMegaLib();
    return [h("p.hint", {}, "Графика рисуется поверх видео и едет за словом под линией. Нажмите на неё на видео: первое касание — группа, второе — то, что внутри."),
      ...libGroups(lib).flatMap((g) => [h("div.sl-top.strong", {}, g), h("div.tiles.anim.sc-lib", {}, lib.filter((c) => (c.group || "Мои") === g).map((c) => h("button", { "data-comp": c.id, "aria-label": c.name, onclick: () => sceneInsert(c, "«" + c.name + "» — в месте линии. Поля приёма — в «Свойствах»" + (c.warn?.length ? ". ⚠ " + c.warn[0] : ""), true) }, libTile(c), h("span", {}, (c.warn?.length ? "⚠ " : "") + c.name))))]),
      h("div.sl-top.strong", {}, "Добавить в месте линии"),
      // поверх видео — то, что раньше было вкладкой «Наложение»: фото/видео с устройства, из MEGA, футажи, фигуры
      h("button.btn.primary.wide", { "data-sc-overlay": "1", onclick: pickOverlay }, icon("layers", 18), "Картинка или видео поверх"),
      h("div.seg.sc-presets", {}, h("button", { "data-sc-new": "text", onclick: () => addText() }, "Текст"),
        [["rect", "Плашка"], ["ellipse", "Обводка"], ["check", "Галочка"], ["arrow", "Стрелка"]].map(([k, n]) => h("button", { "data-sc-new": k, onclick: () => scNew(k) }, n))),
      ...(mine.length ? [h("div.sl-top.strong", {}, "Мои"), h("div.seg.sc-presets", {}, mine.map((m) => h("button", { "data-sc-mine-use": m.id, onclick: () => sceneInsert(m.pack, "Вставлено из «Моих»") }, m.name,
        h("i.sc-x", { title: "Убрать из «Моих»", onclick: (e) => { e.stopPropagation(); settings.set("myScene", myScene().filter((x) => x.id !== m.id)); renderPanel(); } }, " ×"))))] : [])];
  }
  // ——— готовые куски (baked): видео, которое нарисовал чат «Монтаж» тем, чего движок не умеет; режется и двигается как клип.
  // Рецепт — описание для чата; «Пересобрать» кладёт заявку в MEGA «10 бит/.studio/to-chat» (только по нажатию владельца).
  function bakedObj() {
    if (objKind() === "overlay") { const o = P.overlays.find((x) => x.id === ovSel); return o && o.baked ? { o, kind: "overlay" } : null; }
    const c = sel && P.clips.find((x) => x.id === sel); return c && c.baked ? { o: c, kind: "clip" } : null;
  }
  function bakedPanel() {
    const b = bakedObj(); if (!b) return [h("p.hint", {}, "Выберите готовый кусок на дорожке (значок ⚙).")];
    const k = b.o.baked, note = h("textarea.sc-text", { rows: 3, placeholder: "Что поменять (необязательно)", "aria-label": "Что поменять" });
    const recipe = typeof k.recipe === "string" ? k.recipe : JSON.stringify(k.recipe || {}, null, 1);
    return [h("p.hint", {}, "Этот кусок собран чатом «" + (k.by || "Монтаж") + "» как готовое видео: его режут и двигают как клип, а поменять рисунок можно только пересборкой."),
      h("div.sl-top", {}, "Рецепт"), h("pre.baked-recipe", {}, recipe.slice(0, 4000)),
      note, h("button.btn.primary.wide", { "data-rebuild": "1", onclick: () => rebuildBaked(b, note.value) }, icon("magic", 16), "Пересобрать в чате «Монтаж»"),
      k.asked ? h("p.hint", {}, "Заявка отправлена " + new Date(k.asked).toLocaleString("ru-RU") + ". Новый кусок придёт через мост с чатом.") : null];
  }
  async function rebuildBaked(b, note) {
    const k = b.o.baked, req = { v: 1, kind: "rebuild", project: P.id, target: { kind: b.kind, id: b.o.id, media: b.o.media }, recipe: k.recipe, note: note || "", at: Date.now() };
    try {
      await cloud.putText(CPATHS.toChat, `rebuild-${P.id}-${b.o.id}.json`, JSON.stringify(req));
      begin(); k.asked = req.at; save(); renderPanel(); toast("Заявка на пересборку — в MEGA для чата «Монтаж»");
    } catch (e) { toast("Не отправилось в MEGA: " + (e.message || e)); }
  }
  function selectScene(id) { clearObjSel("scene"); scSel = id; scAnim = null; queueMicrotask(layoutScene); if (panel && panel !== "scene") { panel = null; objView = null; requestAnimationFrame(fit); } pause(); layoutTexts(); layoutOvs(); renderPanel(); syncBar(); draw(); }
  function syncScGizmo() {
    const Q = scSel && !playing && P.scene?.elements?.length && !vmaskEl() ? sceneQuad(scGeo().geo, scSel) : null;   // у маски — своя рамка (mgz)
    scgz.hidden = !Q; if (!Q) return;
    const cr = canvas.getBoundingClientRect(), vr = view.getBoundingClientRect();
    Object.assign(scgz.style, { left: cr.left - vr.left + "px", top: cr.top - vr.top + "px", width: cr.width + "px", height: cr.height + "px", transform: "none" });
    const w = Math.hypot(Q[1][0] - Q[0][0], Q[1][1] - Q[0][1]), hh = Math.hypot(Q[3][0] - Q[0][0], Q[3][1] - Q[0][1]), a = Math.atan2(Q[1][1] - Q[0][1], Q[1][0] - Q[0][0]) * 180 / Math.PI;
    Object.assign(scBox.style, { left: (Q[0][0] + Q[2][0]) / 2 - w / 2 + "px", top: (Q[0][1] + Q[2][1]) / 2 - hh / 2 + "px", width: w + "px", height: hh + "px", transform: `rotate(${a}deg)` });
  }
  let scG = null;   // жест: { id, snap, geo, W, H, c — центр на экране, p0 — касания в начале, moved }
  const scTouch = new Map();
  const scStart = () => {
    const { r, geo } = scGeo(), g = geo.get(scSel), Q = g && g.quad;
    if (!Q) { scG = null; return; }
    scG = { id: scSel, snap: snapEl(P.scene, scSel), geo, W: r.width, H: r.height, r, c: [r.left + (Q[0][0] + Q[2][0]) / 2, r.top + (Q[0][1] + Q[2][1]) / 2], p0: [...scTouch.values()].map((e) => [e.clientX, e.clientY]), moved: scG?.moved || false, k: scG?.k };
  };
  const scMove = (pts) => {
    const g = scG; if (!g) return;
    const p0 = g.p0, d = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]), ang = (a, b) => Math.atan2(b[1] - a[1], b[0] - a[0]);
    if (!g.moved) { if (d(pts[0], p0[0]) < 5 && !(g.k || pts.length > 1)) return; g.moved = true; begin(); }
    restoreEl(P.scene, g.snap);
    let k = 1, rot = 0, dx = 0, dy = 0;
    if (g.k === "sz") k = d(pts[0], g.c) / Math.max(1, d(p0[0], g.c));
    else if (g.k === "rot") rot = (ang(g.c, pts[0]) - ang(g.c, p0[0])) * 180 / Math.PI;
    else if (pts.length > 1 && p0.length > 1) { k = d(pts[0], pts[1]) / Math.max(1, d(p0[0], p0[1])); rot = (ang(pts[0], pts[1]) - ang(p0[0], p0[1])) * 180 / Math.PI; dx = (pts[0][0] + pts[1][0] - p0[0][0] - p0[1][0]) / 2; dy = (pts[0][1] + pts[1][1] - p0[0][1] - p0[1][1]) / 2; }
    else { dx = pts[0][0] - p0[0][0]; dy = pts[0][1] - p0[0][1]; }
    if (dx || dy) { const [fx, fy] = parentDelta(g.geo, g.id, dx, dy, g.W, g.H); editProp(P, g.id, "x", (v) => +(v + fx).toFixed(4), t); editProp(P, g.id, "y", (v) => +(v + fy).toFixed(4), t); }
    if (k !== 1) editProp(P, g.id, "scale", (v) => +clamp(v * k, 0.02, 50).toFixed(4), t);
    if (rot) { const base = g.snap.el.style?.rot || 0; let r1 = ((base + rot + 540) % 360) - 180; for (const s0 of [-180, -90, 0, 90, 180]) if (Math.abs(r1 - s0) < 3) r1 = s0; const dr = r1 - base; editProp(P, g.id, "rot", (v) => +(v + dr).toFixed(2), t); }
    draw();
  };
  const scEnd = () => { if (scG?.moved) { save(); renderPanel(); syncKeys(); layoutScene(); } scG = null; layoutScene(); };
  scgz.addEventListener("pointerdown", (e) => {
    const k = e.target.dataset?.sh; if (!k || !scSel) return;
    e.preventDefault(); e.stopPropagation(); try { e.target.setPointerCapture(e.pointerId); } catch {} pause();
    scTouch.clear(); scTouch.set(e.pointerId, e); scG = null; scStart(); if (scG) scG.k = k;
  });
  scgz.addEventListener("pointermove", (e) => { if (scG && scTouch.has(e.pointerId)) scMove([[e.clientX, e.clientY]]); });
  for (const ev of ["pointerup", "pointercancel"]) scgz.addEventListener(ev, (e) => { if (scTouch.delete(e.pointerId)) scEnd(); });
  canvas.addEventListener("pointerdown", (e) => {   // раньше остальных касаний по видео (capture)
    if (full || pickPoint || !P.scene?.elements?.length || SC_BUSY.has(panel)) return;   // в этих панелях палец по видео занят своим
    if (!scTouch.size) {
      const { r, geo } = scGeo(), hit = sceneHit(geo, e.clientX - r.left, e.clientY - r.top, scSel, e.pointerType === "mouse" ? 2 : 10);
      if (!hit) { if (scSel) { e.stopImmediatePropagation(); unselectObj(); } return; }
      if (hit !== scSel) selectScene(hit);
    }
    e.stopImmediatePropagation(); e.preventDefault(); try { canvas.setPointerCapture(e.pointerId); } catch {}
    scTouch.set(e.pointerId, e); scStart();
  }, true);
  canvas.addEventListener("pointermove", (e) => { if (!scTouch.has(e.pointerId)) return; e.stopImmediatePropagation(); scTouch.set(e.pointerId, e); scMove([...scTouch.values()].map((p) => [p.clientX, p.clientY])); }, true);
  for (const ev of ["pointerup", "pointercancel"]) canvas.addEventListener(ev, (e) => { if (!scTouch.has(e.pointerId)) return; e.stopImmediatePropagation(); scTouch.delete(e.pointerId); if (scTouch.size) scStart(); else scEnd(); }, true);
  // направляющие (как в CapCut Pro): центр объекта подошёл к центру кадра (8 точек экрана) — прилипает, видна розовая линия
  const guideV = h("i.guide-c.v", { hidden: true }), guideH = h("i.guide-c.h", { hidden: true }), guideOn = { x: false, y: false };
  view.append(guideV, guideH);
  function snG(v, axis, r) {
    if (Math.abs(v - 0.5) * (axis === "x" ? r.width : r.height) < 8) { guideOn[axis] = true; return 0.5; }
    return v;
  }
  function showGuides() {
    const cr = canvas.getBoundingClientRect(), vr = view.getBoundingClientRect();
    guideV.hidden = !guideOn.x; guideH.hidden = !guideOn.y;
    if (guideOn.x) Object.assign(guideV.style, { left: cr.left - vr.left + cr.width / 2 + "px", top: cr.top - vr.top + "px", height: cr.height + "px" });
    if (guideOn.y) Object.assign(guideH.style, { top: cr.top - vr.top + cr.height / 2 + "px", left: cr.left - vr.left + "px", width: cr.width + "px" });
  }
  const hideGuides = () => { guideOn.x = guideOn.y = false; guideV.hidden = guideH.hidden = true; };
  // кадр пальцами на превью
  const ptrs = new Map(); let g0 = null;
  canvas.addEventListener("pointerdown", (e) => {
    if (full) return;   // на полном экране видео только смотрим
    if (pickPoint && panel === "stab") {   // выбор точки: касание — точка, провести пальцем — рамка вокруг объекта
      const r = canvas.getBoundingClientRect(); e.preventDefault(); canvas.setPointerCapture(e.pointerId);
      const x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height; pickDrag = { id: e.pointerId, x0: x, y0: y, x1: x, y1: y }; draw(); return;
    }
    const cl = objKind() === "cloud" && P.clouds.find((x) => x.id === cloudSel);
    const mkObj = panel === "mask" && P.masks.find((x) => x.id === maskSel && t >= x.start && t < x.end), mk = mkObj ? mkNow(mkObj) : null;
    const free = !panel;   // без панели касание по видео выбирает наложение или текст под пальцем (иначе — пуск/пауза)
    if ((panel === "overlay" || free) && ptrs.size === 0) {   // выбрать наложение пальцем прямо на видео
      const r = canvas.getBoundingClientRect(), hit = ovAt(P.overlays, t, r.width, r.height, e.clientX - r.left, e.clientY - r.top, ovSize);
      if (hit && hit.id !== ovSel) selectOverlay(hit.id);
    }
    if ((panel === "text" || free) && ptrs.size === 0) {   // выбрать титр пальцем: ближайший к точке из видимых сейчас
      const r = canvas.getBoundingClientRect(), px = (e.clientX - r.left) / r.width, py = (e.clientY - r.top) / r.height;
      let best = null, bd = 0.12;
      for (const x of P.texts) if (t >= x.start && t < x.end) { const st = normStyle({ ...TEXT_DEFAULT, ...x.style }), d = Math.hypot((px - st.x) * 0.5, py - st.y); if (d < bd) { bd = d; best = x; } }
      if (best && best.id !== txtSel) selectText(best.id);
    }
    const ok = objKind();   // выбранный объект двигается пальцем и без открытой панели
    const tx = ok === "text" && P.texts.find((x) => x.id === txtSel && t >= x.start && t < x.end);
    const ov = ok === "overlay" && P.overlays.find((x) => x.id === ovSel && t >= x.start && t < x.end);
    const clipFree = !panel && !ok && !!sel && !target()?.keys?.length;   // (с ключами кадр правится в «Кадре»)   // выбран клип, панели нет — его кадр двигается пальцем, касание без движения — пуск
    const om = ov && panel === "overlay" && ovTab === 2 && ov.mask && ov.mask.shape && ov.mask.shape !== "none";   // вкладка «Маска» наложения: тянем маску, а не наложение
    const mode = panel === "frame" || clipFree ? "frame" : tx ? "txt" : om ? "omask" : ov ? "ov" : mk ? (mkObj.clip ? "omask" : "mask") : cl ? "cloud" : panel === "subs" && P.subs?.on && lines.length ? "subs" : null;
    if (!mode) { if (ptrs.size === 0) freeTap = { id: e.pointerId, x: e.clientX, y: e.clientY }; return; }   // пуск/пауза — когда палец поднят (два пальца — увеличение)
    const c = mode === "frame" ? target() : null; if (mode === "frame" && !c) return;
    canvas.setPointerCapture(e.pointerId); ptrs.set(e.pointerId, e);
    if (mode === "frame" && ptrs.size === 1) begin();
    const ps = [...ptrs.values()], d = ps[1] ? Math.hypot(ps[0].clientX - ps[1].clientX, ps[0].clientY - ps[1].clientY) : 0;
    if (mode === "frame") { const lc = clamp(t - startOf(P.clips.indexOf(c)), 0, len(c)), obj = c.keys?.length ? addKey(c, lc) : (c.frame ||= { ...FRAME_DEFAULT }); g0 = { mode, c, obj, fr: { ...frameAt(c, lc) }, x: ps[0].clientX, y: ps[0].clientY, d }; }
    else if (mode === "txt") { const st = txNow(tx); g0 = { mode, x: tx, s0: { x: st.x, y: st.y, size: st.size }, px: ps[0].clientX, py: ps[0].clientY, x0: ps[0].clientX, y0: ps[0].clientY, d, moved: g0?.moved || false }; g0.x = ps[0].clientX; g0.y = ps[0].clientY; g0.tx = tx; }
    else if (mode === "ov") { const a = ps[1] ? Math.atan2(ps[1].clientY - ps[0].clientY, ps[1].clientX - ps[0].clientX) : 0, on = ovNow(ov); g0 = { mode, o: ov, s0: { x: on.x, y: on.y, scale: on.scale, rot: on.rot || 0 }, a, x: ps[0].clientX, y: ps[0].clientY, d, moved: g0?.moved || false }; }
    else if (mode === "omask") { const T = mgzTarget(); if (!T) return; g0 = { mode, o: ov, T, s0: { x: T.m.x, y: T.m.y, w: T.m.w, h: T.m.h }, f: T.frame, x: ps[0].clientX, y: ps[0].clientY, d, moved: g0?.moved || false }; }
    else if (mode === "mask") g0 = { mode: "cloud", cl: objEdit(mkObj, MASKT_KEYS, mk), s0: { x: mk.x ?? 0.5, y: mk.y ?? 0.5, w: mk.w ?? MASK_DEFAULT.w, h: mk.h ?? MASK_DEFAULT.h }, x: ps[0].clientX, y: ps[0].clientY, d, moved: g0?.moved || false };
    else if (mode === "cloud") { const now = clNow(cl); g0 = { mode, cl: objEdit(cl, CLOUD_KEYS, now), s0: { x: now.x, y: now.y, w: now.w, h: now.h }, x: ps[0].clientX, y: ps[0].clientY, d, moved: g0?.moved || false }; if (cl.keys?.length) layoutClouds(); }
    else {   // у каждой выбранной строки — своё место и размер: двигаем все вместе, не собирая в одну точку
      const st = subApi.cur(), base = P.subs?.style || {};
      const each = targets().map((o) => {
        const v = normStyle({ ...base, ...o }), l = o.keys?.length && lineOfLs(o);
        if (!l) return { o, x: v.x, y: v.y, size: v.size };
        const tau = clamp(t - l.start, 0, l.end - l.start), kv = { ...v, ...keyedAt(o.keys, tau, TXT_KEYS, v) };   // строка с ключами: правим ключ в этот миг
        return { o: null, lazy: () => addObjKey(o, tau, TXT_KEYS, v), x: kv.x, y: kv.y, size: kv.size };
      });
      g0 = { mode, s0: { x: st.x, y: st.y, size: st.size }, each, x: ps[0].clientX, y: ps[0].clientY, d, moved: g0?.moved || false };
    }
  });
  canvas.addEventListener("pointermove", (e) => {
    if (pickDrag && e.pointerId === pickDrag.id) { const r = canvas.getBoundingClientRect(); pickDrag.x1 = clamp((e.clientX - r.left) / r.width, 0, 1); pickDrag.y1 = clamp((e.clientY - r.top) / r.height, 0, 1); draw(); return; }
    if (!ptrs.has(e.pointerId) || !g0) return;
    ptrs.set(e.pointerId, e);
    const ps = [...ptrs.values()], r = canvas.getBoundingClientRect(), k = ps.length >= 2 && g0.d ? Math.hypot(ps[0].clientX - ps[1].clientX, ps[0].clientY - ps[1].clientY) / g0.d : 0;
    const dx = (ps[0].clientX - g0.x) / r.width, dy = (ps[0].clientY - g0.y) / r.height;
    guideOn.x = guideOn.y = false;
    if (g0.mode === "frame") {
      const fr = g0.obj;
      if (k) fr.scale = clamp(g0.fr.scale * k, 0.2, 4); else { fr.x = snG(clamp(g0.fr.x + dx, -1, 1) + 0.5, "x", r) - 0.5; fr.y = snG(clamp(g0.fr.y + dy, -1, 1) + 0.5, "y", r) - 0.5; }
    } else if (g0.mode === "txt") {
      if (!g0.moved) { if (!k && Math.hypot(dx * r.width, dy * r.height) < 5) return; g0.moved = true; pause(); begin(); }
      if (!g0.w) { const had = g0.tx.keys?.length && objKeyAt(g0.tx, t - g0.tx.start); g0.w = txEdit(g0.tx); if (g0.tx.keys?.length && !had) layoutTexts(); }
      const st = g0.w;
      if (k) st.size = clamp(g0.s0.size * k, 0.02, 0.3);
      else { st.x = snG(clamp(g0.s0.x + dx, 0.05, 0.95), "x", r); st.y = snG(clamp(g0.s0.y + dy, 0.03, 0.97), "y", r); }
    } else if (g0.mode === "ov") {
      if (!g0.moved) { if (!k && Math.hypot(dx * r.width, dy * r.height) < 5) return; g0.moved = true; pause(); begin(); const had = g0.o.keys?.length && objKeyAt(g0.o, t - g0.o.start); g0.w = ovEdit(g0.o); if (g0.o.keys?.length && !had) layoutOvs(); }
      const o = g0.w || g0.o;
      if (k) { o.scale = clamp(g0.s0.scale * k, 0.03, 4); const a = Math.atan2(ps[1].clientY - ps[0].clientY, ps[1].clientX - ps[0].clientX); let rot = g0.s0.rot + (a - g0.a) * 180 / Math.PI; rot = ((rot + 540) % 360) - 180; o.rot = Math.abs(rot) < 3 ? 0 : Math.round(rot); }
      else { o.x = snG(clamp(g0.s0.x + dx, -0.5, 1.5), "x", r); o.y = snG(clamp(g0.s0.y + dy, -0.5, 1.5), "y", r); }
    } else if (g0.mode === "omask") {   // маска наложения: сдвиг в осях наложения (с его поворотом и отражением)
      if (!g0.moved) { if (!k && Math.hypot(dx * r.width, dy * r.height) < 5) return; g0.moved = true; pause(); begin(); }
      if (k) { g0.T.set("w", clamp(g0.s0.w * k, 0.03, 3)); g0.T.set("h", clamp(g0.s0.h * k, 0.02, 3)); }
      else {
        const a = -(g0.f.rot || 0) * Math.PI / 180, X = dx * r.width, Y = dy * r.height;
        let lx = (X * Math.cos(a) - Y * Math.sin(a)) / g0.f.w; const ly = (X * Math.sin(a) + Y * Math.cos(a)) / g0.f.h;
        if (g0.f.flip) lx = -lx;
        g0.T.set("x", clamp(g0.s0.x + lx, -0.5, 1.5)); g0.T.set("y", clamp(g0.s0.y + ly, -0.5, 1.5));
      }
    } else if (g0.mode === "cloud") {
      if (!g0.moved) { if (!k && Math.hypot(dx * r.width, dy * r.height) < 5) return; g0.moved = true; pause(); begin(); }
      const c = g0.cl;
      if (k) { c.w = clamp(g0.s0.w * k, 0.1, 1.6); c.h = clamp(g0.s0.h * k, 0.03, 1.2); }
      else { c.x = snG(clamp(g0.s0.x + dx, 0, 1), "x", r); c.y = snG(clamp(g0.s0.y + dy, 0, 1), "y", r); }
    } else {
      if (!g0.moved) { if (!k && Math.hypot(dx * r.width, dy * r.height) < 5) return; g0.moved = true; pause(); begin(); }
      if (g0.each) for (const e of g0.each) if (e.lazy) { e.o = e.lazy(); e.lazy = null; relines(); }
      if (g0.each && (g0.each.length > 1 || g0.each[0].o.t != null)) {   // группа (или строка с ключами): каждая строка сдвигается и растёт от своего места
        for (const e of g0.each) { if (k) e.o.size = clamp(e.size * k, 0.025, 0.2); else if (subApi.scope() !== "word") { e.o.x = clamp(e.x + dx, 0.02, 0.98); e.o.y = clamp(e.y + dy, 0.02, 0.98); } }
      } else {
        const st = subApi.st();
        if (k) st.size = clamp(g0.s0.size * k, 0.025, 0.2);
        else if (subApi.scope() !== "word") { st.x = snG(clamp(g0.s0.x + dx, 0.05, 0.95), "x", r); st.y = snG(clamp(g0.s0.y + dy, 0.05, 0.95), "y", r); }
      }
    }
    showGuides();
    draw();
  });
  const up = (e) => {
    if (!ptrs.delete(e.pointerId)) return;
    hideGuides();
    const g = g0; if (!ptrs.size) g0 = null;
    if (ptrs.size) return;
    if ((g?.mode === "subs" || g?.mode === "cloud" || (g?.mode === "frame" && panel !== "frame")) && !g.moved) return toggle();
    if ((g?.mode === "ov" || g?.mode === "txt") && !g.moved) return;
    renderPanel(); save();
  };
  const pickUp = (e) => {
    if (!pickDrag || e.pointerId !== pickDrag.id) return false;
    const d = pickDrag, o = out(), wpx = Math.abs(d.x1 - d.x0) * o.w, hpx = Math.abs(d.y1 - d.y0) * o.h; pickDrag = null;
    if (e.type === "pointercancel") { draw(); return true; }
    const box = Math.max(wpx, hpx) > Math.min(o.w, o.h) * 0.04;   // провели — рамка: её центр и размер; иначе — точка выбранного размера
    pickTrackAt(box ? (d.x0 + d.x1) / 2 : d.x0, box ? (d.y0 + d.y1) / 2 : d.y0, box ? clamp(Math.max(wpx, hpx) / Math.min(o.w, o.h), 0.04, 0.6) : trackSize);
    syncPick(); draw(); renderPanel(); return true;
  };
  canvas.addEventListener("pointerup", (e) => { if (!pickUp(e)) up(e); }); canvas.addEventListener("pointercancel", (e) => { if (!pickUp(e)) up(e); });

  // ——— увеличение превью — только просмотр, проект не меняется (docs/SPEED-PLAN.md): два пальца по видео, когда жест не занят
  // объектом (выбранный объект — как раньше, два пальца меняют его размер); при увеличении один палец двигает вид; двойное касание
  // или значок «200 %» — обратно во весь экран; 🔍 — сразу 200 %. Мышь — Ctrl/⌘+колесо (колесо при увеличении — сдвиг), трекпад — щипок.
  // Холст остаётся на своём месте в раскладке, масштаб и сдвиг — transform (касания считают по getBoundingClientRect — всё сходится);
  // после жеста холст перерисовывается в большем разрешении.
  let freeTap = null, lastTap = null, tapT = 0, zg = null, sharpT = 0, touchN = 0;
  const zoomTag = h("button.chip.zoom-tag", { hidden: true, "data-zoom": "1", "aria-label": "Во весь экран", title: "Во весь экран", onclick: (e) => { e.stopPropagation(); zoomReset(); } });
  const zoomBtn = h("button.chip.zoom-btn", { "data-zoom-in": "1", "aria-label": "Увеличить картинку", title: "Увеличить (два пальца или Ctrl+колесо)", onclick: (e) => { e.stopPropagation(); if (vz.k > 1) zoomReset(); else { const r = view.getBoundingClientRect(); zoomAt(2, r.left + r.width / 2, r.top + r.height / 2); } } }, icon("zoom", 18));
  view.append(zoomTag, zoomBtn);
  const zoomOrigin = () => { const r = view.getBoundingClientRect(); return [r.left + canvas.offsetLeft + canvas.offsetWidth / 2, r.top + canvas.offsetTop + canvas.offsetHeight / 2]; };
  function zoomApply() {
    const k = vz.k, mx = Math.max(0, (canvas.offsetWidth * k - view.clientWidth) / 2 + 8), my = Math.max(0, (canvas.offsetHeight * k - view.clientHeight) / 2 + 8);
    vz.x = clamp(vz.x, -mx, mx); vz.y = clamp(vz.y, -my, my);
    const tr = k === 1 ? "" : `translate(${vz.x.toFixed(1)}px, ${vz.y.toFixed(1)}px) scale(${k.toFixed(4)})`;
    for (const el of [canvas, over, guides, ...blendCvs.values()]) el.style.transform = tr;
    zoomTag.hidden = k === 1; zoomTag.textContent = Math.round(k * 100) + " %"; zoomBtn.classList.toggle("on", k > 1);
    view.classList.toggle("zoomed", k > 1);
    try { syncGizmo(); syncScGizmo(); } catch {}
  }
  // s — начало жеста { k, x, y, cx, cy }: точка картинки под (cx, cy) уходит под (mx, my) при масштабе k1
  function zoomFrom(s, k1, mx, my) {
    k1 = clamp(k1, 1, 8); const [ox, oy] = zoomOrigin(), ux = (s.cx - ox - s.x) / s.k, uy = (s.cy - oy - s.y) / s.k;
    if (k1 < 1.03) { vz.k = 1; vz.x = vz.y = 0; } else { vz.k = k1; vz.x = mx - ox - ux * k1; vz.y = my - oy - uy * k1; }
    zoomApply();
  }
  const zoomAt = (k1, px, py) => { zoomFrom({ k: vz.k, x: vz.x, y: vz.y, cx: px, cy: py }, k1, px, py); zoomSharp(); };
  function zoomReset() { vz.k = 1; vz.x = vz.y = 0; zoomApply(); zoomSharp(); }
  function zoomSharp() { clearTimeout(sharpT); sharpT = setTimeout(() => { const ks = vz.k > 1 ? Math.min(4, vz.k) : 1; if (ks !== vz.ks) { vz.ks = ks; fit(); } }, 200); }
  const onPic = (e) => e.target === canvas || e.target === view;
  const claimed = () => !!g0 || scTouch.size > 0 || !!pickDrag;
  const zp = new Map();
  view.addEventListener("pointerdown", (e) => {
    if (e.pointerType === "mouse" || !onPic(e)) return;
    if (e.isPrimary) { zp.clear(); zg = null; }   // новое касание — прошлые пальцы забыты (если отпускание потерялось)
    zp.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (zp.size === 1 && full && vz.k > 1) freeTap = { id: e.pointerId, x: e.clientX, y: e.clientY, full: true };   // полный экран: палец — сдвиг увеличенного
    if (zp.size === 2 && (zg || !claimed())) {   // второй палец, а жест не занят объектом — увеличение
      e.stopImmediatePropagation(); e.preventDefault(); freeTap = null; clearTimeout(tapT); lastTap = null;
      const [a, b] = [...zp.values()];
      zg = { d: Math.max(20, Math.hypot(a.x - b.x, a.y - b.y)), k: vz.k, x: vz.x, y: vz.y, cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2 };
    }
  }, true);
  view.addEventListener("pointermove", (e) => {
    if (zp.has(e.pointerId)) zp.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (zg && zp.has(e.pointerId)) {
      e.stopImmediatePropagation();
      const ps = [...zp.values()];
      if (ps.length >= 2) { const [a, b] = ps; zoomFrom(zg, zg.k * Math.hypot(a.x - b.x, a.y - b.y) / zg.d, (a.x + b.x) / 2, (a.y + b.y) / 2); }
      else zoomFrom(zg, zg.k, ps[0].x, ps[0].y);   // остался один палец — сдвиг
      return;
    }
    const f = freeTap;
    if (f && f.id === e.pointerId && vz.k > 1) {   // один палец по увеличенному — сдвиг вида
      if (!f.pan && Math.hypot(e.clientX - f.x, e.clientY - f.y) < 6) return;
      f.pan ||= { k: vz.k, x: vz.x, y: vz.y, cx: f.x, cy: f.y };
      e.stopImmediatePropagation(); zoomFrom(f.pan, f.pan.k, e.clientX, e.clientY);
    }
  }, true);
  const zEnd = (e) => {
    const had = zp.delete(e.pointerId);
    if (zg && had) {
      e.stopImmediatePropagation();
      if (zp.size === 1) { const [a] = [...zp.values()]; zg = { d: 20, k: vz.k, x: vz.x, y: vz.y, cx: a.x, cy: a.y }; }
      else if (!zp.size) { zg = null; zoomSharp(); }
      return;
    }
    const f = freeTap; if (!f || f.id !== e.pointerId) return;
    freeTap = null;
    if (f.pan) { e.stopImmediatePropagation(); return; }
    if (e.type === "pointercancel" || f.full || !view.contains(e.target) || Math.hypot(e.clientX - f.x, e.clientY - f.y) > 12) return;   // увели палец — не касание
    if (vz.k > 1) {   // увеличено: двойное касание — во весь экран, одно — пуск/пауза (чуть позже, чтобы отличить)
      const now = performance.now();
      if (lastTap && now - lastTap.t < 320 && Math.hypot(e.clientX - lastTap.x, e.clientY - lastTap.y) < 40) { clearTimeout(tapT); lastTap = null; zoomReset(); return; }
      lastTap = { t: now, x: e.clientX, y: e.clientY }; clearTimeout(tapT); tapT = setTimeout(() => { lastTap = null; toggle(); }, 320);
    } else toggle();
  };
  addEventListener("pointerup", zEnd, true); addEventListener("pointercancel", zEnd, true);   // отпустили и за пределами картинки — касание забыто
  view.addEventListener("wheel", (e) => {
    if (e.ctrlKey || e.metaKey) { e.preventDefault(); zoomAt(vz.k * Math.exp(-clamp(e.deltaY * (e.deltaMode ? 16 : 1), -100, 100) * 0.006), e.clientX, e.clientY); }
    else if (vz.k > 1) { e.preventDefault(); zoomFrom({ k: vz.k, x: vz.x, y: vz.y, cx: 0, cy: 0 }, vz.k, -e.deltaX, -e.deltaY); }
  }, { passive: false });
  // трекпад Safari (Mac, iPad с клавиатурой): щипок приходит жестом; пальцы по экрану — касаниями (выше), жест тогда не считаем
  view.addEventListener("touchstart", (e) => { touchN = e.touches.length; }, { passive: true });
  for (const ev of ["touchend", "touchcancel"]) view.addEventListener(ev, (e) => { touchN = e.touches.length; }, { passive: true });
  let gz = null;
  view.addEventListener("gesturestart", (e) => { e.preventDefault(); gz = touchN ? null : { k: vz.k, x: vz.x, y: vz.y, cx: e.clientX, cy: e.clientY }; }, { passive: false });
  view.addEventListener("gesturechange", (e) => { e.preventDefault(); if (gz) zoomFrom(gz, gz.k * e.scale, gz.cx, gz.cy); }, { passive: false });
  view.addEventListener("gestureend", (e) => { e.preventDefault(); if (gz) { gz = null; zoomSharp(); } }, { passive: false });

  // ——— выделение рамкой (мышь: компьютер, iPad с мышью или трекпадом). Протянуть по пустому месту дорожки — выделяется всё,
  // чего коснулась рамка: клипы, наложения, титры, звуки, эффекты, облака, субтитры. Shift/⌘ + щелчок — добавить или убрать
  // объект. Выделенные титры, наложения, звуки, эффекты и облака тянутся вместе (клипы и субтитры привязаны к видео и речи —
  // их не двигаем); Delete или корзина — удалить всё выделенное; Esc или щелчок по пустому месту — снять.
  const KINDS = { ov: () => P.overlays, tx: () => P.texts, sn: () => P.sounds, fx: () => P.effects, cl: () => P.clouds, mk: () => P.masks, sc: () => lifeBars(P, total()) };
  const ITEMS = ".clip, .ov, .tx, .sn, .fx, .cl, .mk, .sub, .sc, .sca";   // .sca — анимации графики: в общее выделение не входят
  const itemKey = (el) => {
    for (const k of ["clip", "ov", "tx", "sn", "fx", "cl", "mk", "sc"]) if (el.classList.contains(k)) return k + ":" + el.dataset.id;
    if (el.classList.contains("sub") && lines[+el.dataset.i]) return "sub:" + lineId(lines[+el.dataset.i]);
    return null;
  };
  const mcount = h("span"), mbar = h("div.mbar", { hidden: true }, mcount,
    h("button", { "data-msel": "delete", onclick: () => removeMany() }, icon("trash", 14), "Удалить"),
    h("button", { "data-msel": "clear", "aria-label": "Снять выделение", onclick: () => { msel.clear(); markSel(); syncBar(); } }, icon("close", 14)));
  tl.append(mbar);
  let mq = null, gd = null, mclick = false, markQ = 0;
  const quiet = () => { mclick = true; setTimeout(() => { mclick = false; }, 80); };
  function markSel() {
    for (const el of inner.querySelectorAll(ITEMS)) el.classList.toggle("msel", msel.has(itemKey(el)));
    mbar.hidden = msel.size < 2; mcount.textContent = "Выделено: " + msel.size;
  }
  new MutationObserver(() => { if (!markQ && msel.size) markQ = requestAnimationFrame(() => { markQ = 0; markSel(); }); }).observe(inner, { childList: true, subtree: true });
  function afterSelect() {
    if (msel.size === 1) {   // одно — как обычный выбор нажатием
      const k = [...msel][0]; msel.clear(); markSel();
      const el = [...inner.querySelectorAll(ITEMS)].find((x) => itemKey(x) === k); if (el) el.click();
      return;
    }
    clearObjSel(null); sel = null;
    const subs = [...msel].filter((k) => k.startsWith("sub:")).map((k) => k.slice(4));
    subSel = subs; subWord = null; subRowSel = null; if (subs.length) subAll = false;
    if (subs.length && subs.length === msel.size) { panel = "subs"; requestAnimationFrame(fit); } else if (panel && panel !== "subs") panel = null;
    relines(); layout(); layoutTexts(); layoutOvs(); layoutSnds(); layoutFx(); layoutClouds(); layoutMasks(); layoutScene(); renderPanel(); syncBar(); markSel();
  }
  function removeMany() {
    if (msel.size < 1) return;
    begin(); pause();
    const ids = (kind) => new Set([...msel].filter((k) => k.startsWith(kind + ":")).map((k) => k.slice(kind.length + 1)));
    for (const [kind, list] of Object.entries(KINDS)) { const del = ids(kind); if (!del.size || kind === "sc") continue; const arr = list(); for (let i = arr.length - 1; i >= 0; i--) if (del.has(arr[i].id)) arr.splice(i, 1); }
    for (const id of ids("ov")) { const r = ovVids.get(id); if (r && r.v) { r.v.src = ""; r.v.remove(); } ovVids.delete(id); }
    for (const id of ids("sn")) { const r = sndEls.get(id); if (r && r.el) { r.el.pause(); r.el.src = ""; } sndEls.delete(id); }
    const subDel = ids("sub"), gone = lines.filter((l) => subDel.has(lineId(l))).sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : b.i0 - a.i0));
    for (const l of gone) P.words[l.key].splice(l.i0, l.i1 - l.i0 + 1);   // с конца — номера слов выше не сдвигаются
    const clipDel = ids("clip"); if (clipDel.size) { for (const id of clipDel) detachClip(P, id); P.clips = P.clips.filter((c) => !clipDel.has(c.id)); }
    const scDel = ids("sc"); if (scDel.size && P.scene) {   // графика — с детьми и их анимациями
      for (let n = 0; n !== scDel.size;) { n = scDel.size; for (const e of P.scene.elements) if (e.parent && scDel.has(e.parent)) scDel.add(e.id); }
      P.scene.elements = P.scene.elements.filter((e) => !scDel.has(e.id)); P.scene.anims = (P.scene.anims || []).filter((a) => !scDel.has(a.target));
    }
    const n = msel.size; msel.clear(); sel = null; clearObjSel(null); subSel = []; subWord = null; subRowSel = null;
    relines(); layout(); layoutTexts(); layoutOvs(); layoutSnds(); layoutFx(); layoutClouds(); layoutMasks(); layoutScene(); seek(Math.min(t, total())); draw(); renderPanel(); syncBar(); markSel(); save();
    toast(`Удалено: ${n}. Вернуть — стрелка «Отменить» вверху`);
  }
  inner.addEventListener("contextmenu", (e) => { if (e.target.closest(ITEMS)) e.preventDefault(); });   // Ctrl+щелчок на iPad — не меню
  inner.addEventListener("pointerdown", (e) => {
    const ctrlRight = e.button === 2 && e.ctrlKey;   // iPad/Mac: Ctrl + щелчок приходит как правая кнопка
    if (e.pointerType !== "mouse" || (e.button && !ctrlRight)) return;
    const it = e.target.closest(ITEMS);
    if (it) {
      const k = itemKey(it); if (!k) return;
      if (e.shiftKey || e.metaKey || e.ctrlKey) {   // добавить или убрать один объект (Ctrl, ⌘ или Shift + щелчок)
        if (!msel.size) { const cur = sel ? "clip:" + sel : txtSel ? "tx:" + txtSel : ovSel ? "ov:" + ovSel : sndSel ? "sn:" + sndSel : fxSel ? "fx:" + fxSel : cloudSel ? "cl:" + cloudSel : scSel && !P.scene?.elements.find((x) => x.id === scSel)?.parent ? "sc:" + scSel : null; if (cur) msel.add(cur); }
        msel.has(k) ? msel.delete(k) : msel.add(k);
        if (msel.size < 2) { const one = [...msel][0]; msel.clear(); markSel(); if (ctrlRight && one) { e.preventDefault(); const el2 = [...inner.querySelectorAll(ITEMS)].find((x) => itemKey(x) === one); if (el2) el2.click(); } return; }   // один — обычный выбор
        e.preventDefault(); e.stopPropagation(); quiet();
        return afterSelect();
      }
      if (msel.size > 1 && msel.has(k) && !e.target.dataset.side) {   // тянуть всё выделенное вместе
        const items = [...msel].map((x) => { const [kind, id] = x.split(/:(.*)/s); const list = KINDS[kind]; const o = list && list().find((y) => y.id === id); return o && { o, kind, s0: o.start, e0: o.end }; }).filter(Boolean);
        e.preventDefault(); e.stopPropagation(); pause();
        gd = { x: e.clientX, id: e.pointerId, items, moved: false }; inner.setPointerCapture(e.pointerId);
        return;
      }
      if (msel.size) { msel.clear(); markSel(); syncBar(); }
      return;
    }
    if (e.target.closest("button, input, .g, .grip, .trb, .tl-ruler")) return;
    mq = { x: e.clientX, y: e.clientY, id: e.pointerId, on: false, box: null, add: e.shiftKey || e.metaKey || e.ctrlKey };
  }, true);
  inner.addEventListener("pointermove", (e) => {
    if (gd && e.pointerId === gd.id) {
      const d = (e.clientX - gd.x) / pps;
      if (!gd.moved) { if (Math.abs(e.clientX - gd.x) < 4 || !gd.items.length) return; gd.moved = true; begin(); }
      const lo = -Math.min(...gd.items.map((i) => i.s0)), hi = total() - Math.max(...gd.items.map((i) => i.e0)), dd = clamp(d, lo, Math.max(lo, hi));
      for (const i of gd.items) { i.o.start = i.s0 + dd; i.o.end = i.e0 + dd; const el = inner.querySelector(`.${i.kind}[data-id="${CSS.escape(i.o.id)}"]`); if (el) el.style.left = i.o.start * pps + "px"; }
      draw(); return;
    }
    if (!mq || e.pointerId !== mq.id) return;
    if (!mq.on) {
      if (Math.hypot(e.clientX - mq.x, e.clientY - mq.y) < 6) return;
      mq.on = true; try { inner.setPointerCapture(e.pointerId); } catch {}
      mq.box = h("div.marquee"); inner.append(mq.box); mq.base = mq.add ? new Set(msel) : new Set();
    }
    const r = inner.getBoundingClientRect(), x0 = Math.min(mq.x, e.clientX), x1 = Math.max(mq.x, e.clientX), y0 = Math.min(mq.y, e.clientY), y1 = Math.max(mq.y, e.clientY);
    Object.assign(mq.box.style, { left: x0 - r.left + "px", top: y0 - r.top + "px", width: x1 - x0 + "px", height: y1 - y0 + "px" });
    msel.clear(); for (const k of mq.base) msel.add(k);
    for (const el of inner.querySelectorAll(ITEMS)) { const b = el.getBoundingClientRect(), k = itemKey(el); if (k && b.right > x0 && b.left < x1 && b.bottom > y0 && b.top < y1) msel.add(k); }
    markSel();
  });
  const mEnd = (e) => {
    if (gd && e.pointerId === gd.id) {
      const g = gd; gd = null;
      if (g.moved) { quiet(); layoutTexts(); layoutOvs(); layoutSnds(); layoutFx(); layoutClouds(); layoutMasks(); layoutScene(); syncOv(); syncSnd(); draw(); renderPanel(); save(); }
      else { msel.clear(); markSel(); syncBar(); }   // просто щелчок по выделенному — выбрать только его (обычный щелчок дальше)
      return;
    }
    if (!mq || e.pointerId !== mq.id) return;
    const was = mq; mq = null;
    if (!was.on) return;   // простой щелчок по пустому месту — как раньше
    was.box.remove(); quiet(); afterSelect();
  };
  inner.addEventListener("pointerup", mEnd); inner.addEventListener("pointercancel", mEnd);
  inner.addEventListener("click", (e) => { if (mclick) { e.stopPropagation(); e.preventDefault(); } }, true);
  const onKey = (e) => {
    if (e.target.closest("input, textarea") || document.querySelector(".backdrop")) return;
    if (e.key === "?" || (e.key === "/" && e.shiftKey)) { e.preventDefault(); showKeys(); }
    else if ((e.key === "/" && !e.shiftKey) || ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k")) { e.preventDefault(); openFind(); }
    else if (e.code === "Space") { e.preventDefault(); toggle(); }
    else if (e.key === "Backspace" || e.key === "Delete") remove();
    else if (e.key === "Escape" && msel.size) { msel.clear(); markSel(); syncBar(); }
    else if ((e.metaKey || e.ctrlKey) && (e.key === "=" || e.key === "+")) { e.preventDefault(); zoom(1.25); }
    else if ((e.metaKey || e.ctrlKey) && e.key === "-") { e.preventDefault(); zoom(1 / 1.25); }
    else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z") { e.preventDefault(); e.shiftKey ? restore(redo, undo) : restore(undo, redo); }
    else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "b") { e.preventDefault(); split(); }
    else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "c") { const k = objKind(); if (k || sel) { e.preventDefault(); clip0 = k ? copyOf(k === "title" ? "scene" : k) : copyClip(); if (clip0) toast("Скопировано — Ctrl+V вставит в месте линии"); } }
    else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "v") { if (clip0) { e.preventDefault(); pasteObj(); } }
    else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "d") { e.preventDefault(); if (!objKind() && sel) duplicate(); else copyObj(); }
    else if (e.metaKey || e.ctrlKey || e.altKey) return;
    else if (e.key === "ArrowLeft" || e.key === "ArrowRight") {   // кадр назад/вперёд; с Shift — на секунду
      e.preventDefault(); pause(); const st = e.shiftKey ? 1 : 1 / (P.fps || 30); seek(clamp(t + (e.key === "ArrowLeft" ? -st : st), 0, total()));
    } else if (e.key === "ArrowUp" || e.key === "ArrowDown") {   // к предыдущей/следующей склейке
      e.preventDefault(); pause(); const cuts = [0, ...P.clips.map((c, i) => startOf(i) + len(c))];
      const to = e.key === "ArrowUp" ? [...cuts].reverse().find((x) => x < t - 0.01) : cuts.find((x) => x > t + 0.01); if (to != null) seek(Math.min(to, total()));
    } else if (e.key === "Home") { pause(); seek(0); } else if (e.key === "End") { pause(); seek(total()); }
    else if (e.key.toLowerCase() === "k" || e.key.toLowerCase() === "л") pause();
    else if (e.key.toLowerCase() === "l" || e.key.toLowerCase() === "д") { if (!playing) { stopAt = null; play(); } }
    else if (e.key.toLowerCase() === "j" || e.key.toLowerCase() === "о") { pause(); seek(Math.max(0, t - 1)); }
    else if (e.key.toLowerCase() === "m" || e.key.toLowerCase() === "ь") toggleMarker();
    else if (e.key === "\\" && !e.repeat) { gradeCompare = true; draw(); const up = (ev) => { if (ev.key === "\\") { gradeCompare = false; draw(); document.removeEventListener("keyup", up); } }; document.addEventListener("keyup", up); }
    else if (e.key === "[" || e.key === "]") { const ms = (P.markers || []).map((m) => m.t), to = e.key === "[" ? [...ms].reverse().find((x) => x < t - 0.01) : ms.find((x) => x > t + 0.01); if (to != null) { pause(); seek(to); } }
  };
  // окно «Клавиши» (как «Сочетания клавиш» в CapCut Pro): всё, что понимает onKey и мышь
  const KEYS_HELP = [
    ["Воспроизведение", [["Пробел", "Пуск / пауза"], ["J / K / L", "Назад на 1 с / стоп / пуск"], ["← →", "Кадр назад / вперёд"], ["Shift + ← →", "На секунду"], ["↑ ↓", "К предыдущей / следующей склейке"], ["Home / End", "В начало / в конец"]]],
    ["Правка", [["/ или ⌘/Ctrl + K", "Поиск инструментов: где что лежит"], ["⌘/Ctrl + B", "Разрезать в месте линии"], ["Delete", "Удалить выбранное"], ["⌘/Ctrl + Z", "Отменить"], ["⌘/Ctrl + Shift + Z", "Вернуть"], ["⌘/Ctrl + C / V", "Копировать / вставить в место линии"], ["⌘/Ctrl + D", "Копия рядом"], ["Esc", "Снять выбор"]]],
    ["Метки и дорожка", [["M", "Метка ⚑ в месте линии"], ["[ ]", "К предыдущей / следующей метке"], ["⌘/Ctrl + = / −", "Крупнее / мельче дорожка"], ["⌘/Ctrl + колесо", "Масштаб дорожки"], ["Shift / ⌘ + щелчок", "Выбрать несколько"]]],
    ["Цвет и вид", [["\\ (держать)", "До / после цвета"], ["?", "Это окно"]]]];
  // ——— «Где что лежит»: поиск инструментов (как поиск команд в Resolve / поиск в CapCut). Каждая строка — что и где лежит;
  // касание — сразу туда (клип под линией выбирается сам, если инструмент — клипа). Без запроса — вся карта по разделам.
  function findTools() {
    const show = (id) => () => { if (panel !== id) openPanel(id); };
    const tab = (id, name) => () => { show(id)(); requestAnimationFrame(() => [...document.querySelectorAll(".panel button")].find((b) => b.textContent.trim().startsWith(name))?.click()); };
    const clip = (fn) => () => { if (!P.clips.some((c) => c.id === sel)) { const c = locate(t)?.clip; if (!c) return toast("Поставьте линию на клип"); selectClip(c.id); } fn(); };
    const C = "Клип → ";   // путь клипа: выбрать клип на дорожке (или «Клип» внизу) → кнопка в строке
    return [
      ["Добавить в ролик", [
        ["Добавить видео", "медиа импорт файл видео клип фото", "Медиа (внизу)", addMedia],
        ["Футажи из папок MEGA", "футаж стоковые папки mega", "Медиа → Футажи", addMedia],
        ["Текст, титр", "текст надпись титр заголовок", "Текст (внизу)", addText],
        ["Субтитры", "субтитры подписи речь караоке стиль шрифт", "Субтитры (внизу)", show("subs")],
        ["Музыка и звуки", "музыка звук аудио песня эффект sfx", "Звук (внизу)", show("sound")],
        ["Записать голос за кадром", "запись голос микрофон озвучка", "Звук → Записать голос", () => startVoice()],
        ["Улучшить голос, шумодав", "голос шум чистка шумодав громкость речь", "Звук → Голос", show("sound")],
        ["Ритм: метки по ударам музыки", "ритм бит удар такт", "Звук → выбрать музыку → Громкость → Ритм", show("sound")],
        ["Картинка или видео поверх", "наложение картинка фото видео поверх стикер логотип pip", "Графика → Картинка или видео поверх", pickOverlay],
        ["Графика: приёмы, фигуры, стрелки", "графика приём шаблон фигура стрелка рамка плашка", "Графика (внизу)", () => { scSel = null; show("scene")(); }],
        ["Эффекты", "эффект размытие глитч тряска свет зум", "Эффекты (внизу)", show("fx")],
        ["Облако под текстом", "облако подложка затемнение под текст", "Эффекты → Облако", addCloud],
        ["Маска на весь ролик", "маска виньетка круг форма", "Маска (внизу)", () => { maskSel = null; layoutMasks(); show("mask")(); }],
        ["Быстрый монтаж", "быстро авто паузы тишина автомонтаж", "Быстро (внизу)", show("quick")],
        ["Помощник (ИИ)", "помощник ии ai нейросеть gpt claude", "Помощник (внизу)", show("pilot")],
      ]],
      ["Цвет", [
        ["Цвет всего ролика", "цвет коррекция фильтр пресет экспозиция контраст", "Цвет (внизу)", () => { colorScope = 0; show("color")(); }],
        ["Цвет одного клипа", "цвет клипа свой цвет", C + "Цвет", clip(() => { colorScope = 1; show("color")(); })],
        ["Колёса (тени, середина, света)", "колёса тени света баланс", "Цвет → Колёса", () => { colorScope = 0; tab("color", "Колёса")(); }],
        ["Кривые", "кривые rgb яркость", "Цвет → Кривые", () => { colorScope = 0; tab("color", "Кривые")(); }],
        ["LUT (.cube)", "lut cube лут", "Цвет → LUT", () => { colorScope = 0; tab("color", "LUT")(); }],
        ["Сохранить кадр (снимок)", "снимок кадр фото скриншот png", "значок 🖼 под картинкой", () => snapshot()],
      ]],
      ["Клип (выберите клип на дорожке)", [
        ["Разрезать", "разрезать разделить нарезать ножницы", "круглая ⟨|⟩ у ▶ (⌘B)", () => split()],
        ["Удалить", "удалить стереть", "круглая 🗑 у ▶ (Delete)", () => remove()],
        ["Скорость, замедление, ускорение", "скорость замедление ускорение слоумо", C + "Скорость", clip(show("speed"))],
        ["Кривая скорости", "кривая скорости разгон монтаж скорости", C + "Скорость → Кривая", clip(tab("speed", "Кривая"))],
        ["Стоп-кадр", "стоп кадр заморозить freeze пауза", C + "Стоп-кадр", clip(() => freezeHere())],
        ["Наоборот (обратный ход)", "наоборот обратный ход реверс назад", C + "Наоборот", clip(() => toggleReverse())],
        ["В наложение (клип поверх)", "в наложение наложение поверх картинка в картинке pip копия клипа слой", C + "В наложение", clip(() => clipToOverlay())],
        ["Поменять клипы местами", "поменять местами переставить порядок переместить клип влево вправо", "Долго держать клип и тянуть (мышью — сразу); или правая кнопка → «Переставить левее/правее»", clip(() => shiftClip(-1))],
        ["Громкость клипа, затухание", "громкость звук клипа затухание тише без звука", C + "Громкость", clip(show("cvol"))],
        ["Отделить звук от видео", "звук отдельно отделить извлечь аудио", C + "Звук отдельно", clip(() => extractAudio())],
        ["Кадр: место, размер, поворот, отражение", "кадр размер масштаб поворот отражение зеркало зум обрезка фон", C + "Кадр", clip(show("frame"))],
        ["Ключевые кадры ◆", "ключ ключевые кадры анимация движение", "круглая ◆+ у ▶ или Клип → Кадр", clip(show("frame"))],
        ["Стабилизация", "стабилизация тряска дрожание", C + "Стабилизация", clip(show("stab"))],
        ["Слежение за точкой", "слежение точка трекинг следить", C + "Стабилизация → По точке", clip(show("stab"))],
        ["Вырезать человека (убрать фон)", "вырезать человека удалить фон убрать фон без хромакея cutout силуэт вырезка отдельно слой маска человека", C + "Вырезать человека", clip(() => cutPerson())],
        ["Смена фона на ударе", "смена фона другой фон заменить фон удар бит ритм сцена комната", C + "Человек и фон → Смена фона", clip(() => bgSwap())],
        ["Убрать предмет (ластик)", "убрать предмет удалить объект ластик стереть лишнее мусор провод inpaint дорисовать", C + "Убрать предмет", clip(() => startErase())],
        ["Эффект только на фон / только на человека", "эффект только фон только человек размыть фон ч/б фон человек цветной выделить человека маска человека", "Эффекты → эффект → «Где»", () => { openPanel("fx"); }],
        ["Совместить с соседним клипом (лук)", "лук onion наложить прозрачно совместить сцены соседний клип предыдущий кадр совпадение смена фона", C + "Кадр", clip(() => { show("frame")(); requestAnimationFrame(() => document.querySelector("[data-onion-side='-1']:not([disabled]), [data-onion-side='1']:not([disabled])")?.click()); })],
        ["Выровнять свет (скачки яркости, баланса белого)", "выровнять свет мерцание экспозиция яркость прыгает баланс белого желтеет темнеет автоэкспозиция", C + "Выровнять свет", clip(() => { show("light")(); const c = target(); if (c && !P.lights?.[c.media]) measureLight(c); })],
        ["Размыть фон за человеком", "размыть фон боке размытие фона портрет затемнить фон обесцветить фон", C + "Человек и фон", clip(show("person"))],
        ["Толчок на ударе", "толчок удар бит рывок наезд-рывок пульс ритм на удары", "Эффекты → Толчок (сам встаёт на удар «Ритма»), строка эффекта → На удары", show("fx")],
        ["Вспышка", "вспышка свет flash белая", "Эффекты → Вспышка", show("fx")],
        ["Текст или графика за человеком", "за человеком позади человека текст за головой надпись за спиной глубина behind человек", "Графика → выбрать → «За человеком»", show("scene")],
        ["Упасть вниз, толчок (анимация)", "упасть вниз падение толчок удар выпасть анимация вырезанного", "Графика → выбрать → Анимация", show("scene")],
        ["Переход между клипами", "переход наплыв затемнение склейка", "значок на стыке клипов или Клип → Переход", clip(() => clipTransition())],
        ["Маска клипа", "маска клипа форма", C + "Маска", clip(show("mask"))],
        ["Заменить видео в клипе", "заменить подменить", C + "Заменить", clip(() => replaceClip())],
        ["Копия клипа", "копия дублировать", C + "Копия (⌘D)", clip(() => duplicate())],
      ]],
      ["Ролик и программа", [
        ["Экспорт (собрать видео)", "экспорт сборка сохранить готовое 4k", "Экспорт (вверху)", () => doExport()],
        ["Формат кадра 9:16, 16:9…", "формат соотношение вертикальный горизонтальный", "кнопка формата вверху", () => pickFormat()],
        ["Дорожки: скрыть, без звука, закрепить", "дорожки скрыть глаз заблокировать закрепить", "круглая у ▶ (значок дорожек)", () => openTracks()],
        ["Метка на линейке", "метка маркер флаг", "круглая ⚑ у ▶ (M)", () => toggleMarker()],
        ["Прилипание (магнит)", "прилипание магнит привязка", "круглая магнит у ▶", () => { const b = ed.querySelector(".magnet-btn"); if (b) b.click(); }],
        ["Рамка: зоны соцсетей", "рамка зоны безопасные интерфейс tiktok reels", "«Рамка» под картинкой", () => guideBtn.click()],
        ["На весь экран", "полный экран просмотр", "значок ⤢ под картинкой", () => setFull(true)],
        ["Раскладка «картинка справа»", "раскладка студия картинка справа", "значок раскладки вверху", () => layoutBtn.click()],
        ["Восстановить клип без файла", "восстановить нет файла пропал связать", "кнопка на клипе без файла", () => openRestore()],
        ["Клавиши", "клавиши горячие сочетания", "⌨ вверху (?)", () => showKeys()],
        ["Настройки (MEGA, GitHub)", "настройки токен mega github вход", "Проекты → ⚙", () => hooks.settings ? hooks.settings(() => {}) : toast("Настройки — на главном экране, ⚙")],
      ]],
    ];
  }
  function openFind() {
    pause();
    const all = findTools(), norm = (x) => x.toLowerCase().replace(/ё/g, "е");
    const inp = h("input.field.find-q", { type: "search", placeholder: "Что ищете? Например: стоп-кадр, переход, LUT", autocomplete: "off" });
    const list = h("div.find-list");
    let s;
    const row = ([n, kw, where, fn]) => h("button.find-row", { "data-find": n, onclick: () => { s.close(); setTimeout(fn, 60); } }, h("b", {}, n), h("small", {}, where));
    const render = () => {
      const q = norm(inp.value.trim()), words = q.split(/\s+/).filter(Boolean);
      const hit = (r) => words.every((w) => norm(r[0] + " " + r[1] + " " + r[2]).includes(w));
      const groups = all.map(([g, rows]) => [g, q ? rows.filter(hit) : rows]).filter(([, r]) => r.length);
      list.replaceChildren(...(groups.length ? groups.flatMap(([g, r]) => [h("div.sl-top.strong", {}, g), ...r.map(row)]) : [h("p.hint", {}, "Ничего не найдено. Попробуйте другое слово.")]));
    };
    inp.addEventListener("input", render);
    inp.addEventListener("keydown", (e) => { if (e.key === "Enter") { const b = list.querySelector(".find-row"); if (b) b.click(); } e.stopPropagation(); });
    render();
    s = sheet("Где что лежит", h("div.find", {}, inp, list));
    setTimeout(() => inp.focus(), 50);
  }
  function ctxMenu(x, y, items) {
    document.querySelector(".ctx-menu")?.remove();
    const m = h("div.ctx-menu", { role: "menu" }, items.map((it) => it ? h("button" + (it[3] ? ".danger" : ""), { role: "menuitem", onclick: () => { m.remove(); it[2](); } }, h("span", {}, it[0]), it[1] ? h("kbd", {}, it[1]) : null) : h("hr")));
    document.body.append(m);
    const r = m.getBoundingClientRect(); m.style.left = Math.min(x, innerWidth - r.width - 6) + "px"; m.style.top = Math.min(y, innerHeight - r.height - 6) + "px";
    const off = (e) => { if (!m.contains(e.target) || e.key === "Escape") { m.remove(); removeEventListener("pointerdown", off, true); removeEventListener("keydown", off, true); } };
    setTimeout(() => { addEventListener("pointerdown", off, true); addEventListener("keydown", off, true); });
  }
  function moreSheet() {
    let s; const go = (fn) => () => { s.close(); fn(); };
    const row = (ic, n, fn, on) => h("button.find-row.more-row" + (on ? ".on" : ""), { onclick: go(fn) }, h("b", {}, icon(ic, 18), " ", n));
    s = sheet("Ещё", h("div.find-list", {},
      row("magnet", "Прилипание: " + (magnet ? "вкл" : "выкл"), () => ed.querySelector(".magnet-btn").click(), magnet),
      row("tracks", "Дорожки: скрыть, без звука, закрепить", () => openTracks()),
      row("flag", "Метка здесь (ещё раз — убрать)", () => toggleMarker()),
      row("zoomin", "Дорожка крупнее", () => zoom(1.5)), row("zoomout", "Дорожка мельче", () => zoom(1 / 1.5)),
      row("search", "Где что лежит — поиск инструментов", () => openFind())));
  }
  function showKeys() {
    sheet("Клавиши", h("div.keys-help", {}, KEYS_HELP.map(([g, rows]) => h("div", {}, h("div.sl-top.strong", {}, g),
      h("table", {}, rows.map(([k, d]) => h("tr", {}, h("td", {}, h("kbd", {}, k)), h("td", {}, d))))))));
  }
  // копировать/вставить объект (текст, наложение, звук, эффект, облако, маска) — в место линии
  let clip0 = null;
  const LISTS = { text: () => P.texts, overlay: () => P.overlays, sound: () => P.sounds, fx: () => P.effects, cloud: () => P.clouds, mask: () => P.masks };
  const SELS = { text: () => txtSel, overlay: () => ovSel, sound: () => sndSel, fx: () => fxSel, cloud: () => cloudSel, mask: () => maskSel };
  function copyOf(kind) { if (kind === "scene") return scSel ? { kind, pack: packEls(P, scSel) } : null; const o = LISTS[kind]().find((x) => x.id === SELS[kind]()); return o ? { kind, o: JSON.parse(JSON.stringify(o)) } : null; }
  // клип основной дорожки: копия встаёт на ближайший к линии стык (клипы не перекрываются — дорожка без дыр)
  function copyClip() { const c = P.clips.find((x) => x.id === sel); if (!c) return null; const b = JSON.parse(JSON.stringify(c)); delete b.tr; return { kind: "clip", o: b }; }
  function pasteObj() {
    if (clip0.kind === "scene") return sceneInsert(clip0.pack, "Вставлено");
    if (clip0.kind === "clip") {
      let i = 0, best = Infinity; for (let k = 0; k <= P.clips.length; k++) { const d = Math.abs(startOf(k) - t); if (d < best) { best = d; i = k; } }
      begin(); pause(); const b = JSON.parse(JSON.stringify(clip0.o)); b.id = uid();
      P.clips.splice(i, 0, b); sel = b.id; layout(); seek(startOf(i) + 0.05); save(); syncBar(); toast("Клип вставлен"); return;
    }
    const { kind, o } = clip0, ln = o.end - o.start, b = JSON.parse(JSON.stringify(o));
    begin(); b.id = uid(); b.start = clamp(t, 0, Math.max(0, total() - 0.1)); b.end = Math.min(total(), b.start + ln);
    LISTS[kind]().push(b); layout(); layoutFx(); layoutTexts(); layoutMasks(); layoutOvs(); layoutSnds(); layoutClouds(); draw(); save(); toast("Вставлено");
  };
  document.addEventListener("keydown", onKey);
  // ——— полноэкранный просмотр
  let full = false, fsT = 0;
  function fsUpd() { if (!full) return; fsTime.textContent = fmtTime(t) + " / " + fmtTime(total()); fsSeek.max = total() || 1; fsSeek.value = t; }
  function fsShow(stay) { ed.classList.remove("fs-idle"); clearTimeout(fsT); if (!stay && playing) fsT = setTimeout(() => ed.classList.add("fs-idle"), 2500); }
  function fsHide() { clearTimeout(fsT); fsT = setTimeout(() => ed.classList.add("fs-idle"), 2500); }
  const fsDoc = () => document.fullscreenElement || document.webkitFullscreenElement;
  function setFull(on) {
    if (on === full) return;
    full = on; ed.classList.toggle("full", on); ed.classList.remove("fs-idle");
    if (on) {
      sel = null; if (panel) { panel = null; renderPanel(); }
      const rq = ed.requestFullscreen || ed.webkitRequestFullscreen;   // системный полный экран, где браузер позволяет (iPad, компьютер)
      if (rq) try { const p = rq.call(ed); p && p.catch && p.catch(() => {}); } catch {}
      fsShow(!playing);
    } else if (fsDoc()) { const ex = document.exitFullscreen || document.webkitExitFullscreen; try { const p = ex.call(document); p && p.catch && p.catch(() => {}); } catch {} }
    syncBar(); layout(); requestAnimationFrame(fit);
  }
  const onFsChange = () => { if (full && !fsDoc()) setFull(false); };
  document.addEventListener("fullscreenchange", onFsChange); document.addEventListener("webkitfullscreenchange", onFsChange);
  view.addEventListener("click", () => { if (!full) return; if (ed.classList.contains("fs-idle")) fsShow(); else toggle(); });
  const onFsKey = (e) => { if (full && e.key === "Escape") setFull(false); };
  document.addEventListener("keydown", onFsKey);

  function exit() {
    setFull(false); document.removeEventListener("keydown", onFsKey);
    document.removeEventListener("fullscreenchange", onFsChange); document.removeEventListener("webkitfullscreenchange", onFsChange);
    pause(); clearTimeout(saveT); clearTimeout(pushT); clearInterval(remoteTimer);
    if (dirty && cloud.signedIn()) pushProject({ ...P, updated: Date.now() }).catch(() => {});
    alive = false; ro.disconnect(); offMedia(); document.removeEventListener("keydown", onKey); document.removeEventListener("keydown", kd); document.removeEventListener("keyup", ku);
    for (const r of vids.values()) { r.v.src = ""; r.v.remove(); }
    for (const r of ovVids.values()) if (r.v) { r.v.src = ""; r.v.remove(); }
    for (const r of vids2.values()) { r.v.src = ""; r.v.remove(); }
    for (const r of sndEls.values()) if (r.el) { r.el.pause(); r.el.src = ""; }
    P.updated = Date.now(); P.duration = total();
    db.put("projects", P).finally(onExit);
  }

  layout(); fit(); syncBar();
  if (P.clips.length) pps = clamp((scroll.clientWidth * 0.8) / Math.max(1, total()), 3, 240);
  await loadAll();
  // для автопроверок
  for (const c of P.clips) if (c.stab) motionOf(c.media, P.media[c.media]?.name).then(() => alive && draw()).catch(() => {});   // стабилизация после перезапуска
  for (const c of P.clips) if (c.track) trackOf(c.track.req).then(() => alive && draw()).catch(() => {});
  // все LUT проекта (у ролика и у клипов) — сразу в память и в видеокарту: кадр сразу с ними, «Сила» — без ожидания
  for (const p of lutPaths(P)) ensureCube(p).then((L) => { R?.warmLut?.(p, L); draw(); lutRe(); }).catch((e) => { cubeErr.set(p, e.message || String(e)); lutRe(); });
  resumeJobs((k) => P.media[k]?.name).catch(() => {});   // задачи, начатые до перезапуска, продолжают ждать
  // фоновая задача закончилась (даже если панель закрыта или открыта другая) — сообщить и обновить
  const onJob = (e) => {
    if (!alive) return window.removeEventListener("studio-job", onJob);
    const { kind, key } = e.detail;
    if (!P.clips.some((c) => c.media === key)) return;
    toast(kind === "track" ? "Слежение за точкой готово" : kind === "person" ? "Человек вырезан — наложение уходит за него" : "Движение камеры посчитано — стабилизацию можно включить", 4000);
    draw(); renderPanel(); syncBar();
  };
  window.addEventListener("studio-job", onJob);
  window.__ed = { get onion() { return onion && { ...onion, img: !!onion.img, sel, panel }; }, addFx: (k) => addFx(k), fxOnBeats: () => fxOnBeats(), get fxSel() { return fxSel; }, get blend() { return lastBlend; }, scNew: (k) => scNew(k), addClips: (r) => addClips(r), openRestore: () => openRestore(), get pps() { return pps; }, get scSel() { return scSel; }, get objView() { return objView; }, vmasks: () => (P.scene?.elements || []).filter((e) => e.kind === "vmask").map((e) => ({ id: e.id, ...vNow(e), style: e.style, life: e.life, keys: (P.scene.anims || []).filter((a) => a.target === e.id && a.keys).map((a) => [a.prop, a.keys.length]) })), titles: () => lifeBars(P, total()).filter((b) => b.el.kind === "title").map((b) => ({ id: b.id, start: b.start, end: b.end, text: b.el.style?.text })), P, seek, layout, layoutTexts: () => layoutTexts(), checkProject: () => checkProject(), srcAt, frameAt, ovl, mixAt, startOf, job: () => buildJob(P, out(), "test"), rateAt, pause, recOf: (k) => vids.get(k), quickEdit, trList, addText, get txtSel() { return txtSel; }, addSound, get sndSel() { return sndSel; }, get sndEls() { return sndEls; }, addOverlayImage, addOverlayVideo, get ovSel() { return ovSel; }, checkRemote, push, get cloudSel() { return cloudSel; }, get lines() { return lines; }, subApi, get t() { return t; }, get playing() { return playing; }, get vz() { return vz; }, total, get sel() { return sel; }, get panel() { return panel; } };
}
