// Медиатека: что лежит в MEGA и на устройстве, копии для превью (прокси), подготовка сборщиком, загрузка с устройства.
import { db, settings, nameKey, uid } from "./store.js";
import { cloud, PATHS } from "./cloud.js";
import { github, waitRun } from "./github.js";

const VIDEO = /\.(mov|mp4|m4v|mxf)$/i;
const stem = (n) => n.replace(/\.[^.]+$/, "");
const files = new Map();   // key → File, выбранный с устройства в этом сеансе (превью сразу, без ожидания)
const urls = new Map();    // key → адрес для <video>
const busy = new Map();    // key → { text, p } — что сейчас происходит с файлом
const subs = new Set();
export const onMedia = (fn) => { subs.add(fn); return () => subs.delete(fn); };
const emit = () => subs.forEach((f) => f());
const setBusy = (key, text, p) => { text == null ? busy.delete(key) : busy.set(key, { text, p }); emit(); };
export const busyOf = (key) => busy.get(key);

// Окно «Медиа» — только видео, уже взятые на это устройство (копия есть или как раз загружается/готовится);
// всё содержимое MEGA «Исходники» — отдельное окно выбора (library).
export async function localLibrary() {
  const [known, have] = await Promise.all([db.all("media"), db.keys("blobs")]);
  const hv = new Set(have);
  const kn = new Set(known.map((m) => m.key));
  return [...known.filter((m) => hv.has(m.key) || hv.has(m.key + ".orig") || files.has(m.key) || busy.has(m.key) || taking.has(m.key)), ...[...taking.values()].filter((m) => !kn.has(m.key)).map((m) => ({ ...m, added: Date.now() }))]
    .map((m) => ({ ...m, local: hv.has(m.key) || hv.has(m.key + ".orig") || files.has(m.key), inCloud: !!m.uploaded || !!m.inCloud || !m.device }))
    .sort((a, b) => (b.added || b.ts || 0) - (a.added || a.ts || 0));
}
// Всё в MEGA «Исходники» (и что из этого уже на устройстве).
export async function library(refresh) {
  if (refresh) await cloud.refresh();
  const [src, studio, known, have] = await Promise.all([cloud.list(PATHS.in), cloud.list(PATHS.studio), db.all("media"), db.keys("blobs")]);
  const proxies = new Set((studio || []).map((f) => f.name));
  const byKey = new Map(known.map((m) => [m.key, m]));
  const out = [];
  for (const f of (src || []).filter((f) => !f.dir && VIDEO.test(f.name))) {
    const key = await nameKey(f.name);
    const m = { ...(byKey.get(key) || {}), key, name: f.name, size: f.size, ts: f.ts, inCloud: true };
    m.local = have.includes(key) || have.includes(key + ".orig") || files.has(key);
    m.proxy = proxies.has(stem(f.name) + ".proxy.mp4");
    byKey.delete(key); out.push(m);
  }
  // только то, что правда лежит в MEGA (старые записи устройства сюда не попадают — они в «Моих видео»)
  return out.sort((a, b) => (b.ts || 0) - (a.ts || 0));
}

// Очистка списка «Медиа». С устройства: копия, слова, движение камеры, запись — освобождает место (в MEGA всё остаётся).
export async function forgetLocal(key) {
  files.delete(key); urls.delete(key); motions.delete(key);
  for (const k of [key, key + ".words", key + ".motion", key + ".orig", key + ".up", key + ".th"]) await db.del("blobs", k).catch(() => {});
  await db.del("media", key).catch(() => {});
  emit();
}
// И из MEGA: оригинал из «Исходников» и служебные файлы (копия, слова, движение) — в Корзину MEGA, их можно вернуть.
export async function removeMedia(m, fromCloud, later) {
  await forgetLocal(m.key);
  if (!fromCloud) return;
  await cloud.trash(PATHS.in, m.name);
  for (const ext of [".proxy.mp4", ".transcript.json", ".motion.json"]) await cloud.trash(PATHS.studio, stem(m.name) + ext).catch(() => {});
  if (!later) await cloud.refresh().catch(() => {});
}
// в каких проектах на устройстве есть этот файл
export async function projectsUsing(keys) {
  const ps = await db.all("projects").catch(() => []);
  return ps.filter((p) => (p.clips || []).some((c) => keys.includes(c.media)) || (p.overlays || []).some((o) => keys.includes(o.media))).map((p) => p.name || "Проект");
}

// Адрес для превью: файл этого сеанса, копия сборщика или сохранённый оригинал с устройства (пока нет копии).
// null — на устройстве ничего нет. mediaBlob — сам файл (для быстрого воспроизведения через WebCodecs)
const localBlob = async (key) => files.get(key) || await db.get("blobs", key)
  || ((await db.get("media", key))?.dur ? await db.get("blobs", key + ".orig") : null);   // оригинал — только если устройство его показывает
export async function mediaBlob(key) { return localBlob(key); }
export async function mediaUrl(key) {
  if (urls.has(key)) return urls.get(key);
  const b = await localBlob(key);
  if (!b) return null;
  const u = URL.createObjectURL(b);
  urls.set(key, u);
  return u;
}

export function probe(url) {
  return new Promise((res, rej) => {
    const v = document.createElement("video");
    v.preload = "metadata"; v.muted = true; v.playsInline = true;
    const t = setTimeout(() => rej(new Error("timeout")), 15000);
    v.onloadedmetadata = () => { clearTimeout(t); v.videoWidth ? res({ dur: v.duration, w: v.videoWidth, h: v.videoHeight }) : rej(new Error("novideo")); v.src = ""; };
    v.onerror = () => { clearTimeout(t); rej(new Error("format")); };
    v.src = url;
  });
}

async function saveMeta(m) {
  const old = await db.get("media", m.key);
  const rec = { ...(old || { added: Date.now() }), ...m };
  for (const k of ["local", "proxy", "inCloud"]) delete rec[k];
  await db.put("media", rec);
  return rec;
}

