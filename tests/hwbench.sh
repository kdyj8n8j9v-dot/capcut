#!/bin/bash
# Аппаратное сжатие на Mac GitHub: умеет ли VideoToolbox HEVC 10 бит 4:2:2 в 4K, как быстро и какого качества (против x265).
# Источник искусственный (testsrc2 + зерно), 4K вертикальный, 60 кадров.
set -uo pipefail
sysctl -n machdep.cpu.brand_string hw.ncpu 2>/dev/null; sw_vers 2>/dev/null | tr '\n' ' '; echo
t=$SECONDS; brew install ffmpeg >/dev/null 2>&1; echo "ffmpeg из brew: $((SECONDS - t)) с"; ffmpeg -hide_banner -version | head -1
ffmpeg -hide_banner -h encoder=hevc_videotoolbox | grep -iA3 "profile" | head -8
d=$(mktemp -d)
ffmpeg -v error -f lavfi -i "testsrc2=s=2160x3840:r=30:d=2,noise=alls=6:allf=t,gblur=sigma=1" -pix_fmt yuv422p10le -c:v ffv1 "$d/ref.mkv"
run() {   # имя, параметры кодировщика
  local n=$1; shift; local s=$(date +%s.%N)
  if ffmpeg -v error -y -i "$d/ref.mkv" "$@" "$d/$n.mov" 2> "$d/err"; then
    local e=$(date +%s.%N)
    local fmt=$(ffprobe -v error -select_streams v -show_entries stream=pix_fmt,profile -of csv=p=0 "$d/$n.mov")
    local q=$(ffmpeg -i "$d/$n.mov" -i "$d/ref.mkv" -lavfi "[0:v][1:v]psnr" -f null - 2>&1 | grep -o "average:[0-9.inf]*" | tail -1)
    local ss=$(ffmpeg -i "$d/$n.mov" -i "$d/ref.mkv" -lavfi "[0:v][1:v]ssim" -f null - 2>&1 | grep -o "All:[0-9.]*" | tail -1)
    printf "  %-26s %6.3f с/кадр  %s  PSNR %s  SSIM %s  %s МБ\n" "$n" "$(echo "($e - $s) / 60" | bc -l)" "$fmt" "${q#average:}" "${ss#All:}" "$(( $(stat -f %z "$d/$n.mov") / 1000000 ))"
  else echo "  $n: не работает — $(head -c 300 "$d/err" | tr '\n' ' ')"; fi
}
for prof in main42210 main10; do
  run "vt-$prof-q70" -c:v hevc_videotoolbox -profile:v $prof -pix_fmt $([ $prof = main10 ] && echo p010le || echo p210le) -q:v 70 -tag:v hvc1
  run "vt-$prof-200M" -c:v hevc_videotoolbox -profile:v $prof -pix_fmt $([ $prof = main10 ] && echo p010le || echo p210le) -b:v 200M -tag:v hvc1
done
run "vt-422-yuv422p10" -c:v hevc_videotoolbox -profile:v main42210 -pix_fmt yuv422p10le -q:v 70 -tag:v hvc1
run "x265-fast-crf12" -c:v libx265 -profile:v main422-10 -preset fast -crf 12 -x265-params log-level=error
run "x265-ultrafast-crf12" -c:v libx265 -profile:v main422-10 -preset ultrafast -crf 12 -x265-params log-level=error
