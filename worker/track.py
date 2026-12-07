"""Слежение за точкой / объектом (стабилизация по объекту): по лёгкой копии (30 к/с) от выбранного кадра вперёд и назад.
  python3 worker/track.py <копия.mp4> <задание.json> <out.track.json>
Задание: {"x":…, "y":…, "t":…, "size":…} — точка в долях кадра, секунда исходника, размер объекта (доля меньшей стороны).
Выход: {"v":1, "fps":30, "w":…, "h":…, "i0":…, "p":[[x, y, a, ls], …], "ok":[0/1, …]} — где объект в каждом кадре
(доли кадра), его поворот (радианы) и log масштаба от выбранного кадра. Точки внутри рамки ведёт оптический поток (LK, проверка
«туда-обратно», подобие RANSAC); если точек мало — объект ищется по образцу (matchTemplate). Поправки считает приложение (stab.mjs)."""
import json
import subprocess
import sys

import cv2
import numpy as np


def frames(path, w, h):
    p = subprocess.Popen(["ffmpeg", "-v", "error", "-i", path, "-an", "-vf", f"fps=30,scale={w}:{h}:flags=area,format=gray", "-f", "rawvideo", "-"],
                         stdout=subprocess.PIPE)
    n, out = w * h, []
    while True:
        b = p.stdout.read(n)
        if len(b) < n:
            break
        out.append(np.frombuffer(b, np.uint8).reshape(h, w))
    p.wait()
    return out


def main(src, jobf, out):
    job = json.load(open(jobf))
    info = json.loads(subprocess.run(["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height,duration",
                                      "-of", "json", src], capture_output=True, text=True, check=True).stdout)["streams"][0]
    W, H = int(info["width"]), int(info["height"])
    long_clip = float(info.get("duration") or 0) > 100
    k = (480.0 if long_clip else 640.0) / max(W, H)
    w, h = max(16, int(W * k) // 2 * 2), max(16, int(H * k) // 2 * 2)
    fr = frames(src, w, h)
    n = len(fr)
    if not n:
        raise SystemExit("копия не читается")
    i0 = min(n - 1, max(0, int(round(float(job["t"]) * 30))))
    half = max(8.0, float(job.get("size") or 0.12) * min(w, h) / 2)
    P = [None] * n   # [cx, cy, a, ls] в точках копии
    ok = [0] * n
    P[i0], ok[i0] = [float(job["x"]) * w, float(job["y"]) * h, 0.0, 0.0], 1

    def feats(g, cx, cy, hs):
        m = np.zeros_like(g)
        x0, y0, x1, y1 = int(max(0, cx - hs)), int(max(0, cy - hs)), int(min(w, cx + hs)), int(min(h, cy + hs))
        if x1 - x0 < 4 or y1 - y0 < 4:
            return None
        m[y0:y1, x0:x1] = 255
        return cv2.goodFeaturesToTrack(g, maxCorners=80, qualityLevel=0.01, minDistance=4, mask=m)

    for step in (1, -1):
        cx, cy, a, ls = P[i0]
        pts, age = feats(fr[i0], cx, cy, half), 0
        i = i0
        while 0 <= i + step < n:
            j = i + step
            hs = half * np.exp(ls)
            moved = False
            if pts is not None and len(pts) >= 6:
                nxt, st, _ = cv2.calcOpticalFlowPyrLK(fr[i], fr[j], pts, None, winSize=(21, 21), maxLevel=3)
                back, st2, _ = cv2.calcOpticalFlowPyrLK(fr[j], fr[i], nxt, None, winSize=(21, 21), maxLevel=3)
                good = (st.ravel() == 1) & (st2.ravel() == 1) & (np.linalg.norm((back - pts).reshape(-1, 2), axis=1) < 1.0)
                if good.sum() >= 6:
                    A, inl = cv2.estimateAffinePartial2D(pts[good], nxt[good], method=cv2.RANSAC, ransacReprojThreshold=2.0)
                    if A is not None:
                        c2 = A[:, :2] @ np.array([cx, cy]) + A[:, 2]
                        cx, cy = float(c2[0]), float(c2[1])
                        a += float(np.arctan2(A[1, 0], A[0, 0]))
                        ls += float(np.log(max(1e-3, np.hypot(A[0, 0], A[1, 0]))))
                        pts = nxt[good][inl.ravel() == 1].reshape(-1, 1, 2) if inl is not None else nxt[good].reshape(-1, 1, 2)
                        moved = True
            if not moved:   # точек мало — ищем объект по образцу рядом с прошлым местом
                r = int(hs)
                x0, y0 = int(cx - r), int(cy - r)
                if r >= 4 and x0 >= 0 and y0 >= 0 and x0 + 2 * r < w and y0 + 2 * r < h:
                    tpl = fr[i][y0:y0 + 2 * r, x0:x0 + 2 * r]
                    sx0, sy0 = max(0, x0 - 2 * r), max(0, y0 - 2 * r)
                    area = fr[j][sy0:min(h, y0 + 4 * r), sx0:min(w, x0 + 4 * r)]
                    if area.shape[0] > tpl.shape[0] and area.shape[1] > tpl.shape[1]:
                        res = cv2.matchTemplate(area, tpl, cv2.TM_CCOEFF_NORMED)
                        _, mv, _, ml = cv2.minMaxLoc(res)
                        if mv > 0.5:
                            cx, cy, moved = sx0 + ml[0] + r, sy0 + ml[1] + r, True
                pts, age = None, 10
            P[j], ok[j] = [cx, cy, a, ls], 1 if moved else 0
            age += 1
            if pts is None or len(pts) < 20 or age >= 10:   # обновить точки внутри рамки
                fresh = feats(fr[j], cx, cy, hs)
                if fresh is not None:
                    pts = fresh if pts is None else np.vstack([pts, fresh])[:120]
                age = 0
            i = j
    p = [[round(c[0] / w, 5), round(c[1] / h, 5), round(c[2], 5), round(c[3], 5)] for c in P]
    json.dump({"v": 1, "fps": 30, "w": W, "h": H, "i0": i0, "p": p, "ok": ok}, open(out, "w"), separators=(",", ":"))
    print(f"  ✓ слежение: {sum(ok)} из {n} кадров")


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2], sys.argv[3])
