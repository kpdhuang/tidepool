#!/bin/bash
TIDEPOOL_ROOT="${TIDEPOOL_ROOT:-$(cd "$(dirname "$0")/.." && pwd)}"
# 网络/QQ 桥自愈：
# 1) 3001 没监听 → 重启 NapCat
# 2) tidepool 没跑 → 重启 tidepool
# 3) NapCat 要求扫码 → 最多每 30 分钟重启一次尝试快速登录；失败写 data/qq-login-needed
# 4) 账号被风控（QQ 提示安全风险）→ 写 data/qq-risk-controlled，6 小时内不再重启，等手机验证
set -u
ROOT=$TIDEPOOL_ROOT
FLAG="$ROOT/data/qq-login-needed"
RISK="$ROOT/data/qq-risk-controlled"
COOLDOWN="$ROOT/data/napcat-login-attempt"
KICKED="$ROOT/data/qq-kicked-at"
COOLDOWN_UNTIL="$ROOT/data/qq-cooldown-until"
STATE="$ROOT/data/qq-state.json"
COOLDOWN_SECONDS=21600

write_state() {
  local state="$1" reason="$2" until="${3:-}"
  if [ -n "$until" ]; then
    printf '{"state":"%s","at":"%s","reason":"%s","cooldownUntil":%s}\n' \
      "$state" "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$reason" "$until" > "$STATE"
  else
    printf '{"state":"%s","at":"%s","reason":"%s"}\n' \
      "$state" "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$reason" > "$STATE"
  fi
}

# 手动暂停登录期间，任何自愈都不要动 NapCat
if [ -f "$ROOT/data/login-paused" ]; then
  exit 0
fi

RESTART_COOLDOWN="$ROOT/data/napcat-restart"
RESTART_DAILY="$ROOT/data/napcat-restarts-today"
SLEEP_START="${NET_HEAL_SLEEP_START:-23:00}"
SLEEP_END="${NET_HEAL_SLEEP_END:-07:00}"
MAX_RESTARTS_PER_DAY="${NET_HEAL_MAX_RESTARTS:-3}"

# 睡眠窗口内不做任何重启：凌晨 3 点登录是一次极强的异常信号
in_sleep_window() {
  local now_hm start_hm end_hm
  now_hm=$(date +%H:%M)
  start_hm=$SLEEP_START
  end_hm=$SLEEP_END
  if [[ "$start_hm" < "$end_hm" ]]; then
    [[ ! "$now_hm" < "$start_hm" && "$now_hm" < "$end_hm" ]]
  else
    [[ ! "$now_hm" < "$start_hm" || "$now_hm" < "$end_hm" ]]
  fi
}

# 每天最多重启几次：重启 = 一次登录尝试，次数本身就是风控特征
allow_daily_restart() {
  local today count
  today=$(date +%F)
  count=0
  if [ -f "$RESTART_DAILY" ]; then
    read -r saved_day saved_count < "$RESTART_DAILY" || true
    [ "${saved_day:-}" = "$today" ] && count=${saved_count:-0}
  fi
  if [ "$count" -ge "$MAX_RESTARTS_PER_DAY" ]; then
    return 1
  fi
  echo "$today $((count + 1))" > "$RESTART_DAILY"
  return 0
}

if ! ss -ltn 2>/dev/null | grep -q '127.0.0.1:3001'; then
  now=$(date +%s)
  # 风控冷却期内不要重启 NapCat：重登/重启本身就会加重风控
  risk_age=999999
  if [ -f "$RISK" ]; then
    risk_mtime=$(stat -c %Y "$RISK" 2>/dev/null || echo 0)
    risk_age=$((now - risk_mtime))
  fi
  container_running=$(docker inspect -f '{{.State.Running}}' napcat 2>/dev/null || echo false)
  if [ "$risk_age" -lt 21600 ]; then
    logger -t net-heal "napcat 3001 down; QQ risk-control cooldown, not restarting"
  elif [ "$container_running" != "true" ]; then
    # 容器没在跑才值得拉起来；在跑只是没登录，重启等于白发一次登录
    if in_sleep_window; then
      logger -t net-heal "napcat stopped during sleep window ($SLEEP_START-$SLEEP_END); not starting"
    elif ! allow_daily_restart; then
      logger -t net-heal "napcat stopped but daily restart cap ($MAX_RESTARTS_PER_DAY) reached; not starting"
    else
      last=$(cat "$RESTART_COOLDOWN" 2>/dev/null || echo 0)
      if [ $((now - last)) -gt 7200 ]; then
        echo "$now" > "$RESTART_COOLDOWN"
        logger -t net-heal "napcat stopped, starting (max ${MAX_RESTARTS_PER_DAY}/day, cooldown 2h)"
        docker start napcat >/dev/null 2>&1
        sleep 10
      else
        logger -t net-heal "napcat stopped, in cooldown; not starting"
      fi
    fi
  else
    logger -t net-heal "napcat alive but 3001 down (not logged in / listener missing); restart would only burn a login attempt"
  fi
fi

if ! systemctl is-active --quiet tidepool; then
  logger -t net-heal "tidepool down, restarting"
  systemctl restart tidepool
fi

need_login=0
docker logs napcat --since 6h 2>&1 | grep -aq '请扫描下面的二维码' && need_login=1

