"""Colour and frame math of the 10-bit editor.

The same steps, in the same order and with the same constants, live in the GLSL shader of
app.html (function `grade`). Change both together and run `python3 test_match.py`.

All values are display-referred Rec.709 in 0..1, float32. Settings come from the project
document (see README.md); every slider is -1..1 with 0 = no change unless noted.
"""
import math
from pathlib import Path

import cv2
import numpy as np

LUMA = np.array([0.2126, 0.7152, 0.0722], np.float32)
# HSL bands: centre hue in degrees (red, orange, yellow, green, aqua, blue, purple, magenta)
HSL_BANDS = ["red", "orange", "yellow", "green", "aqua", "blue", "purple", "magenta"]
HSL_CENTRES = [0, 30, 60, 120, 180, 220, 270, 320]
HSL_WIDTH = 45.0  # degrees, triangular falloff
CLARITY_SIGMA = 0.012  # of frame height
SHARP_SIGMA = 1 / 1600  # of frame height

DEFAULT = {
    "exposure": 0, "brightness": 0, "contrast": 0, "highlights": 0, "shadows": 0,
    "whites": 0, "blacks": 0, "temp": 0, "tint": 0, "saturation": 0, "vibrance": 0,
    "sharpness": 0, "clarity": 0, "vignette": 0, "vig_mid": 0.5, "vig_feather": 0.5,
    "skin_smooth": 0, "skin_tone": 0, "skin_sat": 0, "skin_light": 0,
    "hsl": {b: [0, 0, 0] for b in HSL_BANDS},
}


def settings(g):
    s = {**DEFAULT, **(g or {})}
    s["hsl"] = {**DEFAULT["hsl"], **((g or {}).get("hsl") or {})}
    return s


