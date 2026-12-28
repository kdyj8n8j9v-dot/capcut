"""Сверка превью и сборщика (после node tests/parity.mjs <папка>): python3 tests/parity.py <папка> — печатает расхождения, код 1 при ошибке."""
import json, math, sys
from pathlib import Path
import cv2, numpy as np
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import grade as G, render
d = Path(sys.argv[1]); bad = 0
rd = lambda n: cv2.imread(str(d / n))[..., ::-1].astype(np.float32) / 255
src = rd("gl_src.png")
for k in render.PFX:
    if k == "trail":
        continue
    py = render.apply_pfx(src.copy(), render.pfx_at([{"kind": k, "start": 0, "end": 10, "amount": 0.8}], 1.03))
    m = np.abs(py - rd(f"gl_{k}.png")).mean() * 255
    bad += m > 2.5
    print(f"{'✗' if m > 2.5 else '✓'} {k:9s} {m:5.2f}/255")
for k in ["glitch", "wave", "hue", "kaleido", "tvoff", "chroma"]:   # с «Частотой» ×3
    py = render.apply_pfx(src.copy(), render.pfx_at([{"kind": k, "start": 0, "end": 2, "amount": 0.8, "rate": 3}], 1.03))
    m = np.abs(py - rd(f"gl_{k}_r3.png")).mean() * 255
    bad += m > 2.5
    print(f"{'✗' if m > 2.5 else '✓'} {k:9s} ×3 {m:5.2f}/255")
M = render.stab_matrix(G.frame_matrix({"scale": 1.1, "x": 0.03, "y": -0.02, "rot": 4}, 270, 480, 270, 480),
                       {"t0": 0, "fps": 30, "z": 1.0, "c": [[0.02, -0.03, 0.05, math.log(1.08)]]}, 0, 270, 480)
m = np.abs(cv2.warpAffine(src, M, (270, 480), flags=cv2.INTER_LINEAR | cv2.WARP_INVERSE_MAP) - rd("gl_stab.png")).mean() * 255
bad += m > 2.5; print(f"{'✗' if m > 2.5 else '✓'} стабилизация {m:.2f}/255")
Mx = G.frame_matrix({"scale": 1.1, "x": 0.03, "y": -0.02, "rot": 4}, 270, 480, 270, 480)
m = np.abs(cv2.warpAffine(cv2.flip(src, 1), Mx, (270, 480), flags=cv2.INTER_LINEAR | cv2.WARP_INVERSE_MAP) - rd("gl_flip.png")).mean() * 255
print(("✓" if m < 2 else "✗") + f" отражение клипа {m:.2f}/255"); bad = bad or m >= 2
Mf = render.stab_matrix(G.frame_matrix({}, 270, 480, 270, 480), {"t0": 0, "fps": 30, "z": 1.0, "c": [[0.12, -0.08, 0.06, math.log(1.02)]]}, 0, 270, 480)
pf = render.stab_fill(src, Mf, cv2.warpAffine(src, Mf, (270, 480), flags=cv2.INTER_LINEAR | cv2.WARP_INVERSE_MAP), 270, 480)
m = np.abs(pf - rd("gl_stabfill.png")).mean() * 255
bad += m > 2.5; print(f"{'✗' if m > 2.5 else '✓'} дорисовка краёв {m:.2f}/255")
Mb = G.frame_matrix({"scale": 0.55, "x": 0.1, "rot": 8}, 270, 480, 270, 480)
wb = cv2.warpAffine(src, Mb, (270, 480), flags=cv2.INTER_LINEAR | cv2.WARP_INVERSE_MAP)
for k, bg, lim in (("bgblur", {"kind": "blur", "a": 0.6}, 4), ("bgcolor", {"kind": "color", "color": "#3366cc"}, 1.5)):
    m = np.abs(render.canvas_bg(src, Mb, wb, 270, 480, bg) - rd(f"gl_{k}.png")).mean() * 255
    bad += m > lim; print(f"{'✗' if m > lim else '✓'} фон клипа {k} {m:.2f}/255")
CG = {"saturation": 0.2, "curves": {"l": [[0, 0.05], [0.3, 0.22], [0.7, 0.8], [1, 0.97]], "r": [[0, 0], [0.5, 0.56], [1, 1]], "b": [[0.2, 0.1], [1, 1]]},
      "wheels": {"lift": [0.1, -0.2, 0.05], "gamma": [-0.3, 0.1, 0.1], "gain": [0.2, 0.3, -0.1]}}
m = np.abs(G.color(src, G.settings(CG)) - rd("gl_curves.png")).mean() * 255
bad += m > 1.5; print(f"{'✗' if m > 1.5 else '✓'} кривые и колёса цвета {m:.2f}/255")
m = np.abs(G.color(src, G.settings({"lut": {"file": str(Path(__file__).parent / "warm.cube"), "k": 0.8}})) - rd("gl_lut.png")).mean() * 255
moved = np.abs(rd("gl_lut.png") - G.color(src, G.settings({}))).mean() * 255   # LUT правда меняет цвет (сверка не пустая)
bad += m > 1.5 or moved < 3; print(f"{'✗' if m > 1.5 or moved < 3 else '✓'} LUT .cube {m:.2f}/255 (сдвиг цвета {moved:.1f})")
T = Path(__file__).parent
LS = {"saturation": 0.3, "contrast": 0.2, "luts": [{"file": str(T / "cool.cube"), "k": 0.6, "pre": True}, {"file": str(T / "warm.cube"), "k": 0.8}, {"file": str(T / "cool.cube"), "off": True}, {"file": str(T / "cool.cube"), "k": 0.5}]}
m = np.abs(G.color(src, G.settings(LS)) - rd("gl_luts.png")).mean() * 255
moved = np.abs(rd("gl_luts.png") - G.color(src, G.settings({"saturation": 0.3, "contrast": 0.2}))).mean() * 255
bad += m > 1.5 or moved < 3; print(f"{'✗' if m > 1.5 or moved < 3 else '✓'} стопка LUT (до и после коррекции) {m:.2f}/255 (сдвиг цвета {moved:.1f})")
worst = {}
for k, t, s, x, y, r, rate in json.load(open(d / "motion.json")):
    p = render.fx_frame([{"kind": k, "start": 0.1, "end": 3.1, "amount": 1.2, "rate": rate}], t)
    worst[k] = max(worst.get(k, 0), abs(p[0] - s), abs(p[1] - x), abs(p[2] - y), abs(p[3] - r))
off = [k for k, v in worst.items() if v > 1e-6]
bad += len(off); print(("✗ движение кадра расходится: " + ", ".join(off)) if off else f"✓ движение кадра: {len(worst)} эффектов совпадают")
sys.exit(1 if bad else 0)
