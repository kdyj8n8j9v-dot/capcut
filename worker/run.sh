#!/bin/bash
# Облачный исполнитель «Студии» на GitHub Actions — работает без Claude.
#   bash worker/run.sh prepare <файл в IN>     → прокси 1080p H.264 (частота исходника до 60) + субтитры (слова) → MEGA OUT/.studio/
#   bash worker/run.sh proxy   <файл в IN>     → только новая копия (старые 30 к/с → частота исходника), без речи и движения
#   bash worker/run.sh track   <номер задания>  → слежение за точкой (задание в MEGA jobs/<номер>.json) → jobs/<номер>.track.json
#   bash worker/run.sh motion  <файл в IN>     → движение камеры для стабилизации по готовой копии → MEGA OUT/.studio/
#   bash worker/run.sh export  <номер задания>  → проект из MEGA OUT/.studio/jobs → H.265 10 бит 4:2:2 из оригиналов → MEGA OUT (одна машина)
#   export-prep / export-part i/K / export-final — то же параллельно на нескольких машинах (studio-worker.yml)
# MEGA_EMAIL / MEGA_PASSWORD — секреты репозитория (Settings → Secrets → Actions), не в git.
set -euo pipefail
# скрыть имя в журнале (репозиторий публичный). Короткие (<4) и чисто цифровые имена («1.MOV», «3») не скрываем:
# они ничего не раскрывают, а маска «1» прячет каждую цифру 1 — и GitHub выбрасывает выходы задания (список частей сборки)
mask() { local v="$1"; [ ${#v} -ge 4 ] || return 0; [[ "$v" =~ ^[0-9]+$ ]] && return 0; echo "::add-mask::$v"; }
cd "$(dirname "$0")/.."
. ./cloud.conf
job=$1; arg=$2
STUDIO="$OUT/.studio"; export STUDIO
mega_up() { mega-mkdir -p "$2" 2>/dev/null || true; mega-put -c "$1" "$2/" >/dev/null; echo "  ✓ $(basename "$1") → $2"; }

case "$job" in
  proxy) PROXY_ONLY=1 exec bash "$0" prepare "$arg" ;;
  prepare)
    # имя можно дать без расширения или началом: ищем в IN (без учёта регистра)
    q="$arg"
    arg=$(bash scripts/cloud.sh list | python3 worker/find.py "$q")
    if [ -z "$arg" ]; then
      echo "в MEGA «$IN» нет файла с таким именем (видео в папке: $(bash scripts/cloud.sh list | wc -l))" >&2
      # подсказка без имён (журнал публичный): в каких папках MEGA лежит похожее имя и с каким расширением
      w=$(python3 -c 'import sys;print(max(sys.argv[1].split(),key=len))' "$q")
      mega-find / --pattern="*$w*" 2>/dev/null | python3 -c 'import sys,os
for l in sys.stdin:
    l=l.strip()
    if l: print("  похожее имя есть в папке:", os.path.dirname(l) or "/", "· расширение:", os.path.splitext(l)[1] or "нет")' >&2 || true
      exit 1
    fi
    mask "$arg"; mask "${arg%.*}"   # репозиторий публичный: имя ролика в журнале скрыто
    ANY_SOURCE=1 bash scripts/cloud.sh pull "$arg"
    src="originals/$arg"; [ -f "$src" ] || { echo "файл не скачался или это не видео" >&2; exit 1; }
    stem="${arg%.*}"; mkdir -p work
    # лёгкая копия для монтажа на iPad: 1080, частота исходника до 60 к/с (worker/proxy.sh) + .proxy.json
    bash worker/proxy.sh "$src" "work/$stem.proxy.mp4"
    [ "${PROXY_ONLY:-}" = 1 ] && { mega_up "work/$stem.proxy.mp4" "$STUDIO"; mega_up "work/$stem.proxy.json" "$STUDIO"; exit 0; }   # только обновить копию
    # текст речи в журнал не пишем (репозиторий публичный)
    python3 worker/transcribe.py "$src" --language ru -o "work/$stem.transcript.json" 2> work/transcribe.log \
      || { echo "распознавание речи не удалось: $(tail -1 work/transcribe.log)" >&2; exit 1; }
    echo "  ✓ субтитры: $(python3 -c 'import json,sys;print(len(json.load(open(sys.argv[1]))["words"]))' "work/$stem.transcript.json") слов"
    sfps=$(ffprobe -v error -select_streams v:0 -show_entries stream=avg_frame_rate -of csv=p=0 "$src" | head -1)
    python3 worker/motion.py "work/$stem.proxy.mp4" "work/$stem.motion.json" "$sfps" || echo "движение камеры не посчиталось — стабилизацию можно запросить позже" >&2
    mega_up "work/$stem.proxy.mp4" "$STUDIO"
    mega_up "work/$stem.proxy.json" "$STUDIO"
    mega_up "work/$stem.transcript.json" "$STUDIO"
    [ -f "work/$stem.motion.json" ] && mega_up "work/$stem.motion.json" "$STUDIO" ;;
  megacheck)
    # загрузка из приложения: та же библиотека MEGA (app/vendor/mega.mjs) кладёт тестовые файлы, официальный MEGAcmd проверяет имя и
    # содержимое; файлы без имени (нерасшифрованные) в «Исходниках» — в Корзину MEGA. Имена файлов владельца не печатаются.
    if [ "$arg" = look ]; then   # только посмотреть (один вход в MEGA, ничего не меняет): что видит приложение в «Исходниках»
      echo "Само приложение в браузере:"
      npm i --no-save --silent playwright@1.49.1 >/dev/null 2>&1 && npx playwright install --with-deps chromium >/dev/null 2>&1 || echo "  браузер не установился"
      python3 tests/serve.py 8765 >/dev/null 2>&1 & sleep 2
      node worker/applook.mjs || true; exit 0
    fi
    bash scripts/cloud.sh status >/dev/null; mkdir -p work
    echo "Папки «Исходники»:"; node worker/megacheck.mjs folders "${IN#/}"
    echo "Всё хранилище:"; node worker/megacheck.mjs all "$IN"
    echo "Починка общих папок:"; node worker/megacheck.mjs repair -
    echo "MEGAcmd о «Исходниках»: файлов $(mega-ls "$IN" 2>/dev/null | grep -vc ':$'), похожих на нерасшифрованные: $(mega-ls "$IN" 2>&1 | grep -ci 'NO_KEY\|CRYPTO\|undecrypt\|нерасшифр')"
    T="$STUDIO/проверка-загрузки"; mega-rm -r -f "$T" >/dev/null 2>&1 || true
    node worker/megacheck.mjs upload "$T" work/mc.json
    sleep 5; mega-reload >/dev/null 2>&1 || true
    echo "MEGAcmd видит в тестовой папке:"; mega-ls "$T" || true
    python3 - work/mc.json "$T" <<'PY'
