// Перевод старого в сцену (этап 6): старое рисование = новое попиксельно. node tests/migratetest.mjs
import { createRequire } from "module";
import { drawClouds, drawSubs, textLines, FONTS, PRESETS, masksAt, drawMaskCached } from "../app/js/subs.mjs";
import { drawShape as oldShape, drawOverlays } from "../app/js/overlays.mjs";
import { sceneGeo, drawScene, migrateClouds, migrateOverlays, migrateTexts, migrateMasks, bakeScene, clipXf, resolveScene, checkScene } from "../app/js/scene.mjs";
import { OV_IN, OV_OUT, OV_LOOP } from "../app/js/overlays.mjs";
const { createCanvas, GlobalFonts } = createRequire(import.meta.url)("@napi-rs/canvas");
for (const [n, f] of Object.entries(FONTS)) GlobalFonts.registerFromPath(new URL("../app/fonts/" + f, import.meta.url).pathname, n);
let bad = 0;
const ok = (c, n) => { console.log((c ? "  ✓ " : "  ✗ ") + n); if (!c) bad++; };
const W = 360, H = 640;
function diff(a, b) { let s = 0, m = 0; for (let i = 0; i < a.length; i++) { const d = Math.abs(a[i] - b[i]); s += d; m = Math.max(m, d); } return [s / a.length, m]; }
const px = (fn) => { const c = createCanvas(W, H), x = c.getContext("2d"); x.fillStyle = "#3a6"; x.fillRect(0, 0, W, H); fn(x); return x.getImageData(0, 0, W, H).data; };
// облака: простое, мягкое цветное, с ключами (переезд и плотность), короткое (fade больше половины)
const clouds = [
  { id: "a", start: 0.5, end: 4, x: 0.5, y: 0.72, w: 0.8, h: 0.16, a: 0.6, soft: 0.6, color: "#000000", fade: 0.25 },
  { id: "b", start: 1, end: 5, x: 0.3, y: 0.3, w: 0.5, h: 0.2, a: 0.9, soft: 0.95, color: "#ff3b30", fade: 0.5 },
  { id: "c", start: 0, end: 6, x: 0.6, y: 0.5, w: 0.4, h: 0.1, a: 0.5, soft: 0.2, color: "#0a84ff", fade: 0,
    keys: [{ t: 0, x: 0.3, a: 0.2 }, { t: 2, x: 0.7, y: 0.4, a: 0.8 }, { t: 4.5, x: 0.5, w: 0.6, curve: "linear" }] },
  { id: "d", start: 2, end: 2.3, x: 0.5, y: 0.9, w: 0.6, h: 0.1, a: 1, soft: 0.5, color: "#ffffff", fade: 0.5 }];
