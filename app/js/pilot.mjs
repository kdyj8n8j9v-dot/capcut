// «Помощник» (как Edit Pilot в CapCut): владелец пишет просьбу словами — модель отвечает либо действиями,
// которые приложение само выполняет в проекте (одним шагом отмены), либо короткой инструкцией, где что нажать.
// Кто отвечает (PROVIDERS): Groq и Gemini — бесплатно (ключ без карты), Claude — платно. Ключи хранятся только на этом
// устройстве (localStorage), в проект, MEGA и GitHub не попадают.
// Модель видит краткую сводку проекта (длины клипов, тексты, эффекты) и список того, что умеет приложение.
import { settings } from "./store.js";

export const PILOT_MODEL = "claude-opus-5-5";
// [id, название, где взять ключ, начало ключа, модель]
export const PROVIDERS = [
  ["groq", "Groq — бесплатно", "console.groq.com → API Keys (бесплатно, без карты; до 1000 вопросов в день)", "gsk_", "openai/gpt-oss-120b"],
  ["gemini", "Gemini — бесплатно", "aistudio.google.com → Get API key (бесплатно, без карты)", "AIza", "gemini-flash-latest"],
  ["claude", "Claude — платно", "platform.claude.com → API keys (оплата по использованию)", "sk-ant-", PILOT_MODEL],
];
export const pilotProvider = () => settings.get("aiProvider") || "groq";
export const setPilotProvider = (p) => settings.set("aiProvider", p);
const keys = () => { const k = settings.get("aiKeys") || {}; const old = settings.get("aiKey"); if (old && !k.claude) k.claude = old; return k; };
export const pilotKey = (p = pilotProvider()) => keys()[p] || "";
export const setPilotKey = (k, p = pilotProvider()) => { const all = keys(); if (k) all[p] = String(k).trim(); else delete all[p]; settings.set("aiKeys", all); if (p === "claude") settings.set("aiKey", null); };

// что приложение умеет делать само: op и его поля (null — не нужно)
export const OPS = {
  seek: "перейти к секунде start",
  effect: "эффект name (id из списка эффектов) с start по end секунд",
  text: "титр text с start по end",
  look: "цвет всего ролика: пресет name (id из списка), value — сила 0…1.5",
  cut_pauses: "убрать паузы и тишину по речи",
  subtitles: "создать субтитры по речи; name — стиль из списка (или null)",
  subs_style: "стиль субтитров name из списка",
  speed: "скорость клипа index (с 1) = value (0.1…10)",
  transition: "переход name после клипа index (с 1)",
  split: "разрезать клип в секунде start",
  delete_clip: "удалить клип index (с 1)",
  volume: "громкость клипа index (с 1) = value (0…2)",
  mask: "маска формы name с start по end",
  zoom: "плавный наезд всего ролика: от start до end, увеличение value (1.05…2)",
  open: "открыть вкладку name, чтобы показать, где это делается",
};
export const PANELS = ["quick", "subs", "text", "sound", "fx", "mask", "color", "speed", "frame", "stab", "cvol", "overlay"];

const SCHEMA = {
  type: "object", additionalProperties: false, required: ["say", "actions"],
  properties: {
    say: { type: "string", description: "Коротко по-русски: что сделано, или пошаговая инструкция, если сделать само приложение не может" },
    actions: { type: "array", items: { type: "object", additionalProperties: false, required: ["op", "start", "end", "value", "name", "text", "index"],
      properties: { op: { type: "string", enum: Object.keys(OPS) }, start: { type: ["number", "null"] }, end: { type: ["number", "null"] }, value: { type: ["number", "null"] },
        name: { type: ["string", "null"] }, text: { type: ["string", "null"] }, index: { type: ["integer", "null"] } } } },
  },
};

