"""Шумодав DeepFilterNet (render.deep_filter): речь с шумом → в паузах тише ≥ 6 дБ, речь почти та же, длина та же.
Нужны программа deep-filter (у сборщика ставится из .github/actions/tools) и ffmpeg с flite; нет — пропуск."""
import shutil, subprocess, sys, tempfile
from pathlib import Path
import numpy as np
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import render

if not (shutil.which("deep-filter") or shutil.which("deepFilter")):
    print("шумодав: программы deep-filter нет — пропуск"); sys.exit(0)
d = Path(tempfile.mkdtemp())
if subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", "flite=text='Hello, this is a test of noise reduction. The voice should stay clear.':voice=slt",
                   "-ar", "48000", "-ac", "1", str(d / "sp.wav")]).returncode:
    print("шумодав: нет flite в ffmpeg — пропуск"); sys.exit(0)
subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", str(d / "sp.wav"), "-f", "lavfi", "-i", "anoisesrc=d=8:a=0.02:c=pink:r=48000", "-filter_complex",
                "[0]volume=0.7[v];[v][1]amix=inputs=2:normalize=0:duration=first", "-ac", "2", "-c:a", "pcm_f32le", str(d / "n.wav")], check=True)
rd = lambda f: np.frombuffer(subprocess.run(["ffmpeg", "-v", "error", "-i", str(f), "-ac", "1", "-f", "f32le", "-"], capture_output=True, check=True).stdout, np.float32)
cl, a = rd(d / "sp.wav") * 0.7, rd(d / "n.wav")
shutil.copy(d / "n.wav", d / "o.wav")
ok = render.deep_filter(d / "o.wav")
b = rd(d / "o.wav")
n, w = min(len(cl), len(b)), 960
e = np.array([np.sqrt(np.mean(cl[i:i + w] ** 2)) for i in range(0, n - w, w)])
lvl = lambda x, m: 10 * np.log10(np.array([np.mean(x[i:i + w] ** 2) for i in range(0, n - w, w)])[m].mean() + 1e-12)
pause, speech = lvl(a, e < 0.001) - lvl(b, e < 0.001), lvl(a, e > 0.02) - lvl(b, e > 0.02)
good = ok and len(a) == len(b) and pause >= 6 and abs(speech) < 3
print(("  ✓ " if good else "  ✗ ") + f"DeepFilterNet: паузы тише на {pause:.1f} дБ, речь {-speech:+.1f} дБ, длина {len(b)} = {len(a)}")
sys.exit(0 if good else 1)
