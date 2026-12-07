"""Стенд стабилизации: искусственные ролики с известной тряской → worker/motion.py → app/js/stab.mjs → остаток тряски.
  python3 tests/stabbench.py [уровень=mid] [только_случай]
Остаток: путь центра и углов кадра «в мире» (настоящая камера ∘ поправка) минус его сглаженный путь, rms в точках 960 px.
Края: доля кадров, где поправка открывает край исходника (должно быть 0)."""
import json, math, os, subprocess, sys, tempfile
import cv2
import numpy as np

W, H, FPS, N = 960, 540, 30, 240
rng = np.random.default_rng(7)
TMP = os.environ.get("SB_DIR") or tempfile.mkdtemp()


def texture(seed, low=False):
    r = np.random.default_rng(seed)
    big = (3000, 2000)
    if low:   # «небо»: плавный градиент, мягкие облака; внизу узкая полоса земли с деталями (как съёмка неба над городом)
        y = np.linspace(0, 1, big[1])[:, None]
        img = (90 + 120 * y) * np.ones((1, big[0]))
        img = np.stack([img * 0.7, img * 0.85, img], -1)
        cl = cv2.GaussianBlur(r.normal(0, 1, (big[1] // 8, big[0] // 8)).astype(np.float32), (0, 0), 6)
        img += cv2.resize(cl, big)[:, :, None] * 120
        det = cv2.resize(r.integers(0, 255, (100, 600, 3)).astype(np.float32), (big[0], 620), interpolation=cv2.INTER_NEAREST)
        img[1090:1710] = det * 0.6
    else:
        img = cv2.resize(r.integers(0, 255, (200, 300, 3)).astype(np.float32), big, interpolation=cv2.INTER_CUBIC)
        img += cv2.resize(r.integers(-60, 60, (800, 1200, 3)).astype(np.float32), big, interpolation=cv2.INTER_LINEAR)
        for _ in range(300):
            p = (int(r.integers(0, big[0])), int(r.integers(0, big[1])))
            cv2.rectangle(img, p, (p[0] + int(r.integers(10, 120)), p[1] + int(r.integers(10, 120))), [float(x) for x in r.integers(0, 255, 3)], -1)
    return np.clip(img, 0, 255).astype(np.uint8)


def shake(n, amp, rot, seed, pan=(0.0, 0.0)):
    r = np.random.default_rng(seed)
    t = np.arange(n) / FPS
    x = pan[0] * t * FPS + sum(amp * r.uniform(0.3, 1) * np.sin(2 * np.pi * f * t + r.uniform(0, 6)) for f in r.uniform(1.5, 9, 5)) / 2
    y = pan[1] * t * FPS + sum(amp * r.uniform(0.3, 1) * np.sin(2 * np.pi * f * t + r.uniform(0, 6)) for f in r.uniform(1.5, 9, 5)) / 2
    a = sum(rot * r.uniform(0.3, 1) * np.sin(2 * np.pi * f * t + r.uniform(0, 6)) for f in r.uniform(1, 6, 3)) / 2
    s = 1 + 0.01 * np.sin(2 * np.pi * 0.7 * t)
    return np.stack([x, y, a, s], 1)


def cam_matrix(c):
    """мир (текстура) → кадр: кадр = R(a)·s·(мир − центр_камеры) + центр кадра"""
    x, y, a, s = c
    cx, cy = 1500 + x, 1000 + y
    R = np.array([[math.cos(a), -math.sin(a)], [math.sin(a), math.cos(a)]]) * s
    return np.hstack([R, (np.array([W / 2, H / 2]) - R @ np.array([cx, cy]))[:, None]])


OBJTEX = np.clip(cv2.resize(np.random.default_rng(9).integers(0, 255, (12, 12, 3)).astype(np.float32), (120, 120), interpolation=cv2.INTER_NEAREST), 0, 255).astype(np.uint8)
OBJ = lambda i: (1500 + 60 * math.sin(i / 50), 1000 + 30 * math.sin(i / 37))   # центр предмета в мире


def make(case):
    mp4, npz = os.path.join(TMP, case + ".mp4"), os.path.join(TMP, case + ".npz")
    if os.path.exists(mp4) and os.path.exists(npz):
        return mp4, list(np.load(npz)["m"]), (N // 2 if case == "склейка" else None)
    tex = texture(1, low=case == "мало деталей")
    tex2 = texture(2)
    amp, rot = (14, math.radians(1.0))
    path = shake(N, amp, rot, 3, pan=(1.2, 0.2) if case == "панорама" else (0, 0))
    if case == "сильная":   # середина ролика — очень сильная тряска
        k = np.ones(N); k[90:150] = 5
        path[:, 0] = path[:, 0] * k; path[:, 1] *= k
    frames, mats = [], []
    for i in range(N):
        M = cam_matrix(path[i])
        src = tex2 if (case == "склейка" and i >= N // 2) else tex
        f = cv2.warpAffine(src, M, (W, H), flags=cv2.INTER_LINEAR)
        if case == "передний план":   # крупный предмет едет через кадр (свой текстурный прямоугольник)
            ox = int(-300 + i * 6); oy = 120
            obj = cv2.resize(tex2[:400, :500], (420, 330))
            x0, x1 = max(0, ox), min(W, ox + 420)
            if x1 > x0: f[oy:oy + 330, x0:x1] = obj[:, x0 - ox:x1 - ox]
        if case.startswith("объект"):   # предмет (своя текстура) медленно идёт по миру; его и ведём
            wx, wy = OBJ(i)
            hard = case == "объект-сложный"   # предмет поворачивается, свет меняется, его ненадолго закрывает столб
            ang = math.radians(10 * math.sin(i / 40)) if hard else 0.0
            Rr = np.array([[math.cos(ang), -math.sin(ang), 0], [math.sin(ang), math.cos(ang), 0], [0, 0, 1]])
            M2 = M @ np.array([[1, 0, wx], [0, 1, wy], [0, 0, 1]]) @ Rr @ np.array([[1, 0, -60], [0, 1, -60], [0, 0, 1]])
            patch = np.clip(OBJTEX.astype(np.float32) * (1 + 0.25 * math.sin(i / 25)), 0, 255).astype(np.uint8) if hard else OBJTEX
            pw = cv2.warpAffine(patch, M2, (W, H), flags=cv2.INTER_LINEAR)
            mk = cv2.warpAffine(np.full((120, 120), 255, np.uint8), M2, (W, H)) > 128
            f[mk] = pw[mk]
            if hard and 100 <= i < 114:   # столб проходит перед предметом
                sx, _ = (M @ np.array([wx, wy, 1])); x0 = int(sx - 90 + (i - 100) * 13)
                f[:, max(0, x0):max(0, x0 + 40)] = (40, 40, 45)
        f = np.clip(f.astype(np.int16) + rng.normal(0, 3, f.shape).astype(np.int16), 0, 255).astype(np.uint8)
        frames.append(f); mats.append(M)
    np.savez(npz, m=np.array(mats))
    p = subprocess.Popen(["ffmpeg", "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "bgr24", "-s", f"{W}x{H}", "-r", str(FPS), "-i", "-",
                          "-c:v", "libx264", "-crf", "20", "-pix_fmt", "yuv420p", mp4], stdin=subprocess.PIPE)
    for f in frames: p.stdin.write(f.tobytes())
    p.stdin.close(); p.wait()
    return mp4, mats, (N // 2 if case == "склейка" else None)


def gauss(a, s):
    k = np.exp(-np.arange(-3 * s, 3 * s + 1) ** 2 / (2 * s * s)); k /= k.sum()
    pad = np.pad(a, ((len(k) // 2, len(k) // 2), (0, 0)), mode="reflect")
    return np.stack([np.convolve(pad[:, j], k, "valid") for j in range(a.shape[1])], 1)


def evaluate(mats, corr, cut):
    """точки выходного кадра → исходный кадр (поправка, как render.py stab_matrix) → мир (обратная камера)"""
    pts = np.array([[W / 2, H / 2], [0, 0], [W, 0], [0, H], [W, H]], float)
    world, edge = [], 0
    for M, (dx, dy, a, k) in zip(mats, corr):
        R = np.array([[math.cos(a), math.sin(a)], [-math.sin(a), math.cos(a)]]) / k
        c = np.array([W / 2, H / 2])
        s = (R @ (pts - c - np.array([dx * W, dy * H])).T).T + c
        if (s[1:, 0] < -1).any() or (s[1:, 0] > W + 1).any() or (s[1:, 1] < -1).any() or (s[1:, 1] > H + 1).any(): edge += 1
        Mi = cv2.invertAffineTransform(M)
        world.append(((Mi[:, :2] @ s.T).T + Mi[:, 2]).ravel())
    world = np.array(world)
    segs = [(0, len(world))] if cut is None else [(0, cut), (cut, len(world))]
    res = []
    for a, b in segs:
        w = world[a:b]
        res.append(w - gauss(w, 4))   # дрожание быстрее ~0,3 с
    r = np.concatenate(res)
    return float(np.sqrt((r ** 2).mean())), edge / len(mats)


def main():
    level = sys.argv[1] if len(sys.argv) > 1 else "mid"
    only = sys.argv[2] if len(sys.argv) > 2 else None
    opt = sys.argv[3] if len(sys.argv) > 3 else "{}"
    cases = ["обычная", "панорама", "передний план", "склейка", "мало деталей", "сильная", "объект", "объект-сложный"]
    tot = []
    for case in cases:
        if only and case != only: continue
        mp4, mats, cut = make(case)
        mj = os.path.join(TMP, "m.json"); cj = os.path.join(TMP, "c.json")
        if case.startswith("объект"):   # стабилизация по объекту: track.py с кадра 0, точка — центр предмета
            x, y = mats[0] @ np.array([*OBJ(0), 1])
            jf = os.path.join(TMP, "job.json"); json.dump({"x": x / W, "y": y / H, "t": 0, "size": 0.2}, open(jf, "w"))
            subprocess.run([sys.executable, "worker/track.py", mp4, jf, mj], check=True, capture_output=True)
            cam = os.path.join(TMP, "cam.json"); subprocess.run([sys.executable, "worker/motion.py", mp4, cam], check=True, capture_output=True)
        else:
            subprocess.run([sys.executable, "worker/motion.py", mp4, mj], check=True, capture_output=True)
        subprocess.run(["node", "tests/stabbench.mjs", mj, level, cj, opt] + ([cam] if case.startswith("объект") else []), check=True)
        r = json.load(open(cj))
        raw, _ = evaluate(mats, [[0, 0, 0, 1]] * len(mats), cut)
        got, edge = evaluate(mats, r["c"], cut)
        if case.startswith("объект"):   # где предмет в готовом кадре: дрожание и уход от места выбора
            out = []
            for i, (M, (dx, dy, a, k)) in enumerate(zip(mats, r["c"])):
                sp = M @ np.array([*OBJ(i), 1]); c0 = np.array([W / 2, H / 2])
                R = np.array([[math.cos(a), -math.sin(a)], [math.sin(a), math.cos(a)]]) * k
                out.append(c0 + np.array([dx * W, dy * H]) + R @ (sp - c0))
            out = np.array(out); rawp = np.array([M @ np.array([*OBJ(i), 1]) for i, M in enumerate(mats)])
            hfo = lambda p: float(np.sqrt(((p - gauss(p, 4)) ** 2).mean()))
            jerk = lambda p: float(np.percentile(np.linalg.norm(np.diff(p, 2, axis=0), axis=1), 95))
            print(f"  предмет: дрожание {hfo(rawp):.2f} → {hfo(out):.2f} px, рывки {jerk(rawp):.2f} → {jerk(out):.2f}, уход от места {np.abs(out - out[0]).max():.1f} px")
        tot.append(raw / max(got, 1e-6))
        print(f"{case:14s} тряска {raw:6.2f} → {got:5.2f} px  (в {raw / max(got, 1e-6):5.1f} раз)  {("авто→" + str(r["info"].get("auto"))) if r["info"] and r["info"].get("auto") else ""}  увеличение {r["z"]:.3f}  полн. {r["k"]:.2f}  оценка в {r["info"]["ratio"] if r["info"] else 0:.0f} раз  края {edge * 100:.0f} %")
    print(f"итог: среднее уменьшение в {np.exp(np.mean(np.log(tot))):.1f} раз")


if __name__ == "__main__":
    main()
