#!/bin/bash
# 安装仓库自带的 git hooks（pre-push 隐私闸门）。
set -e
cd "$(dirname "$0")/.."
chmod +x .githooks/pre-push scripts/privacy-check.sh scripts/install-hooks.sh
git config core.hooksPath .githooks
echo "已安装 .githooks（pre-push 会先跑 privacy-check）"
