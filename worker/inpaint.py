#!/usr/bin/env python3
"""«Убрать предмет» (камера неподвижна): дорисовать место под маской на одном кадре (нейросеть LaMa, CPU, onnxruntime)
→ заплатка с мягким краем; приложение и render.py кладут её на весь отрезок клипа до цвета, под человеком.

    python3 worker/inpaint.py <видео> <задание.json> <маска.png> <выход без расширения>  →  <выход>.erase.png (RGBA, место
    заплатки), <выход>.erase.json {x, y, w, h — доли кадра исходника, moving — насколько двигается фон вокруг (0…1), model}
Задание: {"t": секунда кадра, "from", "to": секунды отрезка (проверка, двигается ли камера)}.
Маска: серая картинка с пропорциями кадра (белое — убрать), любого размера.

LaMa (advimman/lama, Apache-2.0), ONNX — Carve/LaMa-ONNX (Apache-2.0), ~200 МБ, в кэш ~/tools; в репозитории не лежит.
Без модели (нет сети/onnxruntime) — cv2.inpaint (Telea), заметно хуже; так и пишется в ответе."""
import json
import subprocess
import sys
from pathlib import Path

import cv2
import numpy as np

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
import render as R  # noqa: E402

MODEL_URL = "https://huggingface.co/Carve/LaMa-ONNX/resolve/main/lama_fp32.onnx"
MODEL = Path.home() / "tools" / "lama_fp32.onnx"
N = 512   # вход сети


def lama():
    import os
    if os.environ.get("STUDIO_NO_LAMA"):   # тесты: без скачивания модели
        return None
    try:
        import onnxruntime as ort
        if not MODEL.exists():
            MODEL.parent.mkdir(parents=True, exist_ok=True)
            subprocess.run(["curl", "-sSL", "--retry", "3", "-o", str(MODEL), MODEL_URL], check=True, timeout=600)
        so = ort.SessionOptions()
        so.intra_op_num_threads = 4
        return ort.InferenceSession(str(MODEL), so, providers=["CPUExecutionProvider"])
    except Exception as e:  # noqa: BLE001
        print(f"LaMa недоступна ({type(e).__name__}) — дорисовка попроще (cv2.inpaint)", file=sys.stderr)
        return None


def frame_at(video, t, info):
    fr = next(R.decode(video, max(0.0, t), 1.5 / float(info["fps"]), info["w"], info["h"]), None)
    if fr is None:
        raise SystemExit("кадр не прочитался")
    return np.clip(fr, 0, 1)


def fill(img, hole, sess):
    """img float32 h×w×3 (0…1), hole bool h×w → дорисованный кадр (только окрестность маски, остальное как было)"""
    h, w = hole.shape
    ys, xs = np.nonzero(hole)
    x0, x1, y0, y1 = xs.min(), xs.max() + 1, ys.min(), ys.max() + 1
    side = int(min(max(w, h), max(x1 - x0, y1 - y0) * 2.2 + 32))   # квадрат вокруг: сети нужен окружающий фон
    cx, cy = (x0 + x1) // 2, (y0 + y1) // 2
    sw, sh = min(side, w), min(side, h)
    X0, Y0 = int(np.clip(cx - sw // 2, 0, w - sw)), int(np.clip(cy - sh // 2, 0, h - sh))
    crop, m = img[Y0:Y0 + sh, X0:X0 + sw], hole[Y0:Y0 + sh, X0:X0 + sw]
    if sess is not None:
        a = cv2.resize(crop, (N, N), interpolation=cv2.INTER_AREA)
        mm = (cv2.resize(m.astype(np.float32), (N, N), interpolation=cv2.INTER_LINEAR) > 0.01).astype(np.float32)
        out = sess.run(None, {"image": a.transpose(2, 0, 1)[None].astype(np.float32), "mask": mm[None, None]})[0][0].transpose(1, 2, 0)
        if out.max() > 2:
            out = out / 255.0
        res = cv2.resize(np.clip(out, 0, 1).astype(np.float32), (sw, sh), interpolation=cv2.INTER_CUBIC)
    else:
        u8 = (crop * 255 + 0.5).astype(np.uint8)
        res = cv2.inpaint(u8, m.astype(np.uint8) * 255, 5, cv2.INPAINT_TELEA).astype(np.float32) / 255
    out = img.copy()
    out[Y0:Y0 + sh, X0:X0 + sw] = res
    return out


def main(video, job, mask_png, out):
    j = json.loads(Path(job).read_text())
    info = R.probe(video)
    w, h = info["w"], info["h"]
    t = float(j.get("t", 0))
    img = frame_at(video, t, info)
    mk = cv2.imread(mask_png, cv2.IMREAD_GRAYSCALE)
    if mk is None:
        raise SystemExit("маска не прочиталась")
    hole = cv2.resize(mk, (w, h), interpolation=cv2.INTER_LINEAR) > 127
    if not hole.any():
        raise SystemExit("маска пустая")
    r = max(2, int(round(0.006 * max(w, h))))   # чуть шире нарисованного: тень и ореол предмета тоже уходят
    hole = cv2.dilate(hole.astype(np.uint8), cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * r + 1, 2 * r + 1))) > 0
    sess = lama()
    done = fill(img, hole, sess)
    # мягкий край: внутри — заплатка целиком, наружу на r точек плавно сходит на нет
    alpha = cv2.GaussianBlur(cv2.dilate(hole.astype(np.float32), cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * r + 1, 2 * r + 1))), (0, 0), r / 2)
    alpha = np.maximum(alpha, hole.astype(np.float32))
    ys, xs = np.nonzero(alpha > 1 / 255)
    x0, x1, y0, y1 = xs.min(), xs.max() + 1, ys.min(), ys.max() + 1
    rgba = np.dstack([done[y0:y1, x0:x1], alpha[y0:y1, x0:x1, None]])
    cv2.imwrite(out + ".erase.png", cv2.cvtColor((np.clip(rgba, 0, 1) * 255 + 0.5).astype(np.uint8), cv2.COLOR_RGBA2BGRA))
    # двигается ли камера: фон вокруг заплатки на кадрах отрезка против кадра заплатки (после лёгкого размытия)
    ring = (alpha > 0) & ~hole
    ring = cv2.dilate(ring.astype(np.uint8), np.ones((9, 9), np.uint8), iterations=max(1, r // 2)) > 0
    ring &= ~hole
    a, b = float(j.get("from", t)), float(j.get("to", t))
    ref = cv2.GaussianBlur(img, (0, 0), 2)
    moves = []
    for k in range(8):
        tk = a + (b - a) * (k + 0.5) / 8
        if abs(tk - t) < 0.2:
            continue
        f = next(R.decode(video, tk, 1.5 / float(info["fps"]), w, h), None)
        if f is not None and ring.any():
            moves.append(float(np.abs(cv2.GaussianBlur(np.clip(f, 0, 1), (0, 0), 2) - ref)[ring].mean()))
    moving = round(float(np.percentile(moves, 75)) if moves else 0.0, 4)
    meta = {"x": x0 / w, "y": y0 / h, "w": (x1 - x0) / w, "h": (y1 - y0) / h, "pw": int(x1 - x0), "ph": int(y1 - y0),
            "t": t, "moving": moving, "model": "lama" if sess is not None else "telea"}
    Path(out + ".erase.json").write_text(json.dumps(meta))
    print(f"заплатка {x1 - x0}×{y1 - y0}, фон вокруг меняется на {moving:.3f}, {meta['model']}")


if __name__ == "__main__":
    main(*sys.argv[1:5])
