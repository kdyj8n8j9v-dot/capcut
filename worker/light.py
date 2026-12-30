#!/usr/bin/env python3
"""«Выровнять свет»: телефон сам меняет экспозицию и баланс белого посреди дубля — кадр то темнеет, то желтеет скачком.
Сборщик меряет каждый кадр копии для монтажа (та же копия, что в превью) и даёт множители R, G, B по времени, которые
возвращают кадр к плавному (сглаженному за ~3 с) уровню. Превью (gl.js uGain) и render.py умножают кадр на них — одна формула.

    python3 worker/light.py <видео> <выход.json>   →  {"fps": частота копии, "g": [[r, g, b], …]} — каждый кадр от начала файла

Замер: середина кадра (80 %), без пересвеченных и чёрных точек, среднее логарифма каждого цвета. Плавный уровень — гаусс
σ = 1,5 с по времени (края — отражением). Множитель = exp(плавный − замер), в пределах ×0,6…×1,7."""
import json
import subprocess
import sys

import numpy as np

W = 96
SIGMA_S = 1.5


def measure(video):
    """замер каждого кадра (скачок телефона — за кадр-два: реже мерить — поправка размажется) → (частота, [[lr, lg, lb]…])"""
    out = subprocess.run(["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height,r_frame_rate", "-of", "csv=p=0", video],
                         capture_output=True, text=True, check=True).stdout.strip().split(",")
    w0, h0 = int(out[0]), int(out[1])
    a, b = (out[2].split("/") + ["1"])[:2]
    fps = min(60.0, float(a) / float(b or 1))
    p = subprocess.Popen(["ffmpeg", "-v", "error", "-i", video, "-an", "-vf", f"fps={fps:.6f},scale={W}:-2:flags=area,format=rgb24", "-f", "rawvideo", "-"],
                         stdout=subprocess.PIPE)
    h = int(round(h0 * W / w0 / 2)) * 2
    n = W * h * 3
    L = []
    while True:
        b = p.stdout.read(n)
        if len(b) < n:
            break
        f = np.frombuffer(b, np.uint8).reshape(h, W, 3)[int(h * 0.1):int(h * 0.9), int(W * 0.1):int(W * 0.9)].reshape(-1, 3) / 255.0
        ok = (f.max(1) < 0.97) & (f.min(1) > 0.02)
        L.append(np.log(f[ok] + 0.01).mean(0) if ok.mean() > 0.05 else (L[-1] if L else np.zeros(3)))
    p.wait()
    return fps, np.array(L, np.float64)


def gains(L, fps):
    if len(L) < 3:
        return np.ones((len(L), 3))
    s = SIGMA_S * fps
    r = int(3 * s)
    k = np.exp(-np.arange(-r, r + 1) ** 2 / (2 * s * s))
    k /= k.sum()
    pad = np.pad(L, ((r, r), (0, 0)), mode="reflect" if len(L) > r else "edge")
    T = np.stack([np.convolve(pad[:, c], k, mode="valid") for c in range(3)], 1)
    return np.clip(np.exp(T - L), 0.6, 1.7)


def main(video, out):
    fps, L = measure(video)
    g = gains(L, fps)
    json.dump({"fps": round(fps, 4), "g": [[round(float(x), 3) for x in row] for row in g]}, open(out, "w"))
    if len(g):
        print(f"свет: кадров {len(g)}, поправка от ×{g.min():.2f} до ×{g.max():.2f}")


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
