#!/bin/bash
TIDEPOOL_ROOT="${TIDEPOOL_ROOT:-$(cd "$(dirname "$0")/.." && pwd)}"
# 首次配置向导：问清主人/机器人/群/接口，生成 config/tidepool.json 和 .env。
# 可以交互，也可以全用参数（CI/自动化）：--owner 123 --bot 456 --groups 1,2 --key sk-xxx --yes
set -euo pipefail
cd "$(dirname "$0")/.."
ROOT=$(pwd)
CONFIG="config/tidepool.json"

OWNER=${TIDEPOOL_OWNER_QQ:-}
NAME=${TIDEPOOL_PERSONA_NAME:-}
BOT=${TIDEPOOL_BOT_QQ:-}
GROUP_IDS=${TIDEPOOL_GROUPS:-}
ALIASES=${TIDEPOOL_ALIASES:-}
URL=${TIDEPOOL_QQ_WS:-ws://127.0.0.1:3001}
TOKEN=${TIDEPOOL_QQ_TOKEN:-}
API_KEY=${DEEPSEEK_API_KEY:-}
ASSUME_YES=0

usage() {
  sed -n '2,4p' "$0"
  cat <<'TXT'
参数：
  --owner <QQ>     主人 QQ（必填）
  --bot <QQ>       机器人 QQ（用于 @ 检测）
  --groups <a,b>   允许发言的群
  --aliases <a,b>  群里对她的称呼，默认 她
  --url <ws地址>   NapCat 地址，默认 ws://127.0.0.1:3001
  --token <token>  NapCat access_token
  --key <key>      DeepSeek API key
  --yes            不再确认，缺的项用默认/空
TXT
}

while [ $# -gt 0 ]; do
  case "$1" in
    --owner) OWNER=$2; shift 2 ;;
    --name) NAME=$2; shift 2 ;;
    --bot) BOT=$2; shift 2 ;;
    --groups) GROUP_IDS=$2; shift 2 ;;
    --aliases) ALIASES=$2; shift 2 ;;
    --url) URL=$2; shift 2 ;;
    --token) TOKEN=$2; shift 2 ;;
    --key) API_KEY=$2; shift 2 ;;
    --yes|-y) ASSUME_YES=1; shift ;;
    -h|--help) usage; exit 0 ;;
    *) echo "未知参数：$1" >&2; usage >&2; exit 2 ;;
  esac
done

ask() { # name question default [silent]
  local name=$1 question=$2 default=${3:-} silent=${4:-0}
  local current=${!name:-}
  [ -n "$current" ] && return 0
  [ "$ASSUME_YES" = 1 ] && { printf -v "$name" '%s' "$default"; return 0; }
  local value
  if [ "$silent" = 1 ]; then
    read -rsp "  $question: " value; echo
  else
    if [ -n "$default" ]; then read -rp "  $question [$default]: " value; else read -rp "  $question: " value; fi
  fi
  value=${value:-$default}
  printf -v "$name" '%s' "$value"
}

echo "Tidepool 首次配置（$ROOT）"
echo
echo "[身份]"
while :; do
  ask OWNER "主人 QQ（必填）" ""
  [ -n "$OWNER" ] && [[ "$OWNER" =~ ^[0-9]+$ ]] && break
  echo "  需要一个纯数字 QQ"; [ "$ASSUME_YES" = 1 ] && exit 2
done
ask BOT "机器人 QQ（可留空）" ""
while :; do
  ask NAME "她叫什么（之后可在设置改）" ""
  [ -n "$NAME" ] && break
  echo "  给她起个名字吧"
  [ "$ASSUME_YES" = 1 ] && NAME="这个群友" && break
done
ask ALIASES "群里怎么叫她，逗号分隔" "$NAME"
ask GROUP_IDS "允许发言的群号，逗号分隔（留空=所有群）" ""

echo
echo "[接口]"
ask URL "NapCat WebSocket 地址" "ws://127.0.0.1:3001"
ask TOKEN "NapCat access_token（没开就留空）" ""
ask API_KEY "DeepSeek API Key" "" 1

echo
mkdir -p data config
if [ -f "$CONFIG" ]; then
  cp "$CONFIG" "$CONFIG.bak.$(date +%s)"
  echo "已备份旧配置：$CONFIG.bak.*"
fi

OWNER=$OWNER BOT=$BOT GROUP_IDS=$GROUP_IDS ALIASES=$ALIASES URL=$URL TOKEN=$TOKEN API_KEY=$API_KEY NAME=$NAME \
node - "$CONFIG" <<'NODE'
const fs = require('fs');
const path = process.argv[2];
const example = JSON.parse(fs.readFileSync('config/tidepool.example.json', 'utf8'));
const split = (value) => String(value || '').split(',').map((s) => s.trim()).filter(Boolean);
const owner = process.env.OWNER;
example.ownerIds = [owner];
example.personaName = process.env.NAME || '';
example.adminIds = [];
example.policy = {
  ...(example.policy || {}),
  botId: process.env.BOT || '',
  aliases: split(process.env.ALIASES).length > 0
    ? split(process.env.ALIASES)
    : (process.env.NAME ? [process.env.NAME] : []),
  allowedGroups: split(process.env.GROUP_IDS),
};
example.transport = {
  url: process.env.URL || 'ws://127.0.0.1:3001',
  accessToken: process.env.TOKEN || '',
};
fs.writeFileSync(path, JSON.stringify(example, null, 2) + '\n');
fs.chmodSync(path, 0o600);

const env = [
  `DEEPSEEK_API_KEY=${process.env.API_KEY || ''}`,
  `TIDEPOOL_CONFIG=${process.cwd()}/config/tidepool.json`,
].join('\n') + '\n';
fs.writeFileSync('.env', env);
fs.chmodSync('.env', 0o600);

// 面板注入 token（没生成过才写）
fs.mkdirSync('data', { recursive: true });
if (!fs.existsSync('data/panel-token')) {
  fs.writeFileSync('data/panel-token', require('crypto').randomBytes(24).toString('hex') + '\n');
  fs.chmodSync('data/panel-token', 0o600);
}
console.log('已写入 config/tidepool.json、.env、data/panel-token');
NODE

echo
echo "== 配置检查 =="
if [ -f dist/src/cli/config-check.js ]; then
  node dist/src/cli/config-check.js || true
else
  echo "（还没构建，先 npm install && npm run build；或直接跑 scripts/install.sh）"
fi

echo
echo "下一步：scripts/install.sh"
echo "如果 NapCat 还没起：docs/INSTALL.md 第 4 步"
