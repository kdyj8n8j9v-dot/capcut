// Кривые сцены = кривые GSAP 3 (эталон снят с настоящего gsap 3.12.5 в tests/gsap-ease.json) — node tests/easetest.mjs
import { readFileSync } from "node:fs";
import { easeFn } from "../app/js/scene.mjs";
const ref = JSON.parse(readFileSync(new URL("./gsap-ease.json", import.meta.url)));
let bad = 0;
for (const [name, vals] of Object.entries(ref.v)) {
  const f = easeFn(name), err = Math.max(...ref.ps.map((p, i) => Math.abs(f(p) - vals[i])));
  if (err > 1e-6) { bad++; console.log("FAIL " + name + " — расхождение " + err.toExponential(2)); }
}
console.log(bad ? "кривые: ошибок " + bad : "кривые: все " + Object.keys(ref.v).length + " = GSAP");
process.exit(bad ? 1 : 0);
