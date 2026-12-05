#!/bin/bash
TIDEPOOL_ROOT="${TIDEPOOL_ROOT:-$(cd "$(dirname "$0")/.." && pwd)}"
set -euo pipefail
ARCHIVE=${1:?用法: restore-backup.sh <archive> [--apply]}
APPLY=${2:-}
[ -f "$ARCHIVE" ] || { echo "找不到 $ARCHIVE"; exit 1; }
tar -tzf "$ARCHIVE" >/dev/null

if [ "$APPLY" != "--apply" ]; then
  echo "dry-run，将恢复："
  tar -tzf "$ARCHIVE"
  echo "确认后加 --apply；会先停 tidepool，恢复后启动。"
  exit 0
fi

sudo -n systemctl stop tidepool.service
tar -xzf "$ARCHIVE" -C $TIDEPOOL_ROOT
chmod 600 $TIDEPOOL_ROOT/.env $TIDEPOOL_ROOT/config/tidepool.json 2>/dev/null || true
chmod 600 $TIDEPOOL_ROOT/data/*.json $TIDEPOOL_ROOT/data/*.jsonl 2>/dev/null || true
sudo -n systemctl start tidepool.service
echo "restored: $ARCHIVE"
