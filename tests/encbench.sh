#!/bin/bash
# Качество и скорость x265 на настоящем видео: 2 с исходника → 4K 10 бит 4:2:2 тем же путём, что сборка (rgb48 → yuv422p10le),
# эталон без потерь (FFV1) и x265 CRF 12 с разными настройками; SSIM/PSNR против эталона, время, размер.
#   bash tests/encbench.sh <видео> [с какой секунды]
set -euo pipefail
src=$1; t0=${2:-1}; d=$(mktemp -d)
vf="scale=2160:3840:force_original_aspect_ratio=increase,crop=2160:3840,scale=in_range=tv:out_range=pc:flags=accurate_rnd+full_chroma_int,format=rgb48le"
ffmpeg -v error -y -ss "$t0" -t 2 -i "$src" -an -vf "$vf" -f rawvideo "$d/raw"
n=$(( $(stat -c %s "$d/raw") / (2160 * 3840 * 6) )); echo "кадров: $n"
to="scale=in_range=pc:out_color_matrix=bt709:out_range=tv:flags=accurate_rnd+full_chroma_int,format=yuv422p10le"
ffmpeg -v error -y -f rawvideo -pix_fmt rgb48le -s 2160x3840 -r 30 -i "$d/raw" -vf "$to" -c:v ffv1 "$d/ref.mkv"
for pc in ${PRESETS:-medium:12 fast:12 ultrafast:12 ultrafast:9 ultrafast:8}; do
  p=${pc%:*}; c=${pc#*:}
  s=$(date +%s.%N)
  ffmpeg -v error -y -f rawvideo -pix_fmt rgb48le -s 2160x3840 -r 30 -i "$d/raw" -vf "$to" -c:v libx265 -profile:v main422-10 -preset $p -crf $c -x265-params log-level=error "$d/$p$c.mov"
  e=$(date +%s.%N)
  ssim=$(ffmpeg -i "$d/$p$c.mov" -i "$d/ref.mkv" -lavfi "[0:v][1:v]ssim" -f null - 2>&1 | grep -o "All:[0-9.]*" | tail -1)
  psnr=$(ffmpeg -i "$d/$p$c.mov" -i "$d/ref.mkv" -lavfi "[0:v][1:v]psnr" -f null - 2>&1 | grep -o "average:[0-9.inf]*" | tail -1)
  printf "  %-9s %5.2f с/кадр  %s  PSNR %s дБ  %s МБ\n" "$p CRF$c" "$(echo "($e - $s) / $n" | bc -l)" "SSIM ${ssim#All:}" "${psnr#average:}" "$(( $(stat -c %s "$d/$p$c.mov") / 1000000 ))"
done
rm -rf "$d"
