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
import shutil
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


def ovideos(p):
    """видео поверх кадра: видео-наложения и видео в графике сцены (scene.videos: media вместо clip) — [{clip, from, start, end, _o}]"""
    out = [dict(o, _o=o) for o in p.get("overlays") or [] if o.get("kind") == "video"]
    out += [dict(v, clip=v.get("media"), _o=v) for v in (p.get("scene") or {}).get("videos") or []]
    return out


def ranges(p, A, Bend):
    """{клип: [t0, t1]} — время оригинала, нужное кадрам A…Bend−1 (с разгоном)"""
    clips, segs = p["clips"], p["timeline"]
    total, fps = R.plan(p)
    infos = {k: R.probe(R.clip_path(clips[k])) for k in dict.fromkeys(s["clip"] for s in segs)}
    xk = [round(float(s.get("xfade") or 0) * fps) if i < len(segs) - 1 else 0 for i, s in enumerate(segs)]
    fxp = [f for f in p.get("effects") or [] if f.get("kind") in R.PFX or f.get("kind") == "backdrop"]
    trail = any(f.get("kind") == "trail" for f in fxp)
    PRE = 0 if A == 0 else (150 if trail else 12)
    lo = A - PRE
    out = {}

    def add(k, a, b):
        r = out.setdefault(k, [a, b])
        r[0], r[1] = min(r[0], a), max(r[1], b)

    g0 = 0
    for si, seg in enumerate(segs):
        n = R.seg_n(seg, fps)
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
    for o in ovideos(p):
        if o.get("clip") in clips and o.get("start", 0) < t1 + 1 and o.get("end", 0) > t0 - 6:
            f = float(o.get("from") or 0)
            add(o["clip"], f, f + float(o["end"]) - float(o["start"]) + 1)
    return out   # без запаса: запас добавляет cut()


def _pk(path, interval=None):
    """пакеты видео без декодирования: [(pts от начала файла, опорный?, md5 данных)] и start_time файла"""
    cmd = ["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_packets", "-show_data_hash", "MD5",
           "-show_entries", "packet=pts_time,flags,data_hash:format=start_time", "-of", "json", str(path)]
    if interval:
        cmd[3:3] = ["-read_intervals", interval]
    j = json.loads(subprocess.run(cmd, capture_output=True, text=True, check=True).stdout)
    st = float((j.get("format") or {}).get("start_time") or 0)
    out = [(float(x["pts_time"]) - st, "K" in x.get("flags", ""), x.get("data_hash"), "D" in x.get("flags", ""))
           for x in j.get("packets", []) if x.get("pts_time") not in (None, "N/A")]
    return out


def vfr(path):
    """переменная частота кадров (iPhone в темноте): шаги между кадрами разные"""
    r = subprocess.run(["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries", "packet=pts_time", "-of", "csv=p=0", str(path)],
                       capture_output=True, text=True, check=True).stdout.split()
    t = sorted(float(x) for x in r if x not in ("N/A", ""))
    d = [b - a for a, b in zip(t, t[1:]) if b > a]
    return bool(d) and max(d) > min(d) * 1.02 + 1e-4


def cut(src, na, nb, dst, dur):
    """кусок оригинала без перекодирования, только видео; возвращает сдвиг: время куска = время оригинала − сдвиг.
    Время считается от start_time файла (так ищет ffmpeg -ss). Сдвиг не берётся на веру (ffmpeg режет с опорного кадра,
    может сдвинуть начало на кадр, а у HEVC с B-кадрами — на следующий опорный): первый пакет куска побайтно тот же, что
    в оригинале, — по его md5 находим его время в оригинале. Кусок обязан покрывать a…b, иначе режем раньше или берём файл целиком."""
    a, b = max(0.0, na - MARGIN), nb + MARGIN
    nb = min(nb, dur - 0.1)   # до конца файла: последний кадр может быть чуть раньше длины
    for back in (0.0, 2.0, 6.0):
        t0 = max(0.0, a - back)
        if t0 == 0.0 and back:
            break
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-ss", f"{t0:.6f}", "-i", str(src), "-t", f"{b - t0 + 0.5:.6f}",
                        "-map", "0:v:0", "-c", "copy", "-an", "-sn", "-dn", str(dst)], check=True)
        sp = _pk(dst)
        if not sp:
            continue
        first = sp[0]
        op = [x for x in _pk(src, f"{max(0.0, t0 - 6):.3f}%{t0 + 6:.3f}") if x[2] == first[2]]
        if len(op) < 1:
            continue
        o = min(op, key=lambda x: abs(x[0] - t0))
        off = o[0] - first[0]
        shown = [x[0] + off for x in sp if not x[3]]
        if shown and min(shown) <= na + 1e-6 and max(shown) >= nb - 1e-6:
            return off
    shutil.copyfile(src, dst)   # не вышло ровно — целый файл (время то же)
    return 0.0


