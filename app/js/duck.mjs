// Приглушение музыки под голос по словам (как у звукорежиссёра): окна речи из слов (паузы короче gap сливаются),
// внутри — тише на db дБ, вход — за att с, выход — за rel с. Тот же расчёт у сборщика (render.py duck_gain).
export const DUCK = { db: -12, att: 0.08, rel: 0.35, gap: 0.35 };
// words: [{ start, end }] во времени ролика → [[s, e], …]
export function speechSpans(words, gap = DUCK.gap) {
  const ws = [...words].filter((w) => w.end > w.start).sort((a, b) => a.start - b.start), out = [];
  for (const w of ws) { const l = out[out.length - 1]; if (l && w.start - l[1] < gap) l[1] = Math.max(l[1], w.end); else out.push([w.start, w.end]); }
  return out.map(([s, e]) => [Math.round(s * 1000) / 1000, Math.round(e * 1000) / 1000]);
}
// множитель громкости в момент t
export function duckGain(spans, t, db = DUCK.db, att = DUCK.att, rel = DUCK.rel) {
  let a = 0;
  for (const [s, e] of spans) {
    if (t < s - att) break;
    if (t > e + rel) continue;
    a = Math.max(a, Math.min(Math.min(1, Math.max(0, (t - (s - att)) / att)), Math.min(1, Math.max(0, (e + rel - t) / rel))));
  }
  return 1 - (1 - 10 ** (db / 20)) * a;
}
