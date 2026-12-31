#!/usr/bin/env python3
"""Сверка превью (gl.js) и сборщика (render.py) для «Вырезать человека» и «Размыть фон» — кадры из tests/personparity.mjs"""
import json
import sys
from pathlib import Path

import cv2
import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import render as R  # noqa: E402

d = Path(sys.argv[1])
rd = lambda n: cv2.cvtColor(cv2.imread(str(d / f"{n}.png")), cv2.COLOR_BGR2RGB).astype(np.float32) / 255
j = json.loads((d / "data.json").read_text())
base, src = rd("base"), rd("src")
H, W = base.shape[:2]
m1 = np.array(j["m1"], np.uint8).reshape(120, 80)
m2 = np.array(j["m2"], np.uint8).reshape(160, 90)
mv = cv2.resize(m2.astype(np.float32) / 255, (W, H), interpolation=cv2.INTER_LINEAR)   # кадр 1:1 — маска растянута, как в FS_FRAME
bad = 0


def cmp(name, ours, tol_mean=1.2, tol_p99=8):
    global bad
    gl = rd(name)
    e = np.abs(np.clip(ours, 0, 1) - gl) * 255
    ok = e.mean() <= tol_mean and np.percentile(e, 99) <= tol_p99
    bad += not ok
    print(f"  {'✓' if ok else '✗'} {name}: среднее {e.mean():.2f}/255, 99 % ≤ {np.percentile(e, 99):.1f}")


cmp("cut", R.cut_layers(base, [(src, m1, j["A"], 0.85)]))
cmp("pbg", R.person_bg(base, mv, {"blur": 0.7, "dim": 0.4, "desat": 0.5}))
cmp("both", R.cut_layers(R.person_bg(base, mv, {"blur": 0.7}), [(src, m1, j["A"], 1.0)]))
# заплатка: кадр клипа — от превью (framed.png: сам кадр сверен в parity.sh), заплатка и маска — формулой сборщика
import grade as G  # noqa: E402
pt = cv2.cvtColor(cv2.imread(str(d / "patch.png"), cv2.IMREAD_UNCHANGED), cv2.COLOR_BGRA2RGBA).astype(np.float32) / 255


class PM:
    w, h = 90, 160
    def at(self, ts):
        return m2


Mv = G.frame_matrix(j["fr"], W, H, W, H)
er = R.erase_layers(rd("framed"), Mv, W, H, [(pt, j["rect"])], R.person_view(PM(), Mv, 0, W, H, W, H))
nch = int((np.abs(er - rd("framed")).max(2) > 0.1).sum())
bad += nch < 300
print(("  ✓" if nch >= 300 else "  ✗"), "заплатка видна (точек изменилось:", nch, ") и уходит под человека")
cmp("erase", R.erase_layers(rd("framed"), Mv, W, H, [(pt, j["rect"])], R.person_view(PM(), Mv, 0, W, H, W, H)), 1.5, 12)
cmp("light", base * R.light_gain({"fps": 10, "g": [[1.25, 0.9, 1.05]]}, 0))
for nm, e in (("onlybg", {"kind": "bw", "a": 1.0, "only": "bg"}), ("onlyp", {"kind": "neg", "a": 1.0, "only": "person"})):
    pk = mv.copy()
    cmp(nm, R.apply_pfx(R.cut_layers(base, [(src, m1, j["A"], 1.0)], pk), [e], pk))
ob, oc = rd("onlybg"), R.cut_layers(base, [(src, m1, j["A"], 1.0)])
sat = lambda x: (x.max(2) - x.min(2))
ok = sat(ob)[mv < 0.02].mean() < 0.02 and np.abs(ob - oc)[mv > 0.98].mean() < 0.01
bad += not ok
print(("  ✓" if ok else "  ✗"), "«Только фон»: фон стал Ч/Б, человек — как был")
cmp("onlyp0", R.apply_pfx(base.copy(), [{"kind": "neg", "a": 1.0, "only": "person"}], None))   # маски нет — человека нет
print("человек и фон: превью = сборщик" if not bad else f"человек и фон: расхождений {bad}")
sys.exit(1 if bad else 0)
