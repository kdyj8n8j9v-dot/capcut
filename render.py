#!/usr/bin/env python3
"""Render an editor project from the 10-bit camera originals to H.265 10-bit 4:2:2.

    python3 render.py <project.json> [--out file.mov] [--still SECONDS out.png] [--draft]

project.json = the editor's project document (see README.md). Each clip's `file` names the
original in originals/ (fetched from MEGA «Исходники» with `bash scripts/cloud.sh pull`). Processing is float32
from rgb48 (16-bit) decode; the encoder gets rgb48 and writes yuv422p10le, Main 4:2:2 10, BT.709.
--draft: 1/2 size, fast preset (checks only, never delivered).
"""
import argparse
import json
import math
import re
import subprocess
import sys
import time
from concurrent.futures import ThreadPoolExecutor
import lut as LUT
from fractions import Fraction
from pathlib import Path

import cv2
import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))
import grade as G  # noqa: E402

ROOT = Path(__file__).resolve().parent
ORIG = ROOT / "originals"
FADE = 0.012  # s, audio fade at every join


PROBES = {}   # часть сборки из кусков оригиналов (worker/slice.py): размер и частота — от целого файла, не от куска


def use_probes(project):
    PROBES.clear()
    for name, i in (project.get("probe") or {}).items():
        PROBES[name] = {**i, "fps": Fraction(str(i["fps"]))}


def seg_n(s, fps):
    """кадров в отрезке; у части из кусков — число из целого проекта (иначе сдвиг времени мог бы перевернуть округление)"""
    return int(s["_n"]) if s.get("_n") is not None else round(seg_len(s) * fps)


def probe(path):
    if Path(path).name in PROBES:
        return dict(PROBES[Path(path).name])
    out = subprocess.run(["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries",
                          "stream=width,height,r_frame_rate,pix_fmt,profile,color_space,color_transfer,color_primaries:stream_side_data=rotation",
                          "-of", "json", str(path)], capture_output=True, text=True, check=True)
    s = json.loads(out.stdout)["streams"][0]
    rot = 0
    for sd in s.get("side_data_list", []) or []:
        rot = int(sd.get("rotation", 0) or 0)
    w, h = s["width"], s["height"]
    if rot in (90, -90, 270, -270):
        w, h = h, w
    return {"w": w, "h": h, "fps": Fraction(s["r_frame_rate"]), "pix_fmt": s.get("pix_fmt"),
            "trc": s.get("color_transfer")}


def clip_path(clip):
    p = Path(clip["file"])
    return p if p.is_absolute() else ORIG / p


def decode(path, t0, dur, w, h, fps=None, speed=1.0, count=None):
    """Yield float32 HxWx3 frames (0..1) of [t0, t0+dur) of the source — rgb48 decode, BT.709 limited → full.
    fps: the output rate, given only for a take shot at another rate (frames are dropped/repeated to match).
    speed ≠ 1 (the app's clip speed): source time is squeezed/stretched, then sampled at fps (needs fps)."""
    vf = "scale=in_color_matrix=bt709:in_range=tv:out_range=pc:flags=accurate_rnd+full_chroma_int,format=rgb48le"
    pre = f"setpts=PTS/{speed:.6f},fps={fps}," if speed != 1 else (f"fps={fps}," if fps else "")
    # -t before -i: dur is SOURCE seconds (after -i it limited the slowed output — a slowed take froze after its first part)
    # без fps: ffmpeg и так выдаёт кадры с постоянной частотой клипа (r_frame_rate) — называем её явно: у куска оригинала
    # с переменной частотой (iPhone в темноте; worker/slice.py) своя r_frame_rate, а кадры должны быть те же, что у целого файла
    rate = [] if fps else ["-r", str(probe(path)["fps"])]
    # поиск в два шага: грубо на 1 с раньше (ffmpeg -ss до -i ищет опорный кадр по dts — у HEVC с B-кадрами, как у iPhone,
    # рядом с опорным кадром он терял кадры перед ним и повторял соседний), точно — обрезкой по времени после декодирования
    # (trim: кадры раньше t0 выбрасываются; −1 мкс — кадр ровно в t0 остаётся при любом шуме в последнем знаке)
    c0 = max(0.0, t0 - 1.0)
    cut = f"trim=start={max(0.0, t0 - c0 - 1e-6):.6f},setpts=PTS-STARTPTS,"
    cmd = ["ffmpeg", "-v", "error", "-ss", f"{c0:.6f}", "-t", f"{t0 - c0 + dur:.6f}", "-i", str(path), "-an",
           "-vf", cut + pre + vf, *rate, *(["-frames:v", str(count)] if count else []), "-f", "rawvideo", "-"]
    p = subprocess.Popen(cmd, stdout=subprocess.PIPE)
    n = w * h * 3 * 2
    try:
        while True:
            buf = p.stdout.read(n)
            if len(buf) < n:
                break
            yield LUT.u2f(buf, h, w)
    finally:
        if p.poll() is None:   # not all frames were needed: stop quietly
            p.kill()
        p.wait()


def has_audio(path):
    out = subprocess.run(["ffprobe", "-v", "error", "-select_streams", "a:0", "-show_entries", "stream=index", "-of", "csv=p=0", str(path)],
                         capture_output=True, text=True).stdout.strip()
    return bool(out)


def spd(s):
    return float(s.get("speed") or 1)


def seg_len(s):
    """Length of a segment on the timeline (the source part played at its speed or along its speed curve)."""
    if s.get("map"):
        return float(s["map"][-1][1])
    return (s["out"] - s["in"]) / spd(s)


def map_src(m, out_t):
    """Speed curve (the app's speed.mjs curveMap: [[source s, timeline s], …] from the segment start): timeline → source."""
    if out_t <= m[0][1]:
        return m[0][0]
    for (s0, o0), (s1, o1) in zip(m, m[1:]):
        if out_t <= o1:
            return s0 + (s1 - s0) * (out_t - o0) / max(1e-12, o1 - o0)
    return m[-1][0]


def curve_frames(src, m, n, fps, src_fps):
    """n output frames along a speed curve: source frames are taken (repeated or skipped) at mapped times."""
    cur, idx = None, -1
    for k in range(n):
        want = int(map_src(m, (k + 0.5) / fps) * src_fps)
        while idx < want:
            nxt = next(src, None)
            if nxt is None:
                break
            cur, idx = nxt, idx + 1
        if cur is not None:
            yield cur


_DIS = {}


def _grid(h, w):
    if (h, w) not in _DIS:
        x, y = np.meshgrid(np.arange(w, dtype=np.float32), np.arange(h, dtype=np.float32))
        _DIS.clear()
        _DIS[(h, w)] = (x, y)
    return _DIS[(h, w)]


def pair_flow(a, b):
    """optical flow both ways between two source frames (OpenCV DIS on a ≤960 px copy, scaled back up)"""
    h, w = a.shape[:2]
    k = min(1.0, 960.0 / w)
    sw, sh = max(8, int(w * k)), max(8, int(h * k))
    g = [cv2.resize(cv2.cvtColor((f * 255).astype(np.uint8), cv2.COLOR_RGB2GRAY), (sw, sh), interpolation=cv2.INTER_AREA) for f in (a, b)]
    dis = cv2.DISOpticalFlow_create(cv2.DISOPTICAL_FLOW_PRESET_MEDIUM)
    up = lambda f: cv2.resize(f, (w, h), interpolation=cv2.INTER_LINEAR) / k
    return up(dis.calc(g[0], g[1], None)), up(dis.calc(g[1], g[0], None))


def warp_mid(a, b, flows, t):
    """the frame between a (t=0) and b (t=1): two linear warps (by a→b and by b→a flow), averaged"""
    f01, f10 = flows
    X, Y = _grid(*a.shape[:2])
    rm = lambda img, fx, fy: cv2.remap(img, X + fx, Y + fy, cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)
    out = (1 - t) * rm(a, -t * f01[..., 0], -t * f01[..., 1]) + t * rm(b, (1 - t) * f01[..., 0], (1 - t) * f01[..., 1])
    out += (1 - t) * rm(a, t * f10[..., 0], t * f10[..., 1]) + t * rm(b, -(1 - t) * f10[..., 0], -(1 - t) * f10[..., 1])
    return out * 0.5


def pair_flow_hq(a, b):
    """«Высокое качество»: поток на копии до 1920 px (DIS MEDIUM с уточнением)"""
    h, w = a.shape[:2]
    k = min(1.0, 1920.0 / w)
    sw, sh = max(8, int(w * k)), max(8, int(h * k))
    g = [cv2.resize(cv2.cvtColor((f * 255).astype(np.uint8), cv2.COLOR_RGB2GRAY), (sw, sh), interpolation=cv2.INTER_AREA) for f in (a, b)]
    dis = cv2.DISOpticalFlow_create(cv2.DISOPTICAL_FLOW_PRESET_MEDIUM)
    dis.setVariationalRefinementIterations(10)
    f01, f10 = dis.calc(g[0], g[1], None), dis.calc(g[1], g[0], None)
    # проверка «туда-обратно»: где поток не сходится (перекрытие) — там берём одну сторону, а не смесь двух искажений
    X, Y = np.meshgrid(np.arange(sw, dtype=np.float32), np.arange(sh, dtype=np.float32))
    back = cv2.remap(f10, X + f01[..., 0], Y + f01[..., 1], cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)
    occ = (np.linalg.norm(f01 + back, axis=-1) > 1.5).astype(np.float32)
    occ = cv2.GaussianBlur(occ, (0, 0), 2)
    up = lambda f: cv2.resize(f, (w, h), interpolation=cv2.INTER_LINEAR) / k
    return up(f01), up(f10), cv2.resize(occ, (w, h), interpolation=cv2.INTER_LINEAR)[..., None]


def warp_mid_hq(a, b, flows, t):
    f01, f10, occ = flows
    X, Y = _grid(*a.shape[:2])
    rm = lambda img, fx, fy: cv2.remap(img, X + fx, Y + fy, cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)
    wa = rm(a, -t * f01[..., 0], -t * f01[..., 1]) * 0.5 + rm(a, t * f10[..., 0], t * f10[..., 1]) * 0.5
    wb = rm(b, (1 - t) * f01[..., 0], (1 - t) * f01[..., 1]) * 0.5 + rm(b, -(1 - t) * f10[..., 0], -(1 - t) * f10[..., 1]) * 0.5
    mix = (1 - t) * wa + t * wb
    side = wa if t < 0.5 else wb
    return mix * (1 - occ) + side * occ


GAMMA = 2.2   # смешивание и смаз — в линейном свете (как свет на матрице), иначе тёмные «призраки»
lin = lambda x: np.power(np.clip(x, 0, 1), GAMMA)
unlin = lambda x: np.power(np.clip(x, 0, 1), 1 / GAMMA)


def reversed_frames(path, t0, t1, w, h, sf, chunk=0.5):
    """кадры исходника [t0, t1) в обратном порядке: куски по 0.5 с с конца (весь клип в памяти не держим)"""
    e = t1
    while e > t0 + 1e-6:
        a = max(t0, e - chunk)
        part = [f.astype(np.float16) for f in decode(path, a, e - a, w, h, sf)]
        for f in reversed(part):
            yield f.astype(np.float32)
        e = a


def auto_interp(path, seg, info, fo):
    """«Авто» (app/js/retime.mjs autoInterp): по замедлению и по движению, измеренному на двух соседних кадрах середины клипа"""
    sf = float(info["fps"])
    v = min((s1 - s0) / max(1e-9, o1 - o0) for (s0, o0), (s1, o1) in zip(seg["map"], seg["map"][1:])) if seg.get("map") else spd(seg)
    r = v * sf / fo
    if r >= 0.95:
        return "nearest"
    mid = (seg["in"] + seg["out"]) / 2
    fr = [f for _, f in zip(range(2), decode(path, mid, 3.0 / sf, info["w"], info["h"], sf))]
    s = None
    if len(fr) == 2:
        k = min(1.0, 960.0 / fr[0].shape[1])
        g = [cv2.resize(cv2.cvtColor((f * 255).astype(np.uint8), cv2.COLOR_RGB2GRAY), None, fx=k, fy=k, interpolation=cv2.INTER_AREA) for f in fr]
        flow = cv2.DISOpticalFlow_create(cv2.DISOPTICAL_FLOW_PRESET_FAST).calc(g[0], g[1], None)
        s = float(np.median(np.linalg.norm(flow, axis=-1))) / g[0].shape[1]
    if s is not None and s > 0.04:
        return "blend"
    if r < 0.4 and (s is None or s < 0.02):
        return "flowhq"
    return "flow" if r < 0.75 else "blend"


