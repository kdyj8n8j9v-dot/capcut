// LUT .cube: превью (app/js/cube.mjs) = сборщик (grade.py lut_apply). node tests/cubetest.mjs
import fs from "fs";
import { execFileSync } from "child_process";
import { parseCube, cubeAt, lutsOf, lutsApply } from "../app/js/cube.mjs";
const L = parseCube(fs.readFileSync("tests/warm.cube", "utf8"));
const pts = []; for (let i = 0; i < 300; i++) pts.push([(i * 37 % 101) / 100, (i * 53 % 103) / 102, (i * 71 % 97) / 96]);
const js = pts.map((c) => cubeAt(L, c));
const py = JSON.parse(execFileSync("python3", ["-c", `
import sys, json; sys.path.insert(0, '.'); import grade as G, numpy as np
p = np.array(json.loads(sys.argv[1]), np.float32); print(json.dumps(G.lut_apply(p, "tests/warm.cube").tolist()))`, JSON.stringify(pts)]).toString());
const d = Math.max(...js.flatMap((c, i) => c.map((v, j) => Math.abs(v - py[i][j]))));
const ok = d < 1e-5 && Math.abs(js[0][0] - Math.min(1, pts[0][0] * 1.1 + 0.03)) < 0.02;
console.log((ok ? "  ✓ " : "  ✗ ") + `LUT .cube: превью = сборщик (${d.toExponential(1)})`);
// стопка (M22): тёплый 0,7 → холодный 1 после коррекции, выключенный и «до коррекции» — отдельно; порядок важен; старый grade.lut
const C = { warm: L, cool: parseCube(fs.readFileSync("tests/cool.cube", "utf8")) }, get = (p) => C[p];
const st = { luts: [{ path: "warm", k: 0.7 }, { path: "cool", k: 1 }, { path: "warm", off: true }] }, rev = { luts: [{ path: "cool" }, { path: "warm", k: 0.7 }] };
const pre = { luts: [{ path: "cool", k: 0.5, pre: true }, { path: "warm" }] };
const pyS = JSON.parse(execFileSync("python3", ["-c", `
import sys, json; sys.path.insert(0, '.'); import grade as G, numpy as np
p = np.array(json.loads(sys.argv[1]), np.float32); f = {"warm": "tests/warm.cube", "cool": "tests/cool.cube"}
def g(x): return {"luts": [{**l, "file": f[l["path"]]} for l in x["luts"]]}
S = [g(json.loads(a)) for a in sys.argv[2:]]
print(json.dumps([G.luts_apply(p, S[0], False).tolist(), G.luts_apply(p, S[1], False).tolist(), G.luts_apply(p, S[2], True).tolist(), G.luts_apply(p, S[2], False).tolist(), len(G.luts_of({"lut": {"path": "x", "k": 1}}))]))`,
  JSON.stringify(pts), JSON.stringify(st), JSON.stringify(rev), JSON.stringify(pre)]).toString());
const jsS = [pts.map((c) => lutsApply(c, st, false, get)), pts.map((c) => lutsApply(c, rev, false, get)), pts.map((c) => lutsApply(c, pre, true, get)), pts.map((c) => lutsApply(c, pre, false, get))];
const dS = Math.max(...jsS.flatMap((a, j) => a.flatMap((c, i) => c.map((v, q) => Math.abs(v - pyS[j][i][q])))));
const order = Math.max(...jsS[0].flatMap((c, i) => c.map((v, q) => Math.abs(v - jsS[1][i][q]))));
const ok2 = dS < 1e-5 && order > 0.01 && pyS[4] === 1 && lutsOf({ lut: { path: "x", k: 1 } }).length === 1 && lutsOf({ luts: [], lut: { path: "x" } }).length === 0;
console.log((ok2 ? "  ✓ " : "  ✗ ") + `стопка LUT: превью = сборщик (${dS.toExponential(1)}), порядок меняет цвет (${order.toFixed(3)}), старый lut — стопка из одного`);
process.exit(ok && ok2 ? 0 : 1);
