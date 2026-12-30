// Подставные MEGA и GitHub для автопроверок приложения (без сети и без входа).
(() => {
  const files = {}, stamps = {};  // "папка/имя" → Blob; время записи
  let clock = 100;
  const log = [];
  const sample = fetch("/tests/sample.webm").then((r) => r.blob());
  const ready = (async () => {
    const b = await sample;
    files["Исходники/Съёмка 1.mov"] = new Blob([new Uint8Array(3e6)]);
    files["Исходники/Съёмка 2.mov"] = new Blob([new Uint8Array(5e6)]);
    files["10 бит/.studio/Съёмка 1.proxy.mp4"] = b;
    const cv = document.createElement("canvas"); cv.width = 300; cv.height = 200; const g = cv.getContext("2d");
    g.fillStyle = "#ff2d55"; g.beginPath(); g.ellipse(150, 100, 140, 90, 0, 0, 7); g.fill();
    files["Для монтажа ПАК/Стикеры/Звезда.png"] = await new Promise((r) => cv.toBlob(r, "image/png"));
    files["Для монтажа ПАК/Музыка/Спокойная.webm"] = b;
    files["Для монтажа ПАК/Футажи/Огонь/Искры.mp4"] = b;   // футажи по папкам (видео читается по содержимому)
    files["Для монтажа ПАК/Футажи/Дым.mov"] = b;
    files["Для монтажа ПАК/LUT/Тёплый.cube"] = await fetch("/tests/warm.cube").then((r) => r.blob());   // LUT цвета
    files["Для монтажа ПАК/LUT/Холодный.cube"] = await fetch("/tests/cool.cube").then((r) => r.blob());   // второй — для стопки LUT
    files["Для монтажа ПАК/Футажи/Огонь/Пламя.mp4"] = b;   // любой файл со звуком подходит для проверки
    files["Для монтажа ПАК/Шрифты/Мой шрифт.ttf"] = await fetch("/app/fonts/Caveat_700Bold.ttf").then((r) => r.blob());
    files["Для монтажа ПАК/Шрифты/Титры/Второй.otf"] = await fetch("/app/fonts/Oswald_600SemiBold.ttf").then((r) => r.blob());
    files["10 бит/.studio/lib/Плашка чата.json"] = new Blob([JSON.stringify({ v: 1, name: "Плашка чата", group: "Библиотека", schema: [{ key: "t", label: "Текст", type: "text", set: [["tx", "text"]], def: "Из чата" }],
      elements: [{ id: "g", kind: "group", life: { from: { t: 0 }, to: { t: 3 } }, box: { x: 0.5, y: 0.5, w: 0.6, h: 0.08 } }, { id: "bg", parent: "g", kind: "shape", box: { x: 0.3, y: 0.04, w: 0.6, h: 0.08 }, style: { fill: "#5e5ce6", radius: 0.02 } },
        { id: "tx", parent: "g", kind: "text", box: { x: 0.3, y: 0.04, w: 0.56, h: 0.06 }, style: { text: "Из чата", size: 0.05 } }, { id: "z", kind: "sparkle" }], anims: [] })]);   // своя библиотека приёмов (вид «sparkle» неизвестен — ⚠)
    files["10 бит/.studio/Съёмка 1.transcript.json"] = new Blob([JSON.stringify({ words: "Привет, это проверка субтитров. Каждое слово стоит на своём месте, и текст можно править!".split(" ").map((x, i) => ({ text: x, start: 0.3 + i * 0.5, end: 0.3 + i * 0.5 + 0.4 })) })]);
  })();
  const s = { get: (k) => JSON.parse(localStorage.getItem("studio." + k)), set: (k, v) => localStorage.setItem("studio." + k, JSON.stringify(v)) };
  window.__fakeLog = log; window.__fakeFiles = files; window.__fakeStamps = stamps;
  window.__fakeCloud = {
    signedIn: () => !!s.get("mega"), account: () => s.get("mega")?.email || "",
    async login(email, password) { if (password !== "верный") throw new Error("Неверная почта или пароль MEGA."); s.set("mega", { email }); },
    logout() { localStorage.removeItem("studio.mega"); },
    async open() {}, async refresh() { await ready; }, async update() { await ready; },
    async list(path) { await ready; const p = path + "/"; return Object.keys(files).filter((k) => k.startsWith(p) && !k.slice(p.length).includes("/")).map((k) => ({ name: k.slice(p.length), size: files[k].size, ts: stamps[k] || 1, dir: false })); },
    async find(path, re) { await ready; return Object.keys(files).filter((k) => k.startsWith(path + "/") && re.test(k)).map((k) => ({ name: k.split("/").pop(), path: k.split("/").slice(0, -1).join("/"), size: files[k].size })); },
    async browse(path) {
      await ready; const p = path ? path + "/" : "", seen = new Set(), out = [];
      for (const k of Object.keys(files)) {
        if (!k.startsWith(p)) continue;
        const rest = k.slice(p.length), i = rest.indexOf("/");
        if (i < 0) out.push({ name: rest, size: files[k].size, ts: stamps[k] || 1, dir: false, ...(/Искры|Дым/.test(rest) ? { th: "th:" + k } : {}) });
        else if (!seen.has(rest.slice(0, i))) { seen.add(rest.slice(0, i)); out.push({ name: rest.slice(0, i), size: 0, ts: 1, dir: true }); }
      }
      return out;
    },
    async thumb(path, name) {   // миниатюра MEGA: цветной квадрат с буквой
      if (!/Искры|Дым/.test(name)) return null;
      const c = document.createElement("canvas"); c.width = 120; c.height = 120; const g = c.getContext("2d");
      g.fillStyle = name.includes("Дым") ? "#8e8e93" : "#ff9500"; g.fillRect(0, 0, 120, 120); g.fillStyle = "#fff"; g.font = "60px sans-serif"; g.fillText(name[0], 40, 80);
      return new Promise((r) => c.toBlob(r, "image/jpeg"));
    },
    async copy(path, name, to) { await ready; const b = files[path + "/" + name]; if (!b) throw new Error("В MEGA нет файла: " + name); files[to + "/" + name] = b; stamps[to + "/" + name] = ++clock; log.push("copy " + path + "/" + name + " → " + to); },
    async download(path, name, onProgress) { await ready; const b = files[path + "/" + name]; if (!b) throw new Error("В MEGA нет файла: " + name); onProgress && onProgress(1); return b; },
    // загрузка по 10 кускам; opts.state/save — продолжение с места (как app/js/megaup.mjs); с какого куска начинали — в localStorage
    async upload(path, name, blob, onProgress, opts = {}) {
      const st = opts.state && opts.state.size === blob.size ? { ...opts.state } : { done: 0, size: blob.size };
      localStorage.setItem("fakeUpStarts", JSON.stringify([...(JSON.parse(localStorage.getItem("fakeUpStarts")) || []), name + "@" + st.done]));
      for (; st.done < 10; st.done++) { if (opts.signal?.aborted) throw new Error("Загрузка остановлена"); onProgress && onProgress(st.done / 10); await new Promise((r) => setTimeout(r, window.__fakeUpStep || 30)); await opts.save?.({ ...st, done: st.done + 1 }); }
      files[path + "/" + name] = blob; stamps[path + "/" + name] = ++clock; log.push("upload " + path + "/" + name);
    },
    async rename(path, name, to) { const b = files[path + "/" + name]; if (!b) throw new Error("В MEGA нет файла: " + name); delete files[path + "/" + name]; files[path + "/" + to] = b; stamps[path + "/" + to] = stamps[path + "/" + name]; log.push("rename " + name + " → " + to); },
    async remove(path, name) { delete files[path + "/" + name]; },
    async trash(path, name) { delete files[path + "/" + name]; log.push("trash " + path + "/" + name); },
    async putText(path, name, text) { files[path + "/" + name] = new Blob([text]); stamps[path + "/" + name] = ++clock; log.push("put " + path + "/" + name); },
    async getText(path, name) { return (await this.download(path, name)).text(); },
  };
  const runs = {};
  window.__fakeGithub = {
    has: () => !!s.get("gh"),
    async check() { if (s.get("gh") !== "github_pat_ok") throw new Error("GitHub не принял токен. Проверьте его в «Настройках»."); return true; },
    async dispatch(job, inputs) {
      log.push("dispatch " + job + " " + JSON.stringify(inputs)); runs[inputs.req] = { n: 0, job, inputs };
    },
    async state(req) {
      const r = runs[req]; if (!r) return { phase: "queued" };
      r.n++;
      if (r.n >= 3 && r.job === "proxy") files["10 бит/.studio/Съёмка 1.proxy.json"] = new Blob([JSON.stringify({ v: 2, fps: 60, srcFps: 60, vfr: false })]);   // копия обновлена до 60 к/с
      if (r.n >= 3 && r.job === "prepare") { files["10 бит/.studio/Съёмка 2.proxy.mp4"] = await sample; }
      if (r.n >= 3 && r.job === "motion") {   // движение камеры: дрожание по синусам, 20 с по 30 кадров
        const m = [...Array(600)].map((_, i) => [0.012 * Math.sin(i * 1.7), 0.009 * Math.cos(i * 2.3), 0.006 * Math.sin(i * 0.9), 0]);
        for (const f of Object.keys(files)) if (f.endsWith(".proxy.mp4")) files[f.replace(".proxy.mp4", ".motion.json")] = new Blob([JSON.stringify({ v: 2, fps: 30, w: 1080, h: 1920, m, q: m.map(() => 0.8), cuts: [] })]);
      }
      if (r.n >= 3 && r.job === "track" && !files["10 бит/.studio/jobs/" + req + ".track.json"]) {   // слежение: точка качается вокруг выбранной
        const j = JSON.parse(await files["10 бит/.studio/jobs/" + req + ".json"].text()), i0 = Math.round(j.t * 30);
        const p = [...Array(600)].map((_, i) => [j.x + 0.03 * Math.sin((i - i0) * 0.3), j.y + 0.02 * Math.cos((i - i0) * 0.4) - 0.02, 0, 0]);
        files["10 бит/.studio/jobs/" + req + ".track.json"] = new Blob([JSON.stringify({ v: 1, fps: 30, w: 1080, h: 1920, i0, p, ok: p.map(() => 1) })]);
      }
      if (r.n >= 3 && r.job === "person") {   // маска человека: эллипс в середине кадра, на все кадры (как worker/person.py, формат .pm)
        const j = JSON.parse(await files["10 бит/.studio/jobs/" + req + ".json"].text()), w = 36, h = 64, n = 600, m = new Uint8Array(w * h);
        for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) m[y * w + x] = ((x - w / 2) / (w * 0.07)) ** 2 + ((y - h * 0.4) / (h * 0.25)) ** 2 < 1 ? 255 : 0;
        const z = new Uint8Array(await new Response(new Blob([m]).stream().pipeThrough(new CompressionStream("deflate"))).arrayBuffer());
        const head = new TextEncoder().encode(JSON.stringify({ fps: 30, w, h, n, ranges: j.ranges }));
        const tab = new DataView(new ArrayBuffer(4 + 8 * n)); tab.setUint32(0, n, true); for (let i = 0; i < n; i++) { tab.setUint32(4 + 8 * i, 0, true); tab.setUint32(8 + 8 * i, z.length, true); }
        const pm = new Blob([new TextEncoder().encode("PM1\n"), head, new TextEncoder().encode("\n"), tab.buffer, z]);
        for (const f of Object.keys(files)) if (f.endsWith(".proxy.mp4")) files[f.replace(".proxy.mp4", ".person.lo.pm")] = pm;
      }
      if (r.n >= 3 && r.job === "inpaint" && !files["10 бит/.studio/jobs/" + req + ".erase.json"]) {   // «Убрать предмет»: зелёная заплатка с мягким краем там, где закрасили
        const j = JSON.parse(await files["10 бит/.studio/jobs/" + req + ".json"].text()), c = document.createElement("canvas"); c.width = 40; c.height = 30;
        const g = c.getContext("2d"), rg = g.createRadialGradient(20, 15, 2, 20, 15, 20); rg.addColorStop(0, "rgba(0,255,0,1)"); rg.addColorStop(0.7, "rgba(0,255,0,1)"); rg.addColorStop(1, "rgba(0,255,0,0)"); g.fillStyle = rg; g.fillRect(0, 0, 40, 30);
        files["10 бит/.studio/" + req + ".erase.png"] = await new Promise((res) => c.toBlob(res, "image/png"));
        files["10 бит/.studio/jobs/" + req + ".erase.json"] = new Blob([JSON.stringify({ x: 0.1, y: 0.1, w: 0.3, h: 0.2, pw: 40, ph: 30, t: j.t, moving: 0.004, model: "lama" })]);
      }
      if (r.n >= 3 && r.job === "light" && !files["10 бит/.studio/jobs/" + req + ".light.json"]) {   // «Выровнять свет»: на 3-й секунде кадр темнеет — поправка ×1,3
        files["10 бит/.studio/jobs/" + req + ".light.json"] = new Blob([JSON.stringify({ fps: 10, g: [...Array(100)].map((_, i) => (i >= 30 ? [1.3, 1.3, 1.25] : [1, 1, 1])) })]);
      }
      if (r.n >= 3 && r.job === "export") { const j = JSON.parse(await files["10 бит/.studio/jobs/" + req + ".json"].text()); files[j.deliver === "device" ? "10 бит/.studio/out/" + req + ".mov" : "10 бит/" + j.name + "-10bit.mov"] = new Blob([new Uint8Array(1000)]); }
      return { phase: ["queued", "setup", "work", "done"][Math.min(3, r.n)] };
    },
  };
})();
