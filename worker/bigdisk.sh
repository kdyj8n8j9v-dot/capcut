#!/bin/bash
# Сборка работает на диске, где больше места: у машин GitHub рабочий диск ~14 ГБ свободно, а /mnt часто больше.
# Длинному ролику (десятки минут 4K) нужны оригиналы + куски + итог. Копирует папку репозитория туда; R — куда (в GITHUB_ENV).
set -euo pipefail
a=$(df --output=avail -B1 "$GITHUB_WORKSPACE" | tail -1)
b=$(df --output=avail -B1 /mnt 2>/dev/null | tail -1 || echo 0)
R="$GITHUB_WORKSPACE"
if [ "${b:-0}" -gt "$a" ] && sudo mkdir -p /mnt/studio && sudo chown "$(id -u):$(id -g)" /mnt/studio; then
  cp -a "$GITHUB_WORKSPACE/." /mnt/studio/ && R=/mnt/studio && a=$b
fi
echo "свободно: $((a / 1000000000)) ГБ"
echo "R=$R" >> "$GITHUB_ENV"
