// Загрузчик MEGA на WebCrypto (app/js/megaup.mjs) против megajs: тот же шифр байт в байт, тот же ключ файла,
// megajs расшифровывает и проверяет MAC; MAC — ещё и независимым расчётом по MEGA SDK (node:crypto);
// продолжение после обрыва; «устаревший» адрес; замер скорости до/после.
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { megaUpload, macChunks, pieces, isStale } from "../app/js/megaup.mjs";
import * as mega from "../app/vendor/mega.mjs";

let bad = 0;
const ok = (c, m) => { console.log((c ? "  ✓ " : "  ✗ ") + m); if (!c) bad++; };
const eq = (a, b) => a.length === b.length && Buffer.compare(Buffer.from(a), Buffer.from(b)) === 0;
const b64 = (u) => Buffer.from(u).toString("base64");

// подставной сервер загрузки: собирает шифр по смещениям; когда пришло всё — отвечает ключом загрузки
function server(size, { failAt = -1, status = 0 } = {}) {
  const got = new Uint8Array(size), have = new Set(); let posts = 0, bytes = 0;
  return {
    got, have, get posts() { return posts; }, get bytes() { return bytes; },
    getUrl: async () => "https://up.example/u1",
    post: async (url, body) => {
      const off = +url.split("/").pop();
      if (posts++ === failAt) { if (status) throw Object.assign(new Error("HTTP " + status), { status }); throw new Error("связь пропала"); }
      await new Promise((r) => setTimeout(r, Math.random() * 3));
      got.set(body, off); have.add(off); bytes += body.length;
      const total = [...have].length && bytesIn();
      return total === size ? new TextEncoder().encode("HANDLE_" + size.toString(36).padEnd(20, "x")) : new Uint8Array(0);
    },
  };
  function bytesIn() { return bytes; }
}

// эталон megajs: шифр и ключ файла
async function megajs(key24, data) {
  const s = mega.encrypt(Buffer.from(key24)), parts = [];
  return new Promise((res, rej) => {
    s.on("data", (d) => parts.push(d)); s.on("error", rej);
    s.on("end", () => res({ cipher: Buffer.concat(parts), key: s.key }));
    s.end(Buffer.from(data));
  });
}
async function megajsDecrypt(key32, cipher) {
  const s = mega.decrypt(Buffer.from(key32)), parts = [];
  return new Promise((res, rej) => { s.on("data", (d) => parts.push(d)); s.on("error", rej); s.on("end", () => res(Buffer.concat(parts))); s.end(Buffer.from(cipher)); });
}
// независимый MAC по MEGA SDK (только куски с данными)
function sdkMac(k16, nonce, data) {
  const ecb = (b) => { const c = createCipheriv("aes-128-ecb", k16, null); c.setAutoPadding(false); return Buffer.concat([c.update(b), c.final()]); };
  const macs = macChunks(data.length).map(([a, b]) => {
    let m = Buffer.concat([nonce, nonce]);
    for (let i = a; i < b; i += 16) { const blk = Buffer.alloc(16); Buffer.from(data.subarray(i, Math.min(b, i + 16))).copy(blk); for (let j = 0; j < 16; j++) m[j] ^= blk[j]; m = ecb(m); }
    return m;
  });
  let m = Buffer.alloc(16);
  for (const c of macs) { for (let j = 0; j < 16; j++) m[j] ^= c[j]; m = ecb(m); }
  const out = Buffer.alloc(8); for (let i = 0; i < 4; i++) { out[i] = m[i] ^ m[i + 4]; out[4 + i] = m[8 + i] ^ m[12 + i]; }
  return out;
}
const boundary = (n) => macChunks(n).some(([, b]) => b === n) && macChunks(n).at(-1)[1] - macChunks(n).at(-1)[0] === Math.min(1 << 20, 131072 * macChunks(n).length);

console.log("megaup: загрузчик MEGA на WebCrypto");
ok(macChunks(5 << 20).map((c) => c[1]).slice(0, 9).join() === [131072, 393216, 786432, 1310720, 1966080, 2752512, 3670016, 4718592, 5242880].join(), "границы кусков MEGA 128 К…1 М");
ok(pieces(40 << 20).every((p, i, a) => i === a.length - 1 || p.end - p.start >= 8 << 20) && pieces(40 << 20).at(-1).end === 40 << 20, "HTTP-куски ≥ 8 МБ из целых кусков MEGA");

const sizes = [1, 15, 16, 17, 131072, 131077, 393216 + 33, 3 * 1048576 + 77, 4718592, 9 * 1048576 + 12345];
for (const size of sizes) {
  const data = randomBytes(size), k16 = randomBytes(16), nonce = randomBytes(8);
  const srv = server(size);
  const state = { size, want: 1 << 20, k: b64(k16), n: b64(nonce), url: await srv.getUrl(), done: {} };
  const r = await megaUpload({ blob: new Blob([data]), state, getUrl: srv.getUrl, post: srv.post, conc: 5 });
  const ref = await megajs(Buffer.concat([k16, nonce]), data);
  const mac = Buffer.from(r.key.subarray(24));
  const sameCipher = eq(srv.got, ref.cipher);
  const sdk = eq(mac, sdkMac(k16, nonce, data));
  if (boundary(size)) {
    // megajs на границе куска добавляет лишний пустой MAC (расходится с MEGA SDK/MEGAcmd) — сверяем с SDK
    ok(sameCipher && sdk, `${size} Б (ровно на границе куска): шифр = megajs, MAC = MEGA SDK`);
  } else {
    let dec = null; try { dec = await megajsDecrypt(r.key, srv.got); } catch (e) { dec = e; }
    ok(sameCipher && eq(r.key, ref.key) && sdk && dec instanceof Buffer && eq(dec, data), `${size} Б: шифр и ключ = megajs, MAC = SDK, megajs расшифровал с проверкой MAC`);
  }
}

