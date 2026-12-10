#!/usr/bin/env python3
"""Проекты монтажной программы в MEGA — мост между чатом Claude и приложением владельца.

ГЛАВНОЕ ПРАВИЛО: ничего не класть и не забирать самому. Только когда владелец прямо сказал
«загрузи в монтажную программу» (put / push) или «вытяни из монтажной программы» (get).
Смысл моста — владелец правит монтаж в приложении сам, не тратя токены чата.

Две папки в MEGA, чтобы никто никого не затирал:
  <OUT>/.studio/from-chat/<id>.json  сюда кладёт чат; приложение только читает (не меняет и не удаляет)
  <OUT>/.studio/projects/<id>.json   сюда приложение само сохраняет версию владельца; чат её только читает

    python3 scripts/project.py list                 что лежит в обеих папках: id, название, чья версия, когда
    python3 scripts/project.py get <id|название>    версия владельца из приложения (JSON в stdout); нет её — версия чата
    python3 scripts/project.py put <spec.json>      собрать проект из короткого описания и положить владельцу
    python3 scripts/project.py push <project.json>  положить готовый проект как есть (после get и правки)
    python3 scripts/project.py check <project.json> проверить графику сцены: что программа нарисует, что упростит, чего не умеет
                                                    (без MEGA; тот же код, что в приложении; put/push проверяют сами)

Положенный проект появляется у владельца на главном экране («новое из чата „Монтаж“»); открытый — обновляется
примерно за полминуты (приложение спросит, если владелец в это время правил сам).
Короткое описание (spec) — см. docs/PROJECT-FORMAT.md. Нужны MEGAcmd и вход (MEGA_EMAIL / MEGA_PASSWORD в окружении):
вход делает «bash scripts/cloud.sh status». Имена роликов и текст речи в журнал не печатаются.
"""
import hashlib
import json
import re
import os
import subprocess
import sys
import tempfile
import time
import unicodedata
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CONF = dict(l.strip().split("=", 1) for l in (ROOT / "cloud.conf").read_text().splitlines() if "=" in l and not l.startswith("#"))
IN, OUT = CONF["IN"].strip('"'), CONF["OUT"].strip('"')
STUDIO, PROJECTS, INBOX = f"{OUT}/.studio", f"{OUT}/.studio/projects", f"{OUT}/.studio/from-chat"
FORMATS = {"9:16", "16:9", "1:1", "4:5"}


def sh(*cmd, check=True):
    return subprocess.run(cmd, capture_output=True, text=True, check=check).stdout


def login():
    subprocess.run(["bash", str(ROOT / "scripts" / "cloud.sh"), "status"], capture_output=True, check=True)


def key_of(name):
    """Ключ файла в приложении: первые 16 знаков sha256 имени (как в worker/find.py)."""
    return hashlib.sha256(unicodedata.normalize("NFC", name).encode()).hexdigest()[:16]


def fetch(remote, suffix=""):
    """Скачать файл из MEGA во временную папку; None, если его нет."""
    d = tempfile.mkdtemp()
    if subprocess.run(["mega-get", remote, d + "/"], capture_output=True).returncode != 0:
        return None
    files = list(Path(d).iterdir())
    return files[0] if files else None


LS_LINE = re.compile(r"(\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2})\S*\s+(.+?)\s+<?(H:[^>\s]+)>?\s*$")


def newest_files(folder):
    """{имя: путь для mega-get} — по одному на имя, самый свежий. В MEGA могут лежать одноимённые копии
    (раньше приложение не всегда удаляло старую): тогда берём по номеру (H:…) копию с самой поздней датой."""
    out = sh("mega-ls", "-l", "--show-handles", "--time-format=ISO6081_WITH_TIME", folder, check=False)
    best = {}
    for line in out.splitlines():
        m = LS_LINE.search(line.strip())
        if m and m.group(2).endswith(".json"):
            when, name, h = m.groups()
            if name not in best or when > best[name][0]:
                best[name] = (when, h)
    if best:
        return {name: h for name, (when, h) in best.items()}
    # запасной путь: простой список имён (одинаковые — один раз)
    return {n: f"{folder}/{n}" for n in dict.fromkeys(l.strip() for l in sh("mega-ls", folder, check=False).splitlines()) if n.endswith(".json")}


