"""Движение камеры для стабилизации: по лёгкой копии (30 к/с) — сдвиг, поворот и масштаб между соседними кадрами.
  python3 worker/motion.py <копия.mp4> <out.motion.json> [частота оригинала, напр. 50/1]
Выход: {"v":1, "fps":30, "w":…, "h":…, "m":[[dx, dy, da, ds], …]} — для кадра i движение от кадра i−1 к i:
dx, dy — доли ширины/высоты кадра, da — поворот (радианы, вокруг центра), ds — log масштаба. Сглаживание и поправки
считает приложение (app/js/stab.mjs) — сила меняется сразу в превью; сборщик получает готовые поправки в задании."""
import json
import subprocess
import sys

import cv2
import numpy as np


def frames(path, w, h):
    p = subprocess.Popen(["ffmpeg", "-v", "error", "-i", path, "-an", "-vf", f"fps=30,scale={w}:{h}:flags=area,format=gray", "-f", "rawvideo", "-"],
                         stdout=subprocess.PIPE)
    n = w * h
    while True:
        b = p.stdout.read(n)
        if len(b) < n:
            break
        yield np.frombuffer(b, np.uint8).reshape(h, w)
    p.wait()


def main(src, out, src_fps=None):
    info = json.loads(subprocess.run(["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height",
                                      "-of", "json", src], capture_output=True, text=True, check=True).stdout)["streams"][0]
    W, H = int(info["width"]), int(info["height"])
    k = 960.0 / max(W, H)
    w, h = max(16, int(W * k) // 2 * 2), max(16, int(H * k) // 2 * 2)
    c = np.array([w / 2, h / 2])
    m, prev, pts, age = [], None, None, 0
    for g in frames(src, w, h):
        if prev is None:
            m.append([0, 0, 0, 0])
        else:
            if pts is None or len(pts) < 100 or age >= 10:
                pts = cv2.goodFeaturesToTrack(prev, maxCorners=300, qualityLevel=0.01, minDistance=15)
                age = 0
            step = None
            if pts is not None and len(pts) >= 8:
                nxt, st, _ = cv2.calcOpticalFlowPyrLK(prev, g, pts, None, winSize=(21, 21), maxLevel=3)
                back, st2, _ = cv2.calcOpticalFlowPyrLK(g, prev, nxt, None, winSize=(21, 21), maxLevel=3)
                good = (st.ravel() == 1) & (st2.ravel() == 1) & (np.linalg.norm((back - pts).reshape(-1, 2), axis=1) < 1.0)
                if good.sum() >= 8:
                    A, _ = cv2.estimateAffinePartial2D(pts[good], nxt[good], method=cv2.RANSAC, ransacReprojThreshold=2.0)
                    if A is not None:
                        s = float(np.hypot(A[0, 0], A[1, 0]))
                        cc = A[:, :2] @ c + A[:, 2]   # куда ушёл центр кадра
                        step = [float((cc[0] - c[0]) / w), float((cc[1] - c[1]) / h), float(np.arctan2(A[1, 0], A[0, 0])), float(np.log(max(1e-3, s)))]
                    pts = nxt[good].reshape(-1, 1, 2)
                else:
                    pts = None
            m.append(step)   # None — не нашлось: приложение возьмёт среднее соседей
            age += 1
        prev = g
    # пропуски — средним соседей (единичное движение дало бы скачок траектории)
    for i, s in enumerate(m):
        if s is None:
            a = next((m[j] for j in range(i - 1, -1, -1) if m[j] is not None), [0, 0, 0, 0])
            b = next((m[j] for j in range(i + 1, len(m)) if m[j] is not None), a)
            m[i] = [(x + y) / 2 for x, y in zip(a, b)]
    sf = None
    if src_fps:   # частота оригинала (копия всегда 30 к/с): для «Естественного слоумо»
        try:
            a, b = (src_fps.split("/") + ["1"])[:2]
            sf = round(float(a) / float(b), 3) if float(b) else None
        except ValueError:
            sf = None
    json.dump({"v": 1, "fps": 30, "w": W, "h": H, **({"src_fps": sf} if sf else {}), "m": [[round(x, 6) for x in s] for s in m]}, open(out, "w"), separators=(",", ":"))
    print(f"  ✓ движение камеры: {len(m)} кадров")


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2], sys.argv[3] if len(sys.argv) > 3 else None)
