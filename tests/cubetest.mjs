// LUT .cube: превью (app/js/cube.mjs) = сборщик (grade.py lut_apply). node tests/cubetest.mjs
import fs from "fs";
import { execFileSync } from "child_process";
import { parseCube, cubeAt, lutsOf, lutsApply, lutGrid, lutBytes } from "../app/js/cube.mjs";
import os from "os"; import path from "path";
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
// 3: шейпер LUT_1D + 3D, BOM, табы, CRLF, LUT_3D_INPUT_RANGE — превью = сборщик
const n3 = 9, n1 = 16; let t = "\ufeffTITLE \"t\"\r\nLUT_1D_SIZE\t" + n1 + "\r\nLUT_3D_SIZE " + n3 + "\r\nLUT_1D_INPUT_RANGE 0 1\r\nLUT_3D_INPUT_RANGE 0 1\r\n";
for (let i = 0; i < n1; i++) { const x = i / (n1 - 1); t += [x ** 0.6, x ** 0.7, x ** 0.8].map((v) => v.toFixed(6)).join("\t") + "\r\n"; }
for (let b = 0; b < n3; b++) for (let g = 0; g < n3; g++) for (let r = 0; r < n3; r++) t += [r / (n3 - 1) * 0.9, g / (n3 - 1), Math.min(1, b / (n3 - 1) * 1.2)].map((v) => v.toFixed(6)).join(" ") + "\r\n";
const fp = path.join(os.tmpdir(), "shaper-test.cube"); fs.writeFileSync(fp, t);
const LS = parseCube(t), jsS3 = pts.map((c) => cubeAt(LS, c));
const pyS3 = JSON.parse(execFileSync("python3", ["-c", `
import sys, json; sys.path.insert(0, '.'); import grade as G, numpy as np
p = np.array(json.loads(sys.argv[1]), np.float32); print(json.dumps(G.lut_apply(p, sys.argv[2]).tolist()))`, JSON.stringify(pts), fp]).toString());
const d3 = Math.max(...jsS3.flatMap((c, i) => c.map((v, j) => Math.abs(v - pyS3[i][j]))));
const sh0 = cubeAt(LS, [0.25, 0.25, 0.25]), ok3 = LS.shaper && d3 < 3.1e-5 && Math.abs(sh0[0] - 0.25 ** 0.6 * 0.9) < 0.03;
console.log((ok3 ? "  ✓ " : "  ✗ ") + `шейпер 1D+3D, BOM, табы, CRLF, INPUT_RANGE: превью = сборщик (${d3.toExponential(1)})`);
// 4: 65³ — текстура не шире предела iPad (4096), раскладка плиткой; ошибки — понятные
const g65 = lutGrid(65), L65 = { n: 65, d: new Float32Array(65 ** 3 * 3).map((_, i) => ((i * 7919) % 65536) / 65535) }, B = lutBytes(L65);
const at = (r, g, b, k) => { const x = (b % g65.cols) * 65 + r, y = Math.floor(b / g65.cols) * 65 + g, o = (y * g65.W + x) * 4 + k; return (B[o] * 256 + B[g65.W * (g65.H / 2) * 4 + o]) / 65535; };
const tile = [[0, 0, 0, 0], [64, 3, 40, 2], [5, 64, 64, 1]].every(([r, g, b, k]) => Math.abs(at(r, g, b, k) - L65.d[((b * 65 + g) * 65 + r) * 3 + k]) < 1e-6);
const err = (s) => { try { parseCube(s); return ""; } catch (e) { return e.message; } };
const ok4 = g65.W <= 4096 && g65.H <= 4096 && tile && /1D/.test(err("LUT_1D_SIZE 2\n0 0 0\n1 1 1\n")) && /не 3D/.test(err("3DMESH\nMesh 4 10\n0 64 128\n"));
console.log((ok4 ? "  ✓ " : "  ✗ ") + `65³ — текстура ${g65.W}×${g65.H} (предел iPad 4096), плитка верна; 1D и .3dl — понятная ошибка`);
process.exit(ok && ok2 && ok3 && ok4 ? 0 : 1);
