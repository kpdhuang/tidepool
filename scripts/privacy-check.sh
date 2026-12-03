#!/bin/bash
# CI 隐私闸门：只扫 git 跟踪的文件（node_modules/dist 不算）。
set -u
cd "$(dirname "$0")/.."
bad=0

if git grep -IIn -E '/home/[a-z][a-z0-9_-]*/' -- . ':!scripts/privacy-check.sh' | head -5 | grep .; then
  echo "发现本机绝对路径" >&2
  bad=1
fi

if git grep -IInE '\b[1-9][0-9]{9}\b' -- . ':!scripts/privacy-check.sh' \
  | python3 -c '
import re, sys
bad = []
for line in sys.stdin:
    for num in re.findall(r"\b[1-9][0-9]{9}\b", line):
        n = int(num)
        if num.startswith("100000000") or 1400000000 <= n <= 2000000000:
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

if git grep -lI -E 'BEGIN (RSA |OPENSSH |EC |)PRIVATE KEY' -- . | head -3 | grep .; then
  echo "发现私钥" >&2
  bad=1
fi

if git ls-files | grep -qE '(^|/)\.env$'; then
  echo "发现 .env 被跟踪" >&2
  bad=1
fi

[ "$bad" = 0 ] && echo "隐私检查通过"
exit "$bad"
