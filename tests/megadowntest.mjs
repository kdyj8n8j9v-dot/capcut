// Скачиватель MEGA на WebCrypto (app/js/megadown.mjs) против megajs: файл, зашифрованный megajs, расшифровывается байт в байт,
// MAC проверяется (и вариант megajs на границе куска), порча — ошибка, обрыв куска — повтор; замер скорости. node tests/megadowntest.mjs
import { randomBytes } from "node:crypto";
import { megaDownload, megaDownloadBytes } from "../app/js/megadown.mjs";
import * as mega from "../app/vendor/mega.mjs";
let bad = 0;
const ok = (c, m) => { console.log((c ? "  ✓ " : "  ✗ ") + m); if (!c) bad++; };
const eq = (a, b) => a.length === b.length && Buffer.compare(Buffer.from(a), Buffer.from(b)) === 0;
const enc = (key24, data) => new Promise((res, rej) => { const s = mega.encrypt(Buffer.from(key24)), parts = [];
  s.on("data", (d) => parts.push(d)); s.on("error", rej); s.on("end", () => res({ cipher: new Uint8Array(Buffer.concat(parts)), key: new Uint8Array(s.key) })); s.end(Buffer.from(data)); });
const dec = (key, cipher) => new Promise((res, rej) => { const s = mega.decrypt(Buffer.from(key)), parts = []; s.on("data", (d) => parts.push(d)); s.on("error", rej); s.on("end", () => res(Buffer.concat(parts))); s.end(Buffer.from(cipher)); });
console.log("megadown: скачиватель MEGA на WebCrypto");
for (const size of [1, 15, 16, 17, 131072, 131077, 393216, 393216 + 33, 3 * 1048576 + 77, 4718592, 9 * 1048576 + 12345]) {
  const data = randomBytes(size), { cipher, key } = await enc(randomBytes(24), data);
  let b = null; try { b = new Uint8Array(await (await megaDownloadBytes(key, cipher, { want: 1 << 20 })).arrayBuffer()); } catch (e) { b = e; }
  ok(b instanceof Uint8Array && eq(b, data), `${size} Б: расшифровано = исходник, MAC сошёлся` + (b instanceof Error ? " — " + b.message : ""));
}
{ // порча байта — ошибка MAC; без проверки — расшифровывает
  const data = randomBytes(300000), { cipher, key } = await enc(randomBytes(24), data); cipher[123456] ^= 1;
  let e = null; try { await megaDownloadBytes(key, cipher); } catch (x) { e = x; }
  ok(e && /MAC/.test(e.message), "испорченный байт — «не сошлась проверка MAC»");
}
{ // обрыв куска — повтор; ход 0…1; куски параллельно
  const data = randomBytes(20 << 20), { cipher, key } = await enc(randomBytes(24), data);
  let calls = 0, fails = 0, last = 0, live = 0, maxLive = 0;
  const b = await megaDownload({ key, want: 4 << 20, getUrl: async () => ({ url: "x", size: cipher.length }),
    get: async (u, a, z, on) => { const n = ++calls; live++; maxLive = Math.max(maxLive, live); await new Promise((r) => setTimeout(r, 5)); live--;
      if (n === 2 && !fails++) throw new Error("связь пропала"); on(z - a); return cipher.subarray(a, z); }, onProgress: (p) => { last = p; } });
  const same = eq(new Uint8Array(await b.arrayBuffer()), data); if (!same || fails !== 1 || last !== 1) console.log(same, fails, last);
  ok(same && fails === 1 && last === 1 && maxLive > 1, `20 МБ: обрыв куска — повтор, ход до 1, ${maxLive} куска одновременно`);
  let t = performance.now(); await megaDownloadBytes(key, cipher); const wc = 20 / ((performance.now() - t) / 1000);
  t = performance.now(); await dec(key, cipher); const mj = 20 / ((performance.now() - t) / 1000);
  console.log(`  скорость расшифровки (узел): WebCrypto ${wc.toFixed(0)} МБ/с, megajs ${mj.toFixed(1)} МБ/с`);
}
console.log(bad ? `megadown: ошибок ${bad}` : "megadown: всё верно");
process.exit(bad ? 1 : 0);
