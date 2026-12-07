// Ключи общих папок MEGA в новом виде (атрибут «^!keys»): библиотека megajs знает только старый вид, и без ключа
// общей папки файл, загруженный приложением, у второго участника папки — «нерасшифрованный» и не удаляется.
// Атрибут: [0x14][версия][12 байт IV][AES-128-GCM]; ключ — HKDF-SHA256 из мастер-ключа (info 0x01).
// Внутри — записи [тег 1 байт][длина 3 байта][значение]; тег 48 — ключи общих папок: [6 байт папка][16 байт ключ][1 байт доверие].
const b64 = (s) => { s = s.replace(/-/g, "+").replace(/_/g, "/"); while (s.length % 4) s += "="; return Uint8Array.from(atob(s), (c) => c.charCodeAt(0)); };
const h64 = (u) => btoa(String.fromCharCode(...u)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const req = (st, q) => new Promise((ok, no) => st.api.request(q, (e, r) => (e ? no(e) : ok(r))));

export async function shareKeysOf(st) {
  const sub = globalThis.crypto.subtle;
  let r; try { r = await req(st, { a: "uga", u: st.user, ua: "^!keys", v: 1 }); } catch { return {}; }
  const raw = b64(typeof r === "string" ? r : r.av);
  if (raw[0] !== 0x14) throw Error("ключи MEGA: незнакомый вид");
  const base = await sub.importKey("raw", new Uint8Array(st.key), "HKDF", false, ["deriveBits"]);
  const bits = await sub.deriveBits({ name: "HKDF", hash: "SHA-256", salt: new Uint8Array(0), info: new Uint8Array([1]) }, base, 128);
  const k = await sub.importKey("raw", bits, "AES-GCM", false, ["decrypt"]);
  const plain = new Uint8Array(await sub.decrypt({ name: "AES-GCM", iv: raw.slice(2, 14), tagLength: 128 }, k, raw.slice(14)));
  const out = {};
  for (let i = 0; i + 4 <= plain.length; ) {
    const tag = plain[i], len = (plain[i + 1] << 16) | (plain[i + 2] << 8) | plain[i + 3], v = plain.subarray(i + 4, i + 4 + len); i += 4 + len;
    if (tag === 48) for (let j = 0; j + 23 <= v.length; j += 23) out[h64(v.subarray(j, j + 6))] = v.slice(j + 6, j + 22);
  }
  return out;
}

// Дописать ключи общих папок в megajs: загрузка в общую папку пойдёт с ключом для участников (cr), их файлы станут читаемы.
export async function loadShareKeys(st) {
  const keys = await shareKeysOf(st);
  const B = (st.key && st.key.constructor) || Uint8Array;
  for (const [h, key] of Object.entries(keys)) if (!st.shareKeys[h]) st.shareKeys[h] = B.from ? B.from(key) : key;
  return Object.keys(keys).length;
}
