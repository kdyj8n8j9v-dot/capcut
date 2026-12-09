"""Голос под каждую запись (render.analyze_voice / auto_voice): одна речь в разных условиях → разная обработка по делу.
Нужен ffmpeg с flite (синтез речи); нет — пропуск."""
import subprocess, sys, tempfile
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import render

d = Path(tempfile.mkdtemp())
txt = "Hello, this is a test recording. We check how the voice sounds in different rooms. Some places are quiet, some are noisy."
if subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", f"flite=text='{txt}':voice=slt", "-ar", "48000", "-ac", "1", str(d / "sp.wav")]).returncode:
    print("голос: нет flite в ffmpeg — пропуск"); sys.exit(0)
ROOMS = {   # условие → фильтр поверх чистой речи
    "тихо": "[0]volume=0.6[a];anoisesrc=a=0.0005:c=pink:r=48000[n];[a][n]amix=inputs=2:normalize=0:duration=first",
    "шумно": "[0]volume=0.6[a];anoisesrc=a=0.04:c=pink:r=48000[n];[a][n]amix=inputs=2:normalize=0:duration=first",
    "гул сети": "[0]volume=0.6[a];sine=f=50:r=48000,volume=0.03[h];anoisesrc=a=0.001:r=48000[n];[a][h][n]amix=inputs=3:normalize=0:duration=first",
    "низкий гул": "[0]volume=0.6,lowshelf=f=90:g=14[a];anoisesrc=a=0.001:r=48000,lowpass=f=60,volume=8[n];[a][n]amix=inputs=2:normalize=0:duration=first",
    "шипящие": "[0]volume=0.5,highshelf=f=5000:g=12[a];anoisesrc=a=0.0005:r=48000[n];[a][n]amix=inputs=2:normalize=0:duration=first",
}
P = {}
for k, fc in ROOMS.items():
    w = d / (k + ".wav")
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", str(d / "sp.wav"), "-filter_complex", fc, "-ac", "1", "-c:a", "pcm_f32le", str(w)], check=True)
    m = render.analyze_voice(w)
    P[k] = render.auto_voice(m)
    print(f"  {k}: замер {m}\n        → {P[k]}")
bad = 0
def ok(c, n):
    global bad
    print(("  ✓ " if c else "  ✗ ") + n); bad += 0 if c else 1
ok(P["шумно"]["denoise"] >= P["тихо"]["denoise"] + 0.3, f"шумно — шумодав сильнее ({P['шумно']['denoise']} против {P['тихо']['denoise']})")
ok(P["тихо"]["denoise"] <= 0.2, "тихо — шумодав почти не нужен")
ok(P["гул сети"]["dehum"] == 50 and P["тихо"]["dehum"] == 0, "гул сети 50 Гц найден только там, где он есть")
ok(P["низкий гул"]["rumble"] > P["тихо"]["rumble"] + 0.2, f"низкий гул — срез низа сильнее ({P['низкий гул']['rumble']} против {P['тихо']['rumble']})")
ok(P["шипящие"]["deess"] > P["тихо"]["deess"] + 0.2, f"резкие шипящие — смягчение сильнее ({P['шипящие']['deess']} против {P['тихо']['deess']})")
print("голос: ошибок " + str(bad) if bad else "голос: обработка подбирается по записи")
sys.exit(1 if bad else 0)
