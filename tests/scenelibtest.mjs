// Встроенные приёмы: каждый вставляется, рисуется (видно что-то) и без ошибок; лист с кадрами — tests/shots/scenelib.png
import { createRequire } from "module";
import fs from "fs";
import { insertComp, drawScene, checkScene } from "../app/js/scene.mjs";
import { SCENE_LIB } from "../app/js/scenelib.mjs";
import { FONTS } from "../app/js/subs.mjs";
const { createCanvas, GlobalFonts } = createRequire(import.meta.url)("@napi-rs/canvas");
for (const [n, f] of Object.entries(FONTS)) GlobalFonts.registerFromPath(new URL("../app/fonts/" + f, import.meta.url).pathname, n);
let bad = 0;
const ok = (c, n) => { console.log((c ? "  ✓ " : "  ✗ ") + n); if (!c) bad++; };
const W = 270, H = 480, times = [0.4, 1.5], sheet = createCanvas(W * SCENE_LIB.length, H * times.length), sx = sheet.getContext("2d");
const pic = createCanvas(300, 200); { const g = pic.getContext("2d"), gr = g.createLinearGradient(0, 0, 300, 200); gr.addColorStop(0, "#ff2d55"); gr.addColorStop(1, "#5856d6"); g.fillStyle = gr; g.fillRect(0, 0, 300, 200); }
SCENE_LIB.forEach((comp, i) => {
  const P = { clips: [], scene: { v: 1, elements: [], anims: [] } }; let n = 0;
  insertComp(P.scene, comp, (s) => ({ t: s }), () => "e" + n++, comp.id === "ken-burns" ? { img: "pic" } : {});
  times.forEach((t, j) => {
    const cv = createCanvas(W, H), x = cv.getContext("2d"); x.fillStyle = "#3a6"; x.fillRect(0, 0, W, H);
    let err = null; try { drawScene(x, W, H, t, P, { mk: (w, h) => createCanvas(w, h), img: (k) => (k ? pic : null) }); } catch (e) { err = e.message; }
    const d = x.getImageData(0, 0, W, H).data; let changed = 0;
    for (let k = 0; k < d.length; k += 4) if (Math.abs(d[k] - 0x33) + Math.abs(d[k + 1] - 0xaa) + Math.abs(d[k + 2] - 0x66) > 30) changed++;
    if (j === 1) ok(!err && changed > W * H * 0.004, `${comp.name}: рисуется (${(changed / W / H * 100).toFixed(1)} % кадра)${err ? " — " + err : ""}`);
    sx.drawImage(cv, i * W, j * H);
  });
  const ck = checkScene(P, { fonts: Object.keys(FONTS) });
  ok(!ck.items.length, `${comp.name}: проверка без замечаний${ck.items.length ? " — " + ck.items.map((x) => x.msg).join("; ") : ""}`);
  ok((comp.schema || []).every((f) => f.set.every(([id]) => comp.elements.some((e) => e.id === id))), `${comp.name}: поля схемы указывают на свои элементы`);
});
fs.mkdirSync("tests/shots", { recursive: true });
fs.writeFileSync("tests/shots/scenelib.png", sheet.toBuffer("image/png"));
console.log(bad ? "приёмы: ошибок " + bad : "приёмы: все " + SCENE_LIB.length + " в порядке");
process.exit(bad ? 1 : 0);
