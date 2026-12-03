# 安装流程

> 完整细节见 [docs/INSTALL.md](docs/INSTALL.md)；这里是一页版。

## 0. 前置

- Linux（Ubuntu 22.04/24.04 或同类，x86_64 / arm64）
- Node.js ≥ 22.13、Docker、ffmpeg
- 一个 QQ 号（机器人）+ 一个主人的 QQ 号 + 要接入的群号
- DeepSeek API key

## 1. 解包

```bash
tar xf tidepool-0.2.0.tar.gz
cd tidepool-0.2.0
```

（也可以 `git clone` 仓库。）

## 2. 配置

```bash
scripts/setup.sh
```

会依次询问：主人 QQ、机器人 QQ、允许的群、NapCat 地址/token、DeepSeek key，
生成 `config/tidepool.json`、`.env` 和 `data/panel-token`。

## 3. 安装与构建

```bash
scripts/install.sh
```

它会装依赖、`npm install`、`npm run build`、注册 systemd 服务，最后跑自检。

## 4. 登录 QQ

```bash
scripts/admin-helper.sh qq-qr
```

用手机 QQ 扫码登录 NapCat。登录成功后 `docker logs napcat` 能看到账号信息。

## 5. 验证

```bash
scripts/doctor.sh          # 15 项自检
systemctl status tidepool
curl -s http://127.0.0.1:8090/ | head -3
```

仪表盘默认 `http://127.0.0.1:8090`；手机访问见 README 的 Tailscale 章节。

## 6. 常见问题

- **QQ 掉登录 / 风控**：`scripts/pause-qq.sh` 暂停，恢复见 `docs/RECOVERY.md`
- **缺 key / 配置错**：`node dist/src/cli/config-check.js`
- **NapCat 没起来**：`docker ps`、`docker logs napcat`
