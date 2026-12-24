// «Ритм»: удары встроенных битов 100 и 120 уд/мин находятся с точностью ±30 мс. Запуск: node tests/beattest.mjs
import { execFileSync } from "child_process";
import { detectBeats } from "../app/js/beats.mjs";
let failed = 0;
for (const [f, bpm] of [["sfx15.m4a", 100], ["sfx16.m4a", 120]]) {
  const raw = execFileSync("ffmpeg", ["-v", "error", "-i", "app/sfx/" + f, "-ac", "1", "-ar", "44100", "-f", "f32le", "-"], { maxBuffer: 1e8 });
  const x = new Float32Array(raw.buffer, raw.byteOffset, raw.length / 4);
  const r = detectBeats(x, 44100), spb = 60 / bpm;
  const off = r.beats.map((b) => Math.abs(b - Math.round(b / spb) * spb));
  const good = off.filter((o) => o < 0.03).length / Math.max(1, r.beats.length);
  const ok = Math.abs(r.bpm - bpm) <= 2 && good > 0.9 && r.beats.length >= 28;
  console.log((ok ? "  ✓ " : "  ✗ ") + `ритм ${bpm}: найдено ${r.bpm} уд/мин, ${r.beats.length} ударов, в сетке ${Math.round(good * 100)} %`);
  if (!ok) failed++;
}
process.exit(failed ? 1 : 0);
