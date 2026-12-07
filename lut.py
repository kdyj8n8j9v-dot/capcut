"""Быстрый «свой цвет клипа» у сборщика: цвет (grade.color, шаги 3–10) — функция только от RGB точки, поэтому его можно
один раз свести в таблицу 65³ (как .cube для ffmpeg) и применять тетраэдрической интерполяцией — тем же способом, что
ffmpeg lut3d interp=tetrahedral у цвета всего ролика. Компилируется numba (на все ядра); без numba — прежний расчёт."""
import json
import threading
import numpy as np
import grade as G

try:
    import numba as nb
except ImportError:   # без numba — точный расчёт по точкам (медленно, но так же)
    nb = None

N = 65
_cache = {}
# параллельные ядра numba зовутся из нескольких потоков сборки; без OpenMP/TBB (слой workqueue) это падает —
# по одному вызову за раз (каждый и так занимает все ядра)
_lock = threading.Lock()


def table(g):
    """g (настройки цвета) → таблица [b][g][r][3] float32"""
    key = json.dumps(g, sort_keys=True, default=float)
    t = _cache.get(key)
    if t is None:
        x = np.linspace(0, 1, N, dtype=np.float32)
        b, gg, r = np.meshgrid(x, x, x, indexing="ij")
        t = np.ascontiguousarray(G.color(np.stack([r, gg, b], -1).reshape(-1, 3), g).reshape(N, N, N, 3).astype(np.float32))
        if len(_cache) > 16:
            _cache.clear()
        _cache[key] = t
    return t


if nb is not None:
    @nb.njit(parallel=True, fastmath=True, cache=True)
    def _apply(img, t, out):
        h, w = img.shape[0], img.shape[1]
        s = N - 1
        for y in nb.prange(h):
            for x in range(w):
                r = min(max(img[y, x, 0], 0.0), 1.0) * s
                g = min(max(img[y, x, 1], 0.0), 1.0) * s
                b = min(max(img[y, x, 2], 0.0), 1.0) * s
                r0 = min(int(r), s - 1); g0 = min(int(g), s - 1); b0 = min(int(b), s - 1)
                fr = r - r0; fg = g - g0; fb = b - b0
                for c in range(3):
                    c000 = t[b0, g0, r0, c]; c111 = t[b0 + 1, g0 + 1, r0 + 1, c]
                    # тетраэдрическая интерполяция (как в ffmpeg lut3d)
                    if fr > fg:
                        if fg > fb:
                            v = (1 - fr) * c000 + (fr - fg) * t[b0, g0, r0 + 1, c] + (fg - fb) * t[b0, g0 + 1, r0 + 1, c] + fb * c111
                        elif fr > fb:
                            v = (1 - fr) * c000 + (fr - fb) * t[b0, g0, r0 + 1, c] + (fb - fg) * t[b0 + 1, g0, r0 + 1, c] + fg * c111
                        else:
                            v = (1 - fb) * c000 + (fb - fr) * t[b0 + 1, g0, r0, c] + (fr - fg) * t[b0 + 1, g0, r0 + 1, c] + fg * c111
                    else:
                        if fb > fg:
                            v = (1 - fb) * c000 + (fb - fg) * t[b0 + 1, g0, r0, c] + (fg - fr) * t[b0 + 1, g0 + 1, r0, c] + fr * c111
                        elif fb > fr:
                            v = (1 - fg) * c000 + (fg - fb) * t[b0, g0 + 1, r0, c] + (fb - fr) * t[b0 + 1, g0 + 1, r0, c] + fr * c111
                        else:
                            v = (1 - fg) * c000 + (fg - fr) * t[b0, g0 + 1, r0, c] + (fr - fb) * t[b0, g0 + 1, r0 + 1, c] + fb * c111
                    out[y, x, c] = v
        return out


def color(img, g):
    """как grade.color(img, g), но таблицей (быстро); без numba — точный расчёт"""
    if nb is None:
        return G.color(img, g)
    a = np.ascontiguousarray(img, dtype=np.float32)
    t = table(g)
    with _lock:
        return _apply(a, t, np.empty_like(a))


# Перевод кадра между 16-битными точками (труба ffmpeg rgb48le) и float32 0…1 — на всех ядрах, без лишних копий
# (numpy делал это в одном потоке: ~60 мс и ~150 мс на кадр 4K, а это главный поток сборки — он и тормозил).
if nb is not None:
    @nb.njit(parallel=True, fastmath=True, cache=True, nogil=True)
    def _u2f(a, out):
        h = a.shape[0]
        for y in nb.prange(h):
            for i in range(a.shape[1]):
                out[y, i] = a[y, i] * np.float32(1.0 / 65535.0)
        return out

    @nb.njit(parallel=True, fastmath=True, cache=True, nogil=True)
    def _f2u(a, out):
        h = a.shape[0]
        for y in nb.prange(h):
            for i in range(a.shape[1]):
                v = a[y, i]
                v = 0.0 if v < 0.0 else (1.0 if v > 1.0 else v)   # NaN → 0 тоже (как np.clip + astype у прежнего кода — не важно)
                out[y, i] = np.uint16(v * 65535.0 + 0.5)
        return out


def u2f(buf, h, w):
    """байты rgb48le → float32 HxWx3 (0…1)"""
    a = np.frombuffer(buf, "<u2").reshape(h, w * 3)
    if nb is None:
        return a.reshape(h, w, 3).astype(np.float32) / 65535.0
    with _lock:
        return _u2f(a, np.empty((h, w * 3), np.float32)).reshape(h, w, 3)


def f2u(img):
    """float32 HxWx3 → байты rgb48le (с обрезкой в 0…1 и округлением, как прежде)"""
    h, w = img.shape[0], img.shape[1]
    if nb is None or img.dtype != np.float32:
        return (np.clip(img, 0, 1) * 65535 + 0.5).astype("<u2").tobytes()
    a = np.ascontiguousarray(img).reshape(h, w * 3)
    with _lock:
        return _f2u(a, np.empty((h, w * 3), "<u2")).data