def retime_frames(src, times, sf, fo, mode="nearest", shutter=0.0):
    """Кадры ролика по времени исходника (как Retime в Resolve). src — кадры исходника подряд (sf к/с),
    times — время исходника (с от начала) для каждого кадра ролика. mode: nearest | blend | flow | flowhq.
    shutter — выдержка (доля: 0.5 = 180°): при ускорении усредняются кадры исходника в окне [p − s·r/2, p + s·r/2]."""
    it, buf, got, flows = iter(src), {}, 0, (None, None)

    def frame(i):
        nonlocal got
        while got <= i:
            f = next(it, None)
            if f is None:
                break
            buf[got] = f
            got += 1
        return buf.get(i)
    last = None
    for k, ts in enumerate(times):
        dt = abs((times[k + 1] - ts) if k + 1 < len(times) else (ts - times[k - 1]) if k else 1 / fo)
        r = dt * sf   # кадров исходника на один кадр ролика
        p = max(0.0, ts * sf - 0.5)
        lo = int(p - shutter * r / 2) - 1
        for old in [q for q in buf if q < lo - 1]:
            del buf[old]
        if shutter > 0 and shutter * r > 1.5:   # смаз движения при ускорении
            a0, a1 = p - shutter * r / 2, p + shutter * r / 2
            acc, wsum = None, 0.0
            for i in range(int(math.floor(a0 + 0.5)), int(math.floor(a1 + 0.5)) + 1):
                f = frame(max(0, i))
                if f is None:
                    break
                wgt = min(a1, i + 0.5) - max(a0, i - 0.5)   # доля кадра внутри окна
                if wgt <= 0:
                    continue
                acc = lin(f) * wgt if acc is None else acc + lin(f) * wgt
                wsum += wgt
            if acc is not None:
                last = unlin(acc / wsum).astype(np.float32)
                yield last
                continue
        i, f = int(p), p - int(p)
        a, b = frame(i), frame(i + 1)
        if a is None:
            if last is not None:
                yield last
            continue
        if mode == "nearest" or b is None or r >= 0.95 or f < 0.08 or f > 0.92:
            last = a if (b is None or f < 0.5) else b
        elif mode == "blend":
            last = unlin((1 - f) * lin(a) + f * lin(b)).astype(np.float32)
        else:
            if flows[0] != i:
                flows = (i, pair_flow_hq(a, b) if mode == "flowhq" else pair_flow(a, b))
            last = (warp_mid_hq if mode == "flowhq" else warp_mid)(a, b, flows[1], f).astype(np.float32)
        yield last


def atempo(speed):
    """atempo takes 0.5…2 per filter: chain them for 0.25…4."""
    out, k = [], speed
    while k > 2:
        out.append("atempo=2"); k /= 2
    while k < 0.5:
        out.append("atempo=0.5"); k /= 0.5
    out.append(f"atempo={k:.6f}")
    return ",".join(out)


def total_len(segs):
    """the film's length: dissolves (xfade) overlap a take and the next one"""
    return sum(seg_len(s) for s in segs) - sum(float(s.get("xfade") or 0) for s in segs[:-1])


def noise_floor(wav):
    """Noise floor of the joined track in dBFS: the 10th percentile of 50 ms RMS windows (pauses between words)."""
    raw = subprocess.run(["ffmpeg", "-v", "error", "-i", str(wav), "-f", "f32le", "-ac", "1", "-ar", "48000", "-"],
                         capture_output=True, check=True).stdout
    x = np.frombuffer(raw, np.float32)
    n = len(x) // 2400
    if n < 4:
        return -60.0
    r = np.sqrt(np.mean(x[: n * 2400].reshape(n, 2400) ** 2, axis=1)) + 1e-9
    return float(np.clip(20 * np.log10(np.percentile(r, 10)), -80, -20))


def analyze_voice(wav):
    """Замер записи голоса (как звукорежиссёр слушает исходник): уровень шума в паузах, отношение речь/шум, гул сети 50/60 Гц,
    низкий гул (< 80 Гц), бубнение (200–400 Гц), шипящие (5–9 кГц), разборчивость (2–5 кГц), разброс громкости фраз.
    Только числа — без текста и самих звуков."""
    raw = subprocess.run(["ffmpeg", "-v", "error", "-i", str(wav), "-f", "f32le", "-ac", "1", "-ar", "48000", "-"], capture_output=True, check=True).stdout
    x = np.frombuffer(raw, np.float32)
    W = 2400   # окна по 50 мс
    n = len(x) // W
    if n < 8:
        return None
    fr = x[: n * W].reshape(n, W)
    db = 20 * np.log10(np.sqrt(np.mean(fr ** 2, axis=1)) + 1e-9)
    floor = float(np.percentile(db, 10))
    sp = db > max(floor + 12, np.percentile(db, 60) - 6)   # речь: заметно выше шума
    qu = db < floor + 4                                       # паузы
    if sp.sum() < 4:
        return None
    win = np.hanning(W)
    spec = lambda m: np.mean(np.abs(np.fft.rfft(fr[m][:400] * win, axis=1)) ** 2, axis=0) + 1e-12
    f = np.fft.rfftfreq(W, 1 / 48000)
    S, Q = spec(sp), spec(qu) if qu.sum() >= 4 else spec(sp)
    band = lambda P, lo, hi: 10 * np.log10(P[(f >= lo) & (f < hi)].mean())
    L = 48000   # гул сети: спектр с шагом 1 Гц по всей записи (гул идёт непрерывно)
    k = len(x) // L
    H = np.mean(np.abs(np.fft.rfft(x[: k * L].reshape(k, L) * np.hanning(L), axis=1)) ** 2, axis=0) + 1e-12 if k else None
    fh = np.fft.rfftfreq(L, 1 / 48000)
    def hum(hz):   # пик сети над соседними частотами, дБ
        if H is None:
            return 0.0
        b = lambda lo, hi: 10 * np.log10(H[(fh >= lo) & (fh <= hi)].mean())
        return float(b(hz - 1, hz + 1) - (b(hz - 10, hz - 4) + b(hz + 4, hz + 10)) / 2)
    mid = band(S, 1000, 4000)
    return {"floor": round(floor, 1), "speech": round(float(np.median(db[sp])), 1), "snr": round(float(np.median(db[sp]) - floor), 1),
            "hum50": round(hum(50), 1), "hum60": round(hum(60), 1), "low": round(band(S, 20, 80) - mid, 1), "mud": round(band(S, 200, 400) - band(S, 500, 1000), 1),
            "sib": round(band(S, 5000, 9000) - mid, 1), "pres": round(band(S, 2000, 5000) - band(S, 300, 1000), 1),
            "spread": round(float(np.percentile(db[sp], 90) - np.percentile(db[sp], 10)), 1)}


def auto_voice(m):
    """Обработка голоса под эту запись (по замеру analyze_voice): чем хуже место — тем сильнее нужная чистка, лишнего не трогает."""
    c = lambda v: round(float(min(1.0, max(0.0, v))), 2)
    # точки отсчёта — средний спектр речи (LTASS): обычная речь ≈ low −10, mud +4, pres −16, sib −10 дБ; отклонение — пропорционально
    p = {"rumble": c((m["low"] + 8) / 12), "denoise": c((35 - m["snr"]) / 15), "dehum": 50 if m["hum50"] > 10 else 60 if m["hum60"] > 10 else 0,
         "mud": c((m["mud"] - 4) / 6), "deess": c((m["sib"] + 9) / 8), "pres": c((-18 - m["pres"]) / 10), "air": round(c((-18 - m["sib"]) / 10) * 0.6, 2),
         "comp": c((m["spread"] - 6) / 10), "leveler": c((m["spread"] - 8) / 10)}
    p["rumble"] = max(p["rumble"], 0.3)   # самый низ речи не нужен никогда — убираем всегда немного
    return p


def audio_params(a):
    """Sound settings with defaults; an old project's single «Улучшить голос» (voice) becomes the separate controls."""
    a = dict(a or {})
    vc = float(a.get("voice") or 0)
    if vc > 0 and "comp" not in a:
        a.update(rumble=(20 + 40 * vc) / 80, mud=vc / 2, pres=0.667 * vc, air=0.333 * vc, comp=vc)
    if a.get("normalize") and not a.get("lufs"):
        a["lufs"] = -14
    for k in ("rumble", "denoise", "deess", "body", "mud", "pres", "air", "comp", "leveler", "fade_in", "fade_out"):
        a[k] = float(a.get(k) or 0)
    a["dehum"] = int(a.get("dehum") or 0)
    a["lufs"] = float(a.get("lufs") or 0)
    return a


def audio_chain(a, T, nf=-60.0):
    """«Звук» tab, the same chain the preview runs in Web Audio (app.html audioOn). Order as in Adobe Audition's
    Essential Sound → Dialogue and Auphonic: Repair (rumble, hum, noise, sibilance) → Clarity (EQ, compressor) →
    Leveler (phrase levels; pauses and noise are not lifted) → Loudness target → volume, fades, limiter."""
    a = audio_params(a)
    vol = 0.0 if a.get("mute") else float(a.get("volume", 1.0))
    f = ["aformat=sample_fmts=fltp:sample_rates=48000"]
    if a["rumble"] > 0:
        f.append(f"highpass=f={40 + 80 * a['rumble']:.0f}:p=2")
    if a["dehum"] in (50, 60):
        f += [f"equalizer=f={a['dehum'] * k}:t=q:w=12:g=-24" for k in (1, 2, 3)]
    if a["denoise"] > 0:
        # floor measured on this track; afftdn accepts −80…−20 dB only (a noisy take measured −21 dB → −18 failed the export)
        f.append(f"afftdn=nr={6 + 24 * a['denoise']:.1f}:nf={max(-80.0, min(-20.0, nf + 3)):.1f}")
    if a["deess"] > 0:
        f.append(f"deesser=i={a['deess']:.2f}:m=0.5:f=0.5")
    if a["body"]:
        f.append(f"lowshelf=f=150:g={6 * a['body']:.2f}")
    if a["mud"] > 0:
        f.append(f"equalizer=f=300:t=q:w=1:g={-6 * a['mud']:.2f}")
    if a["pres"]:
        f.append(f"equalizer=f=3000:t=q:w=0.9:g={6 * a['pres']:.2f}")
    if a["air"]:
        f.append(f"highshelf=f=10000:g={6 * a['air']:.2f}")
    if a["comp"] > 0:
        c = a["comp"]
        f.append(f"acompressor=threshold={10 ** ((-18 - 6 * c) / 20):.4f}:ratio={1 + 3 * c:.2f}:attack=10:release=120")
        vol *= voice_makeup(c)
    if a["leveler"] > 0:  # Auphonic-style leveler: lifts quiet phrases up to +12·l dB, frames below the noise gate stay
        thr = min(0.5, 10 ** ((nf + 6) / 20))  # 6 dB above the noise floor: pauses are not lifted
        f.append(f"dynaudnorm=f=250:g=7:p=0.9:m={10 ** (12 * a['leveler'] / 20):.2f}:t={thr:.5f}")  # ~1.75 s window, ≤ +12 dB
    if a["lufs"] < 0:
        f.append(f"loudnorm=I={a['lufs']:.0f}:TP=-1.5:LRA=11")
    f.append(f"volume={vol:.4f}")
    if a["fade_in"] > 0:
        f.append(f"afade=t=in:st=0:d={min(a['fade_in'], T):.3f}")
    if a["fade_out"] > 0:
        f.append(f"afade=t=out:st={max(0, T - a['fade_out']):.3f}:d={min(a['fade_out'], T):.3f}")
    if vol > 1 or a["comp"] > 0 or a["leveler"] > 0 or a["lufs"] < 0 or a["body"] > 0 or a["pres"] > 0 or a["air"] > 0:
        f.append("alimiter=limit=0.97:level=false")
    return ",".join(f)


def voice_makeup(c):
    """Gain back what the voice compressor takes from speech at about −12 dBFS (same formula as app.html fadeTick)."""
    thr, ratio = -18 - 6 * c, 1 + 3 * c
    return 10 ** (((-12 - thr) * (1 - 1 / ratio)) / 20)


