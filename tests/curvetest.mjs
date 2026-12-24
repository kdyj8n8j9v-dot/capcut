// Кривые и колёса цвета: превью (app/js/curves.mjs) = сборщик (grade.py) по таблицам и по цвету точек. node tests/curvetest.mjs
import { execFileSync } from "child_process";
import { curveTable, applyWheelsCurves } from "../app/js/curves.mjs";
const G = { curves: { l: [[0, 0.05], [0.3, 0.22], [0.7, 0.8], [1, 0.97]], r: [[0, 0], [0.5, 0.56], [1, 1]], b: [[0.2, 0.1], [1, 1]] },
  wheels: { lift: [0.1, -0.2, 0.05], gamma: [-0.3, 0.1, 0.1], gain: [0.2, 0.3, -0.1] } };
const pts = []; for (let i = 0; i < 200; i++) pts.push([(i * 37 % 101) / 100, (i * 53 % 103) / 102, (i * 71 % 97) / 96]);
const js = { tables: ["l", "r", "g", "b"].map((k) => [...curveTable(G.curves[k])]), cols: pts.map((c) => applyWheelsCurves(c, G)) };
const py = JSON.parse(execFileSync("python3", ["-c", `
import sys, json; sys.path.insert(0, '.'); import grade as G, numpy as np
g = json.loads(sys.argv[1]); p = np.array(json.loads(sys.argv[2]), np.float32)
print(json.dumps({"tables": [G.curve_table((g["curves"]).get(k)).tolist() for k in "lrgb"], "cols": G.wheels_curves(p, g).tolist()}))`, JSON.stringify(G), JSON.stringify(pts)]).toString());
const dt = Math.max(...js.tables.flatMap((t, i) => t.map((v, j) => Math.abs(v - py.tables[i][j]))));
const dc = Math.max(...js.cols.flatMap((c, i) => c.map((v, j) => Math.abs(v - py.cols[i][j]))));
const ok = dt < 2e-5 && dc < 2e-4;
console.log((ok ? "  ✓ " : "  ✗ ") + `кривые и колёса: превью = сборщик (таблицы ${dt.toExponential(1)}, цвет ${dc.toExponential(1)})`);
process.exit(ok ? 0 : 1);
