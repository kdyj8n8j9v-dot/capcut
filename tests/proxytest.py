"""Лёгкая копия с частотой исходника (worker/proxyfps.py, worker/proxy.sh): 60 → 60, 240 → 60, 59,94 → 59,94,
30 → 30, VFR → средняя; настоящий ffmpeg: копия 60 к/с из тестового 60 к/с (ffprobe), .proxy.json рядом.
Запуск: python3 tests/proxytest.py"""
import json, os, subprocess, sys, tempfile
from fractions import Fraction as F
sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "worker"))
from proxyfps import pick

bad = 0
def ok(c, m):
    global bad
    print(("  ✓ " if c else "  ✗ ") + m); bad += 0 if c else 1

print("копия: частота исходника")
ok(pick(F(60))["fps"] == "60/1", "60 к/с → 60")
ok(pick(F(60000, 1001))["fps"] == "60000/1001", "59,94 → 59,94 ровно")
ok(pick(F(240))["fps"] == "60/1" and pick(F(120))["fps"] == "60/1" and pick(F(120000, 1001))["fps"] == "60000/1001", "120/240 к/с → 60 (119,88 → 59,94)")
ok(pick(F(30))["fps"] == "30/1" and pick(F(25))["fps"] == "25/1" and pick(F(24000, 1001))["fps"] == "24000/1001", "30, 25, 23,976 — как есть")
v = pick(F(5951, 100), F(60))   # VFR iPhone: средняя 59,51 при номинале 60
ok(v["vfr"] and v["fpsf"] == 59.51, f"VFR со средней 59,51 → 59,51, не 59,94 (без дублей) ({v['fps']})")
v = pick(F(4410, 100), F(60))
ok(v["vfr"] and v["fpsf"] == 44.1 and v["src"] == 44.1, "VFR со средней 44,1 → 44,1 (без дублей до 60)")
ok(pick(None, F(30))["fps"] == "30/1", "нет средней — по номиналу")

def probe(p):
    s = json.loads(subprocess.check_output(["ffprobe", "-v", "error", "-select_streams", "v:0", "-count_frames", "-show_entries", "stream=avg_frame_rate,nb_read_frames,height", "-of", "json", p]))["streams"][0]
    return float(F(s["avg_frame_rate"])), int(s["nb_read_frames"]), int(s["height"])

with tempfile.TemporaryDirectory() as d:
    for rate, want in [(60, 60), (240, 60), (30, 30)]:
        src = os.path.join(d, f"s{rate}.mov")
        subprocess.run(["ffmpeg", "-v", "error", "-f", "lavfi", "-i", f"testsrc2=size=1280x720:rate={rate}", "-t", "2", "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p", "-y", src], check=True)
        out = os.path.join(d, f"s{rate}.proxy.mp4")
        subprocess.run(["bash", "worker/proxy.sh", src, out], check=True, stdout=subprocess.DEVNULL)
        fps, n, h = probe(out)
        meta = json.load(open(out[:-4] + ".json"))
        ok(abs(fps - want) < 0.01 and abs(n - 2 * want) <= 1 and meta == {"v": 2, "fps": want, "srcFps": rate, "vfr": False},
           f"ffmpeg: исходник {rate} к/с → копия {fps:g} к/с, {n} кадров за 2 с, .proxy.json {meta}")
print("копия: всё ок" if not bad else f"копия: ошибок {bad}")
sys.exit(1 if bad else 0)
