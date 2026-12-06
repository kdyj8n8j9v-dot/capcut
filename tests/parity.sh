#!/bin/bash
# Превью = готовое видео: эффекты по точкам, движение кадра, стабилизация (Chromium + numpy).
set -e
cd "$(dirname "$0")/.."
d=$(mktemp -d)
curl -s -o /dev/null http://127.0.0.1:8765/app/ || { python3 tests/serve.py 8765 >/dev/null 2>&1 & sleep 1; }
NODE_PATH=$(npm root -g) node tests/parity.mjs "$d"
python3 tests/parity.py "$d"
