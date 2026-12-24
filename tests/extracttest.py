"""«Звук отдельно» у сборщика: звук клипа своим отрезком (sounds[].media) сдвинут на 1 с раньше картинки,
со скоростью клипа (тон ×2 при rate 2), клип без звука; «как голос» — через обработку голоса, без — мимо неё."""
import subprocess, sys, tempfile
from pathlib import Path
import numpy as np
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import render

d = Path(tempfile.mkdtemp())
subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", "color=c=gray:s=64x64:d=6", "-f", "lavfi", "-i", "sine=f=500:d=6",
                "-shortest", "-c:v", "libx264", "-c:a", "aac", str(d / "a.mp4")], check=True)
def run(snd, clip=None):
    p = {"clips": {"a": {"file": str(d / "a.mp4")}}, "timeline": [dict({"clip": "a", "in": 0, "out": 6, "mute": True}, **(clip or {}))],
         "audio": {"volume": 1}, "sounds": [dict({"media": "a", "from": 2, "start": 1, "end": 3, "volume": 1}, **snd)]}
    out = d / "o.wav"
    render.build_audio(p, out)
    x = np.frombuffer(subprocess.run(["ffmpeg", "-v", "error", "-i", str(out), "-ac", "1", "-f", "f32le", "-"], capture_output=True, check=True).stdout, np.float32)
    def tone(t0, t1, hz):
        s = x[int(t0 * 48000):int(t1 * 48000)]; n = np.arange(len(s)) / 48000
        return float(abs(np.dot(s, np.exp(-2j * np.pi * hz * n))) / max(1, len(s)))
    return tone(1.2, 2.8, 500), tone(3.5, 5.5, 500), tone(1.2, 2.8, 1000)
on, after, _ = run({})
v_on, v_after, _ = run({"asVoice": True})
_, _, fast = run({"rate": 2, "pitch": "natural"}, {"speed": 2, "out": 6})
ok = on > 0.05 and after < 0.005 and v_on > 0.05 and v_after < 0.005 and fast > 0.05
print(("✓" if ok else "✗"), "звук отдельно у сборщика", {"на отрезке": round(on, 3), "клип без звука": round(after, 4), "как голос": round(v_on, 3), "скорость 2 (тон ×2)": round(fast, 3)})
sys.exit(0 if ok else 1)
