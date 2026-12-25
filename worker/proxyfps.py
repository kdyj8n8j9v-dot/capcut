"""Частота лёгкой копии для монтажа по частоте исходника (ffprobe -show_streams -of json на входе).
Копия — с частотой оригинала, но не больше 60 к/с: 120/240 к/с iPhone → 60 (каждый 2-й/4-й кадр, без смешивания);
переменная частота (VFR) — по средней, без дублей; близкое к стандартной (в пределах 1,5 %, при VFR — не выше средней) — ровно стандартная.
Вывод: JSON {"fps": "60000/1001", "fpsf": 59.94, "src": 59.94, "vfr": false} — fps для фильтра ffmpeg fps=."""
import json, sys
from fractions import Fraction

STD = [Fraction(24000, 1001), Fraction(24), Fraction(25), Fraction(30000, 1001), Fraction(30), Fraction(50), Fraction(60000, 1001), Fraction(60)]

def frac(s):
    try:
        f = Fraction(s or "0")
        return f if f > 0 else None
    except (ValueError, ZeroDivisionError):
        return None

def pick(avg, real=None):
    src = avg or real or Fraction(30)
    vfr = bool(avg and real and abs(float(avg - real)) / float(real) > 0.003)
    f = src
    if f > Fraction(605, 10):   # 120, 240 к/с → 60 (или 100 → 50): целое деление, кадры берутся через один
        k = 2
        while f / k > Fraction(605, 10): k += 1
        f = f / k
    near = min(STD, key=lambda s: abs(float(s - f)))
    # к стандартной — если близко; при VFR не выше средней (иначе копия получит дубли кадров)
    if abs(float(near - f)) / float(near) <= 0.015 and (not vfr or near <= f * Fraction(1003, 1000)): f = near
    else: f = Fraction(round(float(f) * 1000), 1000)
    return {"fps": f"{f.numerator}/{f.denominator}", "fpsf": round(float(f), 3), "src": round(float(src), 3), "vfr": vfr}

def main():
    d = json.load(sys.stdin)
    v = next((s for s in d.get("streams", []) if s.get("codec_type") == "video"), {})
    print(json.dumps(pick(frac(v.get("avg_frame_rate")), frac(v.get("r_frame_rate")))))

if __name__ == "__main__":
    main()