// постоянная часть (кэшируется): что за приложение, что умеет, какие есть пресеты
export function systemPrompt(lists) {
  return [
    "Ты — помощник монтажа в приложении на iPad, похожем на CapCut (раскладка: слева сверху настройки, слева снизу дорожка, справа видео).",
    "Владелец пишет просьбу. Если её можно выполнить действиями из списка — верни их в actions (по порядку) и в say коротко скажи, что сделано.",
    "Если нельзя (нет такого действия, нужно выбрать файл, нужен вкус владельца) — actions пусто или только open, а в say дай короткую инструкцию: какая вкладка внизу, что нажать.",
    "Не придумывай id: бери только из списков. Время — в секундах ролика. Отвечай по-русски, коротко, без markdown.",
    "Действия (op → смысл):", ...Object.entries(OPS).map(([k, v]) => `- ${k}: ${v}`),
    "Вкладки для open: " + PANELS.join(", "),
    "Эффекты (id — название): " + lists.effects.map(([k, n]) => `${k} — ${n}`).join("; "),
    "Варианты эффектов: id эффекта + «.hi» (сильно), «.lo» (слабо), «.fast» (быстро), «.x2» (дважды), «.soft» (мягко) — если есть в списке вариантов: " + lists.variants.join(", "),
    "Цвет (id — название): " + lists.looks.map(([k, n]) => `${k} — ${n}`).join("; "),
    "Переходы: " + lists.transitions.map(([k, n]) => `${k} — ${n}`).join("; "),
    "Стили субтитров: " + lists.subs.join(", "),
    "Формы маски: " + lists.masks.map(([k, n]) => `${k} — ${n}`).join("; "),
    "Подсказки по приложению: ключи (◆) — кнопки у ▶; у ключа есть «Разгон» и «Торможение»; «За человеком» — в наложении; стабилизация — у клипа; экспорт — кнопка вверху справа (сам не запускай).",
  ].join("\n");
}

let mod = null;
// history: [{ role: "user"|"assistant", content: string }]; summary — сводка проекта сейчас
export async function askPilot(history, summary, lists) {
  const prov = pilotProvider(), P = PROVIDERS.find((x) => x[0] === prov) || PROVIDERS[0], key = pilotKey(prov);
  if (!key) throw new Error("Нужен ключ " + P[1].split(" —")[0] + " — введите его ниже (хранится только на этом устройстве)");
  const msgs = history.map((m) => ({ role: m.role, content: m.content }));
  msgs[msgs.length - 1] = { role: "user", content: "Проект сейчас:\n" + summary + "\n\nПросьба: " + msgs[msgs.length - 1].content };
  const sys = systemPrompt(lists);
  let txt;
  if (prov === "claude") {
    mod ||= await import("./vendor/anthropic.mjs");
    const client = new mod.default({ apiKey: key, dangerouslyAllowBrowser: true, maxRetries: 2, timeout: 120_000 });
    const r = await client.beta.messages.create({
      model: PILOT_MODEL, max_tokens: 16000,
      betas: ["server-side-fallback-2026-07-01"], fallbacks: "default",
      system: [{ type: "text", text: sys, cache_control: { type: "ephemeral" } }],
      output_config: { effort: "medium", format: { type: "json_schema", schema: SCHEMA } },
      messages: msgs,
    });
    if (r.stop_reason === "refusal") throw new Error("Помощник отказался выполнить эту просьбу. Попробуйте сказать иначе.");
    txt = r.content.filter((b) => b.type === "text").map((b) => b.text).join("");
  } else if (prov === "groq") {   // бесплатно: OpenAI-совместимый ответ строго по схеме
    const r = await fetch("https://api.groq.com/openai/v1/chat/completions", { method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + key },
      body: JSON.stringify({ model: P[4], response_format: { type: "json_schema", json_schema: { name: "edit", strict: true, schema: SCHEMA } }, messages: [{ role: "system", content: sys }, ...msgs] }) });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(r.status === 401 ? "Ключ Groq не подошёл — проверьте его" : r.status === 429 ? "Groq: на сегодня вопросы закончились или слишком часто — подождите минуту" : "Groq: " + (d.error?.message || r.status));
    txt = d.choices?.[0]?.message?.content || "";
  } else {   // Gemini: бесплатно, ответ в JSON (схема — в подсказке)
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${P[4]}:generateContent?key=${encodeURIComponent(key)}`, { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ system_instruction: { parts: [{ text: sys + "\nОтвет — только JSON по схеме: " + JSON.stringify(SCHEMA) }] },
        contents: msgs.map((m) => ({ role: m.role === "assistant" ? "model" : "user", parts: [{ text: m.content }] })), generationConfig: { responseMimeType: "application/json" } }) });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(r.status === 400 || r.status === 403 ? "Ключ Gemini не подошёл — проверьте его" : r.status === 429 ? "Gemini: слишком часто — подождите минуту" : "Gemini: " + (d.error?.message || r.status));
    txt = (d.candidates?.[0]?.content?.parts || []).map((x) => x.text || "").join("");
  }
  let out;
  try { out = JSON.parse(txt); } catch { throw new Error("Помощник ответил непонятно — попробуйте ещё раз"); }
  return { say: String(out.say || ""), actions: Array.isArray(out.actions) ? out.actions.filter((a) => a && OPS[a.op]) : [] };
}
