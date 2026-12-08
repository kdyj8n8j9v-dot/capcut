#!/usr/bin/env python3
"""«За человеком»: маска человека по кадрам (нейросеть Robust Video Matting, CPU, onnxruntime) — единственная функция
с ИИ в программе (по решению владельца): наложение рисуется под спикером, рука и голова остаются поверх рисунка.

    python3 worker/person.py <видео> <задание.json> <выход без расширения>   →  <выход>.person.pm (для сборки, ~1152 px)
                                                                               <выход>.person.lo.pm (для превью, ~320 px)
Задание: {"ranges": [[с, по], …]} — секунды исходника (нужны только места под наложениями «за человеком»); нет — весь файл.

Формат .pm (читают render.py PersonMatte и app/js/person.mjs): b"PM1\\n", строка JSON {fps, w, h, n, ranges}, затем
uint32 n и n пар uint32 (смещение, длина) от начала данных, затем данные: кадр — zlib от w×h байт (0…255 — доля человека).
Длина 0 — кадра нет (вне нужных мест): человека там нет. Номер кадра = round(секунда исходника × fps)."""
import json
import struct
import subprocess
import sys
import zlib
from fractions import Fraction
from pathlib import Path

import cv2
import numpy as np

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
import render as R  # noqa: E402

MODEL_URL = "https://github.com/PeterL1n/RobustVideoMatting/releases/download/v1.0.0/rvm_mobilenetv3_fp32.onnx"
MODEL = Path.home() / "tools" / "rvm_mobilenetv3_fp32.onnx"


def model():
    import onnxruntime as ort
    if not MODEL.exists():
        MODEL.parent.mkdir(parents=True, exist_ok=True)
        subprocess.run(["curl", "-sSL", "--retry", "3", "-o", str(MODEL), MODEL_URL], check=True)
    so = ort.SessionOptions()
    so.intra_op_num_threads = 4
    return ort.InferenceSession(str(MODEL), so, providers=["CPUExecutionProvider"])


def size_for(w, h, long_side):
    k = long_side / max(w, h)
    return max(2, int(round(w * k / 2)) * 2), max(2, int(round(h * k / 2)) * 2)


def frames(path, t0, t1, w, h, fps):
    """кадры [t0, t1) исходника, уменьшенные до w×h, RGB uint8 (поиск как у render.decode: грубо и точно)"""
    c0 = max(0.0, t0 - 1.0)
    vf = f"trim=start={max(0.0, t0 - c0 - 1e-6):.6f},setpts=PTS-STARTPTS,scale={w}:{h}:flags=area,format=rgb24"
    p = subprocess.Popen(["ffmpeg", "-v", "error", "-ss", f"{c0:.6f}", "-t", f"{t1 - c0:.6f}", "-i", str(path), "-an",
                          "-vf", vf, "-r", str(fps), "-f", "rawvideo", "-"], stdout=subprocess.PIPE)
    n = w * h * 3
    try:
        while True:
            b = p.stdout.read(n)
            if len(b) < n:
                break
            yield np.frombuffer(b, np.uint8).reshape(h, w, 3)
    finally:
        if p.poll() is None:
            p.kill()
        p.wait()


def write_pm(path, fps, w, h, n, ranges, mats):
    """mats: {номер кадра: uint8 h×w}"""
    data, table = bytearray(), []
    for i in range(n):
        m = mats.get(i)
        if m is None:
            table.append((len(data), 0))
            continue
        z = zlib.compress(np.ascontiguousarray(m).tobytes(), 6)
        table.append((len(data), len(z)))
        data += z
    head = json.dumps({"fps": float(fps), "w": w, "h": h, "n": n, "ranges": ranges}).encode()
    with open(path, "wb") as f:
        f.write(b"PM1\n" + head + b"\n" + struct.pack("<I", n) + b"".join(struct.pack("<II", a, b) for a, b in table))
        f.write(bytes(data))


def main(video, job, out):
    info = R.probe(video)
    fps = Fraction(info["fps"])
    dur = float(subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(video)],
                               capture_output=True, text=True, check=True).stdout.strip() or 0)
    ranges = json.loads(Path(job).read_text()).get("ranges") if job and Path(job).exists() else None
    ranges = sorted([max(0.0, float(a)), min(dur, float(b))] for a, b in (ranges or [[0, dur]]) if float(b) > float(a))
    merged = []
    for a, b in ranges:   # слить пересекающиеся, с запасом 0,5 с
        a, b = max(0.0, a - 0.5), min(dur, b + 0.5)
        if merged and a <= merged[-1][1]:
            merged[-1][1] = max(merged[-1][1], b)
        else:
            merged.append([a, b])
    W, H = size_for(info["w"], info["h"], 1152)
    w2, h2 = size_for(info["w"], info["h"], 320)
    n = int(round(dur * float(fps)))
    sess = model()
    hi, lo, done = {}, {}, 0
    for a, b in merged:
        rec = [np.zeros((1, 1, 1, 1), np.float32)] * 4   # память сети между кадрами — заново в каждом куске
        i0 = int(round(a * float(fps)))
        for k, fr in enumerate(frames(video, a, b, W, H, fps)):
            src = (fr.astype(np.float32) / 255.0).transpose(2, 0, 1)[None]
            outs = sess.run(None, {"src": src, "r1i": rec[0], "r2i": rec[1], "r3i": rec[2], "r4i": rec[3],
                                   "downsample_ratio": np.array([0.375], np.float32)})
            pha = outs[1][0, 0]
            rec = outs[2:6]
            m = np.clip(pha * 255 + 0.5, 0, 255).astype(np.uint8)
            i = i0 + k
            if 0 <= i < n:
                hi[i] = m
                lo[i] = cv2.resize(m, (w2, h2), interpolation=cv2.INTER_AREA)
            done += 1
    write_pm(out + ".person.pm", fps, W, H, n, merged, hi)
    write_pm(out + ".person.lo.pm", fps, w2, h2, n, merged, lo)
    print(f"человек: кадров {done} из {n}, маска {W}×{H} (превью {w2}×{h2})")


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2] if len(sys.argv) > 2 else None, sys.argv[3] if len(sys.argv) > 3 else "out")
