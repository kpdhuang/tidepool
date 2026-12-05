# 打白纸包

目标：别人拿到 `.tar.gz`，解包后照 `scripts/setup.sh` 填几项就能跑起一个**全新实例**——不是复制你的记忆、密钥和 QQ 关系。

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
打包前要求工作区干净（未提交的改动不会进包，否则包和代码不一致）。

## 自检（package.sh 内置，失败即中止）

对**解包后的目录**跑 `scripts/privacy-check.sh <目录>`，规则和 CI 用的是同一份：

| 检查 | 处理 |
|---|---|
| `/home/<user>/` 这类绝对路径 | 失败 |
| 10 位数字（QQ/群号） | 失败，测试假号 `1000000000–1000000099` 和 `1400000000–2000000000`（时间戳）除外 |
| `BEGIN ... PRIVATE KEY` | 失败 |
| `.env`、真实 `tidepool.json` | 失败 |

仓库本身已经是白纸版：`data/`、`.env`、`config/tidepool.json`、`assets/companion/custom.*` 都在 `.gitignore` 里；systemd 单元用 `@USER@` / `@INSTALL_DIR@`，人格里的主人号是 `{owner}`，安装时渲染。

## 验证（每次发版都跑）

```bash
scripts/package.sh
tar xf release/tidepool-*.tar.gz -C /tmp && cd /tmp/tidepool-*
npm install && npm run build
npm test
scripts/setup.sh --owner 1000000001 --bot 1000000002 --groups 1000000003 \
  --url ws://127.0.0.1:3001 --token test --key sk-test --yes
node dist/src/cli/config-check.js      # 只应有 0 error
scripts/install.sh --dry-run           # 看要装什么
```

## 维护规则

1. **新文件先进 git**：包只收跟踪文件，忘提交 = 包里没有
2. **别把 PII 写进仓库**：QQ、群号、token、主机名、内网 IP；需要标识就用配置或 `{owner}`
3. **新单元用占位符**：`@USER@`、`@INSTALL_DIR@`、`@HOME@`，安装脚本会渲染
4. **脚本别写死仓库路径**：用 `$(cd "$(dirname "$0")/.." && pwd)` 或 `$TIDEPOOL_ROOT`
5. 发版前：`scripts/package.sh` → 按上面「验证」走一遍

## 版本与校验

- 版本号来自 `package.json`
- 包内 `MANIFEST.sha256` 是每个文件的校验和，`*.tar.gz.sha256` 是整包校验
- CI 里 `.github/workflows/release.yml` 在打 tag 时**直接调用 `scripts/package.sh`**，所以线上附件和本地产物一致（都带 `MANIFEST.sha256`）