import json, subprocess, sys, hashlib, os
ok = True
for f in json.load(open(sys.argv[1])):
    dst = "work/mc_" + str(f["size"])
    r = subprocess.run(["mega-get", sys.argv[2] + "/" + f["name"], dst], capture_output=True, text=True)
    if r.returncode or not os.path.exists(dst):
        print(f"  ✗ {f['size']} байт: MEGAcmd не может скачать ({(r.stderr or r.stdout).strip()[:120]})"); ok = False; continue
    same = hashlib.sha256(open(dst, "rb").read()).hexdigest() == f["sha"]
    print(f"  {'✓' if same else '✗'} {f['size']} байт: имя читается, содержимое {'совпадает' if same else 'НЕ совпадает'}"); ok &= same
print("  итог:", "загрузка исправна" if ok else "ЗАГРУЗКА ПОРТИТ ФАЙЛЫ")
PY
    mega-rm -r -f "$T" >/dev/null 2>&1 || true
    echo "Уборка нерасшифрованных в «Исходниках»:"; node worker/megacheck.mjs scan "$IN" clean ;;
  track)
    # слежение за точкой для стабилизации по объекту: задание (точка, секунда, размер) — в MEGA «jobs/<номер>.json»
    req="$arg"; case "$req" in *[!A-Za-z0-9]*|"") echo "плохой номер задания" >&2; exit 2 ;; esac
    bash scripts/cloud.sh status >/dev/null   # вход в MEGA (без него mega-get — «Not logged in»)
    mkdir -p work; mega-get "$STUDIO/jobs/$req.json" "work/$req.job.json" >/dev/null || { echo "задание слежения не найдено в MEGA" >&2; exit 1; }
    f=$(python3 -c 'import json,sys;print(json.load(open(sys.argv[1]))["file"])' "work/$req.job.json")
    name=$(bash scripts/cloud.sh list | python3 worker/find.py "$f"); [ -n "$name" ] || { echo "в MEGA «$IN» нет такого файла" >&2; exit 1; }
    mask "$name"; mask "${name%.*}"; stem="${name%.*}"
    mega-get "$STUDIO/$stem.proxy.mp4" "work/$req.proxy.mp4" >/dev/null || { echo "копии для монтажа ещё нет" >&2; exit 1; }
    python3 worker/track.py "work/$req.proxy.mp4" "work/$req.job.json" "work/$req.track.json"
    mega_up "work/$req.track.json" "$STUDIO/jobs" ;;
  person)
    # «За человеком» (единственная функция с ИИ): маска человека по кадрам оригинала (worker/person.py, нейросеть RVM на
    # процессоре) — только в нужных местах (задание в MEGA «jobs/<номер>.json»: файл и секунды) → «.studio/<имя>.person[.lo].pm»
    req="$arg"; case "$req" in *[!A-Za-z0-9]*|"") echo "плохой номер задания" >&2; exit 2 ;; esac
    bash scripts/cloud.sh status >/dev/null
    if [ "$req" = selftest ]; then   # проверка: 2 с первого файла из IN, ничего не загружается
      first=$(bash scripts/cloud.sh list | python3 worker/find.py "*"); mask "$first"; mask "${first%.*}"
      python3 -c "import onnxruntime" 2>/dev/null || pip install -q onnxruntime >/dev/null
      mkdir -p originals work; mega-get "$IN/$first" originals/ >/dev/null
      echo '{"ranges": [[1, 3]]}' > work/st.job.json; t0=$SECONDS
      python3 worker/person.py "originals/$first" work/st.job.json work/st
      python3 -c "
