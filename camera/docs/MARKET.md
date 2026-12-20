# Ручная фотокамера для iPhone 15 Pro: рынок и открытые наработки (2026-12-20)

Задача: нативная камера для фото «как Blackmagic Camera для видео» — ручные шаттер, ISO, ББ, фокус,
выбор объектива, RAW/ProRAW, 48 Мп. Максимум экрана — видоискатель, кнопки без пустот.
Снимки потом обрабатываются в «SUM Фото» (`tools/photo`).

Пометка: Halide, ProCamera, Lightroom, Project Indigo, Capture Controls, GitHub Actions, SideStore —
проверено поиском (источники внизу). Moment, Obscura, Camera+, ProShot, Leica LUX — по обзорам 2020–2024,
цены перепроверять в App Store.

## 1. Приложения

| Приложение | Что умеет | Цена | Удобно в интерфейсе | Раздражает |
|---|---|---|---|---|
| **Halide Mark III** (Lux) | Ручные ISO/выдержка/фокус, фокус-пикинг, лупа, гистограмма, зебра, Process Zero (RAW без «умной» обработки), «Looks», встроенный RAW-редактор | $19,99/год или ~$69,99 навсегда | Ручной фокус — вертикальный свайп по видоискателю; переключатель AUTO/MANUAL одним касанием; всё нужное «под большим пальцем» | Подписка; часть функций спрятана за жестами, новичку не сразу видно |
| **ProCamera** | Авто/полуавто/ручной, раздельные точки фокуса и экспозиции, фокус-пикинг, зебра, ручной ББ, живая гистограмма, вкл/выкл стабилизации, RAW, HDR, ночной | Бесплатно + покупки: $7,99/мес, $69,99 «Up», $99,99 навсегда | Режимы «авто → полуавто → ручной» одним касанием; раздельные рамки AF/AE перетаскиванием | Запутанные покупки; перегруженный экран |
| **Pro Camera by Moment** | Ручные ISO/выдержка/ББ/фокус, RAW, раздельные AF/AE, жесты | Бесплатно + ~$5 за Pro | Каждый параметр — свой чип, по нажатию — колесо | Мелкие колёса, промахи |
| **Lightroom (камера)** | Профи-режим: ISO/выдержка/ББ/фокус, DNG, пересветы, HDR | Бесплатно | DNG сразу в Lightroom | «Голый», неприветливый интерфейс, медленный запуск |
| **Project Indigo** (Adobe) | Вычислительная съёмка (стек кадров) + ручной режим, DNG, ИИ-зум | Бесплатно | Хороший ручной режим | Экспериментальное, медленная обработка |
| **Blackmagic Camera** (видео, эталон) | Только видео: ISO/выдержка/ББ/оттенок/фокус/ND, зебра, пикинг, гистограмма, LUT | Бесплатно | Верхняя полоса параметров — нажал значение → сразу шкала; крупные чёткие цифры; видоискатель на весь экран | Фото нет вовсе |
| **Obscura** | Ручные параметры, фильтры, RAW | ~$5–10 | Минимализм, колесо под пальцем | Мало «профи»-инструментов |
| **Camera+ 2** | Ручной режим, RAW, «Lab»-редактор | ~$3 + подписка | Знакомая логика | Устаревший вид |
| **ProShot** | Фото/видео/свет-рисование/таймлапс, ручной | ~$4 | Режимы M/P/A как у фотоаппарата | Мелкий текст |
| **Leica LUX** | Ручной, «Leica Looks», только фото | Подписка | Красивые профили | Слабое ручное управление (PetaPixel) |

## 2. Что технически возможно

- **Веб (PWA, Safari iOS)**: getUserMedia даёт поток видео; из ручного — зум и фонарик. ISO, выдержки,
  расстояния фокуса, Кельвинов, RAW/ProRAW, 48 Мп, выбора конкретного объектива — нет (iOS сам прыгает между
  объективами, форум Apple). Вывод: **только нативное приложение** (Swift, AVFoundation).
- **AVFoundation на iPhone 15 Pro**: `setExposureModeCustom(duration:iso:)` (выдержка 1/16000…~1 с, ISO ~25…~2500+),
  `setFocusModeLocked(lensPosition:)`, `setWhiteBalanceModeLocked(with:)` + перевод Кельвинов/оттенка,
  `setExposureTargetBias`, Bayer RAW и Apple ProRAW (DNG), `maxPhotoDimensions` 48 Мп, брекетинг
  (`AVCapturePhotoBracketSettings`), Capture Controls: съёмка кнопками громкости, кнопкой «Действие»
  и щипком AirPods (iOS 26, `AVCaptureEventInteraction`). Объективы 15 Pro: 0,5× / 1× (24/28/35 мм кроп) / 2× (кроп 48 Мп) / 3×.
