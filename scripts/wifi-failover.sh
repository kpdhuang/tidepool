#!/bin/bash
TIDEPOOL_ROOT="${TIDEPOOL_ROOT:-$HOME/tidepool}"
# WiFi 兜底：有网就不动；没网时按优先级切换（家里WiFi 主，备用热点 次）。
# 由 tidepool-wifi-failover.timer 每 2 分钟跑一次，root。
set -u
IFACE=wlp1s0
PRIMARY="${WIFI_PRIMARY:-家里WiFi}"
SECONDARY="${WIFI_SECONDARY:-备用热点}"
STATE=$TIDEPOOL_ROOT/data/wifi-state.json
DRY="${DRY_RUN:-0}"

online() {
  ping -c1 -W2 223.5.5.5 >/dev/null 2>&1 || ping -c1 -W2 1.1.1.1 >/dev/null 2>&1
}

current() {
  iw dev "$IFACE" link 2>/dev/null | awk -F': ' '/SSID/{print $2; exit}'
}

switch_to() {
  local ssid="$1"
  local nid
  nid=$(wpa_cli -i "$IFACE" list_networks 2>/dev/null | awk -F'\t' -v s="$ssid" '$2==s{print $1; exit}')
  [ -z "$nid" ] && { logger -t wifi-failover "network not found: $ssid"; return 1; }
  if [ "$DRY" = "1" ]; then echo "[dry] would switch to $ssid (id $nid)"; return 0; fi
  logger -t wifi-failover "switching to $ssid (id $nid)"
  wpa_cli -i "$IFACE" select_network "$nid" >/dev/null 2>&1
  sleep 10
  online
}

cur=$(current)
echo "current=${cur:-none} online=$(online && echo yes || echo no)"

if online; then
  exit 0
fi

logger -t wifi-failover "no internet on ${cur:-none}"

case "$cur" in
  "$SECONDARY")
    switch_to "$PRIMARY" && exit 0
    switch_to "$SECONDARY" || true
    ;;
  "$PRIMARY")
    switch_to "$SECONDARY" || true
    ;;
  *)
    switch_to "$PRIMARY" || switch_to "$SECONDARY" || true
    ;;
esac
