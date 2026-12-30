#!/bin/bash
# Автопроверка приложения: bash tests/run.sh  (нужны ffmpeg, node, playwright с Chromium)
cd "$(dirname "$0")/.."
[ -f tests/sample.webm ] || ffmpeg -v error -y -f lavfi -i "testsrc2=s=1280x720:r=30:d=8" -f lavfi -i "sine=f=440:d=8" -c:v libvpx-vp9 -b:v 600k -g 15 -c:a libopus tests/sample.webm
curl -s -o /dev/null http://127.0.0.1:8765/app/ || { python3 tests/serve.py 8765 & sleep 1; }
NODE_PATH=$(npm root -g) node tests/e2e.mjs
r=$?
bash tests/parity.sh || r=1   # превью = готовое видео
NODE_PATH=$(npm root -g) node tests/mousetrim.mjs || r=1   # мышь: края объектов тянутся сразу
python3 tests/slicetest.py 9 || r=1   # сборка по частям из кусков = из целых файлов
python3 tests/ovaudiotest.py || r=1   # звук видео-наложений у сборщика
python3 tests/extracttest.py || r=1   # «Звук отдельно» у сборщика
python3 tests/proxytest.py || r=1   # лёгкая копия с частотой исходника (до 60 к/с)
python3 tests/loudtest.py || r=1   # громкость всего микса −14 LUFS, пик ≤ −1 dBTP
python3 tests/ducktest.py || r=1   # приглушение музыки по словам
python3 tests/dfntest.py || r=1   # шумодав DeepFilterNet (если программа есть)
python3 tests/voicetest.py || r=1   # голос под каждую запись (замер → обработка)
NODE_PATH=$(npm root -g) node tests/e2erender.mjs || r=1   # сквозная сборка: приложение → задание → render.py
node tests/masktest.mjs || r=1   # маски у сборщика: кадр клипа, градиент, картинка
node tests/beattest.mjs || r=1   # «Ритм»: удары музыки
node tests/curvetest.mjs || r=1   # кривые и колёса цвета: превью = сборщик
node tests/cubetest.mjs || r=1   # LUT .cube: превью = сборщик
node tests/megauptest.mjs || r=1   # загрузчик MEGA на WebCrypto = megajs, продолжение
node tests/megadowntest.mjs || r=1   # скачиватель MEGA на WebCrypto = megajs, MAC, повтор куска
NODE_PATH=$(npm root -g) node tests/colorui.mjs || r=1   # колёса и кривые в приложении
NODE_PATH=$(npm root -g) node tests/toovtest.mjs || r=1   # «В наложение»: клип → видео поверх, одна отмена
NODE_PATH=$(npm root -g) node tests/reordertest.mjs || r=1   # поменять клипы местами: палец (долгое), мышь (сразу), меню
node tests/scenetest.mjs || r=1   # сцена: время от слов, клипов, меток
node tests/easetest.mjs || r=1   # кривые сцены = GSAP
node tests/scenedraw.mjs || r=1   # рисование сцены в node
node tests/persontest.mjs || r=1   # вырезанный человек: геометрия из рисовальщика сцены
NODE_PATH=$(npm root -g) node tests/personparity.mjs || r=1   # человек и фон: превью = сборщик
python3 tests/cutrender.py || r=1   # человек и фон у сборщика целиком (subs.mjs → render.py)
python3 tests/inpainttest.py || r=1   # «Убрать предмет»: дорисовка под маской, мягкий край, «камера двигается»
python3 tests/lighttest.py || r=1     # «Выровнять свет»: множители по кадрам убирают скачки
NODE_PATH=$(npm root -g) node tests/personapp.mjs || r=1   # «Вырезать человека», «Смена фона», «Размыть фон» в приложении
NODE_PATH=$(npm root -g) node tests/scenepreview.mjs || r=1   # сцена в превью приложения
NODE_PATH=$(npm root -g) node tests/sceneedit.mjs || r=1   # ручная правка графики сцены
node tests/scenelibtest.mjs || r=1   # встроенные приёмы графики
node tests/migratetest.mjs || r=1   # перевод старого в сцену: старое = новое
NODE_PATH=$(npm root -g) node tests/scenelibapp.mjs || r=1   # приёмы в приложении
NODE_PATH=$(npm root -g) node tests/footage.mjs || r=1   # футажи и звуки из папок MEGA, встроенные звуки
NODE_PATH=$(npm root -g) node tests/uploadresume.mjs || r=1   # загрузка с устройства продолжается после перезапуска
NODE_PATH=$(npm root -g) node tests/restore.mjs || r=1   # клип без файла — «Восстановить»; одно 4K-видео в памяти
NODE_PATH=$(npm root -g) node tests/fpstest.mjs || r=1   # частота превью, обновление старых копий, смешивание кадров при замедлении
NODE_PATH=$(npm root -g) node tests/qatest.mjs || r=1   # исправления общей проверки (docs/QA-PLAN.md)
NODE_PATH=$(npm root -g) node tests/luttest.mjs || r=1   # LUT надёжно: с устройства, «Сила», перезапуск, битый кэш, без MEGA, диагностика (предел 4096)
NODE_PATH=$(npm root -g) node tests/zoomtest.mjs || r=1   # увеличение превью пальцами, мышью; объект — по-прежнему
exit $r
