// Проверка загрузки в MEGA той же библиотекой, что у приложения (app/vendor/mega.mjs), и уборка нерасшифрованных файлов.
//   node worker/megacheck.mjs upload <папка MEGA> <out.json>   — тестовые файлы 1 КБ / 9 МБ / 41 МБ, так же кусками по 4 МБ, как cloud.js
//   node worker/megacheck.mjs all <«Исходники»> | repair  — безымянные узлы во всём хранилище | ключи своих файлов участникам общих папок
//   node worker/megacheck.mjs scan <папка MEGA> [clean]        — сколько в папке файлов без имени (нерасшифрованных); clean — в Корзину MEGA
// Вход — MEGA_EMAIL / MEGA_PASSWORD из окружения. Имена файлов владельца в журнал не пишутся.
import crypto from "crypto";
import fs from "fs";
import { Storage } from "../app/vendor/mega.mjs";

const [, , cmd, path, arg] = process.argv;
import { loadShareKeys, repairShares } from "../app/js/megakeys.mjs";
const st = await new Storage({ email: process.env.MEGA_EMAIL, password: process.env.MEGA_PASSWORD, keepalive: false }).ready;
// ключи общих папок нового вида, затем дерево заново (уже прочитанные узлы megajs не расшифровывает повторно)
const nKeys = await loadShareKeys(st);
if (nKeys) { st.files = {}; await st.reload(true); }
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
} else if (cmd === "all") {
  console.log(`  ключей общих папок (новый вид): ${nKeys}`);
  const raw0 = {}; const resp = await new Promise((ok, no) => st.api.request({ a: "f", c: 1 }, (e, r) => (e ? no(e) : ok(r))));
  for (const f of resp.f) raw0[f.h] = f.k || "";
  const shareUp = (c) => { for (let p = c.parent; p; p = p.parent) if (st.shareKeys[p.nodeId]) return p; return null; };
  // всё хранилище (и Корзина): узлы без имени — где лежат (только известные папки называются), размер, дата
  const known = new Set(["Исходники", "10 бит", ".studio", "media", "jobs", "projects", "from-chat", "Для монтажа ПАК"]);
  const say = (n) => (n && known.has(n) ? n : "…");
  let total = 0; const bad = [];
  const walk = (f, trail) => { for (const c of f.children || []) { total++; if (!c.name) bad.push({ c, trail }); if (c.directory) walk(c, trail.concat(say(c.name))); } };
  walk(st.root, ["Облако"]); if (st.trash) walk(st.trash, ["Корзина"]);
  console.log(`  узлов всего: ${total}, без имени: ${bad.length}`);
  const norm = (n) => (n || "").normalize("NFC").trim().toLowerCase();
  const tag = (n) => (n ? (norm(n.name) === "исходники" ? "похожа на «Исходники»" : say(n.name) + " #" + crypto.createHash("sha1").update(n.nodeId).digest("hex").slice(0, 4)) : "?");
  const keyInfo = (c) => { const raw = (raw0[c.nodeId] || ""); const ids = raw.split("/").map((p) => p.split(":")[0]); return `ключей ${ids.length}, свой: ${ids.includes(st.user)}, по общей папке: ${ids.some((i) => st.shareKeys[i])}, загрузил ${c.owner === st.user ? "сам владелец" : "другой пользователь"}`; };
  if (0) for (const { c } of bad) console.log(`  · папка ${tag(c.parent)} (в ней ${c.parent.children.length}), ${keyInfo(c)}, общая папка выше: ${!!shareUp(c)}`);
  for (const { c, trail } of bad) console.log(`  · ${c.directory ? "папка" : "файл"} в «${trail.join("/")}», ${Math.round(c.size / 1e5) / 10} МБ, ${new Date(c.timestamp * 1000).toISOString().slice(0, 10)}, ключ ${c.key ? c.key.length : 0} байт`);
  const out = (resp.s || []); const okH = new Set((resp.ok || []).map((x) => x.h));
  console.log(`  общих папок (исходящих): ${new Set(out.map((x) => x.h)).size}, ключей общих папок в старом виде: ${okH.size}, с ключом у библиотеки: ${Object.keys(st.shareKeys).length}`);
  const shTag = (n) => { for (let p = n; p; p = p.parent) { const o = out.filter((x) => x.h === p.nodeId); if (o.length) return `${p === n ? "сама" : "папка выше"} общая (${o.length} польз., доступ ${o.map((x) => x.r).join("/")}, старый ключ: ${okH.has(p.nodeId)})`; } return "не общая"; };
  const inF = folder(path); if (inF) console.log(`  «Исходники»: ${shTag(inF)}`);
  for (const p of new Set(bad.map((b) => b.c.parent))) console.log(`  папка ${tag(p)}: ${shTag(p)}`);
  const f = folder(path);
  if (f) for (const c of (f.children || []).filter((x) => !x.directory)) console.log(`  «Исходники»: файл ${Math.round(c.size / 1e5) / 10} МБ, ${new Date(c.timestamp * 1000).toISOString().slice(0, 10)}, имя читается: ${!!c.name}, ключ ${c.key ? c.key.length : 0} байт, владелец свой: ${c.owner === st.user}`);
  if (arg === "clean") for (const { c } of bad) { try { await c.delete(false); console.log("  ✓ в Корзину MEGA"); } catch (e) { console.log("  ✗ не удалилось: " + e.message); } }
} else if (cmd === "applist") {
  // тот же поиск папки, что в app/js/cloud.js (NFC, затем без учёта регистра), и та же проверка копий в «10 бит/.studio»
  const norm = (x) => (x || "").normalize("NFC");
  const find = (p) => { let f = st.root; for (const part of p.split("/").filter(Boolean)) { const ch = f.children || [];
    const n = ch.find((c) => c.directory && norm(c.name) === norm(part)) || ch.find((c) => c.directory && norm(c.name).toLowerCase() === norm(part).toLowerCase()); if (!n) return null; f = n; } return f; };
  const src = find(path), studio = find("10 бит/.studio");
  const prox = new Set((studio?.children || []).map((c) => norm(c.name)));
  const vids = (src?.children || []).filter((c) => !c.directory && /\.(mov|mp4|m4v|mkv|avi|mts|webm)$/i.test(c.name || ""));
  const hh = (x) => { let a = 7; for (const ch of String(x)) a = (a * 31 + ch.charCodeAt(0)) >>> 0; return a.toString(16).slice(-5); };
  console.log(`  папка найдена: ${!!src} [${src && hh(src.nodeId)}], всего узлов в ней: ${(src?.children || []).length}, видео: ${vids.length}; узлов в дереве: ${Object.keys(st.files).length}`);
  for (const c of src?.children || []) console.log(`    · [${hh(c.nodeId)}] ${Math.round(c.size / 1e6)} МБ ${new Date(c.timestamp * 1000).toISOString().slice(0, 16)}`);
  for (const c of vids) console.log(`  · ${Math.round(c.size / 1e6)} МБ, ${new Date(c.timestamp * 1000).toISOString().slice(0, 16)}, копия в .studio: ${prox.has(norm(c.name).replace(/\.[^.]+$/, "") + ".proxy.mp4")}`);
  for (const c of (src?.children || []).filter((c) => c.directory)) console.log(`  · подпапка (файлов ${(c.children || []).length})`);
} else if (cmd === "net") {
  // тот же запрос «что в папке» с тем же сеансом — по IPv4 и по IPv6 к каждому адресу API MEGA
  const dns = await import("dns"), https = await import("https");
  const host = "g.api.mega.co.nz", h0 = (() => { let f = st.root; for (const part of path.split("/").filter(Boolean)) f = (f.children || []).find((c) => c.directory && c.name === part); return f && f.nodeId; })();
  const ask = (ip, fam, extra = {}) => new Promise((ok) => {
    const body = JSON.stringify([{ a: "f", c: 1 }]);
    const req = https.request({ host: ip, servername: host, family: fam, path: `/cs?id=${Date.now() % 1e6}&sid=${st.sid}`, method: "POST", headers: { Host: host, "Content-Type": "application/json", "Content-Length": Buffer.byteLength(body), ...extra }, timeout: 30000 }, (r) => {
      let d = ""; r.on("data", (c) => (d += c)); r.on("end", () => { try { const x = JSON.parse(d)[0]; ok(typeof x === "number" ? "ошибка " + x : `${x.f.length} узлов, в «Исходниках» ${x.f.filter((n) => n.p === h0).length}`); } catch (e) { ok("не разобрать: " + d.slice(0, 60)); } }); });
    req.on("error", (e) => ok("нет связи: " + e.code)); req.on("timeout", () => { req.destroy(); ok("время вышло"); }); req.end(body);
  });
  const v4 = await dns.promises.resolve4(host).catch(() => []), v6 = await dns.promises.resolve6(host).catch(() => []);
  console.log(`  адресов IPv4: ${v4.length}, IPv6: ${v6.length}`);
  const UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";
  // как браузер: дерево (устаревшее) + догонка изменениями «sc» с его номера sn
  const post = async (url, body) => { const r = await fetch(url, { method: "POST", headers: { "User-Agent": UA, "Content-Type": "application/json" }, body }); return r.json(); };
  const tree = (await post(`https://${host}/cs?id=1&sid=${st.sid}`, JSON.stringify([{ a: "f", c: 1 }])))[0];
  const par = new Map(tree.f.map((n) => [n.h, n.p]));
  const count = () => [...par.values()].filter((p) => p === h0).length;
  console.log(`  браузер: дерево ${tree.f.length} узлов, в «Исходниках» ${count()}, sn ${tree.sn ? "есть" : "нет"}`);
  let sn = tree.sn, packs = 0;
  for (let i = 0; i < 30 && sn; i++) {
    const r = await post(`https://${host}/sc?sn=${sn}&ssl=1&sid=${st.sid}`, "");
    if (typeof r === "number") { console.log("  догонка: ошибка " + r); break; }
    for (const a of r.a || []) { packs++;
      if (a.a === "d") par.delete(a.n);
      if (a.a === "t") for (const n of (a.t && a.t.f) || []) par.set(n.h, n.p);
    }
    if (r.w || !(r.a || []).length) { sn = r.sn || sn; break; }
    sn = r.sn;
  }
  console.log(`  после догонки: изменений ${packs}, в «Исходниках» ${count()}`);
} else if (cmd === "folders") {
  // все папки, похожие на «Исходники» (любое написание), где они и сколько в них файлов (размеры, без имён)
  const norm = (n) => (n || "").normalize("NFC").trim().toLowerCase();
  const walk = (f, depth, where) => { for (const c of f.children || []) if (c.directory) {
    if (norm(c.name) === norm(path)) { const fl = (c.children || []).filter((x) => !x.directory);
      console.log(`  ${where}, глубина ${depth}, точное имя: ${c.name === path}, NFC: ${c.name === c.name.normalize("NFC")}, пробелы: ${c.name !== c.name.trim()}, общая: ${!!st.shareKeys[c.nodeId]}, файлов ${fl.length}: ${fl.map((x) => Math.round(x.size / 1e6) + " МБ").join(", ")}`); }
    walk(c, depth + 1, where); } };
  walk(st.root, 1, "Облако"); if (st.trash) walk(st.trash, 1, "Корзина");
  console.log(`  папок в корне: ${(st.root.children || []).filter((c) => c.directory).length}, входящих общих (mounts): ${(st.mounts || []).length}`);
  for (const m of st.mounts || []) if (m !== st.root && m !== st.trash && m !== st.inbox) walk(m, 1, "входящая общая");
} else if (cmd === "repair") {
  console.log(`  ключи своих файлов в общих папках переданы участникам: ${await repairShares(st)}`);
}
process.exit(0);
