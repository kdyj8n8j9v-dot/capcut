# Проект монтажной программы — формат и мост с чатом Claude

Зачем мост: каждая правка в чате тратит токены, а правка в приложении — нет. Поэтому чат собирает монтаж, владелец
доводит его в приложении сам.

**Главное правило для чата: ничего не класть и не забирать самому.** Только по прямой команде владельца:
«загрузи в монтажную программу» → `put` / `push`; «вытяни из монтажной программы» → `get`. Без команды — ничего.

Две папки в MEGA, чтобы никто никого не затирал:

| Папка | Кто пишет | Кто читает |
|---|---|---|
| `/10 бит/.studio/from-chat/<id>.json` | чат (по команде) | приложение — только читает, не меняет и не удаляет |
| `/10 бит/.studio/projects/<id>.json` | приложение — само, версия владельца | чат — только по команде, через `get` |

- Чат положил проект → у владельца он появляется на главном экране с пометкой «новое из чата „Монтаж“»; открытый
  проект обновляется примерно за полминуты (если владелец в это время правил сам — приложение спросит).
- Владелец удалил проект в приложении → файл чата в `from-chat` остаётся.
- `get` отдаёт версию владельца, если она есть; иначе — версию чата. Побеждает больший `updated` (миллисекунды).

## Команды (из этого репозитория, нужны MEGAcmd и MEGA_EMAIL / MEGA_PASSWORD в окружении)

```
python3 scripts/project.py list                 # что лежит в обеих папках и чья это версия
python3 scripts/project.py get <id|название>    # версия владельца из приложения — только по его команде
python3 scripts/project.py put spec.json        # собрать проект из короткого описания и положить
python3 scripts/project.py push project.json    # положить готовый проект (после get и правки)
```

Оригиналы должны лежать в MEGA «/Исходники». Чтобы у владельца было превью, для каждого файла один раз нужен
`prepare` (workflow `studio-worker`, вход `file` = имя файла) — он делает копию 1080p и слова речи в `/10 бит/.studio`.

## Короткое описание для `put`

```json
{
  "name": "Название ролика",
  "format": "9:16",
  "clips": [
    { "file": "имя оригинала.mov", "in": 12.4, "out": 18.9 },
    { "file": "имя оригинала.mov", "in": 31.0, "out": 40.2, "frame": { "scale": 1.2, "x": 0, "y": -0.05, "rot": 0 },
      "mask": { "shape": "ellipse", "w": 0.8, "h": 0.5, "feather": 0.1 } }
  ],
  "grade": { "exposure": 0.1, "contrast": 0.15, "saturation": 0.05 },
  "volume": 1,
  "subs": { "font": "Montserrat", "hl": "color", "hlColor": "#ffd60a", "in": "pop", "maxChars": 16 },
  "clouds": [ { "start": 0, "end": 6.5, "x": 0.5, "y": 0.72, "w": 0.8, "h": 0.16, "a": 0.6 } ]
}
```

- `format`: `9:16` (2160×3840), `16:9`, `1:1`, `4:5`. `in`/`out` — секунды в исходнике. Клипы идут подряд.
- `frame`: `scale` (1 = заполнить кадр), `x`/`y` — сдвиг в долях кадра, `rot` — градусы. Математика — `grade.py`.
- `grade`: ползунки −1…1, имена как в `grade.py` (`exposure`, `brightness`, `contrast`, `highlights`, `shadows`, `whites`,
  `blacks`, `temp`, `tint`, `saturation`, `vibrance`, `sharpness`, `clarity`, `vignette`, `skin_*`, `hsl`). Цвет общий на ролик.
- `subs`: `true` или настройки стиля (все ключи и значения по умолчанию — `SUB_DEFAULT` в `app/js/subs.mjs`;
  готовые наборы — `PRESETS` там же). Слова берутся из транскрипта файла в MEGA.
