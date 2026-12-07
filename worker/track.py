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
    PRED = {}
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
    # образец объекта в момент выбора; у края кадра он обрезан — запоминаем, где в нём сам объект (сдвиг центра)
    xa, ya, xb, yb = max(0, X0), max(0, Y0), min(w, X0 + 2 * r0), min(h, Y0 + 2 * r0)
    ref = (fr[i0][ya:yb, xa:xb].copy(), (xa + xb) / 2 - P[i0][0], (ya + yb) / 2 - P[i0][1])

    def find(g, cx, cy, rad, tpls):
        """где объект по образцу рядом с (cx, cy): (оценка 0…1, x, y) — с точностью до долей точки (парабола по соседям пика)"""
        best = (-1.0, cx, cy)
        ox0, oy0 = cx, cy
        for tpl, ox, oy in tpls:
            th, tw = tpl.shape[:2]
            if th < 8 or tw < 8:
                continue
            cx, cy = ox0 + ox, oy0 + oy   # где должен быть центр образца
            x0, y0 = int(max(0, cx - rad - tw / 2)), int(max(0, cy - rad - th / 2))
            x1, y1 = int(min(w, cx + rad + tw / 2)), int(min(h, cy + rad + th / 2))
            area = g[y0:y1, x0:x1]
            if area.shape[0] <= th or area.shape[1] <= tw:
                continue
            res = cv2.matchTemplate(area, tpl, cv2.TM_CCOEFF_NORMED)
            _, mv, _, ml = cv2.minMaxLoc(res)
            if mv > best[0]:
                fx, fy = float(ml[0]), float(ml[1])
                if 0 < ml[0] < res.shape[1] - 1:
                    l, c0, r = res[ml[1], ml[0] - 1], res[ml[1], ml[0]], res[ml[1], ml[0] + 1]
                    dd = l - 2 * c0 + r
                    if dd < 0: fx += float(np.clip(0.5 * (l - r) / dd, -0.5, 0.5))
                if 0 < ml[1] < res.shape[0] - 1:
                    u, c0, dn = res[ml[1] - 1, ml[0]], res[ml[1], ml[0]], res[ml[1] + 1, ml[0]]
                    dd = u - 2 * c0 + dn
                    if dd < 0: fy += float(np.clip(0.5 * (u - dn) / dd, -0.5, 0.5))
                best = (float(mv), x0 + fx + tw / 2 - ox, y0 + fy + th / 2 - oy)
        return best

    def cam_step(i, j):
        """движение всего кадра i → j (фон): объект, закрытый помехой, едет вместе с камерой, а не стоит"""
        q = cv2.goodFeaturesToTrack(fr[i], maxCorners=200, qualityLevel=0.01, minDistance=12)
        if q is None or len(q) < 8:
            return None
        nx, st, _ = cv2.calcOpticalFlowPyrLK(fr[i], fr[j], q, None, winSize=(21, 21), maxLevel=3)
        good = st.ravel() == 1
        if good.sum() < 8:
            return None
        A, _ = cv2.estimateAffinePartial2D(q[good], nx[good], method=cv2.RANSAC, ransacReprojThreshold=2.0)
        return A

    # Каждый кадр: 1) поток точек внутри рамки предлагает новое место; 2) образец объекта подтверждает его (рядом, с
    # точностью до долей точки) — поток уехал на помеху → берём место по образцу; 3) образец не нашёлся (объект закрыт) →
    # объект едет вместе с камерой (+ своя скорость), кадр помечается потерянным; 4) снова виден — ищем образец рядом с
    # ожидаемым местом, только уверенно (иначе можно «перепрыгнуть» на похожее место в другом углу кадра).
    # насколько точку легко вести: углов в рамке и насколько образец отличается от соседних мест (разница с 2-м пиком)
    f0 = feats(fr[i0], P[i0][0], P[i0][1], half)
    ncorners, uniq, tpl0 = (0 if f0 is None else len(f0)), 1.0, ref[0]
    R0 = int(3 * half); xa_, ya_ = int(max(0, P[i0][0] - R0)), int(max(0, P[i0][1] - R0))
    area0 = fr[i0][ya_:int(min(h, P[i0][1] + R0)), xa_:int(min(w, P[i0][0] + R0))]
    if tpl0.shape[0] >= 8 and tpl0.shape[1] >= 8 and area0.shape[0] > tpl0.shape[0] and area0.shape[1] > tpl0.shape[1]:
        res0 = cv2.matchTemplate(area0, tpl0, cv2.TM_CCOEFF_NORMED)
        _, mv0, _, ml0 = cv2.minMaxLoc(res0)
        r2 = max(3, int(0.3 * half)); res0[max(0, ml0[1] - r2):ml0[1] + r2 + 1, max(0, ml0[0] - r2):ml0[0] + r2 + 1] = -1
        uniq = float(max(0.0, mv0 - res0.max()))
    SEEN, FOUND = 0.6, 0.72
    for step in (1, -1):
        cx, cy, a, ls = P[i0]
        pts, age, lost, vel, recent, refound = feats(fr[i0], cx, cy, half), 0, 0, [0.0, 0.0], ref, False
        i = i0
        while 0 <= i + step < n:
            j = i + step
            hs = half * np.exp(ls)
            px, py = cx, cy
            C = cam_step(i, j)
            if C is not None:   # где был бы объект, если бы стоял в мире
                q = C[:, :2] @ np.array([px, py]) + C[:, 2]
                ex, ey = float(q[0]) + vel[0], float(q[1]) + vel[1]
            else:
                ex, ey = px + vel[0], py + vel[1]
            fx_, fy_, moved = ex, ey, False
            if pts is not None and len(pts) >= 6 and not lost:
                nxt, st, _ = cv2.calcOpticalFlowPyrLK(fr[i], fr[j], pts, None, winSize=(21, 21), maxLevel=3)
                back, st2, _ = cv2.calcOpticalFlowPyrLK(fr[j], fr[i], nxt, None, winSize=(21, 21), maxLevel=3)
                good = (st.ravel() == 1) & (st2.ravel() == 1) & (np.linalg.norm((back - pts).reshape(-1, 2), axis=1) < 1.0)
                if good.sum() >= 6:
                    A, inl = cv2.estimateAffinePartial2D(pts[good], nxt[good], method=cv2.RANSAC, ransacReprojThreshold=2.0)
                    if A is not None:
                        c2 = A[:, :2] @ np.array([cx, cy]) + A[:, 2]
                        fx_, fy_ = float(c2[0]), float(c2[1])
                        da = float(np.arctan2(A[1, 0], A[0, 0])); dl = float(np.log(max(1e-3, np.hypot(A[0, 0], A[1, 0]))))
                        if abs(da) < 0.1 and abs(dl) < 0.1:   # поворот/масштаб за кадр больше — это не объект, а помеха
                            a += da; ls += dl
                        pts = nxt[good][inl.ravel() == 1].reshape(-1, 1, 2) if inl is not None else nxt[good].reshape(-1, 1, 2)
                        moved = True
            if not lost:
                sc, mx, my = find(fr[j], fx_, fy_, (0.35 if moved else 1.2) * hs + 2, [ref, recent])
                if not moved and sc < FOUND:
                    sc = 0.0   # без потока верим образцу только уверенно
                if sc >= SEEN:
                    if moved and np.hypot(mx - fx_, my - fy_) < 0.12 * hs:
                        cx, cy = fx_, fy_   # поток и образец согласны — поток точнее и плавнее
                    else:
                        cx, cy, pts = mx, my, None   # поток уехал (на помеху) — место по образцу
                    ok[j] = 1
                    # своя скорость объекта (без камеры) скачком меняться не может — иначе это помеха; объект считаем закрытым
                    if not refound and np.hypot(cx - ex, cy - ey) > max(4.0, 0.35 * hs):
                        lost, cx, cy, pts, ok[j] = 1, ex, ey, None, 0
                else:   # объект закрыт — по движению камеры и своей скорости
                    lost, cx, cy, pts, ok[j] = 1, ex, ey, None, 0
            else:
                rad = hs * min(3.0, 0.6 + 0.25 * lost)
                sc, mx, my = find(fr[j], min(max(ex, 0), w - 1), min(max(ey, 0), h - 1), rad, [ref, recent])
                if sc < FOUND and lost >= 10:   # долго не видно (склейка, ушёл из кадра) — по всему кадру, только очень уверенно
                    s2, mx2, my2 = find(fr[j], w / 2, h / 2, max(w, h), [ref])
                    if s2 >= 0.8:
                        sc, mx, my = s2, mx2, my2
                if sc >= FOUND:
                    PRED[j] = (ex, ey)
                    cx, cy, lost, ok[j], pts = mx, my, 0, 1, None
                    vel, refound = [0.0, 0.0], True   # нашёлся снова (после склейки — в другом месте): прежняя скорость не в счёт
                else:
                    cx, cy, ok[j] = ex, ey, 0; lost += 1
            was_refound, refound = refound, False
            if ok[j]:
                if sc >= 0.82:   # уверенно — образец «сейчас» обновляется (свет, ракурс меняются)
                    rr = int(hs); y0, x0 = int(round(cy)) - rr, int(round(cx)) - rr
                    if y0 >= 0 and x0 >= 0 and y0 + 2 * rr <= h and x0 + 2 * rr <= w:
                        recent = (fr[j][y0:y0 + 2 * rr, x0:x0 + 2 * rr].copy(), rr - (cx - x0), rr - (cy - y0))
                if not was_refound:   # своя скорость объекта — относительно места по движению камеры
                    qq = (C[:, :2] @ np.array([px, py]) + C[:, 2]) if C is not None else np.array([px, py])
                    vel = [0.8 * vel[0] + 0.2 * (cx - qq[0]), 0.8 * vel[1] + 0.2 * (cy - qq[1])]
            else:
                vel = [0.9 * vel[0], 0.9 * vel[1]]   # пока закрыт — своя скорость затухает
            if ok[j]:   # потерянный объект может быть и за краем кадра (едет с камерой); найденный — в кадре
                cx, cy = float(min(max(cx, 0), w - 1)), float(min(max(cy, 0), h - 1))
            P[j] = [cx, cy, a, ls]
            age += 1
            if not lost and (pts is None or len(pts) < 20 or age >= 10):   # обновить точки внутри рамки
                fresh = feats(fr[j], cx, cy, hs)
                if fresh is not None:
                    pts = fresh if pts is None else np.vstack([pts, fresh])[:120]
                age = 0
            i = j
    # потерянные куски: место, найденное после потери, обычно чуть в стороне от угаданного — разница раскладывается
    # плавно по всему куску (иначе на возврате толчок)
    i = 0
    while i < n:
        if ok[i]:
            i += 1; continue
        a = i
        while i < n and not ok[i]:
            i += 1
        b = i - 1
        if a - 1 >= 0 and b + 1 < n and ok[a - 1] and ok[b + 1]:
            # куда пришли бы, продолжая угадывать, и где нашли на самом деле (по направлению прохода)
            fwd = b + 1 > i0
            if fwd:
                ext = PRED.get(b + 1, [2 * P[b][k] - P[b - 1][k] if b - 1 >= 0 else P[b][k] for k in (0, 1)])
                err = [P[b + 1][k] - ext[k] for k in (0, 1)]
                for q in range(a, b + 1):
                    f = (q - a + 1) / (b - a + 2)
                    P[q][0] += err[0] * f; P[q][1] += err[1] * f
            else:
                ext = PRED.get(a - 1, [2 * P[a][k] - P[a + 1][k] if a + 1 < n else P[a][k] for k in (0, 1)])
                err = [P[a - 1][k] - ext[k] for k in (0, 1)]
                for q in range(a, b + 1):
                    f = (b - q + 1) / (b - a + 2)
                    P[q][0] += err[0] * f; P[q][1] += err[1] * f
    p = [[round(c[0] / w, 5), round(c[1] / h, 5), round(c[2], 5), round(c[3], 5)] for c in P]
    json.dump({"v": 2, "fps": 30, "w": W, "h": H, "i0": i0, "size": float(job.get("size") or 0.12), "corners": ncorners, "uniq": round(uniq, 3), "p": p, "ok": ok}, open(out, "w"), separators=(",", ":"))
    print(f"  ✓ слежение: {sum(ok)} из {n} кадров")


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2], sys.argv[3])
