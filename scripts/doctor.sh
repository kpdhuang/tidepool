#!/bin/bash
TIDEPOOL_ROOT="${TIDEPOOL_ROOT:-$(cd "$(dirname "$0")/.." && pwd)}"
# 自检：配置、依赖、端口、服务、QQ 连接。只读，不改任何东西。
set -uo pipefail
cd "$(dirname "$0")/.." || exit 1

OK=0
FAIL=0
pass() { printf '  \033[32m✓\033[0m %s\n' "$1"; OK=$((OK+1)); }
fail() { printf '  \033[31m✗\033[0m %s\n' "$1"; FAIL=$((FAIL+1)); }
info() { printf '  · %s\n' "$1"; }

echo "Tidepool 自检：$(pwd)"

# 1. 运行环境
echo "[环境]"
if node -e 'const [a,b]=process.versions.node.split(".").map(Number);process.exit(a>22||(a===22&&b>=13)?0:1)' 2>/dev/null; then
  pass "node $(node -v)"
else
  fail "node 版本过低：$(node -v 2>/dev/null || echo 未安装)（需要 ≥ 22.13）"
fi
[ -f dist/src/main.js ] && pass "已构建 dist/" || fail "未构建：先 npm run build"
[ -f config/tidepool.json ] && pass "配置文件存在" || fail "缺少 config/tidepool.json（cp config/tidepool.example.json 后填）"

# 2. 配置校验（.env 里的 key 也算）
echo "[配置]"
if [ -f .env ]; then
  set -a; . ./.env; set +a
fi
if node dist/src/cli/config-check.js >/tmp/tidepool-config-check.txt 2>&1; then
  pass "配置校验通过"
else
  fail "配置校验失败："
  sed 's/^/    /' /tmp/tidepool-config-check.txt | head -12
fi

# 3. 令牌文件权限
echo "[令牌]"
for f in data/panel-token .env; do
  if [ -e "$f" ]; then
    mode=$(stat -c %a "$f" 2>/dev/null)
    [ "$mode" = "600" ] && pass "$f 权限 600" || fail "$f 权限是 $mode，应为 600"
  else
    info "$f 不存在（首次启动会生成 / 需要手动创建）"
  fi
done

# 4. 端口
echo "[端口]"
check_port() {
  if ss -ltn 2>/dev/null | grep -q ":$1 "; then pass "端口 $1 在监听（$2）"; else fail "端口 $1 没监听（$2）"; fi
}
check_port 3001 "NapCat OneBot"
check_port 3111 "面板注入口"
check_port 8090 "仪表盘"
check_port 11435 "Florence 识图"

# 5. 服务
echo "[服务]"
for unit in tidepool tidepool-dashboard tidepool-vision; do
  if systemctl is-active --quiet "$unit"; then pass "$unit active"; else fail "$unit 未运行"; fi
done
if systemctl is-active --quiet tidepool-tts; then
  pass "tidepool-tts active"
else
  info "tidepool-tts 未运行（按需启动）"
fi

# 6. QQ
echo "[QQ]"
if [ -f $HOME/health/qq-status.mjs ]; then
  status=$(timeout 8 node $HOME/health/qq-status.mjs 2>/dev/null || echo '{"online":false}')
  case "$status" in
    *'"online":true'*) pass "NapCat 在线" ;;
    *) fail "NapCat 不可用：$status" ;;
  esac
else
  info "没有 $HOME/health/qq-status.mjs，跳过 QQ 探针"
fi

# 7. 数据目录
echo "[数据]"
[ -w data ] && pass "data/ 可写" || fail "data/ 不可写"
[ -f data/memory.json ] && info "记忆 $(wc -c < data/memory.json) 字节" || info "还没有记忆文件（首次聊天后生成）"

echo
if [ "$FAIL" -eq 0 ]; then
  printf '\033[32m全部通过\033[0m（%d 项）\n' "$OK"
  exit 0
fi
printf '\033[31m%d 项失败\033[0m（通过 %d 项）\n' "$FAIL" "$OK"
exit 1
