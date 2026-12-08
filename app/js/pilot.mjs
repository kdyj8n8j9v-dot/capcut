// «Помощник» (как Edit Pilot в CapCut): владелец пишет просьбу словами — Claude отвечает либо действиями,
// которые приложение само выполняет в проекте (одним шагом отмены), либо короткой инструкцией, где что нажать.
// Ключ Anthropic API хранится только на этом устройстве (localStorage), в проект, MEGA и GitHub не попадает.
// Модель видит краткую сводку проекта (длины клипов, тексты, эффекты) и список того, что умеет приложение.
import { settings } from "./store.js";

export const PILOT_MODEL = "claude-opus-5-5";
export const pilotKey = () => settings.get("aiKey") || "";
export const setPilotKey = (k) => settings.set("aiKey", k ? String(k).trim() : null);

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
  const key = pilotKey();
  if (!key) throw new Error("Нужен ключ Anthropic API — введите его ниже (хранится только на этом устройстве)");
  mod ||= await import("./vendor/anthropic.mjs");
  const Anthropic = mod.default;
  const client = new Anthropic({ apiKey: key, dangerouslyAllowBrowser: true, maxRetries: 2, timeout: 120_000 });
  const msgs = history.map((m) => ({ role: m.role, content: m.content }));
  msgs[msgs.length - 1] = { role: "user", content: "Проект сейчас:\n" + summary + "\n\nПросьба: " + msgs[msgs.length - 1].content };
  const r = await client.beta.messages.create({
    model: PILOT_MODEL, max_tokens: 16000,
    betas: ["server-side-fallback-2026-07-01"], fallbacks: "default",
    system: [{ type: "text", text: systemPrompt(lists), cache_control: { type: "ephemeral" } }],
    output_config: { effort: "medium", format: { type: "json_schema", schema: SCHEMA } },
    messages: msgs,
  });
  if (r.stop_reason === "refusal") throw new Error("Помощник отказался выполнить эту просьбу. Попробуйте сказать иначе.");
  const txt = r.content.filter((b) => b.type === "text").map((b) => b.text).join("");
  let out;
  try { out = JSON.parse(txt); } catch { throw new Error(r.stop_reason === "max_tokens" ? "Ответ получился слишком длинным — попросите проще" : "Помощник ответил непонятно — попробуйте ещё раз"); }
  return { say: String(out.say || ""), actions: Array.isArray(out.actions) ? out.actions.filter((a) => a && OPS[a.op]) : [] };
}