const P = { clips: [], clouds: JSON.parse(JSON.stringify(clouds)) };
let n = 0;
ok(migrateClouds(P, () => "e" + n++) === 4 && P.clouds.length === 0 && P.scene.elements.length === 4, "4 облака → сцена (мягкое пятно), P.clouds пуст");
ok(!checkScene(P).items.length, "переведённые облака — проверка без замечаний");
const env = { res: resolveScene(P), mk: (w, h) => createCanvas(w, h) };
let worst = [0, 0];
for (const t of [0.1, 0.6, 1.2, 2.1, 2.25, 3, 3.9, 4.8, 5.9]) {
  const [mean, max] = diff(px((x) => drawClouds(x, W, H, t, clouds)), px((x) => drawScene(x, W, H, t, P, env)));
  if (mean > worst[0]) worst = [mean, max, t];
}
ok(worst[0] < 0.2 && worst[1] <= 6, `облака: старое = новое (худшее: в среднем ${worst[0].toFixed(3)}/255, наибольшее ${worst[1]} в ${worst[2]} с)`);
// линии наложений (6.4): старая фигура = линия сцены (без анимаций появления; прорисовка — анимацией draw power2.out)
for (const o of [{ shape: "arrow" }, { shape: "dash", glow: 1 }, { shape: "curve", bend: 0.5, color: "#ff3b30" }, { shape: "curvearrow", bend: -0.4, width: 0.02, glow: 0.6, glowColor: "#00ffff", rot: 25 }, { shape: "line", draw: 0 }]) {
  const ov = { start: 0, end: 5, x: 0.45, y: 0.5, scale: 0.6, rot: 0, opacity: 1, in: "none", out: "none", ...o }, S = { shape: "arrow", color: "#ffffff", width: 0.012, glow: 0, glowColor: "#ffd60a", draw: 0.6, bend: 0.35, aspect: 0.3, ...o };
  const sh = S.shape, w = ov.scale, h = w * W * S.aspect / H;
  const el = { id: "l", kind: "shape", box: { x: ov.x, y: ov.y, w, h }, style: { shape: "line", rot: ov.rot, stroke: S.width, strokeColor: S.color, bend: sh.startsWith("curve") ? S.bend : 0, head: sh === "arrow" || sh === "curvearrow", dash: sh === "dash", glow: S.glow, glowColor: S.glowColor } };
  const Q = { clips: [], scene: { v: 1, elements: [el], anims: S.draw > 0 ? [{ id: "d", target: "l", prop: "draw", from: 0, to: 1, at: { t: 0 }, dur: S.draw, ease: "power2.out" }] : [] } };
  let wst = [0, 0];
  for (const t of [0.1, 0.3, 1, 3]) { const r = diff(px((x) => oldShape(x, W, H, t, ov)), px((x) => drawScene(x, W, H, t, Q, { mk: (a, b) => createCanvas(a, b) }))); if (r[0] > wst[0]) wst = [...r, t]; }
  ok(wst[0] < 0.1, `линия «${sh}»${o.glow ? " со свечением" : ""}: старое = новое (худшее ${wst[0].toFixed(3)}/255, наибольшее ${wst[1]})`);
}
// картинка с маской, скруглением и хромакеем (6.5): старое наложение = картинка сцены
{ const im = createCanvas(300, 200), g = im.getContext("2d"); g.fillStyle = "#00d000"; g.fillRect(0, 0, 300, 200); g.fillStyle = "#ff2d55"; g.beginPath(); g.arc(150, 100, 70, 0, 7); g.fill(); g.fillStyle = "#ffd60a"; g.fillRect(20, 20, 60, 40);
  const mk = (a, b) => createCanvas(a, b);
  for (const [name, extra] of [["скругление", { radius: 0.4 }], ["маска-круг с растушёвкой", { mask: { shape: "ellipse", x: 0.5, y: 0.5, w: 0.8, h: 0.9, feather: 0.15 } }],
    ["маска-прямоугольник наоборот", { mask: { shape: "rect", x: 0.4, y: 0.5, w: 0.5, h: 0.5, round: 0.3, invert: true, rot: 15 } }], ["хромакей", { chroma: { color: "#00d000", sim: 0.25, soft: 0.1 } }],
    ["хромакей + маска + скругление", { radius: 0.3, chroma: { color: "#00d000" }, mask: { shape: "heart", x: 0.5, y: 0.5, w: 0.7, h: 0.8, feather: 0.05 } }]]) {
    const o = { id: "o", kind: "image", start: 0, end: 5, x: 0.5, y: 0.45, scale: 0.7, rot: 10, opacity: 0.9, in: "none", out: "none", ...extra };
    const w = o.scale, h = w * W * 200 / 300 / H, r = (o.radius || 0) * Math.min(w * W, h * H) / 2 / W;
    const Q = { clips: [], scene: { v: 1, elements: [{ id: "i", kind: "image", box: { x: o.x, y: o.y, w, h }, style: { src: "k", fit: "fill", rot: o.rot, opacity: o.opacity, radius: r, mask: o.mask || null, chroma: o.chroma || null } }], anims: [] } };
    const [mean, max] = diff(px((x) => drawOverlays(x, W, H, 1, [o], () => ({ img: im, w: 300, h: 200 }), mk)), px((x) => drawScene(x, W, H, 1, Q, { mk, img: () => im })));
    ok(mean < 0.3, `картинка: ${name} — старое = новое (${mean.toFixed(3)}/255, наибольшее ${max})`);
  } }