def build_audio(project, out_wav):
    segs, inputs, parts = project["timeline"], [], []
    clips = project["clips"]
    # per take: its own volume (clip «Громкость», 0 = no sound); the film's volume, fades and the voice chain run once on the joined track
    fmt = "aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo"
    for i, s in enumerate(segs):
        path = clip_path(clips[s["clip"]])
        inputs += ["-i", str(path)]
        d = seg_len(s)
        vol = 0.0 if s.get("mute") or s.get("pitch") == "mute" else float(s.get("volume", 1.0))
        natural = s.get("pitch") == "natural"   # «как плёнка»: быстрее — выше, медленнее — ниже (без сохранения тона)
        tempo = (lambda v: f"asetrate={48000 * v:.3f},aresample=48000") if natural else atempo
        rev = ",areverse" if s.get("reverse") else ""
        fi = min(d, max(FADE, float(s.get("fadeIn") or 0)))   # плавное появление и затухание звука клипа (app «Громкость»)
        fo = min(d, max(FADE, float(s.get("fadeOut") or 0)))
        if s.get("freeze") is not None or not has_audio(path):   # стоп-кадр или съёмка без звука — тишина той же длины
            parts.append(f"anullsrc=r=48000:cl=stereo,atrim=0:{d:.6f},{fmt}[a{i}]")
        elif s.get("map"):   # speed curve: short pieces, each at its own tempo, joined
            m, k = s["map"], 12
            step = max(1, (len(m) - 1) // k)
            pts = m[::step] if m[::step][-1] == m[-1] else m[::step] + [m[-1]]
            pieces = []
            for j, ((s0, o0), (s1, o1)) in enumerate(zip(pts, pts[1:])):
                if o1 - o0 < 1e-3:
                    continue
                tp = max(0.1, min(10.0, (s1 - s0) / (o1 - o0)))
                parts.append(f"[{i}:a]atrim={s['in'] + s0:.6f}:{s['in'] + s1:.6f},asetpts=PTS-STARTPTS,{fmt},{tempo(tp)}[c{i}_{j}]")
                pieces.append(f"[c{i}_{j}]")
            parts.append("".join(pieces) + f"concat=n={len(pieces)}:v=0:a=1,atrim=0:{d:.6f},apad=whole_dur={d:.6f},"
                         f"afade=t=in:d={fi:.6f},afade=t=out:st={max(0, d - fo):.6f}:d={fo:.6f},volume={vol:.4f}[a{i}]")
        else:
            parts.append(f"[{i}:a]atrim={s['in']:.6f}:{s['out']:.6f},asetpts=PTS-STARTPTS,{fmt}{rev},"
                         + (tempo(spd(s)) + "," if spd(s) != 1 else "") +
                         f"afade=t=in:d={fi:.6f},afade=t=out:st={max(0, d - fo):.6f}:d={fo:.6f},volume={vol:.4f}[a{i}]")
    # takes joined one by one: a dissolve (xfade) crossfades the sound over its length, a plain cut just follows
    chain = "[a0]"
    for i in range(1, len(segs)):
        x = float(segs[i - 1].get("xfade") or 0)
        parts.append(f"{chain}[a{i}]" + (f"acrossfade=d={x:.6f}:c1=tri:c2=tri" if x > 0 else "concat=n=2:v=0:a=1") + f"[j{i}]")
        chain = f"[j{i}]"
    fc = ";".join(parts) + (f";{chain}anull[a]" if len(segs) > 1 else ";[a0]anull[a]")
    joined = Path(out_wav).with_suffix(".joined.wav")
    subprocess.run(["ffmpeg", "-v", "error", "-y", *inputs, "-filter_complex", fc, "-map", "[a]",
                    "-c:a", "pcm_f32le", "-ar", "48000", str(joined)], check=True)
    # звуки с источником-видео (app «Звук отдельно»: sounds[].media) — файл = оригинал клипа
    snds = [dict(x, file=str(clip_path(clips[x["media"]]))) if x.get("media") in clips else x for x in project.get("sounds") or []]
    snds = [x for x in snds if x.get("file") and Path(x["file"]).exists() and (not x.get("media") or has_audio(Path(x["file"])))]
    vs = [x for x in snds if x.get("asVoice")]
    if vs:   # «обработка как у голоса»: в дорожку голоса до обработки — замер, шумодав, выравнивание и громкость те же, что у звука клипов
        mixed = joined.with_suffix(".asvoice.wav")
        mix_sounds(joined, vs, total_len(segs), mixed, None, limit=False)
        joined.unlink(missing_ok=True); mixed.rename(joined)
    a = dict(project.get("audio") or {})
    ap = audio_params(a)
    if a.get("preset") in ("auto", "montage"):   # «Авто» / «Монтаж»: обработка под эту запись; значения, записанные явно (чатом), главнее
        m = analyze_voice(joined)
        if m:
            auto = auto_voice(m)
            own = {k: a[k] for k in auto if k in (a.get("own") or []) and k in a}   # own — ключи, которые чат задал сам
            a = {**a, **auto, **own}
            ap = audio_params(a)
            print("голос: замер " + json.dumps(m) + " → " + json.dumps(auto), file=sys.stderr)
            Path(out_wav).with_suffix(".voice.json").write_text(json.dumps({"measure": m, "auto": auto, "own": sorted(own)}))
    if a.get("dfn") and ap["denoise"] > 0:   # пресет «Монтаж»: шумодав DeepFilterNet, если он есть у сборщика (иначе afftdn с пометкой)
        if deep_filter(joined):
            a["denoise"] = 0; ap["denoise"] = 0
        else:
            print("шумодав: DeepFilterNet у сборщика нет — работает обычный (afftdn)", file=sys.stderr)
    nf = noise_floor(joined) if (ap["denoise"] or ap["leveler"]) else -60.0
    sounds = [x for x in snds if not x.get("asVoice")]
    for v in (project.get("scene") or {}).get("videos") or []:   # звук видео в графике сцены — как у видео-наложения
        if float(v.get("volume") or 0) > 0 and v.get("media") in clips:
            path = clip_path(clips[v["media"]])
            if path.exists() and has_audio(path):
                sounds.append({"file": str(path), "from": float(v.get("from") or 0), "start": float(v["start"]), "end": float(v["end"]),
                               "volume": float(v["volume"]), "fadeIn": v.get("fadeIn") or 0, "fadeOut": v.get("fadeOut") or 0})
    for o in project.get("overlays") or []:   # звук видео-наложения (app «Наложение» → «Звук этого видео»): как звук на дорожке
        if o.get("kind") == "video" and float(o.get("volume") or 0) > 0 and o.get("clip") in clips:
            path = clip_path(clips[o["clip"]])
            if path.exists() and has_audio(path):
                sounds.append({"file": str(path), "from": float(o.get("from") or 0), "start": float(o["start"]), "end": float(o["end"]),
                               "volume": float(o["volume"]), "fadeIn": o.get("fadeIn") or 0, "fadeOut": o.get("fadeOut") or 0})
    voice = Path(out_wav).with_suffix(".voice.wav") if sounds else Path(out_wav)
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", str(joined), "-af", audio_chain(a, total_len(segs), nf),
                    "-c:a", "pcm_s24le", "-ar", "48000", str(voice)], check=True)
    joined.unlink(missing_ok=True)
    if sounds:
        mix_sounds(voice, sounds, total_len(segs), out_wav, project.get("speech"))
        voice.unlink(missing_ok=True)
    if ap["lufs"] < 0:   # итоговая громкость — у всего микса, а не только у голоса (−14 LUFS, пик ≤ −1 dBTP)
        finalize_loudness(out_wav, ap["lufs"], -1.0)


def loudness(wav):
    """Integrated loudness (LUFS) and true peak (dBTP) of a file — ffmpeg ebur128 (EBU R128 / ITU-R BS.1770)."""
    r = subprocess.run(["ffmpeg", "-v", "info", "-nostats", "-i", str(wav), "-af", "ebur128=peak=true", "-f", "null", "-"], capture_output=True, text=True)
    tail = r.stderr[r.stderr.rfind("Summary:"):]
    i = re.search(r"I:\s*(-?[\d.]+|-inf) LUFS", tail)
    tp = re.search(r"Peak:\s*(-?[\d.]+|-inf) dBFS", tail)
    f = lambda m: float(m.group(1)) if m and m.group(1) != "-inf" else -99.0
    return f(i), f(tp)


def finalize_loudness(wav, target=-14.0, tp=-1.0):
    """Whole mix (voice + music + sounds) to the target loudness in two passes: measure, then one even gain (no pumping),
    then a true-peak limiter at 4× sample rate (catches peaks between samples) so the peak stays ≤ tp dBTP."""
    I, _ = loudness(wav)
    if I < -70:   # silence: nothing to normalise
        return
    gain = target - I
    lim = 10 ** ((tp - 0.3) / 20)
    tmp = Path(wav).with_suffix(".loud.wav")
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", str(wav), "-af",
                    f"volume={gain:.3f}dB,aresample=192000,alimiter=limit={lim:.5f}:attack=0.5:release=60:level=false,aresample=48000",
                    "-c:a", "pcm_s24le", "-ar", "48000", str(tmp)], check=True)
    tmp.replace(wav)


DUCK = {"db": -12.0, "att": 0.08, "rel": 0.35}


def duck_gain(spans, n, sr, db=-12.0, att=0.08, rel=0.35):
    """Громкость музыки под голосом по окнам речи (app/js/duck.mjs duckGain): n отсчётов, множитель 1 … 10^(db/20)."""
    import numpy as np
    t = np.arange(n) / sr
    a = np.zeros(n, np.float32)
    for s0, e0 in spans:
        lo, hi = max(0, int((s0 - att) * sr)), min(n, int((e0 + rel) * sr) + 1)
        if lo >= hi:
            continue
        tt = t[lo:hi]
        a[lo:hi] = np.maximum(a[lo:hi], np.minimum(np.clip((tt - (s0 - att)) / att, 0, 1), np.clip((e0 + rel - tt) / rel, 0, 1)))
    return 1 - (1 - 10 ** (db / 20)) * a


def scene_behind_spans(project):
    """Время графики сцены «за человеком» (корни со style.behind; время уже в секундах ролика — bakeScene)."""
    out = []
    for e in (project.get("scene") or {}).get("elements") or []:
        if not e.get("parent") and (e.get("style") or {}).get("behind"):
            lf = e.get("life") or {}
            out.append((float((lf.get("from") or {}).get("t", 0)), float((lf.get("to") or {}).get("t", 1e9))))
    return out


def deep_filter(wav, atten=40):
    """Шумодав DeepFilterNet (нейросеть: шум в паузах уходит, голос почти не трогается). Программа deep-filter
    (готовая сборка DeepFilterNet на Rust, модель внутри; ставится в программы сборщика) или deepFilter (python).
    atten — предел подавления, дБ (40 — заметно чище, но голос живой). Длина файла сохраняется. True — получилось."""
    import shutil, tempfile
    exe = shutil.which("deep-filter") or shutil.which("deepFilter")
    if not exe:
        return False
    out = Path(tempfile.mkdtemp())
    try:
        n = probe_samples(wav)
        args = [exe, "-D", "-a", str(atten), "-o", str(out), str(wav)] if exe.endswith("deep-filter") else [exe, "--atten-lim", str(atten), "-o", str(out), str(wav)]
        subprocess.run(args, check=True, capture_output=True, timeout=1800)
        got = next(out.glob("*.wav"), None)
        if not got:
            return False
        tmp = Path(wav).with_suffix(".dfn.wav")
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", str(got), "-af", f"apad=whole_len={n},atrim=end_sample={n}", "-c:a", "pcm_f32le", "-ar", "48000", str(tmp)], check=True)
        tmp.replace(wav)
        return True
    except Exception as e:
        print("шумодав DeepFilterNet не сработал:", type(e).__name__, file=sys.stderr)
        return False
    finally:
        shutil.rmtree(out, ignore_errors=True)


def probe_samples(wav):
    """Число отсчётов в файле (на канал)."""
    r = subprocess.run(["ffprobe", "-v", "error", "-select_streams", "a:0", "-count_packets", "-show_entries", "stream=duration_ts,sample_rate", "-of", "json", str(wav)], capture_output=True, text=True)
    st = json.loads(r.stdout or "{}").get("streams", [{}])[0]
    return int(st.get("duration_ts") or 0) or int(float(subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(wav)], capture_output=True, text=True).stdout or 0) * 48000)


def mix_sounds(voice, sounds, T, out_wav, speech=None, limit=True):
    """Music and sound effects on top of the voice track (the app's «Звук» → sounds). Each sound: its part of the file
    (from, start..end on the timeline), volume, fades; «duck» lowers it under the voice (sidechain compressor)."""
    fmt = "aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo"
    inputs, parts, mix = ["-i", str(voice)], [f"[0:a]{fmt},asplit=2[v][sc0]"], ["[v]"]
    if speech is not None:   # есть слова — приглушение по ним (дБ), без сжатия звука голосом
        envs = {}
        for i, x in enumerate(sounds, 1):
            if x.get("duck"):
                import numpy as np
                env = Path(out_wav).with_suffix(f".duck{i}.wav")
                g = duck_gain(speech, int(T * 48000) + 1, 48000, float(x.get("duckDb", DUCK["db"])), DUCK["att"], DUCK["rel"])
                subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "f32le", "-ar", "48000", "-ac", "1", "-i", "-", "-c:a", "pcm_f32le", str(env)], input=g.astype(np.float32).tobytes(), check=True)
                envs[i] = env
        sounds = [dict(x, duck=False, _env=str(envs[i])) if i in envs else x for i, x in enumerate(sounds, 1)]
    ducked = [i for i, x in enumerate(sounds) if x.get("duck")]
    if len(ducked) > 1:   # the voice feeds every ducked sound: split it once per sound
        parts[0] = f"[0:a]{fmt},asplit={len(ducked) + 1}[v]" + "".join(f"[sc{k}]" for k in range(len(ducked)))
    elif not ducked:
        parts[0] = f"[0:a]{fmt}[v]"
    for i, x in enumerate(sounds, 1):
        start, end = max(0.0, float(x["start"])), min(T, float(x["end"]))
        d = end - start
        if d <= 0.01:
            continue
        r = float(x.get("rate") or 1)   # «Звук отдельно» клипа со скоростью: тот же кусок исходника, та же скорость (app sndRate)
        inputs += ["-ss", f"{float(x.get('from') or 0):.6f}", "-t", f"{d * r:.6f}", "-i", str(x["file"])]
        tempo = "" if abs(r - 1) < 1e-6 else "," + (f"asetrate={48000 * r:.3f},aresample=48000" if x.get("pitch") == "natural" else atempo(r))
        k_in = inputs.count("-i") - 1   # номер этого входа у ffmpeg (короткие звуки пропускаются — номер не совпадает с i)
        vol = 0.0 if x.get("mute") else float(x.get("volume", 1))
        fi, fo = min(float(x.get("fadeIn") or 0), d), min(float(x.get("fadeOut") or 0), d)
        ks = x.get("keys") or []
        if ks and not x.get("mute"):   # громкость по ключам (app/js/keys.mjs SND_KEYS): та же кривая, что в превью
            kx, ky, km = [float(k["t"]) for k in ks], [float(k.get("volume", vol)) for k in ks], [k.get("curve") or "smooth" for k in ks]
            ke = key_eases(ks, lambda k, n: k.get(n))
            if ke:   # разгон/торможение у ключей: та же кривая, записанная частыми ровными отрезками
                fx = [kx[0]] + [kx[j] + (kx[j + 1] - kx[j]) * q / 16 for j in range(len(kx) - 1) for q in range(1, 17)]
                kx, ky, km = fx, [curve_at(kx, ky, v, km, ke) for v in fx], ["linear"] * len(fx)
            e = curve_expr(kx, ky, km)
            chain = f"[{k_in}:a]{fmt}{tempo},volume=eval=frame:volume='{e}'"
        else:
            chain = f"[{k_in}:a]{fmt}{tempo},volume={vol:.4f}"
        if fi > 0:
            chain += f",afade=t=in:st=0:d={fi:.3f}"
        if fo > 0:
            chain += f",afade=t=out:st={max(0, d - fo):.3f}:d={fo:.3f}"
        chain += f",adelay={int(round(start * 1000))}:all=1,apad=whole_dur={T:.6f}"
        if x.get("_env"):   # огибающая приглушения на всю длину ролика: умножить
            inputs += ["-i", x["_env"]]
            chain += f",atrim=0:{T:.6f}[p{i}];[{inputs.count('-i') - 1}:a]aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo[e{i}];[p{i}][e{i}]amultiply"
        if x.get("duck"):
            k = ducked.index(i - 1)
            chain += f"[m{i}];[m{i}][sc{k}]sidechaincompress=threshold=0.02:ratio=8:attack=30:release=400:makeup=1"
        parts.append(chain + f"[s{i}]")
        mix.append(f"[s{i}]")
    fc = ";".join(parts) + ";" + "".join(mix) + f"amix=inputs={len(mix)}:normalize=0:duration=first,atrim=0:{T:.6f}" + (",alimiter=limit=0.97:level=false" if limit else "") + "[a]"
    subprocess.run(["ffmpeg", "-v", "error", "-y", *inputs, "-filter_complex", fc, "-map", "[a]",
                    "-c:a", "pcm_s24le", "-ar", "48000", str(out_wav)], check=True)
    for x in sounds:
        if x.get("_env"):
            Path(x["_env"]).unlink(missing_ok=True)


