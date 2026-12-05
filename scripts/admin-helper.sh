#!/bin/bash
TIDEPOOL_ROOT="${TIDEPOOL_ROOT:-$(cd "$(dirname "$0")/.." && pwd)}"
# 特权运维小助手：只处理 data/admin-request.json 里白名单动作，结果写 data/admin-result.json。
# 由 tidepool-admin.path 触发，以 root 运行；不监听端口。
set -u

ROOT=$TIDEPOOL_ROOT
REQ="$ROOT/data/admin-request.json"
RES="$ROOT/data/admin-result.json"
IFACE=wlp1s0

[ -f "$REQ" ] || exit 0

read_json() {
  python3 -c "import json,sys;d=json.load(open('$REQ'));print(d.get('$1',''))" 2>/dev/null
}

ID=$(read_json id)
ACTION=$(read_json action)
SSID=$(read_json ssid)
OK=0
OUT=""

finish() {
  python3 - "$RES" "$ID" "$OK" "$OUT" <<'PY'
import json,sys,time
path,rid,ok,out=sys.argv[1:5]
json.dump({"id":rid,"ok":ok=="1","output":out,"at":time.time()}, open(path,'w'), ensure_ascii=False)
import os
os.chmod(path,0o600)
PY
  rm -f "$REQ"
  exit 0
}

case "$ACTION" in
  restart-tidepool)
    OUT=$(systemctl restart tidepool 2>&1 && echo restarted)
    OK=1
    ;;
  restart-napcat)
    OUT=$(docker restart napcat 2>&1 && echo restarted)
    OK=1
    ;;
  wifi-switch)
    if [ -z "$SSID" ]; then OUT="missing ssid"; finish; fi
    NID=$(wpa_cli -i "$IFACE" list_networks 2>/dev/null | awk -F'\t' -v s="$SSID" '$2==s{print $1; exit}')
    if [ -z "$NID" ]; then OUT="network not found: $SSID"; finish; fi
    wpa_cli -i "$IFACE" select_network "$NID" >/dev/null 2>&1
    sleep 8
    OUT=$(iw dev "$IFACE" link 2>/dev/null | head -2 | tr '\n' ' ')
    OK=1
    ;;
  wifi-priority)
    # 参数格式：args 里由 dashboard 传 primary/secondary 不方便，这里固定 家里WiFi 优先
    while IFS=$'\t' read -r id ssid _; do
      case "$ssid" in
        家里WiFi) wpa_cli -i "$IFACE" set_network "$id" priority 10 >/dev/null 2>&1 ;;
        "备用热点"|"iqoo 12") wpa_cli -i "$IFACE" set_network "$id" priority 5 >/dev/null 2>&1 ;;
        *) wpa_cli -i "$IFACE" set_network "$id" priority 0 >/dev/null 2>&1 ;;
      esac
    done < <(wpa_cli -i "$IFACE" list_networks 2>/dev/null | tail -n +2)
    OUT="priorities updated"
    OK=1
    ;;
  qq-qr)
    if ! docker ps --format '{{.Names}}' 2>/dev/null | grep -qx napcat; then
      OUT="NapCat 没在运行（登录暂停中）；要二维码先 sudo bash scripts/resume-qq.sh"
      OK=0
    elif docker cp napcat:/app/napcat/cache/qrcode.png "$ROOT/data/qq-qr.png" >/dev/null 2>&1; then
      chown me:me "$ROOT/data/qq-qr.png" 2>/dev/null
      OUT="二维码已刷新"
      OK=1
    else
      OUT="容器里还没有二维码，等 NapCat 启动后再刷"
      OK=0
    fi
    ;;
  wifi-info)
    LINK=$(iw dev "$IFACE" link 2>/dev/null | tr '\n' '|')
    NETS=$(wpa_cli -i "$IFACE" list_networks 2>/dev/null | tail -n +2 | awk -F'\t' '{print $1":"$2":"$4}' | tr '\n' ';')
    OUT="$LINK##$NETS"
    OK=1
    ;;
  wifi-status)
    OUT=$(iw dev "$IFACE" link 2>/dev/null | head -8 | tr '\n' ' ')
    OK=1
    ;;
  *)
    OUT="unknown action: $ACTION"
    ;;
esac

finish