def rebase(p, offs, names, probes, fps):
    """проект части: клипы — куски, время оригинала сдвинуто на начало куска; число кадров отрезков, частота ролика,
    размер и частота клипов — от целого проекта (у куска переменной частоты r_frame_rate другая)"""
    q = copy.deepcopy(p)
    q["fps"] = f"{fps.numerator}/{fps.denominator}"
    q["probe"] = {names[k]: {**probes[k], "fps": f"{probes[k]['fps'].numerator}/{probes[k]['fps'].denominator}"} for k in names}
    for seg in q["timeline"]:
        seg["_n"] = R.seg_n(seg, fps)
    for k, c in q["clips"].items():
        if k in names:
            c["file"] = names[k]
            if c.get("person"):
                c["person"], c["off"] = names[k].replace(".mov", ".person.pm"), offs.get(k, 0.0)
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
        if seg.get("light"):   # «Выровнять свет»: время замеров — от начала куска
            seg["light"] = {**seg["light"], "t0": float(seg["light"].get("t0", 0)) - off}
    for o in ovideos(q):
        if offs.get(o.get("clip")):
            o["_o"]["from"] = float(o.get("from") or 0) - offs[o["clip"]]
    return q


def main(project, K, outdir):
    p = resolve_auto(json.loads(Path(project).read_text()))
    clips = p["clips"]
    used = list(dict.fromkeys([s["clip"] for s in p["timeline"]] + [o["clip"] for o in ovideos(p) if o.get("clip") in clips]))
    sizes = []
    fps = R.plan(p)[1]
    probes = {k: R.probe(R.clip_path(clips[k])) for k in used}
    durs = {k: float(subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(R.clip_path(clips[k]))],
                                    capture_output=True, text=True, check=True).stdout.strip() or 0) for k in used}
    whole = {k for k in used if vfr(R.clip_path(clips[k]))}
    if whole:
        print(f"переменная частота кадров у {len(whole)} из {len(used)} оригиналов — им частям целиком")
    for i in range(K):
        A, Bend = bounds(p, (i, K))
        rg = ranges(p, A, Bend)
        d = Path(outdir) / str(i)
        (d / "originals").mkdir(parents=True, exist_ok=True)
        (d / "work").mkdir(parents=True, exist_ok=True)
        offs, names, total = {}, {}, 0
        for k in used:
            a, b = rg.get(k, [0.0, 0.0])   # клип этой части не нужен — крошечный кусок (render.py читает у всех клипов размер и частоту)
            name = f"c_{k}.mov"
            if k in whole:   # переменная частота: ffmpeg выравнивает такие кадры по-разному в куске и в целом файле — файл целиком
                shutil.copyfile(R.clip_path(clips[k]), d / "originals" / name); offs[k] = 0.0
            else:
                offs[k] = cut(R.clip_path(clips[k]), a, b, d / "originals" / name, durs[k])
            names[k] = name
            total += (d / "originals" / name).stat().st_size
            if clips[k].get("person") and (R.ORIG / clips[k]["person"]).exists():   # маска человека — целиком (она маленькая), время — через «off»
                shutil.copyfile(R.ORIG / clips[k]["person"], d / "originals" / f"c_{k}.person.pm")
        for f in {e.get("file") for sg in p["timeline"] for e in sg.get("erase") or [] if e.get("file")}:   # заплатки «Убрать предмет» — целиком
            if (R.ORIG / f).exists():
                shutil.copyfile(R.ORIG / f, d / "originals" / f)
        (d / "work" / "project.json").write_text(json.dumps(rebase(p, offs, names, probes, fps), ensure_ascii=False))
        sizes.append(total)
    full = sum(R.clip_path(clips[k]).stat().st_size for k in used)
    print(f"нарезка: оригиналы {full // 1000000} МБ → частям в среднем {sum(sizes) // max(1, K) // 1000000} МБ, всего {sum(sizes) // 1000000} МБ")
    return p


if __name__ == "__main__":
    main(sys.argv[1], int(sys.argv[2]), sys.argv[3])