- `mask`: `shape` — `rect` | `ellipse` | `band` | `line`; `x`,`y`,`w`,`h` — доли кадра; `rot`, `feather`, `round`, `invert`.
- `clouds`: мягкое затемнение под текст; время в секундах ролика.

## Полный проект (то, что отдаёт `get`)

```
id, name, created, updated, by ("app" | "claude"), format, volume, duration
media:  { <ключ>: { name, dur, w, h } }            ключ = первые 16 знаков sha256 имени файла (NFC)
clips:  [ { id, media: <ключ>, in, out, speed? (0,25–4), curve?, frame?, keys?, mask?, tr?, grade?, look?,
            volume? (0–2, громкость клипа), mute?, smooth? (плавное слоумо: сборщик дорисует кадры оптическим потоком),
            stab? ("auto" | "low" | "mid" | "high" | "lock" | "center" (только по точке) — стабилизация; stabCrop? (обрезка не больше: 1.06 | 1.1 | 1.15 | 1.25 | 1.4, по умолчанию 1.15); stabMode? ("tr" — только сдвиг); stabFill? (true — края дорисовываются размытым отражением; в задании stab.fill = 1); track? {req, x, y, t, size} — по выбранной точке, след — «jobs/<req>.track.json» (v 2: p, ok, corners, uniq); движение камеры — файл «<имя>.motion.json» рядом с копией в «.studio»: v 2 — m [[dx, dy, da, ds]…], q (надёжность кадра 0…1), cuts (кадры склеек)) } ]
voice:  { rumble, denoise, deess, mud, body, pres, air, comp, leveler, dehum, lufs }   обработка голоса (render.py audio_chain)
grade:  { … }
words:  { <ключ>: [ { text, start, end, em?, br?, nb?, rb?, ls?, ws?, rs? } ] }   слова во времени исходника (подробно — ниже)
subs:   { on, style, styles? }   style — общий стиль (SUB_DEFAULT в app/js/subs.mjs); styles — [{ name, style }] стили проекта
clouds: [ { id, start, end, x, y, w, h, a, soft, color, fade } ]   (подробно — ниже)
overlays: [ { id, kind: "image"|"video", image?|media?, from? (видео: секунда в исходнике), start, end, layer,
              x, y (центр, доли кадра), scale (ширина в долях кадра), rot, opacity, radius, flip,
              in, inDur, out, outDur, loop, mask?, keys?, blend? } ]   варианты анимаций — OV_IN / OV_OUT / OV_LOOP в app/js/overlays.mjs;
              blend — режим смешивания (screen, add, lighten, multiply, darken, overlay, difference; BLENDS в app/js/effects.mjs)
effects:  [ { id, kind, start, end, amount, rate? } ]   rate — «Частота»: ритм ×rate, разовые — повторов   эффекты (flash, strobe, kin, vhs, old, snow… — EFFECTS в app/js/effects.mjs)
texts:    [ { id, text (\n — новая строка), start, end, layer, style } ]   титры; style — как у субтитров (SUB_DEFAULT, TEXT_DEFAULT)
sounds:   [ { id, audio: <ключ>, from, start, end, layer, volume, fadeIn, fadeOut, duck } ]   музыка и звуки
audios:   { <ключ>: { name, dur, path } }           path — файл в MEGA, как у картинок
images:   { <ключ>: { name, w, h, path } }          path — файл в MEGA («Для монтажа ПАК/…» или «10 бит/.studio/media/…»)
```

Строки субтитров не хранятся — приложение собирает их из `words` и клипов на лету (`buildLines` в `app/js/subs.mjs`),
поэтому резка и перестановка клипов субтитры не ломают. Текст речи — личные данные владельца: в журналы и в git не писать.

## Субтитры подробно (слова `words`)

Строка (один субтитр на экране) собирается из подряд идущих слов клипа. Всё «своё» хранится у слов:

