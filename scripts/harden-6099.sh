#!/bin/bash
TIDEPOOL_ROOT="${TIDEPOOL_ROOT:-$(cd "$(dirname "$0")/.." && pwd)}"
# 默认 dry-run；加 --apply 才真正写 iptables。需要主人确认后执行。
set -euo pipefail

RULES=(
  "-I DOCKER-USER 1 -p tcp --dport 6099 -s 10.0.0.0/24 -j RETURN"
  "-I DOCKER-USER 2 -p tcp --dport 6099 -s 10.0.1.0/24 -j RETURN"
  "-I DOCKER-USER 3 -p tcp --dport 6099 -j DROP"
)

if [ "${1:-}" != "--apply" ]; then
  echo "dry-run，将执行："
  for rule in "${RULES[@]}"; do echo "  iptables $rule"; done
  exit 0
fi

for rule in "${RULES[@]}"; do
  # shellcheck disable=SC2086
  iptables $rule
done
echo "applied"
