// MEGA прямо из браузера (библиотека megajs). Вход хранится только на устройстве: ключ сеанса, без пароля.
import { settings } from "./store.js";

export const PATHS = { in: "Исходники", out: "10 бит", studio: "10 бит/.studio", jobs: "10 бит/.studio/jobs", projects: "10 бит/.studio/projects", inbox: "10 бит/.studio/from-chat", media: "10 бит/.studio/media", lib: "10 бит/.studio/lib", toChat: "10 бит/.studio/to-chat", pack: "Для монтажа ПАК" };
const norm = (s) => (s || "").normalize("NFC");
let st = null, opening = null;
const lib = () => import("../vendor/mega.mjs");
const keys = () => import("./megakeys.mjs");
const sync = () => import("./megasync.mjs");
// перечитать дерево и догнать его изменениями (браузеру MEGA отдаёт дерево из кэша — см. megasync.mjs)
async function fresh(s) { s.files = {}; await s.reload(true); await (await sync()).catchUp(s); }

function explain(e) {
  const m = String(e && e.message || e);
  if (/^MEGA|^Нет связи|^Вход в MEGA/.test(m)) return m;
  if (/-9\b|ENOENT/.test(m)) return "Неверная почта или пароль MEGA.";
  if (/-26\b|EMFAREQUIRED/.test(m)) return "MFA";
  if (/-15\b|ESID/.test(m)) return "Вход в MEGA устарел — войдите заново в «Настройках».";
  if (/Failed to fetch|NetworkError|Load failed/i.test(m)) return "Нет связи с MEGA. Проверьте интернет.";
  return "MEGA: " + m;
}

// megajs без постоянной связи не узнаёт о своих же удалениях: убираем узел из дерева сами (список сразу без него)
const upQueue = new Map();
function detach(n) { const p = n.parent; if (p && p.children) p.children = p.children.filter((c) => c !== n); n.parent = null; }