// Скачать копию для превью (и слова речи) из MEGA на устройство.
// частота копии: .proxy.json сборщика {v:2, fps, srcFps}; нет его — старая копия 30 к/с (частота оригинала — из движения камеры)
async function proxyInfo(m) {
  try { const j = JSON.parse(await cloud.getText(PATHS.studio, stem(m.name) + ".proxy.json")); if (j && j.fps) return { pfps: +j.fps, sfps: +j.srcFps || null, pv: 2 }; } catch {}
  let sf = null; try { sf = JSON.parse(await db.get("blobs", m.key + ".motion")).src_fps || null; } catch {}
  return { pfps: 30, sfps: sf, pv: 1 };
}
async function fetchProxy(m, label = "Лёгкая копия: скачиваю", only) {
  setBusy(m.key, label, 0);
  const blob = await cloud.download(PATHS.studio, stem(m.name) + ".proxy.mp4", (p) => setBusy(m.key, label, p));
  await db.put("blobs", new Blob([blob], { type: "video/mp4" }), m.key);
  // дальше превью играет лёгкую копию, а не оригинал с устройства (4K с iPhone на ускорении iPad не успевает показывать)
  files.delete(m.key); const u = urls.get(m.key); urls.delete(m.key); if (u) setTimeout(() => URL.revokeObjectURL(u), 30000);
  // оригинал с устройства больше не нужен на iPad: он в MEGA, а превью — копия сборщика (место)
  if ((await db.get("media", m.key))?.uploaded) for (const k of [".orig", ".up"]) await db.del("blobs", m.key + k).catch(() => {});
  if (!only) {
    try { await db.put("blobs", await cloud.getText(PATHS.studio, stem(m.name) + ".transcript.json"), m.key + ".words"); } catch {}
    try { await db.put("blobs", await cloud.getText(PATHS.studio, stem(m.name) + ".motion.json"), m.key + ".motion"); } catch {}   // для стабилизации
  }
  const info = await probe(await mediaUrl(m.key));
  return saveMeta({ key: m.key, name: m.name, size: m.size, ts: m.ts, ...info, ...(await proxyInfo(m)) });
}

// ——— старые копии 30 к/с (до 12-25) у видео 50/60 к/с: пересоздать только копию (сборщик «proxy», без речи и движения),
// до готовности играет старая; переживает перезапуск (settings.upg)
export const copyFps = async (key) => { const r = await db.get("media", key).catch(() => null); return r && (await db.get("blobs", key).catch(() => null)) ? { fps: r.pfps || 30, src: r.sfps || null, old: (r.pv || 1) < 2 } : null; };
const upgrading = new Map();
export async function needsUpgrade(key) {
  const r = await db.get("media", key).catch(() => null);
  if (!r || (r.pv || 1) >= 2 || !(await db.get("blobs", key).catch(() => null))) return false;
  return r.sfps == null || r.sfps > 31;   // частота оригинала неизвестна — обновим (сборщик сам узнает)
}
export function upgradeCopy(key, name) {
  if (upgrading.has(key)) return upgrading.get(key);
  const lab = "Обновляю копию до 60 к/с";
  const run = (async () => {
    const old = await db.get("media", key).catch(() => null);   // размер и дата оригинала — не терять («NaN МБ»)
    const m = { key, name, size: old?.size, ts: old?.ts };
    // копию могли уже обновить (другое устройство) — тогда только скачать
    let j = null; try { j = JSON.parse(await cloud.getText(PATHS.studio, stem(name) + ".proxy.json")); } catch {}
    if (!j) {
      let job = (settings.get("upg") || {})[key];
      if (!job || Date.now() - job.at > 6 * 3600e3) {
        job = { req: "u" + uid(), at: Date.now() };
        setBusy(key, lab + ": отправляю");
        await github.dispatch("proxy", { file: "#" + key, req: job.req });
        settings.set("upg", { ...(settings.get("upg") || {}), [key]: job });
      }
      const s = await waitRun(job.req, (ph) => setBusy(key, lab + ({ queued: ": в очереди", setup: ": запускаю", work: ": готовлю" }[ph] || "")));
      const u = settings.get("upg") || {}; delete u[key]; settings.set("upg", u);
      if (s.phase !== "done") throw new Error("Сборщик не смог обновить копию");
      await cloud.update();
    }
    await fetchProxy(m, lab, true);
  })().finally(() => { upgrading.delete(key); setBusy(key, null); });
  upgrading.set(key, run);
  return run;
}
// при открытии проекта: обновить старые копии его видео (сборщик подключён)
export async function upgradeOld(keys, nameOf) {
  if (!cloud.signedIn() || !github.has()) return;
  for (const k of keys) if (!busy.has(k) && await needsUpgrade(k)) upgradeCopy(k, nameOf(k)).catch(() => {});
}

const PHASE = { queued: "Лёгкая копия: в очереди", setup: "Лёгкая копия: запускаю сборщик", work: "Лёгкая копия: готовлю" };
// Попросить сборщик сделать копию для превью и субтитры (около 3–4 минут), затем скачать её.
async function prepare(m) {
  let job = (settings.get("prep") || {})[m.key];
  if (!job || Date.now() - job.at > 6 * 3600e3) {
    job = { req: "p" + uid(), at: Date.now() };
    setBusy(m.key, "Лёгкая копия: отправляю");
    await github.dispatch("prepare", { file: "#" + m.key, req: job.req });
    settings.set("prep", { ...(settings.get("prep") || {}), [m.key]: job });
  }
  const forget = () => { const p = settings.get("prep") || {}; delete p[m.key]; settings.set("prep", p); };
  const s = await waitRun(job.req, (ph) => PHASE[ph] && setBusy(m.key, PHASE[ph]));
  forget();
  if (s.phase !== "done") throw new Error("Сборщик не смог подготовить файл. Подходит видео с камеры или телефона (MOV, MP4).");
  await cloud.update();
}

// Сделать файл готовым к монтажу: возвращает запись с длительностью и размером кадра.
const taking = new Map();   // что сейчас берётся из MEGA (скачивается / готовится) — уже видно в «Моих видео»
export async function ensure(m) {
  if (busy.has(m.key)) return null;
  taking.set(m.key, m); emit();
  try {
    if (await mediaUrl(m.key)) {
      const rec = await db.get("media", m.key);
      if (rec && rec.dur) return rec;
      return await saveMeta({ key: m.key, name: m.name, size: m.size, ts: m.ts, ...(await probe(await mediaUrl(m.key))) });
    }
    if (!m.proxy) await prepare(m);
    return await fetchProxy(m);
  } finally { taking.delete(m.key); setBusy(m.key, null); }
}

// Продолжить загрузки оригиналов и подготовки, начатые до перезапуска приложения.
export async function resumePending() {
  resumeUploads().catch(() => {}); resumeLutUploads();
  const p = settings.get("prep") || {};
  if (!Object.keys(p).length || !cloud.signedIn() || !github.has()) return;
  const lib = await library().catch(() => []);
  // подготовка, начатая до перезапуска: продолжить, даже если на устройстве есть оригинал (превью из него тяжёлое)
  for (const m of lib) if (p[m.key] && !(await db.get("blobs", m.key).catch(() => null))) lightCopy(m).catch(() => {});
}

