#!/bin/bash
# Папка ↔ зашифрованный файл для передачи между машинами сборки артефактом GitHub.
# Репозиторий публичный: артефакты может скачать любой вошедший в GitHub, поэтому видео (исходники, части, звук)
# уходят только зашифрованными (AES-256; ключ — секрет SEAL_KEY, если он задан, иначе MEGA_PASSWORD, плюс номер запуска:
# у каждой сборки свой; без номера попытки — «перезапустить упавшие части» открывает те же артефакты). PBKDF2 с 600 000
# повторов — перебирать пароль по скачанному артефакту долго.
#   bash worker/seal.sh close <папка> <файл>    bash worker/seal.sh open <файл> <папка>
set -euo pipefail
k="${SEAL_KEY:-${MEGA_PASSWORD:-}}"
[ -n "$k" ] && [ -n "${GITHUB_RUN_ID:-}" ] || { echo "нет ключа для шифрования" >&2; exit 2; }
export SEAL_K="$k:$GITHUB_RUN_ID"
enc=(openssl enc -aes-256-ctr -pbkdf2 -iter 600000 -pass env:SEAL_K)
case "$1" in
  close) mkdir -p "$(dirname "$3")"; tar -C "$2" -cf - . | "${enc[@]}" -salt -out "$3"; rm -rf "$2" ;;
  open)  mkdir -p "$3"; "${enc[@]}" -d -in "$2" | tar -C "$3" -xf -; rm -f "$2" ;;
  *) exit 2 ;;
esac
