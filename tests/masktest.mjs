// Сборщик масок (worker/subs.mjs) по-настоящему: маска дорожки рисуется, кадр клипа (xf/xfk) сдвигает фигуру,
// фон за маской — градиент и картинка. Запуск: node tests/masktest.mjs
import { execFileSync } from "child_process";
import fs from "fs";
import os from "os";
import path from "path";
import { createRequire } from "module";
const require = createRequire(import.meta.url);
const { createCanvas } = require("@napi-rs/canvas");
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mk-")), W = 120, H = 200;
let failed = 0;
const ok = (c, n) => { console.log((c ? "  ✓ " : "  ✗ ") + n); if (!c) failed++; };
const img = createCanvas(10, 10), g = img.getContext("2d"); g.fillStyle = "#00ff00"; g.fillRect(0, 0, 10, 10);
fs.writeFileSync(path.join(dir, "bg.png"), img.toBuffer("image/png"));
function run(masks, scene) {
  const proj = path.join(dir, "p.json"), out = path.join(dir, "o.mov");
  fs.writeFileSync(proj, JSON.stringify({ subs: { style: {}, lines: [], masks, ...(scene ? { scene } : {}) } }));
  execFileSync("node", [new URL("../worker/subs.mjs", import.meta.url).pathname, proj, out, "30", String(W), String(H), "2"], { stdio: "inherit" });
  const raw = execFileSync("ffmpeg", ["-v", "error", "-i", out, "-frames:v", "1", "-f", "rawvideo", "-pix_fmt", "rgba", "-"], { maxBuffer: 1 << 26 });
  return (x, y) => [...raw.subarray((y * W + x) * 4, (y * W + x) * 4 + 4)];
}
const base = { start: 0, end: 5, shape: "ellipse", x: 0.5, y: 0.5, w: 0.4, h: 0.2, feather: 0 };
let px = run([base]);
ok(px(60, 100)[3] === 0 && px(5, 5)[3] === 255, "маска дорожки: внутри прозрачно, снаружи заливка");
px = run([{ ...base, xf: { x: 0.25, y: 0, s: 1, rot: 0 } }]);
ok(px(60, 100)[3] === 255 && px(90, 100)[3] === 0, "маска клипа: кадр клипа сдвинул круг вправо");
px = run([{ ...base, xfk: [[0, 0, 0, 1, 0], [5, 0.25, 0, 1, 0]] }]);
ok(px(60, 100)[3] === 0, "маска клипа по ключам кадра: в начале круг на месте");
px = run([{ ...base, fill: "#c47868", fill2: "#28161c" }]);
ok(px(5, 1)[0] > 180 && px(5, 198)[0] < 60, "фон за маской: градиент сверху вниз");
px = run([{ ...base, fillFile: path.join(dir, "bg.png") }]);
ok(px(5, 5)[1] > 200 && px(5, 5)[0] < 40, "фон за маской: картинка");
// маска видео в графике сцены (kind vmask): тот же рисунок; «вместе с клипом» — готовый кадр xf; фон — картинка из files
const vm = (style, extra = {}) => ({ v: 1, elements: [{ id: "m", kind: "vmask", life: { from: { t: 0 }, to: { t: 5 } }, box: { x: 0.5, y: 0.5, w: 0.4, h: 0.2 }, style: { shape: "ellipse", feather: 0, under: true, ...style }, ...extra }], anims: [], files: { bg: path.join(dir, "bg.png") } });
px = run([], vm({}));
ok(px(60, 100)[3] === 0 && px(5, 5)[3] === 255, "маска видео (графика): внутри прозрачно, снаружи заливка");
px = run([], vm({ follow: "c1", src: "bg" }, { xf: { x: 0.25, y: 0, s: 1, rot: 0 } }));
ok(px(60, 100)[3] === 255 && px(90, 100)[3] === 0 && px(5, 5)[1] > 200, "маска видео вместе с клипом: круг сдвинут кадром клипа, фон — картинка");
fs.rmSync(dir, { recursive: true, force: true });
console.log(failed ? `НЕ ПРОШЛО: ${failed}` : "маски сборщика: всё верно");
process.exit(failed ? 1 : 0);
