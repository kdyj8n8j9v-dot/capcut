// Миниатюры MEGA: атрибут файла «0» — миниатюра ~120 px, «1» — превью до 1000 px (JPEG). Их делают приложения MEGA
// при загрузке фото и видео. Как в MEGA SDK (fileattributefetch.cpp): «ufa» → адрес, POST 8-байтного хеша →
// [хеш 8][длина 4 LE][данные], данные — AES-CBC с нулевым вектором ключом файла (две половины ключа через XOR).
// WebCrypto знает CBC только с дополнением PKCS7: дописываем блок, который расшифруется в полное дополнение и снимется.
const b64 = (s) => { s = s.replace(/-/g, "+").replace(/_/g, "/").replace(/,/g, ""); return Uint8Array.from(atob(s + "===".slice((s.length + 3) % 4)), (c) => c.charCodeAt(0)); };
// fa = "924:0*hash/924:1*hash" → hash нужного вида или null
export function attrHash(fa, type) {
  const m = String(fa || "").split("/").map((x) => x.split(":").pop()).find((x) => x.startsWith(type + "*"));
  return m ? m.slice(2) : null;
}
export function fileKey16(key) { const k = new Uint8Array(16); for (let i = 0; i < 16; i++) k[i] = key[i] ^ (key.length >= 32 ? key[i + 16] : 0); return k; }
export async function cbcZeroDecrypt(k16, data) {
  const n = data.length - (data.length % 16); if (!n) return new Uint8Array(0);
  const ck = await crypto.subtle.importKey("raw", k16, "AES-CBC", false, ["encrypt", "decrypt"]);
  // блок дополнения: E(последний блок шифра XOR 0x10…) — его расшифровка даст шестнадцать 0x10
  const pad = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-CBC", iv: data.slice(n - 16, n) }, ck, new Uint8Array(0)));
  const all = new Uint8Array(n + 16); all.set(data.subarray(0, n)); all.set(pad.subarray(0, 16), n);
  return new Uint8Array(await crypto.subtle.decrypt({ name: "AES-CBC", iv: new Uint8Array(16) }, ck, all));
}
// Blob картинки (image/jpeg) или null, если у файла нет такого атрибута
export async function fetchAttr(st, node, type = 0) {
  const h = attrHash(node && node.fa, type); if (!h || !node.key) return null;
  const r = await st.api.request({ a: "ufa", fah: h, ssl: 2, r: 1 });
  const url = r && r.p; if (!url) return null;
  const buf = new Uint8Array(await (await fetch(url, { method: "POST", body: b64(h) })).arrayBuffer());
  if (buf.length < 12) return null;
  const len = new DataView(buf.buffer, buf.byteOffset + 8, 4).getUint32(0, true);
  const plain = await cbcZeroDecrypt(fileKey16(node.key), buf.subarray(12, 12 + len));
  return new Blob([plain], { type: "image/jpeg" });   // хвост из нулей после JPEG картинке не мешает
}
