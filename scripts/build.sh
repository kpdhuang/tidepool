#!/bin/bash
TIDEPOOL_ROOT="${TIDEPOOL_ROOT:-$(cd "$(dirname "$0")/.." && pwd)}"
# 原子构建：先编译到 dist.next，再整体换过去。
# 直接 rm -rf dist 会让每分钟的 remind/dev-relay 恰好撞上 MODULE_NOT_FOUND。
set -e
cd "$(dirname "$0")/.."
rm -rf dist.next
npx tsc -p tsconfig.json --outDir dist.next
rm -rf dist.old
if [ -d dist ]; then mv dist dist.old; fi
mv dist.next dist
rm -rf dist.old
