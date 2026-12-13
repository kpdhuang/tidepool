# 终端救援入口

手机终端不依赖机器人和面板，是一条独立的救援路径。

## 直达地址

`https://your-device.example-tailnet.ts.net:8444/`

Tailscale 只放行 tailnet 内的设备，网关再按 `Tailscale-User-Login` 校验所有者；
不是所有者一律 403。面板里的 `/term` 只是跳转到这个地址的快捷方式。

## 依赖链

```
手机 → Tailscale Serve :8444 → tidepool-remote-terminal（unix socket 网关）
     → ttyd-terminal (127.0.0.1:7681)
```

**不依赖**：`tidepool.service`（QQ 机器人）、`tidepool-dashboard.service`。
这两个服务停止、升级、崩溃都不影响终端。

## 已验证（2026-12-13）

机器人和面板都停掉后：

- 所有者请求 → 200
- WebSocket 升级 → 101（tty）
- 陌生身份 → 403
- `tailscale serve status` 仍映射 `:8444 → unix:/run/tidepool-remote-terminal/proxy.sock`
- `node scripts/ops-smoke.mjs --remote-url https://your-device.example-tailnet.ts.net:8444/` 全 PASS

## 发布纪律

- 日常发布只重启 `tidepool.service` 和 `tidepool-dashboard.service`。
- 不动 `tailscaled`、`tidepool-remote-terminal`、`ttyd-terminal`。
- 发布后用 `ops-smoke` 复验；真实手机触屏输入由本人确认。

## 应急切模型（仅运维）

日常界面不再提供主/备模型一键切换。确需应急时：

```bash
curl -sS -X POST http://127.0.0.1:8090/api/settings \
  -H 'content-type: application/json' -H 'Origin: http://127.0.0.1:8090' \
  -d '{"modelProvider":"alt"}'
```

切回把 `alt` 换成 `primary`。切换下一条消息生效；用完记得切回，避免长期按备用模型计价。
