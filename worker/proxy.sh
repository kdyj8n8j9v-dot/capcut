#!/bin/bash
# Лёгкая копия для монтажа на iPad: 1080 по короткой стороне, H.264 High, частота исходника (не больше 60 к/с,
# worker/proxyfps.py), ключевой кадр каждые 0,5 с (точная перемотка). Рядом — <копия без .mp4>.json {v:2, fps, srcFps}:
# по нему приложение показывает частоту и узнаёт старые копии 30 к/с.
#   bash worker/proxy.sh <оригинал> <копия.proxy.mp4>
set -euo pipefail
src=$1; out=$2
info=$(ffprobe -v error -select_streams v:0 -show_streams -of json "$src" | python3 "$(dirname "$0")/proxyfps.py")
fps=$(python3 -c 'import json,sys;print(json.loads(sys.argv[1])["fps"])' "$info")
g=$(python3 -c 'import json,sys;print(max(1,round(json.loads(sys.argv[1])["fpsf"]/2)))' "$info")
ffmpeg -v error -y -i "$src" -vf "scale='if(gt(iw,ih),-2,1080)':'if(gt(iw,ih),1080,-2)':flags=bicubic,fps=$fps,format=yuv420p" \
  -c:v libx264 -preset fast -crf 20 -g "$g" -c:a aac -b:a 160k -movflags +faststart "$out"
python3 -c 'import json,sys;i=json.loads(sys.argv[1]);json.dump({"v":2,"fps":i["fpsf"],"srcFps":i["src"],"vfr":i["vfr"]},open(sys.argv[2],"w"))' "$info" "${out%.mp4}.json"
echo "  ✓ копия $(python3 -c 'import json,sys;i=json.loads(sys.argv[1]);print(i["fpsf"],"к/с (исходник",i["src"],")")' "$info")"