// ——— Оригинал с устройства → MEGA «Исходники». Оригинал сразу кладётся в память устройства (IndexedDB), а ход загрузки
// (адрес, ключ, принятые куски) — после каждого куска: закрыли приложение — при открытии превью сразу, загрузка с места.
const uploading = new Map();   // key → загрузка, идущая сейчас
function keepOriginal(key, file) {
  navigator.storage?.persist?.().catch(() => {});   // чтобы Safari не стёр сохранённое при нехватке места
  return db.put("blobs", file, key + ".orig").catch(() => {});   // нет места — загрузка просто не продолжится после перезапуска
}
// Safari не грузит в фоне (iOS усыпляет веб-приложение) — пока идёт загрузка, экран не гаснет
let wl = null;
async function wake() {
  try {
    if (uploading.size && !wl && document.visibilityState === "visible" && navigator.wakeLock) {
      wl = await navigator.wakeLock.request("screen"); wl.addEventListener("release", () => { wl = null; });
    } else if (!uploading.size && wl) { const w = wl; wl = null; await w.release(); }
  } catch {}
}
// ход всех загрузок с устройства: { n, p } (для значка), null — ничего не грузится
export function uploadsState() {
  if (!uploading.size) return null;
  const ps = [...uploading.keys()].map((k) => busy.get(k)?.p || 0);
  return { n: ps.length, p: ps.reduce((a, b) => a + b, 0) / ps.length };
}
// тот же файл уже есть в MEGA «Исходники» — загружен приложением MEGA (оно грузит и в фоне) или с другого устройства.
// Совпадение имени и размера; если имя другое (приложение MEGA называет файлы по-своему), но размер тот же, расширение то же
// и он появился после того, как файл взяли в программу, и он такой один, — переименовываем его в имя файла программы
// (сборщик ищет оригинал по имени).
const extOf2 = (n) => (n.match(/\.[^.]+$/) || [""])[0].toLowerCase();
async function foundInMega(rec, size, refresh) {
  if (refresh) await cloud.update().catch(() => {});
  const list = (await cloud.list(PATHS.in).catch(() => null)) || [];
  const nm = rec.name.normalize("NFC").toLowerCase();
  if (list.some((f) => !f.dir && f.size === size && f.name.toLowerCase() === nm)) return true;
  const since = (rec.added || 0) / 1000 - 600;
  const cand = list.filter((f) => !f.dir && f.size === size && extOf2(f.name) === extOf2(rec.name) && (f.ts || 0) >= since);
  if (cand.length !== 1 || !cloud.rename) return false;
  try { await cloud.rename(PATHS.in, cand[0].name, rec.name); return true; } catch { return false; }
}
function uploadOriginal(rec, blob) {
  const key = rec.key;
  if (uploading.has(key)) return uploading.get(key);
  const run = (async () => {
    const ac = new AbortController();
    let found = false;
    const watch = setInterval(async () => { if (!found && await foundInMega(rec, blob.size, true)) { found = true; ac.abort(); } }, window.__pickEvery || 20000);
    try {
      if (!(await foundInMega(rec, blob.size))) {
        const state = await db.get("blobs", key + ".up").catch(() => null);
        setBusy(key, "Загружаю в MEGA", state ? 0.01 : 0);
        try {
          await cloud.upload(PATHS.in, rec.name, blob, (p) => setBusy(key, "Загружаю в MEGA", p),
            { state: state || undefined, save: (st) => db.put("blobs", st, key + ".up").catch(() => {}), signal: ac.signal });
        } catch (e) { if (!found) throw e; }   // остановили сами: файл уже загружен приложением MEGA
      }
      await db.del("blobs", key + ".up").catch(() => {});
      await saveMeta({ key, uploaded: true });
    } finally { clearInterval(watch); uploading.delete(key); setBusy(key, null); wake(); }
  })();
  uploading.set(key, run); wake();
  return run;
}
// незаконченные загрузки (после перезапуска, возврата из фона, появления связи) — продолжить
export async function resumeUploads() {
  if (!cloud.signedIn()) return;
  for (const m of await db.all("media").catch(() => [])) {
    if (!m.device || m.uploaded || uploading.has(m.key)) continue;
    const b = files.get(m.key) || await db.get("blobs", m.key + ".orig").catch(() => null);
    if (!b) continue;
    uploadOriginal(m, b).then(() => lightCopy(m)).catch(() => {});
  }
  // оригинал уже в MEGA, а лёгкой копии на устройстве нет (приложение закрылось до неё) — сделать
  for (const m of await db.all("media").catch(() => [])) {
    if (!m.device || !m.uploaded || proxying.has(m.key) || busy.has(m.key) || await db.get("blobs", m.key).catch(() => null)) continue;
    if (github.has()) lightCopy(m).catch(() => {});
  }
}
if (typeof document !== "undefined") {
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") { resumeUploads().catch(() => {}); resumeLutUploads(); wake(); } });
  addEventListener("online", () => resumeUploads().catch(() => {}));
}

// Похоже, iOS сжала видео при выборе из «Фото» (долгое «Сжатие…», меньше кадр или поток): оригинал с камеры —
// HEVC/H.264 с потоком не ниже ~20 Мбит/с в 4K, ~5 в 1080p, ~2,5 в 720p; файлы «trim.…» — временные копии iOS.
export function looksCompressed(rec) {
  if (!rec) return false;
  if (/^trim\./i.test(rec.name || "")) return true;
  if (!rec.dur || !rec.size || !rec.w) return false;
  const mbps = rec.size * 8 / rec.dur / 1e6, side = Math.min(rec.w, rec.h);
  return side >= 2000 ? mbps < 20 : side >= 1000 ? mbps < 5 : side >= 700 ? mbps < 2.5 : false;
}

