#!/usr/bin/env node
// Проверка сцены проекта тем же кодом, что в приложении (app/js/scene.mjs checkScene).
//   node scripts/scenecheck.mjs <project.json> [--json]   → что поддержано, что упрощено, что не поддержано
// Выход 0 всегда (проверка не мешает класть проект); в --json — { items, n }.
import fs from "fs";
import { checkScene } from "../app/js/scene.mjs";
import { FONTS } from "../app/js/subs.mjs";
const [file, flag] = process.argv.slice(2);
const P = JSON.parse(fs.readFileSync(file === "-" || !file ? 0 : file, "utf8"));
const r = checkScene(P, { fonts: Object.keys(FONTS) });
if (flag === "--json") { console.log(JSON.stringify(r)); process.exit(0); }
const els = (P.scene && P.scene.elements) || [];
if (!els.length) { console.log("сцены нет (P.scene пуст)"); process.exit(0); }
console.log(`сцена: элементов ${els.length}, анимаций ${(P.scene.anims || []).length}; упрощено — ${r.n.simplified}, не поддержано — ${r.n.unsupported}`);
for (const x of r.items) console.log(`  ${x.level === "unsupported" ? "НЕ ПОДДЕРЖАНО" : "упрощено"}  [${x.id}] ${x.msg}`);
if (!r.items.length) console.log("  всё рисуется как записано");