// смешивание (6.5b): у сборщика элемент со style.blend уходит в слой своего режима, в обычном слое его нет
{ const { execFileSync } = await import("child_process"), fs = await import("fs"), os = await import("os"), path = await import("path");
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "bl-")), pj = path.join(d, "p.json"), mov = path.join(d, "o.mov");
  fs.writeFileSync(pj, JSON.stringify({ subs: { style: {}, lines: [], scene: { v: 1, elements: [{ id: "b", kind: "shape", life: { from: { t: 0 }, to: { t: 1 } }, box: { x: 0.5, y: 0.5, w: 0.5, h: 0.5 }, style: { fill: "#ff0000", blend: "screen" } }], anims: [] } } }));
  const out = JSON.parse(execFileSync("node", ["worker/subs.mjs", pj, mov, "10/1", "64", "64", "2"]).toString().trim().split("\n").pop());
  const raw = (f) => [...execFileSync("ffmpeg", ["-v", "error", "-i", f, "-frames:v", "1", "-vf", "crop=1:1:32:32,format=rgba", "-f", "rawvideo", "-"])];
  const inBlend = out.blend?.[0] && raw(out.blend[0].file), inMain = raw(mov);
  ok(out.blend?.length === 1 && inBlend[0] > 200 && inBlend[1] < 60 && inMain[3] === 0, `сборщик: графика со смешиванием — в слое «${out.blend?.[0]?.mode}», не в обычном (${inBlend} / ${inMain})`);
  // «за человеком» (6.5d): элемент со style.behind — в слое под человеком, не в обычном
  fs.writeFileSync(pj, JSON.stringify({ subs: { style: {}, lines: [], scene: { v: 1, elements: [{ id: "h", kind: "shape", life: { from: { t: 0 }, to: { t: 1 } }, box: { x: 0.5, y: 0.5, w: 0.5, h: 0.5 }, style: { fill: "#00ff00", behind: true } }], anims: [] } } }));
  const ob = JSON.parse(execFileSync("node", ["worker/subs.mjs", pj, mov, "10/1", "64", "64", "2"]).toString().trim().split("\n").pop());
  const inB = ob.behind && raw(ob.behind), inM = raw(mov);
  ok(!!ob.behind && inB[1] > 200 && inB[0] < 60 && inM[3] === 0, `сборщик: графика «за человеком» — в слое под человеком (${inB} / ${inM})`);
  // видео в графике (6.5c): кадры исходника идут по времени элемента (from — секунда исходника)
  const vid = path.join(d, "v.mp4");
  execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", "color=c=red:s=64x64:d=1,format=yuv420p[a];color=c=blue:s=64x64:d=2[b];[a][b]concat=n=2:v=1", "-r", "10", vid]);
  fs.writeFileSync(pj, JSON.stringify({ subs: { style: {}, lines: [], scene: { v: 1, elements: [{ id: "v", kind: "video", life: { from: { t: 0 }, to: { t: 2 } }, box: { x: 0.5, y: 0.5, w: 1, h: 1 }, style: { src: "m", from: 0.5, fit: "fill" } }], anims: [],
    videos: [{ scene: "v", media: "m", from: 0.5, start: 0, end: 2 }], vfiles: { m: { src: vid, w: 64, h: 64 } } } } }));
  execFileSync("node", ["worker/subs.mjs", pj, mov, "10/1", "64", "64", "15"]);
  const fr = (k) => [...execFileSync("ffmpeg", ["-v", "error", "-i", mov, "-vf", `select=eq(n\\,${k}),crop=1:1:32:32,format=rgba`, "-frames:v", "1", "-f", "rawvideo", "-"])];
  const a = fr(2), b = fr(8);
  ok(a[0] > 200 && a[2] < 60 && b[2] > 200 && b[0] < 60, `сборщик: видео в графике — кадры исходника с from 0,5 с (0,2 с → красный ${a}, 0,8 с → синий ${b})`);
  fs.rmSync(d, { recursive: true }); }
