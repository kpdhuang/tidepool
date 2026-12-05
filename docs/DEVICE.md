# 外接设备接口（ESP32 等）

仪表盘进程在 `/api/device/*` 下提供一组只读 + 发消息接口，供 ESP32、手表、桌面小屏等设备接入。

## 鉴权

所有接口都要带设备 token：

```
x-device-token: <data/device-token 的内容>
```

首次访问会自动生成 `data/device-token`（600 权限）。在树莓派上查看：

```bash
cat data/device-token
```

也可以把 token 放在查询串里（`?token=...`），方便不支持自定义头的设备；但 URL 会出现在日志里，能用头就尽量用头。

## 接口

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/api/device/status` | `{online, paused, pausedReason, todaySent, lastMessage, at}` |
| GET | `/api/device/messages?limit=5` | `{items:[{at, from: "owner"\|"fish", text}]}`，来自最近对话缓存 |
| POST | `/api/device/say` | body `{"text":"..."}`，把话当成主人私聊发给她，返回 202 |

示例：

```bash
TOKEN=$(cat data/device-token)
curl -H "x-device-token: $TOKEN" http://127.0.0.1:8090/api/device/status
curl -H "x-device-token: $TOKEN" -H 'content-type: application/json' \
     -d '{"text":"在吗"}' http://127.0.0.1:8090/api/device/say
```

## 网络

- 默认仪表盘只监听 `127.0.0.1`；给设备用要开 `TIDEPOOL_DASHBOARD_BIND=0.0.0.0`
- 防火墙建议只放行热点/局域网网段和 `tailscale0`（本项目的部署就是这样）
- ESP32 连同一个热点即可；示例见 `examples/esp32/tidepool_device.ino`

## 注意

- `say` 走的是和面板注入口相同的通道，会触发正常的限速/时段/风控逻辑；风控暂停期间只返回 202，不会真发
- 设备接口没有跨域头，浏览器页面不能直接调用；给固件用足够
