"""Встроенные звуки для монтажа (app/sfx): синтез с нуля этим скриптом — чужих записей нет, свободно (CC0).
Запуск: python3 scripts/sfx.py → app/sfx/*.m4a и app/sfx/list.json (раздел, имя, файл, длина)."""
import json, subprocess
from pathlib import Path
import numpy as np

SR = 48000
OUT = Path(__file__).resolve().parent.parent / "app" / "sfx"
rng = np.random.default_rng(7)
t_ = lambda d: np.arange(int(d * SR)) / SR
def env(n, a, r, shape=3.0):   # атака a, спад r (доли), экспоненциальный хвост
    x = np.linspace(0, 1, n); e = np.minimum(1, x / max(a, 1e-4)); return e * np.exp(-shape * np.maximum(0, x - a) / max(r, 1e-4))
def lp(x, k):   # простое сглаживание (однополюсный фильтр), k 0..1 — меньше = темнее
    y = np.empty_like(x); acc = 0.0
    for i, v in enumerate(x): acc += k * (v - acc); y[i] = acc
    return y
def sweep_noise(d, f0, f1):   # шум, «цвет» которого едет от f0 к f1 (свуш)
    n = int(d * SR); w = rng.standard_normal(n); k = np.geomspace(f0, f1, n) / SR * 2 * np.pi
    y = np.empty(n); a = 0.0; b = 0.0
    for i in range(n): a += k[i] * (w[i] - a); b += k[i] * (a - b); y[i] = b
    return y / (np.abs(y).max() + 1e-9)
def tone(d, f, partials=((1, 1),)):
    t = t_(d); return sum(g * np.sin(2 * np.pi * f * m * t) for m, g in partials)
def kick(d=0.35):
    t = t_(d); f = 50 + 120 * np.exp(-t * 30); return np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t * 9)
def hat(d=0.06):
    n = int(d * SR); x = rng.standard_normal(n); x = x - lp(x, 0.5); return x * env(n, 0.01, 0.3, 6) * 0.5
def snare(d=0.2):
    n = int(d * SR); return (rng.standard_normal(n) * 0.7 + tone(d, 190) * 0.5) * env(n, 0.01, 0.25, 5)
def place(buf, x, at):
    i = int(at * SR); buf[i:i + len(x)] += x[: max(0, len(buf) - i)]
def beat(bpm, bars=8):
    spb = 60 / bpm; d = bars * 4 * spb; b = np.zeros(int(d * SR) + SR // 2)
    for q in range(bars * 4):
        place(b, kick(), q * spb) if q % 2 == 0 else place(b, snare(), q * spb)
        place(b, hat(), q * spb); place(b, hat() * 0.6, q * spb + spb / 2)
    return b[: int(d * SR)]

S = {}
S["Свуш"] = ("Переходы", sweep_noise(0.7, 300, 6000) * env(int(0.7 * SR), 0.55, 0.45, 4))
S["Свуш короткий"] = ("Переходы", sweep_noise(0.35, 500, 8000) * env(int(0.35 * SR), 0.5, 0.5, 4))
S["Свуш вниз"] = ("Переходы", sweep_noise(0.7, 7000, 250) * env(int(0.7 * SR), 0.15, 0.85, 3))
S["Подъём"] = ("Переходы", (sweep_noise(3.0, 200, 9000) * 0.6 + 0.4 * np.sin(2 * np.pi * np.cumsum(np.geomspace(110, 880, 3 * SR)) / SR)) * np.linspace(0, 1, 3 * SR) ** 2)
S["Удар"] = ("Удары", kick(1.2) * 1.0 + sweep_noise(1.2, 3000, 80) * env(int(1.2 * SR), 0.005, 0.6, 5) * 0.5)
S["Бум"] = ("Удары", np.sin(2 * np.pi * np.cumsum(40 + 80 * np.exp(-t_(2.0) * 4)) / SR) * np.exp(-t_(2.0) * 2.2))
S["Хлопок"] = ("Удары", snare(0.25) * 1.2)
S["Поп"] = ("Интерфейс", np.sin(2 * np.pi * np.cumsum(900 * np.exp(-t_(0.12) * 25) + 300) / SR) * env(int(0.12 * SR), 0.02, 0.5, 6))
S["Щелчок"] = ("Интерфейс", (rng.standard_normal(int(0.03 * SR)) * env(int(0.03 * SR), 0.01, 0.2, 8)) * 0.8)
S["Динь"] = ("Интерфейс", tone(1.6, 1320, ((1, 1), (2.76, 0.4), (5.4, 0.15))) * env(int(1.6 * SR), 0.003, 1, 5) * 0.6)
S["Уведомление"] = ("Интерфейс", np.concatenate([tone(0.16, 880) * env(int(0.16 * SR), 0.02, 1, 3), tone(0.5, 1320) * env(int(0.5 * SR), 0.01, 1, 5)]) * 0.6)
typing = np.zeros(int(1.6 * SR))
for i in range(11): place(typing, (rng.standard_normal(int(0.025 * SR)) * env(int(0.025 * SR), 0.05, 0.3, 8)) * (0.5 + 0.4 * rng.random()), 0.05 + i * 0.13 + 0.04 * rng.random())
S["Клавиатура"] = ("Интерфейс", typing)
shut = np.zeros(int(0.3 * SR)); place(shut, hat(0.05) * 2, 0); place(shut, hat(0.07) * 1.6, 0.11)
S["Затвор камеры"] = ("Интерфейс", shut)
gl = np.zeros(int(0.6 * SR))
for i in range(6): place(gl, np.sign(np.sin(2 * np.pi * (200 + 900 * rng.random()) * t_(0.05))) * 0.35, i * 0.09 + 0.02 * rng.random())
S["Глитч"] = ("Переходы", gl)
S["Бит 100"] = ("Музыка", beat(100))
S["Бит 120"] = ("Музыка", beat(120))

OUT.mkdir(parents=True, exist_ok=True)
for f in OUT.glob("*.m4a"): f.unlink()
items = []
for i, (name, (group, x)) in enumerate(S.items()):
    x = np.asarray(x, np.float64); x = x / (np.abs(x).max() + 1e-9) * 0.89   # пик −1 дБ
    fade = min(len(x), int(0.005 * SR)); x[-fade:] *= np.linspace(1, 0, fade)
    st = np.stack([x, x], 1).astype(np.float32)
    fn = f"sfx{i + 1:02d}.m4a"
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "f32le", "-ar", str(SR), "-ac", "2", "-i", "-", "-c:a", "aac", "-b:a", "128k", str(OUT / fn)], input=st.tobytes(), check=True)
    items.append({"group": group, "name": name, "file": fn, "dur": round(len(x) / SR, 2)})
(OUT / "list.json").write_text(json.dumps(items, ensure_ascii=False, indent=1))
print(len(items), "звуков,", sum(f.stat().st_size for f in OUT.glob("*.m4a")) // 1024, "КБ")
