#!/bin/bash
TIDEPOOL_ROOT="${TIDEPOOL_ROOT:-$(cd "$(dirname "$0")/.." && pwd)}"
# 数据收集期日常巡检：风控标记、发送健康、断线、事件、记忆。
set -u
cd "$(dirname "$0")/.."

echo "== 风险标记 =="
for f in data/login-paused data/qq-flapping data/qq-risk-controlled; do
  [ -e "$f" ] && echo "  ⚠ $f 存在" || true
done
[ -e data/send-health.json ] && python3 -c "import json;d=json.load(open('data/send-health.json'));print('  send-health failures=%s coolUntil=%s'%(d.get('failures'),d.get('coolUntil')))" || echo "  send-health 正常（无冷却）"

echo "== 连接 =="
docker ps --format '{{.Names}} {{.Status}}' | grep napcat || echo "  ⚠ napcat 未运行"
echo -n "  近1h断线: "; journalctl -u tidepool --since "1 hour ago" --no-pager 2>/dev/null | grep -c "onebot] closed"

echo "== 近24h事件 =="
python3 - <<'PY'
import json, collections, datetime
now = datetime.datetime.now(datetime.timezone.utc)
c = collections.Counter()
for line in open('data/events.jsonl'):
    line = line.strip()
    if not line:
        continue
    try:
        e = json.loads(line)
    except Exception:
        continue
    at = datetime.datetime.fromisoformat(e['at'].replace('Z', '+00:00'))
    if (now - at).total_seconds() > 86400:
        continue
    c[(e['type'], e.get('reason'))] += 1
for key in [('turn', None), ('ignore', 'send-failed'), ('ignore', 'risk-paused'), ('ignore', 'send-gated'), ('ignore', 'reply-too-fast'), ('ignore', 'group-not-allowed')]:
    if key[1] is None:
        total = sum(v for (t, _), v in c.items() if t == 'turn')
        print(f'  turn 总计: {total}')
    else:
        print(f'  {key[1]}: {c.get(key, 0)}')
PY

echo "== 发送结果（近 24h 结算） =="
python3 - <<'PY'
import json, datetime, collections
now = datetime.datetime.now(datetime.timezone.utc)
c = collections.Counter()
try:
    for line in open('data/outcomes.jsonl'):
        try:
            o = json.loads(line)
        except Exception:
            continue
        if (now - datetime.datetime.fromisoformat(o['at'].replace('Z', '+00:00'))).total_seconds() > 86400:
            continue
        c[o.get('confidence', '?')] += 1
except FileNotFoundError:
    pass
print('  ', dict(c) if c else '暂无')
PY

echo "== 记忆 =="
python3 - <<'PY'
import json, collections
try:
    d = json.load(open('data/memory.json'))
    recs = d.get('records', d) if isinstance(d, dict) else d
    active = [r for r in recs if r.get('status') == 'active']
    kinds = collections.Counter(r.get('kind') for r in active)
    print(f"  active={len(active)} kinds={dict(kinds)}")
except FileNotFoundError:
    print('  无记忆文件')
PY

echo "== 定时器 =="
systemctl list-timers 'tidepool-*' --no-pager 2>/dev/null | grep -E "tidepool-(net-heal|health|tune|memory-digest|reflect)" | awk '{print "  "$1,$2,$3,$NF}'
