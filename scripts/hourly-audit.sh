#!/bin/bash
TIDEPOOL_ROOT="${TIDEPOOL_ROOT:-$(cd "$(dirname "$0")/.." && pwd)}"
# 一次性小时自检：完成标记存在才运行；22:00 自动停。不是常态任务。
set -u
cd $TIDEPOOL_ROOT || exit 0
[ -f data/autonomy-done ] || exit 0

now=$(date +%H%M)
if [ "$now" -ge 2200 ]; then
  sudo -n systemctl disable --now tidepool-audit-hourly.timer >/dev/null 2>&1 || true
  exit 0
fi

tests=$(npm test 2>&1 | grep -E '^ℹ (tests|pass|fail)' | tr '\n' ' ')
svc=$(for s in tidepool dsh-web wifi-prefer-hotspot; do printf '%s=%s ' "$s" "$(systemctl is-active "$s")"; done)
napcat=$(sudo -n docker ps --filter name=napcat --format '{{.Status}}' 2>/dev/null)
qq=$(node $HOME/health/qq-status.mjs 2>/dev/null || echo '{"online":false}')
perms=$(stat -c '%a %n' .env config/tidepool.json $HOME/health/health-check.sh 2>/dev/null | tr '\n' '; ')
ports=$(ss -tln 2>/dev/null | awk '$4 ~ /:(6099|8000)$/ {print $4}' | tr '\n' ' ')
dirty=$(git status --short 2>/dev/null | wc -l)
audit_fail=$(grep -c '"ok":false' data/audit.jsonl 2>/dev/null || echo 0)

msg="每小时自检 $(date +%H:%M)
测试: $tests
服务: $svc
napcat: ${napcat:-not running}
QQ: $qq
端口: ${ports:-none}
权限: $perms
git 变更: $dirty 个文件
审计失败: $audit_fail"

node dist/src/cli/notify.js "$msg" >/dev/null 2>&1 || true
