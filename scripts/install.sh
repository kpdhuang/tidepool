#!/bin/bash
TIDEPOOL_ROOT="${TIDEPOOL_ROOT:-$(cd "$(dirname "$0")/.." && pwd)}"
# 可重现安装：依赖 → 构建 → 配置 → systemd → 自检。
# 幂等：重复跑只会补缺；--dry-run 只打印要做什么。
set -euo pipefail
cd "$(dirname "$0")/.." || exit 1
ROOT=$(pwd)

DRY=0
SKIP_BUILD=0
SKIP_SERVICES=0
ALLOW_MISSING_CONFIG=0
INTERACTIVE=0
for arg in "$@"; do
  case "$arg" in
    --dry-run) DRY=1 ;;
    --skip-build) SKIP_BUILD=1 ;;
    --skip-services) SKIP_SERVICES=1 ;;
    --allow-missing-config) ALLOW_MISSING_CONFIG=1 ;;
    --interactive) INTERACTIVE=1 ;;
    -h|--help)
      sed -n '2,5p' "$0"; echo "用法: $0 [--dry-run] [--skip-build] [--skip-services] [--allow-missing-config] [--interactive]"; exit 0 ;;
    *) echo "未知参数: $arg" >&2; exit 2 ;;
  esac
done

run() { if [ "$DRY" -eq 1 ]; then echo "[dry-run] $*"; else "$@"; fi; }
step() { printf '\n== %s ==\n' "$1"; }

step "1/6 环境检查"
command -v node >/dev/null || { echo "缺少 node（需要 ≥22.13）" >&2; exit 1; }
node -e 'const [a,b]=process.versions.node.split(".").map(Number);process.exit(a>22||(a===22&&b>=13)?0:1)' \
  || { echo "node 版本过低：$(node -v)" >&2; exit 1; }
command -v npm >/dev/null || { echo "缺少 npm" >&2; exit 1; }
echo "node $(node -v) / npm $(npm -v)"
if command -v docker >/dev/null; then
  echo "docker $(docker --version | awk '{print $3}' | tr -d ,)"
else
  echo "注意：没有 docker，NapCat 需要另外安装（见 docs/INSTALL.md）"
fi

step "2/6 安装依赖并构建"
run npm install --no-audit --no-fund
if [ "$SKIP_BUILD" -eq 0 ]; then run npm run build; else echo "跳过构建"; fi

step "3/6 目录与配置"
run mkdir -p data assets/companion config
if [ ! -f config/tidepool.json ] && [ "$INTERACTIVE" -eq 1 ]; then
  bash scripts/setup.sh || exit 2
fi
if [ ! -f config/tidepool.json ]; then
  run cp config/tidepool.example.json config/tidepool.json
  echo "已生成 config/tidepool.json（从 example 复制）"
fi
if [ ! -f .env ]; then
  if [ "$DRY" -eq 0 ]; then
    printf 'DEEPSEEK_API_KEY=\nTIDEPOOL_CONFIG=%s/config/tidepool.json\n' "$ROOT" > .env
    chmod 600 .env
  else
    echo "[dry-run] 创建 .env 模板"
  fi
  echo "已生成 .env 模板，请填入 DEEPSEEK_API_KEY"
fi

step "4/6 校验配置"
set -a; [ -f .env ] && . ./.env; set +a
if [ -f dist/src/cli/config-check.js ]; then
  if ! node dist/src/cli/config-check.js; then
    echo
    echo "配置还不完整：请编辑 config/tidepool.json（至少 ownerIds、policy.botId、transport.accessToken）"
    echo "然后重跑：scripts/install.sh"
    [ "$ALLOW_MISSING_CONFIG" -eq 1 ] || exit 2
  fi
else
  echo "dist 未构建，跳过配置校验"
fi

step "5/6 安装 systemd 单元"
if [ "$SKIP_SERVICES" -eq 1 ]; then
  echo "跳过（--skip-services）"
elif ! sudo -n true 2>/dev/null; then
  echo "没有免密 sudo，跳过 systemd 安装；可手动：sudo cp deploy/*.service deploy/*.timer /etc/systemd/system/"