def remote_projects():
    """Проекты из обеих папок; у каждого поле _src: «владелец» (папка приложения) или «чат»."""
    out = []
    for folder, src in ((PROJECTS, "владелец"), (INBOX, "чат")):
        for name, remote in newest_files(folder).items():
            f = fetch(remote)
            if f:
                try:
                    out.append({**json.loads(f.read_text()), "_src": src})
                except ValueError:
                    pass
    return out


def find(query):
    ps = remote_projects()
    q = unicodedata.normalize("NFC", query).casefold()
    hit = [p for p in ps if p.get("id") == query] or [p for p in ps if unicodedata.normalize("NFC", p.get("name", "")).casefold() == q] \
        or [p for p in ps if q in unicodedata.normalize("NFC", p.get("name", "")).casefold()]
    # версия владельца важнее версии чата: «вытяни из монтажной программы» = то, что он сделал сам
    return max(hit, key=lambda p: (p["_src"] == "владелец", p.get("updated", 0))) if hit else None


def probe(path):
    s = json.loads(sh("ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries",
                      "stream=width,height:stream_side_data=rotation:format=duration", "-of", "json", str(path)))
    st = s["streams"][0]
    w, h = st["width"], st["height"]
    rot = next((int(sd.get("rotation", 0) or 0) for sd in st.get("side_data_list", []) or [] if "rotation" in sd), 0)
    if abs(rot) in (90, 270):
        w, h = h, w
    return {"dur": round(float(s["format"]["duration"]), 3), "w": w, "h": h}


def media_info(name, given):
    """Длительность и размер кадра: из описания, из локального оригинала или из копии для превью в MEGA."""
    if given.get("dur"):
        return {"dur": float(given["dur"]), "w": int(given.get("w", 1920)), "h": int(given.get("h", 1080))}
    local = ROOT / "originals" / name
    if local.exists():
        return probe(local)
    proxy = fetch(f"{STUDIO}/{Path(name).stem}.proxy.mp4")
    if proxy:
        return probe(proxy)
    sys.exit("нет ни оригинала рядом, ни копии для превью в MEGA: сначала prepare (studio-worker) или укажите dur/w/h в описании")


def build(spec):
    """Короткое описание → проект в формате приложения."""
    if spec.get("format", "9:16") not in FORMATS:
        sys.exit("format: одно из " + ", ".join(sorted(FORMATS)))
    now = int(time.time() * 1000)
    uid = lambda i: f"c{now:x}{i:02d}"
    p = {"id": spec.get("id") or f"m{now:x}", "name": spec.get("name") or "Монтаж", "created": now, "updated": now, "by": "claude",
         "format": spec.get("format", "9:16"), "clips": [], "media": {}, "grade": spec.get("grade") or {}, "volume": spec.get("volume", 1),
         "words": {}, "clouds": []}
    for i, c in enumerate(spec["clips"]):
        name = unicodedata.normalize("NFC", c["file"])
        k = key_of(name)
        if k not in p["media"]:
            p["media"][k] = {"name": name, **media_info(name, c)}
        m = p["media"][k]
        clip = {"id": c.get("id") or uid(i), "media": k, "in": float(c.get("in", 0)), "out": float(c.get("out", m["dur"]))}
        if not 0 <= clip["in"] < clip["out"] <= m["dur"] + 0.05:
            sys.exit(f"клип {i + 1}: in/out вне файла (длительность {m['dur']} с)")
        for extra in ("frame", "mask"):
            if c.get(extra):
                clip[extra] = c[extra]
        p["clips"].append(clip)
    if spec.get("subs"):
        for k, m in p["media"].items():
            t = fetch(f"{STUDIO}/{Path(m['name']).stem}.transcript.json")
            if t:
                p["words"][k] = [{"text": w["text"], "start": w["start"], "end": w["end"]} for w in json.loads(t.read_text()).get("words", [])]
        p["subs"] = {"on": True, "style": spec["subs"] if isinstance(spec["subs"], dict) else {}}
    for i, c in enumerate(spec.get("clouds") or []):
        p["clouds"].append({"id": f"k{now:x}{i:02d}", **c})
    for k in ("voice", "sounds", "audios", "images", "markers", "texts", "overlays"):   # остальное — как есть (формат приложения)
        if spec.get(k):
            p[k] = spec[k]
    if spec.get("scene"):   # графика: слово можно указать именем файла — переводится в ключ медиа
        names = {m["name"]: k for k, m in p["media"].items()}
        def fix(o):
            if isinstance(o, dict):
                if isinstance(o.get("w"), list) and o["w"] and o["w"][0] not in p["media"]:
                    o["w"][0] = names.get(unicodedata.normalize("NFC", o["w"][0]), o["w"][0])
                for v in o.values():
                    fix(v)
            elif isinstance(o, list):
                for v in o:
                    fix(v)
        p["scene"] = json.loads(json.dumps(spec["scene"]))
        fix(p["scene"])
    p["duration"] = round(sum(c["out"] - c["in"] for c in p["clips"]), 3)
    return p


