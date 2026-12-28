// Скачивание файла из MEGA: тот же протокол, что у megajs, но расшифровка — встроенным WebCrypto (AES-CTR нативно, в ~50 раз
// быстрее AES на JS и не занимает главный поток), HTTP-куски крупные (8 МБ из целых кусков MEGA) и идут параллельно.
// MAC проверяется как в MEGA SDK; файлы, загруженные megajs ровно по границе куска, — его вариантом (лишний пустой MAC в конце).
//
// Ключ файла (32 байта): (k ⊕ nonce‖mac) ‖ nonce(8) ‖ mac(8). Протокол: адрес «g» → GET адрес/начало-конец.
import { keys, ctrAt, chunkMacs, condense, macChunks, pieces } from "./megaup.mjs";

export function splitKey(key32) {
  const k = new Uint8Array(key32), k16 = new Uint8Array(16);
  for (let i = 0; i < 16; i++) k16[i] = k[i] ^ k[16 + i];
  return { k16, nonce: k.slice(16, 24), mac: k.slice(24, 32) };
}
const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);

// MAC файла по MAC кусков: как MEGA SDK, иначе — как megajs (на границе куска — ещё один «пустой» nonce‖nonce)
async function macOk(ks, nonce, macs, want, size) {
  if (same(await condense(ks, macs), want)) return true;
  const last = macChunks(size).at(-1);
  if (!last || last[1] - last[0] !== Math.min(1 << 20, 131072 * macChunks(size).length)) return false;
  const m2 = new Uint8Array(macs.length + 16); m2.set(macs); m2.set(nonce, macs.length); m2.set(nonce, macs.length + 8);
  return same(await condense(ks, m2), want);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Скачать и расшифровать. getUrl() → { url, size }; get(url, start, end) → Uint8Array шифра [start, end) (ошибка HTTP — исключение с .status);
// onBytes(n) — пришло ещё n байт (для хода). Возвращает Blob.
export async function megaDownload({ key, getUrl, get, onProgress, conc = 4, want = 8 << 20, verify = true, signal, type = "" }) {
  const { k16, nonce, mac } = splitKey(key), ks = await keys(k16);
  const { url, size } = await getUrl();
  if (!size) return new Blob([], { type });
  const chunks = macChunks(size), all = pieces(size, want), out = new Array(all.length), macs = new Uint8Array(chunks.length * 16);
  let got = 0, next = 0, failed = null;
  const worker = async () => {
    while (!failed && next < all.length) {
      if (signal?.aborted) throw new Error("Скачивание остановлено");
      const p = all[next++];
      let cipher;
      for (let t = 0; ; t++) {
        try { cipher = await get(url, p.start, p.end, (n) => { got += n; onProgress?.(got / size); }); break; }
        catch (e) {
          if (e.status === 509 || e.status === 403 || e.status === 404 || t >= 5) throw e;
          await sleep(Math.min(16000, 500 * 2 ** t));   // связь пропала — повторить кусок
        }
      }
      if (cipher.length !== p.end - p.start) throw new Error("MEGA прислала кусок не той длины");
      const plain = await ctrAt(ks, nonce, p.start, cipher);
      if (verify) { const first = chunks.findIndex(([a]) => a === p.start); macs.set(await chunkMacs(ks, nonce, p.start, plain, chunks.slice(first, first + p.n)), first * 16); }
      out[p.i] = plain;
    }
  };
  await Promise.all(Array.from({ length: Math.min(conc, all.length) }, () => worker().catch((e) => { failed ||= e; })));
  if (failed) throw failed;
  if (verify && !(await macOk(ks, nonce, macs, mac, size))) throw new Error("Файл из MEGA повреждён (не сошлась проверка MAC) — скачайте ещё раз");
  onProgress?.(1);
  return new Blob(out, { type });
}

// для замеров и тестов: расшифровать шифр в памяти (как будто скачан)
export async function megaDownloadBytes(key, cipher, opt = {}) {
  return megaDownload({ key, getUrl: async () => ({ url: "mem", size: cipher.length }), get: async (u, a, b) => cipher.subarray(a, b), ...opt });
}