// Файл с устройства: превью сразу (если устройство умеет его показать), оригинал — в MEGA «Исходники» для сборщика.
export async function addFromDevice(file) {
  const key = await nameKey(file.name);
  files.set(key, file); urls.delete(key);
  let info = null;
  try { info = await probe(await mediaUrl(key)); } catch { files.delete(key); urls.delete(key); }
  const rec = await saveMeta({ key, name: file.name.normalize("NFC"), size: file.size, ts: Math.floor(Date.now() / 1000), device: true, uploaded: false, ...(info || {}) });
  const kept = keepOriginal(key, file);
  const upload = (async () => {
    await uploadOriginal(rec, file);
    await kept;
    // лёгкая копия для превью и слова речи (4K-оригинал iPad показывает с трудом); после перезапуска продолжится сама
    lightCopy(rec).catch(() => {});
  })();
  return { rec: info ? rec : null, upload };
}
// лёгкая копия сборщика для файла, оригинал которого уже в MEGA: одна на файл, сколько бы раз ни попросили
const proxying = new Map();
export function lightCopy(m) {
  if (proxying.has(m.key)) return proxying.get(m.key);
  const run = (async () => {
    if (!github.has()) throw new Error("Для лёгкой копии подключите GitHub в «Настройках»");
    const st = await cloud.list(PATHS.studio).catch(() => null);
    if (!(st || []).some((f) => f.name === stem(m.name) + ".proxy.mp4")) await prepare(m);
    await fetchProxy(m);
  })().finally(() => { proxying.delete(m.key); setBusy(m.key, null); });
  proxying.set(m.key, run);
  return run;
}

export async function isUploaded(key) {
  const rec = await db.get("media", key);
  if (rec && !rec.device) return true;
  const list = await cloud.list(PATHS.in) || [];
  return !!rec && list.some((f) => f.name === rec.name);
}
export const wordsOf = async (key) => { try { return JSON.parse(await db.get("blobs", key + ".words")); } catch { return null; } };

// Слова речи файла: с устройства, иначе из MEGA, иначе просим сборщик распознать (около 4 минут).
export async function ensureWords(key, name) {
  let w = await wordsOf(key);
  if (w && w.words) return w.words;
  const file = stem(name) + ".transcript.json";
  const pull = async () => { const t = await cloud.getText(PATHS.studio, file); await db.put("blobs", t, key + ".words"); return JSON.parse(t).words || []; };
  try { return await pull(); } catch {}
  if (busy.has(key) && !busy.get(key).text.startsWith("Обновляю копию")) throw new Error("Файл ещё обрабатывается. Попробуйте, когда загрузка закончится.");
  try { setBusy(key, "Распознаю речь"); await prepare({ key, name }); return await pull(); } finally { setBusy(key, null); }
}

// ——— фоновые задачи сборщика (движение камеры, слежение за точкой): запоминаются на устройстве и сами продолжаются,
// если приложение перезапустилось или ушло в фон. Пока задача идёт, повторное нажатие её не дублирует.
const waiting = new Map();   // номер задания → ожидание
const pendingAll = () => settings.get("bgJobs") || {};
const savePending = (o) => settings.set("bgJobs", o);
export const jobFor = (kind, key) => Object.entries(pendingAll()).find(([, j]) => j.kind === kind && j.key === key && Date.now() - j.at < 3 * 3600e3)?.[0] || null;
const LABEL = { motion: "Считаю движение", track: "Слежу за точкой", person: "Вырезаю человека", inpaint: "Убираю предмет", light: "Выравниваю свет" };
async function runJob(kind, key, start, extra = {}) {
  let req = jobFor(kind, key);
  if (!req) {
    req = kind[0] + uid();
    await start(req);   // положить задание и запустить сборщик
    savePending({ ...pendingAll(), [req]: { kind, key, at: Date.now(), ...extra } });
  }
  if (!waiting.has(req)) waiting.set(req, (async () => {
    try {
      setBusy(key, LABEL[kind]);
      const r = await waitRun(req, () => setBusy(key, LABEL[kind]));
      if (r.phase !== "done") throw new Error(kind === "track" ? "Сборщик не смог проследить за точкой." : kind === "person" ? "Сборщик не смог вырезать человека." : kind === "inpaint" ? "Сборщик не смог убрать предмет." : kind === "light" ? "Сборщик не смог выровнять свет." : "Сборщик не смог посчитать движение камеры.");
      await cloud.refresh();
      return req;
    } finally {
      const p = pendingAll(); delete p[req]; savePending(p); waiting.delete(req); setBusy(key, null);
    }
  })());
  return waiting.get(req);
}
const jobDone = (kind, key, detail) => window.dispatchEvent(new CustomEvent("studio-job", { detail: { kind, key, ...detail } }));

// ——— стабилизация: движение камеры файла (worker/motion.py) — с устройства, иначе из MEGA, иначе просим сборщик (~1–2 мин)
export const motions = new Map();   // ключ файла → движение (для превью и задания)
export async function motionOf(key, name, ask, redo) {
  if (motions.has(key) && !redo) return motions.get(key);
  let t = redo ? null : await db.get("blobs", key + ".motion");
  const pull = async () => { try { const x = await cloud.getText(PATHS.studio, stem(name) + ".motion.json"); await db.put("blobs", x, key + ".motion"); return x; } catch { return null; } };
  if (!t && name && !redo) t = await pull();
  if (!t && name && (ask || redo || jobFor("motion", key))) {   // нажали «Посчитать» — или задача уже идёт (продолжаем ждать её же)
    await runJob("motion", key, (req) => github.dispatch("motion", { file: "#" + key, req }), { name });
    t = await pull();
    if (t) jobDone("motion", key);
  }
  if (!t) return null;
  const m = JSON.parse(t); motions.set(key, m);
  return m;
}

// ——— слежение за точкой (стабилизация по объекту): задание в MEGA «jobs/<номер>.json», ответ — «jobs/<номер>.track.json»
export const tracks = new Map();   // номер слежения → данные
export async function trackOf(req) {
  if (tracks.has(req)) return tracks.get(req);
  let t = await db.get("blobs", "track:" + req);
  if (!t) { try { t = await cloud.getText(PATHS.jobs, req + ".track.json"); await db.put("blobs", t, "track:" + req); } catch { t = null; } }
  if (!t) return null;
  const d = JSON.parse(t); tracks.set(req, d);
  return d;
}
// запросить слежение: точка (доли кадра исходника), с какой секунды исходника, размер объекта (доля меньшей стороны)
export async function requestTrack(key, name, pt) {
  const req = await runJob("track", key, async (r) => {
    await cloud.putText(PATHS.jobs, r + ".json", JSON.stringify({ file: "#" + key, x: pt.x, y: pt.y, t: pt.t, size: pt.size || 0.12 }));
    await github.dispatch("track", { req: r });
  }, { name });
  const d = await trackOf(req);
  if (d) jobDone("track", key, { req });
  return d ? req : null;
}
// продолжить задачи, начатые до перезапуска приложения (вызывается при запуске и при открытии монтажа)
export async function resumeJobs(names) {
  if (!cloud.signedIn() || !github.has()) return;
  for (const [req, j] of Object.entries(pendingAll())) {
    if (waiting.has(req)) continue;
    if (Date.now() - j.at > 3 * 3600e3) { const p = pendingAll(); delete p[req]; savePending(p); continue; }
    const name = j.name || names?.(j.key);
    if (j.kind === "motion") motionOf(j.key, name).catch(() => {});
    else if (j.kind === "track") runJob("track", j.key, async () => {}).then(async (r) => { if (await trackOf(r)) jobDone("track", j.key, { req: r }); }).catch(() => {});
    else if (j.kind === "person") runJob("person", j.key, async () => {}).then(async () => { if (await personOf(j.key, name, null, true)) jobDone("person", j.key, {}); }).catch(() => {});
  }
}

