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


def weighted_similarity(p0, p1, wt):
    """подобие (сдвиг, поворот, масштаб) по точкам с весами — наименьшие квадраты"""
    wt = wt / wt.sum()
    m0, m1 = (p0 * wt[:, None]).sum(0), (p1 * wt[:, None]).sum(0)
    a, b = p0 - m0, p1 - m1
    sxx = (wt * (a[:, 0] * b[:, 0] + a[:, 1] * b[:, 1])).sum()
    sxy = (wt * (a[:, 0] * b[:, 1] - a[:, 1] * b[:, 0])).sum()
    nn = (wt * (a ** 2).sum(1)).sum()
    ca, sa = sxx / nn, sxy / nn
    R = np.array([[ca, -sa], [sa, ca]])
    return np.hstack([R, (m1 - R @ m0)[:, None]])


def _small(g):
    """половинный размер, размытый: зерно и блоки сжатия (в лёгкой копии на гладком небе они стоят на месте) не мешают"""
    s = cv2.resize(g, (g.shape[1] // 2, g.shape[0] // 2), interpolation=cv2.INTER_AREA).astype(np.float32)
    return cv2.GaussianBlur(s, (0, 0), 2.0)


def _cost(a, b, A):
    """насколько кадры не совпали при движении A (средняя разница по общей части, в половинном размере)"""
    A2 = A.copy(); A2[:, 2] /= 2
    h, w = a.shape
    wa = cv2.warpAffine(a, A2, (w, h), flags=cv2.INTER_LINEAR, borderValue=-1)
    m = wa >= 0
    m[: h // 20], m[-h // 20:], m[:, : w // 20], m[:, -w // 20:] = False, False, False, False
    return float(np.abs(wa[m] - b[m]).mean()) if m.sum() > 100 else 1e9


def _ecc(a, b, A):
    init = A.astype(np.float32).copy(); init[:, 2] /= 2
    inv = cv2.invertAffineTransform(init).astype(np.float32)   # ECC ищет «кадр b → кадр a»
    _, Wm = cv2.findTransformECC(a, b, inv, cv2.MOTION_EUCLIDEAN, (cv2.TERM_CRITERIA_EPS | cv2.TERM_CRITERIA_COUNT, 50, 1e-5), None, 1)
    E = cv2.invertAffineTransform(Wm).astype(np.float64); E[:, 2] *= 2
    return E


_win = {}


def check_dense(prev, g, A, weak):
    """проверка по всему изображению: там, где углов мало (небо, стена, вода), поток по углам может зацепиться за зерно сжатия.
    Кандидаты: движение по углам, ECC от него, ECC от фазовой корреляции; берётся то, при котором кадры совпадают лучше."""
    a, b = _small(prev), _small(g)
    s = float(np.hypot(A[0, 0], A[1, 0]))
    best, bc = A, _cost(a, b, A)
    starts = [A]
    if weak:
        if a.shape not in _win:
            _win[a.shape] = cv2.createHanningWindow(a.shape[::-1], cv2.CV_32F)
        win = _win[a.shape]
        (sx, sy), _ = cv2.phaseCorrelate(a, b, win)
        starts.append(np.array([[1, 0, 2 * sx], [0, 1, 2 * sy]], float))
    for st in starts:
        try:
            E = _ecc(a, b, st)
        except cv2.error:
            continue
        E[:, :2] *= s   # масштаб — из углов (ECC его не ищет)
        c = _cost(a, b, E)
        if c < bc * 0.97:
            best, bc = E, c
    return best


def main(src, out, src_fps=None):
    info = json.loads(subprocess.run(["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height",
                                      "-of", "json", src], capture_output=True, text=True, check=True).stdout)["streams"][0]
    W, H = int(info["width"]), int(info["height"])
    k = 960.0 / max(W, H)
    w, h = max(16, int(W * k) // 2 * 2), max(16, int(H * k) // 2 * 2)
    c = np.array([w / 2, h / 2])
    G = 8   # сетка 8×8: точки по всему кадру, чтобы крупный движущийся предмет не перевесил фон
    cw, ch = w / G, h / G

    def detect(g, have=None):
        """углы по всему кадру (порог — от самого сильного угла кадра: на гладком небе и градиенте точек не будет —
        там поток врёт), не больше 8 на клетку сетки, клетки с точками пропускаются"""
        cnt = np.zeros(G * G, int)
        if have is not None and len(have):
            np.add.at(cnt, cell_of(have.reshape(-1, 2)), 1)
        q = cv2.goodFeaturesToTrack(g, maxCorners=3000, qualityLevel=0.01, minDistance=7, blockSize=7)
        if q is None:
            return have
        q = q.reshape(-1, 2)   # от сильных к слабым
        take = []
        for p, cl in zip(q, cell_of(q)):
            if cnt[cl] < 8:
                cnt[cl] += 1; take.append(p)
        new = np.array(take, np.float32).reshape(-1, 1, 2) if take else None
        if have is None or not len(have):
            return new
        return have if new is None else np.vstack([have, new])

    def cell_of(p):
        return np.clip((p[:, 1] // ch).astype(int), 0, G - 1) * G + np.clip((p[:, 0] // cw).astype(int), 0, G - 1)

    m, q, cuts, prev, pts, age, last = [], [], [], None, None, 0, None
    for fi, g in enumerate(frames(src, w, h)):
        if prev is None:
            m.append([0, 0, 0, 0]); q.append(1.0)
        else:
            if pts is None or len(pts) < 150 or age >= 8:
                pts = detect(prev, pts if pts is not None and len(pts) else None)
                age = 0
            step, qual = None, 0.0
            if pts is not None and len(pts) >= 8:
                nxt, st, _ = cv2.calcOpticalFlowPyrLK(prev, g, pts, None, winSize=(25, 25), maxLevel=4,
                                                      criteria=(cv2.TERM_CRITERIA_EPS | cv2.TERM_CRITERIA_COUNT, 30, 0.01))
                back, st2, _ = cv2.calcOpticalFlowPyrLK(g, prev, nxt, None, winSize=(25, 25), maxLevel=4)
                good = (st.ravel() == 1) & (st2.ravel() == 1) & (np.linalg.norm((back - pts).reshape(-1, 2), axis=1) < 0.7)
                if good.sum() >= 8:
                    p0, p1 = pts[good].reshape(-1, 2), nxt[good].reshape(-1, 2)
                    # веса: каждая клетка сетки — один голос (иначе текстурный предмет с кучей точек перетянет фон)
                    A, inl = cv2.estimateAffinePartial2D(p0, p1, method=cv2.RANSAC, ransacReprojThreshold=1.5, maxIters=3000, confidence=0.999)
                    if A is not None:
                        inl = inl.ravel() == 1
                        cells_in = len(set(cell_of(p0[inl])))
                        # уточнение: по клеткам — медиана остатков, точки фона из всех клеток с согласным движением
                        pred = p0 @ A[:, :2].T + A[:, 2]
                        err = np.linalg.norm(pred - p1, axis=1)
                        keep = err < 1.5
                        if keep.sum() >= 8:
                            ww = 1.0 / np.bincount(cell_of(p0[keep]), minlength=G * G)[cell_of(p0[keep])]
                            A = weighted_similarity(p0[keep], p1[keep], ww)
                        if cells_in < 10:   # углы почти только на одном-двух местах — проверка по всему изображению
                            A = check_dense(prev, g, A, True)
                        s_ = float(np.hypot(A[0, 0], A[1, 0]))
                        cc = A[:, :2] @ c + A[:, 2]   # куда ушёл центр кадра
                        step = [float((cc[0] - c[0]) / w), float((cc[1] - c[1]) / h), float(np.arctan2(A[1, 0], A[0, 0])), float(np.log(max(1e-3, s_)))]
                        qual = cells_in / (G * G)
                        last = step
                        # дальше ведём только точки фона (на предмете точки уехали бы вместе с ним)
                        inside = keep & (p1[:, 0] >= 0) & (p1[:, 0] < w) & (p1[:, 1] >= 0) & (p1[:, 1] < h)
                        pts = p1[inside].reshape(-1, 1, 2).astype(np.float32)
                else:
                    pts = None
            # склейка: почти ничего не совпало, а кадры сильно разные
            if (step is None or qual < 0.08) and float(np.abs(g.astype(np.int16) - prev.astype(np.int16)).mean()) > 25:
                cuts.append(fi); step, qual, last, pts = [0, 0, 0, 0], 0.0, None, None
            m.append(step)   # None — не нашлось: среднее соседей
            q.append(round(qual, 3))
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
    json.dump({"v": 2, "fps": 30, "w": W, "h": H, **({"src_fps": sf} if sf else {}), "m": [[round(x, 6) for x in s] for s in m], "q": q, "cuts": cuts}, open(out, "w"), separators=(",", ":"))
    print(f"  ✓ движение камеры: {len(m)} кадров, склеек {len(cuts)}, надёжность {np.mean(q):.2f}")


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2], sys.argv[3] if len(sys.argv) > 3 else None)