# 以本次 tidepool 启动后的 OneBot 事件判断是否真的连上。
# 不能用 journalctl -n 300：聊天日志很快会把 connected 顶出窗口，造成「假离线」和误报扫码。
started=$(systemctl show tidepool -p ActiveEnterTimestamp --value 2>/dev/null || true)
since=$(date -d "$started" '+%Y-%m-%d %H:%M:%S' 2>/dev/null || true)
[ -n "$since" ] || since='24 hours ago'
last_event=$(journalctl -u tidepool --since "$since" --no-pager 2>/dev/null | grep -E '\[onebot\] (connected|closed)' | tail -1)
connected=0
echo "$last_event" | grep -q '\[onebot\] connected' && connected=1

if [ "$connected" = "1" ]; then
  rm -f "$KICKED" "$COOLDOWN_UNTIL"
  # 连上了也不代表安全：最近 6 小时有过风控记录就保留标记（发送会暂停）
  if docker logs napcat --since 6h 2>&1 | grep -aq '存在安全风险'; then
    echo "$(date +%s)" > "$RISK"
    logger -t net-heal "QQ risk-control within 6h; keeping risk flag (sends paused)"
  else
    rm -f "$FLAG" "$RISK"
  fi
  flapping=$(docker logs napcat --since 1h 2>&1 | grep -cE '账号已离线' || true)
  recent=$(docker logs napcat --since 10m 2>&1 | grep -cE '账号已离线' || true)
  if [ "${flapping:-0}" -ge 3 ] && [ "${recent:-0}" -ge 2 ]; then
    echo "$(date +%s)" > "$ROOT/data/qq-flapping"
    logger -t net-heal "QQ session flapping (${flapping}/1h, ${recent}/10m); sends paused"
  elif [ -f "$ROOT/data/qq-flapping" ]; then
    rm -f "$ROOT/data/qq-flapping"
    logger -t net-heal "no recent disconnect (${recent}/10m); flapping flag cleared"
  fi
  write_state logged-in "OneBot 已连接"
  exit 0
fi

# 最近被踢下线：进入 6 小时冷却，不自动重试登录
kick_line=$(docker logs napcat -t --since 24h 2>&1 | grep -a 'KickedOffLine' | tail -1)
if [ -n "$kick_line" ] && [ ! -f "$KICKED" ]; then
  kick_at=$(date -d "${kick_line%% *}" +%s 2>/dev/null || true)
  if [ -n "${kick_at:-}" ]; then
    echo "$kick_at" > "$KICKED"
    echo "$((kick_at + COOLDOWN_SECONDS))" > "$COOLDOWN_UNTIL"
    logger -t net-heal "QQ kicked offline at ${kick_at}; cooldown 6h"
  fi
fi
now_ts=$(date +%s)
if [ -f "$COOLDOWN_UNTIL" ]; then
  until_ts=$(cat "$COOLDOWN_UNTIL" 2>/dev/null || echo 0)
  if [ "${until_ts:-0}" -gt "$now_ts" ]; then
    write_state cooling "刚被踢下线，冷却中" "$until_ts"
    logger -t net-heal "QQ cooling until ${until_ts}; no auto login"
    exit 0
  fi
fi

# 账号风控：看最后一次风控错误是否晚于最后一次登录成功
last_risk=$(docker logs napcat -t --since 12h 2>&1 | grep -a '存在安全风险' | tail -1 | awk '{print $1}')
last_ok=$(docker logs napcat -t --since 12h 2>&1 | grep -a '登录成功' | tail -1 | awk '{print $1}')
risk=0
if [ -n "$last_risk" ] && { [ -z "$last_ok" ] || [[ "$last_risk" > "$last_ok" ]]; }; then
  risk=1
fi

if [ "$risk" = "1" ]; then
  echo "$(date +%s)" > "$RISK"
  echo "$(date +%s)" > "$FLAG"
  write_state risk "账号被风控，等待手机验证"
  logger -t net-heal "QQ account risk-controlled; no auto restart, phone verification required"
  exit 0
fi

# 没连上但也没有风控：提示扫码/尝试快速登录
echo "$(date +%s)" > "$FLAG"
write_state qr-pending "等待扫码"

if [ "$need_login" = "0" ]; then
  logger -t net-heal "QQ bridge offline (no connected event)"
fi

if [ "$need_login" = "1" ]; then
  now=$(date +%s)
  # 反风控：登录掉了不要反复重启/快速登录——重登本身就是风控信号。
  # NapCat 自己会尝试快速登录；连续掉线时只告警，等手机端验证或冷却。
  flapping=$(docker logs napcat --since 1h 2>&1 | grep -cE '账号已离线' || true)
  if [ "${flapping:-0}" -ge 3 ]; then
    echo "$(date +%s)" > "$ROOT/data/qq-flapping"
    logger -t net-heal "QQ session flapping (${flapping} events/1h); not restarting, waiting"
  else
    logger -t net-heal "QQ login lost; NapCat will quick-login on its own, no restart"
  fi
  if docker logs napcat --since 3m 2>&1 | grep -aq '请扫描下面的二维码'; then
    echo "$(date +%s)" > "$FLAG"
  fi
else
  write_state offline "NapCat 未连接且没有二维码"
fi
