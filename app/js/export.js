// Экспорт: проект кладём в MEGA (не в GitHub — репозиторий публичный), сборщику передаём только номер задания.
import { h, icon, sheet, toast, fmtTime, fmtSize, fill, hooks } from "./ui.js";
import { db, uid, settings } from "./store.js";
import { cloud, PATHS } from "./cloud.js";
import { github, waitRun } from "./github.js";
import { isUploaded, busyOf, motions, motionOf, tracks, trackOf, lutPaths, lutUploadsLeft, resumeLutUploads } from "./media.js";
import { stabCorr, stabForJob, trackMotion, stabOpt } from "./stab.mjs";
import { interpFor, autoInterp, mediaFps } from "./retime.mjs";
// откуда стабилизация: след выбранной точки или движение камеры (как в editor.js stabSrc)
const stabOf = (c) => (c.track ? trackMotion(tracks.get(c.track.req), motions.get(c.media)) : motions.get(c.media)) || null;
// обработка кадров для сборщика: выбранная или найденная «Авто»; если о движении данных нет — «auto», сборщик решит по кадрам
function retimeJob(c, P) {
  const k = c.interp || (c.smooth ? "flow" : "auto"), m = interpFor(c, P, motions);
  if (k === "auto" && m !== "nearest" && !motions.get(c.media)) return { interp: "auto" };
  return m !== "nearest" ? { interp: m } : {};
}
import { buildLines, normStyle, textLines, FONTS } from "./subs.mjs";
import { clipLen, curveMap, clipStarts, overlapAfter } from "./speed.mjs";
import { keysForJob, easeTail, frameAt, withCam } from "./keys.mjs";
import { packFont } from "./fonts.js";
import { bakeScene, sceneVideos, hideTracks } from "./scene.mjs";
import { speechSpans } from "./duck.mjs";
import { pbgOn } from "./person.mjs";
// «Выровнять свет»: замеры файла — только на отрезке клипа (±1 с), сила c.light (0…1)
const lightJob = (L, c) => { const a = Math.max(0, Math.floor((Math.min(c.in, c.out) - 1) * L.fps)), b = Math.min(L.g.length, Math.ceil((Math.max(c.in, c.out) + 1) * L.fps) + 1);
  return { fps: L.fps, t0: a / L.fps, g: L.g.slice(a, b), k: typeof c.light === "number" ? c.light : 1 }; };