def smoothstep(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def luma(c):
    return c[..., 0] * LUMA[0] + c[..., 1] * LUMA[1] + c[..., 2] * LUMA[2]


def rgb_to_hsv(c):
    r, g, b = c[..., 0], c[..., 1], c[..., 2]
    mx = np.maximum(np.maximum(r, g), b)
    mn = np.minimum(np.minimum(r, g), b)
    d = mx - mn
    de = np.where(d > 1e-6, d, 1.0)
    h = np.where(mx == r, ((g - b) / de) % 6, np.where(mx == g, (b - r) / de + 2, (r - g) / de + 4)) / 6.0
    h = np.where(d > 1e-6, h, 0.0)
    s = np.where(mx > 1e-6, d / np.where(mx > 1e-6, mx, 1.0), 0.0)
    return h, s, mx


def hsv_to_rgb(h, s, v):
    k = lambda n: (n + h * 6.0) % 6.0
    f = lambda n: v - v * s * np.clip(np.minimum(k(n), 4.0 - k(n)), 0.0, 1.0)
    return np.stack([f(5.0), f(3.0), f(1.0)], -1)


SKIN_HUE = 25.0  # degrees: the target skin hue the «Выравнивание» slider pulls towards


def skin_mask(h, s, v):
    """0..1 weight of skin-like pixels: hue near SKIN_HUE, moderate saturation, not too dark."""
    d = np.abs(((h * 360 - SKIN_HUE + 180) % 360) - 180)
    return ((1 - smoothstep(15.0, 40.0, d)) * smoothstep(0.08, 0.2, s) * (1 - smoothstep(0.65, 0.85, s))
            * smoothstep(0.12, 0.3, v)).astype(np.float32)


def blur_large(y, h):
    """Clarity base: 1/8 area downscale, gaussian, bilinear back up (same as the shader passes)."""
    H, W = y.shape
    small = cv2.resize(y, (max(1, W // 8), max(1, H // 8)), interpolation=cv2.INTER_AREA)
    small = cv2.GaussianBlur(small, (0, 0), CLARITY_SIGMA * h / 8)
    return cv2.resize(small, (W, H), interpolation=cv2.INTER_LINEAR)


def detail(c, g):
    """Step 1 — clarity (large radius, midtones) and sharpness (small radius) on the framed image."""
    if not (g["clarity"] or g["sharpness"] or g["skin_smooth"]):
        return c
    H = c.shape[0]
    y0 = luma(c)
    add = np.zeros_like(y0)
    yb = blur_large(y0, H) if (g["clarity"] or g["skin_smooth"]) else None
    if g["clarity"]:
        m = np.clip(4 * y0 * (1 - y0), 0, 1)
        add += g["clarity"] * 0.8 * (y0 - yb) * m
    if g["skin_smooth"]:  # skin only: pull luma towards the large blur (softens texture, keeps colour)
        add -= g["skin_smooth"] * 0.9 * (y0 - yb) * skin_mask(*rgb_to_hsv(np.clip(c, 0, 1)))
    if g["sharpness"]:
        ys = cv2.GaussianBlur(y0, (0, 0), SHARP_SIGMA * H)
        add += g["sharpness"] * 2.0 * np.clip(y0 - ys, -0.08, 0.08)
    return c + add[..., None]


def vignette(c, g, uv):
    """Step 2 — radial darken (<0) / lighten (>0), before the colour steps."""
    if not g["vignette"]:
        return c
    H, W = c.shape[:2]
    key = (W, H, g["vignette"], g["vig_mid"], g["vig_feather"])
    if _VIG.get("key") != key:
        r = vignette_r(uv if uv is not None else uv_grid(W, H), W / H)
        mid = g["vig_mid"]
        vv = smoothstep(mid, mid + 0.05 + 0.6 * g["vig_feather"], r)
        _VIG.update(key=key, mask=(1 + g["vignette"] * 0.85 * vv).astype(np.float32)[..., None])
    return c * _VIG["mask"]


_VIG = {}


# 11–12. колёса и кривые (как в Resolve) — те же формулы, что app/js/curves.mjs (превью): менять вместе
CURVE_N = 256
WHEEL_AX = [(math.cos(math.radians(a)), math.sin(math.radians(a))) for a in (90, 210, 330)]
WHEEL_K = {"lift": 0.2, "gamma": 0.8, "gain": 0.5}


def curve_table(pts):
    """Точки [[x, y]] → 256 значений: монотонный кубический сплайн (Фриче — Карлсон), округление до 1/65535."""
    p = sorted([(min(1.0, max(0.0, float(x))), min(1.0, max(0.0, float(y)))) for x, y in (pts or [])])
    if not p or p[0][0] > 0:
        p.insert(0, (0.0, 0.0))
    if p[-1][0] < 1:
        p.append((1.0, 1.0))
    q = []
    for pt in p:
        if q and abs(q[-1][0] - pt[0]) < 1e-6:
            q[-1] = pt
        else:
            q.append(pt)
    n = len(q)
    d = [(q[i + 1][1] - q[i][1]) / (q[i + 1][0] - q[i][0]) for i in range(n - 1)]
    m = [0.0] * n
    if n == 2:
        m[0] = m[1] = d[0]
    else:
        m[0], m[-1] = d[0], d[-1]
        for i in range(1, n - 1):
            m[i] = 0.0 if d[i - 1] * d[i] <= 0 else (d[i - 1] + d[i]) / 2
        for i in range(n - 1):
            if d[i] == 0:
                m[i] = m[i + 1] = 0.0
                continue
            a, b = m[i] / d[i], m[i + 1] / d[i]
            s2 = a * a + b * b
            if s2 > 9:
                k = 3 / math.sqrt(s2)
                m[i], m[i + 1] = k * a * d[i], k * b * d[i]
    out = np.zeros(CURVE_N)
    i = 0
    for j in range(CURVE_N):
        x = j / (CURVE_N - 1)
        while i < n - 2 and x > q[i + 1][0]:
            i += 1
        h = q[i + 1][0] - q[i][0]
        t = (x - q[i][0]) / h
        t2, t3 = t * t, t * t * t
        y = (2 * t3 - 3 * t2 + 1) * q[i][1] + (t3 - 2 * t2 + t) * h * m[i] + (-2 * t3 + 3 * t2) * q[i + 1][1] + (t3 - t2) * h * m[i + 1]
        out[j] = round(min(1.0, max(0.0, y)) * 65535) / 65535
    return out


def curve_identity(pts):
    return not pts or all(abs(float(x) - float(y)) < 1e-4 for x, y in pts)


def wheel_rgb(w):
    x, y, m = (list(w or []) + [0, 0, 0])[:3]
    return np.array([m + x * ax + y * ay for ax, ay in WHEEL_AX], np.float32)


def wheels_curves(c, g):
    wh = g.get("wheels") or {}
    if any(abs(v) > 1e-4 for k in WHEEL_K for v in (wh.get(k) or [])):
        L, Gm, K = (wheel_rgb(wh.get(k)) for k in ("lift", "gamma", "gain"))
        c = c * (1 + WHEEL_K["gain"] * K)
        lf = WHEEL_K["lift"] * L
        c = lf + c * (1 - lf)
        c = np.power(np.clip(c, 0, 1), np.power(2.0, -WHEEL_K["gamma"] * Gm)).astype(np.float32)
    cv = g.get("curves") or {}
    if any(not curve_identity(cv.get(k)) for k in "lrgb"):
        def at(tb, x):
            f = np.clip(x, 0, 1) * (CURVE_N - 1)
            i = np.minimum(CURVE_N - 2, np.floor(f)).astype(np.int32)
            u = f - i
            return (tb[i] + (tb[i + 1] - tb[i]) * u).astype(np.float32)
        tl = curve_table(cv.get("l"))
        c = at(tl, c)
        c = np.stack([at(curve_table(cv.get(ch)), c[..., i]) for i, ch in enumerate("rgb")], -1)
    return c


# 13. LUT .cube — как app/js/cube.mjs: 0…1 по DOMAIN, округление до 1/65535, трилинейно; сила k
_CUBES = {}


def load_cube(path):
    """как app/js/cube.mjs parseCube: BOM, табы, LUT_3D_INPUT_RANGE, шейпер LUT_1D перед 3D — запекается в 3D той же сетки"""
    if path in _CUBES:
        return _CUBES[path]
    n, n1, lo, hi, lo1, hi1, v, sh = 0, 0, [0.0] * 3, [1.0] * 3, [0.0] * 3, [1.0] * 3, [], []
    for raw in open(path, encoding="utf-8-sig", errors="replace"):
        w = raw.split()
        if not w or w[0].startswith("#"):
            continue
        if w[0][0] in "-+.0123456789":
            if len(w) >= 3:
                x = [float(w[0]), float(w[1]), float(w[2])]
                if n1 and n and len(sh) < n1 * 3:
                    sh += x
                else:
                    if n1 and not n:
                        raise ValueError("1D LUT — нужен 3D LUT .cube")
                    v += x
        elif w[0] == "LUT_3D_SIZE":
            n = int(w[1])
        elif w[0] == "LUT_1D_SIZE":
            n1 = int(w[1])
        elif w[0] == "DOMAIN_MIN":
            lo = [float(x) for x in w[1:4]]
        elif w[0] == "DOMAIN_MAX":
            hi = [float(x) for x in w[1:4]]
        elif w[0] == "LUT_3D_INPUT_RANGE":
            lo, hi = [float(w[1])] * 3, [float(w[2])] * 3
        elif w[0] == "LUT_1D_INPUT_RANGE":
            lo1, hi1 = [float(w[1])] * 3, [float(w[2])] * 3
    if not (2 <= n <= 129) or len(v) < n ** 3 * 3:
        raise ValueError("не 3D LUT .cube")
    t = (np.round(np.clip(np.array(v[: n ** 3 * 3], np.float64), 0, 1) * 65535) / 65535).astype(np.float32).reshape(n, n, n, 3)   # [b][g][r]
    if n1 and len(sh) == n1 * 3:   # шейпер: узел (во входе 1D) → 1D → 3D трилинейно, округление до 1/65535
        S, l1, h1 = np.array(sh, np.float64).reshape(n1, 3), np.array(lo1), np.array(hi1)
        q = np.arange(n) / (n - 1)
        B, G, R = np.meshgrid(q, q, q, indexing="ij")
        x = l1 + np.stack([R, G, B], -1) * (h1 - l1)
        f = np.clip((x - l1) / (h1 - l1), 0, 1) * (n1 - 1)
        i = np.minimum(n1 - 2, np.floor(f)).astype(np.int32)
        ch = np.arange(3)
        y = S[i, ch] + (S[i + 1, ch] - S[i, ch]) * (f - i)
        out = _tri(n, t.astype(np.float64), np.array(lo, np.float64), np.array(hi, np.float64), y)
        t = (np.round(np.clip(out, 0, 1) * 65535) / 65535).astype(np.float32)
        lo, hi = lo1, hi1
    _CUBES[path] = (n, t, np.array(lo, np.float32), np.array(hi, np.float32))
    return _CUBES[path]


def _tri(n, t, lo, hi, c):
    f = np.clip((c - lo) / (hi - lo), 0, 1) * (n - 1)
    i = np.minimum(n - 2, np.floor(f)).astype(np.int32)
    u = f - i
    r, g, b = i[..., 0], i[..., 1], i[..., 2]
    ur, ug, ub = u[..., 0:1], u[..., 1:2], u[..., 2:3]
    L = lambda dr, dg, db: t[b + db, g + dg, r + dr]
    m = lambda a, b2, k: a + (b2 - a) * k
    return m(m(m(L(0, 0, 0), L(1, 0, 0), ur), m(L(0, 1, 0), L(1, 1, 0), ur), ug), m(m(L(0, 0, 1), L(1, 0, 1), ur), m(L(0, 1, 1), L(1, 1, 1), ur), ug), ub)


def lut_apply(c, path):
    n, t, lo, hi = load_cube(path)
    f = np.clip((c - lo) / (hi - lo), 0, 1) * (n - 1)
    i = np.minimum(n - 2, np.floor(f)).astype(np.int32)
    u = (f - i).astype(np.float32)
    r, g, b = i[..., 0], i[..., 1], i[..., 2]
    ur, ug, ub = u[..., 0:1], u[..., 1:2], u[..., 2:3]
    L = lambda dr, dg, db: t[b + db, g + dg, r + dr]
    m = lambda a, b2, k: a + (b2 - a) * k
    return m(m(m(L(0, 0, 0), L(1, 0, 0), ur), m(L(0, 1, 0), L(1, 1, 0), ur), ug), m(m(L(0, 0, 1), L(1, 0, 1), ur), m(L(0, 1, 1), L(1, 1, 1), ur), ug), ub)


def luts_of(g):
    """стопка LUT (app/js/cube.mjs lutsOf/lutsOn): grade.luts или старое grade.lut; включённые, сила > 0, не больше 3"""
    L = g.get("luts")
    L = L if isinstance(L, list) else [g["lut"]] if isinstance(g.get("lut"), dict) and g["lut"].get("path", g["lut"].get("file")) else []
    return [l for l in L if isinstance(l, dict) and (l.get("path") or l.get("file")) and not l.get("off") and float(l.get("k", 1)) > 0][:3]


def luts_apply(c, g, pre):
    """LUT своей группы (pre — до коррекции) по порядку: c + (LUT(c) − c)·k; файла нет (не скачался) — пропуск"""
    for l in luts_of(g):
        if bool(l.get("pre")) == pre and l.get("file") and Path(l["file"]).exists():
            c = np.clip(c, 0, 1)
            c = c + (lut_apply(c, l["file"]) - c) * np.float32(l.get("k", 1))
    return c


def color(c, g):
    """Steps 3–10 — per-pixel colour (baked into a 3D LUT for rendering). c: ...x3 in 0..1."""
    c = np.clip(c, 0, 1).astype(np.float32)
    c = luts_apply(c, g, True)   # LUT «до коррекции» (перевод из Log и т. п.)
    # 3. white balance + exposure in linear light
    lin = np.power(c, 2.2)
    gain = np.array([1 + 0.3 * g["temp"], 1 - 0.2 * g["tint"], 1 - 0.3 * g["temp"]], np.float32)
    gain /= float(gain @ LUMA)
    lin = lin * gain * np.float32(2.0 ** g["exposure"])
    c = np.power(lin, 1 / 2.2)
    # 4. whites / blacks (levels)
    b0, w0 = -0.10 * g["blacks"], 1 - 0.15 * g["whites"]
    c = (c - b0) / (w0 - b0)
    # 5. shadows / highlights
    y = np.clip(luma(c), 0, 1)
    ws = (1 - smoothstep(0.0, 0.6, y)) ** 2
    wh = smoothstep(0.4, 1.0, y) ** 2
    c = c * (1 + g["shadows"] * 0.6 * ws + g["highlights"] * 0.5 * wh)[..., None]
    # 6. brightness (midtones)
    c = np.power(np.clip(c, 0, 1), 2.0 ** (-g["brightness"] * 0.8))
    # 7. contrast (smooth S-curve up, flatten down)
    k = g["contrast"]
    if k >= 0:
        c = c + (c * c * (3 - 2 * c) - c) * k
    else:
        c = c + ((0.5 + (c - 0.5) * 0.4) - c) * (-k)
    # 8. saturation / vibrance
    y = luma(c)[..., None]
    chroma = (c.max(-1) - c.min(-1))[..., None]
    s = (1 + g["saturation"]) * (1 + g["vibrance"] * (1 - np.clip(chroma * 2, 0, 1)))
    c = np.clip(y + (c - y) * s, 0, 1)
    # 9. HSL bands
    hsl = [g["hsl"][b] for b in HSL_BANDS]
    if any(any(v) for v in hsl):
        h, sat, v = rgb_to_hsv(c)
        cw = smoothstep(0.05, 0.25, sat)
        dh = np.zeros_like(h); ds = np.zeros_like(h); dl = np.zeros_like(h)
        for (bh, bs, bl), centre in zip(hsl, HSL_CENTRES):
            d = np.abs(((h * 360 - centre + 180) % 360) - 180)
            w = np.maximum(0, 1 - d / HSL_WIDTH)
            dh += w * bh; ds += w * bs; dl += w * bl
        h = (h + dh * cw * (30 / 360)) % 1.0
        sat = np.clip(sat * (1 + ds * cw), 0, 1)
        v = np.clip(v * (1 + dl * 0.5 * cw), 0, 1)
        c = hsv_to_rgb(h, sat, v)
    # 10. skin: even out the hue towards SKIN_HUE, skin saturation and lightness
    if g["skin_tone"] or g["skin_sat"] or g["skin_light"]:
        h, sat, v = rgb_to_hsv(c)
        m = skin_mask(h, sat, v)
        dh = ((SKIN_HUE / 360 - h + 0.5) % 1.0) - 0.5
        h = (h + dh * g["skin_tone"] * 0.6 * m) % 1.0
        sat = np.clip(sat * (1 + 0.5 * g["skin_sat"] * m), 0, 1)
        v = np.clip(v * (1 + 0.3 * g["skin_light"] * m), 0, 1)
        c = hsv_to_rgb(h, sat, v)
    # 11–12. колёса (тени/середина/света) и кривые
    c = wheels_curves(np.clip(c, 0, 1), g)
    c = luts_apply(c, g, False)   # 13. LUT после кривых
    return np.clip(c, 0, 1)


def grade(c, g, uv=None):
    """Full chain on a framed HxWx3 image (reference; rendering bakes `color` into a LUT)."""
    return color(vignette(np.clip(detail(c.astype(np.float32), g), 0, 1), g, uv), g)


def write_cube(g, path, n=65):
    """Bake steps 3–10 into an n³ .cube LUT (red fastest, as the format requires)."""
    x = np.linspace(0, 1, n, dtype=np.float32)
    b, gg, r = np.meshgrid(x, x, x, indexing="ij")
    rgb = np.stack([r, gg, b], -1).reshape(-1, 3)
    out = color(rgb, g)
    with open(path, "w") as f:
        f.write(f"LUT_3D_SIZE {n}\nDOMAIN_MIN 0 0 0\nDOMAIN_MAX 1 1 1\n")
        np.savetxt(f, out, fmt="%.6f")


def uv_grid(W, H):
    x = (np.arange(W, dtype=np.float32) + 0.5) / W
    y = (np.arange(H, dtype=np.float32) + 0.5) / H
    return np.stack(np.meshgrid(x, y), -1)


def vignette_r(uv, aspect):
    p = (uv - 0.5) * np.array([aspect, 1], np.float32)
    return np.linalg.norm(p, axis=-1) / (0.5 * math.hypot(aspect, 1))


def frame_matrix(fr, src_w, src_h, out_w, out_h):
    """2x3 matrix mapping OUTPUT pixel centres to SOURCE pixel coords (cv2 WARP_INVERSE_MAP).

    fr: {"scale": >=1, "x": -1..1, "y": -1..1 (offset in output widths/heights), "rot": degrees}.
    Base fit = cover (the source fills the output frame).
    """
    cover = max(out_w / src_w, out_h / src_h)
    s = cover * float(fr.get("scale", 1) or 1)
    th = math.radians(float(fr.get("rot", 0) or 0))
    ox, oy = float(fr.get("x", 0) or 0) * out_w, float(fr.get("y", 0) or 0) * out_h
    cos, sin = math.cos(-th), math.sin(-th)
    # q = R(-th) * ((p + 0.5) - out/2 - off) / s ; src_px = q + src/2 - 0.5
    a = np.array([[cos, -sin], [sin, cos]]) / s
    t = a @ np.array([0.5 - out_w / 2 - ox, 0.5 - out_h / 2 - oy]) + np.array([src_w / 2 - 0.5, src_h / 2 - 0.5])
    return np.hstack([a, t[:, None]]).astype(np.float64)


def apply_frame(img, fr, out_w, out_h):
    m = frame_matrix(fr, img.shape[1], img.shape[0], out_w, out_h)
    return cv2.warpAffine(img, m, (out_w, out_h), flags=cv2.INTER_CUBIC | cv2.WARP_INVERSE_MAP,
                          borderMode=cv2.BORDER_CONSTANT, borderValue=(0, 0, 0))