def output_size(project, info):
    o = project.get("output") or {}
    if o.get("w") and o.get("h"):
        return int(o["w"]), int(o["h"])
    w, h = info["w"], info["h"]
    if h >= w:  # vertical source: keep its own size
        return w, h
    return 2160, 3840  # landscape source → 9:16 at 4K height


def ease_u(u, eo, ei):
    """app/js/keys.mjs easeU: время отрезка по кривой Безье (eo, 0)–(1 − ei, 1) — разгон от ключа и торможение к ключу"""
    x1, x2 = eo, 1 - ei
    lo, hi, s = 0.0, 1.0, u
    for _ in range(40):
        s = (lo + hi) / 2
        bx = 3 * (1 - s) * (1 - s) * s * x1 + 3 * (1 - s) * s * s * x2 + s * s * s
        if bx < u:
            lo = s
        else:
            hi = s
    return 3 * (1 - s) * s * s + s * s * s


def key_eases(keys, get):
    """app/js/keys.mjs keyEases: [eout ключа i, ein ключа i+1]; get(k, "ein") — значение ключа"""
    if not any((get(k, "ein") or 0) or (get(k, "eout") or 0) for k in keys):
        return None
    return [[float(get(k, "eout") or 0), float(get(keys[i + 1], "ein") or 0) if i + 1 < len(keys) else 0.0] for i, k in enumerate(keys)]


def curve_at(xs, ys, x, modes=None, eases=None):
    """app/js/keys.mjs curveAt: монотонный кубический сплайн Эрмита через все ключи (pchip, наклон 0 на концах и где
    движение меняет направление); modes[i] — кривая отрезка i→i+1: smooth / linear / hold"""
    n = len(xs)
    if not n:
        return 0.0
    if x <= xs[0] or n == 1:
        return ys[0]
    if x >= xs[-1]:
        return ys[-1]
    i = 0
    while i < n - 2 and x > xs[i + 1]:
        i += 1
    h = max(1e-6, xs[i + 1] - xs[i])
    u, a, b = (x - xs[i]) / h, ys[i], ys[i + 1]
    m = modes[i] if modes else None
    if m == "hold":
        return a
    if m == "linear":
        return a + (b - a) * u
    e = eases[i] if eases else None
    if e and (e[0] > 0 or e[1] > 0):
        return a + (b - a) * ease_u(u, e[0], e[1])

    def d(k):
        return (ys[k + 1] - ys[k]) / max(1e-6, xs[k + 1] - xs[k])

    def slope(k):
        if k <= 0 or k >= n - 1:
            return 0.0
        if modes and (modes[k] == "hold" or modes[k - 1] == "hold"):
            return 0.0
        d0, d1 = d(k - 1), d(k)
        if d0 * d1 <= 0:
            return 0.0
        h0, h1 = xs[k] - xs[k - 1], xs[k + 1] - xs[k]
        w1, w2 = 2 * h1 + h0, h1 + 2 * h0
        return (w1 + w2) / (w1 / d0 + w2 / d1)

    m0, m1, u2 = slope(i) * h, slope(i + 1) * h, u * u
    u3 = u2 * u
    return (2 * u3 - 3 * u2 + 1) * a + (u3 - 2 * u2 + u) * m0 + (-2 * u3 + 3 * u2) * b + (u3 - u2) * m1


def curve_expr(xs, ys, modes=None, var="t"):
    """та же кривая (curve_at), записанная выражением ffmpeg (для volume=eval=frame): по отрезку — многочлен Эрмита"""
    n = len(xs)
    if n == 1:
        return f"{ys[0]:.6f}"
    # наклоны в ключах — как в curve_at
    def slope(k):
        if k <= 0 or k >= n - 1:
            return 0.0
        if modes and (modes[k] == "hold" or modes[k - 1] == "hold"):
            return 0.0
        d0 = (ys[k] - ys[k - 1]) / max(1e-6, xs[k] - xs[k - 1])
        d1 = (ys[k + 1] - ys[k]) / max(1e-6, xs[k + 1] - xs[k])
        if d0 * d1 <= 0:
            return 0.0
        h0, h1 = xs[k] - xs[k - 1], xs[k + 1] - xs[k]
        w1, w2 = 2 * h1 + h0, h1 + 2 * h0
        return (w1 + w2) / (w1 / d0 + w2 / d1)
    expr = f"{ys[-1]:.6f}"
    for i in range(n - 2, -1, -1):
        h = max(1e-6, xs[i + 1] - xs[i])
        a, b, m = ys[i], ys[i + 1], modes[i] if modes else None
        u = f"(({var}-{xs[i]:.6f})/{h:.6f})"
        if m == "hold":
            seg = f"{a:.6f}"
        elif m == "linear":
            seg = f"({a:.6f}+({b - a:.6f})*{u})"
        else:
            m0, m1 = slope(i) * h, slope(i + 1) * h
            seg = (f"((2*pow({u},3)-3*pow({u},2)+1)*{a:.6f}+(pow({u},3)-2*pow({u},2)+{u})*{m0:.6f}"
                   f"+(-2*pow({u},3)+3*pow({u},2))*{b:.6f}+(pow({u},3)-pow({u},2))*{m1:.6f})")
        expr = f"if(lt({var},{xs[i + 1]:.6f}),{seg},{expr})"
    return f"if(lt({var},{xs[0]:.6f}),{ys[0]:.6f},{expr})"


def key_frame(keys, t):
    """keyframes of the take's frame (app/js/keys.mjs): [[seconds from the take's start, scale, x, y, rot, curve?], …] —
    одна плавная кривая через все ключи (curve_at)"""
    names = ("scale", "x", "y", "rot")
    xs = [k[0] for k in keys]
    modes = [k[5] if len(k) > 5 else "smooth" for k in keys]
    eases = key_eases(keys, lambda k, n: (k[6] if n == "ein" else k[7]) if len(k) > 7 else 0)
    return {n: curve_at(xs, [k[i + 1] for k in keys], t, modes, eases) for i, n in enumerate(names)}


ONE_SHOT = {"flash", "shot", "bflash", "out", "in", "zoom", "zshake", "kin", "kout", "spin", "iris", "open", "tvoff", "photo", "flash2", "sweep"}


FX_KEYS = ("amount", "x", "y")


def fx_keyed(f, t):
    """ключи эффекта (app/js/effects.mjs fxKeyed): сила и место по той же кривой, что ключи наложений (keyedAt)"""
    ks = f.get("keys") or []
    if not ks:
        return f
    base = {"amount": float(f.get("amount", 1)), "x": float(f.get("x", 0.5)), "y": float(f.get("y", 0.55))}
    xs = [float(k["t"]) for k in ks]
    modes = [k.get("curve") or "smooth" for k in ks]
    eases = key_eases(ks, lambda k, n: k.get(n))
    out = dict(f)
    for p in FX_KEYS:
        out[p] = curve_at(xs, [float(k.get(p, base[p])) for k in ks], t - f["start"], modes, eases)
    return out


def fx_time(f, t):
    """«Частота» эффекта (app/js/effects.mjs fxTime): ритм быстрее/медленнее, разовые — повторяются rate раз"""
    f = fx_keyed(f, t)
    R = float(f.get("rate") or 1)
    if R == 1 or not (f["start"] <= t < f["end"]):
        return f, t
    d = f["end"] - f["start"]
    if f["kind"] in ONE_SHOT:
        if R <= 1:
            return f, t
        n = max(1, int(math.floor(R + 0.5)))
        per = d / n
        k = min(n - 1, int(math.floor((t - f["start"]) / per)))
        return {**f, "start": f["start"] + k * per, "end": f["start"] + (k + 1) * per}, t
    return {**f, "end": f["start"] + d * R}, f["start"] + (t - f["start"]) * R


def fx_frame(fx, t):
    """moving effects (app/js/effects.mjs fxFrame — same formulas): scale factor, x/y shift (frame parts), rotation (degrees)"""
    s, x, y, r = 1.0, 0.0, 0.0, 0.0
    ss = lambda u: (lambda v: v * v * (3 - 2 * v))(min(1.0, max(0.0, u)))
    hs = lambda n: (lambda v: v - math.floor(v))(math.sin(n * 127.1 + 311.7) * 43758.5453)
    w = 2 * math.pi
    t0 = t
    for f0 in fx or []:
        f, t = fx_time(f0, t0)
        if not (f["start"] <= t < f["end"]):
            continue
        a, u, k = float(f.get("amount", 1)), (t - f["start"]) / max(0.05, f["end"] - f["start"]), f["kind"]
        edge = lambda d: min(1.0, max(0.0, min((t - f["start"]) / d, (f["end"] - t) / d)))
        if k == "shake":
            e = edge(0.12) * a
            x += e * 0.022 * (math.sin(w * 7.3 * t) + 0.5 * math.sin(w * 13.1 * t + 1.3))
            y += e * 0.016 * (math.sin(w * 6.1 * t + 0.4) + 0.5 * math.sin(w * 11.7 * t + 2.1))
            r += e * 1.2 * math.sin(w * 4.3 * t + 0.7)
            s *= 1 + 0.07 * e
        elif k == "zoom":
            s *= 1 + 0.18 * a * (ss(u / 0.2) if u < 0.2 else 1 - ss((u - 0.2) / 0.8))
        elif k == "zshake":
            e = a * (1 - ss(u))
            s *= 1 + 0.15 * a * (ss(u / 0.15) if u < 0.15 else 1 - ss((u - 0.15) / 0.85)) + 0.05 * e
            x += e * 0.03 * math.sin(w * 11 * t)
            y += e * 0.02 * math.sin(w * 9 * t + 1.1)
            r += e * 2 * math.sin(w * 7 * t + 0.5)
        elif k == "spin":
            r += 360 * a * ss(u)
            s *= 1 + 0.9 * a * math.sin(math.pi * min(1.0, max(0.0, u)))
        elif k == "kin":
            s *= 1 + 0.15 * a * ss(u)
        elif k == "kout":
            s *= 1 + 0.15 * a * (1 - ss(u))
        elif k == "pulse":
            s *= 1 + 0.06 * a * abs(math.cos(math.pi * 2 * (t - f["start"]))) ** 6
        elif k == "sway":
            e = edge(0.4) * a
            r += 2.5 * e * math.sin(w * 0.5 * (t - f["start"]))
            s *= 1 + 0.07 * e
        elif k == "vhs":
            fr, e = math.floor(t * 15), edge(0.15) * a
            x += e * (0.006 * (hs(fr) - 0.5) + (0.03 * (hs(fr + 0.3) - 0.5) if hs(fr + 0.5) > 0.93 else 0))
            s *= 1 + 0.02 * e
    return s, x, y, r


PFX = ["glow", "blur", "zblur", "trail", "rgb", "glitch", "pixel", "bw", "neg", "neon", "mirror", "tri", "fish",
       "tvoff", "mblur", "dreamy", "chroma", "wave", "splash", "hue", "duo", "poster", "halftone", "kaleido", "quad", "flash"]


def hue_matrix(th):
    """поворот оттенка в YIQ (app/js/effects.mjs hueMatrix)"""
    Y = np.array([[0.299, 0.587, 0.114], [0.596, -0.274, -0.322], [0.211, -0.523, 0.312]])
    Yi = np.array([[1, 0.956, 0.621], [1, -0.272, -0.647], [1, -1.106, 1.703]])
    c, s = math.cos(th), math.sin(th)
    return Yi @ np.array([[1, 0, 0], [0, c, -s], [0, s, c]]) @ Y


def _hs(n):
    v = math.sin(n * 127.1 + 311.7) * 43758.5453
    return v - math.floor(v)


