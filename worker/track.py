"""Слежение за точкой / объектом (стабилизация по объекту): по лёгкой копии (30 к/с) от выбранного кадра вперёд и назад.
  python3 worker/track.py <копия.mp4> <задание.json> <out.track.json>
Задание: {"x":…, "y":…, "t":…, "size":…} — точка в долях кадра, секунда исходника, размер объекта (доля меньшей стороны).
Выход: {"v":1, "fps":30, "w":…, "h":…, "i0":…, "p":[[x, y, a, ls], …], "ok":[0/1, …]} — где объект в каждом кадре
(доли кадра), его поворот (радианы) и log масштаба от выбранного кадра. Точки внутри рамки ведёт оптический поток (LK, проверка
«туда-обратно», подобие RANSAC); каждый кадр рамка сверяется с образцом объекта (из кадра выбора и недавним): поток уехал —
рамка возвращается на объект, объект закрыт — едет по инерции (кадр «потерян»), объект снова виден — находится по образцу.
Поправки считает приложение (stab.mjs; потерянные кадры — по прямой между найденными)."""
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
    long_clip = float(info.get("duration") or 0) > 120
    k = (640.0 if long_clip else 960.0) / max(W, H)   # точнее на 960 (до 2 мин), длинные — 640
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

    r0 = int(half)
    X0, Y0 = int(P[i0][0]) - r0, int(P[i0][1]) - r0
    ref = fr[i0][max(0, Y0):Y0 + 2 * r0, max(0, X0):X0 + 2 * r0].copy()   # образец объекта в момент выбора

    def find(g, cx, cy, rad, tpls):
        """где объект по образцу рядом с (cx, cy): (оценка 0…1, x, y)"""
        best = (-1.0, cx, cy)
        for tpl in tpls:
            th, tw = tpl.shape[:2]
            if th < 8 or tw < 8:
                continue
            x0, y0 = int(max(0, cx - rad - tw / 2)), int(max(0, cy - rad - th / 2))
            x1, y1 = int(min(w, cx + rad + tw / 2)), int(min(h, cy + rad + th / 2))
            area = g[y0:y1, x0:x1]
            if area.shape[0] <= th or area.shape[1] <= tw:
                continue
            res = cv2.matchTemplate(area, tpl, cv2.TM_CCOEFF_NORMED)
            _, mv, _, ml = cv2.minMaxLoc(res)
            if mv > best[0]:
                best = (float(mv), x0 + ml[0] + tw / 2, y0 + ml[1] + th / 2)
        return best

    for step in (1, -1):
        cx, cy, a, ls = P[i0]
        pts, age, lost, vel, recent = feats(fr[i0], cx, cy, half), 0, 0, [0.0, 0.0], ref
        i = i0
        while 0 <= i + step < n:
            j = i + step
            hs = half * np.exp(ls)
            px, py = cx, cy
            moved = False
            if pts is not None and len(pts) >= 6 and not lost:   # 1) точки внутри рамки — оптический поток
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
            if not moved:   # нет потока (или объект был потерян) — по инерции
                cx, cy = px + vel[0], py + vel[1]
            # 2) сверка с образцом: объект там же? закрыт? нашёлся снова?
            rad = hs * (0.6 + 0.5 * min(lost, 6))
            sc, mx, my = find(fr[j], cx, cy, rad, [ref, recent])
            if sc >= 0.6:
                if np.hypot(mx - cx, my - cy) > 0.2 * hs or lost:   # поток уехал (на помеху, на фон) или объект нашёлся снова
                    cx, cy, pts = mx, my, None
                lost, ok[j] = 0, 1
                if sc >= 0.8:   # уверенно — образец «сейчас» обновляется (свет, ракурс меняются)
                    rr = int(hs); y0, x0 = int(cy) - rr, int(cx) - rr
                    if y0 >= 0 and x0 >= 0 and y0 + 2 * rr <= h and x0 + 2 * rr <= w:
                        recent = fr[j][y0:y0 + 2 * rr, x0:x0 + 2 * rr].copy()
            else:   # объект закрыт или ушёл — едем по инерции, кадр помечается как потерянный
                if lost == 0 and moved:
                    cx, cy = px + vel[0], py + vel[1]
                lost += 1; ok[j] = 0; pts = None
            if ok[j]:
                vel = [0.7 * vel[0] + 0.3 * (cx - px), 0.7 * vel[1] + 0.3 * (cy - py)]
            cx, cy = float(min(max(cx, 0), w - 1)), float(min(max(cy, 0), h - 1))
            P[j] = [cx, cy, a, ls]
            age += 1
            if not lost and (pts is None or len(pts) < 20 or age >= 10):   # обновить точки внутри рамки
                fresh = feats(fr[j], cx, cy, hs)
                if fresh is not None:
                    pts = fresh if pts is None else np.vstack([pts, fresh])[:120]
                age = 0
            i = j
    p = [[round(c[0] / w, 5), round(c[1] / h, 5), round(c[2], 5), round(c[3], 5)] for c in P]
    json.dump({"v": 1, "fps": 30, "w": W, "h": H, "i0": i0, "size": float(job.get("size") or 0.12), "p": p, "ok": ok}, open(out, "w"), separators=(",", ":"))
    print(f"  ✓ слежение: {sum(ok)} из {n} кадров")


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2], sys.argv[3])