// продолжение после обрыва: часть кусков прошла, загрузка упала; второй заход досылает только остальное
{
  const size = 12 * 1048576 + 999, data = randomBytes(size), blob = new Blob([data]);
  const srv = server(size, { failAt: 4 });
  let saved = null;
  const save = (s) => { saved = JSON.parse(JSON.stringify(s)); };
  let err = null;
  try { await megaUpload({ blob, save, getUrl: srv.getUrl, post: async (u, b) => { const r = await srv.post(u, b); return r; }, conc: 1, want: 1 << 20 }); } catch (e) { err = e; }
  // ошибка связи повторяется сама — для обрыва «закрыли приложение» прерываем сигналом
  const ac = new AbortController(); const srv2 = server(size); let n = 0, saved2 = null;
  try { await megaUpload({ blob, save: (s) => { saved2 = JSON.parse(JSON.stringify(s)); }, getUrl: srv2.getUrl, post: async (u, b) => { if (++n === 5) ac.abort(); return srv2.post(u, b); }, conc: 1, want: 1 << 20, signal: ac.signal }); } catch (e) { err = e; }
  const before = Object.keys(saved2.done).length, sentBefore = srv2.bytes;
  const r = await megaUpload({ blob, state: saved2, save: () => {}, getUrl: async () => { throw new Error("новый адрес не нужен"); }, post: srv2.post, conc: 5, want: 1 << 20 });
  const ref = await megajs(Buffer.concat([Buffer.from(saved2.k, "base64"), Buffer.from(saved2.n, "base64")]), data);
  ok(err && before >= 4 && srv2.bytes - sentBefore === size - sentBefore && eq(srv2.got, ref.cipher) && eq(r.key, ref.key), `обрыв после ${before} кусков → продолжение с места: дослано ${((size - sentBefore) / 1048576).toFixed(1)} МБ, файл = megajs`);
  ok(saved && Object.keys(saved.done).length > 0, "сбой связи повторяется сам (без потери принятого)");
}
// адрес устарел (403) — признак «начать заново»
{
  const size = 300000, srv = server(size, { failAt: 0, status: 403 });
  let e = null; try { await megaUpload({ blob: new Blob([randomBytes(size)]), getUrl: srv.getUrl, post: srv.post }); } catch (x) { e = x; }
  ok(e && isStale(e), "адрес не принят (403) → начать заново");
  ok(!isStale(Object.assign(new Error(), { mega: -3 })) && isStale(Object.assign(new Error(), { mega: -6 })), "−3 (занят) — повтор, −6 — заново");
}
// узел «p» (vendor putUploaded): ключ файла зашифрован главным ключом, имя — ключом файла, как у megajs upload()
{
  const master = randomBytes(16), key = randomBytes(32), hash = new TextEncoder().encode("H".repeat(27));
  const ecb = (b, dec) => { const c = (dec ? createDecipheriv : createCipheriv)("aes-128-ecb", master, null); c.setAutoPadding(false); return Buffer.concat([c.update(b), c.final()]); };
  let req = null;
  const fake = { nodeId: "FOLDER1", parent: null, storage: { aes: { encryptECB: (b) => { ecb(b).copy(b); return b; } }, shareKeys: {}, _importFile: (f) => f, emit() {} },
    api: { request: (r, cb) => { req = r; cb(null, { f: [{ h: "NEW" }] }); } } };
  const out = await mega.MutableFile.prototype.putUploaded.call(fake, { name: "Видео 1.mov" }, hash, key);
  const n = req.n[0], k = ecb(Buffer.from(n.k, "base64url"), true);
  const uk = Buffer.from(key.subarray(0, 16)); for (let i = 0; i < 16; i++) uk[i] ^= key[16 + i];
  const d = createDecipheriv("aes-128-cbc", uk, Buffer.alloc(16)); d.setAutoPadding(false);
  const at = Buffer.concat([d.update(Buffer.from(n.a, "base64url")), d.final()]).toString().replace(/\0+$/, "");
  ok(req.a === "p" && req.t === "FOLDER1" && eq(k, key) && at === 'MEGA{"n":"Видео 1.mov"}' && Buffer.from(n.h, "base64url").toString() === "H".repeat(27) && out.h === "NEW", "узел «p»: ключ файла и имя зашифрованы как у megajs");
}

// замер: megajs (AES на JS) против WebCrypto, 48 МБ
{
  const size = 48 << 20, data = randomBytes(size), k = randomBytes(24);
  let t = performance.now(); await megajs(k, data); const old = size / 1048576 / ((performance.now() - t) / 1000);
  const srv = server(size);
  t = performance.now(); await megaUpload({ blob: new Blob([data]), getUrl: srv.getUrl, post: async (u, b) => { srv.got.set(b, +u.split("/").pop()); srv.have.add(1); return u.endsWith("/" + pieces(size).at(-1).start) ? new Uint8Array(20).fill(65) : new Uint8Array(0); }, conc: 5 });
  const neu = size / 1048576 / ((performance.now() - t) / 1000);
  console.log(`  замер шифрования: megajs ${old.toFixed(1)} МБ/с → WebCrypto ${neu.toFixed(0)} МБ/с (×${(neu / old).toFixed(0)})`);
  ok(neu > old * 5, "WebCrypto быстрее megajs больше чем в 5 раз");
}
console.log(bad ? `megaup: ошибок ${bad}` : "megaup: всё сходится");
process.exit(bad ? 1 : 0);
