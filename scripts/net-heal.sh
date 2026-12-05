#!/bin/bash
TIDEPOOL_ROOT="${TIDEPOOL_ROOT:-$HOME/tidepool}"
# 网络/桥接自愈：QQ 桥或机器人进程掉了就拉起来。
set -u
if ! ss -ltn 2>/dev/null | grep -q '127.0.0.1:3001'; then
  logger -t net-heal "napcat 3001 down, restarting"
  docker restart napcat >/dev/null 2>&1
  sleep 10
fi
if ! systemctl is-active --quiet tidepool; then
  logger -t net-heal "tidepool down, restarting"
  systemctl restart tidepool
fi