- **Сборка без Mac**: GitHub Actions, macOS-раннер, Xcode. В приватном репо минута macOS = 10 минут квоты
  (Free: 2000 мин → ~200 мин macOS ≈ 20–30 сборок в месяц); в публичном — без ограничений.
- **Установка на iPhone без Mac**:
  1. Apple Developer Program, $99/год → TestFlight (сборка сама улетает из GitHub Actions, ставится как обычное
     приложение, подпись на 90 дней на каждую сборку). Нужен ключ App Store Connect API в секретах GitHub.
  2. Бесплатный Apple ID + SideStore: сборка без подписи (.ipa) из GitHub → SideStore подписывает сам;
     переподпись раз в 7 дней (SideStore делает в фоне), не больше 3 приложений. Первая установка SideStore —
     один раз нужен компьютер (Windows/Mac/Linux).
  3. Sideloadly/AltStore с компьютера — то же, но обновлять с компьютера.

## 3. Золотая середина: v1

1. Видоискатель на весь экран (3:4 по ширине), поверх — тонкие полосы без пустых мест.
2. Каждый параметр — режим **A** (авто) / **M** (ручной) одним касанием; нажал значение → под пальцем колесо
   (как у Blackmagic/Moment). Двойной тап по значению → назад в авто.
3. Выдержка, ISO, ББ (Кельвины + оттенок, пресеты ☀︎ ☁︎ 💡), экспокоррекция, фокус (колесо + пикинг + лупа при
   повороте колеса), раздельные точки фокуса и экспозиции (тап / долгое нажатие = блокировка AE/AF).
4. Объективы 0,5× / 1× / 2× / 3× + плавный зум щипком.
5. Гистограмма (RGB/яркость), зебра пересветов, сетка третей, горизонт (акселерометр).
6. Форматы: ProRAW (DNG), RAW (Bayer DNG), RAW+HEIF, HEIF, JPEG; 12 / 24 / 48 Мп.
7. Таймер 3/10 с, серия, брекетинг экспозиции (±1/±2 EV, 3 кадра), вспышка/фонарик.
8. Съёмка кнопками громкости / «Действие» / AirPods; сохранение в «Фото» (альбом «SUM Камера»).
9. Последний кадр — миниатюра, тап → просмотр и «Открыть в SUM Фото».

Потом (v2): Process Zero-подобный «чистый» JPEG из RAW, LUT/профили, ND-симуляция стеком, интервал, ночной стек.

## 4. Открытые наработки (только для справки, код пишем свой)

| Проект | Лицензия | Что взять |
|---|---|---|
| Apple AVCam / AVCamManual (developer.apple.com) | Apple Sample Code License (разрешительная) | Сессия, ручные фокус/экспозиция/ББ, RAW |
| Eabusham2/HorizonCamera (GitHub) | MIT | Пример Capture Controls, стабилизация |
| frolovilya/kamepa-app, robo-fish/ManualCamera | без лицензии — код не копировать | Идеи интерфейса |
| WWDC25 сессия 253 «Capture Controls» | документация | Кнопки громкости/AirPods |

## Источники
- https://petapixel.com/best-iphone-camera-apps/
- https://petapixel.com/2026/05/27/halide-mark-iii-promises-most-beautiful-photos-possible-on-iphone/
- https://petapixel.com/2026/12/17/halide-3-5-brings-new-black-and-white-look-and-major-speed-boosts/
- https://lux.camera/halide-mark-iii/
- https://apps.apple.com/us/app/procamera-professional-camera/id694647259
- https://petapixel.com/2024/06/25/leica-lux-review-ambitious-app-not-yet-worthy-of-the-leica-name
- https://www.macstories.net/reviews/obscura-2-review-an-approachable-manual-camera-app-with-tasteful-filters/
- https://www.macworld.com/article/2961060/the-best-camera-apps-for-ios.html
- https://apps.apple.com/gb/app/id6449580241 (Blackmagic Camera)
- https://developer.apple.com/forums/thread/776460 (Safari сам переключает объективы)
- https://w3.org/TR/mediacapture-streams/
- https://developer.apple.com/videos/play/wwdc2025/253/
- https://developer.apple.com/library/archive/samplecode/AVCamManual/Listings/README_md.html
- https://docs.github.com/en/billing/managing-billing-for-github-actions/about-billing-for-github-actions
- https://docs.fastlane.tools/getting-started/ios/authentication/
- https://github.com/SideStore/SideStore
- https://en.wikipedia.org/wiki/AltStore
