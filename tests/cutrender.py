#!/usr/bin/env python3
"""Сборщик целиком: «Вырезать человека» (графика style.cut → worker/subs.mjs cuts.json → render.py, до цвета) и
«Размыть фон» (клип pbg) на синтетических видео и маске .pm — python3 tests/cutrender.py"""
import json, os, subprocess, sys, tempfile
from pathlib import Path
import numpy as np
ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT)); sys.path.insert(0, str(ROOT / "worker"))
import render as R  # noqa: E402
from person import write_pm  # noqa: E402

if not os.environ.get("NODE_PATH"):
    os.environ["NODE_PATH"] = subprocess.run(["npm", "root", "-g"], capture_output=True, text=True).stdout.strip()
d = Path(tempfile.mkdtemp())
W, H = 180, 320
for name, col in (("a", "0x2040c0"), ("b", "0xd03020")):
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", f"color=c={col}:s={W}x{H}:d=3:r=30", "-c:v", "libx264", "-pix_fmt", "yuv420p", str(d / f"{name}.mp4")], check=True)
yy, xx = np.mgrid[0:64, 0:36]
ell = (((xx - 18) / 10) ** 2 + ((yy - 32) / 20) ** 2 <= 1).astype(np.uint8) * 255   # «человек» — овал в центре
write_pm(str(d / "b.person.pm"), 30, 36, 64, 90, [[0, 3]], {i: ell for i in range(90)})
clips = {"a": {"file": str(d / "a.mp4")}, "b": {"file": str(d / "b.mp4"), "person": str(d / "b.person.pm")}}
bad = 0


def frame_at(p, t, name):
    out = d / f"{name}.mov"
    R.render(json.loads(json.dumps(p)), out, preset="ultrafast", crf=18)
    raw = subprocess.run(["ffmpeg", "-v", "error", "-ss", str(t), "-i", str(out), "-frames:v", "1", "-f", "rawvideo", "-pix_fmt", "rgb24", "-"],
                         capture_output=True, check=True).stdout
    return np.frombuffer(raw, np.uint8).reshape(H, W, 3).astype(int)


def ok(c, n):
    global bad
    bad += not c
    print(("  ✓ " if c else "  ✗ ") + n)


el = {"id": "p", "kind": "video", "life": {"from": {"t": 0}, "to": {"t": 2}}, "box": {"x": 0.5, "y": 0.5, "w": 1, "h": 1},
      "style": {"src": "b", "from": 0, "fit": "fill", "cut": "person", "scale": 0.5}}
p = {"id": "cut", "clips": clips, "timeline": [{"clip": "a", "in": 0, "out": 2}], "audio": {"volume": 1},
     "scene": {"v": 1, "elements": [el], "anims": [{"id": "f", "target": "p", "prop": "x", "from": 0.5, "to": 0.75, "at": {"t": 1}, "dur": 0.001}],
               "videos": [{"scene": "p", "media": "b", "from": 0, "start": 0, "end": 2}]}}
f = frame_at(p, 0.5, "cut")
ok(f[H // 2, W // 2, 0] > 170 and f[H // 2, W // 2, 2] < 80, f"человек из другого клипа поверх фона (центр {f[H // 2, W // 2].tolist()})")
ok(f[10, 10, 2] > 150 and f[10, 10, 0] < 90, f"вне маски — фон (угол {f[10, 10].tolist()})")
ok(f[int(H * 0.3), W // 2, 2] > 150, "масштаб 0,5: маска стала вдвое меньше")
f = frame_at(p, 1.5, "cut2")
ok(f[H // 2, int(W * 0.75), 0] > 170 and f[H // 2, W // 2, 2] > 150, "анимация сдвигает вырезанного (x 0,5 → 0,75)")
p2 = {"id": "pbg", "clips": clips, "timeline": [{"clip": "b", "in": 0, "out": 2, "pbg": {"dim": 1}}], "audio": {"volume": 1}}
f = frame_at(p2, 0.5, "pbg")
c, e = f[H // 2, W // 2], f[10, 10]
ok(abs(c[0] - 208) < 20 and e[0] < 0.45 * c[0], f"«Размыть фон»: фон темнее ×0,3, человек как был (центр {c.tolist()}, угол {e.tolist()})")
# эффект «Ч/Б» только на фоне: маска — свой человек клипа b; и «Негатив» только на человеке
p3 = {"id": "only", "clips": clips, "timeline": [{"clip": "b", "in": 0, "out": 2}], "audio": {"volume": 1},
      "effects": [{"kind": "bw", "start": 0, "end": 2, "amount": 1, "only": "bg"}]}
f = frame_at(p3, 0.5, "only")
c, e = f[H // 2, W // 2], f[10, 10]
ok(c[0] > 170 and c[2] < 80 and abs(e[0] - e[2]) < 12, f"«Только фон»: фон Ч/Б, человек цветной (центр {c.tolist()}, угол {e.tolist()})")
p3["effects"][0].update(kind="neg", only="person")
f = frame_at(p3, 0.5, "onlyp")
c, e = f[H // 2, W // 2], f[10, 10]
ok(c[0] < 80 and e[0] > 170, f"«Только человек»: негатив на человеке, фон как был (центр {c.tolist()}, угол {e.tolist()})")
print("вырезанный человек и фон у сборщика: всё верно" if not bad else f"ошибок {bad}")
sys.exit(1 if bad else 0)
