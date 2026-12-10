// Перевод старого в сцену (этап 6): старое рисование = новое попиксельно. node tests/migratetest.mjs
import { createRequire } from "module";
import { drawClouds } from "../app/js/subs.mjs";
import { drawScene, migrateClouds, resolveScene } from "../app/js/scene.mjs";
const { createCanvas } = createRequire(import.meta.url)("@napi-rs/canvas");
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
const env = { res: resolveScene(P), mk: (w, h) => createCanvas(w, h) };
let worst = [0, 0];
for (const t of [0.1, 0.6, 1.2, 2.1, 2.25, 3, 3.9, 4.8, 5.9]) {
  const [mean, max] = diff(px((x) => drawClouds(x, W, H, t, clouds)), px((x) => drawScene(x, W, H, t, P, env)));
  if (mean > worst[0]) worst = [mean, max, t];
}
ok(worst[0] < 0.2 && worst[1] <= 6, `облака: старое = новое (худшее: в среднем ${worst[0].toFixed(3)}/255, наибольшее ${worst[1]} в ${worst[2]} с)`);
console.log(bad ? "перевод: ошибок " + bad : "перевод: всё верно");
process.exit(bad ? 1 : 0);
