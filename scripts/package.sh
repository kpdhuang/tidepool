#!/bin/bash
# 打白纸包：只收 git 跟踪的文件，然后对解包结果做一遍隐私自检。
#
# 这个仓库本身就是白纸版（数据、.env、真实配置都在 .gitignore 里），
# 所以不需要再做"清洗替换"——只需要保证：包里的东西和 git 里的东西一致，
# 并且没有漏网的路径/QQ号/密钥。
set -euo pipefail
ROOT=$(cd "$(dirname "$0")/.." && pwd)
cd "$ROOT"

if [ -n "$(git status --porcelain)" ]; then
  echo "工作区不干净：先提交再打包，否则打出来的包和代码不一致。" >&2
  git status --short | head -10 >&2
  exit 1
fi

VERSION=$(node -p "require('./package.json').version")
NAME="tidepool-$VERSION"
OUT="release/$NAME"

rm -rf "$OUT" "release/$NAME.tar.gz" "release/$NAME.tar.gz.sha256"
mkdir -p release
git archive --format=tar --prefix="$NAME/" HEAD | tar -x -C release

# 对解出来的目录再查一遍：防止有文件被跟踪但内容带了本机痕迹
bash scripts/privacy-check.sh "$OUT"

# 包内清单（把自己排除掉，否则写进去的是空内容）
(
  cd release
  find "$NAME" -type f ! -name MANIFEST.sha256 -print0 \
    | sort -z \
    | xargs -0 sha256sum > "$NAME/MANIFEST.sha256"
)

tar -czf "release/$NAME.tar.gz" -C release "$NAME"
(
  cd release
  sha256sum "$NAME.tar.gz" > "$NAME.tar.gz.sha256"
)

echo
echo "包：release/$NAME.tar.gz"
du -h "release/$NAME.tar.gz" | awk '{print "大小：" $1}'
echo "校验：$(cat "release/$NAME.tar.gz.sha256")"
echo "文件数：$(find "$OUT" -type f | wc -l)"