import sys; sys.path.insert(0, '.'); import render as R, numpy as np
pm = R.PersonMatte('work/st.person.pm'); ms = [pm.at(1.2 + k * 0.4) for k in range(4)]
print('маска: кадр', pm.w, 'x', pm.h, '; доля человека в кадрах:', [round(float((m > 128).mean()), 3) if m is not None else None for m in ms])"
      echo "  ✓ вырезание человека работает: $((SECONDS - t0)) с на 2 с видео"; exit 0
    fi
    mkdir -p work; mega-get "$STUDIO/jobs/$req.json" "work/$req.job.json" >/dev/null || { echo "задание не найдено в MEGA" >&2; exit 1; }
    f=$(python3 -c 'import json,sys;print(json.load(open(sys.argv[1]))["file"])' "work/$req.job.json")
    name=$(bash scripts/cloud.sh list | python3 worker/find.py "$f"); [ -n "$name" ] || { echo "в MEGA «$IN» нет такого файла" >&2; exit 1; }
    mask "$name"; mask "${name%.*}"; stem="${name%.*}"
    python3 -c "import onnxruntime" 2>/dev/null || pip install -q onnxruntime >/dev/null
    mkdir -p originals; [ -f "originals/$name" ] || mega-get "$IN/$name" originals/ >/dev/null
    python3 worker/person.py "originals/$name" "work/$req.job.json" "work/$req"
    mega_up "work/$req.person.pm" "$STUDIO/jobs"; mega_up "work/$req.person.lo.pm" "$STUDIO/jobs"
    mega-rm -f "$STUDIO/$stem.person.pm" "$STUDIO/$stem.person.lo.pm" >/dev/null 2>&1 || true
    mega-cp "$STUDIO/jobs/$req.person.pm" "$STUDIO/$stem.person.pm" >/dev/null && mega-cp "$STUDIO/jobs/$req.person.lo.pm" "$STUDIO/$stem.person.lo.pm" >/dev/null
    mega-rm -f "$STUDIO/jobs/$req.person.pm" "$STUDIO/jobs/$req.person.lo.pm" >/dev/null 2>&1 || true
    echo "  ✓ маска человека готова" ;;
  inpaint)
    # «Убрать предмет» (камера неподвижна): один кадр оригинала дорисовывается под маской нейросетью LaMa (worker/inpaint.py,
    # CPU; вес — в ~/tools, не в репозитории) → заплатка «.studio/<номер>.erase.png» и место/проверка «jobs/<номер>.erase.json»
    req="$arg"; case "$req" in *[!A-Za-z0-9]*|"") echo "плохой номер задания" >&2; exit 2 ;; esac
    bash scripts/cloud.sh status >/dev/null
    mkdir -p work; mega-get "$STUDIO/jobs/$req.json" "work/$req.job.json" >/dev/null || { echo "задание не найдено в MEGA" >&2; exit 1; }
    mega-get "$STUDIO/jobs/$req.mask.png" "work/$req.mask.png" >/dev/null || { echo "маска не найдена в MEGA" >&2; exit 1; }
    f=$(python3 -c 'import json,sys;print(json.load(open(sys.argv[1]))["file"])' "work/$req.job.json")
    name=$(bash scripts/cloud.sh list | python3 worker/find.py "$f"); [ -n "$name" ] || { echo "в MEGA «$IN» нет такого файла" >&2; exit 1; }
    mask "$name"; mask "${name%.*}"
    python3 -c "import onnxruntime" 2>/dev/null || pip install -q onnxruntime >/dev/null
    mkdir -p originals; [ -f "originals/$name" ] || mega-get "$IN/$name" originals/ >/dev/null
    python3 worker/inpaint.py "originals/$name" "work/$req.job.json" "work/$req.mask.png" "work/$req"
    mega_up "work/$req.erase.png" "$STUDIO"; mega_up "work/$req.erase.json" "$STUDIO/jobs"
    mega-rm -f "$STUDIO/jobs/$req.mask.png" >/dev/null 2>&1 || true
    echo "  ✓ заплатка готова" ;;
  light)
    # «Выровнять свет»: скачки экспозиции и баланса белого телефона — замер по копии для монтажа (worker/light.py, ~10 с)
    req="$arg"; case "$req" in *[!A-Za-z0-9]*|"") echo "плохой номер задания" >&2; exit 2 ;; esac
    bash scripts/cloud.sh status >/dev/null
    mkdir -p work; mega-get "$STUDIO/jobs/$req.json" "work/$req.job.json" >/dev/null || { echo "задание не найдено в MEGA" >&2; exit 1; }
    f=$(python3 -c 'import json,sys;print(json.load(open(sys.argv[1]))["file"])' "work/$req.job.json")
    name=$(bash scripts/cloud.sh list | python3 worker/find.py "$f"); [ -n "$name" ] || { echo "в MEGA «$IN» нет такого файла" >&2; exit 1; }
    mask "$name"; mask "${name%.*}"; stem="${name%.*}"
    mega-get "$STUDIO/$stem.proxy.mp4" "work/$req.proxy.mp4" >/dev/null || { echo "копии для монтажа ещё нет" >&2; exit 1; }
    python3 worker/light.py "work/$req.proxy.mp4" "work/$req.light.json"
    mega_up "work/$req.light.json" "$STUDIO/jobs"; echo "  ✓ свет измерен" ;;
  motion)
    # стабилизация для клипа, подготовленного раньше: движение камеры по готовой копии (оригинал не нужен, ~1 мин)
    arg=$(bash scripts/cloud.sh list | python3 worker/find.py "$arg")
    [ -n "$arg" ] || { echo "в MEGA «$IN» нет такого файла" >&2; exit 1; }
    mask "$arg"; mask "${arg%.*}"
    stem="${arg%.*}"; mkdir -p work
    mega-get "$STUDIO/$stem.proxy.mp4" "work/$stem.proxy.mp4" >/dev/null || { echo "копии для монтажа ещё нет" >&2; exit 1; }
    python3 worker/motion.py "work/$stem.proxy.mp4" "work/$stem.motion.json"
    mega_up "work/$stem.motion.json" "$STUDIO" ;;
  export|export-prep)
    # export-prep — первая часть параллельной сборки (studio-worker.yml: prep → part ×K → final): проект и исходники из MEGA,
    # звук ролика, план частей; всё складывается в pack/ и уходит другим машинам артефактом GitHub (без MEGA).
    # $arg — номер задания: проект лежит в MEGA «$STUDIO/jobs/<номер>.json» (в GitHub не передаётся: репозиторий публичный).
    # «selftest» — проверка сборки без приложения: 2 секунды первого файла из IN, итог никуда не загружается.
    req="$arg"; mkdir -p work
    bash scripts/cloud.sh status >/dev/null
    if [ "$req" = selftest ]; then
      echo "Стабилизация на искусственных роликах (tests/stabbench.py):"; python3 tests/stabbench.py mid
      first=$(bash scripts/cloud.sh list | python3 worker/find.py "*"); [ -n "$first" ] || { echo "в «$IN» нет видео" >&2; exit 1; }
      mask "$first"; mask "${first%.*}"
      python3 - "$first" > work/project.json <<'PY'
