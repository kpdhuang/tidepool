# 从零安装

目标：一台干净的 Ubuntu 24.04 小主机，装完能跑 `tidepool` + 仪表盘 + 本地识图/语音。
全程可用 `scripts/install.sh` 重放；下面写清楚它每一步做了什么、验证什么。

> 拿到的是 `.tar.gz` 文件包？直接跳到第 1 步解包；下面所有路径都以解包后的目录为准。

## 0. 前置

| 依赖 | 用途 | 检查 |
|---|---|---|
| Node ≥ 22.13 | 运行时 | `node -v` |
| Docker | NapCat（QQ 协议端） | `docker --version` |
| ffmpeg | 音频/动图 | `ffmpeg -version` |
| tesseract + `chi_sim` | OCR | `tesseract --list-langs` |
| fonts-noto-cjk | 大屏中文 | `fc-list :lang=zh` |
| 可选：sherpa / faster-whisper / Florence venv | TTS / ASR / 识图 | 见各自 `scripts/` |

## 1. 拿代码

```bash
git clone <repo> ~/tidepool && cd ~/tidepool
```

## 2. 依赖与构建

```bash
npm install        # 只装 typescript（运行时零依赖）
npm run build      # tsc → dist/
```

## 3. 配置

交互向导（推荐）：

```bash
scripts/setup.sh
```

它会问：主人 QQ、机器人 QQ、允许的群、NapCat 地址/token、DeepSeek key，
然后生成 `config/tidepool.json`（600）、`.env`（600）和 `data/panel-token`。

手动配置也可以：

```bash
cp config/tidepool.example.json config/tidepool.json
```

最少要改三处：

- `ownerIds`：主人 QQ
- `policy.botId` + `policy.allowedGroups`：机器人 QQ、允许发言的群
- `transport.accessToken`：和 NapCat 一致（见第 4 步）

完整清单见 [CONFIG.md](./CONFIG.md)。校验：

```bash
node dist/src/cli/config-check.js     # 有 error 会退出码 1
```

`.env`（600 权限）：

```bash
printf 'DEEPSEEK_API_KEY=sk-...\nTIDEPOOL_CONFIG=~/tidepool/config/tidepool.json\n' > .env
chmod 600 .env
```

## 4. NapCat（QQ）

```bash
docker run -d --name napcat --restart unless-stopped \
  -p 127.0.0.1:3001:3001 -p 127.0.0.1:6099:6099 \
  -v ~/qq/napcat:/app/napcat/config \
  mlikiowa/napcat-docker:latest
docker logs -f napcat              # 扫二维码登录
```

登录后改 `~/qq/napcat/config/onebot11_<QQ>.json`：

```jsonc
{ "network": { "websocketServers": [{
  "name": "tidepool", "enable": true, "host": "0.0.0.0", "port": 3001,
  "messagePostFormat": "array", "token": "<和 config/tidepool.json 一致>"
}]}}
```

> 6099 是 WebUI，**别暴露到 0.0.0.0**，这里只绑了 127.0.0.1。

## 5. 一键安装服务

```bash
scripts/install.sh --dry-run   # 先看要做什么
scripts/install.sh             # 真正执行
```

它做六件事：环境检查 → `npm install && npm run build` → 建目录并补配置 → 校验配置 →
把 `deploy/*.service|*.timer` 装进 `/etc/systemd/system` 并按依赖顺序 enable →
重启服务并跑自检。

依赖顺序：`tidepool-tts` / `tidepool-vision`（被依赖）→ `tidepool` → `dashboard` / `kiosk`。

## 6. 自检

```bash
scripts/doctor.sh        # 或 npm run doctor
```

15 项：node 版本、dist、配置文件、配置校验、token 权限、四个端口、三个服务、QQ 探针、数据目录。

## 7. 首次验证

```bash
# 1) QQ 私聊发一句，应收到回复
# 2) 面板发一句
curl -s -X POST http://127.0.0.1:3111/say \
  -H "x-panel-token: $(cat data/panel-token)" -d '{"text":"在吗"}'
# 3) 看她的判断
#    QQ 私聊发 !why
# 4) 仪表盘
curl -s http://127.0.0.1:8090/api/summary | head -c 200
```

## 7.5 终端（本机 / 手机）

- 本机：`ttyd-terminal.service` 只监听 `127.0.0.1:7681`，仪表盘点 CMD 整页跳过去，`← 仪表盘` 返回。
- 手机：`tidepool-remote-terminal.service` 通过 unix socket 接入 Tailscale Serve，只放行本机所属
  Tailscale 账号（安装时用 `tailscale status` 生成 `/etc/tidepool/remote-terminal.env`）。
  第一次需要手动建入口（一次性）：

  ```bash
  sudo tailscale serve --bg --https=8444 unix:/run/tidepool-remote-terminal/proxy.sock
  ```

  之后手机开仪表盘点 CMD 即可；`node scripts/ops-smoke.mjs --remote-url https://<host>:8444/`
  能验证到网关，真实手机仍需手动输入一次命令确认。

## 8. 升级 / 回滚

```bash
git pull && scripts/install.sh      # 幂等：只补缺、只重启
```

回滚：

```bash
git log --oneline && git checkout <commit>
npm run build && sudo systemctl restart tidepool
```

数据回滚用 `scripts/restore-backup.sh <archive> --apply`，别手改 JSON。

## 9. 常见坑

| 现象 | 原因 |
|---|---|
| 启动即退出 `已经有实例在跑` | `data/tidepool.pid` 对应的进程还活着，先停掉旧实例 |
| 启动报 `EADDRINUSE 3111` | 同上，端口被旧进程占着 |
| 工具超时 / 提醒发不出 | WS token 没带（见 CONFIG.md §2） |
| 面板 401 | `data/panel-token` 和请求头不一致，重启 dashboard |
| kiosk 改了页面没生效 | 页面 HTML 只在启动时加载，`systemctl restart tidepool-kiosk` |
| 大屏中文方框 | 装 `fonts-noto-cjk` |
| 屏幕方向反了 | `deploy/sway-kiosk.conf` 的 `transform 90` 改 `270` |
