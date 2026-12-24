// «Ритм» (как в CapCut): удары музыки — для прилипания клипов и объектов. Огибающая начала нот (рост энергии
// по полосам частот) → темп автокорреляцией (70…180 уд/мин) → сетка ударов с лучшей фазой → каждый удар
// подтянут к ближайшему пику огибающей (±60 мс). Секунды — время файла звука.
export function detectBeats(x, sr) {
  const hop = Math.round(sr / 100), win = hop * 2, n = Math.floor((x.length - win) / hop);   // кадры по 10 мс
  if (n < 200) return { bpm: 0, beats: [] };
  // энергия низа (удары) и всей полосы: низ — сглаженный сигнал, верх — остаток
  const lo = new Float32Array(n), hi = new Float32Array(n);
  let a = 0; const k = 1 - Math.exp(-2 * Math.PI * 150 / sr);
  for (let f = 0, i = 0; f < n; f++) {
    let el = 0, eh = 0;
    for (const e = f * hop + win; i < e && i < x.length; i++) { a += k * (x[i] - a); el += a * a; eh += (x[i] - a) ** 2; }
    lo[f] = Math.log1p(1000 * el / hop); hi[f] = Math.log1p(1000 * eh / hop);
    i = (f + 1) * hop;
  }
  const on = new Float32Array(n);
  for (let f = 1; f < n; f++) on[f] = Math.max(0, lo[f] - lo[f - 1]) * 1.5 + Math.max(0, hi[f] - hi[f - 1]);
  // вычесть местное среднее (0,5 с) — остаются всплески
  const m = new Float32Array(n); let s = 0;
  for (let f = 0; f < n; f++) { s += on[f]; if (f >= 50) s -= on[f - 50]; m[f] = s / Math.min(f + 1, 50); }
  for (let f = 0; f < n; f++) on[f] = Math.max(0, on[f] - m[f]);
  // темп: автокорреляция, предпочтение около 120 уд/мин (лог-нормальный вес, как у классических трекеров)
  let best = 0, lag = 50;
  for (let L = 33; L <= 86; L++) {   // 180…70 уд/мин
    let c = 0; for (let f = L; f < n; f++) c += on[f] * on[f - L];
    c *= Math.exp(-0.5 * (Math.log2(6000 / L / 120) / 0.9) ** 2);
    if (c > best) { best = c; lag = L; }
  }
  // уточнить период до долей кадра: лучшая сетка на всей длине
  let per = lag, phase = 0, top = -1;
  for (let p = lag - 0.9; p <= lag + 0.9; p += 0.05) for (let ph = 0; ph < p; ph += 1) {
    let c = 0; for (let f = ph; f < n; f += p) c += on[Math.round(f)] || 0;
    if (c > top) { top = c; per = p; phase = ph; }
  }
  const beats = [];
  for (let f = phase; f < n; f += per) {
    let bi = Math.round(f), bv = on[bi] || 0;
    for (let j = Math.max(0, Math.round(f) - 6); j <= Math.min(n - 1, Math.round(f) + 6); j++) if (on[j] > bv) { bv = on[j]; bi = j; }
    beats.push(+((bi * hop + win / 2) / sr).toFixed(3));
  }
  return { bpm: Math.round(6000 / per), beats };
}