import json, sys
print(json.dumps({"id": "selftest", "name": "selftest", "output": {"w": 2160, "h": 3840}, "clips": {"a": {"file": sys.argv[1]}},
                  "timeline": [{"clip": "a", "in": 1.0, "out": 2.0, "xfade": 0.3, "frame": {"scale": 1.2, "rot": 3}, "keys": [[0, 1.0, 0, 0, 0], [1.0, 1.6, 0.1, 0, 6]], "volume": 0.5, "stab": {"t0": 0.9, "fps": 30, "z": 1.05, "c": [[0.01, 0, 0.01, 0], [-0.01, 0.005, -0.01, 0], [0.005, -0.004, 0, 0.01]]}}, {"clip": "a", "in": 3.0, "out": 4.0, "grade": {"saturation": -0.6, "contrast": 0.3}, "map": [[0, 0], [0.5, 0.5], [1, 0.75]]}, {"clip": "a", "in": 4.0, "out": 4.3, "speed": 0.5, "smooth": True}, {"clip": "a", "in": 0.5, "out": 0.9, "reverse": True, "pitch": "natural", "interp": "blend"}, {"clip": "a", "in": 0.0, "out": 1.0, "speed": 2, "shutter": 180}, {"clip": "a", "in": 1.0, "out": 1.4, "freeze": 1.0}],
                  "grade": {"exposure": 0.2, "contrast": 0.2, "clarity": 0.3, "vignette": -0.3, "saturation": 0.1}, "audio": {"volume": 1},
                  "effects": [{"kind": "shake", "start": 0.1, "end": 0.9, "amount": 1}, {"kind": "leak", "start": 0.5, "end": 1.9}, {"kind": "flash", "start": 1.2, "end": 1.6}, {"kind": "grain", "start": 0, "end": 1.9, "amount": 0.7}, {"kind": "old", "start": 0, "end": 0.6}, {"kind": "vhs", "start": 0.6, "end": 1.2}, {"kind": "snow", "start": 0, "end": 1.9}, {"kind": "warm", "start": 1, "end": 1.9}, {"kind": "pulse", "start": 1, "end": 1.9}, {"kind": "glitch", "start": 0.2, "end": 0.7}, {"kind": "bw", "start": 0.7, "end": 1.3}, {"kind": "trail", "start": 1.1, "end": 1.9}, {"kind": "mirror", "start": 1.5, "end": 1.9}, {"kind": "flare", "start": 0, "end": 1.9}, {"kind": "vf", "start": 0, "end": 1.9}, {"kind": "hearts", "start": 0.5, "end": 1.9}, {"kind": "zshake", "start": 0.3, "end": 0.9}, {"kind": "lightning", "start": 0, "end": 1.5}, {"kind": "rays", "start": 0.2, "end": 1.9}, {"kind": "halftone", "start": 1.3, "end": 1.7}, {"kind": "kaleido", "start": 0.1, "end": 0.4}, {"kind": "hue", "start": 0.4, "end": 1.0}, {"kind": "tvoff", "start": 1.7, "end": 2.2}, {"kind": "fireworks", "start": 0.3, "end": 1.9}, {"kind": "photo", "start": 0, "end": 0.6}, {"kind": "strobe", "start": 0.5, "end": 1.5, "rate": 2}, {"kind": "sweep", "start": 1.0, "end": 1.9, "rate": 2}],
                  "overlays": [{"kind": "video", "blend": "screen", "clip": "a", "from": 1.5, "start": 0.3, "end": 1.6, "x": 0.3, "y": 0.6, "scale": 0.5}, {"kind": "video", "clip": "a", "from": 0.5, "start": 0.2, "end": 1.8, "x": 0.68, "y": 0.3, "scale": 0.45, "radius": 0.2, "in": "pop", "mask": {"shape": "ellipse", "w": 0.95, "h": 0.95, "feather": 0.1}, "keys": [{"t": 0.1, "scale": 0.45}, {"t": 1.4, "scale": 0.6, "x": 0.5}]}],
                  "subs": {"style": {"in": "letters", "hl": "fill", "glow": 0.4}, "masks": [{"shape": "ellipse", "w": 0.95, "h": 0.8, "feather": 0.1, "start": 0, "end": 1}], "clouds": [{"start": 0.2, "end": 1.8, "x": 0.5, "y": 0.72, "w": 0.9, "h": 0.2, "a": 0.6}], "lines": [{"start": 0.1, "end": 1.9, "keys": [{"t": 0, "y": 0.75}, {"t": 1.5, "y": 0.6}], "words": [{"text": "Проверка", "start": 0.1, "end": 0.9}, {"text": "субтитров", "start": 0.9, "end": 1.8}]}]}}, ensure_ascii=False))