// ——— картинки для наложений: с устройства (копия уходит в MEGA «10 бит/.studio/media», её берёт сборщик)
// и из «Для монтажа ПАК» (стикеры, PNG). На устройстве хранятся в blobs под ключом "img:<ключ>".
const IMG = /\.(png|jpe?g|webp|gif)$/i;
const extOf = (n) => (n.match(/\.[^.]+$/) || [".png"])[0].toLowerCase();
export async function imageUrl(key) {
  if (urls.has("img:" + key)) return urls.get("img:" + key);
  const b = await db.get("blobs", "img:" + key);
  if (!b) return null;
  const u = URL.createObjectURL(b); urls.set("img:" + key, u); return u;
}
async function imgSize(blob) {
  try { const b = await createImageBitmap(blob); const r = { w: b.width, h: b.height }; b.close && b.close(); return r; }
  catch { throw new Error("Эту картинку не открыть. Подходят PNG, JPG и WebP."); }
}
export async function addImageFromDevice(file) {
  if (!cloud.signedIn()) throw new Error("Сначала войдите в MEGA в «Настройках»: картинка нужна сборщику");
  const key = await nameKey(file.name + ":" + file.size), path = PATHS.media + "/" + key + extOf(file.name);
  const size = await imgSize(file);
  await db.put("blobs", file, "img:" + key);
  const upload = (async () => {
    try { setBusy(key, "Загружаю в MEGA", 0); await cloud.upload(PATHS.media, key + extOf(file.name), file, (p) => setBusy(key, "Загружаю в MEGA", p)); }
    finally { setBusy(key, null); }
  })();
  return { rec: { key, name: file.name.normalize("NFC"), ...size, path }, upload };
}
export async function packImages(refresh) {
  let list = settings.get("packImages");
  if (!list || refresh) {
    list = (await cloud.find(PATHS.pack, IMG)).map((f) => ({ name: f.name, path: f.path })).sort((a, b) => (a.path + a.name).localeCompare(b.path + b.name, "ru"));
    settings.set("packImages", list);
  }
  return list;
}
export async function addPackImage(f) {
  const full = f.path + "/" + f.name, key = await nameKey(full);
  let blob = await db.get("blobs", "img:" + key);
  if (!blob) {
    setBusy(key, "Скачиваю", 0);
    try { blob = await cloud.download(f.path, f.name, (p) => setBusy(key, "Скачиваю", p)); await db.put("blobs", blob, "img:" + key); }
    finally { setBusy(key, null); }
  }
  return { key, name: f.name, ...(await imgSize(blob)), path: full };
}
// картинка проекта, которой нет на этом устройстве (проект с другого устройства или из чата) — скачать из MEGA
export async function ensureImage(key, rec) {
  if (await db.get("blobs", "img:" + key)) return imageUrl(key);
  if (!rec || !rec.path || !cloud.signedIn()) return null;
  const i = rec.path.lastIndexOf("/");
  const blob = await cloud.download(rec.path.slice(0, i), rec.path.slice(i + 1));
  await db.put("blobs", blob, "img:" + key);
  return imageUrl(key);
}

// ——— музыка и звуки: с устройства (копия в MEGA «10 бит/.studio/media») и из «Для монтажа ПАК».
// На устройстве хранятся в blobs под ключом "aud:<ключ>".
const AUD = /\.(mp3|m4a|aac|wav|aif|aiff|ogg|opus|flac|caf|webm)$/i;
export async function audioUrl(key) {
  if (urls.has("aud:" + key)) return urls.get("aud:" + key);
  const b = await db.get("blobs", "aud:" + key);
  if (!b) return null;
  const u = URL.createObjectURL(b); urls.set("aud:" + key, u); return u;
}
function audDur(blob) {
  return new Promise((res, rej) => {
    const a = new Audio(), u = URL.createObjectURL(blob), t = setTimeout(() => rej(new Error("Этот звук не открыть. Подходят MP3, M4A, WAV, AAC.")), 15000);
    a.preload = "metadata";
    a.onloadedmetadata = () => { clearTimeout(t); URL.revokeObjectURL(u); isFinite(a.duration) && a.duration > 0 ? res(a.duration) : rej(new Error("Не удалось узнать длину звука.")); };
    a.onerror = () => { clearTimeout(t); URL.revokeObjectURL(u); rej(new Error("Этот звук не открыть. Подходят MP3, M4A, WAV, AAC.")); };
    a.src = u;
  });
}
export async function addAudioFromDevice(file) {
  if (!cloud.signedIn()) throw new Error("Сначала войдите в MEGA в «Настройках»: звук нужен сборщику");
  const key = await nameKey(file.name + ":" + file.size), name = key + extOf(file.name), path = PATHS.media + "/" + name;
  const dur = await audDur(file);
  await db.put("blobs", file, "aud:" + key);
  const upload = (async () => {
    try { setBusy(key, "Загружаю в MEGA", 0); await cloud.upload(PATHS.media, name, file, (p) => setBusy(key, "Загружаю в MEGA", p)); }
    finally { setBusy(key, null); }
  })();
  return { rec: { key, name: file.name.normalize("NFC"), dur, path }, upload };
}
export async function packAudio(refresh) {
  let list = settings.get("packAudio");
  if (!list || refresh) {
    list = (await cloud.find(PATHS.pack, AUD)).map((f) => ({ name: f.name, path: f.path, size: f.size })).sort((a, b) => (a.path + a.name).localeCompare(b.path + b.name, "ru"));
    settings.set("packAudio", list);
  }
  return list;
}
export async function addPackAudio(f) {
  const full = f.path + "/" + f.name, key = await nameKey(full);
  let blob = await db.get("blobs", "aud:" + key);
  if (!blob) {
    setBusy(key, "Скачиваю", 0);
    try { blob = await cloud.download(f.path, f.name, (p) => setBusy(key, "Скачиваю", p)); await db.put("blobs", blob, "aud:" + key); }
    finally { setBusy(key, null); }
  }
  return { key, name: f.name, dur: await audDur(blob), path: full };
}
export async function ensureAudio(key, rec) {
  if (await db.get("blobs", "aud:" + key)) return audioUrl(key);
  if (!rec || !rec.path || !cloud.signedIn()) return null;
  const i = rec.path.lastIndexOf("/");
  await db.put("blobs", await cloud.download(rec.path.slice(0, i), rec.path.slice(i + 1)), "aud:" + key);
  return audioUrl(key);
}

