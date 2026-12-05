#!/bin/bash
TIDEPOOL_ROOT="${TIDEPOOL_ROOT:-$(cd "$(dirname "$0")/.." && pwd)}"
# 夜间静音：CPU 压到最低 P-state、关 boost、GPU 降档；白天恢复。
# 用法: night-quiet.sh auto|on|off|status
set -uo pipefail

MODE=${1:-auto}
START=${QUIET_START:-22:30}
END=${QUIET_END:-07:30}
QUIET_KHZ=${QUIET_MAX_KHZ:-1400000}
NORMAL_KHZ=${NORMAL_MAX_KHZ:-2300000}
GPU=${QUIET_GPU_PATH:-/sys/class/drm/card1/device/power_dpm_force_performance_level}

log() { logger -t tidepool-quiet "$*" 2>/dev/null || true; echo "[quiet] $*"; }

in_window() {
  local now=$1
  if [[ "$START" < "$END" ]]; then
    [[ ! "$now" < "$START" && ! "$now" > "$END" ]]
  else
    [[ ! "$now" < "$START" || ! "$now" > "$END" ]]
  fi
}

cpu_limit() { # $1=max_khz $2=boost
  for p in /sys/devices/system/cpu/cpufreq/policy*; do
    [ -w "$p/scaling_max_freq" ] || continue
    echo "$2" > /sys/devices/system/cpu/cpufreq/boost 2>/dev/null || true
    echo schedutil > "$p/scaling_governor" 2>/dev/null || true
    echo "$1" > "$p/scaling_max_freq" 2>/dev/null || true
  done
}

apply_quiet() {
  local changed=0
  [ "$(cat /sys/devices/system/cpu/cpufreq/policy0/scaling_max_freq 2>/dev/null)" = "$QUIET_KHZ" ] || changed=1
  [ "$(cat /sys/devices/system/cpu/cpufreq/boost 2>/dev/null)" = "0" ] || changed=1
  [ "$(cat "$GPU" 2>/dev/null)" = "low" ] || changed=1
  cpu_limit "$QUIET_KHZ" 0
  [ -w "$GPU" ] && echo low > "$GPU" 2>/dev/null || true
  [ "$changed" -eq 1 ] && log "入夜：CPU 限 $(($QUIET_KHZ / 1000))MHz、boost off、GPU low"
  return 0
}

apply_normal() {
  local changed=0
  [ "$(cat /sys/devices/system/cpu/cpufreq/policy0/scaling_max_freq 2>/dev/null)" = "$NORMAL_KHZ" ] || changed=1
  [ "$(cat /sys/devices/system/cpu/cpufreq/boost 2>/dev/null)" = "1" ] || changed=1
  [ "$(cat "$GPU" 2>/dev/null)" = "auto" ] || changed=1
  cpu_limit "$NORMAL_KHZ" 1
  [ -w "$GPU" ] && echo auto > "$GPU" 2>/dev/null || true
  [ "$changed" -eq 1 ] && log "白天：CPU 恢复 $(($NORMAL_KHZ / 1000))MHz、boost on、GPU auto"
  return 0
}

show() {
  printf '时间 %s 窗口 %s-%s\n' "$(date +%H:%M)" "$START" "$END"
  printf 'CPU: %s MHz / max %s MHz / boost %s\n' \
    "$(($(cat /sys/devices/system/cpu/cpu0/cpufreq/scaling_cur_freq) / 1000))" \
    "$(($(cat /sys/devices/system/cpu/cpufreq/policy0/scaling_max_freq) / 1000))" \
    "$(cat /sys/devices/system/cpu/cpufreq/boost 2>/dev/null || echo -)"
  printf 'GPU: %s\n' "$(cat "$GPU" 2>/dev/null || echo -)"
  printf '温度: %s°C (k10temp) / %s°C (amd)\n' \
    "$(($(cat /sys/class/hwmon/hwmon1/temp1_input) / 1000))" \
    "$(($(cat /sys/class/hwmon/hwmon3/temp1_input 2>/dev/null || echo 0) / 1000))"
}

if [ "$MODE" != "status" ] && [ "$(id -u)" -ne 0 ]; then
  echo "需要 root：sudo $0 $MODE" >&2
  exit 1
fi

case "$MODE" in
  on) apply_quiet ;;
  off) apply_normal ;;
  status) show ;;
  auto)
    if in_window "$(date +%H:%M)"; then apply_quiet; else apply_normal; fi
    ;;
  *) echo "用法: $0 auto|on|off|status" >&2; exit 2 ;;
esac
