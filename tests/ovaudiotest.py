"""Звук видео-наложения уходит в готовый звук: тон 1 кГц наложения слышен только на его отрезке, с громкостью 0 — нет."""
import json, subprocess, sys, tempfile
from pathlib import Path
import numpy as np
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import render

d = Path(tempfile.mkdtemp())
def mk(name, hz):
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", "color=c=gray:s=64x64:d=4", "-f", "lavfi", "-i", f"sine=f={hz}:d=4",
                    "-shortest", "-c:v", "libx264", "-c:a", "aac", str(d / name)], check=True)
mk("a.mp4", 300); mk("b.mp4", 1000)
def run(vol):
    p = {"clips": {"a": {"file": str(d / "a.mp4")}, "b": {"file": str(d / "b.mp4")}},
         "timeline": [{"clip": "a", "in": 0, "out": 4}], "audio": {"volume": 1},
         "overlays": [{"kind": "video", "clip": "b", "from": 0.5, "start": 1, "end": 2.5, "volume": vol, "x": 0.5, "y": 0.5, "scale": 0.5}]}
    out = d / f"o{vol}.wav"
    render.build_audio(p, out)
    raw = subprocess.run(["ffmpeg", "-v", "error", "-i", str(out), "-ac", "1", "-f", "f32le", "-"], capture_output=True, check=True).stdout
    x = np.frombuffer(raw, np.float32)
    def tone(t0, t1, hz):
        s = x[int(t0 * 48000):int(t1 * 48000)]; n = np.arange(len(s)) / 48000
        return abs(np.dot(s, np.exp(-2j * np.pi * hz * n))) / len(s)
    return tone(1.2, 2.3, 1000), tone(3.0, 3.8, 1000), tone(3.0, 3.8, 300)
on, off, base = run(1)
mute, _, _ = run(0)
ok = on > 0.05 and off < 0.005 and base > 0.05 and mute < 0.005
print(("✓" if ok else "✗"), "звук видео-наложения в сборке", {"на отрезке": round(float(on), 3), "после": round(float(off), 4), "основной": round(float(base), 3), "громкость 0": round(float(mute), 4)})
sys.exit(0 if ok else 1)
