# 实验性扩展

这些能力**不参与主线验收**。主线只保 QQ + 社交判断层；下面的多平台、身体、外设、音频
都按实验性维护，接口可以改，出了问题不阻塞 v1.0。

## 通道（多平台）

行为层只认 `TransportPort`，换平台 = 换适配器：

| 通道 | 状态 |
|---|---|
| QQ（OneBot v11 / NapCat） | 默认，验证过 |
| Telegram | 可选，默认关，**实验性 / 没在真实环境验证过** |
| 其它（微信 / 飞书 / Discord） | 只有接口，没有适配器 |

多条通道用 `MultiplexTransport` 挂在同一个 Agent 上：入站标来源，出站按 `channel` 回原平台。加新平台的三步见 [docs/CHANNELS.md](docs/CHANNELS.md)。

## 身体接口（机器人方向，实验性）

`BodyPort` 把「行为层」和「身体」分开：脑子只发意图，电机闭环和急停留在 MCU。

- `src/ports/body.ts`：契约（`hello` 报能力、`ack` 可否决、事件流报遥测 / 感知 / 故障）
- `src/adapters/body-mock.ts`：模拟体，会积分位姿、耗电、撞墙
- `src/adapters/body-ws.ts`：地瓜派 / ROS 网关走这个
- `npm run robot -- mock 3`：握手、遥测、动作、否决的联调工具
- `src/app/body-governor.ts`：stop 永远放行、agent 需确认、遥控租约、限幅、次数上限
- 仪表盘 `/body`：遥控 + 一句话 + 实时俯视图
- `node dist/src/cli/body-sim.js --port 8765`：2D 仿真身体（零依赖 WS 网关）
- `npm run body:test`：前进/转向/撞墙/低电/感知/WS 场景测试

QQ 里主人可以直接：`!body status`、`!body 前进 30 厘米`、`!body 停`、`!body why`。

只在模拟体/仿真器上跑过，**没接过真实机器人**。

## 外接设备（ESP32）

仪表盘提供 `/api/device/*`：读状态、读最近消息、以主人身份发一句话。token 在 `data/device-token`。协议见 `docs/DEVICE.md`，示例固件在 `examples/esp32/tidepool_device.ino`。

```bash
TOKEN=$(cat data/device-token)
curl -H "x-device-token: $TOKEN" http://127.0.0.1:8090/api/device/status
```

## 蓝牙音箱

```bash
bluetoothctl scan on                 # 平板进配对模式
bluetoothctl pair <MAC>              # 两边确认配对码
bluetoothctl trust <MAC>
bluetoothctl connect <MAC>
pactl set-default-sink bluez_output.<MAC>.1
```

音频链路：ALSA `pulse` 设备 → PipeWire 默认 sink。把 `speaker.device` 设成 `pulse`，TTS 就会从蓝牙音箱出声（`speaker.enabled` 开关在设置页）。