const safe = (n) => (n || "Ролик").replace(/[\/\\:*?"<>|]/g, "-").trim() || "Ролик";
const r3 = (x) => Math.round(x * 1000) / 1000;
const r5 = (x) => Math.round(x * 1e5) / 1e5;
export function buildJob(P, out, req) {
  const { starts, total: dur } = clipStarts(P.clips);   // с учётом наплывов
  const TR = P.tracks || {}, hid = (k) => !!(TR[k] && TR[k].hide);   // дорожки, выключенные «глазом», в видео не идут
  P = hideTracks(P, hid);   // элементы сцены скрытых дорожек (текст, наложения, маски, облака) — тоже
  const ovs = hid("ov") ? [] : (P.overlays || []).filter((o) => o.start < dur);
  const scV = hid("sc") ? [] : sceneVideos(P, null, dur);   // видео в графике сцены: исходники — как у видео-наложений
  const used = [...new Set([...P.clips.map((c) => c.media), ...ovs.filter((o) => o.kind === "video").map((o) => o.media), ...scV.map((v) => v.media), ...(TR.sn && TR.sn.mute ? [] : (P.sounds || []).filter((x) => x.media).map((x) => x.media))])];
  const style = normStyle(P.subs?.style), lines = [...(P.subs?.on && !hid("sub") ? buildLines(P.clips, P.words || {}, style) : []), ...(hid("tx") ? [] : textLines(P.texts))];   // субтитры + титры
  const clouds = (hid("cl") ? [] : P.clouds || []).filter((c) => c.start < dur).map(({ id, ...c }) => ({ ...c, start: r3(c.start), end: r3(Math.min(c.end, dur)) }));
  const effects = (hid("fx") ? [] : P.effects || []).filter((f) => f.start < dur).map(({ id, ...f }) => ({ ...f, start: r3(f.start), end: r3(Math.min(f.end, dur)) }));
  // маски — свои объекты на дорожке (P.masks, с ключами); старые маски клипов — тем же видом
  // маска клипа (как в CapCut Pro) едет за кадром клипа: постоянный кадр — xf, меняется (ключи, движение ролика) — xfk по 1/15 с
  const xfOf = (m, tt) => { const i = P.clips.findIndex((c) => c.id === m.clip); if (i < 0) return null; const c = P.clips[i], fr = withCam(frameAt(c, Math.max(0, Math.min(clipLen(c), tt - starts[i]))), P.cam, tt); return [r5(fr.x || 0), r5(fr.y || 0), r5(fr.scale ?? 1), r5(fr.rot || 0)]; };
  const masks = (hid("mk") ? [] : P.masks || []).filter((m) => m.start < dur && m.shape && m.shape !== "none").map(({ id, clip, cs, fillImg, ...m }) => {
    const r = { ...m, start: r3(m.start), end: r3(Math.min(m.end, dur)) };
    if (fillImg && P.images?.[fillImg]?.path) r.fillPath = P.images[fillImg].path;   // картинка-фон за маской (сборщик берёт из MEGA)
    if (clip && P.clips.some((c) => c.id === clip)) {
      const mm = { clip }, ci = P.clips.findIndex((c) => c.id === clip), moving = (P.clips[ci].keys || []).length || (P.cam || []).length;
      if (!moving) { const x = xfOf(mm, r.start); r.xf = { x: x[0], y: x[1], s: x[2], rot: x[3] }; }
      else { r.xfk = []; for (let tt = r.start; tt < r.end + 1 / 15; tt += 1 / 15) r.xfk.push([r3(Math.min(tt, r.end)), ...xfOf(mm, Math.min(tt, r.end))]); }
    }
    return r;
  });
  P.clips.forEach((c, i) => { if (c.mask && c.mask.shape && c.mask.shape !== "none") masks.push({ ...c.mask, start: r3(starts[i]), end: r3(starts[i] + clipLen(c)) }); });
  // переходы-рисунки поверх видео; наплыв — смешение самих клипов: его собирает render.py (xfade у клипа)
  const trs = []; P.clips.forEach((c, i) => { if (c.tr && c.tr.kind !== "none" && c.tr.kind !== "dissolve" && i < P.clips.length - 1) trs.push({ at: r3(starts[i + 1]), kind: c.tr.kind, dur: c.tr.dur || 0.5 }); });
  // свои шрифты (общий, отдельных строк и слов): сборщик возьмёт те же файлы из MEGA
  const names = new Set([style.font, ...lines.flatMap((l) => [l.style?.font, ...l.words.flatMap((w) => [w.style?.font, w.rs?.font])]),
    ...(hid("sc") ? [] : (P.scene?.elements || []).filter((e) => e.kind === "text" || e.kind === "title").map((e) => e.style?.font))].filter((n) => n && !FONTS[n]));
  const pf = [...names].map(packFont).filter(Boolean).map((f) => ({ name: f.name, path: f.path + "/" + f.file }));
  return {
    id: req, name: safe(P.name), output: { w: out.w, h: out.h }, ...(P.fps ? { fps: P.fps } : {}),
    clips: Object.fromEntries(used.map((k) => [k, { file: "#" + k }])),
    timeline: P.clips.map((c, i) => ({ clip: c.media, in: r3(c.in), out: r3(c.out), ...(c.flipH ? { flipH: true } : {}), ...(c.flipV ? { flipV: true } : {}), ...(c.bg ? { bg: c.bg.kind === "color" ? { kind: "color", color: c.bg.color || "#000000" } : { kind: "blur", a: c.bg.a ?? 0.5 } } : {}), ...(overlapAfter(P.clips, i) > 0 ? { xfade: r3(overlapAfter(P.clips, i)) } : {}), ...(c.curve ? { map: curveMap(c) } : c.speed && c.speed !== 1 ? { speed: c.speed } : {}), ...(c.frame ? { frame: c.frame } : {}), ...(c.grade ? { grade: c.grade } : {}), ...(c.keys?.length ? { keys: keysForJob(c) } : {}), ...retimeJob(c, P), ...(c.shutter ? { shutter: c.shutter } : {}), ...(c.pitch ? { pitch: c.pitch } : {}), ...(c.reverse ? { reverse: true } : {}), ...(c.freeze != null ? { freeze: r3(c.freeze) } : {}), ...(c.stab && c.stab !== "off" && stabOf(c) ? { stab: stabForJob(stabCorr(stabOf(c), c.stab, stabOpt(c)), c.in, c.out) } : {}), ...(c.mute || (TR.vid && TR.vid.mute) ? { mute: true } : c.volume != null && c.volume !== 1 ? { volume: c.volume } : {}), ...(c.fadeIn > 0 ? { fadeIn: r3(c.fadeIn) } : {}), ...(c.fadeOut > 0 ? { fadeOut: r3(c.fadeOut) } : {}), ...(c.erase?.some((e) => e.file && e.on !== false) ? { erase: c.erase.filter((e) => e.file && e.on !== false).map(({ file, x, y, w, h }) => ({ file, x, y, w, h })) } : {}), ...(c.light && P.lights?.[c.media] ? { light: lightJob(P.lights[c.media], c) } : {}), ...(pbgOn(c.pbg) ? { pbg: { blur: c.pbg.blur || 0, dim: c.pbg.dim || 0, desat: c.pbg.desat || 0 } } : {}) })),
    ...(effects.length ? { effects } : {}),
    ...sceneJob(P, hid("sc")),
    ...((P.sounds || []).some((x) => x.duck) ? { speech: speechSpans(buildLines(P.clips, P.words || {}, {}).flatMap((l) => l.words)) } : {}),   // окна речи — приглушение музыки по словам
    grade: P.grade || {}, audio: { volume: P.volume ?? 1, ...(P.voice || {}) },
    ...((P.cam || []).length ? { cam: P.cam.map((k) => [r3(k.t), +(k.scale ?? 1).toFixed(4), +(k.x ?? 0).toFixed(4), +(k.y ?? 0).toFixed(4), +(k.rot ?? 0).toFixed(4), k.curve || "smooth", ...easeTail(k)]) } : {}),   // движение всего ролика
    ...((P.sounds || []).length && !(TR.sn && TR.sn.mute) ? { sounds: P.sounds.filter((x) => x.start < dur && (x.media || P.audios?.[x.audio]?.path)).map(({ id, audio, layer, ...x }) => ({ ...x, ...(x.media ? {} : { path: P.audios[audio].path }), start: r3(x.start), end: r3(Math.min(x.end, dur)), from: r3(x.from || 0) })) } : {}),
    ...(ovs.length ? { overlays: ovs.map(({ id, media, image, ...o }) => ({ ...o, start: r3(o.start), end: r3(Math.min(o.end, dur)),
      ...(o.kind === "video" ? { clip: media, from: r3(o.from || 0) } : o.kind === "shape" ? {} : { path: P.images?.[image]?.path || "" }) })).filter((o) => o.kind === "video" || o.kind === "shape" || o.path) } : {}),
    ...(lines.length || clouds.length || masks.length || trs.length || pf.length ? { subs: { style, ...(clouds.length ? { clouds } : {}), ...(masks.length ? { masks } : {}), ...(trs.length ? { transitions: trs } : {}), ...(pf.length ? { fonts: pf } : {}), lines: lines.map((l) => ({ start: r3(l.start), end: r3(l.end), ...(l.layer ? { layer: l.layer } : {}), ...(l.style ? { style: l.style } : {}), ...(l.keys ? { keys: l.keys } : {}), words: l.words.map((w) => ({ text: w.text, start: r3(w.start), end: r3(w.end), ...(w.em ? { em: true } : {}), ...(w.br ? { br: true } : {}), ...(w.rb ? { rb: true } : {}), ...(w.rs ? { rs: w.rs } : {}), ...(w.style ? { style: w.style } : {}) })) })) } } : {}),
  };
}
const STEPS = [["send", "Отправляю проект"], ["queued", "Жду свободный сборщик"], ["setup", "Сборщик готовится"], ["work", "Собираю видео в 4K"], ["done", "Готово"]];

const DELIVER = [["mega", "В MEGA"], ["device", "На это устройство"], ["both", "Туда и туда"]];
const MAX_DEVICE = 1.5e9;   // больше — браузер iPad может не удержать файл целиком; такой файл берётся из приложения MEGA

export function openExport(P, out, opt = {}) {   // opt.restore — окно «Восстановить» редактора
  let alive = true, blob = null, loading = false, loadErr = "";
  const box = h("div.export");
  const s = sheet("Экспорт", box, { onclose: () => { alive = false; opt.onclose?.(); } });
  const dur = clipStarts(P.clips).total;
  const saveP = () => db.put("projects", P).catch(() => {});
  let deliver = settings.get("deliver") || "mega";
  const where = (d) => d === "mega" ? "Готовый файл появится в MEGA, в папке «10 бит»." : d === "device" ? "Готовый файл приложение само скачает — останется сохранить его в «Файлы». В MEGA он не останется." : "Готовый файл будет в MEGA, в папке «10 бит», и приложение само скачает его на устройство.";
  const remote = () => P.export.deliver === "device" ? { dir: PATHS.studio + "/out", name: P.export.req + ".mov" } : { dir: PATHS.out, name: P.export.file };

  function intro(err) {
    fill(box,
      h("div.spec", {}, h("b", {}, `${out.w}×${out.h} · 4K`), h("span", {}, "H.265 · 10 бит · 4:2:2 · наивысшее качество"), h("span.muted", {}, `Длительность ${fmtTime(dur)}`)),
      err && h("p.error", {}, err.message || err),
      err?.act === "restore" && opt.restore && h("button.btn.primary.wide", { "data-exp-restore": "1", onclick: () => { alive = false; s.close(); opt.restore(); } }, "Восстановить"),
      err?.act === "settings" && hooks.settings && h("button.btn.primary.wide", { "data-exp-settings": "1", onclick: () => { alive = false; s.close(); hooks.settings(() => {}); } }, icon("gear", 18), "Открыть «Настройки»"),
      h("div.sl-top.strong", {}, "Куда положить готовое видео"),
      h("div.seg", {}, DELIVER.map(([k, n]) => h("button" + (deliver === k ? ".on" : ""), { onclick: () => { deliver = k; settings.set("deliver", k); intro(err); } }, n))),
      h("p.muted", {}, "Видео соберётся из оригиналов в облаке. " + where(deliver) + " Приложение можно закрыть."),
      h("button.btn.primary.wide.big", { onclick: start }, "Собрать видео"));
  }
  function progress(phase, extra) {
    const at = STEPS.findIndex((x) => x[0] === phase), d = P.export?.deliver || "mega";
    const toDevice = phase === "done" && d !== "mega";
    fill(box,
      h("div.steps", {}, STEPS.map(([id, label], i) => h("div.step" + (i < at || phase === "done" ? ".past" : i === at ? ".now" : ""), {},
        h("i", {}, i < at || phase === "done" ? icon("check", 14) : null), h("span", {}, label + (id === "work" && i === at && extra ? " — " + extra : ""))))),
      phase === "done"
        ? [h("p.muted", {}, d === "device" ? (P.export.saved ? "Видео сохранено на устройство." : "Видео готово. Сохраните его в «Файлы» — копия в облаке потом удалится сама.") : `Файл «${P.export.file}» лежит в MEGA, в папке «10 бит».`),
          loadErr && h("p.error", {}, loadErr),
          h("button.btn.primary.wide.big.save", { onclick: saveToFiles, disabled: loading }, icon("down", 18), loading ? "Скачиваю…" : blob ? "Сохранить в «Файлы»" : "Скачать на устройство"),
          h("button.btn.wide", { onclick: () => { P.export = null; blob = null; saveP(); intro(); } }, "Собрать заново")]
        : [h("p.muted", {}, "Можно закрыть это окно и приложение: сборка идёт в облаке, частями на нескольких машинах сразу."),
          h("button.btn.wide", { onclick: () => { P.export = null; saveP(); alive = false; s.close(); } }, "Не следить здесь (сборка идёт дальше)")]);
    if (toDevice && !blob && !loading && !loadErr && !P.export.saved) fetchResult();   // скачать само, как только готово
  }
  async function start() {
    try {
      const need = (msg, act) => Object.assign(new Error(msg), { act });
      if (!cloud.signedIn()) throw need("Войдите в MEGA в «Настройках».", "settings");
      if (!github.has()) throw need("Добавьте токен GitHub в «Настройках».", "settings");
      progress("send");
      for (const x of P.sounds || []) if (busyOf(x.audio)?.text?.startsWith("Загружаю")) throw new Error("Музыка ещё загружается в MEGA. Дождитесь окончания загрузки и попробуйте снова.");
      for (const o of P.overlays || []) if (o.kind === "image" && busyOf(o.image)?.text?.startsWith("Загружаю")) throw new Error("Картинка-наложение ещё загружается в MEGA. Дождитесь окончания загрузки и попробуйте снова.");
      for (const k of new Set([...P.clips.map((c) => c.media), ...(P.overlays || []).filter((o) => o.kind === "video").map((o) => o.media)])) {
        if (busyOf(k)?.text?.startsWith("Загружаю")) throw new Error("Оригинал ещё загружается в MEGA. Дождитесь окончания загрузки и попробуйте снова.");
        if (!(await isUploaded(k))) {   // не в MEGA: либо ждёт загрузки (оригинал на устройстве), либо файла нет нигде — ждать бесполезно
          if (await db.get("blobs", k + ".orig").catch(() => null)) throw new Error("Оригинал ещё не загружен в MEGA — загрузка продолжится сама. Дождитесь её и попробуйте снова.");
          throw need(`Клип «${P.media[k]?.name || "без имени"}» без файла: оригинала нет ни в MEGA, ни на устройстве. Нажмите «Восстановить» и выберите тот же файл.`, "restore");
        }
      }
      { const left = new Set(lutUploadsLeft()); if (lutPaths(P).some((p) => left.has(p))) {   // LUT с устройства ещё не в MEGA — догрузить (он маленький)
        await Promise.race([resumeLutUploads(), new Promise((r) => setTimeout(r, 60e3))]);
        const l2 = new Set(lutUploadsLeft()); if (lutPaths(P).some((p) => l2.has(p))) throw new Error("LUT с устройства ещё не загрузился в MEGA (нужен сборщику). Проверьте сеть и попробуйте снова."); } }
      for (const c of P.clips) if (c.stab && c.stab !== "off") await (c.track ? trackOf(c.track.req) : motionOf(c.media, P.media[c.media]?.name)).catch(() => null);   // стабилизация
      const req = "e" + uid(), job = { ...buildJob(P, out, req), deliver };
      await cloud.putText(PATHS.jobs, req + ".json", JSON.stringify(job));
      await github.dispatch("export", { req });
      P.export = { req, at: Date.now(), file: job.name + "-10bit.mov", deliver };
      await saveP();
      follow();
    } catch (e) { intro(e); }
  }
  async function follow() {
    const req = P.export.req;
    let phase = "queued", pct = "";
    progress(phase);
    // ход — по GitHub: экспорт собирается частями на нескольких машинах сразу; сколько частей готово, потом склейка
    const onState = (s) => {
      if (!s.parts || !alive) return;
      const { done, total, glue } = s.parts;
      pct = glue ? "склеиваю части и загружаю" : `готово частей ${done} из ${total}`;
      if (phase === "work") progress(phase, pct);
    };
    const poll = setInterval(async () => { if (!alive) return clearInterval(poll); if (phase === "work") try { onState(await github.state(req)); } catch {} }, 15000);
    try {
      const st = await waitRun(req, (ph) => { phase = ph; if (alive && ph !== "done" && ph !== "failed") progress(ph, pct); }, 8000, () => alive && P.export?.req === req);
      clearInterval(poll);
      if (st.phase === "stopped") return;
      if (st.phase === "done") { P.export.done = true; await saveP(); if (alive) progress("done"); toast("Видео готово"); }
      else { P.export = null; await saveP(); if (alive) intro("Сборка не удалась. Попробуйте ещё раз; если повторится — напишите, что было в проекте."); }
    } catch (e) { clearInterval(poll); if (alive) intro(e.message); }
  }
  // скачать готовый файл из облака на устройство (в память), с ходом в процентах на кнопке
  async function fetchResult() {
    loading = true; loadErr = ""; progress("done");
    try {
      await cloud.refresh();
      const r = remote(), info = (await cloud.list(r.dir) || []).find((f) => f.name === r.name);
      if (!info) throw new Error(P.export.deliver === "device" && P.export.saved ? "Копия в облаке уже удалена." : "Файл ещё не появился в облаке. Попробуйте через минуту.");
      if (info.size > MAX_DEVICE) throw new Error(`Файл большой (${fmtSize(info.size)}) — браузер iPad его не удержит. Откройте приложение MEGA: ${P.export.deliver === "device" ? "папка «10 бит» → «.studio» → «out», файл " + r.name : "папка «10 бит»"} — и сохраните оттуда.`);
      blob = await cloud.download(r.dir, r.name, (p) => { const b = box.querySelector(".save"); if (b) b.textContent = `Скачиваю ${Math.round(p * 100)} %`; });
    } catch (e) { loadErr = e.message; }
    loading = false; if (alive) progress("done");
  }
  async function saveToFiles() {
    if (!blob) return fetchResult();
    const name = P.export.file, f = new File([blob], name, { type: "video/quicktime" });
    try {
      if (navigator.canShare && navigator.canShare({ files: [f] })) await navigator.share({ files: [f] });
      else { const a = h("a", { href: URL.createObjectURL(f), download: name }); document.body.append(a); a.click(); a.remove(); }
      if (P.export.deliver === "device" && !P.export.saved) {   // сохранили — временная копия в облаке больше не нужна
        P.export.saved = true; await saveP();
        cloud.remove(remote().dir, remote().name).catch(() => {});
      }
      progress("done");
    } catch (e) { if (e.name !== "AbortError") toast(e.message, 6000); }
  }

  if (P.export?.done) progress("done");
  else if (P.export && Date.now() - P.export.at < 8 * 3600e3) follow();
  else intro();
}

// ход сборки, когда окно «Экспорт» закрыто: значок на кнопке «Экспорт» в редакторе (как Render Queue в Resolve).
// onPhase(фаза | "done" | "failed"); alive() — следить ли дальше. Готово — P.export.done (save — сохранить проект).
export async function watchExport(P, onPhase, alive, save) {
  const req = P.export?.req; if (!req || P.export.done || Date.now() - P.export.at > 8 * 3600e3) return;
  try {
    const st = await waitRun(req, (ph) => onPhase(ph), 20000, () => alive() && P.export?.req === req && !P.export.done);
    if (P.export?.req !== req) return;
    if (st.phase === "done") { P.export.done = true; save(); onPhase("done"); toast("Видео готово — откройте «Экспорт»", 5000); }
    else if (st.phase === "failed") onPhase("failed");
  } catch {}
}
// графика сцены: опоры уже в секундах (bakeScene); картинки — путь в MEGA по ключу (run.sh скачивает их в scene.files)
function sceneJob(P, hidden) {
  const sc = hidden ? null : bakeScene(P);
  if (!sc || !sc.elements.length) return {};
  const keys = new Set(sc.elements.filter((e) => (e.kind === "image" || e.kind === "vmask") && e.style?.src).map((e) => e.style.src));
  const paths = Object.fromEntries([...keys].filter((k) => P.images?.[k]?.path).map((k) => [k, P.images[k].path]));
  const videos = sceneVideos(P).map(({ id, kind, ...v }) => ({ ...v, start: +v.start.toFixed(3), end: +Math.min(v.end, 1e6).toFixed(3) }));
  return { scene: { ...sc, ...(Object.keys(paths).length ? { paths } : {}), ...(videos.length ? { videos } : {}) } };
}
