#!/usr/bin/env python3
"""«Выровнять свет»: телефон скачком затемнил кадр (и сдвинул баланс) посреди дубля — worker/light.py даёт множители,
render.py light_gain возвращает кадр к ровному уровню; плавное — не трогает. python3 tests/lighttest.py"""
import json, subprocess, sys, tempfile
from pathlib import Path
import numpy as np
ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT)); sys.path.insert(0, str(ROOT / "worker"))
import render as R  # noqa: E402
import light  # noqa: E402
d = Path(tempfile.mkdtemp())
W, H, N = 96, 160, 120   # 4 с при 30 к/с; на 2-й секунде экспозиция скачком ×0,7, синий ×0,85
yy, xx = np.mgrid[0:H, 0:W]
base = np.dstack([100 + 60 * np.sin(xx / 9.0), 120 + 50 * np.cos(yy / 13.0), 140 + 30 * np.sin((xx + yy) / 17.0)]).astype(np.float32)
p = subprocess.Popen(["ffmpeg", "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{W}x{H}", "-r", "30", "-i", "-", "-c:v", "libx264", "-crf", "10", "-pix_fmt", "yuv444p", str(d / "v.mp4")], stdin=subprocess.PIPE)
for i in range(N):
    k = np.array([0.7, 0.7, 0.6]) if i >= 60 else np.ones(3)
    p.stdin.write(np.clip(base * k, 0, 255).astype(np.uint8).tobytes())
p.stdin.close(); p.wait()
light.main(str(d / "v.mp4"), str(d / "l.json"))
L = json.loads((d / "l.json").read_text())
bad = 0


def ok(c, n):
    global bad
    bad += not c
    print(("  ✓ " if c else "  ✗ ") + n)


def lvl(t):   # средний уровень кадра после поправки (в долях)
    k = np.array([0.7, 0.7, 0.6]) if t >= 2 else np.ones(3)
    return (base * k / 255).mean((0, 1)) * R.light_gain(L, t)


jump0 = np.abs((base * np.array([0.7, 0.7, 0.6])).mean((0, 1)) / base.mean((0, 1)) - 1).max()
jump1 = np.abs(lvl(2.05) / lvl(1.95) - 1).max()
ok(jump1 < jump0 * 0.35, f"скачок на стыке был {jump0:.0%}, после поправки {jump1:.0%}")
ok(abs(R.light_gain(L, 0.1)[0] - R.light_gain(L, 0.2)[0]) < 0.01, "вдали от скачка — почти без поправки и без дрожания")
ok(R.light_gain(L, 2.05)[2] > R.light_gain(L, 2.05)[0], "синий поправлен сильнее (сдвиг баланса белого)")
print("«Выровнять свет»: всё верно" if not bad else f"ошибок {bad}")
sys.exit(1 if bad else 0)
