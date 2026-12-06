"""Шрифты субтитров: из файлов Google Fonts (google/fonts, OFL / Apache 2.0) делает лёгкие статичные TTF в app/fonts.
Переменный шрифт → один нужный вес (браузер и сборщик рисуют одинаково), подмножество — латиница, кириллица, знаки.
  python3 scripts/fonts.py <папка со скачанными TTF>      (печатает строку FONTS для app/js/subs.mjs)"""
import sys
from pathlib import Path
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer
from fontTools import subset

# имя в приложении, файл в google/fonts, вес (для переменных), группа
LIST = [
    ("Pacifico", "Pacifico-Regular.ttf", None, "hand"), ("Lobster", "Lobster-Regular.ttf", None, "hand"),
    ("Marck Script", "MarckScript-Regular.ttf", None, "hand"), ("Bad Script", "BadScript-Regular.ttf", None, "hand"),
    ("Neucha", "Neucha.ttf", None, "hand"), ("Amatic SC", "AmaticSC-Bold.ttf", None, "hand"),
    ("Pangolin", "Pangolin-Regular.ttf", None, "hand"), ("Shantell Sans", "ShantellSans[BNCE,INFM,SPAC,wght].ttf", 800, "hand"),
    ("Playpen Sans", "PlaypenSans[wght].ttf", 700, "hand"), ("Comforter Brush", "ComforterBrush-Regular.ttf", None, "hand"),
    ("Great Vibes", "GreatVibes-Regular.ttf", None, "hand"), ("Comforter", "Comforter-Regular.ttf", None, "hand"),
    ("Comic Relief", "ComicRelief-Bold.ttf", None, "hand"), ("Balsamiq Sans", "BalsamiqSans-Bold.ttf", None, "hand"),
    ("Kurale", "Kurale-Regular.ttf", None, "hand"),
    ("Unbounded", "Unbounded[wght].ttf", 800, "print"), ("Russo One", "RussoOne-Regular.ttf", None, "print"),
    ("Dela Gothic One", "DelaGothicOne-Regular.ttf", None, "print"), ("Manrope", "Manrope[wght].ttf", 800, "print"),
    ("Golos Text", "GolosText[wght].ttf", 800, "print"), ("Geologica", "Geologica[CRSV,SHRP,slnt,wght].ttf", 800, "print"),
    ("Nunito", "Nunito[wght].ttf", 900, "print"), ("Comfortaa", "Comfortaa[wght].ttf", 700, "print"),
    ("Raleway", "Raleway[wght].ttf", 800, "print"), ("Exo 2", "Exo2[wght].ttf", 800, "print"),
    ("Playfair Display", "PlayfairDisplay[wght].ttf", 800, "print"), ("Lora", "Lora[wght].ttf", 700, "print"),
    ("Roboto Slab", "RobotoSlab[wght].ttf", 800, "print"), ("Yeseva One", "YesevaOne-Regular.ttf", None, "print"),
    ("Press Start 2P", "PressStart2P-Regular.ttf", None, "print"),
]
UNI = [*range(0x20, 0x7F), *range(0xA0, 0x180), *range(0x400, 0x460), 0x490, 0x491, *range(0x2010, 0x2027), 0x2030, 0x2039, 0x203A,
       0x20AC, 0x20BD, 0x2116, 0x2122, 0x2190, 0x2191, 0x2192, 0x2193, 0x2665, 0x2764]

def main(src):
    out = Path(__file__).resolve().parent.parent / "app" / "fonts"
    names = {}
    for name, file, w, group in LIST:
        f = TTFont(Path(src) / file)
        if "fvar" in f:
            axes = {a.axisTag: a.defaultValue for a in f["fvar"].axes}
            axes["wght"] = w or axes["wght"]
            f = instancer.instantiateVariableFont(f, axes)
        opt = subset.Options(); opt.layout_features = ["kern", "liga", "calt", "locl", "mark", "mkmk", "ccmp"]; opt.name_IDs = ["*"]; opt.notdef_outline = True
        sub = subset.Subsetter(opt); sub.populate(unicodes=UNI); sub.subset(f)
        dst = name.replace(" ", "") + (f"_{w}" if w else "") + ".ttf"
        f.save(out / dst)
        names[name] = (dst, group)
        print(f"{name:18s} {dst:28s} {(out / dst).stat().st_size // 1024:5d} КБ", file=sys.stderr)
    print("{ " + ", ".join(f'"{n}": "{d}"' for n, (d, g) in names.items()) + " }")

if __name__ == "__main__":
    main(sys.argv[1])
