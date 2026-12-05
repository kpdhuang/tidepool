#!/bin/bash
# 隐私闸门：默认扫 git 跟踪的文件；传一个目录参数时扫那个目录（打包后二次校验）。
# 用法：scripts/privacy-check.sh [目录]
set -u
cd "$(dirname "$0")/.."
TARGET="${1:-}"
bad=0

# 两个模式共用一套规则，避免打包校验和 CI 校验各写一遍
scan() {
  if [ -n "$TARGET" ]; then
    grep -rIInE "$1" "$TARGET" --exclude=privacy-check.sh 2>/dev/null
  else
    git grep -IInE "$1" -- . ':!scripts/privacy-check.sh' 2>/dev/null
  fi
}

if scan '/home/[a-z][a-z0-9_-]*/' | head -5 | grep .; then
  echo "发现本机绝对路径" >&2
  bad=1
fi

if scan '\b[1-9][0-9]{9}\b' \
  | python3 -c '
import re, sys
bad = []
for line in sys.stdin:
    for num in re.findall(r"\b[1-9][0-9]{9}\b", line):
        n = int(num)
        if 1000000000 <= n <= 1000000099 or 1400000000 <= n <= 2000000000:
            continue
        bad.append(line[:160].strip())
        break
if bad:
    print("\n".join(bad[:5]))
    sys.exit(1)
'; then
  :
else
  echo "发现未替换的 10 位数字（可能是 QQ/群号）" >&2
  bad=1
fi

if scan 'BEGIN (RSA |OPENSSH |EC |)PRIVATE KEY' | head -3 | grep .; then
  echo "发现私钥" >&2
  bad=1
fi

if [ -n "$TARGET" ]; then
  if find "$TARGET" -name '.env' -o -name 'tidepool.json' | grep -q .; then
    echo "发现 .env / 真实配置被打进包里" >&2
    bad=1
  fi
else
  if git ls-files | grep -qE '(^|/)\.env$'; then
    echo "发现 .env 被跟踪" >&2
    bad=1
  fi
fi

[ "$bad" = 0 ] && echo "隐私检查通过"
exit "$bad"
