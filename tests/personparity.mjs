// Превью = сборщик: «Вырезать человека» (gl.js FS_CUT = render.py cut_layers) и «Размыть фон» (FS_PBG = person_bg)
//   node tests/personparity.mjs   (сервер tests/serve.py 8765; сверку делает python3 tests/personparity.py <папка>)
import { createRequire } from "module"; const { chromium } = createRequire(import.meta.url)("playwright");
import fs from "fs"; import { execFileSync } from "child_process";
const dir = fs.mkdtempSync("/tmp/pp-");
const b = await chromium.launch(), pg = await b.newPage();
await pg.goto("http://127.0.0.1:8765/app/");
const res = await pg.evaluate(async () => {
  const { createRenderer } = await import("./js/gl.js");
  const W = 270, H = 480, mk = (w, h) => { const c = document.createElement("canvas"); c.width = w; c.height = h; return c; };
  const base = mk(W, H), g = base.getContext("2d"); const gr = g.createLinearGradient(0, 0, W, H); gr.addColorStop(0, "#c04020"); gr.addColorStop(1, "#2060d0"); g.fillStyle = gr; g.fillRect(0, 0, W, H);
  for (let i = 0; i < 12; i++) { g.fillStyle = `hsl(${i * 30},70%,${35 + i * 4}%)`; g.fillRect(10 + (i % 3) * 85, 20 + Math.floor(i / 3) * 110, 60, 80); }
  const src = mk(200, 300), s = src.getContext("2d"); for (let y = 0; y < 300; y += 20) for (let x = 0; x < 200; x += 20) { s.fillStyle = (x + y) % 40 ? "#f0e0c0" : "#203040"; s.fillRect(x, y, 20, 20); }
  const matte = (w, h) => { const c = mk(w, h), x = c.getContext("2d"), r = x.createRadialGradient(w / 2, h * 0.45, 0, w / 2, h * 0.45, w * 0.42);
    r.addColorStop(0, "rgba(255,255,255,1)"); r.addColorStop(0.75, "rgba(255,255,255,1)"); r.addColorStop(1, "rgba(255,255,255,0)"); x.fillStyle = r; x.fillRect(0, 0, w, h); return c; };
  const m1 = matte(80, 120), m2 = matte(90, 160);   // маски меньше кадра — как .lo.pm (растягиваются)
  const cv = mk(W, H), R = createRenderer(cv);
  const grab = () => { const c2 = mk(W, H); c2.getContext("2d").drawImage(cv, 0, 0); return c2.toDataURL("image/png"); };
  const alpha = (c) => [...c.getContext("2d").getImageData(0, 0, c.width, c.height).data].filter((_, i) => i % 4 === 3);
  const th = 12 * Math.PI / 180, k = 0.55, A = [k * Math.cos(th) * 200 / W, k * Math.sin(th) * 200 / H, -k * Math.sin(th) * 300 / W, k * Math.cos(th) * 300 / H, 0.32, 0.18];
  const out = { base: base.toDataURL("image/png"), src: src.toDataURL("image/png"), m1: alpha(m1), m2: alpha(m2), A };
  R.draw(base, W, H, { w: W, h: H }, null, null, null, null, null, 0, { cuts: [{ video: src, matte: m1, A, a: 0.85 }] }); out.cut = grab();
  R.draw(base, W, H, { w: W, h: H }, null, null, null, null, null, 0, { pbg: { matte: m2, blur: 0.7, dim: 0.4, desat: 0.5 } }); out.pbg = grab();
  R.draw(base, W, H, { w: W, h: H }, null, null, null, null, null, 0, { pbg: { matte: m2, blur: 0.7 }, cuts: [{ video: src, matte: m1, A, a: 1 }] }); out.both = grab();
  return out;
});
await b.close();
for (const [k, v] of Object.entries(res)) if (typeof v === "string") fs.writeFileSync(`${dir}/${k}.png`, Buffer.from(v.split(",")[1], "base64"));
fs.writeFileSync(dir + "/data.json", JSON.stringify({ m1: res.m1, m2: res.m2, A: res.A }));
try { execFileSync("python3", ["tests/personparity.py", dir], { stdio: "inherit" }); } catch { process.exit(1); }