def pfx_at(fx, t):
    """effects on the frame's own pixels at film time t (app/js/effects.mjs pfxAt — same numbers)"""
    out, t0 = [], t
    for f0 in fx or []:
        f, t = fx_time(f0, t0)
        k = "blur" if f["kind"] == "backdrop" else f["kind"]   # «Подложка» = размытие + затемнение (смешиванием у worker/subs.mjs)
        if k not in PFX or not (f["start"] <= t < f["end"]):
            continue
        d = 0.05 if k in ("glitch", "rgb") else 0.2
        if f.get("fade") is not None and f["kind"] in ("backdrop", "dim", "blur"):
            d = max(0.01, float(f["fade"]))
        elif f["kind"] == "backdrop":
            d = 0.5
        a = float(f.get("amount", 1)) * min(1.0, max(0.0, min((t - f["start"]) / d, (f["end"] - t) / d)))
        e = {"kind": k, "a": a}
        if f.get("only") in ("bg", "person"):   # «Только фон / Только человек» — по маске человека (gl.js FS_FX only)
            e["only"] = f["only"]
        if k == "glitch":
            fr = math.floor(t * 15)
            e["bands"] = []
            for i in range(6):
                b = fr * 7 + i
                e["bands"].append((_hs(b), 0.02 + 0.08 * _hs(b + 0.5), (_hs(b + 0.75) - 0.5) * 0.12 * a) if _hs(b + 0.25) > 0.5 else (0, 0, 0))
            e["d"] = 0.006 * a * (1 if _hs(fr + 0.9) > 0.5 else 0.4)
        elif k == "rgb":
            e["d"] = 0.012 * a
        elif k == "flash":   # свет к кадру (effects.mjs pfxAt): подъём 25 % длины, спад — плавно
            u = (t - f["start"]) / max(0.05, f["end"] - f["start"])
            sm = lambda v: (lambda x: x * x * (3 - 2 * x))(min(1.0, max(0.0, v)))
            e["a"] = 2.2 * float(f.get("amount", 1)) * (sm(u / 0.25) if u < 0.25 else 1 - sm((u - 0.25) / 0.75))
        elif k == "tvoff":
            pp = (lambda v: v * v * (3 - 2 * v))(min(1.0, max(0.0, (t - f["start"]) / max(0.05, f["end"] - f["start"]))))
            sm = lambda v: (lambda x: x * x * (3 - 2 * x))(min(1.0, max(0.0, v)))
            e["d"] = 1 - 0.995 * sm(pp / 0.6) if pp < 0.6 else 0.005
            e["sx"] = 1.0 if pp < 0.6 else max(1e-3, 1 - sm((pp - 0.6) / 0.4))
            e["a"] = 1.0
        elif k == "mblur":
            e["d"] = 0.03 * a
        elif k == "chroma":
            e["d"] = 0.012 * a * (0.6 + 0.4 * abs(math.sin(2 * math.pi * 2.5 * t)))
        elif k == "wave":
            e["d"], e["ph"] = 0.012 * a, 0.8 * (t - f["start"])
        elif k == "hue":
            e["m"] = hue_matrix(math.pi * (t - f["start"]))
        elif k == "kaleido":
            e["ph"] = 0.3 * (t - f["start"])
        out.append(e)
    return out


def _cols(w, shift):
    return np.clip(np.arange(w) + int(round(shift)), 0, w - 1)


