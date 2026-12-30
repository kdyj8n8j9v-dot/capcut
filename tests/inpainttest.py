#!/usr/bin/env python3
"""«Убрать предмет»: worker/inpaint.py дорисовывает место под маской (без модели — cv2.inpaint; с LaMa, если есть в ~/tools),
мягкий край, «камера двигается» — python3 tests/inpainttest.py"""
import json, os, subprocess, sys, tempfile
from pathlib import Path
import cv2
import numpy as np
ROOT = Path(__file__).resolve().parent.parent
d = Path(tempfile.mkdtemp())
W, H = 320, 568
bad = 0


def ok(c, n):
    global bad
    bad += not c
    print(("  ✓ " if c else "  ✗ ") + n)


def video(name, move):
    # стена с мягкими полосами, на ней красный предмет; move — камера едет вправо (точек за кадр)
    yy, xx = np.mgrid[0:H, 0:W * 2]
    wall = np.dstack([110 + 40 * np.sin(xx / 23.0), 120 + 30 * np.sin(yy / 31.0), 140 + 0 * xx]).astype(np.uint8)
    p = subprocess.Popen(["ffmpeg", "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{W}x{H}", "-r", "30", "-i", "-",
                          "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "12", str(d / name)], stdin=subprocess.PIPE)
    for i in range(60):
        f = wall[:, int(i * move):int(i * move) + W].copy()
        cv2.rectangle(f, (140, 250), (180, 300), (220, 30, 30), -1)
        p.stdin.write(np.ascontiguousarray(f).tobytes())
    p.stdin.close(); p.wait()
    return wall


env = dict(os.environ)
if not (Path.home() / "tools" / "lama_fp32.onnx").exists():
    env["STUDIO_NO_LAMA"] = "1"
m = np.zeros((H // 2, W // 2), np.uint8); cv2.rectangle(m, (68, 123), (92, 152), 255, -1)
cv2.imwrite(str(d / "mask.png"), m)
for name, move in (("still.mp4", 0), ("pan.mp4", 2.5)):
    wall = video(name, move)
    (d / "job.json").write_text(json.dumps({"t": 0.5, "from": 0, "to": 2}))
    subprocess.run([sys.executable, str(ROOT / "worker" / "inpaint.py"), str(d / name), str(d / "job.json"), str(d / "mask.png"), str(d / name)], check=True, env=env)
    meta = json.loads((d / (name + ".erase.json")).read_text())
    pt = cv2.cvtColor(cv2.imread(str(d / (name + ".erase.png")), cv2.IMREAD_UNCHANGED), cv2.COLOR_BGRA2RGBA).astype(int)
    if move == 0:
        x0, y0 = round(meta["x"] * W), round(meta["y"] * H)
        cx, cy = 160 - x0, 275 - y0
        c = pt[cy, cx]
        ok(c[3] == 255 and c[0] < 180 and abs(c[0] - c[2]) < 90, f"предмет закрашен фоном (середина {c.tolist()}, {meta['model']})")
        ok(pt[0, 0, 3] < 40 and pt[cy, 1, 3] < 200, "край заплатки мягкий (сходит на нет)")
        ok(meta["moving"] < 0.03, f"неподвижная камера: фон вокруг не меняется ({meta['moving']})")
    else:
        ok(meta["moving"] > 0.03, f"камера едет — заметно ({meta['moving']}), приложение предупредит")
print("«Убрать предмет»: всё верно" if not bad else f"ошибок {bad}")
sys.exit(1 if bad else 0)
