#!/bin/bash
TIDEPOOL_ROOT="${TIDEPOOL_ROOT:-$(cd "$(dirname "$0")/.." && pwd)}"
# WiFi 兜底（安全版）：
#   1. 只有「真的没网」才动手：HTTP 204 为主、ICMP 只作兜底（其他网络限 ICMP 时会误判）
#   2. 只有目标 SSID「扫描可见」才切，不再往不在附近的 备用热点 热点上撞
#   3. 切过去 25 秒没连上 → 立刻回滚到原网络，绝不把机器留在一个连不上的网
#   4. select_network 会独占网络，所以每次切换都必须带回滚
# 由 tidepool-wifi-failover.timer 每 2 分钟跑一次，root。
set -u
IFACE=wlp1s0
PRIMARY="${WIFI_PRIMARY:-家里WiFi}"
SECONDARY="${WIFI_SECONDARY:-备用热点}"
STATE=${WIFI_STATE:-$TIDEPOOL_ROOT/data/wifi-failover.json}
DRY="${DRY_RUN:-0}"
COOLDOWN="${WIFI_COOLDOWN:-180}"
MAX_FAILS="${WIFI_MAX_FAILS:-3}"
CONFIRM_WAIT="${WIFI_CONFIRM_WAIT:-25}"

log() { logger -t wifi-failover "$*" 2>/dev/null; echo "$*"; }

online() {
  local code
  code=$(curl -s -m 6 -o /dev/null -w '%{http_code}' http://connect.rom.miui.com/generate_204 2>/dev/null)
  [ "$code" = "204" ] && return 0
  code=$(curl -s -m 6 -o /dev/null -w '%{http_code}' http://www.baidu.com/ 2>/dev/null)
  [ "$code" = "200" ] && return 0
  ping -c1 -W2 223.5.5.5 >/dev/null 2>&1 && return 0
  return 1
}

current() { iw dev "$IFACE" link 2>/dev/null | awk -F': ' '/SSID/{print $2; exit}'; }

nid_for() { wpa_cli -i "$IFACE" list_networks 2>/dev/null | awk -F'\t' -v s="$1" '$2==s{print $1; exit}'; }

visible() {
  local ssid="$1"
  wpa_cli -i "$IFACE" scan >/dev/null 2>&1
  sleep 3
  wpa_cli -i "$IFACE" scan_results 2>/dev/null | awk -F'\t' 'NR>1{print $NF}' | grep -Fxq "$ssid"
}

read_state() {
  python3 - "$STATE" <<'PY' 2>/dev/null || echo '{"fails":0,"lastSwitch":0}'
import json,sys
try:
    print(json.dumps(json.load(open(sys.argv[1]))))
except Exception:
    print('{"fails":0,"lastSwitch":0}')
PY
}

write_state() {
  printf '{"fails":%s,"lastSwitch":%s}\n' "$1" "$2" > "$STATE" 2>/dev/null || true
}

switch_to() {   # $1=目标 ssid  $2=原网络 id；成功返回 0
  local target="$1" orig_nid="$2" nid i
  nid=$(nid_for "$target")
  [ -z "$nid" ] && { log "network not saved: $target"; return 1; }
  if ! visible "$target"; then
    log "skip $target: not in scan results"
    return 1
  fi
  if [ "$DRY" = "1" ]; then echo "[dry] would switch to $target (id $nid)"; return 0; fi

  log "switch -> $target (id $nid)"
  wpa_cli -i "$IFACE" select_network "$nid" >/dev/null 2>&1
  for i in $(seq 1 "$CONFIRM_WAIT"); do
    sleep 1
    [ "$(current)" = "$target" ] && break
  done

  if [ "$(current)" = "$target" ] && online; then
    log "switch ok: $target"
    return 0
  fi

  log "switch FAILED: $target -- rolling back to original"
  if [ -n "$orig_nid" ]; then
    wpa_cli -i "$IFACE" select_network "$orig_nid" >/dev/null 2>&1
  else
    wpa_cli -i "$IFACE" reassociate >/dev/null 2>&1
  fi
  return 1
}

state=$(read_state)
fails=$(echo "$state" | python3 -c "import json,sys;print(int(json.load(sys.stdin).get('fails',0)))" 2>/dev/null || echo 0)
last_switch=$(echo "$state" | python3 -c "import json,sys;print(int(json.load(sys.stdin).get('lastSwitch',0)))" 2>/dev/null || echo 0)
now=$(date +%s)
cur=$(current)

if online; then
  [ "$fails" -ne 0 ] && write_state 0 "$last_switch"
  echo "current=${cur:-none} online=yes fails=0"
  exit 0
fi

if [ $((now - last_switch)) -lt "$COOLDOWN" ]; then
  echo "current=${cur:-none} online=no cooldown=$((COOLDOWN - now + last_switch))s"
  exit 0
fi

fails=$((fails + 1))
write_state "$fails" "$last_switch"
echo "current=${cur:-none} online=no fails=$fails"
[ "$fails" -lt "$MAX_FAILS" ] && exit 0

orig_nid=$(nid_for "$cur")
log "no internet ${fails}x on ${cur:-none}, trying fallbacks"

for target in "$PRIMARY" "$SECONDARY"; do
  [ "$target" = "$cur" ] && continue
  if switch_to "$target" "$orig_nid"; then
    write_state 0 "$now"
    exit 0
  fi
done

log "no usable fallback, keeping ${cur:-none}"
write_state 0 "$now"
