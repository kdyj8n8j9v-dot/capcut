// Образец сцены: приёмы графики роликов чата «Монтаж» (без их текстов) — карточка со шторкой и бликом, Ken Burns в рамке
// с открытием «жалюзи», обводка-эллипс вокруг слова, список с галочками. Всё привязано к клипу c (сдвиг d — секунды от начала).
export function sceneSample(c, img) {
  const at = (d, edge) => ({ c, d, ...(edge ? { edge } : {}) });
  const E = [], A = [];
  const el = (o) => { E.push(o); return o.id; }, an = (o) => A.push({ id: "a" + A.length, ...o });
  // карточка: шторка слева направо, блик проходит по ней, в конце гаснет
  el({ id: "card", kind: "group", life: { from: at(0.3), to: at(-0.2, "end") }, box: { x: 0.5, y: 0.16, w: 0.84, h: 0.12 }, style: { overflow: "hidden", radius: 0.03 } });
  el({ id: "cardBg", parent: "card", kind: "shape", box: { x: 0.42, y: 0.06, w: 0.84, h: 0.12 }, style: { radius: 0.03, fill: { type: "linear", angle: 90, stops: [[0, "#0d0d14"], [1, "#2b2b52"]] } } });
  el({ id: "cardTx", parent: "card", kind: "text", box: { x: 0.42, y: 0.06, w: 0.76, h: 0.1 }, style: { text: "Заголовок карточки", size: 0.062, color: "#ffffff", ls: 0.02 } });
  el({ id: "shine", parent: "card", kind: "shape", box: { x: -0.2, y: 0.06, w: 0.12, h: 0.3 }, style: { rot: 20, fill: { type: "linear", angle: 90, stops: [[0, "rgba(255,255,255,0)"], [0.5, "rgba(255,255,255,0.55)"], [1, "rgba(255,255,255,0)"]] } } });
  an({ target: "card", prop: "clip.r", from: 1, to: 0, dur: 0.5, ease: "power3.out" });
  an({ target: "shine", prop: "x", from: -0.2, to: 1.05, at: at(1.0), dur: 0.8, ease: "power1.inOut" });
  an({ target: "card", prop: "opacity", to: 0, at: at(-0.5, "end"), dur: 0.3, ease: "power1.in" });
  // рамка с картинкой: медленный наезд внутри (Ken Burns), открывается жалюзи из 6 полос
  el({ id: "frame", kind: "group", life: { from: at(0.6) }, box: { x: 0.5, y: 0.41, w: 0.84, h: 0.22 }, style: { overflow: "hidden", radius: 0.025 } });
  el({ id: "pic", parent: "frame", kind: "image", box: { x: 0.42, y: 0.11, w: 0.84, h: 0.22 }, style: { src: img, fit: "cover" } });
  an({ target: "pic", prop: "iscale", from: 1, to: 1.25, at: at(0.6), dur: 5, ease: "none" });
  an({ target: "pic", prop: "ix", from: 0, to: -0.05, at: at(0.6), dur: 5, ease: "sine.inOut" });
  for (let i = 0; i < 6; i++) {
    el({ id: "blind" + i, parent: "frame", kind: "shape", box: { x: 0.42, y: (i + 0.5) * 0.22 / 6, w: 0.84, h: 0.22 / 6 + 0.002 }, style: { fill: "#0d0d14" } });
    an({ target: "blind" + i, prop: "sy", from: 1, to: 0, at: at(0.8 + i * 0.06), dur: 0.35, ease: "power2.in" });
  }
  // слово в обводке: эллипс «рисуется» рукой
  el({ id: "word", kind: "text", life: { from: at(1.6) }, box: { x: 0.5, y: 0.6, w: 0.6, h: 0.07 }, style: { text: "главное", size: 0.07, color: "#ffffff", shadow: { x: 0, y: 0.004, blur: 0.008, color: "rgba(0,0,0,.7)" } } });
  an({ target: "word", prop: "scale", from: 0.6, to: 1, dur: 0.35, ease: "back.out(2)" });
  el({ id: "ring", kind: "shape", life: { from: at(1.9) }, box: { x: 0.5, y: 0.6, w: 0.56, h: 0.085 }, style: { shape: "ellipse", fill: null, stroke: 0.007, strokeColor: "#ff3b30", rot: -3 } });
  an({ target: "ring", prop: "draw", from: 0, to: 1, dur: 0.6, ease: "power2.inOut" });
  // список: галочки рисуются по очереди, строки выезжают слева
  ["Первый пункт", "Второй пункт", "Третий пункт"].forEach((t, i) => {
    const y = 0.7 + i * 0.065, d = 2.4 + i * 0.35;
    el({ id: "ck" + i, kind: "shape", life: { from: at(d) }, box: { x: 0.17, y, w: 0.07, h: 0.04 }, style: { shape: "check", fill: null, stroke: 0.012, strokeColor: "#34c759" } });
    an({ target: "ck" + i, prop: "draw", from: 0, to: 1, dur: 0.3, ease: "power1.out" });
    el({ id: "li" + i, kind: "text", life: { from: at(d + 0.1) }, box: { x: 0.24, y, w: 0.6, h: 0.05, ax: 0 }, style: { text: t, size: 0.05, color: "#ffffff", align: "left" } });
    an({ target: "li" + i, prop: "x", from: 0.3, to: 0.24, dur: 0.35, ease: "power3.out" });
    an({ target: "li" + i, prop: "opacity", from: 0, to: 1, dur: 0.25, ease: "none" });
  });
  return { v: 1, elements: E, anims: A };
}