else
  changed=0
  AS_USER=${SUDO_USER:-$(id -un)}
  AS_HOME=$(getent passwd "$AS_USER" | cut -d: -f6)
  # 远程终端网关：只放行 tailnet 里这台机器所属账号的身份。
  if [ -f deploy/remote-terminal.mjs ] && command -v tailscale >/dev/null 2>&1 && command -v jq >/dev/null 2>&1; then
    t_host=$(tailscale status --json 2>/dev/null | jq -r '.Self.DNSName // empty' | sed 's/\.$//')
    t_owner=$(tailscale status --json 2>/dev/null | jq -r '(.User // {} | to_entries | map(.value.LoginName) | first) // empty')
    if [ -n "$t_host" ] && [ -n "$t_owner" ]; then
      if [ "$DRY" -eq 1 ]; then
        echo "[dry-run] 写 /etc/tidepool/remote-terminal.env（TERMINAL_HOST=$t_host:8444）"
      else
        run sudo install -D -m 0644 deploy/remote-terminal.mjs /usr/local/lib/tidepool/remote-terminal.mjs
        printf 'TERMINAL_HOST=%s:8444\nTERMINAL_OWNER=%s\n' "$t_host" "$t_owner" \
          | sudo tee /etc/tidepool/remote-terminal.env >/dev/null
        run sudo chmod 0644 /etc/tidepool/remote-terminal.env
      fi
    fi
  fi
  # sway 配置单独渲染到 /etc/tidepool（避免改仓库里的文件）
  if [ -f deploy/sway-kiosk.conf ]; then
    run sudo mkdir -p /etc/tidepool
    if [ "$DRY" -eq 0 ]; then
      sed -e "s|@USER@|$AS_USER|g" -e "s|@INSTALL_DIR@|$ROOT|g" -e "s|@HOME@|$AS_HOME|g" \
        deploy/sway-kiosk.conf | sudo tee /etc/tidepool/sway-kiosk.conf >/dev/null
    fi
  fi
  for unit in deploy/*.service deploy/*.timer; do
    [ -e "$unit" ] || continue
    name=$(basename "$unit")
    # 外部健康脚本不存在就不装（白纸包没有 /home/*/health）
    if [ "$name" = "tidepool-health.service" ] && [ ! -x "$AS_HOME/health/health-check.sh" ]; then
      echo "跳过 $name（没有 $AS_HOME/health/health-check.sh）"
      continue
    fi
    if [ "$name" = "ttyd-terminal.service" ] && ! command -v ttyd >/dev/null 2>&1; then
      echo "跳过 $name（没装 ttyd：sudo apt-get install ttyd）"
      continue
    fi
    rendered=$(mktemp)
    sed -e "s|@INSTALL_DIR@/deploy/sway-kiosk.conf|/etc/tidepool/sway-kiosk.conf|g" \
        -e "s|@USER@|$AS_USER|g" -e "s|@INSTALL_DIR@|$ROOT|g" -e "s|@HOME@|$AS_HOME|g" "$unit" > "$rendered"
    if ! cmp -s "$rendered" "/etc/systemd/system/$name"; then
      run sudo cp "$rendered" "/etc/systemd/system/$name"
      changed=1
    fi
    rm -f "$rendered"
  done
  if [ "$changed" -eq 1 ] || [ "$DRY" -eq 1 ]; then
    run sudo systemctl daemon-reload
  fi
  # 先起被依赖的服务，再起主进程
  for unit in tidepool-tts tidepool-vision tidepool tidepool-dashboard tidepool-kiosk ttyd-terminal tidepool-remote-terminal; do
    [ -f "deploy/$unit.service" ] && run sudo systemctl enable "$unit.service"
  done
  for unit in deploy/*.timer; do
    [ -e "$unit" ] && run sudo systemctl enable "$(basename "$unit")"
  done
  run sudo systemctl restart tidepool-tts tidepool-vision tidepool tidepool-dashboard
fi

step "6/6 自检"
if [ "$DRY" -eq 1 ]; then
  echo "[dry-run] bash scripts/doctor.sh"
else
  sleep 3
  bash scripts/doctor.sh || true
fi

echo
echo "完成。下次升级：git pull && scripts/install.sh"
