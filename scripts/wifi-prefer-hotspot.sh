#!/bin/bash
TIDEPOOL_ROOT="${TIDEPOOL_ROOT:-$(cd "$(dirname "$0")/.." && pwd)}"
# 多热点优先：家里WiFi(20) > 备用热点(10) > 其他网络(1)。
# 依赖：wpa_supplicant / wpa_cli（netplan 的 networkd 后端已带）。
set -u

IFACE="${IFACE:-wlp1s0}"
HOTSPOTS=("家里WiFi:20" "备用热点:10")
CAMPUS="${CAMPUS:-Campus-WiFi}"
CAMPUS_PRIORITY="${CAMPUS_PRIORITY:-1}"
INTERVAL="${INTERVAL:-20}"
CONFIRM="${CONFIRM:-2}"

log() {
  echo "[wifi-prefer] $*" >&2
  logger -t wifi-prefer "$*" 2>/dev/null || true
}

wpa() { wpa_cli -i "$IFACE" "$@" 2>/dev/null; }

current_ssid() {
  wpa status | awk -F= '/^ssid=/{print $2; exit}'
}

network_id_for() {
  wpa list_networks | awk -F'\t' -v s="$1" '$2==s{print $1; exit}'
}

# 每轮重设优先级（netplan apply 会重置）
ensure_priorities() {
  local entry ssid prio id cid
  for entry in "${HOTSPOTS[@]}"; do
    ssid=${entry%:*}
    prio=${entry##*:}
    id=$(network_id_for "$ssid")
    [ -n "$id" ] && wpa set_network "$id" priority "$prio" >/dev/null
  done
  cid=$(network_id_for "$CAMPUS")
  [ -n "$cid" ] && wpa set_network "$cid" priority "$CAMPUS_PRIORITY" >/dev/null
}

is_hotspot() {
  local s=$1 entry
  for entry in "${HOTSPOTS[@]}"; do
    [ "$s" = "${entry%:*}" ] && return 0
  done
  return 1
}

# 按优先级返回当前可见的最高优先热点；都没有则返回非零
best_present() {
  wpa scan >/dev/null
  sleep "${SCAN_WAIT:-4}"
  local results entry ssid
  results=$(wpa scan_results)
  for entry in "${HOTSPOTS[@]}"; do
    ssid=${entry%:*}
    if printf '%s\n' "$results" | awk -F'\t' 'NR>1{print $NF}' | grep -Fxq "$ssid"; then
      echo "$ssid"
      return 0
    fi
  done
  return 1
}

ensure_priorities
log "start: hotspots=${HOTSPOTS[*]} campus=$CAMPUS iface=$IFACE"

pending=""
hits=0
while true; do
  ensure_priorities
  current=$(current_ssid)
  if best=$(best_present); then :; else best=""; fi

  if [ "$best" = "$pending" ]; then
    hits=$((hits + 1))
  else
    pending="$best"
    hits=1
  fi

  if [ "$hits" -ge "$CONFIRM" ]; then
    if [ -n "$best" ] && [ "$current" != "$best" ]; then
      log "preferred hotspot '$best' visible, current=${current:-none} -> switch"
      wpa reassociate >/dev/null
    elif [ -z "$best" ] && is_hotspot "$current"; then
      log "no hotspot visible, current=$current -> fall back"
      wpa reassociate >/dev/null
    fi
    hits=0
  fi

  sleep "$INTERVAL"
done
