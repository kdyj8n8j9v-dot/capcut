#!/usr/bin/env python3
"""Нарезка исходников по частям параллельной сборки: каждой машине — только тот кусок оригинала, который нужен её кадрам.

Зачем: ролик на 40 минут — это ~25 ГБ оригиналов; если каждая из 20 машин качает их целиком, это 500 ГБ передачи и
не хватает диска. Здесь куски режутся без перекодирования (ffmpeg -c copy, с ближайшего опорного кадра), а время в
проекте части сдвигается на начало куска — render.py считает те же кадры, что и с целым файлом (tests/slicetest.py).

    python3 worker/slice.py work/project.json K pack     →  pack/<i>/originals/c_<клип>.mov, pack/<i>/work/project.json

Перед нарезкой «Авто» плавности (auto_interp) решается один раз по целому файлу — иначе части могли бы решить по-разному.
Что нужно кадрам части (с «разгоном» перед ней, см. render.render):
  простой клип (та же частота, скорость 1) — ровно его кадры части; всё остальное (скорость, кривые, плавность, обратный
  ход) render.py читает с начала клипа — тогда клип целиком; стоп-кадр — один кадр; видео-наложения — целиком.
Запас 1 с с каждой стороны."""
import copy
import json
import subprocess
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import render as R  # noqa: E402

MARGIN = 1.0


def resolve_auto(p):
    """«Авто» плавности → конкретный способ (по целому файлу, один раз для всех частей)"""
    clips = p["clips"]
    fps = R.plan(p)[1]
    for seg in p["timeline"]:
        mode = seg.get("interp") or ("flow" if seg.get("smooth") else "nearest")
        if mode == "auto":
            info = R.probe(R.clip_path(clips[seg["clip"]]))
            seg["interp"] = R.auto_interp(R.clip_path(clips[seg["clip"]]), seg, info, float(fps))
    return p


def bounds(p, k):
    """кадры части k (как в render.py --part i/K): (A, Bend)"""
    i, n = k
    total, _ = R.plan(p)
    return total * i // n, total * (i + 1) // n


def ranges(p, A, Bend):
    """{клип: [t0, t1]} — время оригинала, нужное кадрам A…Bend−1 (с разгоном)"""
    clips, segs = p["clips"], p["timeline"]
    total, fps = R.plan(p)
    infos = {k: R.probe(R.clip_path(clips[k])) for k in dict.fromkeys(s["clip"] for s in segs)}
    xk = [round(float(s.get("xfade") or 0) * fps) if i < len(segs) - 1 else 0 for i, s in enumerate(segs)]
    fxp = [f for f in p.get("effects") or [] if f.get("kind") in R.PFX]
    trail = any(f.get("kind") == "trail" for f in fxp)
    PRE = 0 if A == 0 else (150 if trail else 12)
    lo = A - PRE
    out = {}

    def add(k, a, b):
        r = out.setdefault(k, [a, b])
        r[0], r[1] = min(r[0], a), max(r[1], b)

    g0 = 0
    for si, seg in enumerate(segs):
        n = round(R.seg_len(seg) * fps)
        a, b = max(0, lo - g0), min(n, Bend - g0)
        if a < b:
            info = infos[seg["clip"]]
            mode = seg.get("interp") or ("flow" if seg.get("smooth") else "nearest")
            if seg.get("freeze") is not None:
                add(seg["clip"], float(seg["freeze"]), float(seg["freeze"]))
            elif mode != "nearest" or float(seg.get("shutter") or 0) > 0 or seg.get("reverse") or seg.get("map"):
                add(seg["clip"], seg["in"], seg["out"])
            elif info["fps"] == fps and R.spd(seg) == 1:
                add(seg["clip"], seg["in"] + a / float(fps), seg["in"] + b / float(fps))
            else:
                add(seg["clip"], seg["in"], seg["in"] + n / float(fps) * R.spd(seg))
        g0 += n - xk[si]
    t0, t1 = A / float(fps), Bend / float(fps)
    for o in p.get("overlays") or []:
        if o.get("kind") == "video" and o.get("clip") in clips and o.get("start", 0) < t1 + 1 and o.get("end", 0) > t0 - 6:
            f = float(o.get("from") or 0)
            add(o["clip"], f, f + float(o["end"]) - float(o["start"]) + 1)
    return {k: [max(0.0, a - MARGIN), b + MARGIN] for k, (a, b) in out.items()}


def cut(src, t0, t1, dst):
    """кусок оригинала без перекодирования, только видео; время куска 0 = t0 оригинала"""
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-ss", f"{t0:.6f}", "-i", str(src), "-t", f"{t1 - t0:.6f}",
                    "-map", "0:v:0", "-c", "copy", "-an", "-sn", "-dn", str(dst)], check=True)


def rebase(p, offs, names):
    """проект части: клипы — куски, время оригинала сдвинуто на начало куска"""
    q = copy.deepcopy(p)
    for k, c in q["clips"].items():
        if k in names:
            c["file"] = names[k]
    for seg in q["timeline"]:
        off = offs.get(seg["clip"], 0.0)
        if not off:
            continue
        seg["in"] = seg["in"] - off
        seg["out"] = seg["out"] - off
        if seg.get("freeze") is not None:
            seg["freeze"] = float(seg["freeze"]) - off
        if seg.get("stab"):
            seg["stab"] = {**seg["stab"], "t0": float(seg["stab"].get("t0", 0)) - off}
    for o in q.get("overlays") or []:
        if o.get("kind") == "video" and offs.get(o.get("clip")):
            o["from"] = float(o.get("from") or 0) - offs[o["clip"]]
    return q


def main(project, K, outdir):
    p = resolve_auto(json.loads(Path(project).read_text()))
    clips = p["clips"]
    used = list(dict.fromkeys([s["clip"] for s in p["timeline"]] + [o["clip"] for o in p.get("overlays") or [] if o.get("kind") == "video"]))
    sizes = []
    for i in range(K):
        A, Bend = bounds(p, (i, K))
        rg = ranges(p, A, Bend)
        d = Path(outdir) / str(i)
        (d / "originals").mkdir(parents=True, exist_ok=True)
        (d / "work").mkdir(parents=True, exist_ok=True)
        offs, names, total = {}, {}, 0
        for k in used:
            a, b = rg.get(k, [0.0, 0.5])   # клип этой части не нужен — крошечный кусок (render.py читает у всех клипов размер и частоту)
            name = f"c_{k}.mov"
            cut(R.clip_path(clips[k]), a, b, d / "originals" / name)
            offs[k], names[k] = a, name
            total += (d / "originals" / name).stat().st_size
        (d / "work" / "project.json").write_text(json.dumps(rebase(p, offs, names), ensure_ascii=False))
        sizes.append(total)
    full = sum(R.clip_path(clips[k]).stat().st_size for k in used)
    print(f"нарезка: оригиналы {full // 1000000} МБ → частям в среднем {sum(sizes) // max(1, K) // 1000000} МБ, всего {sum(sizes) // 1000000} МБ")
    return p


if __name__ == "__main__":
    main(sys.argv[1], int(sys.argv[2]), sys.argv[3])