PY
    else
      case "$req" in *[!A-Za-z0-9]*|"") echo "плохой номер задания" >&2; exit 2 ;; esac
      mega-get "$STUDIO/jobs/$req.json" work/project.in.json >/dev/null
      # имена файлов в проекте — «#хеш»: находим настоящие имена в IN
      bash scripts/cloud.sh list > work/list.jsonl
      python3 - work/project.in.json work/list.jsonl "$req" > work/project.json <<'PY'
import json, subprocess, sys
p = json.load(open(sys.argv[1])); lst = open(sys.argv[2]).read()
for k, c in p["clips"].items():
    name = subprocess.run([sys.executable, "worker/find.py", c["file"]], input=lst, capture_output=True, text=True).stdout.strip()
    if not name:
        sys.exit("в MEGA «Исходники» нет одного из оригиналов проекта")
    c["file"] = name
# свои шрифты субтитров — из MEGA «Для монтажа ПАК» (путь приходит из приложения; берём только оттуда)
import os
for i, f in enumerate((p.get("subs") or {}).get("fonts") or []):
    path = f.get("path", "")
    if not path.startswith("Для монтажа ПАК/") or ".." in path or os.path.splitext(path)[1].lower() not in (".ttf", ".otf"):
        continue
    os.makedirs("work/fonts", exist_ok=True)
    local = os.path.abspath(f"work/fonts/{i}{os.path.splitext(path)[1].lower()}")
    if subprocess.run(["mega-get", "/" + path, local], capture_output=True).returncode == 0 and os.path.exists(local):
        f["file"] = local
    else:
        print("свой шрифт не скачался — будет запасной", file=sys.stderr)
# картинки-наложения: с устройства (папка приложения) или из «Для монтажа ПАК»; берём только оттуда
for i, o in enumerate(p.get("overlays") or []):
    if o.get("kind") != "image":
        continue
    path = o.get("path", "")
    if not (path.startswith("Для монтажа ПАК/") or path.startswith("10 бит/.studio/media/")) or ".." in path:
        continue
    os.makedirs("work/ov", exist_ok=True)
    local = os.path.abspath(f"work/ov/{i}{os.path.splitext(path)[1].lower()}")
    if subprocess.run(["mega-get", "/" + path, local], capture_output=True).returncode == 0 and os.path.exists(local):
        o["file"] = local
    else:
        print("картинка-наложение не скачалась — её не будет в видео", file=sys.stderr)
