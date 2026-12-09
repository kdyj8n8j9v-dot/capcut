"""Приглушение музыки по словам: в окне речи музыка тише на duckDb (−12 дБ), вне речи — как была; расчёт = app/js/duck.mjs."""
import json, subprocess, sys, tempfile
from pathlib import Path
import numpy as np
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import render

d = Path(tempfile.mkdtemp())
bad = 0
def ok(c, n):
    global bad
    print(("  ✓ " if c else "  ✗ ") + n)
    bad += 0 if c else 1
# огибающая совпадает с JS (те же точки)
js = subprocess.run(["node", "-e", "import('./app/js/duck.mjs').then(m=>{const sp=m.speechSpans([{start:1,end:1.4},{start:1.6,end:2},{start:4,end:4.5}]);console.log(JSON.stringify({sp,g:[0.95,1.5,2.2,3,4.25].map(t=>m.duckGain(sp,t,-12))}))})"], capture_output=True, text=True, check=True).stdout
J = json.loads(js)
g = render.duck_gain(J["sp"], 6 * 1000, 1000, -12)
py = [float(g[int(round(t * 1000))]) for t in [0.95, 1.5, 2.2, 3, 4.25]]
ok(J["sp"] == [[1, 2], [4, 4.5]] and max(abs(a - b) for a, b in zip(py, J["g"])) < 0.01, f"превью = сборщик: окна {J['sp']}, множители {[round(x, 3) for x in J['g']]}")
# сборка: голос молчит, музыка — тон; в окне речи 1…2 с — тише на 12 дБ
subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", "anullsrc=r=48000:cl=stereo", "-t", "4", "-c:a", "pcm_s24le", str(d / "v.wav")], check=True)
subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", "sine=f=440:d=4", "-c:a", "pcm_s24le", str(d / "m.wav")], check=True)
render.mix_sounds(d / "v.wav", [{"file": str(d / "m.wav"), "from": 0, "start": 0, "end": 4, "volume": 1, "duck": True, "duckDb": -12}], 4.0, d / "o.wav", [[1, 2]])
x = np.frombuffer(subprocess.run(["ffmpeg", "-v", "error", "-i", str(d / "o.wav"), "-ac", "1", "-f", "f32le", "-"], capture_output=True, check=True).stdout, np.float32)
rms = lambda a, b: float(np.sqrt(np.mean(x[int(a * 48000):int(b * 48000)] ** 2)))
db = 20 * np.log10(rms(1.2, 1.8) / rms(3, 3.6))
ok(abs(db + 12) < 0.7, f"сборка: в окне речи музыка тише на {db:.1f} дБ")
print("приглушение: ошибок " + str(bad) if bad else "приглушение: всё верно")
sys.exit(1 if bad else 0)
