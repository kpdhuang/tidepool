# 打白纸包

目标：别人拿到 `.tar.gz`，解包后照 `setup.sh` 填几项就能跑起一个**全新实例**——不是复制你的记忆、密钥和 QQ 关系。

## 生成

```bash
scripts/package.sh
```

产出：

```
release/tidepool-<version>/
release/tidepool-<version>.tar.gz
release/tidepool-<version>.tar.gz.sha256
```

只收 `git ls-files` 里的文件 → 数据、`.env`、`config/tidepool.json`、`node_modules`、`dist` 天然进不来。
然后跑 `scripts/sanitize-package.sh` 做二次清洗。

## 清洗规则（[sanitize-package.sh](../scripts/sanitize-package.sh)）

| 内容 | 处理 |
|---|---|
| `data/`（记忆、事件、聊天记录、token） | 删除，重建空目录 |
| `.env`、`config/tidepool.json` | 删除 |
| `assets/companion/custom.*`、`upload.json`（用户换的立绘） | 删除 |
| 个人 QQ / 群号 | 替换成等价长度的假号 `1000000001…6`（测试仍能跑） |
| 人格里的 `主人是 QQ <号>` | 换成 `{owner}`，运行时由配置替换 |
| systemd 单元里的 `/home/<user>/tidepool` | `@INSTALL_DIR@`，安装时渲染 |
| 单元里的 `User=me` | `@USER@` |
| 脚本里的仓库绝对路径 | `$TIDEPOOL_ROOT`（默认 `$HOME/tidepool`） |
| 文档里的 `~` | `~` |

清洗完会扫一遍 `[0-9]{10}` 和个人路径，有残留会提示。

## 验证（每次发版都跑）

```bash
scripts/package.sh
tar xf release/tidepool-*.tar.gz -C /tmp && cd /tmp/tidepool-*
grep -rn "/home/[a-z]\|[0-9]\{10,\}" . --exclude-dir=.git && echo "有残留！" || echo "干净"
npm install && npm run build
npm test
scripts/setup.sh --owner 1000000001 --bot 1000000002 --groups 1000000003 \
  --url ws://127.0.0.1:3001 --token test --key sk-test --yes
node dist/src/cli/config-check.js      # 只应有 0 error
scripts/install.sh --dry-run           # 看要装什么
```

## 维护规则

1. **新文件先进 git**：包只收跟踪文件，忘提交=包里没有
2. **别把 PII 写进仓库**：QQ、群号、token、主机名、内网 IP；需要标识就用配置或 `{owner}`
3. **新单元用占位符**：`@USER@`、`@INSTALL_DIR@`、`@HOME@`，安装脚本会渲染
4. **脚本别写死仓库路径**：用 `$(cd "$(dirname "$0")/.." && pwd)` 或 `$TIDEPOOL_ROOT`
5. 发版前：`scripts/package.sh` → 按上面「验证」走一遍

## 版本与校验

- 版本号来自 `package.json`
- 包内 `MANIFEST.sha256` 是每个文件的校验和，`*.tar.gz.sha256` 是整包校验
