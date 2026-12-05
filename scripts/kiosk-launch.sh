#!/bin/bash
# 等 HDMI 真的连上再启 sway：没屏幕时避免 sway 崩溃循环。
set -u
CONFIG="${KIOSK_SWAY_CONFIG:-$(dirname "$0")/../deploy/sway-kiosk.conf}"
for _ in $(seq 1 3600); do
  if grep -qs '^connected' /sys/class/drm/card*-HDMI-A-1/status 2>/dev/null; then
    exec /usr/bin/sway --config "$CONFIG"
  fi
  sleep 2
done
exit 0