const real = {
  signedIn: () => !!settings.get("mega"),
  account: () => settings.get("mega")?.email || "",
  async login(email, password, code) {
    const { Storage } = await lib();
    try {
      const s = new Storage({ email, password, secondFactorCode: code || undefined, keepalive: false });
      await s.ready;
      // ключи общих папок нового вида — иначе загруженное у второго участника папки «нерасшифрованное»
      await (await keys()).loadShareKeys(s);
      await fresh(s);
      const j = s.toJSON();
      // пароль не сохраняем: только ключ сеанса
      settings.set("mega", { email, key: j.key, sid: j.sid, name: j.name, user: j.user });
      st = s; opening = null;
    } catch (e) { throw new Error(explain(e)); }
  },
  logout() { settings.set("mega", null); try { st && st.close(); } catch {} st = null; opening = null; },
  async open() {
    if (st) return st;
    const j = settings.get("mega");
    if (!j) throw new Error("Сначала войдите в MEGA в «Настройках».");
    return opening ||= (async () => {
      const { Storage } = await lib();
      try {
        const s = Storage.fromJSON({ key: j.key, sid: j.sid, name: j.name, user: j.user, options: { keepalive: false } });
        await (await keys()).loadShareKeys(s);
        await fresh(s);
        return (st = s);
      } catch (e) { opening = null; throw new Error(explain(e)); }
    })();
  },
  // лёгкое обновление: только изменения с прошлого раза (один короткий запрос «sc», без всего дерева) —
  // для частых проверок (проект от чата «Монтаж», другое устройство). Не вышло — полное перечитывание.
  async update() {
    if (!st) return this.open();
    const s = st;
    return (s._upd ||= (async () => {
      try { await (await sync()).catchUp(s); } catch { try { await fresh(s); } catch (e) { throw new Error(explain(e)); } }
    })().finally(() => { s._upd = null; }));
  },
  // дерево заново: иначе megajs оставляет в списке удалённые и не видит переименованные
  async refresh() { if (st) { try { await fresh(st); } catch (e) { throw new Error(explain(e)); } } else await this.open(); },
  async folder(path, create) {
    const s = await this.open();
    let f = s.root;
    for (const part of path.split("/").filter(Boolean)) {
      let n = (f.children || []).find((c) => c.directory && norm(c.name) === norm(part))
        || (f.children || []).find((c) => c.directory && norm(c.name).toLowerCase() === norm(part).toLowerCase());
      if (!n) { if (!create) return null; n = await f.mkdir(part); }
      f = n;
    }
    return f;
  },
  // файлы папки: [{ name, size, ts, dir }]
  async list(path) {
    const f = await this.folder(path);
    if (!f) return null;
    return (f.children || []).map((c) => Object.defineProperty({ name: norm(c.name), size: c.size || 0, ts: c.timestamp || 0, dir: !!c.directory }, "_n", { value: c }));
  },
  // папка для обзора (футажи): подпапки и файлы; th — хеш миниатюры MEGA (у файлов, загруженных приложениями MEGA)
  async browse(path) {
    const f = await this.folder(path);
    if (!f) return null;
    const { attrHash } = await import("./megathumb.mjs");
    return (f.children || []).map((c) => Object.defineProperty({ name: norm(c.name), size: c.size || 0, ts: c.timestamp || 0, dir: !!c.directory,
      ...(c.fa && attrHash(c.fa, 0) ? { th: attrHash(c.fa, 0) } : {}) }, "_n", { value: c }));
  },
  // миниатюра (type 0) или превью (1) файла — Blob JPEG или null
  async thumb(path, name, type = 0) {
    const n = await this.node(path, name); if (!n || !n.fa) return null;
    return (await import("./megathumb.mjs")).fetchAttr(await this.open(), n, type);
  },
  // копия файла в другую папку на сервере MEGA (без скачивания): тот же файл, то же имя
  async copy(path, name, to) {
    const n = await this.node(path, name); if (!n) throw new Error("В MEGA нет файла: " + name);
    const dst = await this.folder(to, true);
    try { await n.copyTo(dst); } catch (e) { throw new Error(explain(e)); }
    await this.update().catch(() => {});
  },
  // все файлы папки и её подпапок, подходящие под образец: [{ name, path, size }] (path — папка файла)
  async find(path, re) {
    const root = await this.folder(path), out = [], { attrHash } = await import("./megathumb.mjs");
    const walk = (f, p) => { for (const c of f.children || []) { if (c.directory) walk(c, p + "/" + norm(c.name)); else if (re.test(c.name || "")) out.push({ name: norm(c.name), path: p, size: c.size || 0, ...(c.fa && attrHash(c.fa, 0) ? { th: attrHash(c.fa, 0) } : {}) }); } };
    if (root) walk(root, path);
    return out;
  },
  async node(path, name) {
    const f = await this.folder(path);
    // одноимённых может быть несколько (старые копии) — берём самый свежий
    return f && (f.children || []).filter((c) => !c.directory && norm(c.name) === norm(name)).sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0))[0] || null;
  },
  // расшифровка — WebCrypto (app/js/megadown.mjs: в ~50 раз быстрее megajs, куски по 8 МБ параллельно, MAC проверяется); megajs — запасной путь
  async download(path, name, onProgress) {
    const n = await this.node(path, name);
    if (!n) throw new Error("В MEGA нет файла: " + name);
    if (n.key && globalThis.crypto?.subtle && n.api) {
      const { megaDownload } = await import("./megadown.mjs");
      const req = { a: "g", g: 1, ssl: 2 };
      if (n.nodeId) req.n = n.nodeId; else if (Array.isArray(n.downloadId)) { req._querystring = { n: n.downloadId[0] }; req.n = n.downloadId[1]; } else req.p = n.downloadId;
      const getUrl = () => new Promise((res, rej) => n.api.request(req, (e, r) => e ? rej(new Error(explain(e))) : typeof r?.g !== "string" || !r.g.startsWith("http") ? rej(new Error("MEGA не дала адрес скачивания (слишком часто?) — попробуйте ещё раз")) : res({ url: r.g, size: r.s })));
      const get = async (url, a, b, onBytes) => {
        const r = await fetch(url + "/" + a + "-" + (b - 1));
        if (r.status !== 200) { const e = new Error(r.status === 509 ? "MEGA: исчерпан лимит скачивания, подождите" : "MEGA: ответ " + r.status); e.status = r.status; throw e; }
        if (!r.body?.getReader) { const u = new Uint8Array(await r.arrayBuffer()); onBytes(u.length); return u; }
        const out = new Uint8Array(b - a), rd = r.body.getReader(); let at = 0;
        for (;;) { const { done, value } = await rd.read(); if (done) break; if (at + value.length > out.length) throw new Error("MEGA прислала лишнее"); out.set(value, at); at += value.length; onBytes(value.length); }
        return at === out.length ? out : out.subarray(0, at);
      };
      try { return await megaDownload({ key: n.key, getUrl, get, onProgress }); }
      catch (e) { if (/MAC/.test(e.message) || e.status === 509) throw e; console.warn("скачивание WebCrypto:", e.message, "— megajs"); }
    }
    return new Promise((res, rej) => {
      const parts = []; let got = 0;
      const s = n.download({});
      s.on("data", (d) => { parts.push(new Uint8Array(d)); got += d.length; onProgress && onProgress(got / (n.size || 1)); });
      s.on("end", () => res(new Blob(parts)));
      s.on("error", (e) => rej(new Error(explain(e))));
    });
  },
  // одна запись в один файл за раз: две быстрые подряд иначе не видят друг друга и оставляют в MEGA два файла с одним именем
  // opts: { state, save, signal } — продолжить загрузку с прошлого раза и сохранять ход (app/js/megaup.mjs)
  upload(path, name, blob, onProgress, opts) {
    const k = path + "/" + norm(name), prev = upQueue.get(k) || Promise.resolve();
    const run = prev.catch(() => {}).then(() => this.upload0(path, name, blob, onProgress, opts));
    upQueue.set(k, run); run.finally(() => { if (upQueue.get(k) === run) upQueue.delete(k); }).catch(() => {});
    return run;
  },
  // шифрование — WebCrypto (быстро, не тормозит интерфейс), куски крупные и параллельно; узел — кодом megajs
  async upload0(path, name, blob, onProgress, opts = {}) {
    const s = await this.open(), f = await this.folder(path, true);
    const olds = (f.children || []).filter((c) => !c.directory && norm(c.name) === norm(name));   // все прежние с этим именем (и накопившиеся копии)
    const { megaUpload, isStale } = await import("./megaup.mjs");
    const getUrl = () => new Promise((res, rej) => s.api.request({ a: "u", ssl: 2, s: blob.size, ms: 0, r: 0, e: 0, v: 2 }, (e, r) => e ? rej(new Error(explain(e))) : res(r.p)));
    const post = async (url, body) => {
      const r = await fetch(url, { method: "POST", body, signal: opts.signal });
      if (r.status !== 200) { const e = new Error("MEGA: ответ " + r.status); e.status = r.status; throw e; }
      return new Uint8Array(await r.arrayBuffer());
    };
    const prog = (p) => onProgress && onProgress(p * 0.98);
    let res;
    try {
      if (!blob.size) throw Object.assign(new Error("пусто"), { empty: true });
      try { res = await megaUpload({ blob, state: opts.state, save: opts.save, getUrl, post, onProgress: prog, signal: opts.signal }); }
      catch (e) { if (!opts.state || !isStale(e)) throw e; res = await megaUpload({ blob, save: opts.save, getUrl, post, onProgress: prog, signal: opts.signal }); }   // адрес прошлого раза устарел — заново
    } catch (e) {
      if (!e.empty) throw new Error(explain(e));
      await new Promise((ok, no) => f.upload({ name, size: 0 }, new Uint8Array(0), (er) => er ? no(new Error(explain(er))) : ok()));   // пустой файл — как раньше
      res = null;
    }
    if (res) { try { await f.putUploaded({ name }, res.hash, res.key); } catch (e) { throw new Error(explain(e)); } }
    for (const o of olds) { try { await o.delete(true); detach(o); } catch {} }
    onProgress && onProgress(1);
  },
  async rename(path, name, to) { const n = await this.node(path, name); if (!n) throw new Error("В MEGA нет файла: " + name); try { await n.rename(to); } catch (e) { throw new Error(explain(e)); } },
  async removeNode(f) { const n = f && f._n; if (n) { await n.delete(true); detach(n); } },
  async remove(path, name) { const n = await this.node(path, name); if (n) { await n.delete(true); detach(n); } },
  // в Корзину MEGA (можно вернуть из приложения MEGA), а не навсегда
  async trash(path, name) { const n = await this.node(path, name); if (n) { await n.delete(false); detach(n); } },
  async putText(path, name, text) { await this.upload(path, name, new Blob([text])); },
  async getText(path, name) { return (await this.download(path, name)).text(); },
};

// для автопроверок: страница может подставить свою «MEGA» (tests/)
export const cloud = window.__fakeCloud || real;
