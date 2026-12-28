// Загрузка файла в MEGA: тот же протокол, что у megajs и приложений MEGA, но шифрование — встроенным WebCrypto
// (AES-CTR и CBC-MAC нативно, вне цикла JS: в десятки раз быстрее и не тормозит интерфейс), HTTP-куски крупные
// и идут параллельно, а состояние сохраняется после каждого куска — загрузку можно продолжить после перезапуска.
//
// Протокол: адрес загрузки (запрос «u») → куски «POST адрес/смещение» (шифр AES-128-CTR, счётчик = nonce‖смещение/16)
// → ответ на последний кусок — ключ загрузки → узел «p» с ключом файла (делает cloud.js кодом megajs).
// MAC файла — как в MEGA SDK: CBC-MAC каждого куска MEGA (границы 128 К, 384 К, 768 К … +128 К до 1 М, дальше по 1 М;
// вектор = nonce‖nonce), затем CBC по MAC кусков с нулевым вектором и свёртка 16 → 8 байт.

const subtle = () => globalThis.crypto.subtle;
const K128 = 131072, M1 = 1048576;

// куски MEGA (для MAC): [[начало, конец], …]
export function macChunks(size) {
  const out = []; let p = 0, inc = K128;
  while (p < size) { const e = Math.min(size, p + inc); out.push([p, e]); p = e; if (inc < M1) inc += K128; }
  return out;
}
// HTTP-куски: целые куски MEGA, каждый не меньше want байт (последний — что осталось)
export function pieces(size, want = 8 << 20) {
  const out = []; let cur = null;
  for (const [a, b] of macChunks(size)) {
    if (!cur) cur = { start: a, end: b, n: 0 };
    cur.end = b; cur.n++;
    if (cur.end - cur.start >= want) { out.push(cur); cur = null; }
  }
  if (cur) out.push(cur);
  return out.map((p, i) => ({ ...p, i }));
}

const b64 = (u8) => btoa(String.fromCharCode(...u8));
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
export const enc64 = b64, dec64 = unb64;

export async function keys(k16) {
  return {
    ctr: await subtle().importKey("raw", k16, "AES-CTR", false, ["encrypt"]),
    cbc: await subtle().importKey("raw", k16, "AES-CBC", false, ["encrypt"]),
  };
}

// CBC-MAC каждого куска MEGA внутри открытого текста piece (с позиции start); для загрузки и для проверки скачанного
export async function chunkMacs(ks, nonce, start, plain, chunks) {
  const iv = new Uint8Array(16); iv.set(nonce, 0); iv.set(nonce, 8);
  const macs = new Uint8Array(chunks.length * 16);
  await Promise.all(chunks.map(async ([a, b], j) => {
    let d = plain.subarray(a - start, b - start);
    if (d.length % 16) { const p = new Uint8Array(Math.ceil(d.length / 16) * 16); p.set(d); d = p; }
    const c = new Uint8Array(await subtle().encrypt({ name: "AES-CBC", iv }, ks.cbc, d));   // + блок дополнения в конце
    macs.set(c.subarray(d.length - 16, d.length), j * 16);
  }));
  return macs;
}
// AES-CTR с позиции start (кратна 16): шифрует и расшифровывает одинаково
export async function ctrAt(ks, nonce, start, data) {
  const counter = new Uint8Array(16); counter.set(nonce, 0);
  const blk = start / 16;   // до 2^53 — хватает с запасом
  new DataView(counter.buffer).setUint32(8, Math.floor(blk / 2 ** 32)); new DataView(counter.buffer).setUint32(12, blk >>> 0);
  return new Uint8Array(await subtle().encrypt({ name: "AES-CTR", counter, length: 64 }, ks.ctr, data));
}
// зашифровать кусок файла с позиции start (кратна 16): шифр и MAC каждого куска MEGA внутри
export async function encryptPiece(ks, nonce, start, plain, chunks) {
  const [cipher, macs] = await Promise.all([ctrAt(ks, nonce, start, plain), chunkMacs(ks, nonce, start, plain, chunks)]);
  return { cipher, macs };
}