// ——— «За человеком» (единственная функция с ИИ): маска человека файла — worker/person.py по нужным секундам исходника.
// На устройстве хранится уменьшенная (blobs "person:<ключ>"); полная лежит в MEGA для сборщика.
export const persons = new Map();   // ключ файла → разобранная маска (app/js/person.mjs)
export async function personOf(key, name, onReady, redo) {
  if (persons.has(key) && !redo) return persons.get(key);
  let buf = redo ? null : await db.get("blobs", "person:" + key);
  if (!buf && name && cloud.signedIn()) {
    try { buf = await (await cloud.download(PATHS.studio, stem(name) + ".person.lo.pm")).arrayBuffer(); await db.put("blobs", buf, "person:" + key); } catch { buf = null; }
  }
  if (!buf) return null;
  const { parsePM } = await import("./person.mjs");
  const pm = parsePM(buf instanceof ArrayBuffer ? buf : await new Blob([buf]).arrayBuffer(), onReady);
  persons.set(key, pm);
  return pm;
}
// запросить маску человека: ranges — [[с, по], …] секунд исходника (места под наложениями «за человеком»)
export async function requestPerson(key, name, ranges, onReady) {
  const req = await runJob("person", key, async (r) => {
    await cloud.putText(PATHS.jobs, r + ".json", JSON.stringify({ file: "#" + key, ranges }));
    await github.dispatch("person", { req: r });
  }, { name });
  if (!req) return null;
  const pm = await personOf(key, name, onReady, true);
  if (pm) jobDone("person", key, { req });
  return pm;
}

// ——— «Убрать предмет» (worker/inpaint.py, LaMa у сборщика): маска с устройства → заплатка «.studio/<номер>.erase.png»
// и её место «jobs/<номер>.erase.json». Заплатка хранится и на устройстве (blobs "erase:<номер>").
export async function requestErase(key, name, job, mask) {
  const req = await runJob("inpaint", key, async (r) => {
    await cloud.upload(PATHS.jobs, r + ".mask.png", mask);
    await cloud.putText(PATHS.jobs, r + ".json", JSON.stringify({ file: "#" + key, ...job }));
    await github.dispatch("inpaint", { req: r });
  }, { name });
  if (!req) return null;
  const meta = JSON.parse(await cloud.getText(PATHS.jobs, req + ".erase.json"));
  await eraseImg(req + ".erase.png");
  jobDone("inpaint", key, { req });
  return { file: req + ".erase.png", ...meta };
}
// «Выровнять свет» (worker/light.py по копии для монтажа): множители R, G, B файла по времени {fps, g}
export async function requestLight(key, name) {
  const req = await runJob("light", key, async (r) => {
    await cloud.putText(PATHS.jobs, r + ".json", JSON.stringify({ file: "#" + key }));
    await github.dispatch("light", { req: r });
  }, { name });
  if (!req) return null;
  const d = JSON.parse(await cloud.getText(PATHS.jobs, req + ".light.json"));
  jobDone("light", key, { req });
  return d;
}
const eraseImgs = new Map();
export async function eraseImg(file) {
  if (eraseImgs.has(file)) return eraseImgs.get(file);
  const p = (async () => {
    let b = await db.get("blobs", "erase:" + file);
    if (!b) { b = await cloud.download(PATHS.studio, file); await db.put("blobs", b, "erase:" + file); }
    return await createImageBitmap(b, { premultiplyAlpha: "none" });
  })();
  eraseImgs.set(file, p); p.catch(() => eraseImgs.delete(file));
  return p;
}

