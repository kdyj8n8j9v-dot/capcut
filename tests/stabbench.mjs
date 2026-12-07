// Для tests/stabbench.py: поправки стабилизации (app/js/stab.mjs) по движению из motion.py — на каждый кадр 30 к/с.
//   node tests/stabbench.mjs <motion.json> <уровень> <out.json> [доп. JSON настроек]
import fs from "fs";
import { stabCorr, stabAt, trackMotion } from "../app/js/stab.mjs";
const [, , mf, level, out, opt, camf] = process.argv;
const d = JSON.parse(fs.readFileSync(mf, "utf8"));
const mo = d.p ? trackMotion(d, camf ? JSON.parse(fs.readFileSync(camf, "utf8")) : null) : d;
const o = opt ? JSON.parse(opt) : {};
const st = stabCorr(mo, level, o);
const n = d.p ? d.p.length : d.m.length;
const c = []; for (let i = 0; i < n; i++) c.push(st ? stabAt(st, i / 30) : [0, 0, 0, 1]);
fs.writeFileSync(out, JSON.stringify({ z: st ? st.z : 1, k: st ? st.k : 1, info: st && st.info, c }));
