// Сквозная сборка как у сборщика: проект собирается в приложении (графика-образец, музыка под голос по словам, голос «Монтаж»,
// громкость всего микса), задание экспорта (__ed.job()) целиком уходит в render.py — смотрим готовое видео.
// Запуск: node tests/e2erender.mjs (сервер tests/serve.py 8765; ffmpeg с flite для голоса), ~30 с.
import fs from "fs";
import os from "os";
import path from "path";
import { execFileSync } from "child_process";
import { browser, openApp } from "./sceneapp.mjs";
import { sceneSample } from "./scenesample.mjs";
let bad = 0;
const ok = (c, n) => { console.log((c ? "  ✓ " : "  ✗ ") + n); if (!c) bad++; };
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "e2e-")), ff = (...a) => execFileSync("ffmpeg", ["-v", "error", "-y", ...a]);
// исходник: полосы + речь (flite) в шуме, 8 с; музыка — тон
ff("-f", "lavfi", "-i", "testsrc2=s=540x960:r=30:d=8", "-f", "lavfi", "-i", "flite=text='Hello, this is a test recording. The voice should stay clear, the noise should go away, and the music should step back.':voice=slt",
  "-f", "lavfi", "-i", "anoisesrc=d=8:a=0.03:c=pink", "-filter_complex", "[1]aresample=48000,apad[s];[s][2]amix=inputs=2:normalize=0:duration=longest,atrim=0:8[a]",
  "-map", "0:v", "-map", "[a]", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", path.join(dir, "src.mp4"));
ff("-f", "lavfi", "-i", "sine=f=12000:d=8", "-ac", "2", path.join(dir, "music.wav"));   // выше речи: в этой полосе слышна только музыка
const br = await browser();
const { ctx, page, errors, ed } = await openApp(br, { width: 1180, height: 820 }, 1);
const clip = await ed(() => window.__ed.P.clips[0].id);
const job = await ed(([sc]) => {
  const P = window.__ed.P, k = P.clips[0].media;
  P.words = { [k]: [[0.5, 1.6], [1.8, 3.0], [3.3, 4.6], [5.0, 6.4]].map(([s, e], i) => ({ text: "w" + i, start: s, end: e })) };
  P.images.star = { name: "Звезда.png", w: 300, h: 200, path: "x" };
  P.scene = sc; P.voice = { preset: "montage", dfn: true, lufs: -14 };
  P.audios = { m: { name: "music.wav", dur: 8, path: "Для монтажа ПАК/Музыка/m.wav" } };
  P.sounds = [{ id: "s", audio: "m", from: 0, start: 0, end: 8, volume: 0.6, duck: true, duckDb: -12 }];
  window.__ed.layout();
  return window.__ed.job();
}, [sceneSample(clip, "star")]);
await ctx.close(); await br.close();
ok(job.scene && job.scene.elements.length > 10 && job.speech && job.speech.length === 2, `задание: сцена (${job.scene.elements.length} элементов), окна речи (${job.speech.length}: паузы < 0,35 с слиты)`);
// как run.sh: исходники и файлы — на место
for (const c of Object.values(job.clips)) c.file = path.join(dir, "src.mp4");
for (const x of job.sounds) x.file = path.join(dir, "music.wav");
const star = path.join(dir, "star.png"); ff("-f", "lavfi", "-i", "color=c=0xff2d55:s=300x200:d=1", "-frames:v", "1", star);
job.scene.files = { star };
job.output = { w: 540, h: 960 };
const pj = path.join(dir, "project.json"), out = path.join(dir, "out.mov");
fs.writeFileSync(pj, JSON.stringify(job));
const t0 = Date.now();
execFileSync("python3", ["render.py", pj, "--out", out], { stdio: ["ignore", "ignore", "pipe"] });
ok(fs.existsSync(out), `render.py собрал ролик за ${((Date.now() - t0) / 1000).toFixed(0)} с`);
const probe = JSON.parse(execFileSync("ffprobe", ["-v", "error", "-show_streams", "-of", "json", out]));
const v = probe.streams.find((s) => s.codec_type === "video"), a = probe.streams.find((s) => s.codec_type === "audio");
ok(v.codec_name === "hevc" && /422p10/.test(v.pix_fmt) && a, `видео ${v.codec_name} ${v.pix_fmt} ${v.width}×${v.height}, звук есть`);
// кадр 3 с: графика есть (карточка вверху, рамка с картинкой, слово в обводке)
const px = (t, fx, fy) => { const b = execFileSync("ffmpeg", ["-v", "error", "-ss", String(t), "-i", out, "-frames:v", "1", "-vf", `crop=1:1:${Math.round(540 * fx)}:${Math.round(960 * fy)},format=rgb24`, "-f", "rawvideo", "-"]); return [...b]; };
const pic = px(3, 0.3, 0.41), cardC = px(3, 0.15, 0.16);
ok(pic[0] > 200 && pic[1] < 90, "в готовом видео — картинка в рамке (графика сцены) " + pic);
ok(cardC[0] < 60 && cardC[1] < 60 && cardC[2] < 100, "в готовом видео — карточка " + cardC);
// звук: громкость всего −14 LUFS, пик ≤ −1 dBTP
const r = execFileSync("bash", ["-c", `ffmpeg -v info -nostats -i "${out}" -af ebur128=peak=true -f null - 2>&1 | sed -n '/Summary/,$p'`]).toString();
const I = +(r.match(/I:\s*(-?[\d.]+) LUFS/) || [])[1], TP = +(r.match(/Peak:\s*(-?[\d.]+) dBFS/) || [])[1];
ok(Math.abs(I + 14) < 1 && TP <= -0.9, `звук: ${I} LUFS, пик ${TP} dBTP`);
// музыка (тон 12 кГц) под речью тише, чем после речи
const band = (a, b) => { const o = execFileSync("bash", ["-c", `ffmpeg -v info -nostats -ss ${a} -t ${b - a} -i "${out}" -af "highpass=f=10000,highpass=f=10000,astats=metadata=0" -f null - 2>&1 | grep -m1 "RMS level dB"`]).toString(); return +(o.match(/(-?[\d.]+)\s*$/) || [])[1]; };
const dk = band(1, 4) - band(7.1, 7.9);
ok(dk < -6, `музыка под речью тише на ${(-dk).toFixed(1)} дБ (задано 12)`);
ok(!errors.length, "без ошибок в приложении " + errors.join("; "));
fs.copyFileSync(out, "tests/shots/e2e.mov");
console.log(bad ? "сквозная сборка: ошибок " + bad : "сквозная сборка: всё верно");
process.exit(bad ? 1 : 0);