// ——— футажи: видео и картинки из любых папок MEGA (подборки владельца). Сборщику видео нужно в «Исходниках»:
// копия делается на сервере MEGA (без скачивания и загрузки), имя то же. Небольшой файл, который устройство умеет
// показать, сам становится копией для превью (сразу, без сборщика); иначе — обычная подготовка копии сборщиком.
export const FOOT_VIDEO = VIDEO;
export const FOOT_IMG = /\.(png|jpe?g|webp|gif)$/i;
const FOOT_SMALL = 300e6;
export async function footFolder(path) {
  const all = (await cloud.browse(path)) || [];
  return { dirs: all.filter((f) => f.dir && !f.name.startsWith(".")).sort((a, b) => a.name.localeCompare(b.name, "ru")),
    files: all.filter((f) => !f.dir && (VIDEO.test(f.name) || FOOT_IMG.test(f.name))).map((f) => ({ ...f, path })).sort((a, b) => a.name.localeCompare(b.name, "ru")) };
}
export async function footFind(path) {
  return (await cloud.find(path, /\.(mov|mp4|m4v|mxf|png|jpe?g|webp|gif)$/i)).filter((f) => !f.path.split("/").some((p) => p.startsWith(".")));
}
// миниатюра: из MEGA (кэш на устройстве) или null
const thumbs = new Map();
export async function footThumb(f) {
  const id = f.path + "/" + f.name;
  if (thumbs.has(id)) return thumbs.get(id);
  const p = (async () => {
    let b = await db.get("blobs", "th:" + id).catch(() => null);
    if (!b && f.th !== undefined) { b = await cloud.thumb(f.path, f.name, 0).catch(() => null); if (b) await db.put("blobs", b, "th:" + id).catch(() => {}); }
    if (!b && FOOT_IMG.test(f.name) && f.size < 8e6) b = await cloud.download(f.path, f.name).catch(() => null);   // картинка — сама себе миниатюра
    return b ? URL.createObjectURL(b) : null;
  })();
  thumbs.set(id, p); return p;
}
// посмотреть футаж до вставки: небольшой — скачать (он же потом станет копией для превью)
const footBlobs = new Map();
export async function footBlob(f) {
  const id = f.path + "/" + f.name;
  if (footBlobs.has(id)) return footBlobs.get(id);
  if (f.size > FOOT_SMALL) return null;
  const key = await nameKey(f.name);
  setBusy(key, "Скачиваю", 0);
  try { const b = await cloud.download(f.path, f.name, (p) => setBusy(key, "Скачиваю", p)); footBlobs.set(id, b); return b; }
  finally { setBusy(key, null); }
}
// взять видео-футаж в монтаж: запись медиа с длиной и размером (как из «Моих видео»)
export async function takeFootage(f) {
  const key = await nameKey(f.name);
  if (await mediaUrl(key)) { const rec = await db.get("media", key); if (rec && rec.dur) return rec; }
  const there = ((await cloud.list(PATHS.in)) || []).find((x) => !x.dir && x.name === f.name);
  if (there && there.size !== f.size) throw new Error(`В «Исходниках» уже есть другой файл «${f.name}». Переименуйте футаж в MEGA.`);
  if (!there) { setBusy(key, "Копирую в «Исходники»"); try { await cloud.copy(f.path, f.name, PATHS.in); } finally { setBusy(key, null); } }
  const m = { key, name: f.name, size: f.size, ts: Math.floor(Date.now() / 1000), foot: f.path };
  const blob = await footBlob(f).catch(() => null);
  if (blob) {
    const u = URL.createObjectURL(blob); let info = null;
    try { info = await probe(u); } catch {} finally { URL.revokeObjectURL(u); }
    if (info) { await db.put("blobs", blob, key); urls.delete(key); emit(); return saveMeta({ ...m, ...info }); }
  }
  if (!github.has()) throw new Error("Футаж большой или в формате, который устройство не показывает: копию подготовит сборщик — нужен токен GitHub в «Настройках»");
  return ensure({ ...m, inCloud: true, proxy: false });
}
// картинка-футаж → наложение (как картинка из «Для монтажа ПАК»)
export async function takeFootImage(f) {
  const full = f.path + "/" + f.name, key = await nameKey(full);
  let blob = await db.get("blobs", "img:" + key);
  if (!blob) { blob = await cloud.download(f.path, f.name); await db.put("blobs", blob, "img:" + key); }
  // сборщик берёт картинки только из «Для монтажа ПАК» и «.studio/media»: из другой папки — копия на сервере MEGA
  let path = full;
  if (!full.startsWith(PATHS.pack + "/")) { await cloud.copy(f.path, f.name, PATHS.media); path = PATHS.media + "/" + f.name; }
  return { key, name: f.name, ...(await imgSize(blob)), path };
}

// ——— встроенные звуки (app/sfx, свой синтез scripts/sfx.py — свободно): при вставке копия уходит в MEGA «.studio/media»,
// как звук с устройства (сборщик берёт звуки только из MEGA); одна копия на файл — повторно не загружается
let sfxList = null;
export async function builtinSounds() { return (sfxList ||= fetch("sfx/list.json").then((r) => r.json()).catch(() => [])); }
export async function addBuiltinAudio(f) {
  if (!cloud.signedIn()) throw new Error("Сначала войдите в MEGA в «Настройках»: звук нужен сборщику");
  const key = await nameKey("sfx:" + f.file), name = "sfx-" + f.file, path = PATHS.media + "/" + name;
  let blob = await db.get("blobs", "aud:" + key);
  if (!blob) { blob = await (await fetch("sfx/" + f.file)).blob(); await db.put("blobs", blob, "aud:" + key); }
  const there = ((await cloud.list(PATHS.media)) || []).some((x) => x.name === name && x.size === blob.size);
  if (!there) { setBusy(key, "Загружаю в MEGA", 0); cloud.upload(PATHS.media, name, blob, (p) => setBusy(key, "Загружаю в MEGA", p)).catch(() => {}).finally(() => setBusy(key, null)); }
  return { key, name: f.name, dur: f.dur || (await audDur(blob)), path };
}

