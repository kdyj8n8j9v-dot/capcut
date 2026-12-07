# Сейчас (монтажная программа) — обновлено 2026-12-07 (вечер)
Коротко, до 30 строк. Обновлять в конце каждой большой задачи и коммитить.
- План — `docs/STUDIO-PLAN.md`, формат проекта — `docs/PROJECT-FORMAT.md`. Репозиторий публичный: имена роликов и речь в журнал Actions не писать.
- Автопроверка: `bash tests/run.sh` (Chromium, `tests/fake.js`, iPad и iPhone). Плавность: `node tests/realplay.mjs копия.mp4`. Анимации: `node tests/sheet.mjs`.
- Экспорт: проект → MEGA «/10 бит/.studio/jobs/<номер>.json», в GitHub — номер, файлы — «#<sha256>». `req=selftest` — проверка сборки. Программы сборщика — из кэша GitHub (`~/tools`). «В MEGA / На устройство / Туда и туда». Сборка по частям (12-07): prep → до 16 «часть N» параллельно (render.py `--part i/K`, ~90 кадров, x265 fast — на настоящем 4K −0,04 дБ к medium, в 2,3 раза быстрее; свой цвет — numba `lut.py`) → final (склейка без перекодирования + звук). Было 30 с ролика ≈ 1 ч 15 мин.
- Один код рисования для превью и сборщика (`worker/subs.mjs`): `subs.mjs` (субтитры, титры `P.texts`, облака, маски, переходы `clip.tr`),
  `overlays.mjs` (`P.overlays`, `P.images`), `effects.mjs`. Панель субтитров `subsui.js`, шрифты из ПАК (`fonts.js`), строки/слово (`ls`, `ws`).
- Звук: `P.sounds`/`P.audios` (`mix_sounds`, приглушение под голос), голос `P.voice` (`audio_chain`). Звук видео-наложений не идёт.
- Скорость: `clip.speed`, кривые `clip.curve` (`speed.mjs`; в задание — `map`; render.py `curve_frames`), свои шаблоны `settings.myCurves`.
- Воспроизведение (`tick`): видео со звуком главное и при воспроизведении НЕ перематывается; часы плавные (шаг × скорость) с мягкой
  подправкой по rVFC `mediaTime`; скорость видео меняется ≤3 раз/с при расхождении >12 %; дорожка едет через `transform` (`tlMove`);
  видео настоящего размера под холстом (`sizeVids`); лёгкая копия 30 к/с заменяет 4K (`swapLight`). WebCodecs (`fastplay.mjs`) выключен
  (на iPad 1 к/с). «Настройки» → «Замер плавности» (`.hud`). Полный экран — `setFull`. Замер iPad 11-19: время стояло 1 раз/с. Замер кадра: `tests/perf.mjs`.
- Интерфейс (12-06): как в CapCut — у каждого выбранного объекта своя нижняя строка (`clipBar`, `ctxBars` text/overlay/sound/fx/cloud, `objKind()`),
  «‹» снимает выбор, «Копия» последней; вкладок внутри текста и наложения нет (кнопки строки); удалить/разрезать — круглые у ▶. Субтитры: ряд
  «Все / Выбранные / Одно слово». Цвет: подпись «Красим …» и ссылка. Скорость (Resolve): `interp` («Авто» по умолчанию — `retime.mjs autoInterp` / render.py `auto_interp`), `shutter`, `pitch`, `reverse`, `freeze`, `P.fps` → `retime_frames`.
  Пресеты цвета `app/js/looks.js` (`P.look`), избранное и «Мои» (свои настройки любой вкладки, `settings.my`, `mine`/`myFor`) — `app/js/fav.js`.
- Мост с чатом «Монтаж» (только по команде владельца; файлы чата приложение не удаляет): «.studio/from-chat», «…/projects», `sync.js`. «Медиа» (12-07): «Мои видео» — только взятое на устройство (`localLibrary`), «Из MEGA» — `openMegaPicker`; × сразу. MEGA: «Исходники» и др. — общие папки; ключи нового вида «^!keys» читает `app/js/megakeys.mjs` (иначе загрузка у второго участника «нерасшифрованная»). Проверка/починка — job `megacheck`. Частые проверки MEGA — `cloud.update()` (только изменения «sc», не всё дерево); полное `refresh()` — по «Обновить».
- Проверено: export/prepare владельцем (11-11); selftest ok (11-19). Владельцем НЕ проверено: большие файлы с устройства, звук и касания на iPad, свои шрифты, мост с чатом.
- Эффекты (12-07: + «Выстрел» `shot` — вспышка в точке f.x/f.y; 12-06: 40 шт. в 10 группах, `app/js/effects.mjs`, живые плитки `fxTiles`/`drawDemo`): `P.effects` (`.tl-fx`), движение кадра — `withFx`/render.py `fx_frame`;
  по точкам кадра (размытие, глитч, Ч/Б, зеркало…) — `pfxAt` → шейдер `FS_FX` (gl.js) и render.py `apply_pfx` (после цвета, `own`), сверены попиксельно.
- Шрифты (12-06): 35 с кириллицей (`FONTS`, `HAND_FONTS` в subs.mjs; новые делает `scripts/fonts.py` из Google Fonts). Слоумо: `clip.smooth` → render.py
  `smooth_frames` (DIS-поток, среднее двух линейных). Стабилизация: `worker/motion.py` (в prepare и job `motion`) → `app/js/stab.mjs` (12-07: точки по сетке 8×8, склейки, ECC; путь в «коридоре» обрезки, поворот тоже; `stabCrop` до 1.4, `stabMode`, `stabFill` — дорисовка краёв (gl.js fillAt = render.py stab_fill); «Авто», «В центр»; индикатор; стенды `tests/stabbench.py`, `tests/trackbench.py`)
  → превью `uStab` в FS_FRAME, сборщик `stab_matrix`. По точке (12-07; выбор на весь экран `pickfull`, поворот — по камере, проверено критиком): касание → job `track` (`worker/track.py`, задание в MEGA jobs) → `clip.track`,
  `trackMotion`/`trackCorr` (объект ставится в цель с учётом поворота и увеличения; не хватает краёв — мягче, а не слабее); точка/рамка пальцем; «Как штатив» (`lock`). Фоновые задачи `runJob`/`resumeJobs` (media.js, `settings.bgJobs`) — переживают переход и перезапуск. Эффекты: `rate` (`fxTime`).
  смешивание наложений `o.blend` и «Блик» — холст на режим с нейтральной заливкой: превью CSS mix-blend-mode, сборщик ffmpeg `blend` в RGB.
  Громкость клипа `clip.volume`/`mute` (`cvol`). Свой цвет клипа `clip.grade` (◐, сборщик `own`). Наплыв: `vid2`+`mix`/`xfade`. Тесты: `ONLY=iphone`.
- Ключевые кадры кадра клипа (11-19): `clip.keys` [{src, scale, x, y, rot}] — `app/js/keys.mjs` (smoothstep), панель «Кадр»,
  ◆ на клипе, кнопки ◆+ ◆− у ▶ (`keyHere`); сборщик — render.py `key_frame`. Ключи наложений (x, y, scale, rot,
  opacity) и текста (x, y, size): `obj.keys` [{t,…}] → `keyedAt` в overlays.mjs/subs.mjs (и у сборщика).
