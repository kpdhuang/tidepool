#!/bin/bash
TIDEPOOL_ROOT="${TIDEPOOL_ROOT:-$(cd "$(dirname "$0")/.." && pwd)}"
# 自部署：测试 → 快照提交 → 重启 → 健康检查；失败回滚到部署前提交。
set -euo pipefail
cd $TIDEPOOL_ROOT

before=$(git rev-parse HEAD)
npm test

git add -A
# 提交信息带上实际改动的文件，免得两个会话并行时看不出这次提交到底是什么
changed=$(git diff --cached --name-only | head -20 | tr '\n' ' ')
git commit -m "auto: ${changed:-no changes} ($(date '+%F %T'))" || true

sudo -n systemctl restart tidepool.service
sleep 6

if ! systemctl is-active --quiet tidepool.service || ! ss -tn 2>/dev/null | grep -q ':3001'; then
  echo "health check failed, rollback to $before" >&2
  git reset --hard "$before"
  sudo -n systemctl restart tidepool.service
  exit 1
fi

echo "deployed: $(git rev-parse --short HEAD)"