| поле | у какого слова | что значит |
|---|---|---|
| `em` | любого | ключевое слово (цвет `emColor`, чуть крупнее) |
| `br` | последнего в строке | после него — новый субтитр |
| `nb` | любого | после него строку не рвать (паузы, длина, точка не делят). У последнего слова клипа — строка продолжается в следующем клипе (через склейку, по времени ролика) |
| `rb` | последнего в ряду | после него — **новый ряд внутри того же субтитра** (не новый субтитр) |
| `ls` | первого в строке | свои настройки строки: любые ключи стиля + `layer` (0–7, этаж на дорожке; не 0 — строка «заморожена»), `mv` (сдвиг всей строки, с), `ds` (сдвиг начала, с), `de` (продлить конец, с). Строка с `ls` всегда начинается заново |
| `rs` | первого в ряду (после `rb`) | стиль ряда: шрифт, размер, цвет, анимация… (то, чего нет, — как у строки) |
| `ws` | любого | стиль одного слова: `color`, `color2`, `size`, `font`, `italic`, `strokeColor` |

Ряды (`rb`): ряды стоят друг над другом; по умолчанию нижний ряд стоит там же, где обычный субтитр, верхние растут вверх
(`anchor: "bottom"`; `"center"` — блок по центру `y`). `rowGap` — межрядье (доля размера шрифта), `rowsAt: "speech"` — ряд
появляется, когда звучит его первое слово (`"together"` — все сразу). Облако стиля (`cloud`) — одно на весь блок.
Пример «мелко сверху + ключевое слово крупно снизу»: `…, {text:"очень", rb:true}, {text:"ВАЖНО", rs:{size:0.14, color:"#ffd60a", font:"Oswald", in:"squash", inDur:0.75, loop:"pulse1"}}`.

Ключи стиля (все — `SUB_DEFAULT`): `font, size` (доля ширины кадра), `x, y` (центр, доли кадра), `rot, align, ls, ws, lh, sx, sy, wrap,
italic, case ("none"|"upper"|"lower"), punct, maxChars, shift, color, color2, opacity, stroke, strokeColor, shadow, shadowColor,
shadowBlur, glow, glowColor, bg, bgColor, bgRadius, bgPad, cloud, cloudColor, cloudSize, cloudTall, cloudSoft, hl, hlColor, reveal, dim,
emColor, in, inDur, inEase, inDist, out, outDur, outEase, loop, wordIn, wordInDur, wordInDist, rowGap, anchor, rowsAt`.
- `in` — `ANIM_IN` (в т.ч. `squash` — «сплющено-растянуто»: высота 0,6→1, ширина 1,15→1 с проявлением); `inDist` — дистанция
  у «Снизу/Сверху/Слева/Справа/Падение» (1 — 0,8 высоты буквы; 0,25 — подъём на ~0,2 буквы).
- `loop` — `ANIM_LOOP` (в т.ч. `pulse1` — один пульс ×1,05 сразу после появления).
- `wordIn` — каждое слово появляется само в миг, когда звучит (`WORD_IN`: fade, up, down, pop, zoom, squash, left, right), за
  `wordInDur` с, подъём/сдвиг на `wordInDist` × размер шрифта.

## Облака (`clouds`)

Мягкий овал-затемнение под текстом, отдельный объект ролика: `start, end` — секунды ролика; `x, y` — центр (доли кадра);
`w, h` — размер (доли ширины/высоты кадра); `a` — плотность 0…1; `soft` — мягкость края; `color`; `fade` — проявление и
затухание, с. Облако, привязанное к ряду субтитров, — это `cloud` в стиле субтитра (у блока из рядов — одно на весь блок).

## Ключевые кадры

Кадр клипа `clip.keys` [{ src — секунда исходника, scale, x, y, rot, curve? }], наложения и текст — `obj.keys` [{ t — секунды от
начала объекта, …, curve? }]. Между ключами — одна плавная кривая через все ключи (монотонный сплайн: не замирает на каждом
ключе; останавливается только где движение меняет направление и в крайних ключах). `curve` у ключа — кривая до следующего:
`"smooth"` (по умолчанию), `"linear"`, `"hold"` (скачком).
