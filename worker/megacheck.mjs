// Проверка загрузки в MEGA той же библиотекой, что у приложения (app/vendor/mega.mjs), и уборка нерасшифрованных файлов.
//   node worker/megacheck.mjs upload <папка MEGA> <out.json>   — тестовые файлы 1 КБ / 9 МБ / 41 МБ, так же кусками по 4 МБ, как cloud.js
//   node worker/megacheck.mjs scan <папка MEGA> [clean]        — сколько в папке файлов без имени (нерасшифрованных); clean — в Корзину MEGA
// Вход — MEGA_EMAIL / MEGA_PASSWORD из окружения. Имена файлов владельца в журнал не пишутся.
import crypto from "crypto";
import fs from "fs";
import { Storage } from "../app/vendor/mega.mjs";

const [, , cmd, path, arg] = process.argv;
const st = await new Storage({ email: process.env.MEGA_EMAIL, password: process.env.MEGA_PASSWORD, keepalive: false }).ready;
const folder = (p) => {
  let f = st.root;
  for (const part of p.split("/").filter(Boolean)) {
    const c = (f.children || []).find((x) => x.directory && x.name === part);
    if (!c) return null;
    f = c;
  }
  return f;
};

if (cmd === "upload") {
  let f = folder(path);
  if (!f) { const parent = folder(path.split("/").slice(0, -1).join("/")); f = await parent.mkdir(path.split("/").pop()); }
  const out = [];
  for (const size of [1024, 9 << 20, 41 << 20]) {
    const data = crypto.randomBytes(size), name = `проверка ${size}.bin`;
    const up = f.upload({ name, size });
    const fail = new Promise((_, rej) => up.on("error", rej));
    const CH = 4 << 20;
    const feed = (async () => {
      for (let o = 0; o < size; o += CH) { const buf = data.subarray(o, o + CH); if (!up.write(buf)) await new Promise((r) => up.once("drain", r)); }
      up.end();
      return up.complete;
    })();
    const file = await Promise.race([feed, fail]);
    out.push({ name, size, sha: crypto.createHash("sha256").update(data).digest("hex"), keyLen: file.key ? file.key.length : 0 });
    console.log(`  загружено ${size} байт: ключ ${file.key ? file.key.length : 0} байт, имя читается: ${file.name === name}`);
  }
  fs.writeFileSync(arg, JSON.stringify(out));
} else if (cmd === "scan") {
  const f = folder(path);
  if (!f) { console.log("  папки нет"); process.exit(0); }
  const bad = (f.children || []).filter((c) => !c.directory && !c.name);
  console.log(`  в папке файлов: ${(f.children || []).filter((c) => !c.directory).length}, нерасшифрованных: ${bad.length}` + (bad.length ? ` (размеры: ${bad.map((b) => Math.round(b.size / 1e6) + " МБ").join(", ")})` : ""));
  if (arg === "clean") for (const b of bad) { await b.delete(false); console.log("  ✓ нерасшифрованный файл — в Корзину MEGA"); }
}
process.exit(0);
