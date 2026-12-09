// Встроенные приёмы графики (библиотека «Графика»): данные — элементы, анимации и схема полей (см. insertComp в scene.mjs).
// Времена — секунды от появления приёма; вставка привязывает их к слову или клипу под линией. Длина по умолчанию — 3 с.
const T = (t) => ({ t });
const life = (a, b) => ({ from: T(a), ...(b != null ? { to: T(b) } : {}) });
const an = (id, target, prop, from, to, at, dur, ease, more = {}) => ({ id, target, prop, ...(from != null ? { from } : {}), to, at: T(at), dur, ease, ...more });

export const SCENE_LIB = [
  { id: "card-shine", name: "Карточка со шторкой", group: "Карточки",
    schema: [{ key: "title", label: "Текст", type: "text", set: [["tx", "text"]], def: "Заголовок карточки" },
      { key: "bg", label: "Цвет карточки", type: "color", set: [["bg", "fill"]], def: "#15151f" },
      { key: "color", label: "Цвет текста", type: "color", set: [["tx", "color"]], def: "#ffffff" }],
    elements: [
      { id: "card", kind: "group", life: life(0, 3), box: { x: 0.5, y: 0.2, w: 0.84, h: 0.11 }, style: { overflow: "hidden", radius: 0.03 } },
      { id: "bg", parent: "card", kind: "shape", box: { x: 0.42, y: 0.055, w: 0.84, h: 0.11 }, style: { fill: "#15151f", radius: 0.03 } },
      { id: "tx", parent: "card", kind: "text", box: { x: 0.42, y: 0.055, w: 0.76, h: 0.09 }, style: { text: "Заголовок карточки", size: 0.06, color: "#ffffff", ls: 0.02 } },
      { id: "shine", parent: "card", kind: "shape", box: { x: -0.2, y: 0.055, w: 0.1, h: 0.3 }, style: { rot: 20, fill: { type: "linear", angle: 90, stops: [[0, "rgba(255,255,255,0)"], [0.5, "rgba(255,255,255,0.5)"], [1, "rgba(255,255,255,0)"]] } } }],
    anims: [an("a1", "card", "clip.r", 1, 0, 0, 0.5, "power3.out"), an("a2", "shine", "x", -0.2, 1.05, 0.6, 0.8, "power1.inOut"), an("a3", "card", "opacity", null, 0, 2.7, 0.3, "power1.in")] },

  { id: "card-blinds", name: "Карточка жалюзи", group: "Карточки",
    schema: [{ key: "title", label: "Текст", type: "text", set: [["tx", "text"]], def: "Главная мысль" },
      { key: "bg", label: "Цвет полос", type: "color", set: [0, 1, 2, 3, 4, 5].map((i) => ["s" + i, "fill"]), def: "#ffd60a" },
      { key: "color", label: "Цвет текста", type: "color", set: [["tx", "color"]], def: "#111111" }],
    elements: [
      { id: "card", kind: "group", life: life(0, 3), box: { x: 0.5, y: 0.3, w: 0.84, h: 0.12 } },
      ...[0, 1, 2, 3, 4, 5].map((i) => ({ id: "s" + i, parent: "card", kind: "shape", box: { x: 0.42, y: (i + 0.5) * 0.02, w: 0.84, h: 0.0225 }, style: { fill: "#ffd60a" } })),
      { id: "tx", parent: "card", kind: "text", box: { x: 0.42, y: 0.06, w: 0.78, h: 0.1 }, style: { text: "Главная мысль", size: 0.065, color: "#111111" } }],
    anims: [...[0, 1, 2, 3, 4, 5].map((i) => an("b" + i, "s" + i, "sy", 0, 1, i * 0.05, 0.3, "power2.out")), an("t1", "tx", "opacity", 0, 1, 0.35, 0.3, "none"),
      ...[0, 1, 2, 3, 4, 5].map((i) => an("c" + i, "s" + i, "sy", null, 0, 2.6 + i * 0.03, 0.25, "power2.in")), an("t2", "tx", "opacity", null, 0, 2.6, 0.2, "none")] },

  { id: "ken-burns", name: "Фото с наездом", group: "Кадр",
    schema: [{ key: "img", label: "Картинка", type: "image", set: [["pic", "src"]], def: "" }, { key: "radius", label: "Скругление", type: "number", set: [["frame", "radius"]], def: 0.03, min: 0, max: 0.2 }],
    elements: [
      { id: "frame", kind: "group", life: life(0, 4), box: { x: 0.5, y: 0.4, w: 0.84, h: 0.26 }, style: { overflow: "hidden", radius: 0.03 } },
      { id: "pic", parent: "frame", kind: "image", box: { x: 0.42, y: 0.13, w: 0.84, h: 0.26 }, style: { src: "", fit: "cover" } }],
    anims: [an("k1", "pic", "iscale", 1, 1.2, 0, 4, "none"), an("k2", "pic", "ix", 0.03, -0.03, 0, 4, "sine.inOut"), an("k3", "frame", "clip.b", 1, 0, 0, 0.45, "power3.out")] },

  { id: "ring-word", name: "Обводка вокруг слова", group: "Акценты",
    schema: [{ key: "word", label: "Слово", type: "text", set: [["w", "text"]], def: "главное" },
      { key: "ring", label: "Цвет обводки", type: "color", set: [["ring", "strokeColor"]], def: "#ff3b30" },
      { key: "color", label: "Цвет слова", type: "color", set: [["w", "color"]], def: "#ffffff" }],
    elements: [
      { id: "g", kind: "group", life: life(0, 3), box: { x: 0.5, y: 0.6, w: 0.6, h: 0.09 } },
      { id: "w", parent: "g", kind: "text", box: { x: 0.3, y: 0.045, w: 0.6, h: 0.07 }, style: { text: "главное", size: 0.07, color: "#ffffff", shadow: { x: 0, y: 0.004, blur: 0.008, color: "rgba(0,0,0,0.7)" } } },
      { id: "ring", parent: "g", kind: "shape", box: { x: 0.3, y: 0.045, w: 0.58, h: 0.085 }, style: { shape: "ellipse", fill: null, stroke: 0.007, strokeColor: "#ff3b30", rot: -3 } }],
    anims: [an("r1", "w", "scale", 0.6, 1, 0, 0.35, "back.out(2)"), an("r2", "ring", "draw", 0, 1, 0.25, 0.6, "power2.inOut")] },

  { id: "checklist", name: "Список с галочками", group: "Списки",
    schema: [1, 2, 3].map((i) => ({ key: "item" + i, label: "Пункт " + i, type: "text", set: [["li" + i, "text"]], def: ["Первый пункт", "Второй пункт", "Третий пункт"][i - 1] }))
      .concat([{ key: "check", label: "Цвет галочек", type: "color", set: [1, 2, 3].map((i) => ["ck" + i, "strokeColor"]), def: "#34c759" }]),
    elements: [{ id: "list", kind: "group", life: life(0, 3.5), box: { x: 0.5, y: 0.72, w: 0.84, h: 0.2 } },
      ...[1, 2, 3].flatMap((i) => [
        { id: "ck" + i, parent: "list", kind: "shape", life: life(0.35 * (i - 1)), box: { x: 0.05, y: (i - 0.5) * 0.065, w: 0.07, h: 0.04 }, style: { shape: "check", fill: null, stroke: 0.012, strokeColor: "#34c759" } },
        { id: "li" + i, parent: "list", kind: "text", life: life(0.35 * (i - 1) + 0.1), box: { x: 0.12, y: (i - 0.5) * 0.065, w: 0.7, h: 0.05, ax: 0 }, style: { text: ["Первый пункт", "Второй пункт", "Третий пункт"][i - 1], size: 0.05, color: "#ffffff", align: "left" } }])],
    anims: [1, 2, 3].flatMap((i) => [an("d" + i, "ck" + i, "draw", 0, 1, 0.35 * (i - 1), 0.3, "power1.out"),
      an("x" + i, "li" + i, "x", 0.18, 0.12, 0.35 * (i - 1) + 0.1, 0.35, "power3.out"), an("o" + i, "li" + i, "opacity", 0, 1, 0.35 * (i - 1) + 0.1, 0.25, "none")]) },

  { id: "plate", name: "Текст на плашке", group: "Текст",
    schema: [{ key: "text", label: "Текст", type: "text", set: [["tx", "text"]], def: "Текст на плашке" },
      { key: "bg", label: "Цвет плашки", type: "color", set: [["bg", "fill"]], def: "#ffffff" },
      { key: "color", label: "Цвет текста", type: "color", set: [["tx", "color"]], def: "#111111" }],
    elements: [{ id: "g", kind: "group", life: life(0, 3), box: { x: 0.5, y: 0.7, w: 0.7, h: 0.07 } },
      { id: "bg", parent: "g", kind: "shape", box: { x: 0.35, y: 0.035, w: 0.7, h: 0.07 }, style: { fill: "#ffffff", radius: 0.02 } },
      { id: "tx", parent: "g", kind: "text", box: { x: 0.35, y: 0.035, w: 0.66, h: 0.06 }, style: { text: "Текст на плашке", size: 0.055, color: "#111111" } }],
    anims: [an("p1", "g", "scale", 0, 1, 0, 0.35, "back.out(1.7)"), an("p2", "g", "opacity", null, 0, 2.75, 0.25, "power1.in")] },

  { id: "blur-title", name: "Заголовок из размытия", group: "Текст",
    schema: [{ key: "text", label: "Текст", type: "text", set: [["tx", "text"]], def: "ЗАГОЛОВОК" }, { key: "color", label: "Цвет", type: "color", set: [["tx", "color"]], def: "#ffffff" }],
    elements: [{ id: "tx", kind: "text", life: life(0, 3), box: { x: 0.5, y: 0.45, w: 0.9, h: 0.1 }, style: { text: "ЗАГОЛОВОК", size: 0.11, color: "#ffffff", ls: 0.04, shadow: { x: 0, y: 0.005, blur: 0.012, color: "rgba(0,0,0,0.6)" } } }],
    anims: [an("u1", "tx", "blur", 0.03, 0, 0, 0.6, "power2.out"), an("u2", "tx", "scale", 1.25, 1, 0, 0.6, "power2.out"), an("u3", "tx", "opacity", 0, 1, 0, 0.3, "none"), an("u4", "tx", "opacity", null, 0, 2.7, 0.3, "power1.in")] },

  { id: "arrow", name: "Стрелка-указатель", group: "Акценты",
    schema: [{ key: "label", label: "Подпись", type: "text", set: [["tx", "text"]], def: "Смотрите сюда" }, { key: "color", label: "Цвет", type: "color", set: [["ar", "strokeColor"], ["tx", "color"]], def: "#ffd60a" }],
    elements: [{ id: "g", kind: "group", life: life(0, 3), box: { x: 0.5, y: 0.5, w: 0.6, h: 0.1 } },
      { id: "tx", parent: "g", kind: "text", box: { x: 0.3, y: 0.02, w: 0.6, h: 0.04 }, style: { text: "Смотрите сюда", size: 0.045, color: "#ffd60a" } },
      { id: "ar", parent: "g", kind: "shape", box: { x: 0.3, y: 0.07, w: 0.36, h: 0.05 }, style: { shape: "arrow", fill: null, stroke: 0.01, strokeColor: "#ffd60a" } }],
    anims: [an("w1", "ar", "draw", 0, 1, 0, 0.5, "power2.out"), an("w2", "tx", "opacity", 0, 1, 0.2, 0.3, "none"), an("w3", "ar", "x", null, 0.33, 0.6, 0.5, "sine.inOut", { repeat: -1, yoyo: true })] },
];
export const libGroups = (list) => [...new Set(list.map((c) => c.group || "Мои"))];
