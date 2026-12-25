#!/usr/bin/env python3
"""Нарезка по частям (worker/slice.py) не меняет кадры: каждая часть, собранная из кусков оригиналов, побитно равна
той же части, собранной из целых файлов. Проект со всем, что читает оригинал по времени: простые клипы, скорость,
кривая, плавность, обратный ход, стоп-кадр, наплыв, стабилизация, «Шлейф», видео-наложение; длинные GOP и поворот.
    python3 tests/slicetest.py [частей]"""
import hashlib, json, shutil, subprocess, sys, tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
K = int(sys.argv[1]) if len(sys.argv) > 1 else 4
d = Path(tempfile.mkdtemp())
W, H = 360, 640


def sh(*a):
    subprocess.run(a, check=True, capture_output=True)


# два «оригинала»: 10 бит 4:2:2 с опорным кадром раз в 2 с; второй — 60 к/с, снят повёрнутым (как iPhone)
sh("ffmpeg", "-y", "-f", "lavfi", "-i", f"testsrc2=s={W}x{H}:r=30:d=14,noise=alls=10:allf=t", "-f", "lavfi", "-i", "sine=d=14",
   "-c:v", "libx265", "-preset", "ultrafast", "-x265-params", "keyint=60:min-keyint=60:log-level=error", "-pix_fmt", "yuv422p10le",
   "-c:a", "aac", "-shortest", str(d / "a.mov"))
sh("ffmpeg", "-y", "-f", "lavfi", "-i", f"testsrc=s={H}x{W}:r=60:d=10", "-c:v", "libx264", "-g", "90", "-pix_fmt", "yuv420p",
   "-metadata:s:v", "rotate=90", str(d / "b0.mov"))
sh("ffmpeg", "-y", "-display_rotation", "90", "-i", str(d / "b0.mov"), "-c", "copy", str(d / "b.mov"))
st = {"t0": 2.0, "fps": 30, "z": 1.05, "c": [[0.01 * ((i % 7) - 3), 0.004 * ((i % 5) - 2), 0.002 * ((i % 3) - 1), 0] for i in range(400)]}
P = {"id": "slicetest", "name": "slicetest", "output": {"w": W, "h": H}, "clips": {"a": {"file": str(d / "a.mov")}, "b": {"file": str(d / "b.mov")}},
     "timeline": [
         {"clip": "a", "in": 0.5, "out": 3.0},
         {"clip": "a", "in": 5.2, "out": 9.7, "stab": st, "xfade": 0.3},
         {"clip": "b", "in": 1.0, "out": 4.0},
         {"clip": "a", "in": 10.0, "out": 11.0, "speed": 2},
         {"clip": "b", "in": 6.0, "out": 7.0, "speed": 0.5, "interp": "blend"},
         {"clip": "a", "in": 11.5, "out": 13.0, "map": [[0, 0], [0.5, 0.3], [1, 1]]},
         {"clip": "a", "in": 3.5, "out": 4.5, "reverse": True},
         {"clip": "b", "in": 2.0, "out": 2.6, "freeze": 8.3},
         {"clip": "a", "in": 7.0, "out": 9.0, "frame": {"scale": 1.3, "rot": 4}}],
     "grade": {"exposure": 0.1}, "effects": [{"kind": "trail", "start": 4.0, "end": 6.0}, {"kind": "glitch", "start": 9, "end": 10}],
     "overlays": [{"kind": "video", "clip": "b", "from": 7.5, "start": 6.0, "end": 9.0, "x": 0.6, "y": 0.3, "scale": 0.4}],
     # видео в графике сцены (кусок «b», которого больше нигде нет): части должны получить и его
     "scene": {"v": 1, "elements": [{"id": "v1", "kind": "video", "box": {"x": 0.3, "y": 0.75, "w": 0.4, "h": 0.25}, "style": {"src": "b", "from": 9.2},
                                     "life": {"from": {"t": 1.0}, "to": {"t": 3.5}}}], "anims": [],
               "videos": [{"scene": "v1", "media": "b", "from": 9.2, "start": 1.0, "end": 3.5, "volume": 0}]}}
pj = d / "p.json"
pj.write_text(json.dumps(P))
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / "worker"))
import slice as S  # noqa: E402
S.resolve_auto(P)
pj.write_text(json.dumps(P))
S.main(str(pj), K, str(d / "pack"))


def frames(mov):
    r = subprocess.run(["ffmpeg", "-v", "error", "-i", str(mov), "-f", "framemd5", "-"], capture_output=True, text=True, check=True).stdout
    return [l.split(",")[-1].strip() for l in r.splitlines() if l and not l.startswith("#")]


bad = 0
for i in range(K):
    whole = d / f"w{i}.mov"
    subprocess.run([sys.executable, str(ROOT / "render.py"), str(pj), "--part", f"{i}/{K}", "--preset", "ultrafast", "--out", str(whole)], check=True, capture_output=True, cwd=ROOT)
    pd = d / "pack" / str(i)
    q = json.loads((pd / "work" / "project.json").read_text())
    for c in q["clips"].values():
        c["file"] = str(pd / "originals" / c["file"])
    (pd / "p.json").write_text(json.dumps(q))
    cut = d / f"c{i}.mov"
    subprocess.run([sys.executable, str(ROOT / "render.py"), str(pd / "p.json"), "--part", f"{i}/{K}", "--preset", "ultrafast", "--out", str(cut)], check=True, capture_output=True, cwd=ROOT)
    a, b = frames(whole), frames(cut)
    diff = sum(x != y for x, y in zip(a, b)) + abs(len(a) - len(b))
    bad += diff
    sz = sum(f.stat().st_size for f in (pd / "originals").iterdir())
    print(f"{'✓' if not diff else '✗'} часть {i}/{K}: кадров {len(a)}, отличий {diff}; кусков {sz // 1000} КБ")
full = (d / "a.mov").stat().st_size + (d / "b.mov").stat().st_size
print(f"оригиналы {full // 1000} КБ")
shutil.rmtree(d) if not bad else print("оставлено для разбора:", d)
sys.exit(1 if bad else 0)