def check(p):
    """Графика сцены: что нарисуется, что упростится, чего программа не умеет (node scripts/scenecheck.mjs)."""
    if not (p.get("scene") or {}).get("elements"):
        return
    d = Path(tempfile.mkdtemp()) / "p.json"
    d.write_text(json.dumps(p, ensure_ascii=False))
    r = subprocess.run(["node", str(ROOT / "scripts" / "scenecheck.mjs"), str(d)], capture_output=True, text=True)
    print(r.stdout.strip() if r.returncode == 0 else "проверка сцены не запустилась (нужен node)", file=sys.stderr)


def upload(p):
    p["updated"] = int(time.time() * 1000)
    p["by"] = "claude"
    d = Path(tempfile.mkdtemp()) / f"{p['id']}.json"
    d.write_text(json.dumps(p, ensure_ascii=False))
    p.pop("_src", None)
    d.write_text(json.dumps(p, ensure_ascii=False))
    subprocess.run(["mega-mkdir", "-p", INBOX], capture_output=True)
    subprocess.run(["mega-rm", "-f", f"{INBOX}/{d.name}"], capture_output=True)
    subprocess.run(["mega-put", str(d), INBOX + "/"], capture_output=True, check=True)
    print(f"проект {p['id']} в облаке: клипов {len(p['clips'])}, длительность {p.get('duration', 0)} с — появится в приложении за полминуты")


def main():
    if len(sys.argv) < 2 or sys.argv[1] not in ("list", "get", "put", "push", "check"):
        print(__doc__)
        return 2
    cmd = sys.argv[1]
    if cmd == "check":
        check(json.loads(Path(sys.argv[2]).read_text()))
        return 0
    login()
    if cmd == "list":
        for p in sorted(remote_projects(), key=lambda p: -p.get("updated", 0)):
            who = "версия владельца (приложение)" if p["_src"] == "владелец" else "версия чата"
            print(f"{p['id']}\t{p.get('name', '')}\t{who}\t{time.strftime('%Y-%m-%d %H:%M', time.localtime(p.get('updated', 0) / 1000))}")
    elif cmd == "get":
        p = find(sys.argv[2])
        if not p:
            sys.exit("такого проекта в облаке нет")
        p.pop("thumb", None)
        print(f"# {'версия владельца из приложения' if p.pop('_src') == 'владелец' else 'версия чата (владелец её в приложении не сохранял)'}", file=sys.stderr)
        print(json.dumps(p, ensure_ascii=False, indent=1))
    elif cmd == "put":
        p = build(json.loads(Path(sys.argv[2]).read_text()))
        check(p)
        upload(p)
    else:
        p = json.loads(Path(sys.argv[2]).read_text())
        check(p)
        upload(p)
    return 0


if __name__ == "__main__":
    sys.exit(main())
