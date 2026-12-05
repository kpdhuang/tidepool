#!/bin/bash
TIDEPOOL_ROOT="${TIDEPOOL_ROOT:-$(cd "$(dirname "$0")/.." && pwd)}"
# 从暂停恢复：只重新打开暂停时记录过的定时器；扫码登录仍需人工完成。
set -u
ROOT=$TIDEPOOL_ROOT
rm -f "$ROOT/data/login-paused"
if [ -f "$ROOT/data/paused-timers.txt" ]; then
  while read -r timer; do
    [ -n "$timer" ] && systemctl enable --now "$timer" >/dev/null 2>&1 || true
  done < "$ROOT/data/paused-timers.txt"
fi
# 不设 always：每次自动重启都是一次登录尝试，交给 net-heal 按次数和时段管控
docker update --restart=no napcat >/dev/null 2>&1 || true
docker start napcat >/dev/null 2>&1 || true
systemctl start tidepool 2>/dev/null || true
logger -t tidepool-pause "QQ login resumed; scan QR to log in"
echo "已恢复服务；打开 NapCat WebUI 扫码登录后才会收消息。"
