#!/bin/bash
TIDEPOOL_ROOT="${TIDEPOOL_ROOT:-$(cd "$(dirname "$0")/.." && pwd)}"
# 发布助手：默认只打印命令（dry-run），--prepare <目录> 会在本地建好 git 仓库等你推。
set -euo pipefail
cd "$(dirname "$0")/.."
ROOT=$(pwd)
VERSION=$(node -p "require('./package.json').version")
TAG=${TAG:-v$VERSION}
REPO=${REPO:-git@github.com:<你的账号>/tidepool.git}
NAME="tidepool-$VERSION"

if [ "${1:-}" = "--prepare" ]; then
  DEST=${2:?用法: publish.sh --prepare <目录>}
  bash scripts/package.sh >/dev/null
  rm -rf "$DEST"
  mkdir -p "$DEST"
  tar xf "release/$NAME.tar.gz" -C "$DEST" --strip-components=1
  ( cd "$DEST"
    git init -b main >/dev/null
    git add -A
    git -c user.name="tidepool" -c user.email="tidepool@localhost" commit -q -m "release: $TAG"
    git tag "$TAG"
  )
  echo "已准备：$DEST（$TAG）"
  echo
fi

cat <<TXT
# 发布步骤（在目标目录执行）
#
# 1. GitHub 新建空仓库（不要勾 README / .gitignore / LICENSE）
# 2. 解包（或直接用 --prepare 生成的目录）
tar xf release/$NAME.tar.gz
cd $NAME
git init -b main && git add -A
git commit -m "release: $TAG"
git tag "$TAG"
git remote add origin $REPO
git push -u origin main && git push --tags
#
# 3. Release 附件上传：release/$NAME.tar.gz 与 .sha256
#    正文可直接用 CHANGELOG 对应段落
#
# 4. 公开前自检（必须全部通过）
#    grep -rn "/home/[a-z]" . --exclude-dir=.git || echo "无个人路径"
#    npm install && npm run build && npm test
#    scripts/setup.sh --owner 1000000001 --key sk-test --yes && node dist/src/cli/config-check.js
TXT
