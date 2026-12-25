// LUT .cube: превью (app/js/cube.mjs) = сборщик (grade.py lut_apply). node tests/cubetest.mjs
import fs from "fs";
import { execFileSync } from "child_process";
import { parseCube, cubeAt } from "../app/js/cube.mjs";
const L = parseCube(fs.readFileSync("tests/warm.cube", "utf8"));
const pts = []; for (let i = 0; i < 300; i++) pts.push([(i * 37 % 101) / 100, (i * 53 % 103) / 102, (i * 71 % 97) / 96]);
const js = pts.map((c) => cubeAt(L, c));
const py = JSON.parse(execFileSync("python3", ["-c", `
import sys, json; sys.path.insert(0, '.'); import grade as G, numpy as np
p = np.array(json.loads(sys.argv[1]), np.float32); print(json.dumps(G.lut_apply(p, "tests/warm.cube").tolist()))`, JSON.stringify(pts)]).toString());
const d = Math.max(...js.flatMap((c, i) => c.map((v, j) => Math.abs(v - py[i][j]))));
const ok = d < 1e-5 && Math.abs(js[0][0] - Math.min(1, pts[0][0] * 1.1 + 0.03)) < 0.02;
console.log((ok ? "  ✓ " : "  ✗ ") + `LUT .cube: превью = сборщик (${d.toExponential(1)})`);
process.exit(ok ? 0 : 1);