def _blur4(img, h):
    hh, ww = img.shape[:2]
    small = cv2.resize(img, (max(1, ww // 4), max(1, hh // 4)), interpolation=cv2.INTER_AREA)
    small = cv2.GaussianBlur(small, (0, 0), max(0.5, 0.005 * h))
    return cv2.resize(small, (ww, hh), interpolation=cv2.INTER_LINEAR)


def _ss(e0, e1, x):
    t = np.clip((x - e0) / (e1 - e0), 0, 1)
    return t * t * (3 - 2 * t)


def _hsv(c):
    """как hsv() в шейдере FS_FX: оттенок 0…1, насыщенность, яркость"""
    r, g, b = c[..., 0], c[..., 1], c[..., 2]
    c1 = g >= b
    px, py, pz, pw = np.where(c1, g, b), np.where(c1, b, g), np.where(c1, 0.0, -1.0), np.where(c1, -1 / 3, 2 / 3)
    c2 = r >= px
    qx, qy, qz, qw = np.where(c2, r, px), py, np.where(c2, pz, pw), np.where(c2, px, r)
    d = qx - np.minimum(qw, qy)
    return np.abs(qz + (qw - qy) / (6 * d + 1e-10)), d / (qx + 1e-10), qx


def _sample(c, ux, uy):
    """точка кадра по долям (u — от левого края, y — от верха), как S() в шейдере"""
    h, w = c.shape[:2]
    return cv2.remap(c, (np.clip(ux, 0, 1) * w - 0.5).astype(np.float32), (np.clip(uy, 0, 1) * h - 0.5).astype(np.float32),
                     cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)


def apply_pfx(img, effects, pmask=None):
    """the preview's FS_FX shader (app/js/gl.js) in numpy, on the graded RGB float frame; trail is done in order in render()"""
    h, w = img.shape[:2]
    lum = lambda x: x[..., 0] * 0.2126 + x[..., 1] * 0.7152 + x[..., 2] * 0.0722
    for e in effects:
        k, a = e["kind"], e["a"]
        c = img
        prev = img
        if k == "glow":
            b = _blur4(c, h) * (0.6 * a)
            img = 1 - (1 - c) * (1 - b)
        elif k == "blur":
            img = c + (_blur4(c, h) - c) * min(1.0, max(0.0, a))
        elif k == "zblur":
            acc = np.zeros_like(c)
            for i in range(10):
                s = 1 + 0.12 * a * i / 9
                m = np.float32([[1 / s, 0, (w / 2) * (1 - 1 / s)], [0, 1 / s, (h / 2) * (1 - 1 / s)]])
                acc += cv2.warpAffine(c, m, (w, h), flags=cv2.INTER_LINEAR | cv2.WARP_INVERSE_MAP, borderMode=cv2.BORDER_REPLICATE)
            img = acc / 10
        elif k in ("rgb", "glitch"):
            src = c
            if k == "glitch":
                src = c.copy()
                for y0, bh, dx in e["bands"]:
                    if bh <= 0:
                        continue
                    r0, r1 = int(math.ceil(y0 * h - 0.5)), int(math.ceil((y0 + bh) * h - 0.5))
                    r0, r1 = max(0, r0), min(h, r1)
                    if r1 > r0:
                        src[r0:r1] = c[r0:r1][:, _cols(w, dx * w)]
            d = e["d"] * w
            img = np.stack([src[:, _cols(w, d), 0], src[..., 1], src[:, _cols(w, -d), 2]], axis=-1)
        elif k == "pixel":
            bw = 0.004 + 0.05 * a
            nx, ny = 1 / bw, (h / w) / bw
            xs = np.clip((((np.floor((np.arange(w) + 0.5) / w * nx) + 0.5) / nx) * w - 0.5).round().astype(int), 0, w - 1)
            ys = np.clip((((np.floor((np.arange(h) + 0.5) / h * ny) + 0.5) / ny) * h - 0.5).round().astype(int), 0, h - 1)
            img = c[ys][:, xs]
        elif k == "flash":   # gl.js k 25: свет к кадру — 1 − (1 − c)^(1 + a), мягкое плечо, детали остаются
            img = 1 - np.power(1 - np.clip(c, 0, 1), 1 + a)
        elif k == "bw":
            img = c + (lum(c)[..., None] - c) * min(1.0, a)
        elif k == "neg":
            img = c + ((1 - c) - c) * min(1.0, a)
        elif k == "neon":
            L = lum(c)
            gx = L[:, _cols(w, 2)] - L[:, _cols(w, -2)]
            gy = L[np.clip(np.arange(h) + 2, 0, h - 1)] - L[np.clip(np.arange(h) - 2, 0, h - 1)]
            e2 = np.clip(np.sqrt(gx * gx + gy * gy) * 4, 0, 1)[..., None]
            tint = c / np.maximum(c.max(axis=-1, keepdims=True), 0.05)
            img = c + ((0.12 * c + tint * e2 * 1.2) - c) * min(1.0, a)
        elif k == "mirror":
            m = c.copy()
            m[:, w - w // 2:] = c[:, :w // 2][:, ::-1]
            img = c + (m - c) * min(1.0, a)
        elif k == "tri":
            yy = (np.arange(h) + 0.5) / h
            ys = np.clip(((0.5 + ((yy * 3) % 1 - 0.5) / 3) * h - 0.5).round().astype(int), 0, h - 1)
            img = c + (c[ys] - c) * min(1.0, a)
        elif k == "fish":
            asp = w / h
            X, Y = np.meshgrid((np.arange(w, dtype=np.float32) + 0.5) / w, (np.arange(h, dtype=np.float32) + 0.5) / h)
            px, py = (X - 0.5) * asp, (Y - 0.5)
            r = np.sqrt(px * px + py * py) / math.hypot(0.5 * asp, 0.5)
            f = 1 - 0.45 * a + 0.45 * a * r * r
            mx, my = ((0.5 + px * f / asp) * w - 0.5).astype(np.float32), ((0.5 + py * f) * h - 0.5).astype(np.float32)
            img = cv2.remap(c, mx, my, cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)
        else:
            X, Y = np.meshgrid((np.arange(w, dtype=np.float32) + 0.5) / w, (np.arange(h, dtype=np.float32) + 0.5) / h)
            am = min(1.0, max(0.0, a))
            mixa = lambda x: c + (x - c) * am
            if k == "tvoff":
                sx, sy = e["sx"], e["d"]
                qx, qy = 0.5 + (X - 0.5) / sx, 0.5 + (Y - 0.5) / sy
                inside = ((qx >= 0) & (qx <= 1) & (qy >= 0) & (qy <= 1))[..., None]
                img = np.where(inside, _sample(c, qx, qy) * (1 + 2 * (1 - sy)), 0)
            elif k == "mblur":
                img = sum(_sample(c, X + (i - 4) * e["d"] / 8, Y) for i in range(9)) / 9
            elif k == "dreamy":
                b = _blur4(c, h)
                x = c + (b - c) * (0.45 * a)
                x = 1 - (1 - x) * (1 - 0.35 * a * b)
                x = x * (1 - 0.08 * a) + 0.08 * a
                x = x + (lum(x)[..., None] - x) * (0.15 * a)
                img = x * (np.array([1, 1, 1]) + (np.array([1.0, 0.96, 1.03]) - 1) * a)
            elif k == "chroma":
                dd = e["d"]
                rch = _sample(c, 0.5 + (X - 0.5) * (1 - dd), 0.5 + (Y - 0.5) * (1 - dd))[..., 0]
                bch = _sample(c, 0.5 + (X - 0.5) * (1 + dd), 0.5 + (Y - 0.5) * (1 + dd))[..., 2]
                img = np.stack([rch, c[..., 1], bch], axis=-1)
            elif k == "wave":
                img = _sample(c, X + e["d"] * np.sin(2 * np.pi * (3 * Y + e["ph"])), Y)
            elif k == "splash":
                hh, ss_, vv = _hsv(c)
                dh = np.abs(np.mod(hh * 360 + 180, 360) - 180)
                keep = ((1 - _ss(18, 32, dh)) * _ss(0.35, 0.5, ss_) * _ss(0.1, 0.2, vv))[..., None]
                L = lum(c)[..., None]
                img = mixa(L + (c - L) * keep)
            elif k == "hue":
                img = mixa(np.clip(c @ np.asarray(e["m"], np.float32).T, 0, 1))
            elif k == "duo":
                t2 = _ss(0.05, 0.95, lum(c))[..., None]
                A, B = np.array([0.106, 0.078, 0.392], np.float32), np.array([1.0, 0.494, 0.714], np.float32)
                img = mixa(A + (B - A) * t2)
            elif k == "poster":
                img = mixa(np.floor(c * 4 + 0.5) / 4)
            elif k == "halftone":
                sc = max(6.0, h / 110.0)
                P = np.stack([X * w, Y * h], axis=-1)
                cs = 0.70710678
                R = np.array([[cs, -cs], [cs, cs]], np.float32)
                Q = (P @ R.T) / sc
                ci = np.floor(Q) + 0.5
                f2 = Q - np.floor(Q) - 0.5
                cp = (ci @ R) * sc
                c0 = _sample(c, cp[..., 0] / w, cp[..., 1] / h)
                rr = 0.5 * np.sqrt(np.clip(1 - lum(c0), 0, 1)) * 1.1
                dt = (1 - _ss(rr - 1 / sc, rr + 1 / sc, np.linalg.norm(f2, axis=-1)))[..., None]
                img = mixa(np.array([1.0, 0.98, 0.92], np.float32) + (c0 * 0.6 - np.array([1.0, 0.98, 0.92], np.float32)) * dt)
            elif k == "kaleido":
                asp = h / w
                px_, py_ = X - 0.5, (Y - 0.5) * asp
                r = np.sqrt(px_ * px_ + py_ * py_)
                sg = 2 * np.pi / 6
                an = np.abs(np.mod(np.arctan2(py_, px_) + e["ph"], sg) - sg / 2)
                qx, qy = 0.5 + r * np.cos(an), 0.4 + r * np.sin(an) / asp
                qx, qy = 1 - np.abs(1 - np.mod(qx, 2)), 1 - np.abs(1 - np.mod(qy, 2))
                img = mixa(_sample(c, qx, qy))
            elif k == "quad":
                img = mixa(_sample(c, np.mod(X * 2, 1), np.mod(Y * 2, 1)))
        img = np.clip(img, 0, 1).astype(np.float32)
        if e.get("only"):   # эффект только на фоне или только на человеке; маски нет — человека нет
            wm = np.zeros(img.shape[:2], np.float32) if pmask is None else pmask.astype(np.float32)
            wm = wm if e["only"] == "person" else 1 - wm
            img = (prev + (img - prev) * wm[..., None]).astype(np.float32)
    return img


class PersonMatte:
    """маска человека (worker/person.py, формат .pm): кадр по номеру — uint8 h×w или None (там человека нет / не считали)"""
    def __init__(self, path, off=0.0):
        import struct
        b = Path(path).read_bytes()
        e = b.index(b"\n", 4)
        h = json.loads(b[4:e])
        n = struct.unpack("<I", b[e + 1:e + 5])[0]
        self.tab = struct.unpack(f"<{2 * n}I", b[e + 5:e + 5 + 8 * n])
        self.base, self.b, self.n = e + 5 + 8 * n, b, n
        self.fps, self.w, self.h, self.off = float(h["fps"]), int(h["w"]), int(h["h"]), float(off)

    def at(self, ts):
        """маска в секунду исходника ts (время части + сдвиг куска)"""
        import zlib
        i = int(round((ts + self.off) * self.fps))
        if not 0 <= i < self.n or not self.tab[2 * i + 1]:
            return None
        o, ln = self.tab[2 * i], self.tab[2 * i + 1]
        return np.frombuffer(zlib.decompress(self.b[self.base + o:self.base + o + ln]), np.uint8).reshape(self.h, self.w)


PERSON = {"mattes": {}, "spans": [], "out": {}, "fps": 30.0}   # «за человеком»: маски клипов, время наложений, маски кадров ролика


def person_out(frame, seg, M, ts, tg, out_w, out_h):
    """маска человека этого кадра ролика — в точках готового кадра (тем же преобразованием, что и само видео)"""
    pm = PERSON["mattes"].get(seg.get("clip"))
    if pm is None or not any(a - 0.05 <= tg < b + 0.05 for a, b in PERSON["spans"]):
        return
    m = pm.at(ts)
    n = int(round(tg * PERSON["fps"]))
    if m is None:
        PERSON["out"][n] = None
        return
    sh, sw = frame.shape[:2]
    Mm = np.array(M, np.float64).copy()
    Mm[0] *= pm.w / sw
    Mm[1] *= pm.h / sh
    PERSON["out"][n] = cv2.warpAffine(m.astype(np.float32) / 255.0, Mm, (out_w, out_h), flags=cv2.INTER_LINEAR | cv2.WARP_INVERSE_MAP,
                                      borderMode=cv2.BORDER_CONSTANT, borderValue=0)


def person_view(pm, M, ts, sw, sh, out_w, out_h):
    """маска человека клипа в точках готового кадра (M — кадр → исходник, как у самого видео), float32 0…1, или None"""
    m = pm.at(ts) if pm is not None else None
    if m is None:
        return None
    Mm = np.array(M, np.float64).copy()
    Mm[0] *= pm.w / sw
    Mm[1] *= pm.h / sh
    return cv2.warpAffine(m.astype(np.float32) / 255.0, Mm, (out_w, out_h), flags=cv2.INTER_LINEAR | cv2.WARP_INVERSE_MAP,
                          borderMode=cv2.BORDER_CONSTANT, borderValue=0)


PBG_H, PBG_R = 192, 18   # «Размыть фон»: высота уменьшенной копии и радиус гаусса (app/js/gl.js FS_PDOWN/FS_BLUR4 — те же)


def person_bg(img, mv, pbg):
    """«Размыть фон» за человеком (gl.js FS_PBG): размытие без ореола — точки фона с весом (1 − маска), σ = 6·blur в копии
    высотой 192; фон темнее (×(1 − 0,7·dim)) и бледнее (к яркости Rec.709 на desat); человек — как был"""
    H, W = img.shape[:2]
    blur, dim, desat = (max(0.0, min(1.0, float(pbg.get(k) or 0))) for k in ("blur", "dim", "desat"))
    img = img.astype(np.float32)
    g = img
    if blur > 0:
        wq = max(2, int(round(PBG_H * W / H)))
        w = (1 - mv)[..., None]
        acc = cv2.resize(np.concatenate([img * w, w], 2), (wq, PBG_H), interpolation=cv2.INTER_AREA)
        sg = max(0.3, 6 * blur)
        k = np.exp(-np.arange(-PBG_R, PBG_R + 1) ** 2 / (2 * sg * sg)).astype(np.float32)
        k /= k.sum()
        acc = cv2.sepFilter2D(acc, -1, k, k, borderType=cv2.BORDER_REPLICATE)
        acc = cv2.resize(acc, (W, H), interpolation=cv2.INTER_LINEAR)
        a = acc[..., 3:4]
        g = np.where(a > 0.002, acc[..., :3] / np.maximum(a, 1e-6), img)
    g = g * (1 - 0.7 * dim)
    if desat:
        y = (g @ np.array([0.2126, 0.7152, 0.0722], np.float32))[..., None]
        g = g + (y - g) * desat
    return (g + (img - g) * mv[..., None]).astype(np.float32)


CUT = {"frames": {}, "src": {}, "rd": {}, "fps": 30.0}   # «Вырезать человека»: место по кадрам (worker/subs.mjs), исходники, чтение


def cut_fetch(n):
    """кадры исходников вырезанных людей для кадра ролика n — по порядку (чтение последовательное, до пула потоков)"""
    out = []
    for cid, media, ts, a, *A in CUT["frames"].get(n, []):
        src = CUT["src"].get(media)
        if not src:
            continue
        path, info, pm = src
        r = CUT["rd"].get(cid)
        if r is None or abs(ts - r["next"]) > 0.5 / CUT["fps"]:
            r = CUT["rd"][cid] = {"gen": decode(path, max(0.0, ts - 1e-5), 3600, info["w"], info["h"], CUT["fps"]), "next": ts}
        fr = next(r["gen"], None)
        r["next"] = ts + 1 / CUT["fps"]
        if fr is not None:
            out.append((fr, pm.at(ts) if pm is not None else None, A, float(a)))
    return out


def cut_layers(img, cuts, pmask=None):
    """вырезанные люди поверх кадра (gl.js FS_CUT): s = A⁻¹·o, кадр = mix(кадр, исходник(s), маска(s)·a), билинейно, до цвета"""
    H, W = img.shape[:2]
    img = img.astype(np.float32)
    for fr, m, A, a in cuts:
        a0, b0, c0, d0, e0, f0 = A
        det = a0 * d0 - b0 * c0
        if abs(det) < 1e-12 or a <= 0.001:
            continue
        Ai = np.array([[d0, -c0], [-b0, a0]]) / det
        ti = -Ai @ np.array([e0, f0])

        def mat(sw, sh):   # точка кадра (номер точки) → точка исходника (номер точки): (i+½)/W → A⁻¹ → u·sw − ½
            Sx = np.diag([sw, sh]) @ Ai @ np.diag([1 / W, 1 / H])
            return np.hstack([Sx, (Sx @ np.array([0.5, 0.5]) + np.diag([sw, sh]) @ ti - 0.5)[:, None]])
        sh, sw = fr.shape[:2]
        src = cv2.warpAffine(fr, mat(sw, sh), (W, H), flags=cv2.INTER_LINEAR | cv2.WARP_INVERSE_MAP, borderMode=cv2.BORDER_REPLICATE)
        inside = cv2.warpAffine(np.ones((sh, sw), np.float32), mat(sw, sh), (W, H), flags=cv2.INTER_NEAREST | cv2.WARP_INVERSE_MAP,
                                borderMode=cv2.BORDER_CONSTANT, borderValue=0)
        if m is not None:
            mh, mw = m.shape
            inside = inside * cv2.warpAffine(m.astype(np.float32) / 255.0, mat(mw, mh), (W, H), flags=cv2.INTER_LINEAR | cv2.WARP_INVERSE_MAP,
                                             borderMode=cv2.BORDER_REPLICATE)
        k = (inside * a)[..., None]
        img = img + (src - img) * k
        if pmask is not None and m is not None:   # маска «человек в кадре» для эффектов «только фон / только человек»
            np.maximum(pmask, inside * a, out=pmask)
    return img


def erase_layers(img, Mv, sw, sh, patches, mv):
    """заплатки «Убрать предмет» (gl.js FS_CUT с useSa/usePm): картинка RGBA на месте [x, y, w, h] (доли исходника) в кадре клипа
    (Mv — кадр → исходник, тем же преобразованием, что видео); под человеком: α × (1 − маска человека)"""
    H, W = img.shape[:2]
    img = img.astype(np.float32)
    for pt, (x, y, w, h) in patches:
        ph, pw = pt.shape[:2]
        # точка исходника (номер) → точка заплатки (номер): u = (xs + ½)/sw; s = (u − x)/w; номер = s·pw − ½
        S = np.array([[pw / (w * sw), 0, (0.5 / sw - x) * pw / w - 0.5], [0, ph / (h * sh), (0.5 / sh - y) * ph / h - 0.5], [0, 0, 1]])
        M = (S @ np.vstack([np.asarray(Mv, np.float64), [0, 0, 1]]))[:2]
        rgba = cv2.warpAffine(pt, M, (W, H), flags=cv2.INTER_LINEAR | cv2.WARP_INVERSE_MAP, borderMode=cv2.BORDER_CONSTANT, borderValue=0)
        k = rgba[..., 3:4] if mv is None else rgba[..., 3:4] * (1 - mv[..., None])
        img = img + (rgba[..., :3] - img) * k
    return img


def light_gain(L, ts):
    """«Выровнять свет» (worker/light.py, app/js/person.mjs lightAt): множители R, G, B в секунду исходника ts"""
    g = L.get("g") or []
    if not g:
        return None
    q = min(len(g) - 1, max(0.0, (ts - float(L.get("t0", 0))) * float(L["fps"])))
    i = int(q)
    j, f = min(len(g) - 1, i + 1), q - int(q)
    k = float(L.get("k", 1))
    return np.array([1 + ((g[i][c] * (1 - f) + g[j][c] * f) - 1) * k for c in range(3)], np.float32)


ERASE = {}   # файл заплатки → RGBA float32 (читается один раз)


def erase_patch(path):
    if path not in ERASE:
        b = cv2.imread(str(path), cv2.IMREAD_UNCHANGED)
        ERASE[path] = None if b is None or b.ndim != 3 or b.shape[2] != 4 else cv2.cvtColor(b, cv2.COLOR_BGRA2RGBA).astype(np.float32) / 255
    return ERASE[path]


def stab_matrix(m, st, ts, w, h):
    """frame matrix (output px → source px) followed by the stabilization correction at source time ts:
    s = c + R(−a)·(p − c − (dx·w, dy·h)) / k   (same as gl.js FS_FRAME uStab)"""
    c = st["c"]
    q = min(len(c) - 1, max(0.0, (ts - st["t0"]) * st["fps"]))
    i = int(q)
    j, f = min(len(c) - 1, i + 1), q - int(q)
    dx, dy, a, ls = (c[i][o] * (1 - f) + c[j][o] * f for o in range(4))
    k = math.exp(ls) * st["z"]
    R = np.array([[math.cos(a), math.sin(a)], [-math.sin(a), math.cos(a)]]) / k
    cc = np.array([w / 2 - 0.5, h / 2 - 0.5])
    A, b = m[:, :2], m[:, 2]
    return np.hstack([R @ A, (R @ (b - cc - np.array([dx * w, dy * h])) + cc)[:, None]]).astype(np.float64)


def stab_fill(frame, M, framed, out_w, out_h):
    """«Дорисовать края» (как gl.js fillAt): за краем исходника — отражение, размытое 5×5 точками с шагом 1,25 % ширины"""
    h, w = frame.shape[:2]
    inside = cv2.warpAffine(np.ones((h, w), np.float32), M, (out_w, out_h), flags=cv2.INTER_NEAREST | cv2.WARP_INVERSE_MAP,
                            borderMode=cv2.BORDER_CONSTANT, borderValue=0)
    if inside.min() > 0.5:
        return framed
    rx, ry = 0.0125 * w, 0.0125 * w
    k = np.zeros((int(round(4 * ry)) + 1, int(round(4 * rx)) + 1), np.float32)
    for i in range(-2, 3):
        for j in range(-2, 3):
            k[int(round(2 * ry + j * ry)), int(round(2 * rx + i * rx))] += 1 / 25
    blur = cv2.filter2D(frame, -1, k, borderType=cv2.BORDER_REFLECT)
    fill = cv2.warpAffine(blur, M, (out_w, out_h), flags=cv2.INTER_LINEAR | cv2.WARP_INVERSE_MAP, borderMode=cv2.BORDER_REFLECT)
    m = (inside < 0.5)[..., None]
    return np.where(m, fill, framed)


BG_SIGMA = (0.015, 0.045)   # «Фон» размытием: σ = 1,5…6 % высоты кадра (app/js/gl.js bgPass — те же числа)


def bg_sigma(a):
    return BG_SIGMA[0] + BG_SIGMA[1] * max(0.0, min(1.0, float(a)))


def canvas_bg(frame, M, framed, out_w, out_h, bg):
    """«Фон» клипа (как «Холст» в CapCut Pro): где исходника нет — размытая копия на весь кадр или цвет.
    Копия: исходник «заполнить кадр» в ⅛ размера, размытие по Гауссу, растянуть (gl.js: то же в ⅛, FS_BLUR)."""
    h, w = frame.shape[:2]
    # доля исходника в точке (край — сглаженный): кадр уже смешан на краю с чёрным, фон досыпаем той же долей
    inside = cv2.warpAffine(np.ones((h, w), np.float32), M, (out_w, out_h), flags=cv2.INTER_LINEAR | cv2.WARP_INVERSE_MAP,
                            borderMode=cv2.BORDER_CONSTANT, borderValue=0)
    if inside.min() > 0.999:
        return framed
    if bg.get("kind") == "color":
        c = str(bg.get("color") or "#000000").lstrip("#")
        fill = np.empty((out_h, out_w, 3), np.float32); fill[:] = [int(c[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    else:
        sw, sh = max(2, out_w // 8), max(2, out_h // 8)
        k = max(sw / w, sh / h)
        cw, ch = max(sw, round(w * k)), max(sh, round(h * k))
        small = cv2.resize(frame, (cw, ch), interpolation=cv2.INTER_AREA)
        x0, y0 = (cw - sw) // 2, (ch - sh) // 2
        small = np.ascontiguousarray(small[y0:y0 + sh, x0:x0 + sw])
        small = cv2.GaussianBlur(small, (0, 0), bg_sigma(bg.get("a", 0.5)) * sh, borderType=cv2.BORDER_REFLECT)
        fill = cv2.resize(small, (out_w, out_h), interpolation=cv2.INTER_LINEAR).astype(framed.dtype)
    return (framed + (1 - inside)[..., None] * fill).astype(framed.dtype)


def process(frame, project, seg, out_w, out_h, uv, own=False, t=0.0, tg=0.0, cuts=None):
    """Frame → detail → vignette (here); the colour steps run in the encoder as the baked LUT.
    own: some take has its own colour (seg["grade"]) — then the colour steps run here too, per take, and the encoder has no LUT."""
    g = G.settings(seg.get("grade") or project.get("grade"))
    fr = {**(project.get("frame") or {}), **(seg.get("frame") or {})}
    if seg.get("keys"):   # keyframes: the frame moves (zoom, pan, turn) along the take
        fr.update(key_frame(seg["keys"], t))
    if project.get("effects"):   # shake / zoom effects on the film's timeline (tg — seconds from the film's start)
        fs, fx, fy, frr = fx_frame(project["effects"], tg)
        if fs != 1 or fx or fy or frr:
            fr = {**fr, "scale": float(fr.get("scale", 1) or 1) * fs, "x": float(fr.get("x", 0) or 0) + fx,
                  "y": float(fr.get("y", 0) or 0) + fy, "rot": float(fr.get("rot", 0) or 0) + frr}
    if project.get("cam"):   # движение всего ролика (app/js/keys.mjs withCam): ключи по времени ролика, через склейки
        cm = key_frame(project["cam"], tg)
        fr = {**fr, "scale": float(fr.get("scale", 1) or 1) * cm["scale"], "x": float(fr.get("x", 0) or 0) + cm["x"],
              "y": float(fr.get("y", 0) or 0) + cm["y"], "rot": float(fr.get("rot", 0) or 0) + cm["rot"]}
    ts = (map_src(seg["map"], t) if seg.get("map") else t * spd(seg))   # секунда исходника этого кадра
    ts = float(seg["freeze"]) if seg.get("freeze") is not None else (seg["out"] - ts if seg.get("reverse") else seg["in"] + ts)
    if seg.get("flipH") or seg.get("flipV"):   # «Отразить» клип (app/js/gl.js uFlip): зеркалим сам исходник
        frame = cv2.flip(frame, -1 if seg.get("flipH") and seg.get("flipV") else 1 if seg.get("flipH") else 0)
    if seg.get("stab"):   # стабилизация: поправка из приложения (app/js/stab.mjs), после кадра — в точках исходника
        Ms = stab_matrix(G.frame_matrix(fr, frame.shape[1], frame.shape[0], out_w, out_h), seg["stab"], ts, frame.shape[1], frame.shape[0])
        Mv = Ms
        if PERSON["mattes"]:
            person_out(frame, seg, Ms, ts, tg, out_w, out_h)
        framed = cv2.warpAffine(frame, Ms, (out_w, out_h), flags=cv2.INTER_CUBIC | cv2.WARP_INVERSE_MAP, borderMode=cv2.BORDER_CONSTANT, borderValue=(0, 0, 0))
        if seg["stab"].get("fill"):
            framed = stab_fill(frame, Ms, framed, out_w, out_h)
        elif seg.get("bg"):
            framed = canvas_bg(frame, Ms, framed, out_w, out_h, seg["bg"])
    else:
        m = G.frame_matrix(fr, frame.shape[1], frame.shape[0], out_w, out_h)
        Mv = m
        if PERSON["mattes"]:
            person_out(frame, seg, m, ts, tg, out_w, out_h)
        if frame.shape[:2] == (out_h, out_w) and np.allclose(m, [[1, 0, 0], [0, 1, 0]], atol=1e-9):
            framed = frame   # кадр как есть (тот же размер, без сдвига): перенос без изменений — не тратим 35 мс на кадр
        else:
            framed = G.apply_frame(frame, fr, out_w, out_h)
            if seg.get("bg"):
                framed = canvas_bg(frame, m, framed, out_w, out_h, seg["bg"])
    if seg.get("light"):   # «Выровнять свет»: множители кадра по времени (тот же кадр копии мерил сборщик)
        gn = light_gain(seg["light"], ts)
        if gn is not None:
            framed = framed.astype(np.float32) * gn
    if seg.get("erase"):   # «Убрать предмет»: заплатки на весь клип (камера неподвижна), под человеком
        ps = [(erase_patch(ORIG / e["file"]), (e["x"], e["y"], e["w"], e["h"])) for e in seg["erase"] if e.get("file")]
        ps = [p for p in ps if p[0] is not None]
        if seg.get("flipH"):   # исходник уже отражён — заплатка тоже
            ps = [(p[:, ::-1].copy(), (1 - x - w, y, w, h)) for p, (x, y, w, h) in ps]
        if seg.get("flipV"):
            ps = [(p[::-1].copy(), (x, 1 - y - h, w, h)) for p, (x, y, w, h) in ps]
        if ps:
            pm = PERSON["mattes"].get(seg.get("clip"))
            framed = erase_layers(framed, Mv, frame.shape[1], frame.shape[0], ps, person_view(pm, Mv, ts, frame.shape[1], frame.shape[0], out_w, out_h) if pm else None)
    if seg.get("pbg"):   # «Размыть фон» за человеком этого клипа — по его маске, до цвета
        mv = person_view(PERSON["mattes"].get(seg.get("clip")), Mv, ts, frame.shape[1], frame.shape[0], out_w, out_h)
        if mv is not None:
            framed = person_bg(framed, mv, seg["pbg"])
    pmask = None
    if own and any(f.get("only") for f in project.get("effects") or []):   # маска человека в кадре: свой человек клипа + вырезанные
        pmask = person_view(PERSON["mattes"].get(seg.get("clip")), Mv, ts, frame.shape[1], frame.shape[0], out_w, out_h)
        pmask = np.zeros((out_h, out_w), np.float32) if pmask is None else pmask.astype(np.float32)
    if cuts:   # вырезанные люди (графика style.cut) — часть видео: до цвета, в 10 битах
        framed = cut_layers(framed, cuts, pmask)
    img = G.detail(framed, g)
    if img is not framed or own or g.get("vignette"):
        img = np.clip(img, 0, 1, out=img if img is not framed and img.dtype == np.float32 else None)
    img = G.vignette(img, g, uv)   # иначе обрезка в 0…1 — при записи (LUT.f2u)
    img = LUT.color(img, g) if own else img   # свой цвет клипа — таблицей 65³ (как цвет ролика в ffmpeg), в десятки раз быстрее
    if own and project.get("effects"):   # effects on the frame's pixels — after the colour, as in the preview
        pf = [e for e in pfx_at(project["effects"], tg) if e["kind"] != "trail"]
        if pf:
            img = apply_pfx(img.astype(np.float32), pf, pmask)
    return img


def plan(project):
    """кадров в ролике и частота (для деления на части)"""
    use_probes(project)
    clips, segs = project["clips"], project["timeline"]
    infos = {k: probe(clip_path(clips[k])) for k in dict.fromkeys(s["clip"] for s in segs)}
    fps = infos[segs[0]["clip"]]["fps"]
    if project.get("fps"):
        fps = Fraction(str(project["fps"])).limit_denominator(1001)
    xk = [round(float(s.get("xfade") or 0) * fps) if i < len(segs) - 1 else 0 for i, s in enumerate(segs)]
    return sum(seg_n(s, fps) for s in segs) - sum(xk), fps


def render(project, out, draft=False, part=None, preset="ultrafast", crf=8):
    """part = (a, b): только кадры ролика a…b−1 и без звука — часть для параллельной сборки (склеивает concat).
    Перед a — «разгон»: кадры считаются (шлейф, наплывы, плавные кадры), но не пишутся — шва на стыке нет."""
    use_probes(project)
    clips = project["clips"]
    segs = project["timeline"]
    # only the takes the timeline uses: a take added and cut out again may have no original in MEGA any more
    infos = {k: probe(clip_path(clips[k])) for k in dict.fromkeys(s["clip"] for s in segs)}
    first = infos[segs[0]["clip"]]
    fps = first["fps"]
    if project.get("fps"):   # частота ролика задана в приложении (24/25/30/50/60) — иначе как у первого клипа
        fps = Fraction(str(project["fps"])).limit_denominator(1001)
    out_w, out_h = output_size(project, first)
    if draft:
        out_w, out_h = out_w // 2 // 2 * 2, out_h // 2 // 2 * 2
    uv = G.uv_grid(out_w, out_h)
    work = ROOT / "work" / project.get("id", "project")
    work.mkdir(parents=True, exist_ok=True)
    wav, cube = work / "audio.wav", work / "grade.cube"
    if not part:   # части — без звука: звук собирается один раз (склейка)
        build_audio(project, wav)
    G.write_cube(G.settings(project.get("grade")), cube)
    # dissolve: the last k frames of a take are blended with the first k of the next — the film is k frames shorter
    xk = [round(float(s.get("xfade") or 0) * fps) if i < len(segs) - 1 else 0 for i, s in enumerate(segs)]
    total = sum(seg_n(s, fps) for s in segs) - sum(xk)
    own = any(s.get("grade") for s in segs)   # a take with its own colour: colour per frame in process(), no LUT in the encoder
    fxp = [f for f in project.get("effects") or [] if f.get("kind") in PFX or f.get("kind") == "backdrop"]
    own = own or bool(fxp)   # pixel effects come after the colour: colour per frame here too
    # «за человеком»: наложение под человеком — смешивается здесь же (поверх цвета), поэтому цвет тоже считается здесь
    PERSON["mattes"].clear(); PERSON["out"].clear(); PERSON["fps"] = float(fps)
    PERSON["spans"] = [(float(o["start"]), float(o["end"])) for o in project.get("overlays") or [] if o.get("behind")] + scene_behind_spans(project)
    cut_els = {e["id"] for e in (project.get("scene") or {}).get("elements") or [] if e.get("kind") == "video" and (e.get("style") or {}).get("cut")}
    CUT["frames"].clear(); CUT["src"].clear(); CUT["rd"].clear(); CUT["fps"] = float(fps)
    if PERSON["spans"] or cut_els or any(f.get("only") for f in fxp) or any(s.get("pbg") or s.get("erase") or s.get("light") for s in segs):
        own = True
        for k, c in clips.items():
            if c.get("person") and (ORIG / c["person"]).exists():
                PERSON["mattes"][k] = PersonMatte(ORIG / c["person"], c.get("off", 0.0))
    BEH = {"r": None, "size": 0}
    trail = {"n": 0, "acc": None}   # «Шлейф»: memory of the previous frames, in film order
    A, Bend = (part if part else (0, total))
    has_trail = any(f.get("kind") == "trail" for f in fxp)
    PRE = 0 if not part or A == 0 else (150 if has_trail else 12)   # разгон: у «Шлейфа» память длинная (0,95^150 ≈ 0)
    trail["n"] = max(0, A - PRE)
    nout = Bend - A

    def wr(img):
        if fxp:
            tg = trail["n"] / float(fps)
            tr = [e for e in pfx_at(fxp, tg) if e["kind"] == "trail"]
            if tr:
                k = min(0.95, max(0.0, 0.8 * tr[0]["a"]))
                img = img.astype(np.float32)
                trail["acc"] = img if trail["acc"] is None else img * (1 - k) + trail["acc"] * k
                img = trail["acc"]
            else:
                trail["acc"] = img.astype(np.float32)
        trail["n"] += 1
        nf = trail["n"] - 1
        pm = PERSON["out"].pop(nf, None) if PERSON["out"] else None
        if nf < A or nf >= Bend:   # разгон или после части — не пишем
            return 1 if nf >= Bend else 0
        if BEH["r"] is not None:   # «за человеком»: слой наложений под человеком, поверх — человек из кадра по маске
            buf = BEH["r"].stdout.read(BEH["size"])
            if len(buf) == BEH["size"]:
                lay = np.frombuffer(buf, np.uint8).reshape(out_h, out_w, 4)
                if lay[..., 3].any():
                    a = lay[..., 3:4].astype(np.float32) / 255.0
                    base = img.astype(np.float32)
                    comp = base * (1 - a) + (lay[..., :3].astype(np.float32) / 255.0) * a
                    if pm is not None:
                        q = pm[..., None]
                        comp = comp * (1 - q) + base * q
                    img = comp
        return write(p, img)
    vf = ("" if own else f"lut3d=file='{cube}':interp=tetrahedral,") + "scale=in_range=pc:out_color_matrix=bt709:out_range=tv:flags=accurate_rnd+full_chroma_int,format=yuv422p10le"
    sub_in, vmap = [], ["-map", "0:v", "-vf", vf]
    layer = dict(project.get("subs") or {})
    ovs = []
    for o in project.get("overlays") or []:   # overlays: photos, stickers, videos on top — drawn by the app's own code too
        o = dict(o)
        if o.get("kind") == "video":
            path = clip_path(clips[o["clip"]])
            info = probe(path)
            o.update(src=str(path), w=info["w"], h=info["h"])
        if o.get("kind") == "image" and not o.get("file"):
            continue
        ovs.append(o)
    if ovs:
        layer["overlays"] = ovs
    if project.get("effects"):
        layer["effects"] = project["effects"]
    if project.get("scene"):   # графика сцены (app/js/scene.mjs) — тот же рисовальщик, что в превью
        sc = dict(project["scene"])
        vfiles = {}
        for v in sc.get("videos") or []:   # видео в графике: исходник и размер кадра — кадры берёт worker/subs.mjs (как у видео-наложений)
            if v.get("media") in clips and v["media"] not in vfiles:
                path = clip_path(clips[v["media"]])
                if path.exists():
                    info = probe(path)
                    vfiles[v["media"]] = {"src": str(path), "w": info["w"], "h": info["h"]}
        if vfiles:
            sc["vfiles"] = vfiles
        layer["scene"] = sc
    if layer.get("scene") or layer.get("lines") or layer.get("clouds") or layer.get("masks") or layer.get("overlays") or layer.get("transitions") or layer.get("effects"):
        # subtitles: the app's own drawing code renders a transparent strip (worker/subs.mjs); it is laid over the graded
        # picture already in 10-bit 4:2:2, so the grade never touches the text and the video stays 10-bit
        sub = work / "subs.mov"
        pj = work / "subs.json"
        pj.write_text(json.dumps({"subs": {"style": {}, **layer}}, ensure_ascii=False))
        r = subprocess.run(["node", str(ROOT / "worker" / "subs.mjs"), str(pj), str(sub), f"{fps.numerator}/{fps.denominator}",
                            str(out_w), str(out_h), str(nout), str(A)], capture_output=True, text=True, check=True)
        band = json.loads(r.stdout.strip().splitlines()[-1])
        if band.get("cuts") and Path(band["cuts"]).exists():   # вырезанные люди: место по кадрам от рисовальщика сцены
            for k, v in json.loads(Path(band["cuts"]).read_text()).items():
                CUT["frames"][int(k)] = v
            for media in {c[1] for v in CUT["frames"].values() for c in v}:
                if media in clips and clip_path(clips[media]).exists():
                    pm = PERSON["mattes"].get(media)
                    CUT["src"][media] = (clip_path(clips[media]), probe(clip_path(clips[media])), pm)
        if band.get("behind"):
            BEH["size"] = out_w * out_h * 4
            BEH["r"] = subprocess.Popen(["ffmpeg", "-v", "error", "-i", band["behind"], "-f", "rawvideo", "-pix_fmt", "rgba", "-"], stdout=subprocess.PIPE)
        sub_in = ["-i", str(sub)]
        # blend modes (app/js/effects.mjs): one opaque layer per mode, filled with the mode's neutral colour; mixed with the
        # graded picture in RGB before it becomes 10-bit YUV (same formulas as the preview's CSS mix-blend-mode), under the text layer
        lut = vf.split("scale=")[0]
        chain, cur = [f"[0:v]{lut}format=gbrp16le[c0]"], "[c0]"
        for k, b in enumerate(band.get("blend") or []):
            sub_in += ["-i", b["file"]]
            chain.append(f"[{3 + k}:v]format=gbrp16le[b{k}];{cur}[b{k}]blend=all_mode={b['mode']}[c{k + 1}]")
            cur = f"[c{k + 1}]"
        chain.append(f"{cur}scale=" + vf.split("scale=", 1)[1] + "[v]")
        vmap = ["-filter_complex", ";".join(chain) + ";[2:v]scale=in_range=pc:out_color_matrix=bt709:out_range=tv,format=yuva422p10le[s];"
                                   f"[v][s]overlay=0:{band['y']}:format=yuv422p10:eof_action=pass[o]", "-map", "[o]"]
    # часть ролика — без звука (звук добавит склейка); входы слоёв — те же номера: 0 видео, 1 звук или пустышка, 2… слои
    aud = ["-i", str(wav)] if not part else ["-f", "lavfi", "-i", "anullsrc=r=48000:cl=stereo"]
    amap = ["-map", "1:a", "-c:a", "aac", "-b:a", "320k"] if not part else []
    enc = ["ffmpeg", "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "rgb48le", "-s", f"{out_w}x{out_h}",
           "-r", str(fps), "-i", "-", *aud, *sub_in, *vmap, *amap,
           "-c:v", "libx265", "-profile:v", "main422-10", "-preset", "ultrafast" if draft else preset,
           "-crf", "24" if draft else str(crf), "-x265-params", "log-level=error",
           "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", "-color_range", "tv",
           "-tag:v", "hvc1", *(["-movflags", "+faststart"] if not part else []), str(out)]
    p = subprocess.Popen(enc, stdin=subprocess.PIPE)
    done, t_start = 0, time.time()
    prog = work / "progress.json"
    tail = []   # processed last frames of the previous take, waiting for a dissolve (float16 to save memory)
    with ThreadPoolExecutor(3) as pool:
        for si, seg in enumerate(segs):
            info = infos[seg["clip"]]
            k_in, k_out = (xk[si - 1] if si else 0), xk[si]
            n = seg_n(seg, fps)
            g0 = sum(seg_n(x, fps) - xk[q] for q, x in enumerate(segs[:si]))   # first frame of this take in the film
            if g0 >= Bend:   # часть ролика кончилась
                break
            if g0 + n <= A - PRE:   # клип целиком до части (и до разгона) — не нужен
                tail = []
                continue
            skip = 0
            sf = float(info["fps"])
            mode = seg.get("interp") or ("flow" if seg.get("smooth") else "nearest")
            if mode == "auto":
                mode = auto_interp(clip_path(clips[seg["clip"]]), seg, info, float(fps))
            shutter = float(seg.get("shutter") or 0) / 360.0
            if seg.get("freeze") is not None:   # стоп-кадр: один кадр исходника на всю длину
                one = next(decode(clip_path(clips[seg["clip"]]), float(seg["freeze"]), 1.0 / sf, info["w"], info["h"], sf), None)
                src = (one for _ in range(n)) if one is not None else iter(())
            elif mode != "nearest" or shutter > 0 or seg.get("reverse"):   # Retime: смешивание, поток, смаз, обратный ход
                times = [map_src(seg["map"], (k + 0.5) / float(fps)) if seg.get("map") else (k + 0.5) / float(fps) * spd(seg) for k in range(n)]
                path = clip_path(clips[seg["clip"]])
                frames = reversed_frames(path, seg["in"], seg["out"], info["w"], info["h"], sf) if seg.get("reverse") \
                    else decode(path, seg["in"], seg["out"] - seg["in"] + 0.2, info["w"], info["h"], sf)
                src = exactly(retime_frames(frames, times, sf, float(fps), mode, shutter), n)
            elif seg.get("map"):   # speed curve: native source frames, picked along the curve
                src = curve_frames(decode(clip_path(clips[seg["clip"]]), seg["in"], seg["out"] - seg["in"], info["w"], info["h"]),
                                   seg["map"], n, float(fps), float(info["fps"]))
                src = exactly(src, n)
            elif info["fps"] == fps and spd(seg) == 1 and A - PRE - g0 > 0:
                # часть ролика, клип без пересчёта частоты: сразу с нужного кадра (ffmpeg -ss точно по кадрам)
                skip = min(n, A - PRE - g0)
                src = decode(clip_path(clips[seg["clip"]]), seg["in"] + skip / float(fps) - 1e-5, (n - skip) / fps, info["w"], info["h"])
            else:
                src = decode(clip_path(clips[seg["clip"]]), seg["in"], n / fps * spd(seg), info["w"], info["h"],
                             fps if (info["fps"] != fps or spd(seg) != 1) else None, spd(seg), n if spd(seg) != 1 else None)
                if spd(seg) != 1:
                    src = exactly(src, n)
            if draft:
                src = (f[::2, ::2] for f in src)
            # хвост для наплыва — по номеру кадра (у части кадры до разгона не считаются: место пустое, нужным оно не бывает —
            # кадр начала следующего клипа стоит в ролике там же, где кадр хвоста, и тоже до разгона)
            pending, j, new_tail = [], 0, [None] * k_out

            def emit(img):
                nonlocal_j = emit.j
                emit.j += 1
                if nonlocal_j < k_in and nonlocal_j < len(tail) and tail[nonlocal_j] is not None:   # dissolve in: mix with the previous take's tail
                    w = (nonlocal_j + 0.5) / k_in
                    img = tail[nonlocal_j].astype(np.float32) * (1 - w) + img * w
                if k_out and nonlocal_j >= n - k_out:              # dissolve out: keep for the next take
                    new_tail[nonlocal_j - (n - k_out)] = img.astype(np.float16)
                    return 0
                return wr(img)
            emit.j = skip
            for fi0, frame in enumerate(src):
                fi = fi0 + skip
                if g0 + fi >= Bend or fi >= n:   # дальше части (или лишний кадр в конце клипа) — не нужно
                    break
                if g0 + fi < A - PRE:   # до разгона — не считаем
                    emit.j = fi + 1
                    continue
                cf = cut_fetch(g0 + fi) if CUT["frames"] else None
                pending.append(pool.submit(process, frame, project, seg, out_w, out_h, uv, own, fi / float(fps), (g0 + fi) / float(fps), cf))
                if len(pending) >= 6:
                    done += emit(pending.pop(0).result())
                    if done % 50 == 0:  # progress inside a long segment too (one-take projects jumped 0 → 100 %)
                        prog.write_text(json.dumps({"done": done, "total": total, "elapsed": round(time.time() - t_start)}))
            for f in pending:
                done += emit(f.result())
            tail = new_tail
            prog.write_text(json.dumps({"done": done, "total": total, "elapsed": round(time.time() - t_start)}))
    p.stdin.close()
    if p.wait() != 0:
        raise SystemExit("encoder failed")
    return verify(out, out_w, out_h, float(nout / fps), audio=not part)


def exactly(src, n):
    """n frames: a sped-up/slowed part can come one or two frames short at its end — the last one is held."""
    last = None
    for i, f in enumerate(src):
        if i >= n:
            break
        last = f
        yield f
    else:
        i = (i + 1) if last is not None else 0
        while last is not None and i < n:
            yield last
            i += 1


def write(p, img):
    p.stdin.write(img if isinstance(img, (bytes, memoryview)) else LUT.f2u(img))
    return 1


def verify(out, w, h, dur, audio=True):
    r = subprocess.run(["ffprobe", "-v", "error", "-show_entries",
                        "stream=codec_name,profile,pix_fmt,width,height,color_space:format=duration",
                        "-of", "json", str(out)], capture_output=True, text=True, check=True)
    d = json.loads(r.stdout)
    v = next(s for s in d["streams"] if s["codec_name"] == "hevc")
    ok = v["pix_fmt"] == "yuv422p10le" and v["width"] == w and v["height"] == h \
        and abs(float(d["format"]["duration"]) - dur) < 0.15
    report = {"ok": ok, "pix_fmt": v["pix_fmt"], "profile": v.get("profile"), "size": f"{v['width']}x{v['height']}",
              "duration": round(float(d["format"]["duration"]), 2), "expected": round(dur, 2),
              "bytes": Path(out).stat().st_size}
    print(json.dumps(report, ensure_ascii=False))
    return report


def still(project, t, png):
    """One graded frame at timeline time t (seconds) → 16-bit PNG, for comparison with the app."""
    acc = 0.0
    for seg in project["timeline"]:
        d = seg_len(seg)
        if t < acc + d:
            break
        acc += d
    clip = project["clips"][seg["clip"]]
    info = probe(clip_path(clip))
    out_w, out_h = output_size(project, info)
    at = map_src(seg["map"], t - acc) if seg.get("map") else (t - acc) * spd(seg)
    frame = next(decode(clip_path(clip), seg["in"] + at, 1 / float(info["fps"]), info["w"], info["h"]))
    img = process(frame, project, seg, out_w, out_h, G.uv_grid(out_w, out_h))
    cube = Path(png).with_suffix(".cube")
    G.write_cube(G.settings(project.get("grade")), cube)
    raw = (np.clip(img, 0, 1) * 65535 + 0.5).astype("<u2").tobytes()
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "rgb48le", "-s", f"{out_w}x{out_h}",
                    "-i", "-", "-vf", f"lut3d=file='{cube}':interp=tetrahedral", "-pix_fmt", "rgb48be", str(png)],
                   input=raw, check=True)


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("project")
    ap.add_argument("--out")
    ap.add_argument("--still", nargs=2, metavar=("SECONDS", "PNG"))
    ap.add_argument("--draft", action="store_true")
    ap.add_argument("--part", help="i/K — часть i из K (без звука), для параллельной сборки")
    ap.add_argument("--plan", action="store_true", help="кадров в ролике и частота (JSON)")
    ap.add_argument("--audio", help="только звук ролика — в этот .wav")
    # x265 ultrafast CRF 8 (12-07): на видео владельца (tests/encbench.sh) PSNR 46,93 дБ, SSIM 0,99490 — как fast CRF 12
    # (46,97; 0,99515), кодирование в 2,3 раза быстрее (0,15 против 0,35 с/кадр); на съёмке Netflix (tests/hwbench.sh) — так же
    ap.add_argument("--preset", default="ultrafast", help="настройка x265")
    ap.add_argument("--crf", type=int, default=8, help="качество x265 (меньше — лучше)")
    a = ap.parse_args()
    proj = json.loads(Path(a.project).read_text())
    if a.plan:
        n, f = plan(proj); print(json.dumps({"frames": n, "fps": f"{f.numerator}/{f.denominator}"})); sys.exit(0)
    if a.audio:
        build_audio(proj, Path(a.audio)); sys.exit(0)
    if a.still:
        still(proj, float(a.still[0]), a.still[1])
    else:
        name = (proj.get("name") or proj.get("id") or "edit").replace("/", "-")
        out = Path(a.out) if a.out else ROOT / "work" / f"{name}-10bit.mov"
        part = None
        if a.part:   # часть i из K: кадры поровну
            i, k = (int(x) for x in a.part.split("/"))
            n, _ = plan(proj)
            part = (n * i // k, n * (i + 1) // k)
        rep = render(proj, out, a.draft, part, a.preset, a.crf)
        sys.exit(0 if rep["ok"] else 1)