// наложения (6.6a): все появления × уходы × циклы, свои кривые, ключи, поворот, отражение — старое = новое
{ const im = createCanvas(300, 200), g = im.getContext("2d"); g.fillStyle = "#ff2d55"; g.fillRect(0, 0, 300, 200); g.fillStyle = "#ffd60a"; g.fillRect(30, 30, 100, 60);
  const mk = (a, b) => createCanvas(a, b), R = W / H, cases = [];
  for (const i of OV_IN.map((x) => x[0])) for (const o of OV_OUT.map((x) => x[0])) cases.push({ in: i, out: o, loop: "none" });
  for (const l of OV_LOOP.map((x) => x[0])) cases.push({ in: "fade", out: "fade", loop: l });
  for (const e of ["linear", "in", "inout", "snap", "back", "bounce", "elastic"]) cases.push({ in: "up", out: "pop", inEase: e, outEase: e, inDur: 0.5, outDur: 0.6 });
  cases.push({ in: "spin", out: "wipe", loop: "swing", rot: 30, flip: true, opacity: 0.7, radius: 0.3, shadow: 0.8 });
  cases.push({ in: "zoom", out: "right", loop: "float", keys: [{ t: 0, x: 0.3, scale: 0.4 }, { t: 1.5, x: 0.7, y: 0.6, rot: 20, opacity: 0.5 }, { t: 3, x: 0.5, scale: 0.7, curve: "linear" }] });
  cases.push({ kind: "shape", shape: "curvearrow", in: "pop", out: "fade", loop: "pulse" });
  let worst = [0, 0, ""], nOk = 0;
  for (const c of cases) {
    const o = { id: "o", kind: "image", image: "k", start: 0.5, end: 4, x: 0.5, y: 0.45, scale: 0.5, ...c };
    const P = { clips: [], overlays: [JSON.parse(JSON.stringify(o))] }; let k = 0;
    migrateOverlays(P, () => "m" + k++, () => ({ w: 300, h: 200 }), R);
    const env = { res: resolveScene(P), mk, img: () => im };
    for (const t of [0.52, 0.6, 0.65, 0.75, 0.9, 1.3, 2.2, 3.45, 3.6, 3.75, 3.9, 3.98]) {
      const [mean, max] = diff(px((x) => drawOverlays(x, W, H, t, [o], () => ({ img: im, w: 300, h: 200 }), mk)), px((x) => drawScene(x, W, H, t, P, env)));
      if (mean > worst[0]) worst = [mean, max, JSON.stringify(c) + " @" + t];
    }
    nOk++;
  }
  ok(worst[0] < 0.5, `наложения: ${nOk} вариантов × 12 моментов — старое = новое (худшее ${worst[0].toFixed(3)}/255, наибольшее ${worst[1]}: ${worst[2]})`);
}
// титры (6.6t): старый титр = титр сцены (движок субтитров), стили, появление/уход, ключи места и размера
{ const styles = [{}, { font: "Oswald", size: 0.1, color: "#ffd60a", in: "up", out: "zoom", rot: -8, y: 0.25 }, { in: "type", out: "fade", stroke: 0.01, strokeColor: "#000000", bg: 0.7, bgColor: "#ff3b30" },
    ...PRESETS.slice(0, 6).map((p) => ({ ...(p[2] || p.style || {}) }))];
  let worst = [0, 0, ""];
  for (const [i, st] of styles.entries()) {
    const x = { id: "t" + i, text: i % 2 ? "ЗАГОЛОВОК\nвторая строка" : "Привет мир", start: 0.5, end: 3.5, layer: 0, style: st, ...(i === 1 ? { keys: [{ t: 0, x: 0.3, size: 0.08 }, { t: 2, x: 0.7, y: 0.6, size: 0.12 }] } : {}) };
    const P = { clips: [], texts: [JSON.parse(JSON.stringify(x))] }; let k = 0;
    migrateTexts(P, () => "q" + k++);
    const env = { res: resolveScene(P), mk: (a, b) => createCanvas(a, b) };
    const iss = checkScene(P, {}); if (iss.length) ok(false, "титр без замечаний проверки: " + iss.map((x) => x.msg).join("; "));
    for (const t of [0.55, 0.7, 1, 2, 3.2, 3.45]) {
      const [mean, max] = diff(px((g) => drawSubs(g, W, H, t, textLines([x]), {})), px((g) => drawScene(g, W, H, t, P, env)));
      if (mean > worst[0]) worst = [mean, max, i + " @" + t];
    }
  }
  ok(worst[0] < 0.3, `титры: ${styles.length} стилей × 6 моментов — старое = новое (худшее ${worst[0].toFixed(3)}/255, наибольшее ${worst[1]}: ${worst[2]})`);
}
// маски дорожки (6.6m): старая маска = маска видео сцены; фигуры, растушёвка, «наоборот», фон, ключи, привязка к клипу (превью и сборщик)
{ const clips = [{ id: "c1", media: "a", in: 0, out: 2, frame: { scale: 0.6, x: 0.15, y: -0.1, rot: 10 } }, { id: "c2", media: "a", in: 0, out: 3, keys: [{ src: 0, scale: 1 }, { src: 2.5, scale: 1.5, x: 0.2, rot: 20 }] }];
  const masks = [{ shape: "ellipse", x: 0.5, y: 0.45, w: 0.6, h: 0.3, feather: 0.1 }, { shape: "rect", round: 0.5, invert: true, fill: "#ff0000", x: 0.4, y: 0.6, w: 0.5, h: 0.4, rot: 25 },
    { shape: "heart", fill: "#c47868", fill2: "#28161c", feather: 0 }, { shape: "star", clip: "c1" }, { shape: "band", h: 0.2, rot: -30, clip: "c2" }, { shape: "line", y: 0.4, rot: 15 },
    { shape: "rect", keys: [{ t: 0, x: 0.3, w: 0.3 }, { t: 1.5, x: 0.7, w: 0.6, rot: 40 }] }, { shape: "ellipse", clip: "c2", keys: [{ t: 0, y: 0.3 }, { t: 2, y: 0.7, feather: 0.3 }] }];
  let worst = [0, 0, ""];
  for (const [i, m0] of masks.entries()) {
    const st = m0.clip === "c2" ? 2 : 0, x = { id: "m" + i, start: st, end: st + 2.5, ...m0 };
    const P = { clips: JSON.parse(JSON.stringify(clips)), masks: [JSON.parse(JSON.stringify(x))] }; let k = 0;
    migrateMasks(P, () => "q" + k++);
    const B = { clips: [], scene: bakeScene(P) }, envP = { res: resolveScene(P), mk: (a, b) => createCanvas(a, b) }, envB = { res: resolveScene(B), mk: (a, b) => createCanvas(a, b) };
    for (const t of [st + 0.05, st + 0.7, st + 1.2, st + 2.2]) {
      const old = px((g) => { for (const m of masksAt([x], t, x.clip ? (mm, tt) => clipXf(P, mm.clip, tt) : null)) drawMaskCached(g, W, H, m, (a, b) => createCanvas(a, b)); });
      for (const [nm, Q, env] of [["превью", P, envP], ["сборщик", B, envB]]) {
        const [mean, max] = diff(old, px((g) => drawScene(g, W, H, t, Q, env)));
        if (mean > worst[0]) worst = [mean, max, i + " " + nm + " @" + t];
      }
    }
    const iss = checkScene(P, {}); if (iss.length) ok(false, "маска без замечаний проверки: " + iss.map((q) => q.msg).join("; "));
  }
  ok(worst[0] < 0.6, `маски: ${masks.length} видов × 4 момента — старое = новое в превью и у сборщика (худшее ${worst[0].toFixed(3)}/255, наибольшее ${worst[1]}: ${worst[2]})`);
}
// follow: любой элемент графики едет в кадре клипа (здесь — фигура в центре клипа, клип уменьшен и сдвинут)
{ const P = { clips: [{ id: "c1", media: "a", in: 0, out: 2, frame: { scale: 0.6, x: 0.15, y: -0.1, rot: 0 } }], scene: { v: 1, elements: [{ id: "s", kind: "shape", box: { x: 0.5, y: 0.5, w: 0.2, h: 0.1 }, style: { follow: "c1" } }], anims: [] } };
  const g = sceneGeo(P, W, H, 1).get("s"), cx = (g.quad[0][0] + g.quad[2][0]) / 2 / W, cy = (g.quad[0][1] + g.quad[2][1]) / 2 / H, w = (g.quad[1][0] - g.quad[0][0]) / W;
  const B = bakeScene(P).elements[0];
  ok(Math.abs(cx - 0.65) < 1e-3 && Math.abs(cy - 0.4) < 1e-3 && Math.abs(w - 0.12) < 1e-3 && B.xf && Math.abs(B.xf.s - 0.6) < 1e-6, `графика «вместе с клипом»: центр ${cx.toFixed(3)}, ${cy.toFixed(3)}, ширина ${w.toFixed(3)}; сборщику — кадр клипа`);
}
console.log(bad ? "перевод: ошибок " + bad : "перевод: всё верно");
process.exit(bad ? 1 : 0);
