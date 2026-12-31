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
  // заплатка «Убрать предмет»: в кадре клипа (сдвиг, масштаб, поворот), под человеком (маска m2 в точках исходника)
  const fr = { scale: 1.1, x: 0.03, y: -0.02, rot: 5 }, rect = [0.12, 0.62, 0.3, 0.2];
  const s2v = (sx, sy) => { const th = -fr.rot * Math.PI / 180, S = Math.max(W / W, H / H) * fr.scale, qx = (sx - 0.5) * W, qy = (sy - 0.5) * H;
    return [((Math.cos(th) * qx + Math.sin(th) * qy) * S + 0.5 * W + fr.x * W) / W, ((-Math.sin(th) * qx + Math.cos(th) * qy) * S + 0.5 * H + fr.y * H) / H]; };
  const [x0, y0] = s2v(rect[0], rect[1]), [x1, y1] = s2v(rect[0] + rect[2], rect[1]), [x2, y2] = s2v(rect[0], rect[1] + rect[3]);
  const patch = mk(60, 40), pg2 = patch.getContext("2d"), rg = pg2.createRadialGradient(30, 20, 4, 30, 20, 30); rg.addColorStop(0, "rgba(40,200,90,1)"); rg.addColorStop(0.6, "rgba(40,200,90,1)"); rg.addColorStop(1, "rgba(40,200,90,0)");
  pg2.fillStyle = rg; pg2.fillRect(0, 0, 60, 40);
  out.patch = patch.toDataURL("image/png"); out.fr = fr; out.rect = rect;
  R.draw(base, W, H, { w: W, h: H }, fr, null, null, null, null, 0, { erase: [{ video: patch, A: [x1 - x0, y1 - y0, x2 - x0, y2 - y0, x0, y0], a: 1, rect }], pm: m2 }); out.erase = grab();
  R.draw(base, W, H, { w: W, h: H }, fr, null, null, null, null, 0, null); out.framed = grab();
  R.draw(base, W, H, { w: W, h: H }, { gain: [1.25, 0.9, 1.05] }, null, null, null, null, 0, null); out.light = grab();
  // эффект «только фон / только человек»: маска = свой человек клипа (m2) + вырезанный (m1 по A)
  const { PFX } = await import("./js/effects.mjs");
  const ex2 = { mk: { matte: m2 }, cuts: [{ video: src, matte: m1, A, a: 1 }] };
  R.draw(base, W, H, { w: W, h: H }, null, null, null, null, [{ k: PFX.indexOf("bw"), a: 1, only: "bg" }], 0, ex2); out.onlybg = grab();
  R.draw(base, W, H, { w: W, h: H }, null, null, null, null, [{ k: PFX.indexOf("neg"), a: 1, only: "person" }], 0, ex2); out.onlyp = grab();
  R.draw(base, W, H, { w: W, h: H }, null, null, null, null, [{ k: PFX.indexOf("neg"), a: 1, only: "person" }], 0, { mk: { matte: null } }); out.onlyp0 = grab();
  return out;
});
await b.close();
for (const [k, v] of Object.entries(res)) if (typeof v === "string") fs.writeFileSync(`${dir}/${k}.png`, Buffer.from(v.split(",")[1], "base64"));
fs.writeFileSync(dir + "/data.json", JSON.stringify({ m1: res.m1, m2: res.m2, A: res.A, fr: res.fr, rect: res.rect }));
try { execFileSync("python3", ["tests/personparity.py", dir], { stdio: "inherit" }); } catch { process.exit(1); }
