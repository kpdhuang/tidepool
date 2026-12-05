#!/bin/bash
# 隐私闸门：扫 git 跟踪文件（或指定目录）；--push 额外扫本次要推的提交。
# 规则与发布流程见 PRIVACY.md。
# 本机黑名单：环境变量 PRIVACY_BLACKLIST（换行分隔）或仓库根 .privacy-blacklist。
set -u
cd "$(dirname "$0")/.."
TARGET=""
PUSH_MODE=0
for arg in "$@"; do
  case "$arg" in
    --push) PUSH_MODE=1 ;;
    -* ) : ;;
    *) TARGET="$arg" ;;
  esac
done
bad=0

# 收集黑名单词，写成临时文件，扫描时只输出文件名，避免 CI 日志回显真实词
TERMS=$(mktemp)
trap 'rm -f "$TERMS"' EXIT
if [ -n "${PRIVACY_BLACKLIST:-}" ]; then
  printf '%s\n' "$PRIVACY_BLACKLIST" | sed '/^\s*$/d' >> "$TERMS"
fi
if [ -f .privacy-blacklist ]; then
  sed '/^\s*$/d' .privacy-blacklist >> "$TERMS"
fi
sort -u "$TERMS" -o "$TERMS"
HAS_TERMS=0
[ -s "$TERMS" ] && HAS_TERMS=1

scan() {
  if [ -n "$TARGET" ]; then
    grep -rIInE "$1" "$TARGET" --exclude=privacy-check.sh --exclude=.privacy-blacklist 2>/dev/null
  else
    git grep -IInE "$1" -- . ':!scripts/privacy-check.sh' ':!.privacy-blacklist' 2>/dev/null
  fi
}

scan_fixed() {
  if [ -n "$TARGET" ]; then
    grep -rIIF -f "$TERMS" "$TARGET" --exclude=privacy-check.sh --exclude=.privacy-blacklist 2>/dev/null
  else
    git grep -IIF -f "$TERMS" -- . ':!scripts/privacy-check.sh' ':!.privacy-blacklist' 2>/dev/null
  fi
}

# 1) 黑名单词（真实昵称/姓名/账号等，只报文件名）
if [ "$HAS_TERMS" -eq 1 ]; then
  HITS=$(scan_fixed | cut -d: -f1 | sort -u)
  if [ -n "$HITS" ]; then
    echo "命中本机隐私黑名单（文件）：" >&2
    echo "$HITS" | head -10 >&2
    bad=1
  fi
fi

# 2) 本机绝对路径
if scan '/home/[a-z][a-z0-9_-]*/' | head -5 | grep .; then
  echo "发现本机绝对路径" >&2
  bad=1
fi

# 3) 10 位号段（允许白纸世界号与 Unix 时间戳）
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

# 4) 私钥 / .env
if scan 'BEGIN (RSA |OPENSSH |EC |)PRIVATE KEY' | head -3 | grep .; then
  echo "发现私钥内容" >&2
  bad=1
fi
if git ls-files 2>/dev/null | grep -qE '(^|/)\.env$'; then
  echo "发现 .env 被跟踪" >&2
  bad=1
fi
if git ls-files 2>/dev/null | grep -qE '^(data/|config/tidepool\.json$|release/)'; then
  echo "发现运行数据/真实配置被跟踪" >&2
  bad=1
fi

# 5) --push：扫本次要推的提交（不只是工作区），避免历史里夹带
if [ "$PUSH_MODE" -eq 1 ] && [ "$HAS_TERMS" -eq 1 ]; then
  RANGE=""
  if git rev-parse --abbrev-ref '@{push}' >/dev/null 2>&1; then
    RANGE="@{push}..HEAD"
  elif git rev-parse --verify -q origin/main >/dev/null; then
    RANGE="origin/main..HEAD"
  fi
  if [ -n "$RANGE" ]; then
    for commit in $(git rev-list "$RANGE" 2>/dev/null | head -50); do
      if git grep -IIF -f "$TERMS" "$commit" -- . ':!scripts/privacy-check.sh' ':!.privacy-blacklist' 2>/dev/null | head -1 | grep .; then
        echo "本次推送的提交 $commit 命中隐私黑名单" >&2
        bad=1
      fi
    done
  fi
fi

if [ "$bad" -eq 0 ]; then
  echo "隐私检查通过（规则见 PRIVACY.md）"
fi
exit "$bad"
