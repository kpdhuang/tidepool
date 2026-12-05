#!/bin/bash
TIDEPOOL_ROOT="${TIDEPOOL_ROOT:-$(cd "$(dirname "$0")/.." && pwd)}"
# 账号风控期：停掉 QQ 登录与所有发消息的定时器，保留仪表盘。
# 恢复：scripts/resume-qq.sh，然后扫码登录。
set -u
ROOT=$TIDEPOOL_ROOT
touch "$ROOT/data/login-paused"

systemctl stop tidepool 2>/dev/null || true
docker update --restart=no napcat >/dev/null 2>&1 || true
docker stop napcat >/dev/null 2>&1 || true

# 记下原本开着的定时器，恢复时只开这些
: > "$ROOT/data/paused-timers.txt"
for unit in net-heal health remind proactive curiosity defer-worker late-worker morning-review dev-relay weekly; do
  timer="tidepool-$unit.timer"
  if systemctl is-enabled --quiet "$timer" 2>/dev/null; then
    echo "$timer" >> "$ROOT/data/paused-timers.txt"
    systemctl disable --now "$timer" >/dev/null 2>&1 || true
  fi
done
logger -t tidepool-pause "QQ login paused; services stopped; timers off"
echo "已暂停：tidepool / napcat，QQ 相关定时器已关。仪表盘保持运行。"
