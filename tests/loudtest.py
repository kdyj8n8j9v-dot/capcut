"""Громкость всего микса: голос + громкая музыка → −14 LUFS ±0,5, истинный пик ≤ −1 dBTP (render.finalize_loudness)."""
import subprocess, sys, tempfile
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import render

d = Path(tempfile.mkdtemp())
bad = 0
def ok(c, n):
    global bad
    print(("  ✓ " if c else "  ✗ ") + n)
    bad += 0 if c else 1
for name, src, gain in [("тихий", "sine=f=220:d=6", -30), ("громкий", "sine=f=3000:d=6", 6), ("щелчки на тихом фоне", "aevalsrc=if(lt(mod(t\\,0.5)\\,0.003)\\,0.95\\,0.02*sin(2*PI*300*t)):d=6", -6)]:
    w = d / f"{gain}.wav"
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", src, "-f", "lavfi", "-i", "anoisesrc=d=6:a=0.3", "-filter_complex",
                    f"[0][1]amix=inputs=2:normalize=0,volume={gain}dB,aformat=channel_layouts=stereo", "-c:a", "pcm_f32le", "-ar", "48000", str(w)], check=True)
    render.finalize_loudness(w, -14.0, -1.0)
    I, tp = render.loudness(w)
    ok(abs(I + 14) <= 0.5 and tp <= -1.0, f"{name}: {I:.1f} LUFS, пик {tp:.2f} dBTP")
# пресет «Монтаж» (dfn): без DeepFilterNet — обычный шумодав и пометка; итог всего микса −14 LUFS
import contextlib, io
subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", "color=c=gray:s=64x64:d=4", "-f", "lavfi", "-i", "sine=f=300:d=4", "-f", "lavfi", "-i", "anoisesrc=d=4:a=0.05",
                "-filter_complex", "[1][2]amix=inputs=2:normalize=0[a]", "-map", "0:v", "-map", "[a]", "-shortest", "-c:v", "libx264", "-c:a", "aac", str(d / "c.mp4")], check=True)
err = io.StringIO()
with contextlib.redirect_stderr(err):
    render.build_audio({"clips": {"a": {"file": str(d / "c.mp4")}}, "timeline": [{"clip": "a", "in": 0, "out": 4}],
                        "audio": {"volume": 1, "rumble": 0.6, "denoise": 0.5, "comp": 0.6, "lufs": -14, "dfn": True, "preset": "montage"}}, d / "m.wav")
I, tp = render.loudness(d / "m.wav")
ok(abs(I + 14) <= 0.6 and tp <= -1.0 and ("DeepFilterNet" in err.getvalue() or __import__("shutil").which("deep-filter") or __import__("shutil").which("deepFilter")), f"пресет «Монтаж»: {I:.1f} LUFS, пик {tp:.2f} dBTP, пометка о шумодаве")
print("громкость: ошибок " + str(bad) if bad else "громкость: всё верно")
sys.exit(1 if bad else 0)
