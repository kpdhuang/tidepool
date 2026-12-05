# 给 AI 代理的安装契约

> **发布/推送/打 tag/打开发布包之前，必须先读根目录的 [PRIVACY.md](PRIVACY.md)，并跑
> `npm run privacy:check`；失败就停，不要绕过 pre-push 钩子。**

你正在把一个「AI 群友」项目装到一台 Linux 机器上。按顺序做，不要跳步、不要改源码猜。

## 0. 先检查环境（缺了就停，报告缺什么）

```bash
node -v        # 需要 >= 22.13
npm -v
docker --version || echo "缺 Docker：QQ 协议端需要它"
ffmpeg -version | head -1 || echo "缺 ffmpeg"
```

## 1. 装依赖并构建

```bash
npm install
npm run build
npm test        # 验收标准：全部通过
```

## 2. 生成配置（不要手写 JSON）

```bash
scripts/setup.sh --owner <主人QQ> --name <她的名字> --key <模型key> --yes
```

- 没有 QQ 号 / key 就先问用户，不要编
- 生成 `config/tidepool.json`、`.env`、`data/panel-token`
- 然后 `node dist/src/cli/config-check.js`：有任何 `error` 就停下，按提示改

## 3. 装服务（需要 sudo）

```bash
scripts/install.sh --dry-run    # 先看要做什么
scripts/install.sh
```

## 4. 验收

```bash
scripts/doctor.sh
```

15 项全过才算装好。如果有失败项：

- 端口被占 → 先停旧实例
- QQ 不通 → 检查 NapCat 容器与 token（见 `docs/INSTALL.md` 第 4 步）
- 配置错 → `npm run config:check` 会指出字段

## 5. 禁止

- 不要提交 `data/`、`.env`、`config/tidepool.json`
- 不要修改 `src/` 来「绕过」检查；报错优先按文档修
- 不要自己实现 QQ 协议或识图；用文档里的上游组件
