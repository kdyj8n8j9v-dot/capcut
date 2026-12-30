// Маска человека для превью (файл .pm от worker/person.py, уменьшенный): кадры по номеру, распаковка по требованию.
// peek(i) — сразу (если уже распакован) холст с прозрачностью = доля человека; иначе null и распаковка в фоне (onReady).
export function parsePM(buf, onReady) {
  const b = new Uint8Array(buf), dv = new DataView(buf);
  let e = 4; while (b[e] !== 10) e++;
  const head = JSON.parse(new TextDecoder().decode(b.subarray(4, e)));
  const n = dv.getUint32(e + 1, true), base = e + 5 + 8 * n;
  const tab = (i) => [dv.getUint32(e + 5 + 8 * i, true), dv.getUint32(e + 9 + 8 * i, true)];
  const cache = new Map(), pending = new Set();
  async function inflate(i) {
    const [o, len] = tab(i);
    if (!len) return null;
    const ds = new Blob([b.subarray(base + o, base + o + len)]).stream().pipeThrough(new DecompressionStream("deflate"));
    const raw = new Uint8Array(await new Response(ds).arrayBuffer());
    const cv = document.createElement("canvas"); cv.width = head.w; cv.height = head.h;
    const g = cv.getContext("2d"), img = g.createImageData(head.w, head.h);
    for (let k = 0, j = 3; k < raw.length; k++, j += 4) { img.data[j - 3] = img.data[j - 2] = img.data[j - 1] = 255; img.data[j] = raw[k]; }
    g.putImageData(img, 0, 0);
    return cv;
  }
  return {
    fps: head.fps, w: head.w, h: head.h, n, ranges: head.ranges || [],
    index: (ts) => Math.round(ts * head.fps),
    peek(i) {
      if (i < 0 || i >= n) return null;
      if (cache.has(i)) return cache.get(i);
      if (!pending.has(i)) {
        pending.add(i);
        inflate(i).then((cv) => { cache.set(i, cv); if (cache.size > 90) cache.delete(cache.keys().next().value); pending.delete(i); onReady && onReady(); }).catch(() => pending.delete(i));
        for (let k = 1; k <= 6; k++) if (i + k < n && !cache.has(i + k) && !pending.has(i + k)) { pending.add(i + k); inflate(i + k).then((cv) => { cache.set(i + k, cv); pending.delete(i + k); }).catch(() => pending.delete(i + k)); }   // наперёд — для воспроизведения
      }
      for (let k = 1; k < 4; k++) if (cache.has(i - k)) return cache.get(i - k);   // пока распаковывается — соседний
      return null;
    },
  };
}
// «Размыть фон» включён (что-то из размытия, затемнения, обесцвечивания) — у превью, задания и панели одно правило
export const pbgOn = (b) => !!b && ((b.blur || 0) > 0 || (b.dim || 0) > 0 || (b.desat || 0) > 0);
// «Выровнять свет» (worker/light.py): множители R, G, B в секунду исходника ts — линейно между замерами, у краёв — крайний;
// k — сила (0…1). render.py light_gain — та же формула.
export function lightAt(L, ts, k = 1) {
  if (!L || !L.g || !L.g.length) return null;
  const q = Math.min(L.g.length - 1, Math.max(0, (ts - (L.t0 || 0)) * L.fps)), i = Math.floor(q), j = Math.min(L.g.length - 1, i + 1), f = q - i;
  return [0, 1, 2].map((c) => 1 + ((L.g[i][c] * (1 - f) + L.g[j][c] * f) - 1) * k);
}