# картинки графики сцены: по ключу из scene.paths, откуда и картинки-наложения
sc = p.get("scene") or {}
for i, (k, path) in enumerate((sc.get("paths") or {}).items()):
    if not (path.startswith("Для монтажа ПАК/") or path.startswith("10 бит/.studio/media/")) or ".." in path:
        continue
    os.makedirs("work/sc", exist_ok=True)
    local = os.path.abspath(f"work/sc/{i}{os.path.splitext(path)[1].lower()}")
    if subprocess.run(["mega-get", "/" + path, local], capture_output=True).returncode == 0 and os.path.exists(local):
        sc.setdefault("files", {})[k] = local
    else:
        print("картинка графики не скачалась — её не будет в видео", file=sys.stderr)
# картинки-фоны за масками на дорожке — так же, как картинки-наложения
for i, m in enumerate((p.get("subs") or {}).get("masks") or []):
    path = m.get("fillPath", "")
    if not path or not (path.startswith("Для монтажа ПАК/") or path.startswith("10 бит/.studio/media/")) or ".." in path:
        continue
    os.makedirs("work/mk", exist_ok=True)
    local = os.path.abspath(f"work/mk/{i}{os.path.splitext(path)[1].lower()}")
    if subprocess.run(["mega-get", "/" + path, local], capture_output=True).returncode == 0 and os.path.exists(local):
        m["fillFile"] = local
    else:
        print("картинка-фон маски не скачалась — будет цвет", file=sys.stderr)
# музыка и звуки: с устройства (папка приложения) или из «Для монтажа ПАК»; берём только оттуда
for i, x in enumerate(p.get("sounds") or []):
    path = x.get("path", "")
    if not (path.startswith("Для монтажа ПАК/") or path.startswith("10 бит/.studio/media/")) or ".." in path:
        continue
    os.makedirs("work/snd", exist_ok=True)
    local = os.path.abspath(f"work/snd/{i}{os.path.splitext(path)[1].lower()}")
    if subprocess.run(["mega-get", "/" + path, local], capture_output=True).returncode == 0 and os.path.exists(local):
        x["file"] = local
    else:
        print("звук не скачался — его не будет в видео", file=sys.stderr)
# LUT .cube цвета (ролика и клипов со своим цветом): из «Для монтажа ПАК» или папки приложения; не скачался — без LUT
luts = {}
for g in [p.get("grade") or {}] + [s.get("grade") or {} for s in p.get("timeline") or []]:
  for lut in (g.get("luts") if isinstance(g.get("luts"), list) else [g.get("lut") or {}]):   # стопка LUT (до 3) или старый один
    if not isinstance(lut, dict):
        continue
    path = lut.get("path", "")
    if not path or not (path.startswith("Для монтажа ПАК/") or path.startswith("10 бит/.studio/media/")) or ".." in path or not path.lower().endswith(".cube"):
        continue
    if path not in luts:
        os.makedirs("work/lut", exist_ok=True)
        local = os.path.abspath(f"work/lut/{len(luts)}.cube")
        ok = subprocess.run(["mega-get", "/" + path, local], capture_output=True).returncode == 0 and os.path.exists(local)
        luts[path] = local if ok else None
        if not ok:
            print("LUT не скачался — цвет без него", file=sys.stderr)
    if luts[path]:
        lut["file"] = luts[path]
# «Убрать предмет»: заплатки клипов (worker/inpaint.py) — из MEGA «.studio/<номер>.erase.png» рядом с оригиналами
for s in p.get("timeline") or []:
    for e in s.get("erase") or []:
        f = e.get("file") or ""
        if f and all(ch.isalnum() or ch in "._" for ch in f) and not os.path.exists(f"originals/{f}"):
            os.makedirs("originals", exist_ok=True)
            if subprocess.run(["mega-get", f"/{os.environ['STUDIO']}/{f}", f"originals/{f}"], capture_output=True).returncode:
                print("заплатка «Убрать предмет» не скачалась — предмет останется", file=sys.stderr)
