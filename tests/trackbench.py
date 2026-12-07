"""Стенд стабилизации по объекту: искусственные ролики, где точно известно, где объект и как тряслась камера.
  python3 tests/trackbench.py [случай] [режимы через запятую]
Для каждого ролика: worker/track.py (слежение от кадра 0) + worker/motion.py (камера) → app/js/stab.mjs → где объект в готовом кадре.
Метрики (точки кадра 960×540):
  след    — ошибка слежения, средняя / 95 %;
  дрож    — дрожание объекта в готовом кадре (быстрее ~0,15 с), rms;
  рывки   — 95 % модуля второй разности положения (резкие толчки);
  цель    — среднее расстояние объекта от цели (место выбора для «Как штатив», центр для «В центр»);
  края    — доля кадров, где виден край исходника (должно быть 0)."""
import json, math, os, subprocess, sys, tempfile
import cv2
import numpy as np

sys.path.insert(0, os.path.dirname(__file__))
import stabbench as sb   # текстуры, тряска, камера

W, H, FPS, N = sb.W, sb.H, sb.FPS, sb.N
TMP = os.environ.get("SB_DIR") or tempfile.mkdtemp()
OBJTEX = sb.OBJTEX


def obj_path(case, i):
    """центр объекта в мире, его поворот (рад), масштаб"""
    t = i / FPS
    if case == "не в центре":   # стоит, но выбран у края кадра
        return 1500 + 230, 1000 + 110, 0.0, 1.0
    if case == "к краю":   # уходит вбок на ~330 точек мира и чуть вверх
        return 1500 + 330 * min(1, t / 6), 1000 - 40 * min(1, t / 6), 0.0, 1.0
    if case == "приближается":
        return 1500 + 20 * math.sin(t), 1000, 0.0, 1 + 0.6 * t / 8
    if case == "идёт":
        return 1500 + 120 * math.sin(t / 2.2), 1000 + 25 * math.sin(t / 1.3), 0.0, 1.0
    if case == "поворот+свет":
        return 1500 + 40 * math.sin(t / 1.5), 1000, math.radians(12 * math.sin(t / 1.3)), 1.0
    return 1500.0, 1000.0, 0.0, 1.0


def make(case):
    mp4, npz = os.path.join(TMP, "t_" + case + ".mp4"), os.path.join(TMP, "t_" + case + ".npz")
    if os.path.exists(mp4) and os.path.exists(npz):
        d = np.load(npz); return mp4, list(d["m"]), d["o"]
    rng = np.random.default_rng(11)
    tex = sb.texture(1)
    if case == "похожие":   # рядом с объектом — его копии (легко «перепрыгнуть»)
        tex = tex.copy()
        for dx in (-260, 260):
            tex[1000 - 60:1000 + 60, 1500 + dx - 60:1500 + dx + 60] = OBJTEX
    if case == "шум":
        tex = (tex.astype(np.float32) * 0.35 + 60).astype(np.uint8)
    amp = 26 if case == "быстрая камера" else 14
    path = sb.shake(N, amp, math.radians(1.2), 5, pan=(1.6, 0.3) if case == "быстрая камера" else (0, 0))
    frames, mats, objs = [], [], []
    for i in range(N):
        M = sb.cam_matrix(path[i])
        f = cv2.warpAffine(tex, M, (W, H), flags=cv2.INTER_LINEAR)
        wx, wy, ang, sc = obj_path(case, i)
        patch = OBJTEX
        if case == "поворот+свет":
            patch = np.clip(OBJTEX.astype(np.float32) * (1 + 0.3 * math.sin(i / 20)), 0, 255).astype(np.uint8)
        if case == "шум":
            patch = (OBJTEX.astype(np.float32) * 0.5 + 50).astype(np.uint8)
        R = np.array([[math.cos(ang) * sc, -math.sin(ang) * sc, 0], [math.sin(ang) * sc, math.cos(ang) * sc, 0], [0, 0, 1]])
        M2 = M @ np.array([[1, 0, wx], [0, 1, wy], [0, 0, 1]]) @ R @ np.array([[1, 0, -60], [0, 1, -60], [0, 0, 1]])
        pw = cv2.warpAffine(patch, M2, (W, H), flags=cv2.INTER_LINEAR)
        mk = cv2.warpAffine(np.full((120, 120), 255, np.uint8), M2, (W, H)) > 128
        f[mk] = pw[mk]
        if case == "закрытие" and 90 <= i < 108:   # столб проходит перед объектом
            sx, _ = M @ np.array([wx, wy, 1]); x0 = int(sx - 100 + (i - 90) * 12)
            f[:, max(0, x0):max(0, x0 + 45)] = (35, 35, 40)
        noise = 9 if case == "шум" else 3
        f = np.clip(f.astype(np.int16) + rng.normal(0, noise, f.shape).astype(np.int16), 0, 255).astype(np.uint8)
        frames.append(f); mats.append(M); objs.append(M @ np.array([wx, wy, 1]))
    np.savez(npz, m=np.array(mats), o=np.array(objs))
    p = subprocess.Popen(["ffmpeg", "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "bgr24", "-s", f"{W}x{H}", "-r", str(FPS), "-i", "-",
                          "-c:v", "libx264", "-crf", "20", "-pix_fmt", "yuv420p", mp4], stdin=subprocess.PIPE)
    for f in frames: p.stdin.write(f.tobytes())
    p.stdin.close(); p.wait()
    return mp4, mats, np.array(objs)


