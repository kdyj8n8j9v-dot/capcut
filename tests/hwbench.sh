#!/bin/bash
# Сжатие HEVC 10 бит 4:2:2 4K на машинах GitHub: Mac (Apple M1, аппаратный VideoToolbox) и Linux (x265, разные настройки).
# Материал — настоящая съёмка камерой: открытые тестовые ролики Netflix (media.xiph.org, первые 30 кадров), повёрнутые
# в вертикаль 2160×3840 и переведённые в 4:2:2 10 бит; эталон без потерь в памяти. Время — только кодировщик.
set -uo pipefail
d=$(mktemp -d); os=$(uname)
[ "$os" = Darwin ] && { sysctl -n machdep.cpu.brand_string hw.ncpu | tr '\n' ' '; t=$SECONDS; brew install ffmpeg >/dev/null 2>&1; echo "ffmpeg из brew: $((SECONDS - t)) с"; } || nproc
ffmpeg -hide_banner -version | head -1
fsz() { [ "$os" = Darwin ] && stat -f %z "$1" || stat -c %s "$1"; }
F=$((4096 * 2160 * 3 + 6))
for clip in ElFuente/Netflix_Boat ElFuente/Netflix_FoodMarket; do
  n=${clip#*/Netflix_}
  curl -sfL -r 0-$((F * 31 + 200)) -o "$d/$n.y4m" "https://media.xiph.org/video/derf/${clip}_4096x2160_60fps_10bit_420.y4m" || { echo "$n: не скачался"; continue; }
  ffmpeg -v error -y -i "$d/$n.y4m" -frames:v 30 -vf "transpose=1,crop=2160:3840,format=yuv422p10le" -c:v rawvideo -f nut "$d/$n.nut"
  rm -f "$d/$n.y4m"
done
ls "$d"/*.nut >/dev/null 2>&1 || { echo "нет материала"; exit 1; }
run() {   # имя, параметры кодировщика — по всем роликам
  local name=$1; shift; local tt=0 fr=0 ps="" ss="" sz=0
  for r in "$d"/*.nut; do
    local s=$(date +%s.%N)
    if ! ffmpeg -v error -y -i "$r" "$@" "$d/e.mov" 2> "$d/err"; then echo "  $name: не работает — $(head -c 300 "$d/err" | tr '\n' ' ')"; return; fi
    local e=$(date +%s.%N); tt=$(echo "$tt + $e - $s" | bc -l); fr=$((fr + 30))
    ps="$ps $(ffmpeg -i "$d/e.mov" -i "$r" -lavfi "[0:v][1:v]psnr" -f null - 2>&1 | grep -o "average:[0-9.inf]*" | tail -1 | cut -d: -f2 | cut -c1-5)"
    ss="$ss $(ffmpeg -i "$d/e.mov" -i "$r" -lavfi "[0:v][1:v]ssim" -f null - 2>&1 | grep -o "All:[0-9.]*" | tail -1 | cut -d: -f2 | cut -c1-6)"
    sz=$((sz + $(fsz "$d/e.mov")))
  done
  printf "  %-34s %6.3f с/кадр  PSNR%s  SSIM%s  %s Мбит/с\n" "$name" "$(echo "$tt / $fr" | bc -l)" "$ps" "$ss" "$((sz * 8 * 60 / fr / 1000000))"
}
X="-c:v libx265 -profile:v main422-10 -tag:v hvc1"
if [ "$os" = Darwin ]; then
  for q in 55 65 75 85; do run "VideoToolbox q$q" -c:v hevc_videotoolbox -profile:v main42210 -q:v $q -tag:v hvc1; done
  run "VideoToolbox q75 prio_speed" -c:v hevc_videotoolbox -profile:v main42210 -q:v 75 -prio_speed 1 -tag:v hvc1
  # два кодирования сразу — растёт ли общая скорость
  s=$(date +%s.%N); for r in "$d"/*.nut; do ffmpeg -v error -y -i "$r" -c:v hevc_videotoolbox -profile:v main42210 -q:v 75 "$d/p_$(basename "$r").mov" & done; wait; e=$(date +%s.%N)
  echo "  два сразу: $(echo "($e - $s) / 60" | bc -l | cut -c1-5) с/кадр в среднем на оба"
  run "x265 fast CRF12 (на Mac)" $X -preset fast -crf 12 -x265-params log-level=error
else
  run "x265 fast CRF12" $X -preset fast -crf 12 -x265-params log-level=error
  run "x265 fast CRF12 frame-threads=4" $X -preset fast -crf 12 -x265-params log-level=error:frame-threads=4
  run "x265 veryfast CRF12" $X -preset veryfast -crf 12 -x265-params log-level=error
  run "x265 superfast CRF11" $X -preset superfast -crf 11 -x265-params log-level=error
  run "x265 superfast CRF11 aq2 sao" $X -preset superfast -crf 11 -x265-params log-level=error:aq-mode=2:aq-strength=1:sao=1
  run "x265 superfast CRF10 aq2 sao" $X -preset superfast -crf 10 -x265-params log-level=error:aq-mode=2:aq-strength=1:sao=1
  run "x265 ultrafast CRF9" $X -preset ultrafast -crf 9 -x265-params log-level=error
  run "x265 ultrafast CRF12" $X -preset ultrafast -crf 12 -x265-params log-level=error
fi
command -v deep-filter >/dev/null && echo "DeepFilterNet: $(deep-filter --version 2>&1 | head -1)" || echo "DeepFilterNet: нет"
