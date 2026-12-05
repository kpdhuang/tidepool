#!/bin/bash
TIDEPOOL_ROOT="${TIDEPOOL_ROOT:-$(cd "$(dirname "$0")/.." && pwd)}"
# 夜间维护（07:55，root）：清镜像/日志/缓存，给白天腾资源。
# 注意：不能 prune 容器——QQ 暂停期间 napcat 容器是停止状态，清掉就没了。
set -u
docker image prune -f >/dev/null 2>&1 || true
journalctl --vacuum-size=200M >/dev/null 2>&1 || true
sync
echo 1 > /proc/sys/vm/drop_caches 2>/dev/null || true
logger -t tidepool-night "night maintenance done (images pruned, journal <=200M, caches dropped)"