def run(case, modes):
    mp4, mats, objs = make(case)
    tj, cj = os.path.join(TMP, "tr.json"), os.path.join(TMP, "cam.json")
    x, y = objs[0]
    jf = os.path.join(TMP, "job.json"); json.dump({"x": x / W, "y": y / H, "t": 0, "size": 0.14}, open(jf, "w"))
    subprocess.run([sys.executable, "worker/track.py", mp4, jf, tj], check=True, capture_output=True)
    subprocess.run([sys.executable, "worker/motion.py", mp4, cj], check=True, capture_output=True)
    d = json.load(open(tj)); p = np.array(d["p"])[:, :2] * [W, H]
    e = np.linalg.norm(p - objs, axis=1)
    lost = len(d["ok"]) - sum(d["ok"])
    print(f"{case}: след {e.mean():.1f} / {np.percentile(e, 95):.1f} px, потерян {lost} кадр.")
    rows = []
    for mode in modes:
        parts = mode.split("@"); lvl = parts[0]; crop = next((x for x in parts[1:] if x[:1].isdigit()), "1.15"); fill = "fill" in parts
        out = os.path.join(TMP, "c.json")
        subprocess.run(["node", "tests/stabbench.mjs", tj, lvl, out, json.dumps({"crop": float(crop), "fill": fill}), cj], check=True)
        r = json.load(open(out))
        c0 = np.array([W / 2, H / 2]); pos, edge = [], 0
        for M, o, cc in zip(mats, objs, r["c"]):
            dx, dy, a, k = cc[:4]
            R = np.array([[math.cos(a), -math.sin(a)], [math.sin(a), math.cos(a)]]) * k
            pos.append(c0 + np.array([dx * W, dy * H]) + R @ (o - c0))
            Ri = np.array([[math.cos(a), math.sin(a)], [-math.sin(a), math.cos(a)]]) / k   # углы кадра → исходник
            for q in ([0, 0], [W, 0], [0, H], [W, H]):
                s = Ri @ (np.array(q, float) - c0 - np.array([dx * W, dy * H])) + c0
                if s[0] < -1 or s[0] > W + 1 or s[1] < -1 or s[1] > H + 1: edge += 1; break   # с «fill» — доля дорисованных кадров
        pos = np.array(pos)
        hf = float(np.sqrt(((pos - sb.gauss(pos, 4)) ** 2).mean()))
        jerk = float(np.percentile(np.linalg.norm(np.diff(pos, 2, axis=0), axis=1), 95))
        tgt = c0 if lvl == "center" else pos[0] if lvl == "lock" else None
        dist = f"{np.linalg.norm(pos - tgt, axis=1).mean():6.1f}" if tgt is not None else "     -"
        auto = (r["info"] or {}).get("auto")
        rows.append((mode, hf, jerk, dist, edge / len(mats), r["z"], auto))
    raw = objs
    hf0 = float(np.sqrt(((raw - sb.gauss(raw, 4)) ** 2).mean())); j0 = float(np.percentile(np.linalg.norm(np.diff(raw, 2, axis=0), axis=1), 95))
    print(f"   {'как снято':14s} дрож {hf0:5.2f}  рывки {j0:5.2f}")
    for mode, hf, jerk, dist, edge, z, auto in rows:
        print(f"   {mode + (' →' + auto if auto else ''):14s} дрож {hf:5.2f}  рывки {jerk:5.2f}  цель {dist}  края {edge * 100:3.0f} %  увеличение {z:.2f}")
    return rows


CASES = ["не в центре", "стоит", "идёт", "к краю", "приближается", "закрытие", "поворот+свет", "быстрая камера", "шум", "похожие"]
if __name__ == "__main__":
    only = sys.argv[1] if len(sys.argv) > 1 and sys.argv[1] != "all" else None
    modes = (sys.argv[2] if len(sys.argv) > 2 else "auto,mid,lock,center,center@1.4").split(",")
    for c in CASES:
        if only and c != only: continue
        run(c, modes)