# «за человеком»: маски человека для клипов (worker/person.py) — из MEGA «.studio/<имя>.person.pm»
# (и для «Вырезать человека» — графика style.cut, и «Размыть фон» — клип pbg)
if any(o.get("behind") for o in p.get("overlays") or []) or any((not e.get("parent") and (e.get("style") or {}).get("behind")) or (e.get("style") or {}).get("cut") for e in (p.get("scene") or {}).get("elements") or []) or any(f.get("only") for f in p.get("effects") or []) or any(s.get("pbg") or s.get("erase") for s in p.get("timeline") or []):
    os.makedirs("originals", exist_ok=True)
    for k, c in p["clips"].items():
        st = os.path.splitext(c["file"])[0]
        local = os.path.abspath(f"originals/{st}.person.pm")
        if os.path.exists(local) or subprocess.run(["mega-get", f"/{os.environ['STUDIO']}/{st}.person.pm", local], capture_output=True).returncode == 0 and os.path.exists(local):
            c["person"] = f"{st}.person.pm"
        else:
            print("маска человека для одного клипа не найдена — «за человеком» там будет обычным наложением", file=sys.stderr)
p["id"] = sys.argv[3]
print(json.dumps(p, ensure_ascii=False))
PY
    fi
    name=$(python3 -c 'import json,sys;p=json.load(open(sys.argv[1]));print((p.get("name") or p.get("id") or "edit").replace("/","-"))' work/project.json)
    mask "$name"
    files=$(python3 -c 'import json,sys;p=json.load(open(sys.argv[1]));u={s["clip"] for s in p["timeline"]}|{o["clip"] for o in p.get("overlays") or [] if o.get("kind")=="video"}|{v["media"] for v in (p.get("scene") or {}).get("videos") or [] if v.get("media") in p["clips"]};print("\n".join(p["clips"][k]["file"] for k in u))' work/project.json)
    while IFS= read -r f; do mask "$f"; mask "${f%.*}"; ANY_SOURCE=1 bash scripts/cloud.sh pull "$f" </dev/null; [ -f "originals/$f" ] || { echo "оригинал не скачался" >&2; exit 1; }; done <<< "$files"
    if [ "$job" = export-prep ]; then
      if [ "$req" = selftest ]; then echo "Кодирование на настоящем видео (качество и скорость):"; bash tests/encbench.sh "originals/$first" 1 || true; fi
      python3 render.py work/project.json --audio work/audio.wav
      # замер голоса («Авто»/«Монтаж»: что услышали в записи и какую обработку выбрали) — числа, без речи — рядом с заданием в MEGA
      if [ -f work/audio.voice.json ] && [ "$req" != selftest ]; then cp work/audio.voice.json "work/$req.voice.json"; mega-rm -f "$STUDIO/jobs/$req.voice.json" >/dev/null 2>&1 || true; mega-put "work/$req.voice.json" "$STUDIO/jobs/" >/dev/null 2>&1 || true; fi
      # частей: примерно по 45 кадров на машину (≈20–30 с счёта), не больше 20 (столько машин GitHub даёт сразу бесплатно); пробная сборка — 3
      read -r frames fps < <(python3 -c 'import json,subprocess,sys;d=json.loads(subprocess.run([sys.executable,"render.py",sys.argv[1],"--plan"],capture_output=True,text=True,check=True).stdout);print(d["frames"],d["fps"])' work/project.json)
      k=$(( (frames + 44) / 45 )); [ "$k" -lt 1 ] && k=1; [ "$k" -gt 20 ] && k=20; [ "$req" = selftest ] && k=3
      echo "кадров $frames ($fps к/с) → частей $k"
      echo "n=$k" >> "$GITHUB_OUTPUT"; echo "parts=$(python3 -c "import json;print(json.dumps(list(range($k))))")" >> "$GITHUB_OUTPUT"
      echo "$req" > work/req.txt
      # каждой части — только её куски оригиналов (worker/slice.py, без перекодирования); склейке — проект, звук и план
      python3 worker/slice.py work/project.json "$k" pack
      for d in pack/*/work; do for x in fonts ov sc mk lut; do [ -d "work/$x" ] && cp -r "work/$x" "$d/"; done; done   # свои шрифты, картинки-наложения, картинки графики и фона масок
      python3 - work/project.json > work/plan.json <<'PY'
import json, sys, render
p = json.load(open(sys.argv[1])); n, fps = render.plan(p)
w, h = render.output_size(p, render.probe(render.clip_path(p["clips"][p["timeline"][0]["clip"]])))
print(json.dumps({"frames": n, "fps": [fps.numerator, fps.denominator], "w": w, "h": h}))
PY
      mkdir -p pack/final; mv work pack/final/; rm -rf originals
      exit 0
    fi
    # ход сборки → MEGA (приложение показывает проценты)
    if [ "$req" != selftest ]; then
      ( while sleep 30; do
          p="work/$req/progress.json"; [ -f "$p" ] || continue
          cp "$p" "work/$req.progress.json"; mega-rm -f "$STUDIO/jobs/$req.progress.json" >/dev/null 2>&1 || true
          mega-put "work/$req.progress.json" "$STUDIO/jobs/" >/dev/null 2>&1 || true
        done ) & watcher=$!
      trap 'kill $watcher 2>/dev/null || true' EXIT
    fi
    python3 render.py work/project.json --out "work/$name-10bit.mov"
    if [ "$req" = selftest ]; then echo "  ✓ проверка сборки прошла: $(cat work/selftest/progress.json)"; exit 0; fi
    kill $watcher 2>/dev/null || true
    # куда: «mega» — в папку «10 бит» (как раньше); «device» — во временную папку, приложение само скачает на устройство
    # и удалит копию; «both» — в «10 бит», и приложение тоже скачает
    deliver=$(python3 -c 'import json,sys;print(json.load(open(sys.argv[1])).get("deliver") or "mega")' work/project.json)
    if [ "$deliver" = device ]; then
      tmp="$STUDIO/out"; mega-mkdir -p "$tmp" 2>/dev/null || true
      # забытые копии старше 3 дней — убрать
      mega-find "$tmp" --mtime=+3d 2>/dev/null | while IFS= read -r old; do [ -n "$old" ] && mega-rm -f "$old" >/dev/null 2>&1; done || true
      mv "work/$name-10bit.mov" "work/$req.mov"; size=$(stat -c %s "work/$req.mov")
      echo "загрузка для устройства: $((size / 1000000)) МБ"
      mega-put "work/$req.mov" "$tmp/" >/dev/null
      remote=$(mega-ls -l "$tmp" | awk -v n="$req.mov" 'index($0, n) {print $3}' | head -1)
      [ "$remote" = "$size" ] && echo "  ✓ готово, приложение скачает его на устройство" || { echo "  ✗ размер не совпал" >&2; exit 1; }
    else
      bash scripts/cloud.sh put "work/$name-10bit.mov"
    fi
    mega-rm -f "$STUDIO/jobs/$req.json" "$STUDIO/jobs/$req.progress.json" >/dev/null 2>&1 || true ;;
  export-part)
    # часть i/K ролика (кадры поровну), без звука — x265 с той же настройкой, что и целиком
    mv pack/originals pack/work . ; mkdir -p parts
    i="${arg%/*}"
    t0=$SECONDS
    python3 render.py work/project.json --part "$arg" --preset "${X265_PRESET:-ultrafast}" --crf "${X265_CRF:-8}" --out "parts/part_$(printf %03d "$i").mov"
    echo "часть $arg: $((SECONDS - t0)) с счёта" ;;
  export-final)
    # склейка частей без перекодирования + звук; проверка; доставка (как раньше)
    req="$arg"; mv pack/work . ; mkdir -p work
    name=$(python3 -c 'import json,sys;p=json.load(open(sys.argv[1]));print((p.get("name") or p.get("id") or "edit").replace("/","-"))' work/project.json)
    mask "$name"
    ls parts/part_*.mov | sort | sed "s|^|file '$PWD/|; s|\$|'|" > work/parts.txt
    echo "частей: $(wc -l < work/parts.txt)"
    ffmpeg -v error -y -f concat -safe 0 -i work/parts.txt -i work/audio.wav -map 0:v -map 1:a -c:v copy -tag:v hvc1 \
      -c:a aac -b:a 320k -movflags +faststart "work/$name-10bit.mov"
    python3 - "work/$name-10bit.mov" work/project.json <<'PY'
import json, sys, render
q = json.load(open("work/plan.json"))   # оригиналов у склейки нет — план посчитан при подготовке
rep = render.verify(sys.argv[1], q["w"], q["h"], q["frames"] * q["fps"][1] / q["fps"][0])
sys.exit(0 if rep["ok"] else 1)
PY
    if [ "$req" = selftest ]; then echo "  ✓ проверка сборки прошла (части + склейка)"; exit 0; fi
    bash scripts/cloud.sh status >/dev/null
    deliver=$(python3 -c 'import json,sys;print(json.load(open(sys.argv[1])).get("deliver") or "mega")' work/project.json)
    if [ "$deliver" = device ]; then
      tmp="$STUDIO/out"; mega-mkdir -p "$tmp" 2>/dev/null || true
      mega-find "$tmp" --mtime=+3d 2>/dev/null | while IFS= read -r old; do [ -n "$old" ] && mega-rm -f "$old" >/dev/null 2>&1; done || true
      mv "work/$name-10bit.mov" "work/$req.mov"; size=$(stat -c %s "work/$req.mov")
      echo "загрузка для устройства: $((size / 1000000)) МБ"
      mega-put "work/$req.mov" "$tmp/" >/dev/null
      remote=$(mega-ls -l "$tmp" | awk -v n="$req.mov" 'index($0, n) {print $3}' | head -1)
      [ "$remote" = "$size" ] && echo "  ✓ готово, приложение скачает его на устройство" || { echo "  ✗ размер не совпал" >&2; exit 1; }
    else
      bash scripts/cloud.sh put "work/$name-10bit.mov"
    fi
    mega-rm -f "$STUDIO/jobs/$req.json" "$STUDIO/jobs/$req.progress.json" >/dev/null 2>&1 || true ;;
  *) sed -n 2,6p "$0"; exit 2 ;;
esac
