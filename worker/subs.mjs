// Сборщик: слой субтитров, облаков, масок и наложений как видео с прозрачностью (только полоса кадра, где он нужен).
//   node worker/subs.mjs <project.json> <out.mov> <fps, напр. 50/1> <W> <H> <кадров>   → печатает {"y":…,"h":…}
// Рисует тот же код, что и превью в приложении (app/js/subs.mjs). Текст в журнал не пишется.
import fs from "fs";
import { spawn } from "child_process";
import { fileURLToPath } from "url";
import { createCanvas, loadImage, GlobalFonts } from "@napi-rs/canvas";
import { drawSubs, drawClouds, drawMaskCached, drawTransitions, band, FONTS, maskAt, masksAt } from "../app/js/subs.mjs";
import { drawOverlays } from "../app/js/overlays.mjs";
import { drawEffects, blendModes, blendGroups, drawBlend, blendOf } from "../app/js/effects.mjs";
import { drawScene, sceneBlends, sceneBehinds } from "../app/js/scene.mjs";

const [, , proj, out, fpsS, Ws, Hs, Ns, Ss] = process.argv;   // Ss — с какого кадра ролика (часть при параллельной сборке)
const S0 = +(Ss || 0), W = +Ws, H = +Hs, N = +Ns, [fn, fd] = fpsS.split("/").map(Number), fps = fn / (fd || 1);
const { style, lines = [], fonts, clouds = [], masks = [], overlays = [], transitions = [], effects = [], scene = null } = JSON.parse(fs.readFileSync(proj, "utf8")).subs;
for (const f of fonts || []) if (f.file && fs.existsSync(f.file)) GlobalFonts.registerFromPath(f.file, f.name);   // свой шрифт владельца из MEGA
for (const [name, file] of Object.entries(FONTS)) GlobalFonts.registerFromPath(fileURLToPath(new URL("../app/fonts/" + file, import.meta.url)), name);
// картинки-фоны за масками (run.sh скачивает их в work/mk и пишет путь в fillFile)
const maskImgs = new Map();
for (const m of masks) if (m.fillFile && fs.existsSync(m.fillFile) && !maskImgs.has(m.fillFile)) { try { maskImgs.set(m.fillFile, await loadImage(fs.readFileSync(m.fillFile))); } catch {} }
const b = scene || masks.length || overlays.length || transitions.length || effects.length ? { y: 0, h: H } : band(W, H, style, lines, clouds);   // маска и наложения — весь кадр
const cv = createCanvas(W, b.h), ctx = cv.getContext("2d");
const ff = spawn("ffmpeg", ["-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "rgba", "-s", `${W}x${b.h}`, "-r", fpsS, "-i", "-", "-c:v", "qtrle", "-pix_fmt", "argb", out], { stdio: ["pipe", "inherit", "inherit"] });
const done = new Promise((res, rej) => ff.on("close", (c) => c ? rej(new Error("ffmpeg " + c)) : res()));
const blank = Buffer.alloc(W * b.h * 4);
const normal = overlays.filter((o) => !blendOf(o.blend) && !o.behind && !o.top), tops = overlays.filter((o) => !blendOf(o.blend) && !o.behind && o.top);   // top — «Поверх текста»
// «За человеком»: такие наложения — свой слой во весь кадр с прозрачностью; render.py кладёт его на видео, а поверх — человека
// из кадра по маске (worker/person.py). Так рисунок уходит за голову и руки.
const behindList = overlays.filter((o) => o.behind && !blendOf(o.blend));
const scBehind = scene ? sceneBehinds({ clips: [], scene }) : [];   // графика «за человеком» — в том же слое
const BH = behindList.length || scBehind.length ? (() => {
  const c = createCanvas(W, H), x = c.getContext("2d"), f = out.replace(/\.mov$/, "") + ".behind.mov";
  const p = spawn("ffmpeg", ["-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "rgba", "-s", `${W}x${H}`, "-r", fpsS, "-i", "-", "-c:v", "qtrle", "-pix_fmt", "argb", f], { stdio: ["pipe", "inherit", "inherit"] });
  return { c, x, f, p, done: new Promise((res, rej) => p.on("close", (k) => k ? rej(new Error("ffmpeg " + k)) : res())), empty: Buffer.alloc(W * H * 4) };
})() : null;
// смешивание: по слою на режим, весь кадр, без прозрачности (залит нейтральным цветом режима) — render.py смешивает его с видео (ffmpeg blend)
const scBlends = scene ? sceneBlends({ clips: [], scene }) : [];   // графика со смешиванием — в тех же слоях режимов
const modes = blendModes([...overlays, ...scBlends], effects), bl = modes.map((m) => {
  const c = createCanvas(W, H), x = c.getContext("2d"), f = out.replace(/\.mov$/, "") + ".blend-" + m + ".mov";
  const p = spawn("ffmpeg", ["-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "rgba", "-s", `${W}x${H}`, "-r", fpsS, "-i", "-", "-c:v", "qtrle", "-pix_fmt", "rgb24", f], { stdio: ["pipe", "inherit", "inherit"] });
  drawBlend(x, W, H, 0, m, null);
  return { m, f, c, x, p, done: new Promise((res, rej) => p.on("close", (k) => k ? rej(new Error("ffmpeg " + k)) : res())), empty: Buffer.from(x.getImageData(0, 0, W, H).data.buffer) };
});

// ——— источники наложений: картинки целиком, видео — кадр за кадром из ffmpeg (размер — как на экране)
class Frames {
  constructor(o, t) {   // t — время ролика, с которого нужен первый кадр (часть может начинаться посреди наложения)
    this.w = Math.max(2, Math.round(o.scale * W / 2) * 2); this.h = Math.max(2, Math.round(this.w * o.h / o.w / 2) * 2);
    this.size = this.w * this.h * 4; this.bufs = []; this.len = 0; this.ended = false; this.wait = [];
    this.p = spawn("ffmpeg", ["-v", "error", "-ss", String((o.from || 0) + Math.max(0, Math.round((t || 0) * fps) - Math.ceil(o.start * fps - 1e-9)) / fps), "-i", o.src, "-t", String(o.end - o.start + 1), "-an",
      "-vf", `fps=${fpsS},scale=${this.w}:${this.h}:flags=bicubic,format=rgba`, "-f", "rawvideo", "-"], { stdio: ["ignore", "pipe", "ignore"] });   // ошибка при закрытии — не ошибка
    this.p.stdout.on("data", (d) => { this.bufs.push(d); this.len += d.length; if (this.len > this.size * 3) this.p.stdout.pause(); this.wake(); });
    this.p.stdout.on("end", () => { this.ended = true; this.wake(); });
    this.cv = createCanvas(this.w, this.h); this.img = this.cv.getContext("2d").createImageData(this.w, this.h); this.got = false;
  }
  wake() { const w = this.wait; this.wait = []; w.forEach((f) => f()); }
  async next() {   // следующий кадр; когда видео кончилось — остаётся последний
    while (this.len < this.size && !this.ended) await new Promise((r) => this.wait.push(r));
    if (this.len < this.size) return this.got;
    const all = this.bufs.length === 1 ? this.bufs[0] : Buffer.concat(this.bufs);
    this.img.data.set(all.subarray(0, this.size)); this.cv.getContext("2d").putImageData(this.img, 0, 0);
    const rest = all.subarray(this.size); this.bufs = rest.length ? [rest] : []; this.len = rest.length;
    if (this.len < this.size * 2) this.p.stdout.resume();
    return (this.got = true);
  }
  close() { try { this.p.kill(); } catch {} }
}
const srcs = new Map();
for (const o of overlays) {
  if (o.kind === "image" && o.file && fs.existsSync(o.file)) { try { const img = await loadImage(fs.readFileSync(o.file)); srcs.set(o, { img, w: img.width, h: img.height }); } catch {} }
}
const ovSrc = (o) => srcs.get(o) || null;
// сцена: времена уже в секундах ролика (bakeScene в приложении), картинки — скачанные run.sh файлы по ключу
const SP = scene ? { clips: [], scene } : null, scImgs = new Map();
for (const [k, f] of Object.entries((scene && scene.files) || {})) if (fs.existsSync(f)) { try { scImgs.set(k, await loadImage(fs.readFileSync(f))); } catch {} }
// видео в графике: кадры тем же декодером Frames, что у видео-наложений; размер — как рамка элемента
// «Вырезать человека» (style.cut): не рисуется здесь — место по кадрам уходит в render.py (cuts.json), там он — часть видео до цвета
const isCut = (el) => !!(el && el.kind === "video" && el.style && el.style.cut);
const cutVids = ((scene && scene.videos) || []).filter((v) => isCut(scene.elements.find((e) => e.id === v.scene)) && scene.vfiles && scene.vfiles[v.media]);
const rootOf = (id) => { let e = scene.elements.find((x) => x.id === id); while (e && e.parent) e = scene.elements.find((x) => x.id === e.parent) || null; return e ? e.id : id; };
const cutRoots = new Set(cutVids.map((v) => rootOf(v.scene))), cutCv = cutVids.length ? createCanvas(W, H) : null, cuts = {};
const scVid = ((scene && scene.videos) || []).filter((v) => !cutVids.includes(v)).map((v) => {
  const f = scene.vfiles && scene.vfiles[v.media], el = scene.elements.find((e) => e.id === v.scene);
  return f ? { ...v, src: f.src, w: f.w, h: f.h, scale: Math.min(1, Math.max(0.05, ((el && el.box && el.box.w) || 0.5) * ((el && el.style && el.style.scale) || 1))) } : null;
}).filter(Boolean), scFrames = new Map();
const scEnv = SP ? { img: (k, el) => { if (el && el.kind === "video") { const f = scFrames.get(el.id); return f && f.got ? f.cv : null; } return scImgs.get(k) || null; }, mk: (w, h) => createCanvas(w, h), cut: () => {} } : null;
const make = (w, h) => createCanvas(w, h);
for (let n0 = 0; n0 < N; n0++) {
  const n = n0 + S0;   // номер кадра в ролике
  ctx.clearRect(0, 0, W, b.h);
  ctx.save(); ctx.translate(0, -b.y);
  const tm = n / fps;   // то же время, что у наложений и видео (иначе на быстром движении щель в полкадра)
  let c0 = false; for (const m of masksAt(masks, tm)) c0 = drawMaskCached(ctx, W, H, m, make, (x) => (x.fillFile ? maskImgs.get(x.fillFile) || null : null)) || c0;   // маски ролика (своя дорожка, ключи, кадр клипа)
  for (const o of overlays) {
    if (o.kind !== "video" || !o.src || !o.w) continue;
    const on = n / fps >= o.start && n / fps < o.end;
    let f = srcs.get(o);
    if (on && !f && !o.dead) { f = new Frames(o, n / fps); srcs.set(o, f); f.src = { img: f.cv, w: o.w, h: o.h }; }
    if (on && f && !(await f.next())) { f.close(); o.dead = true; srcs.set(o, null); }   // видео не читается — без него
    if (!on && f && n / fps >= o.end) { f.close(); srcs.set(o, null); }
  }
  for (const v of scVid) {   // видео в графике: свой поток кадров на время элемента
    const on = n / fps >= v.start && n / fps < v.end;
    let f = scFrames.get(v.scene);
    if (on && !f && !v.dead) { f = new Frames(v, n / fps); scFrames.set(v.scene, f); }
    if (on && f && !(await f.next())) { f.close(); v.dead = true; scFrames.set(v.scene, null); }
    if (!on && f && n / fps >= v.end) { f.close(); scFrames.set(v.scene, null); }
  }
  if (cutVids.length) {   // вырезанные люди этого кадра: [id, медиа, секунда исходника, α, матрица] — время как у Frames
    const got = [];
    drawScene(cutCv.getContext("2d"), W, H, n / fps, SP, { ...scEnv, only: cutRoots, cut: (el, m, a) => {
      const v = cutVids.find((x) => x.scene === el.id); if (!v || n / fps < v.start || n / fps >= v.end) return;
      const f = scene.vfiles[v.media], ts = (v.from || 0) + (n - Math.ceil(v.start * fps - 1e-9)) / fps;
      got.push([el.id, v.media, +ts.toFixed(6), +a.toFixed(5), ...m(f.w, f.h).map((x) => +x.toFixed(7))]);
    } });
    if (got.length) cuts[n] = got;
  }
  const src = (o) => { const s = ovSrc(o); return s && s.src ? s.src : s; };
  const groups = blendGroups(n / fps, [...overlays, ...scBlends], effects);
  for (const L of bl) {
    const g = groups.get(L.m), img = g ? (drawBlend(L.x, W, H, n / fps, L.m, g, (list) => { drawOverlays(L.x, W, H, n / fps, list.filter((o) => !o.scene), src, make); const only = new Set(list.filter((o) => o.scene).map((o) => o.scene)); if (only.size) drawScene(L.x, W, H, n / fps, SP, { ...scEnv, only }); }), Buffer.from(L.x.getImageData(0, 0, W, H).data.buffer)) : L.empty;
    if (!L.p.stdin.write(img)) await new Promise((r) => L.p.stdin.once("drain", r));
  }
  if (BH) {
    BH.x.clearRect(0, 0, W, H);
    const on = scBehind.filter((o) => n / fps >= o.start && n / fps < o.end), a1 = drawOverlays(BH.x, W, H, n / fps, behindList, src, make);
    const a2 = on.length ? drawScene(BH.x, W, H, n / fps, SP, { ...scEnv, only: new Set(on.map((o) => o.scene)) }) : false;
    const img = a1 || a2 ? Buffer.from(BH.x.getImageData(0, 0, W, H).data.buffer) : BH.empty;
    if (!BH.p.stdin.write(img)) await new Promise((r) => BH.p.stdin.once("drain", r));
  }
  const cO = drawOverlays(ctx, W, H, n / fps, normal, src, make);
  const cU = SP ? drawScene(ctx, W, H, n / fps, SP, { ...scEnv, under: true }) : false;   // графика сцены «с видео» — там же, где наложения
  const cT = drawTransitions(ctx, W, H, n / fps, transitions);   // переход закрывает видео и наложения, но не текст
  const cE = drawEffects(ctx, W, H, n / fps, effects, make, true);   // виньетка, зерно, полосы — под текстом
  const c1 = drawClouds(ctx, W, H, n / fps, clouds), cS = SP ? drawScene(ctx, W, H, n / fps, SP, { ...scEnv, under: false, top: false }) : false, c2 = drawSubs(ctx, W, H, n / fps, lines, style);
  const cP = tops.length ? drawOverlays(ctx, W, H, n / fps, tops, src, make) : false, cS2 = SP ? drawScene(ctx, W, H, n / fps, SP, { ...scEnv, under: false, top: true }) : false;
  const cF = drawEffects(ctx, W, H, n / fps, effects, make, false), any = c0 || cO || cU || cT || cE || c1 || cS || c2 || cP || cS2 || cF;   // вспышка, затемнение — поверх всего
  ctx.restore();
  const buf = any ? Buffer.from(ctx.getImageData(0, 0, W, b.h).data.buffer) : blank;
  if (!ff.stdin.write(buf)) await new Promise((r) => ff.stdin.once("drain", r));
}
ff.stdin.end();
for (const L of bl) L.p.stdin.end();
if (BH) BH.p.stdin.end();
for (const f of srcs.values()) if (f && f.close) f.close();
for (const f of scFrames.values()) if (f && f.close) f.close();   // видео-наложения, которые шли до конца ролика
await done;
for (const L of bl) await L.done;
if (BH) await BH.done;
const cutsF = out.replace(/\.mov$/, "") + ".cuts.json";
if (cutVids.length) fs.writeFileSync(cutsF, JSON.stringify(cuts));
console.log(JSON.stringify({ ...b, ...(cutVids.length ? { cuts: cutsF } : {}), blend: bl.map((L) => ({ mode: blendOf(L.m)[3], file: L.f })), ...(BH ? { behind: BH.f } : {}) }));
process.exit(0);   // ничего не должно держать сборку