// MAC файла из MAC кусков (по порядку) → 8 байт
export async function condense(ks, macs) {
  const c = new Uint8Array(await subtle().encrypt({ name: "AES-CBC", iv: new Uint8Array(16) }, ks.cbc, macs));
  const m = c.subarray(macs.length - 16, macs.length), out = new Uint8Array(8);
  for (let i = 0; i < 4; i++) { out[i] = m[i] ^ m[i + 4]; out[4 + i] = m[8 + i] ^ m[12 + i]; }
  return out;
}
// ключ файла MEGA (32 байта): (ключ ⊕ nonce‖mac) ‖ nonce ‖ mac
export function fileKey(k16, nonce, mac) {
  const out = new Uint8Array(32); out.set(k16); out.set(nonce, 16); out.set(mac, 24);
  for (let i = 0; i < 16; i++) out[i] ^= out[16 + i];
  return out;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// ответ сервера на кусок: пусто — принят; короткое отрицательное число — ошибка MEGA; иначе — ключ загрузки (последний кусок)
function verdict(u8) {
  if (!u8.length) return null;
  if (u8.length < 8) { const n = Number(new TextDecoder().decode(u8)); if (n < 0) { const e = new Error("MEGA: ошибка " + n + " при загрузке"); e.mega = n; throw e; } }
  return u8;
}
// адрес загрузки больше не принимает куски — надо начать заново (новый адрес, новый ключ)
// (−3 «занят» и −4 «слишком часто» — просто повторить)
export const isStale = (e) => !!e && (!!e.stale || [403, 404, 410].includes(e.status) || (e.mega < 0 && e.mega !== -3 && e.mega !== -4));

// Загрузить blob. state (из прошлого раза) — продолжить; save(state) — вызывается после каждого принятого куска.
// getUrl() → адрес; post(адрес, тело) → Uint8Array ответа (ошибка HTTP — исключение с .status).
// Возвращает { hash, key } — ключ загрузки и ключ файла (32 байта) для узла «p».
export async function megaUpload({ blob, state, save, getUrl, post, onProgress, conc = 5, want = 8 << 20, signal }) {
  const size = blob.size;
  if (!size) throw new Error("Пустой файл");
  const fresh = !state || state.size !== size || !state.url;
  if (fresh) {
    const k = crypto.getRandomValues(new Uint8Array(16)), n = crypto.getRandomValues(new Uint8Array(8));
    state = { size, want, k: b64(k), n: b64(n), url: await getUrl(), done: {}, at: Date.now() };
    await save?.(state);
  }
  const k16 = unb64(state.k), nonce = unb64(state.n), ks = await keys(k16);
  const all = pieces(size, state.want), chunks = macChunks(size);
  const doneBytes = () => all.reduce((s, p) => s + (state.done[p.i] ? p.end - p.start : 0), 0);
  let sent = doneBytes(), handle = state.handle ? unb64(state.handle) : null;
  onProgress?.(sent / size);
  const todo = all.filter((p) => !state.done[p.i]);
  if (!todo.length && !handle) { const e = new Error("Загрузка не завершена на сервере"); e.stale = true; throw e; }
  let next = 0, failed = null;
  const worker = async () => {
    while (!failed && next < todo.length) {
      if (signal?.aborted) throw new Error("Загрузка остановлена");
      const p = todo[next++];
      const plain = new Uint8Array(await blob.slice(p.start, p.end).arrayBuffer());
      const first = chunks.findIndex(([a]) => a === p.start);
      const { cipher, macs } = await encryptPiece(ks, nonce, p.start, plain, chunks.slice(first, first + p.n));
      for (let t = 0; ; t++) {
        try {
          const h = verdict(await post(state.url + "/" + p.start, cipher));
          if (h) { handle = h; state.handle = b64(h); }
          break;
        } catch (e) {
          if (isStale(e) || t >= 5) throw e;
          await sleep(Math.min(16000, 500 * 2 ** t));   // связь пропала / сервер занят (-3) — повторить
        }
      }
      state.done[p.i] = b64(macs);
      sent += p.end - p.start; onProgress?.(sent / size);
      await save?.(state);
    }
  };
  await Promise.all(Array.from({ length: Math.min(conc, todo.length) }, () => worker().catch((e) => { failed ||= e; })));
  if (failed) throw failed;
  if (!handle) { const e = new Error("Сервер MEGA не вернул ключ загрузки"); e.stale = true; throw e; }
  const macs = new Uint8Array(chunks.length * 16);
  for (const p of all) macs.set(unb64(state.done[p.i]), chunks.findIndex(([a]) => a === p.start) * 16);
  const mac = await condense(ks, macs);
  return { hash: handle, key: fileKey(k16, nonce, mac), state };
}
