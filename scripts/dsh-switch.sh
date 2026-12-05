#!/bin/bash
TIDEPOOL_ROOT="${TIDEPOOL_ROOT:-$(cd "$(dirname "$0")/.." && pwd)}"
# DSH 会话切换：同一时间只留一边，切走的那边自动断。
# 用法：scripts/dsh-switch.sh phone|local|status
set -u
mode="${1:-status}"
remote_url() {
  journalctl -u dsh-remote -n 5000 --no-pager 2>/dev/null \
    | grep -oE 'http://[0-9.]+:[0-9]+/\?token=[A-Za-z0-9_-]+' \
    | tail -1 | sed 's|http://[0-9.]*|http://tailnet.example.ts.net|'
}
case "$mode" in
  phone)
    pkill -f 'dsh web --host 127\.0\.0\.1 --port 0' 2>/dev/null || true
    systemctl stop dsh-web 2>/dev/null || true
    systemctl start dsh-remote 2>/dev/null || true
    echo "已切到手机：本地 DSH 会话已断"
    echo "远程：$(remote_url)"
    ;;
  local)
    pkill -f 'dsh web --host 100\.88\.41\.16' 2>/dev/null || true
    systemctl stop dsh-remote 2>/dev/null || true
    systemctl start dsh-web 2>/dev/null || true
    echo "已切回本机：远程 DSH 已断"
    echo "本地：http://127.0.0.1:39349/"
    ;;
  status)
    echo "dsh-web:    $(systemctl is-active dsh-web 2>/dev/null)"
    echo "dsh-remote: $(systemctl is-active dsh-remote 2>/dev/null)"
    echo "本地会话:"
    pgrep -af 'dsh web --host 127\.0\.0\.1 --port 0' 2>/dev/null | head -3
    echo "远程: $(remote_url)"
    ;;
  *)
    echo "用法: $0 phone|local|status"
    ;;
esac