// ——— LUT .cube: из «Для монтажа ПАК» или с устройства (копия в MEGA «.studio/media» — сборщику); на устройстве — "lut:<путь>"
export async function packCubes() {
  return (await cloud.find(PATHS.pack, /\.cube$/i)).map((f) => ({ name: f.name, path: f.path })).sort((a, b) => (a.path + a.name).localeCompare(b.path + b.name, "ru"));
}
// разбор — в Worker (cubework.mjs); хранение — ниже (ensureCube)
let cubeW = null, cubeN = 0; const cubeCb = new Map(), cubeLoad = new Map();
async function parseCubeOff(blob) {
  const buf = await blob.arrayBuffer();
  try {
    if (!cubeW) {
      cubeW = new Worker(new URL("./cubework.mjs", import.meta.url), { type: "module" });
      cubeW.onmessage = ({ data }) => { const f = cubeCb.get(data.id); cubeCb.delete(data.id); f && f(data); };
      cubeW.onerror = () => { cubeW = null; for (const f of cubeCb.values()) f({ broken: true }); cubeCb.clear(); };
    }
    const id = ++cubeN, r = await new Promise((res) => { cubeCb.set(id, res); cubeW.postMessage({ id, buf }, [buf]); });
    if (r.L) return r.L;
    if (r.err) return Promise.reject(Object.assign(new Error(r.err), { parse: true }));
  } catch (e) { if (e.parse) throw e; }
  const { parseCube } = await import("./cube.mjs"); return parseCube(await blob.text());   // Worker не запустился — здесь
}
// Хранение LUT на устройстве (одно): ключ — содержимое (sha-256 файла .cube), путь в MEGA → sha — "lutmap:<путь>";
// исходник — "lutsrc:<sha>" (Blob), разобранный — "lut:<sha>" ({n, d, lo, hi, tex, pv, tv}). Битый/старый/неполный разбор
// удаляется и делается заново из исходника на устройстве, нет исходника — из MEGA. Ход и ошибки — lutInfo (диагностика).
export const glState = { err: null, lost: 0, lostAt: 0 };   // превью (editor): ошибка шейдера, сколько раз видеокарта сбрасывала контекст
export const lutInfo = new Map();   // путь → { where: "память"|"устройство"|"MEGA", size, err, sha, up }
const lutNote = (path, o) => lutInfo.set(path, { ...(lutInfo.get(path) || {}), ...o });
export const lutSha = (v) => (typeof v === "string" ? v : v && typeof v.sha === "string" ? v.sha : null);   // "lutmap:<путь>" → { sha, name }
const sha256 = async (blob) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", await blob.arrayBuffer()))].map((x) => x.toString(16).padStart(2, "0")).join("");
function lutOk(L, CUBE_V, LUT_TEX_V, G) {
  if (!L || typeof L !== "object" || L.pv !== CUBE_V || !(L.n >= 2 && L.n <= 129) || !L.d || L.d.length !== L.n ** 3 * 3) return false;
  if (!Array.isArray(L.lo) || !Array.isArray(L.hi) || L.lo.length !== 3 || L.hi.length !== 3) return false;
  if (L.tex && (L.tv !== LUT_TEX_V || L.tex.length !== G.W * G.H * 4)) { delete L.tex; delete L.tv; }   // байты текстуры старой раскладки — пересоберёт превью
  return true;
}
async function lutFromSrc(blob, sha) {
  const L = await parseCubeOff(blob);
  await db.put("blobs", L, "lut:" + sha).catch(() => {});
  return L;
}
export function ensureCube(path) {
  if (cubeLoad.has(path)) return cubeLoad.get(path);
  const run = (async () => {
    const { cubes, CUBE_V, LUT_TEX_V, lutGrid } = await import("./cube.mjs");
    if (cubes.has(path)) return cubes.get(path);
    let sha = lutSha(await db.get("blobs", "lutmap:" + path).catch(() => null)), L = null, where = "устройство";
    if (sha) {
      L = await db.get("blobs", "lut:" + sha).catch(() => null);
      if (L && !lutOk(L, CUBE_V, LUT_TEX_V, lutGrid(L.n))) { L = null; await db.del("blobs", "lut:" + sha).catch(() => {}); }   // испорчен/старый — заново
      if (!L) { const src = await db.get("blobs", "lutsrc:" + sha).catch(() => null);
        if (src instanceof Blob && src.size) { try { L = await lutFromSrc(src, sha); } catch (e) { await db.del("blobs", "lutsrc:" + sha).catch(() => {}); } } }
    }
    if (!L) {   // старое хранение по пути ("lut:<путь>": Blob или разобранный) — переносим; иначе — из MEGA
      const old = await db.get("blobs", "lut:" + path).catch(() => null);
      let src = old instanceof Blob && old.size ? old : null;
      if (!src) { where = "MEGA"; const i = path.lastIndexOf("/"); src = await cloud.download(path.slice(0, i), path.slice(i + 1)); }
      sha = await sha256(src);
      L = await lutFromSrc(src, sha);
      await db.put("blobs", src, "lutsrc:" + sha).catch(() => {}); await db.put("blobs", { sha, name: path.split("/").pop() }, "lutmap:" + path).catch(() => {});
      if (old) db.del("blobs", "lut:" + path).catch(() => {});
    }
    cubes.set(path, L); lutNote(path, { where, sha, size: L.d.length * 4 + (L.tex?.length || 0), err: null }); return L;
  })();
  cubeLoad.set(path, run); run.catch((e) => lutNote(path, { err: e.message || String(e) })).finally(() => cubeLoad.delete(path));
  return run;
}
// все LUT проекта — сразу в память (и в видеокарту — editor), чтобы кадр после открытия был сразу с ними
export function lutPaths(P) {
  const out = new Set(), add = (g) => { const L = g && (Array.isArray(g.luts) ? g.luts : g.lut ? [g.lut] : []); for (const l of L || []) if (l && l.path) out.add(l.path); };
  add(P.grade); for (const c of P.clips || []) add(c.grade);
  return [...out];
}
// LUT с устройства: сразу на устройстве (исходник + разбор) и в проекте; копия в MEGA (сборщику) — в фоне, с повтором после перезапуска
const LUT_UP = "lutUploads";   // [{ path, sha, name }] — ещё не в MEGA
export async function addCubeFromDevice(file) {
  const { cubes } = await import("./cube.mjs");
  const L = await parseCubeOff(file);   // не .cube / не 3D — ошибка сразу, ничего не сохраняем
  const sha = await sha256(file), name = "lut-" + sha.slice(0, 16) + ".cube", path = PATHS.media + "/" + name;
  await db.put("blobs", new Blob([await file.arrayBuffer()]), "lutsrc:" + sha); await db.put("blobs", L, "lut:" + sha); await db.put("blobs", { sha, name: file.name }, "lutmap:" + path);
  cubes.set(path, L); lutNote(path, { where: "устройство", sha, size: L.d.length * 4 + (L.tex?.length || 0), err: null, up: "ждёт MEGA" });
  const q = (settings.get(LUT_UP) || []).filter((x) => x.path !== path); q.push({ path, sha, name }); settings.set(LUT_UP, q);
  resumeLutUploads();
  return path;
}
let lutUping = null;
export function resumeLutUploads() {
  if (lutUping) return lutUping;
  lutUping = (async () => {
    for (const it of [...(settings.get(LUT_UP) || [])]) {
      if (!cloud.signedIn()) break;
      try {
        const src = await db.get("blobs", "lutsrc:" + it.sha);
        if (!(src instanceof Blob)) throw new Error("нет исходника на устройстве");
        const there = ((await cloud.list(PATHS.media).catch(() => [])) || []).some((x) => x.name === it.name && x.size === src.size);
        if (!there) { lutNote(it.path, { up: "загружается в MEGA" }); await cloud.upload(PATHS.media, it.name, src); }
        settings.set(LUT_UP, (settings.get(LUT_UP) || []).filter((x) => x.path !== it.path)); lutNote(it.path, { up: null });
      } catch (e) { lutNote(it.path, { up: "MEGA: " + (e.message || e) + " — повторю" }); }
    }
  })().finally(() => { lutUping = null; if ((settings.get(LUT_UP) || []).length) setTimeout(resumeLutUploads, 60e3); });
  return lutUping;
}
export const lutUploadsLeft = () => (settings.get(LUT_UP) || []).map((x) => x.path);
// «Очистить кэш LUT»: разобранные и сопоставления (исходники ещё не загруженных в MEGA — остаются)
export async function clearLutCache() {
  const { cubes } = await import("./cube.mjs"), keep = new Set((settings.get(LUT_UP) || []).map((x) => x.sha));
  for (const k of await db.keys("blobs")) { const s = String(k);
    if (s.startsWith("lut:") || (s.startsWith("lutmap:") && !keep.has(lutSha(await db.get("blobs", k).catch(() => null)))) || (s.startsWith("lutsrc:") && !keep.has(s.slice(7)))) await db.del("blobs", k).catch(() => {}); }
  cubes.clear(); lutInfo.clear();
}
