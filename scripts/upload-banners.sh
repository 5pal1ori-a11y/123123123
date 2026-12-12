#!/usr/bin/env bash
# 움직이는 배너 GIF(static/img/*.gif)를 Workers KV(BANNERS)에 올려요 · 워커가 /img/<이름>.gif 로 내보내요
# 사용: bash scripts/upload-banners.sh [이름 …]  (이름을 안 주면 전부) → 올린 뒤 src/ui.js 의 GIF_V 를 올려요
set -euo pipefail
cd "$(dirname "$0")/.."
NS=1a74d327a87642ce8e8e91a8f259f58d
names=("$@"); [ ${#names[@]} -eq 0 ] && names=($(ls static/img | sed 's/\.gif$//'))
for n in "${names[@]}"; do
  npx wrangler kv key put --namespace-id="$NS" --remote "img/$n.gif" --path "static/img/$n.gif" >/dev/null
  echo "img/$n.gif"
done
